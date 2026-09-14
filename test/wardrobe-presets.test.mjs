import assert from "node:assert/strict";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { LocalSandboxStore } from "../src/local-sandbox.mjs";
import {
  applyWardrobePreset,
  createWardrobePresets,
  saveCurrentWardrobePreset,
  wardrobePresetUpdateArguments,
} from "../src/wardrobe-presets.mjs";

const ZERO_PRESET = Object.freeze(Array(10).fill(0));

test("serializes native wardrobe presets in exact one/two ten-token order", () => {
  const empty = createWardrobePresets();
  const saved = saveCurrentWardrobePreset(empty, "one", {
    hat: 10,
    shirt: 11,
    pants: 12,
    shoes: 13,
    face: 14,
    hand: 15,
    back: 16,
    hair: 17,
    chest: 18,
  });

  assert.deepEqual(saved.one, [10, 11, 12, 13, 14, 15, 16, 17, 18, 0]);
  assert.deepEqual(saved.two, ZERO_PRESET);
  assert.deepEqual(wardrobePresetUpdateArguments(saved), [
    "OnWardrobePresetUpdate",
    "10|11|12|13|14|15|16|17|18|0",
    "0|0|0|0|0|0|0|0|0|0",
  ]);
  assert.throws(
    () => saveCurrentWardrobePreset(saved, "custom", {}),
    /preset key/i,
  );
});

test("loads owned matching clothing, clears zeros, and preserves ignored slots", () => {
  const current = {
    hat: 900,
    shirt: 901,
    pants: 902,
    shoes: 903,
    face: 904,
    hand: 905,
    back: 906,
    hair: 907,
    chest: 908,
  };
  const preset = [100, 101, 102, 0, 104, 105, 999, 107, 108, 777];
  const itemLookup = {
    byID: new Map([
      [100, { id: 100, type: 20, bodyPart: 0 }],
      [101, { id: 101, type: 20, bodyPart: 1 }],
      [102, { id: 102, type: 20, bodyPart: 3 }],
      [104, { id: 104, type: 20, bodyPart: 4 }],
      [105, { id: 105, type: 20, bodyPart: 5 }],
      [107, { id: 107, type: 17, bodyPart: 7 }],
      [108, { id: 108, type: 20, bodyPart: 8 }],
    ]),
  };
  const inventory = new Map([
    [100, 1],
    [102, 1],
    [104, 0],
    [105, 200],
    [999, 1],
    [107, 1],
    [108, 1],
  ]);

  const result = applyWardrobePreset(current, preset, {
    inventory,
    itemLookup,
  });
  assert.equal(result.accepted, true);
  assert.equal(result.changed, true);
  assert.deepEqual(result.clothing, {
    hat: 100,
    shirt: 901,
    pants: 902,
    shoes: 0,
    face: 904,
    hand: 105,
    back: 906,
    hair: 907,
    chest: 108,
  });
  assert.deepEqual(result.appliedSlots, ["hat", "hand", "chest"]);
  assert.deepEqual(result.clearedSlots, ["shoes"]);
  assert.deepEqual(result.ignoredSlots, [
    { slot: "shirt", itemID: 101 },
    { slot: "pants", itemID: 102 },
    { slot: "face", itemID: 104 },
    { slot: "back", itemID: 999 },
    { slot: "hair", itemID: 107 },
  ]);
  assert.equal(result.deferredArtifactID, 777);
  assert.deepEqual(current, {
    hat: 900,
    shirt: 901,
    pants: 902,
    shoes: 903,
    face: 904,
    hand: 905,
    back: 906,
    hair: 907,
    chest: 908,
  });
});

test("rejects malformed preset payloads without changing clothing", () => {
  const current = { back: 156 };
  const result = applyWardrobePreset(current, [0, 0], {
    inventory: new Map(),
    itemLookup: { byID: new Map() },
  });
  assert.equal(result.accepted, false);
  assert.equal(result.changed, false);
  assert.equal(result.clothing.back, 156);
});

test("persists the two presets atomically and fails closed on malformed state", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-wardrobe-presets-"));
  const path = join(directory, "wardrobe-presets.json");
  try {
    const store = new LocalSandboxStore(directory);
    assert.deepEqual(store.loadWardrobePresets(), {
      one: ZERO_PRESET,
      two: ZERO_PRESET,
    });

    const source = {
      one: [1, 2, 3, 4, 5, 6, 7, 8, 9, 0],
      two: [10, 11, 12, 13, 14, 15, 16, 17, 18, 0],
    };
    const saved = store.saveWardrobePresets(source);
    saved.one[0] = 999;
    assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), {
      schema: 1,
      one: source.one,
      two: source.two,
    });
    assert.equal(statSync(path).mode & 0o777, 0o600);
    assert.equal(existsSync(`${path}.tmp`), false);
    assert.deepEqual(new LocalSandboxStore(directory).loadWardrobePresets(), source);

    assert.throws(
      () => store.saveWardrobePresets({ one: [0], two: [...ZERO_PRESET] }),
      /invalid local wardrobe preset state/i,
    );
    assert.deepEqual(JSON.parse(readFileSync(path, "utf8")).one, source.one);

    writeFileSync(
      path,
      JSON.stringify({ schema: 1, one: [...ZERO_PRESET], two: [0] }),
    );
    assert.throws(
      () => new LocalSandboxStore(directory).loadWardrobePresets(),
      /wardrobe-presets save schema/i,
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
