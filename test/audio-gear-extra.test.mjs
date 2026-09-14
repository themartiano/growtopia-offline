import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalSandboxStore, LocalWorld } from "../src/local-sandbox.mjs";
import { applyBasicTileAction, sanitizeBasicWorld } from "../src/sandbox-protocol.mjs";
import {
  AUDIO_GEAR_ITEM_IDS,
  AUDIO_GEAR_ITEM_TYPE,
  createAudioGearExtra,
  normalizeAudioGearNotes,
  sanitizeAudioGearExtra,
  serializeAudioGearExtra,
} from "../src/audio-gear-extra.mjs";
import {
  applyAudioGearDialogReturn,
  buildAudioGearDialog,
} from "../src/interactive-tiles.mjs";

const catalogue = decodeItemCatalog(
  readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url)),
);
const byID = new Map(catalogue.items.map((item) => [item.id, item]));
const itemLookup = { byID };

test("Audio Gear and Rack are the exact pinned type-99 family", () => {
  assert.deepEqual([...AUDIO_GEAR_ITEM_IDS], [4630, 4632]);
  for (const itemID of AUDIO_GEAR_ITEM_IDS) {
    assert.equal(byID.get(itemID)?.type, AUDIO_GEAR_ITEM_TYPE);
  }
  assert.deepEqual(
    catalogue.items
      .filter((item) => item.type === AUDIO_GEAR_ITEM_TYPE)
      .map((item) => item.id),
    [...AUDIO_GEAR_ITEM_IDS],
  );
});

test("Audio Rack configuration survives a real Store reload", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-offline-audio-test-"));
  try {
    const firstStore = new LocalSandboxStore(directory, { itemLookup });
    const world = firstStore.loadWorld("AUDIORELOAD");
    Object.assign(world.tileAt(2, 2), {
      fg: 4632,
      extra: { notes: "PA-Vg#", volumeRaw: 73 },
    });
    firstStore.saveWorld(world);

    const secondStore = new LocalSandboxStore(directory, { itemLookup });
    const restored = secondStore.loadWorld("AUDIORELOAD");
    assert.deepEqual(restored.tileAt(2, 2).extra, {
      notes: "PA-Vg#",
      volumeRaw: 73,
    });
    assert.equal(
      restored.serializeTile(2, 2).subarray(8).toString("hex"),
      "38060050412d56672349000000",
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("Audio Gear emits discriminator 56, notes string, and raw u32", () => {
  assert.deepEqual(createAudioGearExtra(), { notes: "", volumeRaw: 0 });
  assert.equal(serializeAudioGearExtra().toString("hex"), "38000000000000");
  assert.equal(
    serializeAudioGearExtra({ notes: "PA-", volumeRaw: 100 }).toString("hex"),
    "38030050412d64000000",
  );
  assert.equal(normalizeAudioGearNotes("PA-Bc#Vg b"), null);
  assert.equal(normalizeAudioGearNotes("PA-".repeat(5)), "PA-".repeat(5));
  assert.equal(normalizeAudioGearNotes("PA-".repeat(6)), null);
  assert.deepEqual(sanitizeAudioGearExtra({ notes: "bad", volumeRaw: 999 }), {
    notes: "",
    volumeRaw: 100,
  });
});

test("Audio Rack placement and dialog round-trip keep exact v27 framing", () => {
  const world = LocalWorld.create("AUDIO", 10, 10, { itemLookup });
  const tile = world.tileAt(1, 1);
  assert.equal(
    applyBasicTileAction(tile, byID.get(4632), { world }).reason,
    "audio-gear",
  );
  assert.equal(
    world.serializeTile(1, 1).toString("hex"),
    "181200000000010038000000000000",
  );
  assert.match(buildAudioGearDialog(tile, 1, 1, "Audio Rack"), /audio_notes/);
  const applied = applyAudioGearDialogReturn(world, {
    tilex: "1|",
    tiley: "1|",
    audio_notes: "PA-|",
    audio_volume_raw: "100|",
  });
  assert.equal(applied.accepted, true);
  assert.deepEqual(tile.extra, { notes: "PA-", volumeRaw: 100 });
  assert.equal(
    world.serializeTile(1, 1).toString("hex"),
    "181200000000010038030050412d64000000",
  );
  assert.equal(sanitizeBasicWorld(world, itemLookup), 0);

  const rejected = applyAudioGearDialogReturn(world, {
    tilex: "1",
    tiley: "1",
    audio_notes: "PA-|injected",
    audio_volume_raw: "50",
  });
  assert.equal(rejected.accepted, false);
  assert.deepEqual(tile.extra, { notes: "PA-", volumeRaw: 100 });
});
