// npm run smoke:desktop — builds the app, opens the real window, opens a
// drive and a folder, goes back, and reports what it saw. Screenshots and
// result.json land in apps/desktop/out/smoke/.
//
//   VAULT_SMOKE_VOLUME="(F:)"  open the drive whose label contains this text
//   VAULT_SMOKE_OPEN="F:\\Footage"  also open this folder (read-only) and check its
//                               thumbnails, video and image preview; it should hold media
//   VAULT_SMOKE_PLAYBACK="F:\\Footage\\clip.mov"  select this file (ProRes, DNxHR, MXF, HEVC:
//                               anything the window can't decode as it is) and check that it
//                               converts, shows progress, plays and the clock moves
//   VAULT_SMOKE_SEQUENCE="F:\\Plates\\plate.0001.dpx"  select this frame, click Play sequence
//                               and check the whole run plays
//   node scripts/smoke.mjs --dev   run against the Vite dev server instead
import { readFile, rm } from "node:fs/promises";
import path from "node:path";
import { createServer } from "vite";
import { appDir, buildNode, buildRenderer, runElectron } from "./lib.mjs";

const outDir = path.join(appDir, "out", "smoke");
const dev = process.argv.includes("--dev");
// Dropbox or the antivirus can hold the folder for a moment after the last run.
await rm(outDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });

await buildNode();
const env = { VAULT_SMOKE_OUT: outDir };
let server = null;
if (dev) {
  server = await createServer({ root: appDir, logLevel: "warn" });
  await server.listen();
  env.VAULT_DEV_URL = server.resolvedUrls?.local[0];
} else {
  await buildRenderer();
}

const code = await runElectron(env);
await server?.close();

let result;
try {
  result = JSON.parse(await readFile(path.join(outDir, "result.json"), "utf8"));
} catch {
  console.error("Smoke test wrote no result: the app didn't get as far as loading its page.");
  process.exit(1);
}

console.log(`\nSmoke test (${dev ? "dev server" : "built files"}): ${result.ok ? "PASS" : "FAIL"}`);
if (result.error) console.log(`  error: ${result.error}`);
console.log(`  window title:   ${result.title}`);
console.log(
  `  renderer boxed: require=${result.isolation.hasRequire} process=${result.isolation.hasProcess} bridge=[${result.isolation.bridgeKeys.join(", ")}]`,
);
console.log(`  drives (${result.volumes.length}):`);
for (const volume of result.volumesSettled.length ? result.volumesSettled : result.volumes) {
  console.log(`    ${volume}`);
}
console.log(`  opened drive:   ${result.openedVolume}`);
console.log(`  top folder:     ${result.rootSummary}`);
console.log(
  `  first items:    ${result.rootEntries
    .slice(0, 8)
    .map((e) => `${e.name} [${e.kind}]`)
    .join(", ")}`,
);
console.log(`  opened folder:  ${result.openedFolder} → breadcrumb "${result.breadcrumbInFolder}"`);
console.log(`  after Back:     "${result.breadcrumbAfterBack}"`);
console.log(
  `  reopens on last folder: before reload "${result.restore?.before}" → after "${result.restore?.after}"`,
);
console.log(`  right-click:    [${result.menuItems.join(", ")}]`);
console.log(`  favorites:      [${result.favorites.join(", ")}]`);
console.log(
  `  saved to disk:  ${result.favoritesOnDisk ? result.favoritesOnDisk.replace(/\s+/g, " ") : "no"}`,
);
console.log(
  `  panel resize:   ${result.resizeHandles} handles, locations panel ${result.sidebarWidths.join(" px → ")} px (start → keyboard → mouse drag)`,
);
console.log(`  menu bar:       ${result.menuBar.top.join(" | ")}`);
console.log(`  View menu:      ${result.menuBar.view.join(" | ")}`);
console.log(`  Help menu:      ${result.menuBar.help.join(" | ")}`);
console.log(`  update check:   ${result.updateCheck}`);
const media = result.media;
let mediaOk = true;
if (media.opened) {
  console.log(
    `  media folder:   ${media.opened} — ${media.cards} cards shown, ${media.picturesLoaded} of ${media.pictureCards} video/image cards have a picture`,
  );
  const v = media.video;
  if (v) {
    console.log(
      `  video preview:  ${v.name} — readyState ${v.readyState}, ${v.width}px wide, ${v.duration.toFixed(1)} s; played to ${v.playedTo.toFixed(2)} s, seeked to ${v.seekedTo.toFixed(1)} s, full screen ${v.fullscreen}${v.error ? `, ERROR ${v.error}` : ""}`,
    );
    console.log(`  playback clock: ${v.timeline}`);
    mediaOk &&= !v.error && v.width > 0 && v.playedTo > 0.5;
  }
  if (media.details) {
    console.log(`  details panel:  ${media.details.length} section(s)`);
    for (const line of media.details) console.log(`    ${line}`);
    mediaOk &&= media.details.length > 0;
  }
  if (media.imagePreview) {
    console.log(
      `  image preview:  ${media.imagePreview.name} — ${media.imagePreview.width}px wide in the panel`,
    );
    mediaOk &&= media.imagePreview.width > 0;
  }
  mediaOk &&= media.pictureCards === 0 || media.picturesLoaded > 0;
}
let playbackOk = true;
const { clip, sequence } = result.playback;
if (clip) {
  console.log(
    `  proxy clip:     ${clip.name} — ${clip.preparing ? "showed progress while converting, " : ""}${clip.width}px wide, ${clip.duration.toFixed(1)} s; played to ${clip.playedTo.toFixed(2)} s${clip.error ? `, ERROR ${clip.error}` : ""}`,
  );
  playbackOk &&= !clip.error && clip.width > 0 && clip.playedTo > 0.5;
}
if (sequence) {
  console.log(
    `  image sequence: ${sequence.label || sequence.name} — ${sequence.preparing ? "showed progress while converting, " : ""}${sequence.width}px wide, ${sequence.duration.toFixed(1)} s; played to ${sequence.playedTo.toFixed(2)} s${sequence.error ? `, ERROR ${sequence.error}` : ""}`,
  );
  playbackOk &&= !sequence.error && sequence.width > 0 && sequence.playedTo > 0.5;
}
console.log(
  `  size slider:    list view "${result.sizing.list}" with ${result.sizing.listRows} rows; largest thumbnails ${result.sizing.largest} column(s); in a 380 px window the Files area is ${result.sizing.narrowWidth} px wide with ${result.sizing.narrowColumns} column(s)`,
);
console.log(
  `  docking:        preview panel was ${result.docking.before}; ${result.docking.zones} drop zones shown while dragging; dropped → ${result.docking.after}; after Reset Layout → ${result.docking.afterReset}`,
);
const layoutOk =
  result.docking.before === "right" &&
  result.docking.after === "bottom" &&
  result.docking.afterReset === "right" &&
  result.docking.zones === 4 &&
  result.sizing.list === "list" &&
  result.sizing.narrowColumns === 1;
const ops = result.fileOps;
console.log(`  file menu:      ${ops.fileMenu.join(" | ")}`);
console.log(`  Open with:      ${ops.openWithApps.join(" | ")}`);
console.log(
  `  zip:            header "${ops.zipHeader}", original kept ${ops.originalKept}; notice "${ops.notice}"`,
);
console.log(`  folder menu:    ${ops.folderMenu.join(" | ")}`);
console.log(
  `  refused drop:   "${ops.dropNotice}"; still running after a drag-out: ${ops.stillAlive}`,
);
const opsOk =
  ["Open", "Open with"].every((l) => ops.fileMenu.includes(l)) &&
  ops.fileMenu.some((l) => l.startsWith("Compress to")) &&
  ops.openWithApps.length > 1 &&
  ops.openWithApps.at(-1) === "Choose another program…" &&
  ops.zipHeader === "PK" &&
  ops.originalKept &&
  ops.folderMenu.some((l) => l === "Pin to Favorites") &&
  (ops.dropNotice ?? "").includes("aren't files") &&
  ops.stillAlive;
const m = result.multi;
console.log(
  `  multi-select:   Shift-click → [${m.rangeSelected.join(", ")}]; Ctrl-click off → [${m.afterCtrlClick.join(", ")}]; ${m.groupTiles} tiles in the grouped preview; footer "${m.footer}"`,
);
console.log(`  group menu:     ${m.groupMenu.join(" | ")}`);
console.log(`  batch rename:   plan [${m.renameRows.join(" ; ")}]`);
console.log(
  `                  on disk [${m.renamedOnDisk.join(", ")}]; selected afterwards [${m.selectedAfterRename.join(", ")}]`,
);
console.log(
  `  search:         "${m.searchTitle}" found [${m.searchNames.join(", ")}]; cleared → folder back: ${m.searchCleared}`,
);
console.log(
  `  folder tree:    open folder marked ${m.treeActive}; subfolder opened ${m.treeChild}; clicking it → "${m.treeOpened}"`,
);
console.log(`  top bar:        ${m.topBarButtons.join(" | ")}`);
const group = media.group;
if (group) {
  console.log(
    `  group preview:  ${group.selected} videos selected → ${group.tiles} tiles; Play on the first started a player: ${group.playing}`,
  );
}
const multiOk =
  m.rangeSelected.length === 3 &&
  m.afterCtrlClick.join() === "take_a.mov,take_c.mov" &&
  m.groupTiles === 2 &&
  m.footer.includes("2 of") &&
  m.groupMenu.some((l) => l.startsWith("Batch Rename 2 items")) &&
  m.groupMenu.some((l) => l.startsWith("Compress 2 items to")) &&
  m.renameRows.length === 2 &&
  m.renamedOnDisk.join() === "ep_001_take_a.mov,ep_002_take_c.mov,take_b.mov" &&
  m.selectedAfterRename.join() === "ep_001_take_a.mov,ep_002_take_c.mov" &&
  m.searchNames.includes("take_deep.mov") &&
  m.searchTitle.includes("deep") &&
  m.searchCleared &&
  m.treeActive &&
  m.treeChild &&
  m.treeOpened.endsWith("Deep") &&
  !m.topBarButtons.includes("Review") &&
  m.topBarButtons.includes("Batch rename") &&
  (group === null || (group.tiles === group.selected && group.playing));
const sc = result.scenes;
console.log(
  `  scene folders:  script menu has "Make Scene Folders": ${sc.scriptMenu.some((l) => l.startsWith("Make Scene Folders"))}; plan [${sc.folderRows.join(" ; ")}]`,
);
console.log(`                  on disk [${sc.foldersOnDisk.join(", ")}]`);
console.log(`  scene sort:     plan [${sc.sortRows.join(" ; ")}]`);
console.log(`                  on disk [${sc.sortedOnDisk.join(", ")}]`);
const scenesOk =
  sc.scriptMenu.some((l) => l.startsWith("Make Scene Folders")) &&
  sc.foldersOnDisk.length === 2 &&
  sc.foldersOnDisk[0].startsWith("001 ") &&
  sc.sortRows.length === 2 &&
  sc.sortedOnDisk.includes(`${sc.foldersOnDisk[0]}/HL_Sc001_T01.mov`) &&
  sc.sortedOnDisk.includes(`${sc.foldersOnDisk[1]}/2-1.mov`) &&
  sc.sortedOnDisk.includes("(loose) A003_C012.mov") &&
  sc.sortedOnDisk.length === 3;
const ix = result.indexing;
console.log(
  `  indexing:       before [${ix.before.join(" | ")}]; on [${ix.on.join(" | ")}]; after Stop [${ix.afterStop.join(" | ")}]`,
);
const indexingOk =
  ix.before.length === 1 &&
  ix.before[0] === "Index This Folder" &&
  ix.on.includes("Pause Indexing") &&
  ix.on.includes("Stop Indexing") &&
  ix.afterStop.length === 1 &&
  ix.afterStop[0] === "Index This Folder";
const cs = result.content;
console.log(
  `  content search: clip made ${cs.clipMade}; estimate [${cs.facts.join(" | ")}]; button "${cs.sendLabel}"; then "${cs.summary}"`,
);
console.log(`                  pretend Twelve Labs calls: ${cs.calls.join(", ")}`);
console.log(`                  asked before removing: [${cs.confirms.join(" | ")}]`);
const contentOk =
  cs.clipMade &&
  cs.facts[0] === "1" &&
  cs.sendLabel === "Send 1 clip" &&
  cs.summary.includes("1 ready") &&
  cs.calls.filter((c) => c === "POST /assets").length === 1 &&
  cs.calls.some((c) => c.startsWith("DELETE /assets/")) &&
  cs.confirms.includes("Stop indexing this folder?");
console.log(`  console errors: ${result.consoleErrors.length}`);
for (const message of result.consoleErrors) console.log(`    ${message}`);
console.log(`  screenshots:    ${outDir}`);

process.exit(
  code === 0 &&
    result.ok &&
    mediaOk &&
    playbackOk &&
    layoutOk &&
    opsOk &&
    multiOk &&
    scenesOk &&
    indexingOk &&
    contentOk &&
    result.consoleErrors.length === 0
    ? 0
    : 1,
);
