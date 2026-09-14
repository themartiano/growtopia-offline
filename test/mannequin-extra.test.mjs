import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  buildItemLookup,
  decodeItemCatalog,
} from "../src/item-catalog.mjs";
import {
  applyMannequinClothingSelection,
  applyMannequinDialogReturn,
  buildMannequinDialog,
} from "../src/interactive-tiles.mjs";
import {
  LocalSandboxStore,
  LocalWorld,
} from "../src/local-sandbox.mjs";
import {
  applyBasicTileAction,
  sanitizeBasicWorld,
} from "../src/sandbox-protocol.mjs";
import {
  clearMannequinSlot,
  createMannequinExtra,
  MANNEQUIN_ITEM_IDS,
  MANNEQUIN_NO_PANTS_OR_SHOES_ITEM_IDS,
  MANNEQUIN_SPECIAL_STATE_ITEM_IDS,
  mannequinHasSpecialStateTail,
  sanitizeMannequinExtra,
  serializeMannequinExtra,
  setMannequinSlot,
  TILE_EXTRA_TYPE_MANNEQUIN,
} from "../src/tile-extra.mjs";

const catalogue = decodeItemCatalog(
  readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url)),
);
const itemLookup = buildItemLookup(catalogue.items);
const byID = itemLookup.byID;
const regularOutfit = [66, 36, 48, 40, 34, 94, 156, 44, 1454];
const specialOutfit = [66, 36, 48, 10044, 34, 94, 156, 5712, 1454];

test("pins every Mannequin and conditional-tail wearable to the audited catalogue fields", () => {
  assert.equal(TILE_EXTRA_TYPE_MANNEQUIN, 14);
  assert.deepEqual(
    catalogue.items
      .filter((item) => item.type === 49)
      .map((item) => item.id),
    [...MANNEQUIN_ITEM_IDS],
  );
  assert.deepEqual([...MANNEQUIN_SPECIAL_STATE_ITEM_IDS], [5712, 10044]);
  assert.deepEqual([...MANNEQUIN_NO_PANTS_OR_SHOES_ITEM_IDS], [9202, 13602]);
  assert.deepEqual(
    [...MANNEQUIN_SPECIAL_STATE_ITEM_IDS].map((itemID) => {
      const item = byID.get(itemID);
      return { itemID, type: item.type, bodyPart: item.bodyPart };
    }),
    [
      { itemID: 5712, type: 20, bodyPart: 7 },
      { itemID: 10044, type: 20, bodyPart: 3 },
    ],
  );
  for (const itemID of MANNEQUIN_NO_PANTS_OR_SHOES_ITEM_IDS) {
    assert.match(byID.get(itemID).description, /can't wear pants or shoes/i);
  }
});

test("serializes exact dressed Mannequin framing with an optional special-state tail", () => {
  const regular = {
    label: "LAB",
    flags: 7,
    hairColor: 0x1122_3344,
    clothing: regularOutfit,
  };
  assert.equal(
    serializeMannequinExtra(regular, { itemLookup }).toString("hex"),
    "0e03004c41420744332211420024003000280022005e009c002c00ae05",
  );

  const special = {
    label: "S",
    flags: 3,
    hairColor: 0xaabb_ccdd,
    clothing: specialOutfit,
    charState: 0x1122_3344,
    charState2: 0xaabb_ccdd,
  };
  const encoded = serializeMannequinExtra(special, { itemLookup });
  assert.equal(encoded.length, 35);
  assert.equal(
    encoded.toString("hex"),
    "0e01005303ddccbbaa4200240030003c2722005e009c005016ae0544332211ddccbbaa",
  );
});

test("Mannequin sanitization validates type-20 body-part slots and fails closed", () => {
  assert.deepEqual(
    sanitizeMannequinExtra(
      {
        label: "LOCAL|MODEL\nONE",
        flags: 0x1ff,
        hairColor: -1,
        clothing: [36, 66, 2, -1, 34, 94, 156, 44, 1454],
        charState: 0x1122_3344,
        charState2: 0xaabb_ccdd,
      },
      { itemLookup },
    ),
    {
      label: "LOCAL MODEL ONE",
      flags: 0,
      hairColor: 0xffff_ffff,
      clothing: [0, 0, 0, 0, 34, 94, 156, 44, 1454],
    },
  );
  assert.deepEqual(
    sanitizeMannequinExtra(
      {
        clothing: specialOutfit,
        charState: -1,
        charState2: 0x1_0000_0000,
      },
      { itemLookup },
    ),
    {
      label: "",
      flags: 0,
      hairColor: 0xffff_ffff,
      clothing: specialOutfit,
      charState: 0,
      charState2: 0,
    },
  );
  assert.deepEqual(
    sanitizeMannequinExtra({ clothing: regularOutfit }),
    createMannequinExtra(),
  );
  assert.equal(
    mannequinHasSpecialStateTail({ clothing: specialOutfit }),
    true,
  );
  assert.equal(
    mannequinHasSpecialStateTail({ clothing: regularOutfit }),
    false,
  );
});

test("Snowtopian and Sandtopian alone reject pants and shoes", () => {
  const normal = sanitizeMannequinExtra(
    { clothing: regularOutfit },
    { itemLookup, foregroundID: 1420 },
  );
  assert.deepEqual(normal.clothing, regularOutfit);

  for (const foregroundID of MANNEQUIN_NO_PANTS_OR_SHOES_ITEM_IDS) {
    const restricted = sanitizeMannequinExtra(
      {
        clothing: specialOutfit,
        charState: 0x1122_3344,
        charState2: 0xaabb_ccdd,
      },
      { itemLookup, foregroundID },
    );
    assert.deepEqual(restricted.clothing, [66, 36, 0, 0, 34, 94, 156, 5712, 1454]);
    assert.equal(restricted.charState, 0x1122_3344);
    assert.equal(restricted.charState2, 0xaabb_ccdd);

    const rejected = setMannequinSlot(
      restricted,
      "shoes",
      10044,
      { itemLookup, foregroundID },
    );
    assert.equal(rejected.accepted, false);
    assert.equal(rejected.reason, "unsupported-mannequin-slot");
  }

  const snowWithoutHair = serializeMannequinExtra(
    {
      clothing: [66, 36, 48, 10044, 34, 94, 156, 44, 1454],
      charState: 0xffff_ffff,
      charState2: 0xffff_ffff,
    },
    { itemLookup, foregroundID: 9202 },
  );
  assert.equal(snowWithoutHair.length, 26, "rejected special shoes add no tail");

  const ordinaryShoes = setMannequinSlot(
    createMannequinExtra({}, { itemLookup, foregroundID: 1420 }),
    "shoes",
    10044,
    { itemLookup, foregroundID: 1420 },
  );
  assert.equal(ordinaryShoes.accepted, true);
  assert.equal(ordinaryShoes.extra.clothing[3], 10044);
  assert.equal(ordinaryShoes.extra.charState, 0);
});

test("pure slot set/clear helpers preserve metadata without consuming inventory", () => {
  const inventory = new Map([[66, 200], [36, 200], [5712, 200]]);
  const inventoryBefore = [...inventory];
  const original = createMannequinExtra({ label: "MODEL" }, { itemLookup });
  const originalBefore = structuredClone(original);

  const hat = setMannequinSlot(original, "hat", 66, {
    itemLookup,
    inventory,
  });
  assert.equal(hat.accepted, true);
  assert.equal(hat.changed, true);
  assert.equal(hat.reason, "mannequin-slot-set");
  assert.equal(hat.extra.clothing[0], 66);
  assert.deepEqual(original, originalBefore);

  const wrongSlot = setMannequinSlot(hat.extra, "hair", 66, { itemLookup });
  assert.equal(wrongSlot.accepted, false);
  assert.equal(wrongSlot.reason, "invalid-mannequin-clothing");
  assert.deepEqual(wrongSlot.extra, hat.extra);

  const special = setMannequinSlot(hat.extra, 7, 5712, {
    itemLookup,
    inventory,
  });
  assert.equal(special.accepted, true);
  assert.equal(special.extra.charState, 0);
  assert.equal(special.extra.charState2, 0);
  const withState = {
    ...special.extra,
    charState: 0x1122_3344,
    charState2: 0xaabb_ccdd,
  };
  const shirt = setMannequinSlot(withState, "shirt", 36, { itemLookup });
  assert.equal(shirt.extra.charState, 0x1122_3344);
  assert.equal(shirt.extra.charState2, 0xaabb_ccdd);

  const cleared = clearMannequinSlot(shirt.extra, "hair", {
    itemLookup,
    inventory,
  });
  assert.equal(cleared.accepted, true);
  assert.equal(cleared.reason, "mannequin-slot-cleared");
  assert.equal(cleared.extra.clothing[7], 0);
  assert.equal(Object.hasOwn(cleared.extra, "charState"), false);
  assert.equal(Object.hasOwn(cleared.extra, "charState2"), false);
  assert.deepEqual([...inventory], inventoryBefore);
});

test("placement, world repair, and mixed records retain exact Mannequin alignment", () => {
  const world = LocalWorld.create("DRESSED", 10, 10, { itemLookup });
  const mannequin = world.tileAt(1, 1);
  assert.equal(
    applyBasicTileAction(mannequin, byID.get(1420), { world }).reason,
    "mannequin",
  );
  mannequin.extra = {
    label: "S",
    flags: 3,
    hairColor: 0xaabb_ccdd,
    clothing: specialOutfit,
    charState: 0x1122_3344,
    charState2: 0xaabb_ccdd,
  };
  Object.assign(world.tileAt(2, 1), { fg: 2, bg: 14 });
  assert.equal(sanitizeBasicWorld(world, itemLookup), 0);

  const first = world.serializeTile(1, 1);
  const second = world.serializeTile(2, 1);
  assert.equal(first.length, 43);
  assert.equal(
    first.toString("hex"),
    "8c050000000001000e01005303ddccbbaa4200240030003c2722005e009c005016ae0544332211ddccbbaa",
  );
  const stream = Buffer.concat([first, second]);
  assert.equal(stream.subarray(first.length).toString("hex"), second.toString("hex"));
  assert.equal(stream.subarray(first.length).toString("hex"), "02000e0000000000");
});

test("restricted-variant placement and normalization clear only unavailable slots", () => {
  const world = LocalWorld.create("SNOWMODEL", 10, 10, { itemLookup });
  const snow = world.tileAt(1, 1);
  assert.equal(
    applyBasicTileAction(snow, byID.get(9202), { world }).reason,
    "mannequin",
  );
  snow.extra = {
    label: "SNOW",
    clothing: regularOutfit,
  };
  assert.equal(sanitizeBasicWorld(world, itemLookup), 1);
  assert.deepEqual(
    snow.extra.clothing,
    [66, 36, 0, 0, 34, 94, 156, 44, 1454],
  );
  assert.match(
    buildMannequinDialog(snow, 1, 1, "Snowtopian", { itemLookup }),
    /mannequin_label\|Label\|SNOW/,
  );
});

test("using clothing dresses Mannequins while wrench controls inspect and clear slots", () => {
  const world = LocalWorld.create("WARDROBE", 10, 10, { itemLookup });
  const mannequin = world.tileAt(1, 1);
  applyBasicTileAction(mannequin, byID.get(1420), { world });
  const inventory = new Map([[66, 199], [48, 200]]);
  const inventoryBefore = [...inventory];

  const dressed = applyMannequinClothingSelection(
    mannequin,
    byID.get(66),
    { itemLookup },
  );
  assert.equal(dressed.handled, true);
  assert.equal(dressed.accepted, true);
  assert.equal(dressed.changed, true);
  assert.equal(mannequin.extra.clothing[0], 66);
  assert.deepEqual([...inventory], inventoryBefore);

  const duplicate = applyMannequinClothingSelection(
    mannequin,
    byID.get(66),
    { itemLookup },
  );
  assert.equal(duplicate.accepted, true);
  assert.equal(duplicate.changed, false);

  const dialog = buildMannequinDialog(mannequin, 1, 1, "Mannequin", {
    itemLookup,
    itemNameForID: (itemID) => byID.get(itemID)?.name ?? `item ${itemID}`,
  });
  assert.match(dialog, /Hat: `wTop Hat/);
  assert.match(dialog, /mannequin_clear_hat\|Clear Hat\|0/);
  assert.match(dialog, /mannequin_clear_all\|Clear all clothing\|0/);

  const cleared = applyMannequinDialogReturn(
    world,
    {
      tilex: "1|",
      tiley: "1|",
      mannequin_label: "MODEL",
      mannequin_clear_hat: "1",
    },
    { itemLookup, inventory },
  );
  assert.equal(cleared.accepted, true);
  assert.equal(cleared.changed, true);
  assert.equal(mannequin.extra.clothing[0], 0);
  assert.equal(mannequin.extra.label, "MODEL");

  applyMannequinClothingSelection(mannequin, byID.get(66), { itemLookup });
  const malformed = applyMannequinDialogReturn(
    world,
    {
      tilex: "1|",
      tiley: "1|",
      mannequin_label: "CORRUPT",
      mannequin_clear_hat: "yes",
    },
    { itemLookup },
  );
  assert.equal(malformed.accepted, false);
  assert.equal(malformed.reason, "invalid-mannequin-fields");
  assert.equal(mannequin.extra.label, "MODEL");
  assert.equal(mannequin.extra.clothing[0], 66);

  const snow = world.tileAt(2, 1);
  applyBasicTileAction(snow, byID.get(9202), { world });
  const rejected = applyMannequinClothingSelection(
    snow,
    byID.get(48),
    { itemLookup },
  );
  assert.equal(rejected.accepted, false);
  assert.equal(rejected.reason, "unsupported-mannequin-slot");
  assert.equal(snow.extra.clothing[2], 0);
});

test("dressed Mannequins persist and label edits preserve validated clothing state", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-mannequin-test-"));
  try {
    const firstStore = new LocalSandboxStore(directory, { itemLookup });
    const world = firstStore.loadWorld("MODELS");
    Object.assign(world.tileAt(2, 2), {
      fg: 1420,
      extra: {
        label: "OLD",
        flags: 1,
        hairColor: 0x0102_0304,
        clothing: specialOutfit,
        charState: 0x1122_3344,
        charState2: 0xaabb_ccdd,
      },
    });
    firstStore.saveWorld(world);

    const secondStore = new LocalSandboxStore(directory, { itemLookup });
    const restored = secondStore.loadWorld("MODELS");
    const beforeClothing = [...restored.tileAt(2, 2).extra.clothing];
    const result = applyMannequinDialogReturn(
      restored,
      {
        tilex: "2|",
        tiley: "2|",
        mannequin_label: "NEW|MODEL\nONE",
      },
      { itemLookup },
    );
    assert.equal(result.accepted, true);
    assert.equal(result.changed, true);
    assert.equal(restored.tileAt(2, 2).extra.label, "NEW MODEL ONE");
    assert.deepEqual(restored.tileAt(2, 2).extra.clothing, beforeClothing);
    assert.equal(restored.tileAt(2, 2).extra.charState, 0x1122_3344);
    assert.equal(restored.tileAt(2, 2).extra.charState2, 0xaabb_ccdd);
    assert.equal(
      restored.serializeTile(2, 2).subarray(-8).toString("hex"),
      "44332211ddccbbaa",
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
