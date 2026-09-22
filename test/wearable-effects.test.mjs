import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { localRequiredBreakHits, localPunchBlockDamage } from "../src/sandbox-protocol.mjs";
import {
  LOCAL_HEAT_CONTACT_STATE_FLAG,
  LOCAL_PAIN_CONTACT_STATE_FLAG,
  localContactDamageForState,
} from "../src/contact-damage.mjs";
import { decodeItemCatalog } from "../src/item-catalog.mjs";
import { BLUEBERRY_SKIN_COLOR, TEMPORARY_POWER } from "../src/temporary-effects.mjs";
import {
  CHARACTER_STATE,
  PUNCH_DAMAGE_ITEMS,
  CLOTHING_SLOTS,
  HAZMAT_BOOTS_ITEM_ID,
  FIRE_HOSE_ITEM_ID,
  FIRE_HOSE_POWER,
  RING_OF_RANGE_ITEM_ID,
  RING_OF_RANGE_OWNED_DELTA,
  RING_OF_RANGE_UNOWNED_DELTA,
  XENONITE_FLAGS,
  XENONITE_FLAGS_2,
  buildCharacterStateTankConfig,
  clothingSlotForBodyPart,
  clothingSlotForItem,
  clothingVariantGroups,
  createClothingSlots,
  decodeXenonitePolicy,
  resolveWearableEffects,
  serializeCharacterStatePacket,
  toggleWearable,
  unequipAllWearables,
  wearableEffectForItem,
} from "../src/wearable-effects.mjs";

test("Pickaxe Enhanced Digging accelerates ordinary blocks and providers without changing knockback", () => {
  const base = resolveWearableEffects(), pickaxe = resolveWearableEffects({ equipped: { hand: 98 } });
  assert.ok(pickaxe.powers.includes("enhancedDigging"));
  assert.equal(localPunchBlockDamage(pickaxe), 8);
  assert.equal(pickaxe.punchPower, base.punchPower);
  assert.equal(pickaxe.punchRange, base.punchRange);
  for (const [id, plainHits, enhancedHits] of [[2,3,3],[866,6,5],[928,6,5],[1008,8,6]]) {
    const item = wearableByID.get(id);
    assert.equal(localRequiredBreakHits(item, base), plainHits);
    assert.equal(localRequiredBreakHits(item, pickaxe), enhancedHits);
  }
  assert.equal(resolveWearableEffects({ equipped: {} }).blockDamage, 0);
});

test("Blueberry layers temporary blue skin without changing saved profile or clothing", () => {
  const base = { skinColor: 0x123456ff };
  const equipped = { face: 290 };
  const blue = resolveWearableEffects({ equipped, base, temporaryPowers: [TEMPORARY_POWER.BLUE_SKIN] });
  assert.equal(blue.skinColor, BLUEBERRY_SKIN_COLOR);
  assert.ok(blue.temporaryPowers.includes("blueSkin"));
  assert.equal(base.skinColor, 0x123456ff);
  assert.deepEqual(equipped, { face: 290 });
  assert.equal(resolveWearableEffects({ equipped, base }).skinColor, 0x64646496);
  assert.equal(resolveWearableEffects({ base }).skinColor, base.skinColor);
  const blocked = resolveWearableEffects({
    equipped, base, temporaryPowers: [TEMPORARY_POWER.BLUE_SKIN],
    xenonite: { flags2: XENONITE_FLAGS_2.BLOCK_TEMPORARY_POWERUPS },
  });
  assert.equal(blocked.skinColor, 0x64646496);
  assert.deepEqual(blocked.temporaryPowers, []);
});
import {
  RING_OF_NATURE_ITEM_ID,
  RING_OF_NATURE_POWER,
} from "../src/seed-growth-modifiers.mjs";
import {
  DREAMCATCHER_STAFF_ITEM_ID,
  FUEL_PACK_ITEM_ID,
  HARVESTER_ITEM_IDS,
} from "../src/tree-harvest-modifiers.mjs";

const wearableCatalogue = decodeItemCatalog(
  readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url)),
);
const wearableByID = new Map(
  wearableCatalogue.items.map((item) => [item.id, item]),
);

test("maps all nine clothing body parts into OnSetClothing groups", () => {
  assert.deepEqual(CLOTHING_SLOTS, [
    "hat",
    "shirt",
    "pants",
    "shoes",
    "face",
    "hand",
    "back",
    "hair",
    "chest",
  ]);
  assert.deepEqual(
    CLOTHING_SLOTS.map((_, bodyPart) => clothingSlotForBodyPart(bodyPart)),
    CLOTHING_SLOTS,
  );
  assert.equal(clothingSlotForBodyPart(9), null);
  assert.equal(clothingSlotForItem({ id: 2, type: 17, bodyPart: 6 }), null);
  assert.equal(clothingSlotForItem({ id: 156, type: 20, bodyPart: 6 }), "back");

  const clothing = Object.fromEntries(
    CLOTHING_SLOTS.map((slot, index) => [slot, index + 1]),
  );
  assert.deepEqual(clothingVariantGroups(clothing), [
    [8, 2, 3],
    [4, 5, 6],
    [7, 1, 9],
  ]);
});

test("toggles valid wearables without mutating the caller's slots", () => {
  const original = createClothingSlots({ back: 362 });
  const equipped = toggleWearable(original, { id: 156, type: 20, bodyPart: 6 });
  assert.deepEqual(original, createClothingSlots({ back: 362 }));
  assert.equal(equipped.accepted, true);
  assert.equal(equipped.slot, "back");
  assert.equal(equipped.replacedItemID, 362);
  assert.equal(equipped.clothing.back, 156);

  const removed = toggleWearable(equipped.clothing, {
    id: 156,
    type: 20,
    bodyPart: 6,
  });
  assert.equal(removed.equipped, false);
  assert.equal(removed.clothing.back, 0);

  const rejected = toggleWearable(original, { id: 2, type: 17, bodyPart: 6 });
  assert.equal(rejected.accepted, false);
  assert.deepEqual(rejected.clothing, original);
});

test("native wardrobe unequip-all clears every slot without losing item IDs", () => {
  const clothing = createClothingSlots({
    hat: 100,
    shirt: 102,
    back: 156,
  });
  const result = unequipAllWearables(clothing);
  assert.equal(result.accepted, true);
  assert.equal(result.changed, true);
  assert.deepEqual(result.unequippedItemIDs, [100, 102, 156]);
  assert.ok(Object.values(result.clothing).every((itemID) => itemID === 0));
  assert.deepEqual(clothing, createClothingSlots({ hat: 100, shirt: 102, back: 156 }));

  const empty = unequipAllWearables(result.clothing);
  assert.equal(empty.changed, false);
  assert.deepEqual(empty.unequippedItemIDs, []);
});

test("unknown wearables are cosmetic while seeded wings and shoes grant powers", () => {
  assert.equal(wearableEffectForItem(15_000).kind, "cosmetic");
  const result = resolveWearableEffects({
    equipped: [15_000, 156, 496],
  });
  assert.equal(result.charState & CHARACTER_STATE.DOUBLE_JUMP, 2);
  assert.equal(result.speed, 1260);
  assert.deepEqual(result.powers, ["doubleJump", "speedy"]);
  assert.deepEqual(result.recognizedItemIDs, [156, 496]);
  assert.deepEqual(result.cosmeticItemIDs, [15_000]);
});

test("Fire Hose retains its non-damaging capability when Xenonite blocks strong punch", () => {
  const hose = wearableByID.get(FIRE_HOSE_ITEM_ID);
  assert.equal(hose.name, "Fire Hose");
  assert.equal(hose.bodyPart, 5);
  assert.match(hose.description, /does no damage to blocks at all/u);
  const profile = resolveWearableEffects({ equipped: { hand: hose.id }, xenonite: { flags: XENONITE_FLAGS.BLOCK_STRONG_PUNCH } });
  assert.equal(profile.punchID, 57);
  assert.ok(profile.powers.includes(FIRE_HOSE_POWER));
  assert.ok(!profile.powers.includes("strongPunch"));
  assert.ok(!resolveWearableEffects({ equipped: {} }).powers.includes(FIRE_HOSE_POWER));
});

test("Asbestos and exact Hazmat Boots halve only Lava-family damage", () => {
  const hazmat = wearableByID.get(HAZMAT_BOOTS_ITEM_ID);
  assert.equal(hazmat.name, "Hazmat Boots");
  assert.equal(hazmat.type, 20);
  assert.equal(hazmat.bodyPart, 3);
  assert.match(hazmat.description, /Reduces Lava damage by 50%\./u);

  const protectedProfile = resolveWearableEffects({ equipped: [250] });
  assert.equal(protectedProfile.fireDamageMultiplier, 0.5);
  assert.ok(protectedProfile.powers.includes("heatResistance"));

  const hazmatProfile = resolveWearableEffects({
    equipped: { shoes: HAZMAT_BOOTS_ITEM_ID },
  });
  assert.equal(hazmatProfile.fireDamageMultiplier, 0.5);
  assert.ok(hazmatProfile.powers.includes("heatResistance"));
  assert.equal(
    localContactDamageForState(
      LOCAL_HEAT_CONTACT_STATE_FLAG | LOCAL_PAIN_CONTACT_STATE_FLAG,
      hazmatProfile,
    ).totalDamage,
    3,
  );

  const combined = resolveWearableEffects({
    equipped: [250, HAZMAT_BOOTS_ITEM_ID],
  });
  assert.equal(combined.fireDamageMultiplier, 0.5);

  const blocked = resolveWearableEffects({
    equipped: [HAZMAT_BOOTS_ITEM_ID],
    xenonite: { flags2: XENONITE_FLAGS_2.BLOCK_HEAT_RESISTANCE },
  });
  assert.equal(blocked.fireDamageMultiplier, 1);
  assert.ok(!blocked.powers.includes("heatResistance"));
});

test("covers the audited wing list and punch/build-range wearables", () => {
  const result = resolveWearableEffects({
    equipped: [4414, 4746, 3066],
  });
  assert.equal(result.charState & CHARACTER_STATE.DOUBLE_JUMP, 2);
  assert.equal(result.buildRange, 0x81);
  assert.equal(result.punchRange, 0x81);
  assert.equal(result.punchPower, 500);
  assert.equal(result.punchID, 57);
  assert.deepEqual(result.powers, [
    "doubleJump",
    "fireHose",
    "longBuild",
    "longPunch",
    "strongPunch",
  ]);

  const devilHorns = resolveWearableEffects({ equipped: [4748] });
  assert.equal(devilHorns.punchID, 40);
  assert.equal(devilHorns.buildRange, 0x81);
  const dragon = resolveWearableEffects({ equipped: [4750] });
  assert.equal(dragon.punchID, 0);
  assert.equal(dragon.buildRange, 0x81);
});

test("rejects cross-version false positives and applies audited cosmetic combat effects", () => {
  for (const itemID of [3604, 3762, 4428, 4440, 4442, 4536, 6162]) {
    assert.equal(wearableEffectForItem(itemID).kind, "cosmetic");
  }

  const result = resolveWearableEffects({ equipped: [290, 1782, 1904] });
  assert.equal(
    result.charState & CHARACTER_STATE.RENDER_EYES_ONLY,
    CHARACTER_STATE.RENDER_EYES_ONLY,
  );
  assert.equal(result.skinColor, 0x64646496);
  assert.equal(result.punchID, 21);
  assert.equal(result.punchPower, 500);
  assert.equal(result.blockDamage, 2);
  assert.deepEqual(result.powers, [
    "blockDamage",
    "enhancedDigging",
    "longPunch",
    "ninjaSkin",
    "renderEyesOnly",
    "strongPunch",
  ]);
});

test("combines double-jump, slow-fall, and experimental high-jump clothing", () => {
  const wings = resolveWearableEffects({ equipped: [8286] });
  assert.equal(wings.charState & CHARACTER_STATE.DOUBLE_JUMP, 2);
  assert.equal(wings.char2State & (1 << 18), 1 << 18);
  assert.deepEqual(wings.powers, ["doubleJump", "slowFall"]);

  const combined = resolveWearableEffects({ equipped: [1762] });
  assert.equal(combined.char2State & (1 << 18), 1 << 18);
  assert.equal(combined.gravity, 700);
  assert.deepEqual(combined.powers, ["highJump", "slowFall"]);

  const blocked = resolveWearableEffects({
    equipped: [1762],
    xenonite: { flags: XENONITE_FLAGS.BLOCK_HIGH_JUMP },
  });
  assert.equal(blocked.gravity, 1000);
  assert.deepEqual(blocked.powers, ["slowFall"]);
});

test("maps cross-validated legacy punch visuals", () => {
  for (const [itemID, punchID] of [
    [138, 1],
    [930, 8],
    [7504, 17],
    [2908, 29],
  ]) {
    const result = resolveWearableEffects({ equipped: [itemID] });
    assert.equal(result.punchID, punchID);
    assert.deepEqual(result.powers, [138,7504].includes(itemID) ? ["longPunch", "punchVisual"] : itemID === 930 ? ["enhancedDigging", "punchVisual"] : ["punchVisual"]);
  }
});

test("Digger's Spade keeps its punch visual and advertises its narrow dig power", () => {
  const result = resolveWearableEffects({ equipped: [2952] });
  assert.equal(result.punchID, 29);
  assert.deepEqual(result.powers, ["diggersSpade", "punchVisual"]);
});

test("Poseidon's Digger's Trident advertises only its targeted dig power", () => {
  const result = resolveWearableEffects({ equipped: [7434] });
  assert.equal(result.punchID, 0);
  assert.deepEqual(result.powers, ["poseidonsDiggerTrident"]);
});

test("Ring of Nature advertises only its planting and splicing capability", () => {
  const effect = wearableEffectForItem(RING_OF_NATURE_ITEM_ID);
  assert.equal(effect.kind, "gameplay");
  assert.deepEqual(effect.powers, [RING_OF_NATURE_POWER]);
  const result = resolveWearableEffects({
    equipped: { hand: RING_OF_NATURE_ITEM_ID },
  });
  assert.equal(result.speed, 1200);
  assert.equal(result.gravity, 1000);
  assert.equal(result.buildRange, 0x80);
  assert.equal(result.punchRange, 0x80);
  assert.deepEqual(result.powers, [RING_OF_NATURE_POWER]);
});

test("Dreamcatcher Staff advertises its server-side tree reward roll", () => {
  const result = resolveWearableEffects({
    equipped: { hand: DREAMCATCHER_STAFF_ITEM_ID },
  });
  assert.equal(result.buildRange, 0x80);
  assert.equal(result.punchRange, 0x80);
  assert.deepEqual(result.powers, ["extraTreeFruitChance"]);
});

test("Harvester and Fuel Pack advertise their audited tree capability", () => {
  for (const itemID of HARVESTER_ITEM_IDS) {
    const result = resolveWearableEffects({ equipped: { shoes: itemID } });
    assert.equal(result.speed, 1100, "Harvester keeps its pinned slow movement");
    assert.deepEqual(result.powers, [
      "fuelledDoubleFruit",
      "slow",
    ]);
  }
  const fuel = resolveWearableEffects({ equipped: { back: FUEL_PACK_ITEM_ID } });
  assert.deepEqual(fuel.powers, ["harvesterFuel"]);
});

test("Ring of Range grants exact owned and non-owned build/punch reach", () => {
  const ring = wearableByID.get(RING_OF_RANGE_ITEM_ID);
  assert.equal(ring.name, "Ring of Range");
  assert.equal(ring.type, 20);
  assert.equal(ring.bodyPart, 5);
  assert.match(ring.description, /worlds which you own/u);
  assert.equal(RING_OF_RANGE_UNOWNED_DELTA, 1);
  assert.equal(RING_OF_RANGE_OWNED_DELTA, 3);

  const unowned = resolveWearableEffects({
    equipped: { hand: RING_OF_RANGE_ITEM_ID },
    ownsWorld: false,
  });
  assert.equal(unowned.buildRange, 0x81);
  assert.equal(unowned.punchRange, 0x81);
  assert.deepEqual(unowned.powers, ["longBuild", "longPunch", "ringOfRange"]);

  const owned = resolveWearableEffects({
    equipped: { hand: RING_OF_RANGE_ITEM_ID },
    ownsWorld: true,
  });
  assert.equal(owned.buildRange, 0x83);
  assert.equal(owned.punchRange, 0x83);

  const blocked = resolveWearableEffects({
    equipped: { hand: RING_OF_RANGE_ITEM_ID },
    ownsWorld: true,
    xenonite: {
      flags2:
        XENONITE_FLAGS_2.BLOCK_LONG_PUNCH |
        XENONITE_FLAGS_2.BLOCK_LONG_BUILD,
    },
  });
  assert.equal(blocked.buildRange, 0x80);
  assert.equal(blocked.punchRange, 0x80);
  assert.deepEqual(blocked.powers, ["ringOfRange"]);
});

test("Xenonite is resolved after equipment and force wins malformed conflicts", () => {
  const blocked = resolveWearableEffects({
    equipped: [156, 496],
    xenonite: {
      flags:
        XENONITE_FLAGS.BLOCK_DOUBLE_JUMP | XENONITE_FLAGS.BLOCK_SPEED,
    },
  });
  assert.equal(blocked.charState & CHARACTER_STATE.DOUBLE_JUMP, 0);
  assert.equal(blocked.speed, 1200);
  assert.equal(blocked.acceleration, 250);
  assert.deepEqual(blocked.powers, []);

  const forced = resolveWearableEffects({
    equipped: [15_000],
    xenonite: {
      flags:
        XENONITE_FLAGS.FORCE_DOUBLE_JUMP |
        XENONITE_FLAGS.BLOCK_DOUBLE_JUMP |
        XENONITE_FLAGS.FORCE_HIGH_JUMP |
        XENONITE_FLAGS.FORCE_STRONG_PUNCH |
        XENONITE_FLAGS.FORCE_SPEED,
      flags2:
        XENONITE_FLAGS_2.FORCE_HEAT_RESISTANCE |
        XENONITE_FLAGS_2.FORCE_LONG_PUNCH |
        XENONITE_FLAGS_2.FORCE_LONG_BUILD |
        XENONITE_FLAGS_2.BLOCK_TEMPORARY_POWERUPS,
    },
  });
  assert.equal(forced.xenonite.doubleJump, "force");
  assert.equal(forced.charState & CHARACTER_STATE.DOUBLE_JUMP, 2);
  assert.equal(forced.gravity, 700);
  assert.equal(forced.punchPower, 500);
  assert.equal(forced.speed, 1260);
  assert.equal(forced.acceleration, 310);
  assert.equal(forced.punchRange, 0x82);
  assert.equal(forced.buildRange, 0x81);
  assert.equal(forced.fireDamageMultiplier, 0.5);
  assert.equal(forced.temporaryPowerupsAllowed, false);
});

test("temporary consumable powers resolve before Xenonite and never stack blindly", () => {
  const active = resolveWearableEffects({
    equipped: [496],
    temporaryPowers: ["highJump", "speedy", "punchDamage", "unknown"],
  });
  assert.equal(active.gravity, 700);
  assert.equal(active.speed, 1260);
  assert.equal(active.acceleration, 310);
  assert.equal(active.blockDamage, 2);
  assert.deepEqual(active.temporaryPowers, ["highJump", "punchDamage", "speedy"]);

  const blockedAll = resolveWearableEffects({
    temporaryPowers: ["highJump", "speedy", "punchDamage"],
    xenonite: { flags2: XENONITE_FLAGS_2.BLOCK_TEMPORARY_POWERUPS },
  });
  assert.equal(blockedAll.gravity, 1000);
  assert.equal(blockedAll.speed, 1200);
  assert.equal(blockedAll.blockDamage, 0);
  assert.equal(blockedAll.temporaryPowerupsAllowed, false);
  assert.deepEqual(blockedAll.temporaryPowers, []);

  const blockedHighJump = resolveWearableEffects({
    temporaryPowers: ["highJump", "punchDamage"],
    xenonite: { flags: XENONITE_FLAGS.BLOCK_HIGH_JUMP },
  });
  assert.equal(blockedHighJump.gravity, 1000);
  assert.equal(blockedHighJump.blockDamage, 2);
  assert.deepEqual(blockedHighJump.temporaryPowers, ["punchDamage"]);
});

test("Spike Juice immunity is temporary and Xenonite heat block suppresses it", () => {
  const active = resolveWearableEffects({
    temporaryPowers: [TEMPORARY_POWER.SPIKE_JUICE_IMMUNITY],
  });
  assert.ok(active.temporaryPowers.includes(TEMPORARY_POWER.SPIKE_JUICE_IMMUNITY));
  assert.ok(active.powers.includes(TEMPORARY_POWER.SPIKE_JUICE_IMMUNITY));

  const blocked = resolveWearableEffects({
    temporaryPowers: [TEMPORARY_POWER.SPIKE_JUICE_IMMUNITY],
    xenonite: { flags2: XENONITE_FLAGS_2.BLOCK_HEAT_RESISTANCE },
  });
  assert.ok(!blocked.temporaryPowers.includes(TEMPORARY_POWER.SPIKE_JUICE_IMMUNITY));
  assert.ok(!blocked.powers.includes(TEMPORARY_POWER.SPIKE_JUICE_IMMUNITY));
});

test("decodes exact Xenonite bytes independently", () => {
  const policy = decodeXenonitePolicy({
    flags: XENONITE_FLAGS.FORCE_DOUBLE_JUMP | XENONITE_FLAGS.BLOCK_SPEED,
    flags2:
      XENONITE_FLAGS_2.BLOCK_HEAT_RESISTANCE |
      XENONITE_FLAGS_2.BLOCK_LONG_BUILD,
  });
  assert.equal(policy.doubleJump, "force");
  assert.equal(policy.speedy, "block");
  assert.equal(policy.heatResistance, "block");
  assert.equal(policy.longBuild, "block");
  assert.equal(policy.longPunch, "inherit");

  const unknownHighBit = decodeXenonitePolicy({ flags2: 0x100 });
  assert.equal(unknownHighBit.flags2, 0x100);
  assert.equal(unknownHighBit.heatResistance, "inherit");
  assert.equal(unknownHighBit.longPunch, "inherit");
  assert.equal(unknownHighBit.longBuild, "inherit");
  assert.equal(unknownHighBit.blockTemporaryPowerups, false);
});

test("builds subtype-20 fields and exposes the missing water-speed write", () => {
  const profile = resolveWearableEffects({ equipped: [156, 496] });
  assert.deepEqual(buildCharacterStateTankConfig(profile, { netID: 42 }), {
    tank: {
      type: 20,
      punchID: 0,
      buildRange: 0x80,
      punchRange: 0x80,
      netID: 42,
      targetNetID: 0,
      state: 0,
      info: CHARACTER_STATE.DOUBLE_JUMP,
      xPos: 1260,
      yPos: 200,
      xSpeed: 250,
      ySpeed: 1000,
      xPunch: 0,
      yPunch: 0,
    },
    manualWrites: [{ method: "writeFloatLE", offset: 20, value: 125 }],
  });

  const packet = serializeCharacterStatePacket(profile, { netID: 42 });
  assert.equal(packet.length, 60);
  assert.equal(packet.readUInt32LE(0), 4);
  assert.equal(packet.readUInt8(4), 20);
  assert.equal(packet.readUInt8(6), 0x80);
  assert.equal(packet.readInt32LE(8), 42);
  assert.equal(packet.readUInt32LE(16), 0);
  assert.equal(packet.readFloatLE(20), 125);
  assert.equal(packet.readUInt32LE(24), CHARACTER_STATE.DOUBLE_JUMP);
  assert.equal(packet.readFloatLE(28), 1260);
  assert.equal(packet.readFloatLE(32), 200);
  assert.equal(packet.readFloatLE(36), 250);
  assert.equal(packet.readFloatLE(40), 1000);
  assert.equal(packet.readUInt32LE(56), 0);
});

test("wiki-confirmed Punch Damage clothes share Pickaxe damage and cannot stack", () => {
  assert.equal(PUNCH_DAMAGE_ITEMS.length,294);
  assert.equal(new Set(PUNCH_DAMAGE_ITEMS.map(i=>i.itemID)).size,294);
  for(const entry of PUNCH_DAMAGE_ITEMS) {
    const item=wearableByID.get(entry.itemID);
    assert.equal(item.name,entry.name);
    assert.equal(item.type,20);
    assert.ok(entry.revision>0);
    assert.equal(localPunchBlockDamage(resolveWearableEffects({equipped:[entry.itemID]}),wearableByID.get(10)),8,entry.name);
    for(const temporaryPowers of [[],[TEMPORARY_POWER.PUNCH_DAMAGE]]) {
      const profile=resolveWearableEffects({equipped:[entry.itemID,98,6260],temporaryPowers});
      assert.equal(localPunchBlockDamage(profile,wearableByID.get(2)),8,entry.name);
      assert.equal(localRequiredBreakHits(wearableByID.get(2),profile),3,entry.name);
      assert.equal(localRequiredBreakHits(wearableByID.get(10),profile),8,entry.name);
    }
  }
  assert.equal(localPunchBlockDamage(resolveWearableEffects({equipped:{chest:6260}})),8);
  assert.equal(localPunchBlockDamage(resolveWearableEffects()),6);
  assert.equal(localPunchBlockDamage(resolveWearableEffects({equipped:{hand:1748}})),6,"fuel-dependent Flamethrower is excluded");
  assert.equal(localPunchBlockDamage(resolveWearableEffects({equipped:{hand:3066,chest:6260}})),0,"Fire Hose takes precedence");
  const blocked=resolveWearableEffects({equipped:{chest:6260},temporaryPowers:[TEMPORARY_POWER.PUNCH_DAMAGE],xenonite:{flags:XENONITE_FLAGS.BLOCK_STRONG_PUNCH,flags2:XENONITE_FLAGS_2.BLOCK_TEMPORARY_POWERUPS}});
  assert.equal(localPunchBlockDamage(blocked),8,"blocking knockback/temporary powers does not remove equipped digging");
});

test("Mining Mech one-hits its four cave materials and uses ordinary enhanced digging elsewhere", () => {
  const profile=resolveWearableEffects({equipped:{chest:9376}});
  for(const id of [3556,3564,9380,9382]) assert.equal(localRequiredBreakHits(wearableByID.get(id),profile),1);
  for(const id of [2,14,850,1536]) assert.equal(localRequiredBreakHits(wearableByID.get(id),profile),3);
  assert.equal(localRequiredBreakHits(wearableByID.get(10),profile),8);
  const hose=resolveWearableEffects({equipped:{hand:3066,chest:9376}});
  assert.equal(localRequiredBreakHits(wearableByID.get(3564),hose),Infinity);
});
