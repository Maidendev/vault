import assert from "node:assert/strict";
import {
  THUMB_PIXELS,
  buildMediaUrl,
  canBrowserShowImage,
  hasPoster,
  imageSizeFromHeader,
  isServableKind,
  mayPlayNatively,
  mimeForName,
  parseByteRange,
  parseMediaUrl,
  thumbSizeFor,
} from "../src";
import { test } from "./_harness";

test("media URLs round-trip names with spaces, symbols and accents", () => {
  for (const path of [
    "Projects/Dailies/A001_C002.mov",
    "Day 03/clip #4 (final) 100%.mp4",
    "Études/café?.jpg",
    "a/b/c/d/e/f.png",
  ]) {
    const file = buildMediaUrl({ kind: "file", volumeId: "win-1A2B3C4D", path });
    assert.deepEqual(parseMediaUrl(file), { kind: "file", volumeId: "win-1A2B3C4D", path });
    const thumb = buildMediaUrl({ kind: "thumb", size: "medium", volumeId: "uuid-9F/3", path });
    assert.deepEqual(parseMediaUrl(thumb), {
      kind: "thumb",
      size: "medium",
      volumeId: "uuid-9F/3",
      path,
    });
  }
});

test("a query or fragment on the URL is ignored", () => {
  assert.deepEqual(parseMediaUrl("vault-media://file/v1/a/b.mp4?t=3#x"), {
    kind: "file",
    volumeId: "v1",
    path: "a/b.mp4",
  });
});

test("media URLs that aren't ours, or that climb, are refused", () => {
  for (const bad of [
    "https://file/v1/a.mp4",
    "vault-media://other/v1/a.mp4",
    "vault-media://file/v1",
    "vault-media://file/",
    "vault-media://file/v1/../secret.txt",
    "vault-media://file/v1/%2E%2E/secret.txt",
    "vault-media://file/v1/a%2Fb.mp4",
    "vault-media://file/v1/a%5Cb.mp4",
    "vault-media://file/v1/%00.mp4",
    "vault-media://file/v1/%E0%A4%A.mp4",
    "vault-media://thumb/huge/v1/a.png",
    "vault-media://thumb/small",
  ]) {
    assert.equal(parseMediaUrl(bad), null, bad);
  }
});

test("byte ranges", () => {
  assert.equal(parseByteRange(null, 1000), null);
  assert.deepEqual(parseByteRange("bytes=0-99", 1000), { start: 0, end: 99 });
  assert.deepEqual(parseByteRange("bytes=900-", 1000), { start: 900, end: 999 });
  assert.deepEqual(parseByteRange("bytes=-100", 1000), { start: 900, end: 999 });
  assert.deepEqual(parseByteRange("bytes=-5000", 1000), { start: 0, end: 999 });
  assert.deepEqual(parseByteRange("bytes=0-5000", 1000), { start: 0, end: 999 });
  assert.equal(parseByteRange("bytes=1000-", 1000), "unsatisfiable");
  assert.equal(parseByteRange("bytes=-0", 1000), "unsatisfiable");
  assert.equal(parseByteRange("bytes=0-", 0), "unsatisfiable");
  // Not acted on: the whole file is sent instead.
  assert.equal(parseByteRange("bytes=5-2", 1000), null);
  assert.equal(parseByteRange("bytes=0-1,5-6", 1000), null);
  assert.equal(parseByteRange("bytes=-", 1000), null);
  assert.equal(parseByteRange("items=0-1", 1000), null);
});

test("what the window can show as it is", () => {
  assert.equal(mimeForName("Clip.MOV"), "video/mp4");
  assert.equal(mimeForName("a.wav"), "audio/wav");
  assert.equal(mimeForName("a.tif"), null);
  assert.equal(mimeForName("README"), null);
  assert.equal(canBrowserShowImage("Photo.JPG"), true);
  assert.equal(canBrowserShowImage("scan.tiff"), false);
  assert.equal(canBrowserShowImage("frame.exr"), false);
  assert.equal(mayPlayNatively("a.mp4", "video"), true);
  assert.equal(mayPlayNatively("a.mxf", "video"), false);
  assert.equal(mayPlayNatively("a.aiff", "audio"), false);
  assert.equal(mayPlayNatively("a.flac", "audio"), true);
  assert.equal(mayPlayNatively("a.png", "image"), false);
  assert.equal(hasPoster("video"), true);
  assert.equal(hasPoster("document"), false);
  assert.equal(isServableKind("image"), true);
  assert.equal(isServableKind("document"), false);
  assert.equal(isServableKind("folder"), false);
});

test("image size from the header, without decoding", () => {
  // PNG: signature, then IHDR with width 40000 and height 30000.
  const png = new Uint8Array(33);
  png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  png.set([0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52], 8);
  png.set([0, 0, 0x9c, 0x40, 0, 0, 0x75, 0x30], 16);
  assert.deepEqual(imageSizeFromHeader(png), { width: 40000, height: 30000 });

  // JPEG: an APP0 segment (length 16) to skip, then a baseline frame 1344 wide, 762 high.
  const jpeg = new Uint8Array(2 + 18 + 19);
  jpeg.set([0xff, 0xd8], 0);
  jpeg.set([0xff, 0xe0, 0x00, 0x10], 2);
  jpeg.set([0xff, 0xc0, 0x00, 0x11, 0x08, 0x02, 0xfa, 0x05, 0x40], 20);
  assert.deepEqual(imageSizeFromHeader(jpeg), { width: 1344, height: 762 });

  // Unreadable or not an image: null, never a guess.
  assert.equal(imageSizeFromHeader(new Uint8Array(0)), null);
  assert.equal(imageSizeFromHeader(new Uint8Array([1, 2, 3, 4, 5, 6])), null);
  assert.equal(imageSizeFromHeader(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0xff, 0xff])), null);
  assert.equal(imageSizeFromHeader(png.subarray(0, 20)), null);
});

test("the picture tier follows the card size and screen sharpness", () => {
  assert.equal(thumbSizeFor(100, 1), "small");
  assert.equal(thumbSizeFor(160, 1), "small");
  assert.equal(thumbSizeFor(200, 1), "medium");
  assert.equal(thumbSizeFor(200, 2), "large");
  assert.equal(thumbSizeFor(900, 2), "large");
  assert.equal(thumbSizeFor(100, 0.5), "small");
  assert.ok(THUMB_PIXELS.small < THUMB_PIXELS.medium && THUMB_PIXELS.large < THUMB_PIXELS.preview);
});
