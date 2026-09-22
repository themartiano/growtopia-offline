import { isDeepStrictEqual } from 'node:util';

// These audited families use the same no-extra, initially-off tile flags as
// their original placeholders. Families with different extra data need a
// separately verified baseline before being added here.
const RESTORABLE_REPLACEMENTS = new Map([[726, 778], [1226, 714]]);

// Compare against the pinned import layout before changing a saved tile.
// User edits elsewhere are retained; edits to this tile prevent restoration.
export function planPlannerRestoration(saved, imported, substitutions, originalIDs = [726, 1226]) {
  if (saved.name !== imported.name || saved.width !== imported.width || saved.height !== imported.height ||
      saved.tiles?.length !== imported.tiles?.length) throw Error('Planner restoration world mismatch');
  const after = structuredClone(saved), restored = [], skipped = [];
  const seen = new Set();
  for (const row of substitutions) {
    if (!originalIDs.includes(row.originalID) || row.layer !== 'fg') continue;
    const replacementID = RESTORABLE_REPLACEMENTS.get(row.originalID);
    if (replacementID === undefined || row.replacementID !== replacementID) throw Error('Unsupported recorded replacement');
    const {x,y}=row;
    if (!Number.isInteger(x)||!Number.isInteger(y)||x<0||y<0||x>=saved.width||y>=saved.height) throw Error('Invalid recorded restoration coordinate');
    const index=x+y*saved.width;
    if(seen.has(index))continue;seen.add(index);
    const desired=imported.tiles[index];
    if(desired.fg!==row.originalID)throw Error('Recorded original differs from pinned source');
    if(isDeepStrictEqual(saved.tiles[index],desired))continue;
    const previous={...desired,fg:replacementID};
    if(!isDeepStrictEqual(saved.tiles[index],previous)){skipped.push({x,y,reason:'tile-modified'});continue;}
    after.tiles[index]=structuredClone(desired);restored.push({x,y});
  }
  return {after,restored,skipped};
}
