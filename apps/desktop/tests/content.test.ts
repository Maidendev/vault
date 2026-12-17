import {
  SourceError,
  aiAuditLineSchema,
  estimateCopyBytes,
  type EntryRef,
  type Volume,
} from "@maiden-vault/core";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { openCatalog } from "../src/main/catalog";
import { createAuditLog } from "../src/main/content/audit";
import { contentCopyArgs } from "../src/main/content/copy-args";
import type { ClipInspection, ContentCopyJob } from "../src/main/content/ffmpeg";
import { builtInKey } from "../src/main/content/key";
import { createContentService } from "../src/main/content/service";
import { openContentStore } from "../src/main/content/store";
import { TwelveLabsError, createTwelveLabs } from "../src/main/content/twelvelabs";
import { createFileOps, type FileOps } from "../src/main/ops";
import { Journal } from "../src/main/ops/journal";

// Content search against a pretend Twelve Labs: no network, no ffmpeg. The files are real
// (a temp folder) and must come through untouched.

const KEY = "tlk_PRETEND_KEY_FOR_TESTS_ONLY";
const root = await fs.mkdtemp(path.join(os.tmpdir(), "vault-content-test-"));
const mount = path.join(root, "drive");
const tempDir = path.join(root, "userData", "content-tmp");
const auditFile = path.join(root, "userData", "ai-audit.jsonl");
await fs.mkdir(mount);

const volume: Volume = {
  id: "a",
  name: "DRIVE-A",
  mountPath: mount,
  kind: "external",
  totalBytes: null,
  freeBytes: null,
  readOnly: false,
  ejectable: false,
};
const ref = (p: string): EntryRef => ({ sourceId: "local", volumeId: "a", path: p });
const write = async (rel: string, text: string) => {
  const abs = path.join(mount, rel);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, text);
};
const isError = (code: string) => (e: unknown) => e instanceof SourceError && e.code === code;

// ---------- A pretend Twelve Labs ----------

interface Upload {
  filename: string;
  meta: string;
  bytes: number;
  hls: string;
  thumbnail: string;
  method: string;
}
const calls: string[] = [];
const uploads: Upload[] = [];
const deleted: string[] = [];
const looks = new Map<string, number>();
/** Set to answer the next matching call differently (a refusal, a busy signal, no network). */
let intercept: ((method: string, route: string) => Response | "down" | null) | null = null;

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });
/** "processing" the first time it is asked about, then done. */
const secondLook = (id: string) => {
  const n = looks.get(id) ?? 0;
  looks.set(id, n + 1);
  return n > 0;
};

const pretendFetch: typeof globalThis.fetch = async (input, init) => {
  const url = new URL(String(input));
  const method = init?.method ?? "GET";
  assert.equal(url.origin, "https://api.twelvelabs.io", "calls go to Twelve Labs and nowhere else");
  assert.ok(url.pathname.startsWith("/v1.3/"));
  assert.equal(new Headers(init?.headers).get("x-api-key"), KEY);
  assert.ok(!url.href.includes(KEY), "the key is never in an address");
  const route = url.pathname.slice("/v1.3".length) + url.search;
  calls.push(`${method} ${route}`);
  const forced = intercept?.(method, route) ?? null;
  if (forced === "down") throw new TypeError("fetch failed");
  if (forced) return forced;

  if (method === "POST" && route === "/indexes") {
    const body = JSON.parse(String(init?.body)) as { index_name: string; models: unknown };
    assert.match(body.index_name, /^vault-[0-9a-f-]{36}$/);
    assert.deepEqual(body.models, [
      { model_name: "marengo3.0", model_options: ["visual", "audio"] },
    ]);
    return json(201, { _id: "idx1" });
  }
  if (method === "POST" && route === "/assets") {
    const form = init?.body as FormData;
    const file = form.get("file") as File;
    uploads.push({
      filename: String(form.get("filename")),
      meta: String(form.get("user_metadata")),
      bytes: file.size,
      hls: String(form.get("enable_hls")),
      thumbnail: String(form.get("enable_thumbnail")),
      method: String(form.get("method")),
    });
    return json(201, { _id: `asset${uploads.length}`, method: "direct", status: "processing" });
  }
  const asset = /^\/assets\/([A-Za-z0-9_]+)$/.exec(route);
  if (method === "GET" && asset) {
    const id = asset[1] ?? "";
    return json(200, { _id: id, status: secondLook(id) ? "ready" : "processing", size: 1 });
  }
  if (method === "POST" && route === "/indexes/idx1/indexed-assets") {
    const body = JSON.parse(String(init?.body)) as { asset_id: string };
    return json(202, { _id: `ix_${body.asset_id}`, asset_id: body.asset_id });
  }
  const indexed = /^\/indexes\/idx1\/indexed-assets\/([A-Za-z0-9_]+)$/.exec(route);
  if (method === "GET" && indexed) {
    const id = indexed[1] ?? "";
    return json(200, { _id: id, status: secondLook(id) ? "ready" : "indexing" });
  }
  const removed = /^\/assets\/([A-Za-z0-9_]+)\?force=true$/.exec(route);
  if (method === "DELETE" && removed) {
    deleted.push(removed[1] ?? "");
    return json(200, {});
  }
  return json(404, { code: "not_found", message: "No such thing" });
};

// ---------- Pretend video tools ----------

const inspect = async (abs: string): Promise<ClipInspection | null> => {
  const name = path.basename(abs);
  if (name.includes("broken")) return null;
  return {
    seconds: name.includes("short") ? 2 : 60,
    width: 1920,
    height: 1080,
    hasVideo: true,
    hasAudio: true,
    hdr: null,
  };
};
const COPY = "small copy ".repeat(100);
const copiesMade: string[] = [];
const makeCopy = async (job: ContentCopyJob) => {
  copiesMade.push(path.basename(job.input));
  job.onProgress(0.5);
  await fs.writeFile(job.output, COPY);
};

// ---------- The key holder, the copy arguments ----------

assert.equal(builtInKey(), null, "a build without the key has none: content search is off");

const args = contentCopyArgs({
  input: "D:\\shots\\a b.mov",
  output: "C:\\t\\x.mp4",
  hasAudio: true,
  hdr: null,
});
assert.ok(
  args.includes("file:D:\\shots\\a b.mov"),
  "the name is one argument, never a shell string",
);
assert.equal(args[args.indexOf("-protocol_whitelist") + 1], "file,pipe");
assert.match(
  args[args.indexOf("-vf") + 1] ?? "",
  /^scale=w='if\(gt\(iw,ih\),-2,360\)':h='if\(gt\(iw,ih\),360,-2\)'/,
);
assert.equal(args[args.indexOf("-map_metadata") + 1], "-1", "camera notes and GPS stay behind");
assert.equal(args[args.indexOf("-b:v") + 1], "400k");
assert.ok(
  !contentCopyArgs({ input: "a", output: "b", hasAudio: false, hdr: null }).includes("aac"),
);

// ---------- The client: refusals, and what the audit log holds ----------

const audit = createAuditLog(auditFile);
const api = createTwelveLabs({ key: KEY, audit, fetch: pretendFetch });

intercept = () => json(400, { code: "video_resolution_too_low", message: "Too small" });
await assert.rejects(api.getAsset("abc"), (e: unknown) => {
  assert.ok(e instanceof TwelveLabsError);
  assert.equal(e.status, 400);
  assert.equal(e.code, "video_resolution_too_low");
  assert.ok(!e.message.includes(KEY));
  return true;
});
intercept = () => json(429, { code: "too_many_requests" }, { "retry-after": "7" });
await assert.rejects(
  api.getAsset("abc"),
  (e: unknown) => e instanceof TwelveLabsError && e.status === 429 && e.retryAfterSeconds === 7,
);
intercept = () => "down";
await assert.rejects(
  api.getAsset("abc"),
  (e: unknown) => e instanceof TwelveLabsError && e.status === 0 && e.code === "network",
);
intercept = () => new Response("<html>gateway</html>", { status: 200 });
await assert.rejects(
  api.getAsset("abc"),
  (e: unknown) => e instanceof TwelveLabsError && e.code === "unreadable",
);
intercept = null;
// An id that isn't a plain id never reaches the address.
const before = calls.length;
await assert.rejects(api.getAsset("../indexes"), (e: unknown) => e instanceof TwelveLabsError);
await assert.rejects(api.deleteAsset("a?b=c"), (e: unknown) => e instanceof TwelveLabsError);
assert.equal(calls.length, before);
await api.deleteAsset("gone404"); // pretend answers 200
intercept = () => json(404, { code: "not_found" });
await api.deleteAsset("already_gone"); // already gone counts as removed
intercept = null;
calls.length = 0;
deleted.length = 0;

// ---------- The service ----------

const catalog = openCatalog(null);
const store = openContentStore(null);
const confirms: string[] = [];
// eslint-disable-next-line prefer-const -- the service and the file operations refer to each other
let ops: FileOps;
const resolve = async (r: EntryRef) => {
  if (r.volumeId !== "a") throw new SourceError("offline", "This drive is no longer connected");
  return { abs: path.join(mount, r.path) };
};
const common = {
  platform: process.platform,
  catalog,
  resolve,
  indexed: () => ops.listIndexedFolders(),
  inspect,
  makeCopy,
  tempDir,
  pollMs: 3,
  retryMs: 15,
};
const content = createContentService({ ...common, api, store });
ops = createFileOps({
  catalog,
  content,
  platform: process.platform,
  volumes: { list: async () => [volume], find: (id) => (id === "a" ? volume : null) },
  journal: new Journal(path.join(root, "userData", "journal.jsonl")),
  confirm: async (question) => {
    confirms.push(question.message);
    return true;
  },
  trash: async () => undefined,
  openDefault: async () => "",
  chooseMacApp: async () => null,
  notify: () => undefined,
  indexFile: null,
});
/** Look through the folder again, and let content search catch up with what was found. */
const pass = async () => {
  await ops.setIndexing(ref("Project"), "on");
  await ops.indexingIdle();
  await content.idle();
};
const estimate = async () => {
  await content.estimate(ref("Project"));
  await content.idle();
  return content.estimate(ref("Project"));
};

try {
  await write("Project/A001.mov", "first clip ".repeat(50));
  await write("Project/A002.mov", "second clip ".repeat(50));
  await write("Project/short.mov", "too short");
  await write("Project/dup/A001_copy.mov", "first clip ".repeat(50));
  await write("Project/notes.txt", "not a clip");
  await write("Elsewhere/Z001.mov", "never indexed");

  // ---------- A copy built without the key: off, silent, and never on the network ----------
  const off = createContentService({ ...common, api: null, store: null });
  assert.equal(off.status().available, false);
  await assert.rejects(off.estimate(ref("Project")), isError("notImplemented"));
  await assert.rejects(off.send(ref("Project")), isError("notImplemented"));
  assert.equal(off.sentUnder(ref("Project")), 0);
  await off.resume();

  // ---------- Nothing is read or sent for a folder that isn't indexed ----------
  assert.equal(content.status().available, true);
  await assert.rejects(content.estimate(ref("Project")), isError("invalid"));
  await assert.rejects(content.send(ref("Project")), isError("invalid"));

  // ---------- Indexing alone sends nothing ----------
  await pass();
  assert.equal(calls.length, 0, "switching Indexing on makes no call to Twelve Labs");

  // ---------- The estimate: reads, sends nothing ----------
  const first = await estimate();
  assert.equal(first.measuring, false);
  assert.equal(first.found, 4, "four video files; the text file isn't one");
  assert.equal(first.measured, 4);
  assert.equal(first.clips, 2, "the copy of A001 counts once; the short one is left out");
  assert.equal(first.seconds, 120);
  assert.equal(first.uploadBytes, 2 * estimateCopyBytes(60));
  assert.equal(first.sent, 0);
  assert.deepEqual(first.left, [{ reason: "Shorter than 4 seconds", count: 1 }]);
  assert.equal(calls.length, 0, "an estimate makes no call to Twelve Labs");
  assert.equal(copiesMade.length, 0);
  await assert.rejects(content.estimate(ref("Elsewhere")), isError("invalid"));

  // ---------- Send: copy → upload → check → index ----------
  assert.deepEqual(await content.send(ref("Project")), { queued: 2 });
  await content.idle();
  const sentStatus = content.status();
  assert.equal(sentStatus.ready, 2);
  assert.equal(sentStatus.waiting + sentStatus.working + sentStatus.failed, 0);
  assert.equal(sentStatus.storedBytes, 2 * COPY.length);
  assert.equal(sentStatus.current, null);
  assert.equal(uploads.length, 2);
  assert.equal(calls.filter((c) => c === "POST /indexes").length, 1, "one index, made once");
  for (const upload of uploads) {
    assert.match(upload.filename, /^[0-9a-f]{40}\.mp4$/, "Twelve Labs isn't told the file's name");
    assert.equal(upload.bytes, COPY.length, "the small copy is sent, not the original");
    assert.equal(upload.method, "direct");
    assert.equal(upload.hls, "false");
    assert.equal(upload.thumbnail, "false");
    assert.match(upload.meta, /^\{"vault_key":"[0-9a-f]{40}"\}$/);
  }
  assert.deepEqual(
    await fs.readdir(tempDir).catch(() => []),
    [],
    "the copy is removed after upload",
  );

  const second = await estimate();
  assert.equal(second.clips, 0);
  assert.equal(second.sent, 2);
  assert.deepEqual(await content.send(ref("Project")), { queued: 0 });
  await content.idle();
  assert.equal(uploads.length, 2, "nothing is sent twice");

  // ---------- A renamed file is the same clip ----------
  await fs.rename(path.join(mount, "Project/A002.mov"), path.join(mount, "Project/renamed.mov"));
  await pass();
  const afterRename = await estimate();
  assert.equal(afterRename.clips, 0, "the renamed clip isn't offered again");
  assert.equal(afterRename.sent, 2);
  assert.equal(uploads.length, 2);
  assert.deepEqual(deleted, [], "and its copy at Twelve Labs is kept");

  // ---------- A file that is gone: its stored copy is removed, once no copy of it is left ----------
  await fs.rm(path.join(mount, "Project/A001.mov"));
  await pass();
  assert.deepEqual(deleted, [], "the same clip is still in Project/dup");
  assert.equal(content.status().ready, 2);
  await fs.rm(path.join(mount, "Project/dup/A001_copy.mov"));
  await pass();
  assert.equal(deleted.length, 1, "now nothing holds it: removed from Twelve Labs");
  assert.equal(content.status().ready, 1);

  // ---------- Twelve Labs refuses a clip ----------
  await write("Project/B001.mov", "third clip ".repeat(50));
  await pass();
  assert.equal((await estimate()).clips, 1);
  intercept = (method, route) =>
    method === "POST" && route === "/assets"
      ? json(400, { code: "video_resolution_too_low", message: "Too small" })
      : null;
  assert.deepEqual(await content.send(ref("Project")), { queued: 1 });
  await content.idle();
  assert.equal(content.status().failed, 1);
  assert.equal(store.clipsIn(["failed"], 10)[0]?.error, "The picture is too small for Twelve Labs");
  assert.equal((await estimate()).clips, 1, "a failed clip can be sent again");
  intercept = null;
  content.control("retry");
  await content.idle();
  assert.equal(content.status().failed, 0);
  assert.equal(content.status().ready, 2);

  // ---------- Twelve Labs is busy, then unreachable: the clip waits, and gets there ----------
  await write("Project/C001.mov", "fourth clip ".repeat(50));
  await pass();
  await estimate();
  let busyOnce = true;
  intercept = (method, route) => {
    if (busyOnce && method === "GET" && route.startsWith("/assets/")) {
      busyOnce = false;
      return json(429, { code: "too_many_requests" }, { "retry-after": "0" });
    }
    return null;
  };
  await content.send(ref("Project"));
  await content.idle();
  assert.equal(content.status().ready, 3);
  assert.equal(content.status().note, null);

  await write("Project/D001.mov", "fifth clip ".repeat(50));
  await pass();
  await estimate();
  let downFor = 2;
  intercept = () => (downFor-- > 0 ? "down" : null);
  await content.send(ref("Project"));
  await content.idle();
  assert.equal(content.status().ready, 4, "sent once Twelve Labs could be reached again");
  assert.equal(content.status().failed, 0, "being offline is never held against a clip");
  intercept = null;

  // ---------- Paused: nothing new is sent ----------
  await write("Project/E001.mov", "sixth clip ".repeat(50));
  await pass();
  await estimate();
  assert.equal(content.control("pause").paused, true);
  const uploadsBefore = uploads.length;
  await content.send(ref("Project"));
  await content.idle();
  assert.equal(uploads.length, uploadsBefore);
  assert.equal(content.status().waiting, 1);
  content.control("resume");
  await content.idle();
  assert.equal(content.status().ready, 5);

  // ---------- The person's files were only read ----------
  assert.equal(
    await fs.readFile(path.join(mount, "Project/renamed.mov"), "utf8"),
    "second clip ".repeat(50),
  );
  assert.equal(await fs.readFile(path.join(mount, "Elsewhere/Z001.mov"), "utf8"), "never indexed");
  assert.ok(
    !copiesMade.includes("Z001.mov"),
    "a file outside indexed folders is never even copied",
  );
  assert.deepEqual((await fs.readdir(path.join(mount, "Project"))).sort(), [
    "B001.mov",
    "C001.mov",
    "D001.mov",
    "E001.mov",
    "dup",
    "notes.txt",
    "renamed.mov",
    "short.mov",
  ]);

  // ---------- Stop Indexing: asked first, then every stored copy is removed ----------
  assert.equal(content.sentUnder(ref("Project")), 5);
  const deletedBefore = deleted.length;
  await ops.setIndexing(ref("Project"), "off");
  await ops.indexingIdle();
  await content.idle();
  assert.deepEqual(confirms, ["Stop indexing this folder?"]);
  assert.equal(deleted.length - deletedBefore, 5);
  const end = content.status();
  assert.equal(end.ready + end.waiting + end.working + end.failed, 0);
  assert.equal(end.storedBytes, 0);
  assert.equal(content.sentUnder(ref("Project")), 0);

  // ---------- The audit log: every call, and nothing that was in one ----------
  await audit.idle();
  const text = await fs.readFile(auditFile, "utf8");
  const lines = text.trim().split("\n");
  assert.ok(lines.length >= calls.length, "every call has a line");
  const purposes = new Set<string>();
  for (const line of lines) purposes.add(aiAuditLineSchema.parse(JSON.parse(line)).purpose);
  for (const purpose of [
    "create-index",
    "upload",
    "check-upload",
    "index",
    "check-index",
    "remove",
  ]) {
    assert.ok(purposes.has(purpose), `the log has a "${purpose}" line`);
  }
  for (const secret of [KEY, "A001", "renamed", "x-api-key", "vault_key", "https://"]) {
    assert.ok(!text.includes(secret), `the audit log must not hold "${secret}"`);
  }
  const upload = lines
    .map((l) => aiAuditLineSchema.parse(JSON.parse(l)))
    .find((l) => l.purpose === "upload" && l.ok);
  assert.deepEqual(upload?.usage, { bytes: COPY.length, seconds: 60, searches: 0 });
} finally {
  content.stop();
  await ops.indexingIdle();
  store.close();
  catalog.close();
  await fs.rm(root, { recursive: true, force: true });
}

console.log("content: ok");
