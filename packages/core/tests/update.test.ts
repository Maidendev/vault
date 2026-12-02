import assert from "node:assert/strict";
import { compareVersions, evaluateManifest, plainReleaseNotes, updateManifestSchema } from "../src";
import { test } from "./_harness";

test("versions compare by number, not by text", () => {
  assert.equal(compareVersions("1.2.3", "1.2.3"), 0);
  assert.equal(compareVersions("1.10.0", "1.9.9"), 1);
  assert.equal(compareVersions("0.9.0", "1.0.0"), -1);
  assert.equal(compareVersions("2.0.0", "1.99.99"), 1);
});

test("a release beats its own pre-release; pre-releases order sensibly", () => {
  assert.equal(compareVersions("1.0.0", "1.0.0-beta.2"), 1);
  assert.equal(compareVersions("1.0.0-beta.2", "1.0.0"), -1);
  assert.equal(compareVersions("1.0.0-beta.2", "1.0.0-beta.10"), -1);
  assert.equal(compareVersions("1.0.0-alpha", "1.0.0-beta"), -1);
  assert.equal(compareVersions("1.0.0-1", "1.0.0-alpha"), -1);
  assert.equal(compareVersions("1.0.0-beta", "1.0.0-beta.1"), -1);
  assert.equal(compareVersions("1.0.0-rc.1", "1.0.0-rc.1"), 0);
});

test("a version we can't read is never newer", () => {
  assert.equal(compareVersions("latest", "1.0.0"), 0);
  assert.equal(compareVersions("1.0", "1.0.0"), 0);
});

const feed = { version: "1.4.0", url: "https://example.test/vault/1.4.0", notes: "Faster grid." };

test("a newer version in the feed is offered", () => {
  assert.deepEqual(evaluateManifest(feed, "1.3.9"), {
    status: "available",
    current: "1.3.9",
    version: "1.4.0",
    url: "https://example.test/vault/1.4.0",
    notes: "Faster grid.",
  });
  const noNotes = evaluateManifest({ version: "1.4.0", url: feed.url }, "0.0.0");
  assert.equal(noNotes.status === "available" && noNotes.notes, null);
});

test("the same or an older version in the feed means up to date", () => {
  assert.deepEqual(evaluateManifest(feed, "1.4.0"), { status: "upToDate", current: "1.4.0" });
  assert.deepEqual(evaluateManifest(feed, "2.0.0"), { status: "upToDate", current: "2.0.0" });
});

test("a feed that isn't well-formed, or points anywhere but https, is rejected", () => {
  for (const bad of [
    null,
    "1.4.0",
    {},
    { version: "1.4", url: feed.url },
    { version: "1.4.0", url: "http://example.test/vault" },
    { version: "1.4.0", url: "javascript:alert(1)" },
    { version: "1.4.0", url: "file:///C:/Windows/System32/calc.exe" },
    { version: "1.4.0", url: "https://user:secret@example.test/vault" },
    { version: "1.4.0", url: "https://@example.test/vault" },
    { version: "1.4.0", url: feed.url, notes: "x".repeat(9000) },
  ]) {
    assert.deepEqual(evaluateManifest(bad, "1.0.0"), {
      status: "failed",
      current: "1.0.0",
      reason: "invalid",
    });
  }
  assert.equal(updateManifestSchema.safeParse(feed).success, true);
});

test("release notes from GitHub become plain text", () => {
  assert.equal(
    plainReleaseNotes(
      "<h2>What's new</h2>\n<ul>\n<li>Plays ProRes &amp; DNxHR</li>\n<li>Image sequences</li>\n</ul>",
    ),
    "What's new\n\n- Plays ProRes & DNxHR\n- Image sequences",
  );
  assert.equal(plainReleaseNotes("Fixed <b>a</b> bug<br>Second line"), "Fixed a bug\nSecond line");
  // Several versions at once: the notes are joined.
  assert.equal(
    plainReleaseNotes([
      { version: "1.1.0", note: "<p>One</p>" },
      { version: "1.0.5", note: "Two" },
    ]),
    "One\n\nTwo",
  );
  // Nothing readable is null; markup can't smuggle in a tag.
  assert.equal(plainReleaseNotes(null), null);
  assert.equal(plainReleaseNotes(""), null);
  assert.equal(plainReleaseNotes("<script></script>"), null);
  assert.equal(plainReleaseNotes("<img src=x onerror=alert(1)>hi"), "hi");
  // Long notes are cut.
  const cut = plainReleaseNotes("x".repeat(3000), 100);
  assert.ok(cut !== null && cut.length === 101 && cut.endsWith("…"));
});
