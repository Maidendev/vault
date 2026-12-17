import {
  CONTENT_MODEL,
  tlAssetSchema,
  tlCreatedSchema,
  tlErrorCode,
  tlErrorSchema,
  tlIndexedAssetSchema,
  type AiAuditLine,
} from "@maiden-vault/core";
import { createHash } from "node:crypto";
import fs from "node:fs";
import type { z } from "zod";
import type { AuditLog } from "./audit";

// The Twelve Labs calls Vault makes, and nothing else. Facts are from Twelve Labs' v1.3
// pages as read on 16 Dec 2026 (docs/plan/INTEGRATIONS.md section 4); none of this has run
// against a real account yet, so every answer is parsed and anything unexpected is an
// error, never a guess.
//
// The key goes into one header here. It is never put in an error, a log or the audit log.

const BASE = "https://api.twelvelabs.io/v1.3";
const CALL_TIMEOUT_MS = 30_000;
const UPLOAD_TIMEOUT_MS = 30 * 60_000;

export class TwelveLabsError extends Error {
  constructor(
    /** The HTTP status; 0 when Twelve Labs couldn't be reached at all. */
    readonly status: number,
    /** Twelve Labs' own code (`video_resolution_too_low`), or `network` / `unreadable`. */
    readonly code: string,
    /** From a 429's Retry-After header. */
    readonly retryAfterSeconds: number | null = null,
  ) {
    super(`Twelve Labs: ${code}${status ? ` (${status})` : ""}`);
    this.name = "TwelveLabsError";
  }
}

export interface TwelveLabs {
  /** Makes an index for search; returns its id. */
  createIndex(name: string): Promise<string>;
  /** Uploads one small copy (200 MB at most); returns the asset's id. */
  uploadAsset(upload: {
    file: string;
    /** The name Twelve Labs is given. Never the person's own file name. */
    filename: string;
    vaultKey: string;
    bytes: number;
    seconds: number;
  }): Promise<string>;
  getAsset(
    assetId: string,
  ): Promise<{ status: "processing" | "ready" | "failed"; code: string | null }>;
  /** Puts an uploaded asset into the index; returns the indexed asset's id. */
  indexAsset(indexId: string, assetId: string): Promise<string>;
  getIndexedAsset(
    indexId: string,
    indexedAssetId: string,
  ): Promise<{ status: "working" | "ready" | "failed"; code: string | null }>;
  /** Removes the stored copy and its place in the index. Already gone counts as done. */
  deleteAsset(assetId: string): Promise<void>;
}

export interface TwelveLabsOptions {
  key: string;
  audit: AuditLog;
  /** Replaceable in tests, which never touch the network. */
  fetch?: typeof globalThis.fetch;
  openBlob?: (file: string) => Promise<Blob>;
}

type Purpose = AiAuditLine["purpose"];
const NO_USAGE = { bytes: 0, seconds: 0, searches: 0 };
const ID = /^[A-Za-z0-9_-]{1,200}$/;

function id(value: string): string {
  // Ids go into the address; one that isn't a plain id came from somewhere it shouldn't.
  if (!ID.test(value)) throw new TwelveLabsError(0, "unreadable");
  return value;
}

export function createTwelveLabs(options: TwelveLabsOptions): TwelveLabs {
  const doFetch = options.fetch ?? globalThis.fetch;
  const openBlob = options.openBlob ?? ((file: string) => fs.openAsBlob(file));

  async function call<S extends z.ZodTypeAny>(request: {
    purpose: Purpose;
    method: "GET" | "POST" | "DELETE";
    path: string;
    json?: unknown;
    form?: FormData;
    /** What stands for the body in the request hash (a form can't be hashed as it is). */
    describe?: string;
    usage?: AiAuditLine["usage"];
    timeoutMs?: number;
    schema: S | null;
    /** Statuses besides 2xx that count as done (404 when removing). */
    alsoFine?: number[];
  }): Promise<z.infer<S> | null> {
    const started = Date.now();
    const bodyText = request.json === undefined ? "" : JSON.stringify(request.json);
    const requestHash = createHash("sha256")
      .update(`${request.method} ${request.path}\n${request.describe ?? bodyText}`)
      .digest("hex");
    const record = (status: number, ok: boolean) =>
      options.audit.append({
        at: new Date(started).toISOString(),
        vendor: "twelvelabs",
        model: CONTENT_MODEL,
        purpose: request.purpose,
        usage: ok ? (request.usage ?? NO_USAGE) : NO_USAGE,
        durationMs: Date.now() - started,
        requestHash,
        status,
        ok,
      });

    let response: Response;
    try {
      response = await doFetch(`${BASE}${request.path}`, {
        method: request.method,
        headers: {
          "x-api-key": options.key,
          ...(request.json === undefined ? {} : { "content-type": "application/json" }),
        },
        body: request.form ?? (request.json === undefined ? undefined : bodyText),
        signal: AbortSignal.timeout(request.timeoutMs ?? CALL_TIMEOUT_MS),
        redirect: "error",
      });
    } catch {
      // The cause is dropped on purpose: it can carry the request, headers included.
      record(0, false);
      throw new TwelveLabsError(0, "network");
    }

    const text = await response.text().catch(() => "");
    let body: unknown;
    try {
      body = text === "" ? null : JSON.parse(text);
    } catch {
      body = null;
    }

    if (!response.ok && !request.alsoFine?.includes(response.status)) {
      record(response.status, false);
      const refusal = tlErrorSchema.safeParse(body);
      const retry = Number.parseInt(response.headers.get("retry-after") ?? "", 10);
      throw new TwelveLabsError(
        response.status,
        refusal.success ? refusal.data.code : `http_${response.status}`,
        Number.isFinite(retry) && retry >= 0 ? retry : null,
      );
    }
    if (request.schema === null || !response.ok) {
      record(response.status, true);
      return null;
    }
    const parsed = request.schema.safeParse(body);
    if (!parsed.success) {
      record(response.status, false);
      throw new TwelveLabsError(response.status, "unreadable");
    }
    record(response.status, true);
    return parsed.data as z.infer<S>;
  }

  const must = <T>(value: T | null): T => {
    if (value === null) throw new TwelveLabsError(0, "unreadable");
    return value;
  };

  return {
    async createIndex(name) {
      const made = await call({
        purpose: "create-index",
        method: "POST",
        path: "/indexes",
        json: {
          index_name: name,
          models: [{ model_name: CONTENT_MODEL, model_options: ["visual", "audio"] }],
        },
        schema: tlCreatedSchema,
      });
      return must(made)._id;
    },

    async uploadAsset({ file, filename, vaultKey, bytes, seconds }) {
      const form = new FormData();
      form.set("method", "direct");
      form.set("filename", filename);
      // Vault plays the person's own file, so Twelve Labs needn't make streams or pictures.
      form.set("enable_hls", "false");
      form.set("enable_thumbnail", "false");
      form.set("user_metadata", JSON.stringify({ vault_key: vaultKey }));
      form.set("file", await openBlob(file), filename);
      const made = await call({
        purpose: "upload",
        method: "POST",
        path: "/assets",
        form,
        describe: `file ${bytes} ${vaultKey}`,
        usage: { bytes, seconds, searches: 0 },
        timeoutMs: UPLOAD_TIMEOUT_MS,
        schema: tlCreatedSchema,
      });
      return must(made)._id;
    },

    async getAsset(assetId) {
      const asset = must(
        await call({
          purpose: "check-upload",
          method: "GET",
          path: `/assets/${id(assetId)}`,
          schema: tlAssetSchema,
        }),
      );
      return {
        status: asset.status,
        code: asset.status === "failed" ? (tlErrorCode(asset.error) ?? "failed") : null,
      };
    },

    async indexAsset(indexId, assetId) {
      const made = await call({
        purpose: "index",
        method: "POST",
        path: `/indexes/${id(indexId)}/indexed-assets`,
        json: { asset_id: id(assetId) },
        schema: tlCreatedSchema,
      });
      return must(made)._id;
    },

    async getIndexedAsset(indexId, indexedAssetId) {
      const item = must(
        await call({
          purpose: "check-index",
          method: "GET",
          path: `/indexes/${id(indexId)}/indexed-assets/${id(indexedAssetId)}`,
          schema: tlIndexedAssetSchema,
        }),
      );
      if (item.status === "ready") return { status: "ready", code: null };
      if (item.status === "failed") {
        return { status: "failed", code: tlErrorCode(item.error) ?? "failed" };
      }
      return { status: "working", code: null };
    },

    async deleteAsset(assetId) {
      await call({
        purpose: "remove",
        method: "DELETE",
        // force: also takes it out of the index, so nothing stays stored and billed.
        path: `/assets/${id(assetId)}?force=true`,
        schema: null,
        alsoFine: [404],
      });
    },
  };
}
