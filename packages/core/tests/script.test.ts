import assert from "node:assert/strict";
import {
  DEFAULT_SCENE_FOLDER_TEMPLATE,
  checkSceneFolderTemplate,
  createTranscriptMatcher,
  findSceneByNumber,
  matchSceneFromName,
  parseFdx,
  parseFountain,
  parseHeading,
  parsedScriptSchema,
  planSceneFolderRows,
  planSceneSortRows,
  sceneFolderName,
  sceneNumberInName,
  scriptFormatForName,
  type EntryRef,
  type Scene,
} from "../src";
import { test } from "./_harness";

const FOUNTAIN = `Title: Harbor Lights
Credit: Written by
Author: A. Writer

FADE IN:

INT. HARBOR OFFICE - NIGHT #14#

= Mara finds the ledger.

Rain on the windows. MARA opens the bottom drawer and takes out a *ledger*.

MARA
(quietly)
He kept two sets of books the whole time.

JONAS (O.S.)
Put it back where you found it, Mara.

CUT TO:

EXT. PIER / DOCK 9 - DAWN #15A#

Gulls. A boat engine coughs and dies. /* cut this line */

JONAS
The tide does not wait for anybody, least of all for me.

.THE LEDGER, CLOSE #16#

Columns of numbers.

INT./EXT. JONAS'S TRUCK - CONTINUOUS

They drive. [[check the stunt day]]

@McGREGOR
We never should have come back to this town at all.
`;

const FDX = `<?xml version="1.0" encoding="UTF-8" standalone="no" ?>
<FinalDraft DocumentType="Script" Template="No" Version="5">
  <Content>
    <Paragraph Type="Action"><Text>FADE IN:</Text></Paragraph>
    <Paragraph Number="14" Type="Scene Heading">
      <SceneProperties Length="2/8" Page="1" Title="">
        <Summary><Paragraph><Text>not script text</Text></Paragraph></Summary>
      </SceneProperties>
      <Text>INT. HARBOR OFFICE </Text><Text Style="Bold">- NIGHT</Text>
    </Paragraph>
    <Paragraph Type="Action"><Text>Rain &amp; wind. MARA opens the drawer.</Text></Paragraph>
    <Paragraph Type="Character"><Text>MARA</Text></Paragraph>
    <Paragraph Type="Parenthetical"><Text>(quietly)</Text></Paragraph>
    <Paragraph Type="Dialogue"><Text>He kept two sets of books the whole time.</Text></Paragraph>
    <Paragraph>
      <DualDialogue>
        <Paragraph Type="Character"><Text>JONAS</Text></Paragraph>
        <Paragraph Type="Dialogue"><Text>Put it back.</Text></Paragraph>
      </DualDialogue>
    </Paragraph>
    <Paragraph Number="15A" Type="Scene Heading"><Text>EXT. PIER - DAWN</Text></Paragraph>
    <Paragraph Type="Action"><Text>Gulls.</Text></Paragraph>
  </Content>
  <TitlePage>
    <Content>
      <Paragraph Type="Title"><Text>Harbor Lights</Text></Paragraph>
      <Paragraph Type="Scene Heading"><Text>INT. NOT A SCENE - DAY</Text></Paragraph>
    </Content>
  </TitlePage>
</FinalDraft>`;

test("a file name says which script format it is", () => {
  assert.equal(scriptFormatForName("Harbor Lights.fountain"), "fountain");
  assert.equal(scriptFormatForName("HL_v7.FDX"), "fdx");
  assert.equal(scriptFormatForName("Harbor Lights.pdf"), null);
  assert.equal(scriptFormatForName("notes.txt"), null);
});

test("a heading splits into setting, location and time of day", () => {
  assert.deepEqual(parseHeading("INT. HARBOR OFFICE - NIGHT"), {
    setting: "INT",
    location: "HARBOR OFFICE",
    timeOfDay: "NIGHT",
  });
  assert.deepEqual(parseHeading("EXT. PIER - DOCK 9 – DAWN"), {
    setting: "EXT",
    location: "PIER - DOCK 9",
    timeOfDay: "DAWN",
  });
  assert.equal(parseHeading("INT./EXT. TRUCK - DAY").setting, "INT/EXT");
  assert.equal(parseHeading("I/E CAR").setting, "INT/EXT");
  assert.equal(parseHeading("EST. CITY SKYLINE").setting, "EXT");
  assert.deepEqual(parseHeading("THE LEDGER, CLOSE"), {
    setting: "OTHER",
    location: "THE LEDGER, CLOSE",
    timeOfDay: null,
  });
  // "INTO" is a word, not a setting.
  assert.equal(parseHeading("INTO THE WOODS").setting, "OTHER");
});

test("Fountain: scenes, numbers, synopsis, characters and dialogue", () => {
  const { script, warnings } = parseFountain(FOUNTAIN);
  parsedScriptSchema.parse({ script, warnings });
  assert.equal(script.title, "Harbor Lights");
  assert.equal(script.format, "fountain");
  assert.deepEqual(
    script.scenes.map((s) => [s.index, s.number, s.heading]),
    [
      [1, "14", "INT. HARBOR OFFICE - NIGHT"],
      [2, "15A", "EXT. PIER / DOCK 9 - DAWN"],
      [3, "16", "THE LEDGER, CLOSE"],
      [4, null, "INT./EXT. JONAS'S TRUCK - CONTINUOUS"],
    ],
  );
  const office = script.scenes[0];
  assert.ok(office);
  // The writer's synopsis wins over the action lines; emphasis marks are gone.
  assert.equal(office.summary, "Mara finds the ledger.");
  assert.deepEqual(office.characters, ["MARA", "JONAS"]);
  assert.deepEqual(office.dialogue, [
    "He kept two sets of books the whole time.",
    "Put it back where you found it, Mara.",
  ]);
  // Cut text and notes never reach a summary; a transition isn't a character.
  assert.equal(script.scenes[1]?.summary, "Gulls. A boat engine coughs and dies.");
  assert.equal(script.scenes[3]?.summary, "They drive.");
  assert.deepEqual(script.scenes[3]?.characters, ["McGREGOR"]);
  assert.deepEqual(warnings, ["Some scenes have no scene number; those are counted in order."]);
});

test("Fountain: Windows line endings, and a script with no scenes", () => {
  const crlf = parseFountain(FOUNTAIN.replace(/\n/g, "\r\n"));
  assert.equal(crlf.script.scenes.length, 4);
  const none = parseFountain("Just some notes.\n\nNothing here is a scene.\n");
  assert.equal(none.script.scenes.length, 0);
  assert.deepEqual(none.warnings, ["No scene headings were found in this script."]);
});

test("Final Draft: paragraphs become scenes; the title page and scene properties are not script text", () => {
  const { script, warnings } = parseFdx(FDX);
  parsedScriptSchema.parse({ script, warnings });
  assert.equal(script.title, "Harbor Lights");
  assert.deepEqual(
    script.scenes.map((s) => [s.number, s.heading]),
    [
      ["14", "INT. HARBOR OFFICE - NIGHT"],
      ["15A", "EXT. PIER - DAWN"],
    ],
  );
  const office = script.scenes[0];
  assert.ok(office);
  assert.equal(office.summary, "Rain & wind. MARA opens the drawer.");
  assert.deepEqual(office.characters, ["MARA", "JONAS"]);
  assert.deepEqual(office.dialogue, ["He kept two sets of books the whole time.", "Put it back."]);
  assert.deepEqual(warnings, []);
  // Something that isn't a Final Draft file gives nothing, without throwing.
  assert.equal(parseFdx("<html><body>hello</body></html>").script.scenes.length, 0);
  assert.equal(parseFdx("<FinalDraft><Content><Paragraph Type=").script.scenes.length, 0);
});

const scenes: Scene[] = parseFountain(FOUNTAIN).script.scenes;

test("scene folder names are safe on Windows and macOS", () => {
  const [office, pier, , truck] = scenes;
  assert.ok(office && pier && truck);
  assert.equal(
    sceneFolderName(office, DEFAULT_SCENE_FOLDER_TEMPLATE),
    "014 INT. HARBOR OFFICE - NIGHT",
  );
  // The slash in a heading can't be in a name; the number keeps its letter.
  assert.equal(
    sceneFolderName(pier, DEFAULT_SCENE_FOLDER_TEMPLATE),
    "015A EXT. PIER - DOCK 9 - DAWN",
  );
  // A scene with no number uses its place in the script.
  assert.equal(
    sceneFolderName(truck, "Sc{number:2}_{location}_{time}"),
    "Sc04_JONAS'S TRUCK_CONTINUOUS",
  );
  assert.equal(sceneFolderName(truck, "{setting} {number}"), "INT-EXT 4");
  const odd: Scene = { ...office, number: null, index: 7, heading: 'WHO: "ME"? <3 ...' };
  assert.equal(sceneFolderName(odd, "{heading}"), "WHO_ _ME__ _3");
  assert.equal(sceneFolderName({ ...office, heading: "..." }, "{heading}"), "");
  const long = sceneFolderName({ ...office, heading: "É".repeat(300) }, "{heading}");
  assert.ok(new TextEncoder().encode(long).length <= 200);
});

test("a bad name pattern is explained, not used", () => {
  assert.equal(checkSceneFolderTemplate(DEFAULT_SCENE_FOLDER_TEMPLATE), null);
  assert.equal(checkSceneFolderTemplate("Scene {number}"), null);
  assert.match(checkSceneFolderTemplate("") ?? "", /Type a name/);
  assert.match(checkSceneFolderTemplate("{take}") ?? "", /isn't something/);
  assert.match(checkSceneFolderTemplate("{heading:3}") ?? "", /Only \{number\}/);
  assert.match(checkSceneFolderTemplate("Scenes {time}") ?? "", /same name/);
});

test("the folder plan reuses folders that exist and never shares one between two scenes", () => {
  const first = planSceneFolderRows(scenes, "{number:3} {heading}", []);
  assert.deepEqual(
    first.map((r) => r.status),
    ["create", "create", "create", "create"],
  );
  // Asked again once the folders exist (any letter case), nothing is left to make.
  const again = planSceneFolderRows(
    scenes,
    "{number:3} {heading}",
    first.map((r) => ({ name: r.name.toLowerCase(), isFolder: true })),
  );
  assert.deepEqual(
    again.map((r) => r.status),
    ["exists", "exists", "exists", "exists"],
  );

  // A scene whose pattern comes out empty is refused, not given a made-up name.
  const twins = planSceneFolderRows(scenes, "{setting}", []);
  assert.deepEqual(
    twins.map((r) => r.name),
    ["INT", "EXT", "", "INT-EXT"],
  );
  assert.equal(twins[2]?.status, "invalid");
  // Two scenes in the same place get two folders, and that holds on a second run.
  const same = planSceneFolderRows([scenes[0], scenes[0]] as Scene[], "{location}", [
    { name: "HARBOR OFFICE", isFolder: true },
    { name: "HARBOR OFFICE_2", isFolder: true },
  ]);
  assert.deepEqual(
    same.map((r) => [r.name, r.status, r.reason]),
    [
      ["HARBOR OFFICE", "exists", null],
      ["HARBOR OFFICE_2", "exists", "Another scene has the same name."],
    ],
  );
  // A file already using the name is never replaced by a folder.
  const blocked = planSceneFolderRows([scenes[0]] as Scene[], "{location}", [
    { name: "harbor office", isFolder: false },
  ]);
  assert.deepEqual(
    [blocked[0]?.name, blocked[0]?.status, blocked[0]?.reason],
    ["HARBOR OFFICE_2", "create", "A file with that name is already there."],
  );
});

test("scene numbers are read from file names, and camera names are left alone", () => {
  assert.deepEqual(sceneNumberInName("HL_Sc014_T03_A.mov"), {
    digits: "14",
    letters: "",
    take: "3",
    pattern: "tagged",
  });
  assert.deepEqual(sceneNumberInName("scene 15a take 2.mxf"), {
    digits: "15",
    letters: "A",
    take: "2",
    pattern: "tagged",
  });
  assert.deepEqual(sceneNumberInName("14A-3.mov"), {
    digits: "14",
    letters: "A",
    take: "3",
    pattern: "slate",
  });
  assert.equal(sceneNumberInName("014_T02_wide.mov")?.take, "2");
  for (const name of [
    "A003_C012_0412XY.mov",
    "DSC00142.jpg",
    "2026-12-01 notes.mov",
    "20261201_pickup.mov",
    "misc 12.wav",
    "HL_Spot30_H264.mp4",
  ]) {
    assert.equal(sceneNumberInName(name), null, name);
  }
});

test("a number finds its scene: exact, by setup letter, or by order in an unnumbered script", () => {
  assert.equal(findSceneByNumber("014", scenes)?.how, "number");
  assert.equal(findSceneByNumber("15a", scenes)?.scene.index, 2);
  // Slate 14C in a script whose scene is 14: C is the camera setup.
  assert.deepEqual(
    [findSceneByNumber("14C", scenes)?.scene.index, findSceneByNumber("14C", scenes)?.how],
    [1, "setup"],
  );
  // The script is numbered, so 4 is not "the fourth scene".
  assert.equal(findSceneByNumber("4", scenes), null);
  assert.equal(findSceneByNumber("99", scenes), null);
  const unnumbered = scenes.map((s) => ({ ...s, number: null }));
  assert.equal(findSceneByNumber("2", unnumbered)?.how, "order");
  assert.equal(findSceneByNumber("9", unnumbered), null);

  assert.equal(matchSceneFromName("HL_Sc14_T03.mov", scenes)?.confidence, "exact");
  assert.equal(matchSceneFromName("14C-2.mov", scenes)?.confidence, "likely");
  assert.match(matchSceneFromName("14C-2.mov", scenes)?.why ?? "", /setup C\), take 2/);
  assert.equal(matchSceneFromName("Sc2_T1.mov", unnumbered)?.confidence, "possible");
  assert.equal(matchSceneFromName("Sc77_T1.mov", scenes), null);
});

test("what is said in a clip is matched to one scene only when that scene clearly wins", () => {
  const match = createTranscriptMatcher(scenes);
  const office = match(
    "um he kept two sets of books the whole time put it back where you found it",
  );
  assert.equal(office?.sceneIndex, 1);
  assert.equal(office?.confidence, "likely");
  assert.match(office?.why ?? "", /spoken phrases match scene 14's dialogue/);
  // Case and punctuation don't matter.
  assert.equal(match("THE TIDE DOES NOT WAIT FOR ANYBODY, least of all for me")?.sceneIndex, 2);
  // Too little said, or nothing from the script.
  assert.equal(match("put it back"), null);
  assert.equal(match("this is a completely different conversation about lunch plans today"), null);
  // Lines from two scenes in one clip: no clear winner, so no guess.
  assert.equal(
    match(
      "he kept two sets of books the whole time the tide does not wait for anybody least of all",
    ),
    null,
  );
});

test("the sort plan takes the strongest evidence and leaves the rest where they are", () => {
  const ref = (path: string): EntryRef => ({ sourceId: "local", volumeId: "v1", path });
  const folders = new Map(
    planSceneFolderRows(scenes, DEFAULT_SCENE_FOLDER_TEMPLATE, []).map(
      (row) => [row.sceneIndex, row.name] as const,
    ),
  );
  const plan = planSceneSortRows(
    [
      { ref: ref("in/HL_Sc014_T03.mov"), name: "HL_Sc014_T03.mov", isFolder: false },
      // The Scene field a person filled in beats the name.
      {
        ref: ref("in/Sc014_T01.mov"),
        name: "Sc014_T01.mov",
        isFolder: false,
        sceneField: "15A",
      },
      {
        ref: ref("in/A003_C012.mov"),
        name: "A003_C012.mov",
        isFolder: false,
        transcript: "the tide does not wait for anybody least of all for me",
      },
      {
        ref: ref("in/A003_C013.mov"),
        name: "A003_C013.mov",
        isFolder: false,
        suggestion: { sceneIndex: 3, why: "Shows columns of numbers in a ledger." },
      },
      { ref: ref("in/A003_C014.mov"), name: "A003_C014.mov", isFolder: false },
      { ref: ref("in/Stills"), name: "Stills", isFolder: true },
    ],
    scenes,
    folders,
  );
  assert.deepEqual(
    plan.moves.map((m) => [m.item.path, m.sceneIndex, m.evidence, m.confidence]),
    [
      ["in/HL_Sc014_T03.mov", 1, "name", "exact"],
      ["in/Sc014_T01.mov", 2, "metadata", "exact"],
      ["in/A003_C012.mov", 2, "transcript", "likely"],
      ["in/A003_C013.mov", 3, "content", "possible"],
    ],
  );
  assert.equal(plan.moves[0]?.folder, "014 INT. HARBOR OFFICE - NIGHT");
  assert.deepEqual(
    plan.unplaced.map((u) => u.item.path),
    ["in/A003_C014.mov", "in/Stills"],
  );
  // A scene whose folder wasn't made can't receive anything.
  const none = planSceneSortRows(
    [{ ref: ref("in/Sc16_T1.mov"), name: "Sc16_T1.mov", isFolder: false }],
    scenes,
    new Map(),
  );
  assert.deepEqual(none.unplaced[0]?.reason, "Its scene has no folder.");
});
