import { isDeepStrictEqual } from 'node:util';

// Silkworms add their native record to the otherwise ordinary Daisy baseline.
// Import layouts have no pet history: restored pets begin newly placed.
const RESTORABLE_REPLACEMENTS = new Map([[726, 778], [1226, 714], [3316, 22], [542, 260], [4712, 714], [4344, 714], [1240, 1448], [3258, 324], [3818, 3528], [976, 598], [1042, 20], [912, 398], [952, 398], [3798, 224], [1436, 1448], [1618, 324], [1660, 324]]);

// Compare against the pinned import layout before changing a saved tile.
// User edits elsewhere are retained; edits to this tile prevent restoration.
export function planPlannerRestoration(saved, imported, substitutions, originalIDs = [726, 1226, 3316, 542, 4712, 4344, 1240, 3258, 3818, 976, 1042, 912, 952, 3798, 1436, 1618, 1660]) {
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
    // Preserve pet history, edited settings and monitor ownership on repeat restoration.
    if([3316,4344,1240,3818,976,1042,912,952,3798,1436].includes(row.originalID)&&saved.tiles[index].fg===row.originalID)continue;
    if(isDeepStrictEqual(saved.tiles[index],desired))continue;
    const previous={...desired,fg:replacementID};
    if([3316,4344,1240,976,3798,1436,1618,1660].includes(row.originalID))delete previous.extra;
    // House Entrance kept facing and was public by default.
    if(row.originalID===3798)previous.flags |= 0x80;
    if(row.originalID===3818)previous.extra={displayedItemID:0};
    // Substitutes could not retain original horizontal facing.
    if([542,3258,3818,912,952].includes(row.originalID))previous.flags &= ~0x20;
    if(row.originalID===4712)previous.flags &= ~0x40;
    if(!isDeepStrictEqual(saved.tiles[index],previous)){skipped.push({x,y,reason:'tile-modified'});continue;}
    after.tiles[index]=structuredClone(desired);restored.push({x,y});
  }
  return {after,restored,skipped};
}
