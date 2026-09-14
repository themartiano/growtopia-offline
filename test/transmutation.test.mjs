import assert from "node:assert/strict";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { decodeItemCatalog, buildItemLookup } from "../src/item-catalog.mjs";
import { LocalSandboxStore } from "../src/local-sandbox.mjs";
import {
  buildTransmutaboothDialog,
  clearPermanentTransmutations,
  createPermanentTransmutationMap,
  isTransmutableClothingItem,
  normalizePermanentTransmutationLinks,
  parseTransmutationRemoveButton,
  permanentTransmutationEventStrings,
  removePermanentTransmutation,
  serializePermanentTransmutationPayload,
  setPermanentTransmutation,
  TRANSMUTABLE_CLOTHING_FLAG_2,
} from "../src/transmutation.mjs";

const itemData = readFileSync(
  new URL("../runtime/items-v5.33-osx.dat", import.meta.url),
);
const pinnedLookup = buildItemLookup(decodeItemCatalog(itemData).items);

test("pinned catalogue exposes the exact transmutable bit and clothing slots", () => {
  const fairyWings = pinnedLookup.byID.get(156);
  const jetpack = pinnedLookup.byID.get(160);
  const diggersSpade = pinnedLookup.byID.get(2952);
  const booth = pinnedLookup.byID.get(9170);
  assert.equal(TRANSMUTABLE_CLOTHING_FLAG_2, 0x40000);
  assert.equal(isTransmutableClothingItem(fairyWings), true);
  assert.equal(isTransmutableClothingItem(jetpack), true);
  assert.equal(fairyWings.bodyPart, jetpack.bodyPart);
  assert.equal(isTransmutableClothingItem(diggersSpade), false);
  assert.equal(isTransmutableClothingItem(booth), false);
});

test("permanent links are canonical, unique, same-slot pairs", () => {
  assert.deepEqual(
    normalizePermanentTransmutationLinks(
      [
        [160, 156],
        [156, 160],
        [156, 362],
        [34, 46],
        [2952, 92],
        [0, 160],
      ],
      { itemLookup: pinnedLookup },
    ),
    [
      [156, 160],
      [160, 156],
    ],
  );
  assert.deepEqual(
    [...createPermanentTransmutationMap([[160, 156], [156, 160]], {
      itemLookup: pinnedLookup,
    })],
    [[156, 160], [160, 156]],
  );
  assert.deepEqual(
    normalizePermanentTransmutationLinks([[156, 160]], {
      itemLookup: pinnedLookup,
      maximum: 0,
    }),
    [],
  );
});

test("setting and removing a link is validated and never consumes inventory", () => {
  const inventory = new Map([[156, 1], [160, 2], [46, 1], [2952, 1]]);
  const options = {
    inventory,
    itemLookup: pinnedLookup,
    isInventorySafeItem: (item) => Number.isInteger(item?.id) && item.id > 0,
  };
  const added = setPermanentTransmutation(new Map(), 156, 160, options);
  assert.equal(added.accepted, true);
  assert.equal(added.changed, true);
  assert.equal(added.reason, "transmutation-added");
  assert.deepEqual([...added.links], [[156, 160]]);
  assert.deepEqual([...inventory], [[156, 1], [160, 2], [46, 1], [2952, 1]]);

  const unchanged = setPermanentTransmutation(added.links, 156, 160, options);
  assert.equal(unchanged.accepted, true);
  assert.equal(unchanged.changed, false);
  assert.equal(unchanged.reason, "transmutation-unchanged");

  assert.equal(
    setPermanentTransmutation(added.links, 156, 46, options).reason,
    "slot-mismatch",
  );
  assert.equal(
    setPermanentTransmutation(added.links, 2952, 92, options).reason,
    "not-transmutable",
  );
  assert.equal(
    setPermanentTransmutation(added.links, 156, 362, {
      ...options,
      inventory: new Map([[156, 1]]),
    }).reason,
    "item-not-in-backpack",
  );

  const removed = removePermanentTransmutation(added.links, 156, {
    itemLookup: pinnedLookup,
  });
  assert.equal(removed.changed, true);
  assert.deepEqual([...removed.links], []);
  assert.equal(clearPermanentTransmutations(added.links).changed, true);
});

test("permanent-only wire format uses five strings and exact safe clear grammar", () => {
  const links = new Map([[160, 156], [34, 138], [156, 160]]);
  assert.equal(
    serializePermanentTransmutationPayload(links, {
      itemLookup: pinnedLookup,
    }),
    "34:138,156:160,160:156;|0",
  );
  assert.deepEqual(
    permanentTransmutationEventStrings(links, { itemLookup: pinnedLookup }),
    ["34:138,156:160,160:156;|0", "", "", "", ""],
  );
  assert.equal(serializePermanentTransmutationPayload(new Map()), ";|0");
});

test("Transmutabooth dialog exposes non-consuming controls and safe removal IDs", () => {
  const dialog = buildTransmutaboothDialog(new Map([[156, 160]]), 7, 8, {
    itemLookup: pinnedLookup,
    itemNameForID: (itemID) =>
      itemID === 156 ? "Fairy|Wings\nunsafe" : "Jetpack",
    status: { kind: "success", text: "Saved|locally" },
  });
  assert.match(dialog, /functional item keeps its local powers/iu);
  assert.match(dialog, /Creative items are not consumed/iu);
  assert.match(dialog, /Fairy Wings\?unsafe/iu);
  assert.match(dialog, /looks like Jetpack \(ID 160\)/iu);
  assert.match(dialog, /add_button\|transmutation_remove_156\|/u);
  assert.match(dialog, /embed_data\|tilex\|7/u);
  assert.match(dialog, /embed_data\|tiley\|8/u);
  assert.match(dialog, /end_dialog\|transmutabooth_edit\|Close\|\|/u);
  assert.equal(parseTransmutationRemoveButton("transmutation_remove_156|||"), 156);
  assert.equal(parseTransmutationRemoveButton("transmutation_remove_0"), null);
});

test("permanent links persist in a strict atomic sidecar", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-transmutation-"));
  try {
    const store = new LocalSandboxStore(directory, { itemLookup: pinnedLookup });
    assert.deepEqual([...store.loadTransmutationLinks()], []);
    const saved = store.saveTransmutationLinks(new Map([
      [160, 156],
      [156, 160],
    ]));
    assert.deepEqual([...saved], [[156, 160], [160, 156]]);
    assert.deepEqual(
      JSON.parse(readFileSync(join(directory, "transmutations.json"), "utf8")),
      { schema: 1, links: [[156, 160], [160, 156]] },
    );
    assert.deepEqual(
      [...new LocalSandboxStore(directory, {
        itemLookup: pinnedLookup,
      }).loadTransmutationLinks()],
      [[156, 160], [160, 156]],
    );

    writeFileSync(
      join(directory, "transmutations.json"),
      `${JSON.stringify({ schema: 1, links: [[160, 156], [156, 160]] })}\n`,
    );
    assert.throws(
      () => store.loadTransmutationLinks(),
      /Invalid local transmutation-links save/u,
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
