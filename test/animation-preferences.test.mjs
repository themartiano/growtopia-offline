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
import { TankPacket } from "growtopia.js";
import { decodeVariantList } from "../src/variant-list.mjs";
import {
  ANIMATION_PREFERENCE_EVENT,
  animationPreferenceStateVariants,
  createAnimationPreferences,
  encodeAnimationPreferenceVariant,
  parseAnimationPreferenceAction,
  stageAnimationPreference,
} from "../src/animation-preferences.mjs";
import { LocalSandboxStore } from "../src/local-sandbox.mjs";

function decodeVariantPayload(payload) {
  const packet = TankPacket.from({
    type: 1,
    netID: -1,
    state: 0x8,
    data: () => payload,
  }).parse();
  return decodeVariantList(packet);
}

test("accepts only the exact v5.55 death and respawn action fields and ID domain", () => {
  assert.deepEqual(
    parseAnimationPreferenceAction({ action: "setDeath", animDeath: "3" }),
    { key: "death", value: 3, event: "OnChangeDeathAnim" },
  );
  assert.deepEqual(
    parseAnimationPreferenceAction({ action: "setRespawn", animRespawn: "0" }),
    { key: "respawn", value: 0, event: "OnChangeRespawnAnim" },
  );
  for (const fields of [
    { action: "setDeath", animDeath: "4" },
    { action: "setDeath", animDeath: "01" },
    { action: "setDeath", animRespawn: "1" },
    { action: "setRespawn", animRespawn: "-1" },
    { action: "setRespawn", animRespawn: 1 },
  ]) {
    assert.equal(parseAnimationPreferenceAction(fields), null);
  }

  const initial = createAnimationPreferences();
  assert.deepEqual(stageAnimationPreference(initial, "death", 2), {
    death: 2,
    respawn: 0,
  });
  assert.throws(
    () => stageAnimationPreference(initial, "respawn", 4),
    /selection/i,
  );
});

test("encodes exact signed ownership masks before unsigned current selections", () => {
  const decoded = animationPreferenceStateVariants({ death: 2, respawn: 3 })
    .map(decodeVariantPayload);
  assert.deepEqual(decoded, [
    [
      { index: 0, type: 2, typeName: "STRING", value: "UpdateOwnedDeathAnim" },
      { index: 1, type: 9, typeName: "SIGNED_INT", value: 7 },
    ],
    [
      { index: 0, type: 2, typeName: "STRING", value: "OnChangeDeathAnim" },
      { index: 1, type: 5, typeName: "UNSIGNED_INT", value: 2 },
    ],
    [
      { index: 0, type: 2, typeName: "STRING", value: "UpdateOwnedRespawnAnim" },
      { index: 1, type: 9, typeName: "SIGNED_INT", value: 7 },
    ],
    [
      { index: 0, type: 2, typeName: "STRING", value: "OnChangeRespawnAnim" },
      { index: 1, type: 5, typeName: "UNSIGNED_INT", value: 3 },
    ],
  ]);

  assert.throws(
    () => encodeAnimationPreferenceVariant(
      ANIMATION_PREFERENCE_EVENT.CHANGE_DEATH,
      4,
    ),
    /invalid animation preference Variant/i,
  );
  assert.throws(
    () => encodeAnimationPreferenceVariant(
      ANIMATION_PREFERENCE_EVENT.OWNED_DEATH,
      3,
    ),
    /invalid animation preference Variant/i,
  );
});

test("persists animation preferences atomically and rejects malformed state", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-animation-preferences-"));
  const path = join(directory, "animation-preferences.json");
  try {
    const store = new LocalSandboxStore(directory);
    assert.deepEqual(store.loadAnimationPreferences(), { death: 0, respawn: 0 });

    const saved = store.saveAnimationPreferences({ death: 3, respawn: 2 });
    saved.death = 0;
    assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), {
      schema: 1,
      death: 3,
      respawn: 2,
    });
    assert.equal(statSync(path).mode & 0o777, 0o600);
    assert.equal(existsSync(`${path}.tmp`), false);
    assert.deepEqual(new LocalSandboxStore(directory).loadAnimationPreferences(), {
      death: 3,
      respawn: 2,
    });

    assert.throws(
      () => store.saveAnimationPreferences({ death: 4, respawn: 0 }),
      /invalid local animation preference state/i,
    );
    assert.equal(JSON.parse(readFileSync(path, "utf8")).death, 3);

    writeFileSync(path, JSON.stringify({ schema: 1, death: 1, respawn: 9 }));
    assert.throws(
      () => new LocalSandboxStore(directory).loadAnimationPreferences(),
      /animation-preferences save schema/i,
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
