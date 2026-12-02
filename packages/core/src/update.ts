import { z } from "zod";

// "Check for Updates": what the update feed says, and how it compares with the
// running version. The network call and the dialog live in the desktop main
// process; this file is the part worth testing.

const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

/** The JSON a release feed serves: the newest version and where to get it. */
export const updateManifestSchema = z.object({
  version: z.string().regex(SEMVER, "Not a version like 1.2.3"),
  /** Where the installer or release page is. HTTPS only. */
  url: z
    .string()
    .max(2048)
    .url()
    // https only, and no "user:password@" in front of the host.
    .refine((u) => /^https:\/\/[^/@?#\s]+(?:[/?#]|$)/.test(u), "Must be a plain https address"),
  notes: z.string().max(8000).optional(),
  releasedAt: z.string().max(64).optional(),
});
export type UpdateManifest = z.infer<typeof updateManifestSchema>;

export type UpdateCheckResult =
  | { status: "notConfigured"; current: string }
  | { status: "upToDate"; current: string }
  | { status: "available"; current: string; version: string; url: string; notes: string | null }
  | { status: "failed"; current: string; reason: "network" | "invalid" };

interface ParsedVersion {
  core: [number, number, number];
  pre: string[];
}

function parseVersion(version: string): ParsedVersion | null {
  if (!SEMVER.test(version)) return null;
  const dash = version.indexOf("-");
  const corePart = dash < 0 ? version : version.slice(0, dash);
  const prePart = dash < 0 ? "" : version.slice(dash + 1);
  const [major = 0, minor = 0, patch = 0] = corePart.split(".").map(Number);
  return { core: [major, minor, patch], pre: prePart ? prePart.split(".") : [] };
}

/** Semantic-version order: -1 when `a` is older than `b`, 0 when equal, 1 when newer. Unreadable versions are equal. */
export function compareVersions(a: string, b: string): -1 | 0 | 1 {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x || !y) return 0;
  for (let i = 0; i < 3; i += 1) {
    const diff = (x.core[i] ?? 0) - (y.core[i] ?? 0);
    if (diff !== 0) return diff < 0 ? -1 : 1;
  }
  // 1.0.0 is newer than 1.0.0-beta.
  if (x.pre.length === 0 && y.pre.length === 0) return 0;
  if (x.pre.length === 0) return 1;
  if (y.pre.length === 0) return -1;
  const length = Math.max(x.pre.length, y.pre.length);
  for (let i = 0; i < length; i += 1) {
    const p = x.pre[i];
    const q = y.pre[i];
    if (p === undefined) return -1;
    if (q === undefined) return 1;
    if (p === q) continue;
    const pNumeric = /^\d+$/.test(p);
    const qNumeric = /^\d+$/.test(q);
    if (pNumeric && qNumeric) return Number(p) < Number(q) ? -1 : 1;
    if (pNumeric) return -1;
    if (qNumeric) return 1;
    return p < q ? -1 : 1;
  }
  return 0;
}

/**
 * Release notes as plain text for a dialog. GitHub serves them as HTML (or, for
 * several versions at once, a list of { version, note }); anything else gives null.
 */
export function plainReleaseNotes(raw: unknown, max = 2000): string | null {
  let html: string;
  if (typeof raw === "string") {
    html = raw;
  } else if (Array.isArray(raw)) {
    html = raw
      .map((item: unknown) =>
        typeof item === "object" && item !== null && "note" in item && typeof item.note === "string"
          ? item.note
          : "",
      )
      .join("\n");
  } else {
    return null;
  }
  const text = html
    // Line breaks in the HTML source between tags mean nothing; only the tags do.
    .replace(/>\s+</g, "><")
    .replace(/<\/h[1-6]\b[^>]*>/gi, "\n\n")
    .replace(/<(br|\/p|\/li|\/ul|\/ol)\b[^>]*>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "- ")
    .replace(/<[^>]*>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (text === "") return null;
  return text.length > max ? `${text.slice(0, max).trimEnd()}…` : text;
}

/** Decide what a downloaded feed means for the version that's running. */
export function evaluateManifest(raw: unknown, current: string): UpdateCheckResult {
  const parsed = updateManifestSchema.safeParse(raw);
  if (!parsed.success) return { status: "failed", current, reason: "invalid" };
  const manifest = parsed.data;
  if (compareVersions(manifest.version, current) <= 0) return { status: "upToDate", current };
  return {
    status: "available",
    current,
    version: manifest.version,
    url: manifest.url,
    notes: manifest.notes ?? null,
  };
}
