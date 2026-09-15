import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalSandboxStore, LocalWorld } from "../src/local-sandbox.mjs";
import {
  applyBasicTileAction,
  isClientInventorySafeItem,
  sanitizeBasicWorld,
} from "../src/sandbox-protocol.mjs";
import {
  applyPhoneBoothDialogReturn,
  buildPhoneBoothDialog,
  buildPhoneBoothSwapDialog,
} from "../src/interactive-tiles.mjs";
import {
  createDressupExtra,
  DRESSUP_ITEM_IDS,
  DRESSUP_ITEM_TYPE,
  isWorldPositionOnTile,
  PHONE_BOOTH_ITEM_ID,
  sanitizeDressupExtra,
  serializeDressupExtra,
  TILE_EXTRA_TYPE_DRESSUP,
  TRANSMUTABOOTH_ITEM_ID,
} from "../src/phone-booth-extra.mjs";
import {
  createClothingSlots,
  resolveWearableEffects,
} from "../src/wearable-effects.mjs";

const catalogue = decodeItemCatalog(
  readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url)),
);
const byID = new Map(catalogue.items.map((item) => [item.id, item]));
const itemLookup = { byID };
const validOutfit = [66, 36, 48, 40, 34, 94, 156, 44, 1454];

function inventoryFor(...itemIDs) {
  return new Map(itemIDs.filter((itemID) => itemID > 0).map((itemID) => [itemID, 200]));
}

test("the pinned type-55 family uses exact discriminator-19 fixed framing", () => {
  assert.equal(TILE_EXTRA_TYPE_DRESSUP, 19);
  assert.deepEqual([...DRESSUP_ITEM_IDS], [2208, 9170]);
  assert.deepEqual(
    catalogue.items
      .filter((item) => item.type === DRESSUP_ITEM_TYPE)
      .map((item) => item.id),
    [...DRESSUP_ITEM_IDS],
  );
  assert.deepEqual(createDressupExtra(), { clothing: Array(9).fill(0) });
  assert.equal(
    serializeDressupExtra().toString("hex"),
    "13000000000000000000000000000000000000",
  );
  assert.equal(
    serializeDressupExtra(
      { clothing: validOutfit },
      { foregroundID: PHONE_BOOTH_ITEM_ID, itemLookup },
    ).toString("hex"),
    "13420024003000280022005e009c002c00ae05",
  );
  assert.equal(
    serializeDressupExtra(
      { clothing: validOutfit },
      { foregroundID: TRANSMUTABOOTH_ITEM_ID, itemLookup },
    ).toString("hex"),
    "13000000000000000000000000000000000000",
  );
});

test("Dressup sanitization enforces each pinned clothing body-part slot", () => {
  assert.deepEqual(
    sanitizeDressupExtra(
      { clothing: [36, 66, 2, -1, 34, 94, 156, 44, 1454] },
      { foregroundID: PHONE_BOOTH_ITEM_ID, itemLookup },
    ),
    { clothing: [0, 0, 0, 0, 34, 94, 156, 44, 1454] },
  );
  assert.deepEqual(
    sanitizeDressupExtra(
      { clothing: validOutfit },
      { foregroundID: TRANSMUTABOOTH_ITEM_ID, itemLookup },
    ),
    { clothing: Array(9).fill(0) },
  );
});

test("world sanitization repairs Phone Booth slots and empties Transmutabooth state", () => {
  const world = LocalWorld.create("DRESSREPAIR", 10, 10, { itemLookup });
  Object.assign(world.tileAt(1, 1), {
    fg: PHONE_BOOTH_ITEM_ID,
    extra: { clothing: [36, 66, 2, -1, 34, 94, 156, 44, 1454] },
  });
  Object.assign(world.tileAt(2, 1), {
    fg: TRANSMUTABOOTH_ITEM_ID,
    extra: { clothing: validOutfit },
  });
  assert.equal(sanitizeBasicWorld(world, itemLookup), 2);
  assert.deepEqual(world.tileAt(1, 1).extra, {
    clothing: [0, 0, 0, 0, 34, 94, 156, 44, 1454],
  });
  assert.deepEqual(world.tileAt(2, 1).extra, {
    clothing: Array(9).fill(0),
  });
});

test("Phone Booth and inert Transmutabooth placement emit complete 27-byte records", () => {
  const world = LocalWorld.create("DRESSUP", 10, 10, { itemLookup });
  const phone = world.tileAt(1, 1);
  assert.equal(
    applyBasicTileAction(phone, byID.get(PHONE_BOOTH_ITEM_ID), { world }).reason,
    "phone-booth",
  );
  assert.equal(
    world.serializeTile(1, 1).toString("hex"),
    "a00800000000010013000000000000000000000000000000000000",
  );
  const transmutabooth = world.tileAt(2, 1);
  assert.equal(
    applyBasicTileAction(
      transmutabooth,
      byID.get(TRANSMUTABOOTH_ITEM_ID),
      { world },
    ).reason,
    "transmutabooth-inert",
  );
  assert.equal(
    world.serializeTile(2, 1).toString("hex"),
    "d22300000000010013000000000000000000000000000000000000",
  );
  assert.equal(sanitizeBasicWorld(world, itemLookup), 0);
});

test("configured Dressup framing leaves the following v27 tile aligned", () => {
  const world = LocalWorld.create("DRESSALIGN", 10, 10, { itemLookup });
  Object.assign(world.tileAt(1, 1), {
    fg: PHONE_BOOTH_ITEM_ID,
    bg: 14,
    extra: { clothing: validOutfit },
  });
  Object.assign(world.tileAt(2, 1), { fg: 2, bg: 14 });
  const first = world.serializeTile(1, 1);
  const second = world.serializeTile(2, 1);
  const stream = Buffer.concat([first, second]);
  assert.equal(first.length, 27);
  assert.equal(
    first.toString("hex"),
    "a0080e000000010013420024003000280022005e009c002c00ae05",
  );
  assert.equal(stream.subarray(27).toString("hex"), "02000e0000000000");
});

test("Phone Booth clothing survives a real world-store reload", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-phone-booth-test-"));
  try {
    const firstStore = new LocalSandboxStore(directory, { itemLookup });
    const world = firstStore.loadWorld("OUTFITS");
    Object.assign(world.tileAt(2, 2), {
      fg: PHONE_BOOTH_ITEM_ID,
      extra: { clothing: validOutfit },
    });
    firstStore.saveWorld(world);

    const secondStore = new LocalSandboxStore(directory, { itemLookup });
    const restored = secondStore.loadWorld("OUTFITS");
    assert.deepEqual(restored.tileAt(2, 2).extra, { clothing: validOutfit });
    assert.equal(
      restored.serializeTile(2, 2).subarray(8).toString("hex"),
      "13420024003000280022005e009c002c00ae05",
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("standing-on-tile gating follows the player's world-position tile", () => {
  assert.equal(isWorldPositionOnTile(96, 96, 3, 3), true);
  assert.equal(isWorldPositionOnTile(127.99, 127.99, 3, 3), true);
  assert.equal(isWorldPositionOnTile(128, 96, 3, 3), false);
  assert.equal(isWorldPositionOnTile(0, 96, 0, 3), false);

  const world = LocalWorld.create("STANDING", 10, 10, { itemLookup });
  Object.assign(world.tileAt(3, 3), {
    fg: PHONE_BOOTH_ITEM_ID,
    extra: { clothing: Array(9).fill(0) },
  });
  const result = applyPhoneBoothDialogReturn(
    world,
    {
      dialog_name: "phone_booth_swap",
      buttonClicked: "phone_booth_confirm_swap",
      tilex: "3",
      tiley: "3",
    },
    {
      inventory: new Map(),
      itemLookup,
      isInventorySafeItem: isClientInventorySafeItem,
      playerClothing: createClothingSlots(),
      playerX: 128,
      playerY: 96,
      requireStanding: true,
    },
  );
  assert.equal(result.accepted, false);
  assert.equal(result.reason, "phone-booth-not-standing");
});
