import assert from "node:assert/strict";
import {
  parseTemplate,
  planRename,
  renamePlanSchema,
  utf8ByteLength,
  type RenameItem,
  type RenameRule,
} from "../src";
import { test } from "./_harness";

const rule = (over: Partial<RenameRule> = {}): RenameRule => ({
  template: "{original}",
  case: "keep",
  spaces: "keep",
  counterStart: 1,
  find: null,
  replace: null,
  regex: false,
  onDisk: true,
  ...over,
});

const item = (name: string, meta: RenameItem["meta"] = {}, isFolder = false): RenameItem => ({
  ref: { sourceId: "local", volumeId: "vol", path: `Dailies/${name}` },
  name,
  meta,
  isFolder,
});

const dailies = { project: "HL", date: "20261126", reel: "A003", clip: "C012" };

test("template renders from metadata and keeps the extension", () => {
  const plan = planRename(
    [item("A003_C012_0412XY.mov", dailies)],
    rule({ template: "{project}_{date}_{reel}_{clip}" }),
    { existingNames: ["A003_C012_0412XY.mov"] },
  );
  assert.deepEqual(plan.rows[0], {
    item: { sourceId: "local", volumeId: "vol", path: "Dailies/A003_C012_0412XY.mov" },
    from: "A003_C012_0412XY.mov",
    to: "HL_20261126_A003_C012.mov",
    status: "ok",
    reason: null,
  });
  renamePlanSchema.parse(plan);
});

test("a missing token value leaves the row unchanged with a reason, never an empty segment", () => {
  const plan = planRename(
    [item("clip.mov", { ...dailies, reel: undefined }), item("b.mov", { ...dailies, reel: "  " })],
    rule({ template: "{project}_{date}_{reel}_{clip}" }),
    { existingNames: [] },
  );
  for (const row of plan.rows) {
    assert.equal(row.status, "unchanged");
    assert.equal(row.to, row.from);
    assert.match(row.reason ?? "", /\{reel\}/);
    assert.ok(!row.to.includes("__"));
  }
});

test("{counter:3} pads and honours counterStart", () => {
  const plan = planRename(
    [item("a.mov"), item("b.mov"), item("c.mov")],
    rule({ template: "shot_{counter:3}", counterStart: 7 }),
    { existingNames: [] },
  );
  assert.deepEqual(
    plan.rows.map((r) => r.to),
    ["shot_007.mov", "shot_008.mov", "shot_009.mov"],
  );
});

test("the counter grows past its padding and skips rows that can't be named", () => {
  const plan = planRename(
    [item("a.mov", { scene: "12" }), item("b.mov"), item("c.mov", { scene: "12" })],
    rule({ template: "{scene}_{counter:1}", counterStart: 9 }),
    { existingNames: [] },
  );
  assert.deepEqual(
    plan.rows.map((r) => [r.to, r.status]),
    [
      ["12_9.mov", "ok"],
      ["b.mov", "unchanged"],
      ["12_10.mov", "ok"],
    ],
  );
});

test("two rows with the same new name: the second gets _2 and clashResolved", () => {
  const plan = planRename(
    [
      item("a.mov", { project: "HL" }),
      item("b.mov", { project: "HL" }),
      item("c.mov", { project: "HL" }),
    ],
    rule({ template: "{project}" }),
    { existingNames: ["a.mov", "b.mov", "c.mov"] },
  );
  assert.deepEqual(
    plan.rows.map((r) => [r.to, r.status]),
    [
      ["HL.mov", "ok"],
      ["HL_2.mov", "clashResolved"],
      ["HL_3.mov", "clashResolved"],
    ],
  );
  assert.equal(plan.rows[1].reason, "Clash · suffix added");
});

test("a new name equal to a file outside the batch is a clash", () => {
  const plan = planRename([item("a.mov", { project: "HL" })], rule({ template: "{project}" }), {
    existingNames: ["a.mov", "hl.MOV", "HL_2.mov"],
  });
  // Case-insensitive by default, and the suffix skips names that are taken too.
  assert.deepEqual([plan.rows[0].to, plan.rows[0].status], ["HL_3.mov", "clashResolved"]);

  const strict = planRename([item("a.mov", { project: "HL" })], rule({ template: "{project}" }), {
    existingNames: ["a.mov", "hl.MOV"],
    caseSensitive: true,
  });
  assert.deepEqual([strict.rows[0].to, strict.rows[0].status], ["HL.mov", "ok"]);
});

test("a row never takes another batch file's current name", () => {
  const plan = planRename(
    [item("b.mov", { clip: "a" }), item("a.mov", { clip: "c" })],
    rule({ template: "{clip}" }),
    { existingNames: ["a.mov", "b.mov"] },
  );
  assert.deepEqual(
    plan.rows.map((r) => [r.to, r.status]),
    [
      ["a_2.mov", "clashResolved"],
      ["c.mov", "ok"],
    ],
  );
});

test("characters illegal on Windows or macOS are replaced", () => {
  const plan = planRename(
    [
      item("a.mov", { project: 'H\\L/1:2*3?4"5<6>7|8' }),
      item("b.mov", { project: "A\u0001B\u001fC\u007fD" }),
    ],
    rule({ template: "{project}" }),
    { existingNames: [] },
  );
  assert.equal(plan.rows[0].to, "H_L_1_2_3_4_5_6_7_8.mov");
  assert.equal(plan.rows[1].to, "A_B_C_D.mov");
  assert.equal(plan.rows[0].status, "ok");
});

test("leading spaces and trailing dots and spaces are trimmed", () => {
  const plan = planRename(
    [item("a.mov", { project: "  Harbor Lights. . " })],
    rule({ template: "{project}" }),
    {
      existingNames: [],
    },
  );
  assert.equal(plan.rows[0].to, "Harbor Lights.mov");
});

test("names over 255 bytes are invalid", () => {
  const ok = planRename(
    [item("a.mov", { project: "x".repeat(251) })],
    rule({ template: "{project}" }),
    {
      existingNames: [],
    },
  );
  assert.equal(ok.rows[0].status, "ok");
  assert.equal(utf8ByteLength(ok.rows[0].to), 255);

  const long = planRename(
    [item("a.mov", { project: "x".repeat(252) })],
    rule({ template: "{project}" }),
    {
      existingNames: [],
    },
  );
  assert.equal(long.rows[0].status, "invalid");
  assert.equal(long.rows[0].to, "a.mov");

  // 130 two-byte characters are 260 bytes although only 130 characters.
  const accents = planRename(
    [item("a.mov", { project: "é".repeat(130) })],
    rule({ template: "{project}" }),
    {
      existingNames: [],
    },
  );
  assert.equal(accents.rows[0].status, "invalid");
  assert.match(accents.rows[0].reason ?? "", /255 bytes/);
});

test("case options change the stem, not the extension", () => {
  const upper = planRename([item("Day 3 select.mov")], rule({ case: "upper" }), {
    existingNames: [],
  });
  assert.equal(upper.rows[0].to, "DAY 3 SELECT.mov");
  // Only the case changed: that isn't a clash with itself.
  assert.equal(upper.rows[0].status, "ok");
  const lower = planRename([item("Day 3 SELECT.MOV")], rule({ case: "lower" }), {
    existingNames: [],
  });
  assert.equal(lower.rows[0].to, "day 3 select.MOV");
});

test("spacing options", () => {
  const names = (spaces: RenameRule["spaces"]) =>
    planRename([item("my clip  one.mov")], rule({ spaces }), { existingNames: [] }).rows[0];
  assert.equal(names("underscore").to, "my_clip_one.mov");
  assert.equal(names("hyphen").to, "my-clip-one.mov");
  assert.equal(names("keep").status, "unchanged");
});

test("find and replace: plain text and regex", () => {
  const plain = planRename(
    [item("A003_C012.mov")],
    rule({ find: "C012", replace: "$1.x", regex: false }),
    { existingNames: [] },
  );
  assert.equal(plain.rows[0].to, "A003_$1.x.mov");

  const dots = planRename([item("a.b.c.mov")], rule({ find: ".", replace: "-", regex: false }), {
    existingNames: [],
  });
  assert.equal(dots.rows[0].to, "a-b-c.mov");

  const regex = planRename(
    [item("A003_C012.mov"), item("A004_C001.mov")],
    rule({ find: "^A(\\d+)_", replace: "CAM$1-", regex: true }),
    { existingNames: [] },
  );
  assert.deepEqual(
    regex.rows.map((r) => r.to),
    ["CAM003-C012.mov", "CAM004-C001.mov"],
  );
});

test("a bad regex is reported on every row, not thrown", () => {
  const plan = planRename(
    [item("a.mov"), item("b.mov")],
    rule({ find: "(", replace: "", regex: true }),
    {
      existingNames: [],
    },
  );
  assert.equal(plan.rows.length, 2);
  for (const row of plan.rows) {
    assert.equal(row.status, "invalid");
    assert.equal(row.to, row.from);
    assert.match(row.reason ?? "", /regular expression/);
  }
});

test("a template that can't be read is reported, not thrown", () => {
  for (const template of ["{nope}", "{reel", "{reel:3}", "{counter:0}", "{Counter}"]) {
    const plan = planRename([item("a.mov", dailies)], rule({ template }), { existingNames: [] });
    assert.equal(plan.rows[0].status, "invalid", template);
    assert.ok(plan.rows[0].reason, template);
  }
  assert.equal(parseTemplate("{project}_{counter:3}").ok, true);
});

test("the same name again is unchanged; reserved and empty names are invalid", () => {
  const same = planRename([item("a.mov")], rule(), { existingNames: ["a.mov"] });
  assert.equal(same.rows[0].status, "unchanged");

  const reserved = planRename(
    [item("a.mov", { project: "con" })],
    rule({ template: "{project}" }),
    {
      existingNames: [],
    },
  );
  assert.equal(reserved.rows[0].status, "invalid");

  const empty = planRename([item("a.mov", { project: "..." })], rule({ template: "{project}" }), {
    existingNames: [],
  });
  assert.equal(empty.rows[0].status, "invalid");
});

test("folders have no extension to keep", () => {
  const plan = planRename([item("Day 03.5", {}, true)], rule({ template: "{original}_selects" }), {
    existingNames: [],
  });
  assert.equal(plan.rows[0].to, "Day 03.5_selects");
});
