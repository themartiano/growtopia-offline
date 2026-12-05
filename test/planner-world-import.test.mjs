import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { convertPlannerWorld, parsePlannerWorld } from "../src/planner-world-import.mjs";
import { installPlannerWorld } from "../src/planner-world-install.mjs";
import { LocalSandboxStore, LocalWorld } from "../src/local-sandbox.mjs";
import { findDoorArrival } from "../src/interactive-tiles.mjs";
import { buildInitialWorldMenu } from "../src/planner-world-menu.mjs";
import { buildWorldSelectMenu } from "../src/world-navigation.mjs";
import { planWorldVisit } from "../src/personal-worlds.mjs";
import { PRESET_IMPORT_OWNER_USER_ID, stagePresetWorldClaim } from "../src/preset-worlds.mjs";
import { tileBuildPermission } from "../src/lock-permissions.mjs";
import { PLANNER_PRESETS } from "./fixtures.mjs";

function fixture({ fg = {}, bg = {}, water = {}, glue = {}, weather = "night" } = {}) {
  fg = { 23: "Main Door", ...fg };
  return `%cernworldplanner;\nweather=${weather}\n` + Object.entries({ fg, bg, water, glue }).map(([name, cells]) => `${name}=` + Array.from({ length: 10 }, (_, y) => Array.from({ length: 10 }, (_, x) => cells[y * 10 + x] ?? "").join(",")).join("\n")).join("\n");
}
const itemLookup = buildItemLookup([
  { id: 6, name: "Main Door", type: 13, flags: 0 },
  { id: 100, name: "Wood Block", type: 17, flags: 1 },
  { id: 14, name: "Cave Background", type: 18, flags: 0 },
  { id: 542, name: "Pot O' Gold", type: 5, flags: 0 },
  { id: 1618, name: "Game Block", type: 52, flags: 0 },
  { id: 1660, name: "Game Generator", type: 53, flags: 0 },
  { id: 324, name: "High Tech Block", type: 17, flags: 0 },
  { id: 260, name: "Golden Block", type: 17, flags: 0 },
  { id: 242, name: "World Lock", type: 3, flags: 0 },
]);

test("planner preserves coordinates, layers, wet/glue/paint/facing flags and Main Door after persistence", () => {
  const source = fixture({ fg: { 42: "PR_Wood Block_FL" }, bg: { 42: "Cave Background" }, water: { 42: "Water" }, glue: { 42: "Block Glue" } });
  const { world, report } = convertPlannerWorld(source, { name: "CLONE", itemLookup });
  assert.equal(world.width, 10); assert.equal(world.height, 10); assert.equal(world.weatherID, 2);
  assert.equal(world.tileAt(2, 4).fg, 100); assert.equal(world.tileAt(2, 4).bg, 14);
  assert.equal(world.serializeTile(2, 4).toString("hex"), "64000e000000202c");
  assert.equal(report.finishConflicts.length, 1);
  const copy = LocalWorld.fromJSON(structuredClone(world.toJSON()), { itemLookup });
  assert.deepEqual(copy.toJSON(), world.toJSON());
  assert.equal(copy.tileAt(3, 2).fg, 6);
});

test("supported game objects retain native IDs while unknown input fails closed", () => {
  const { world, report } = convertPlannerWorld(fixture({ fg: { 42: "Game Block", 43: "Game Generator" } }), { name: "CLONE", itemLookup });
  assert.equal(world.tileAt(2, 4).fg, 1618);
  assert.equal(world.tileAt(3, 4).fg, 1660);
  assert.deepEqual(report.substitutions, []);
  assert.throws(() => convertPlannerWorld(fixture({ fg: { 42: "Unknown" } }), { name: "CLONE", itemLookup }), /Unknown/);
  assert.throws(() => convertPlannerWorld(fixture(), { name: "../BAD", itemLookup }), /destination/);
  assert.throws(() => convertPlannerWorld(fixture({ fg: { 42: "Main Door" } }), { name: "CLONE", itemLookup }), /exactly one/);
  assert.throws(() => convertPlannerWorld(fixture({ bg: { 42: "Wood Block" } }), { name: "CLONE", itemLookup }), /Wrong layer/);
});

test("parser rejects malformed/ragged layers and unknown overlays, accepts CRLF", () => {
  assert.equal(parsePlannerWorld(fixture().replaceAll("\n", "\r\n") + "\r\n").height, 10);
  for (const source of [fixture().replace("fg=", "fg=,"), fixture().replace("\nbg=", "\nother="), fixture({ water: { 7: "JavaScript" } }), "eval('oops')"]) assert.throws(() => parsePlannerWorld(source));
});

test("imported locks use explicit local owner/private defaults and unsupported weather is reported", () => {
  const { world, report } = convertPlannerWorld(fixture({ fg: { 42: "World Lock" }, weather: "undersea" }), { name: "CLONE", itemLookup, ownerUserID: 7 });
  assert.equal(world.tileAt(2, 4).extra.ownerUserID, 7);
  assert.equal(world.tileAt(2, 4).flags & 0x80, 0);
  assert.equal(world.weatherID, 0); assert.match(report.weatherFallback, /Undersea/);
  assert.throws(() => convertPlannerWorld(fixture({ weather: "unknown" }), { name: "CLONE", itemLookup }), /weather/);
});

test("new planner imports have no player owner until explicitly claimed", () => {
  const { world } = convertPlannerWorld(fixture({ fg: { 42: "World Lock", 43: "Wood Block" } }), { name: "CLONE", itemLookup });
  assert.equal(world.presetClaimed, false);
  assert.equal(world.tileAt(2, 4).extra.ownerUserID, PRESET_IMPORT_OWNER_USER_ID);
  assert.equal(tileBuildPermission(world, world.tileAt(3, 4), { playerUserID: 1, operation: "break", itemLookup }).accepted, false);
  const claim = stagePresetWorldClaim(world, 2, 4, 1);
  assert.equal(claim.accepted, true);
  assert.equal(claim.world.presetClaimed, true);
  assert.equal(tileBuildPermission(claim.world, claim.world.tileAt(3, 4), { playerUserID: 1, operation: "break", itemLookup }).accepted, true);
  assert.equal(stagePresetWorldClaim(claim.world, 2, 4, 2).accepted, false);
});

test("installer publishes new worlds privately and never overwrites existing or corrupt saves", () => {
  const directory = mkdtempSync(join(tmpdir(), "planner-import-test-"));
  try {
    const { world } = convertPlannerWorld(fixture(), { name: "CLONE", itemLookup });
    const result = installPlannerWorld(directory, world);
    assert.equal(result.status, "installed"); assert.equal(statSync(result.path).mode & 0o777, 0o600);
    const store = new LocalSandboxStore(directory, { itemLookup });
    assert.deepEqual(store.listWorldNames(), ["CLONE"]); assert.equal(store.loadWorld("CLONE").tileAt(3, 2).fg, 6);
    writeFileSync(result.path, "preserve this existing save");
    assert.equal(installPlannerWorld(directory, world).status, "existing");
    assert.equal(readFileSync(result.path, "utf8"), "preserve this existing save");
    assert.deepEqual(readdirSync(join(directory, "worlds")), ["CLONE.json"]);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test("first visit suggests only available visible presets; afterward the normal menu returns", PLANNER_PRESETS, () => {
  const names = ["LAB", "CUSTOM", "START", "PARKOUR", "BLARNEY1"];
  const history = { schema: 1, recent: [] };
  const menu = buildInitialWorldMenu(names, { history, hiddenNames: ["BLARNEY1"] });
  assert.match(menu, /Explore Imported Worlds/); assert.match(menu, /add_floater\|START\|/); assert.match(menu, /add_floater\|PARKOUR\|/);
  assert.doesNotMatch(menu, /CUSTOM|LAB|BLARNEY1|BRETZRAEI/);
  const visited = planWorldVisit(history, "START").state;
  assert.equal(buildInitialWorldMenu(names, { history: visited }), buildWorldSelectMenu(names));
  assert.equal(buildInitialWorldMenu(["CUSTOM"], { history }), buildWorldSelectMenu(["CUSTOM"]));
  assert.equal(buildInitialWorldMenu(names), buildWorldSelectMenu(names));
  assert.deepEqual(history.recent, []);
  assert.match(buildInitialWorldMenu([...Array.from({ length: 150 }, (_, i) => `A${i}`), "START"], { history }), /add_floater\|START\|/);
});

const catalogueURL = new URL("../runtime/items-v5.33-osx.dat", import.meta.url);
const presets = JSON.parse(readFileSync(new URL("../src/planner-presets.json", import.meta.url)));
const privateAvailable = existsSync(catalogueURL) && presets.every(p => existsSync(new URL(`../runtime/planner-presets/${p.file}`, import.meta.url)));
test("all pinned private presets serialize, preserve source entrances and survive store reload", PLANNER_PRESETS, { skip: !privateAvailable }, () => {
  const lookup = buildItemLookup(decodeItemCatalog(readFileSync(catalogueURL)).items);
  const directory = mkdtempSync(join(tmpdir(), "planner-all-presets-"));
  try {
    for (const preset of presets) {
      const bytes = readFileSync(new URL(`../runtime/planner-presets/${preset.file}`, import.meta.url));
      assert.equal(createHash("sha256").update(bytes).digest("hex"), preset.sha256);
      const parsed = parsePlannerWorld(bytes.toString());
      const { world, report } = convertPlannerWorld(bytes.toString(), { name: preset.name, itemLookup: lookup });
      assert.equal(world.tiles.length, 6000);
      const index = parsed.layers.fg.flat().indexOf("Main Door");
      assert.equal(world.tiles[index].fg, 6);
      assert.deepEqual(findDoorArrival(world), { x: index % 100, y: Math.floor(index / 100), source: "main-door" });
      assert.equal(installPlannerWorld(directory, world).status, "installed");
      const restored = new LocalSandboxStore(directory, { itemLookup: lookup }).loadWorld(preset.name);
      assert.deepEqual(restored.toJSON(), world.toJSON());
      assert.ok(restored.serialize().length > 48_000);
      if (preset.name === "START") assert.equal(report.substitutions.length, 0);
    }
    assert.equal(new LocalSandboxStore(directory).listWorldNames().length, 16);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
