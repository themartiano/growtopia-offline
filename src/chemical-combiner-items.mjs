// Pinned type39 takes the native no-TileExtra constructor path. All five
// machines share the punch-operated ON bit and collision type4.
export const CHEMICAL_COMBINER_IDS = new Set([912, 952, 1472, 1664, 12148]);
export const isChemicalCombinerItem = item => item?.type === 39 && CHEMICAL_COMBINER_IDS.has(item.id);
export const ART_WALL_ID = 334;
