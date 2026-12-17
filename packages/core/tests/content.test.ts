import assert from "node:assert/strict";
import {
  aiAuditLineSchema,
  clipProblem,
  contentStatusSchema,
  estimateCopyBytes,
  storageUsdPerMonth,
  tlAssetSchema,
  tlErrorCode,
  tlErrorSchema,
  tlIndexedAssetSchema,
  tlReasonText,
} from "../src";
import { test } from "./_harness";

test("an hour of footage is about 225 MB to send, and about a cent and a half a month to keep", () => {
  assert.equal(estimateCopyBytes(3600), 225_000_000);
  assert.equal(estimateCopyBytes(0), 0);
  assert.equal(estimateCopyBytes(-5), 0);
  assert.ok(Math.abs(storageUsdPerMonth(225_000_000) - 0.014625) < 1e-9);
  // 1k hours: about 225 GB and about $15 a month.
  assert.ok(Math.abs(storageUsdPerMonth(estimateCopyBytes(3_600_000)) - 14.625) < 1e-6);
});

test("clips Twelve Labs would refuse are caught before anything is sent", () => {
  const ok = { seconds: 60, width: 1920, height: 1080, hasVideo: true };
  assert.equal(clipProblem(ok), null);
  assert.equal(clipProblem({ ...ok, width: 1080, height: 1920 }), null, "upright is fine");
  assert.equal(clipProblem({ ...ok, hasVideo: false }), "No picture in the file");
  assert.equal(clipProblem({ ...ok, seconds: null }), "Couldn't be read");
  assert.equal(clipProblem({ ...ok, width: null }), "Couldn't be read");
  assert.equal(clipProblem({ ...ok, seconds: 3.9 }), "Shorter than 4 seconds");
  assert.equal(clipProblem({ ...ok, seconds: 4 }), null);
  assert.equal(clipProblem({ ...ok, seconds: 4 * 3600 + 1 }), "Longer than 4 hours");
  assert.equal(clipProblem({ ...ok, width: 2600, height: 1080 }), "Wider or taller than 2.4 to 1");
  assert.equal(clipProblem({ ...ok, width: 2592, height: 1080 }), null, "2.4 to 1 exactly");
  // The copy has to fit one 200 MB upload.
  assert.equal(clipProblem({ ...ok, seconds: 45 * 60 }), null);
  assert.equal(
    clipProblem({ ...ok, seconds: 55 * 60 }),
    "Longer than about 49 minutes (not supported yet)",
  );
});

test("Twelve Labs' answers are read from saved JSON, refusals included", () => {
  // Shapes as on Twelve Labs' v1.3 pages (read 16 Dec 2026); extra fields are ignored.
  const asset = tlAssetSchema.parse({
    _id: "6941f0c2a1b2c3d4e5f60718",
    method: "direct",
    status: "failed",
    filename: "x.mp4",
    file_type: "video/mp4",
    created_at: "2026-12-17T10:00:00Z",
    error: { code: "video_resolution_too_low", message: "Resolution is too low" },
  });
  assert.equal(asset.status, "failed");
  assert.equal(tlErrorCode(asset.error), "video_resolution_too_low");
  assert.equal(tlErrorCode("video_file_broken"), "video_file_broken");
  assert.equal(tlErrorCode(undefined), null);
  assert.equal(tlErrorCode({ nothing: true }), null);
  assert.equal(tlAssetSchema.safeParse({ _id: "a", status: "exploded" }).success, false);

  for (const status of ["pending", "queued", "validating", "indexing", "ready", "failed"]) {
    assert.equal(tlIndexedAssetSchema.parse({ _id: "i1", status }).status, status);
  }
  assert.equal(tlIndexedAssetSchema.safeParse({ status: "ready" }).success, false);

  const busy = tlErrorSchema.parse({ code: "too_many_requests", message: "Slow down" });
  assert.equal(tlReasonText(busy.code), "Twelve Labs is busy");
  assert.equal(
    tlReasonText("video_resolution_too_low"),
    "The picture is too small for Twelve Labs",
  );
  assert.equal(tlReasonText("something_new"), "Twelve Labs refused it (something_new)");
});

test("an audit line can't carry anything but the listed fields", () => {
  const line = {
    at: "2026-12-17T10:00:00.000Z",
    vendor: "twelvelabs" as const,
    model: "marengo3.0",
    purpose: "upload" as const,
    usage: { bytes: 1000, seconds: 60, searches: 0 },
    durationMs: 1200,
    requestHash: "a".repeat(64),
    status: 201,
    ok: true,
  };
  assert.deepEqual(aiAuditLineSchema.parse(line), line);
  for (const extra of ["key", "query", "url", "filename", "apiKey"]) {
    assert.equal(
      aiAuditLineSchema.safeParse({ ...line, [extra]: "x" }).success,
      false,
      `"${extra}" must be refused`,
    );
  }
  assert.equal(aiAuditLineSchema.safeParse({ ...line, requestHash: "plain text" }).success, false);
});

test("the status the page is shown has no place for a key", () => {
  const status = {
    available: true,
    paused: false,
    waiting: 1,
    working: 2,
    ready: 3,
    failed: 0,
    storedBytes: 10,
    current: null,
    note: null,
  };
  // Unknown fields are dropped on the way through the bridge.
  assert.deepEqual(contentStatusSchema.parse({ ...status, key: "tlk_x" }), status);
});
