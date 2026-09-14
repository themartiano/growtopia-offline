import assert from "node:assert/strict";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalSandboxStore, LocalWorld } from "../src/local-sandbox.mjs";
import { applyBasicTileAction, sanitizeBasicWorld } from "../src/sandbox-protocol.mjs";
import {
  applySpotlightDialogReturn,
  buildSpotlightDialog,
  createSpotlightExtra,
  isSpotlightItem,
  layerSpotlightCharacterState,
  sanitizeSpotlightExtra,
  serializeSpotlightExtra,
  SPOTLIGHT_CHARACTER_STATE_BIT,
  SPOTLIGHT_DIALOG_NAME,
  SPOTLIGHT_ITEM_ID,
  SPOTLIGHT_ITEM_TYPE,
  TILE_EXTRA_TYPE_SPOTLIGHT,
} from "../src/spotlight-extra.mjs";
import { serializeTileRecord } from "../src/tile-extra.mjs";

const catalogue = decodeItemCatalog(
  fs.readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url)),
);
const itemLookup = buildItemLookup(catalogue.items);

test("pins the complete type-59 Spotlight family", () => {
  const family = catalogue.items.filter((item) => item.type === SPOTLIGHT_ITEM_TYPE);
  assert.deepEqual(family.map(({ id, name }) => ({ id, name })), [
    { id: SPOTLIGHT_ITEM_ID, name: "Spotlight" },
  ]);
  assert.equal(isSpotlightItem(family[0]), true);
  assert.equal(isSpotlightItem({ id: SPOTLIGHT_ITEM_ID, type: 17 }), false);
});

test("serializes the exact discriminator-only v27 Spotlight frame", () => {
  assert.equal(TILE_EXTRA_TYPE_SPOTLIGHT, 22);
  assert.deepEqual(createSpotlightExtra(), { kind: "spotlight" });
  assert.deepEqual(
    sanitizeSpotlightExtra({ playerNetID: 99, active: true }),
    { kind: "spotlight" },
    "runtime targets must not enter persisted tile state",
  );
  assert.equal(serializeSpotlightExtra().toString("hex"), "16");
  assert.equal(
    serializeTileRecord({
      fg: SPOTLIGHT_ITEM_ID,
      bg: 14,
      parent: 0,
      flags: 0,
      extra: { playerNetID: 99 },
    }).toString("hex"),
    "560a0e000000010016",
  );
});

test("places, faces, sanitizes, and reloads Spotlight without a target", () => {
  const world = LocalWorld.create("SPOTLIGHT", 10, 10, { itemLookup });
  const tile = world.tileAt(2, 2);
  Object.assign(tile, { fg: 0, bg: 14, parent: 0, flags: 0 });
  const result = applyBasicTileAction(
    tile,
    itemLookup.byID.get(SPOTLIGHT_ITEM_ID),
    { world, tankState: 1 << 4 },
  );
  assert.equal(result.reason, "spotlight");
  assert.equal(result.changed, true);
  assert.equal(tile.flags & 0x0020, 0x0020);
  assert.deepEqual(tile.extra, { kind: "spotlight" });
  assert.equal(sanitizeBasicWorld(world, itemLookup), 0);
  assert.equal(world.serializeTile(2, 2).toString("hex"), "560a0e000000210016");

  const directory = fs.mkdtempSync(join(tmpdir(), "growtopia-spotlight-test-"));
  try {
    const store = new LocalSandboxStore(directory, { itemLookup });
    store.saveWorld(world);
    const saved = fs.readFileSync(join(directory, "worlds", "SPOTLIGHT.json"), "utf8");
    assert.doesNotMatch(saved, /playerNetID|spotlightTileIndex/u);
    const restored = store.loadWorld("SPOTLIGHT").tileAt(2, 2);
    assert.deepEqual(restored.extra, { kind: "spotlight" });
    assert.equal(
      serializeTileRecord(restored).toString("hex"),
      "560a0e000000210016",
    );
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("builds the native player-picker dialog and neutralizes name delimiters", () => {
  const tile = { fg: SPOTLIGHT_ITEM_ID };
  const off = buildSpotlightDialog(tile, 4, 5, {
    playerName: "Local|Star\nInjected",
  });
  assert.match(off, /add_label_with_icon\|big\|`wShine the Spotlight!``\|left\|2646\|/u);
  assert.match(off, /embed_data\|tilex\|4/u);
  assert.match(off, /embed_data\|tiley\|5/u);
  assert.match(off, /add_player_picker\|playerNetID\|`wChoose a superstar``\|/u);
  assert.match(off, new RegExp(`end_dialog\\|${SPOTLIGHT_DIALOG_NAME}\\|Nevermind\\|\\|`, "u"));
  assert.doesNotMatch(off, /Turn it off/u);

  const active = buildSpotlightDialog(tile, 4, 5, {
    active: true,
    playerName: "Local|Star\nInjected",
  });
  assert.match(active, /The light is shining on Local Star\?Injected\./u);
  assert.match(active, /add_button\|off\|Turn it off\|NOFLAGS\|0\|0\|/u);
});

test("accepts only the local Spotlight target and keeps cancellation inert", () => {
  const tile = { fg: SPOTLIGHT_ITEM_ID };
  assert.deepEqual(
    applySpotlightDialogReturn(tile, {
      dialog_name: "spotlight",
      playerNetID: "1|||",
    }),
    {
      accepted: true,
      changed: true,
      active: true,
      reason: "spotlight-on",
      targetNetID: 1,
    },
  );
  assert.equal(
    applySpotlightDialogReturn(tile, {
      dialog_name: "spotlight",
      playerNetID: "2|",
    }).reason,
    "nonlocal-spotlight-target",
  );
  assert.deepEqual(
    applySpotlightDialogReturn(
      tile,
      { dialog_name: "spotlight", buttonClicked: "off|" },
      { active: true },
    ),
    {
      accepted: true,
      changed: true,
      active: false,
      reason: "spotlight-off",
    },
  );
  assert.deepEqual(
    applySpotlightDialogReturn(
      tile,
      { dialog_name: "spotlight" },
      { active: true },
    ),
    {
      accepted: true,
      changed: false,
      active: true,
      reason: "spotlight-cancelled",
    },
  );
  assert.equal(
    applySpotlightDialogReturn(
      { fg: 2 },
      { dialog_name: "spotlight", playerNetID: "1" },
    ).reason,
    "spotlight-gone",
  );
});

test("layers the transient character-state bit without mutating base powers", () => {
  const base = Object.freeze({ charState: 2, speed: 1200 });
  const active = layerSpotlightCharacterState(base, true);
  assert.equal(active.charState, 2 | SPOTLIGHT_CHARACTER_STATE_BIT);
  assert.equal(base.charState, 2);
  assert.equal(layerSpotlightCharacterState(base, false), base);
});
