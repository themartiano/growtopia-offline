/**
 * Material-specific tile feedback used by the exact v5.55 desktop client.
 *
 * The native tile-change handler reads the item's runtime material value and
 * switches only on 1 (glass), 2 (rock), and 3 (metal). Every other material
 * takes the wood/organic default. The damage switch starts at ARM64 relative
 * offset 0x7fa394 and the destruction switch at 0x7fa4e0.
 */

export const TILE_MATERIAL_SOUND_FAMILIES = Object.freeze({
  wood: Object.freeze({
    damage: "wood_damage.wav",
    destroyed: "wood_break.wav",
  }),
  glass: Object.freeze({
    damage: "glass_hit.wav",
    destroyed: "punch_glass.wav",
  }),
  rock: Object.freeze({
    damage: "rock_hit.wav",
    destroyed: "rock_destroy.wav",
  }),
  metal: Object.freeze({
    damage: "metal_hit.wav",
    destroyed: "metal_destroy.wav",
  }),
});

function canonicalMaterial(item) {
  if (item === null || typeof item !== "object") return null;
  const { material } = item;
  if (!Number.isInteger(material) || material < 0 || material > 0xff) {
    return null;
  }
  return material;
}

export function tileMaterialSoundFamily(item) {
  const material = canonicalMaterial(item);
  if (material === null) return null;

  // This intentionally has a default instead of rejecting catalogue values
  // above 3. The exact client uses the same default for materials 0, 4, 6, 8,
  // and 10 present in the pinned catalogue.
  switch (material) {
    case 1:
      return TILE_MATERIAL_SOUND_FAMILIES.glass;
    case 2:
      return TILE_MATERIAL_SOUND_FAMILIES.rock;
    case 3:
      return TILE_MATERIAL_SOUND_FAMILIES.metal;
    default:
      return TILE_MATERIAL_SOUND_FAMILIES.wood;
  }
}

export function tileDamageSoundForItem(item) {
  return tileMaterialSoundFamily(item)?.damage ?? null;
}

export function tileBreakSoundForItem(item) {
  return tileMaterialSoundFamily(item)?.destroyed ?? null;
}
