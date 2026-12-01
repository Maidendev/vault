import assert from "node:assert/strict";
import { posterArgs } from "../src/main/media/ffmpeg";

// Unit tests never run ffmpeg: they check the argument list it would be given.

const args = posterArgs("F:\\Media\\Day 03\\clip one.mov", 321, 3);

// An argument array, one value per element: the path is a single element even with spaces.
assert.equal(args[args.indexOf("-i") + 1], "file:F:\\Media\\Day 03\\clip one.mov");
assert.equal(args[args.indexOf("-ss") + 1], "3");
// Only the file and our pipe may be opened: a playlist inside a "video" can't fetch a URL.
assert.equal(args[args.indexOf("-protocol_whitelist") + 1], "file,pipe");
assert.ok(args.indexOf("-protocol_whitelist") < args.indexOf("-i"));
// Seeking comes before the input, which is what makes it fast.
assert.ok(args.indexOf("-ss") < args.indexOf("-i"));

// Sizes are rounded to even numbers and fit the longest side either way up.
const filter = args[args.indexOf("-vf") + 1] ?? "";
assert.ok(filter.includes("min(322,iw)") && filter.includes("min(322,ih)"), filter);
assert.ok(filter.includes("-2"), "the short side is made even by ffmpeg");

// One JPEG on stdout, nothing else, never waiting for a keypress.
assert.deepEqual(args.slice(-5), ["-f", "image2pipe", "-c:v", "mjpeg", "pipe:1"]);
assert.ok(args.includes("-nostdin") && args.includes("-an") && args.includes("-sn"));
assert.equal(args[args.indexOf("-frames:v") + 1], "1");

// No seek for the first frame (and for stills).
assert.ok(!posterArgs("a.png", 160, 0).includes("-ss"));

// A name that looks like a protocol or an option stays a plain file.
const sneaky = posterArgs("concat:a|b", 160, 0);
assert.equal(sneaky[sneaky.indexOf("-i") + 1], "file:concat:a|b");
const dashed = posterArgs("-i", 160, 0);
assert.equal(dashed[dashed.indexOf("-i") + 1], "file:-i");

// Tiny requests still produce a valid even size.
assert.ok((posterArgs("a.png", 1, 0).find((a) => a.startsWith("scale=")) ?? "").includes("min(2,"));
