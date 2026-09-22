import { isDeepStrictEqual } from 'node:util';

// Compare against the pinned import layout before changing a saved tile.
// User edits elsewhere are retained; edits to this tile prevent restoration.
export function planPlannerAcidRestoration(saved, imported, substitutions) {
  if (saved.name !== imported.name || saved.width !== imported.width || saved.height !== imported.height ||
      saved.tiles?.length !== imported.tiles?.length) throw Error('Planner restoration world mismatch');
  const after = structuredClone(saved), restored = [], skipped = [];
  const seen = new Set();
  for (const row of substitutions) {
    if (row.originalID !== 726 || row.replacementID !== 778 || row.layer !== 'fg') continue;
    const {x,y}=row;
    if (!Number.isInteger(x)||!Number.isInteger(y)||x<0||y<0||x>=saved.width||y>=saved.height) throw Error('Invalid recorded Acid coordinate');
    const index=x+y*saved.width;
    if(seen.has(index))continue;seen.add(index);
    const desired=imported.tiles[index];
    if(desired.fg!==726)throw Error('Recorded Acid differs from pinned source');
    if(isDeepStrictEqual(saved.tiles[index],desired))continue;
    const previous={...desired,fg:778};
    if(!isDeepStrictEqual(saved.tiles[index],previous)){skipped.push({x,y,reason:'tile-modified'});continue;}
    after.tiles[index]=structuredClone(desired);restored.push({x,y});
  }
  return {after,restored,skipped};
}
