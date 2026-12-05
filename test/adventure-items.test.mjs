import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { buildItemLookup, decodeItemCatalog } from '../src/item-catalog.mjs';
import { LocalWorld } from '../src/local-sandbox.mjs';
import { applyBasicTileAction, sanitizeBasicWorld, localRequiredBreakHits } from '../src/sandbox-protocol.mjs';
import { isPunchToggleItem } from '../src/mechanical-interactions.mjs';
import { createAdventureState, collectAdventureItem, feedAdventureGorilla, projectAdventureTile,
  invalidateAdventureTile, expireAdventureGorillas, breakAdventureGoblet, ADVENTURE_ITEM_IDS } from '../src/adventure-items.mjs';
import { findDeadlyHazard } from '../src/hazards.mjs';
import { pickupTilePassage } from '../src/object-pickup-access.mjs';
import { convertPlannerWorld } from '../src/planner-world-import.mjs';
import { planPlannerRestoration } from '../src/planner-restoration.mjs';
import { PLANNER_PRESETS, REFERENCE_APP } from "./fixtures.mjs";
const lookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL('../runtime/items-v5.33-osx.dat', import.meta.url))).items);
function fixture() {
  const world = LocalWorld.create('ADVENTURE', 40, 24, { itemLookup: lookup });
  applyBasicTileAction(world.tileAt(3, 2), lookup.byID.get(4712), { world });
  world.tileAt(2, 2).fg = 1700;
  return { world, state: createAdventureState() };
}
test('Gorilla has an active ordinary native tile, correct hardness, and no generic switch action', () => {
  const { world } = fixture();
  assert.equal(world.serializeTile(3, 2).toString('hex'), '6812000000004000');
  assert.equal(localRequiredBreakHits(lookup.byID.get(4712)), 5);
  assert.equal(localRequiredBreakHits(lookup.byID.get(4712), { blockDamage: 2 }), 4);
  for (const id of [4712, ...ADVENTURE_ITEM_IDS]) assert.equal(isPunchToggleItem(lookup.byID.get(id)), false);
  assert.equal(isPunchToggleItem(lookup.byID.get(598)), true);
  world.tileAt(3, 2).flags = 0;
  world.tileAt(2, 2).flags = 0x40;
  assert.equal(sanitizeBasicWorld(world, lookup), 2);
  assert.equal(world.tileAt(2, 2).flags, 0);
  assert.equal(world.tileAt(3, 2).flags, 0x40);
  assert.deepEqual(LocalWorld.fromJSON(world.toJSON(), { itemLookup: lookup }).serialize(), world.serialize());
});
test('adventure collection uses five native slots without altering the shared tile or backpack', () => {
  const { world, state } = fixture(), before = world.toJSON();
  const pickup = collectAdventureItem(state, world, 2, 2, lookup), packet = pickup.packet.parse();
  assert.equal(pickup.accepted, true); assert.equal(packet.length, 60);
  assert.equal(packet[4], 35); assert.equal(packet[7], 0); assert.equal(packet.readInt32LE(8), 0);
  assert.equal(packet.readInt32LE(48), 2); assert.equal(packet.readInt32LE(52), 2);
  assert.equal(collectAdventureItem(state, world, 2, 2, lookup).accepted, false);
  assert.equal(collectAdventureItem(createAdventureState(), world, 2, 2, lookup).accepted, true);
  assert.deepEqual(world.toJSON(), before);
  for (const id of ADVENTURE_ITEM_IDS) { world.tileAt(4,2).fg=id; assert.equal(collectAdventureItem(createAdventureState(),world,4,2,lookup).accepted,true); }
  for (const [i, id] of [1694,1696,1698,1702].entries()) { world.tileAt(5+i,2).fg=id; assert.equal(collectAdventureItem(state,world,5+i,2,lookup).accepted,true); }
  world.tileAt(9,2).fg=4716;
  assert.equal(collectAdventureItem(state,world,9,2,lookup).reason,'adventure-full');
});
test('feeding consumes a carried banana once, changes only its player and expires at ten seconds', () => {
  const { world, state } = fixture(), visitor = createAdventureState(), before = world.toJSON();
  assert.equal(feedAdventureGorilla(state, world, 3, 2, 1000).accepted, false);
  collectAdventureItem(state, world, 2, 2, lookup);
  const fed = feedAdventureGorilla(state, world, 3, 2, 1000);
  assert.equal(fed.accepted, true); assert.equal(fed.packet.parse().readInt32LE(48), -1);
  assert.equal(state.slots[0], null); assert.equal(feedAdventureGorilla(state, world, 3, 2, 1001).accepted, false);
  const hazard = (adventure, nowMs) => findDeadlyHazard(world,96,64,lookup,{adventure,nowMs}).hazard;
  assert.equal(hazard(state,10999),null); assert.equal(hazard(visitor,1001).itemID,4712);
  assert.equal(hazard(state,11000).itemID,4712);
  assert.equal(pickupTilePassage(world,world.tileAt(3,2),lookup,{adventure:state,nowMs:10999}).passable,true);
  assert.equal(pickupTilePassage(world,world.tileAt(3,2),lookup,{adventure:visitor,nowMs:10999}).passable,false);
  assert.equal(expireAdventureGorillas(state,10999).length,0);
  assert.deepEqual(expireAdventureGorillas(state,11000),[{x:3,y:2,untilMs:11000}]);
  assert.deepEqual(world.toJSON(),before);
});
test('private projection preserves extra/parent/paint bytes and survives unrelated source edits', () => {
  const { world,state }=fixture();collectAdventureItem(state,world,2,2,lookup);
  world.tileAt(2,2).parent=5;world.tileAt(2,2).flags=0x800;
  const raw=world.serializeTile(2,2), projected=projectAdventureTile(raw,state,world,2,2);
  assert.equal(projected.readUInt16LE(6),raw.readUInt16LE(6)|0x40);
  projected.writeUInt16LE(raw.readUInt16LE(6),6);assert.deepEqual(projected,raw);
  assert.deepEqual(invalidateAdventureTile(state,world,2,2),[]);
  world.tileAt(2,2).fg=2;
  assert.equal(invalidateAdventureTile(state,world,2,2).length,1);
  assert.equal(feedAdventureGorilla(state,world,3,2).accepted,false);
});
test('death breaks only the crystal goblet, while a fresh session has no adventure progress', () => {
  const {world,state}=fixture();world.tileAt(4,2).fg=4738;
  collectAdventureItem(state,world,2,2,lookup);collectAdventureItem(state,world,4,2,lookup);
  assert.equal(breakAdventureGoblet(state).parse().readInt32LE(8),1);
  assert.equal(state.slots[0].itemID,1700);assert.equal(breakAdventureGoblet(state),null);
  assert.deepEqual(createAdventureState().slots,Array(5).fill(null));
});
test('all 35 Gorilla placeholders restore their active flag without overwriting edited tiles', PLANNER_PRESETS, () => {
  const presets=JSON.parse(readFileSync(new URL('../src/planner-presets.json',import.meta.url)));let total=0;
  for(const preset of presets) {
    const {world,report}=convertPlannerWorld(readFileSync(new URL(`../runtime/planner-presets/${preset.file}`,import.meta.url),'utf8'),{name:preset.name,itemLookup:lookup});
    assert.equal(report.substitutions.some(row=>row.originalID===4712),false);
    const desired=world.toJSON(),saved=structuredClone(desired),rows=[];
    desired.tiles.forEach((tile,index)=>{if(tile.fg===4712){total++;saved.tiles[index].fg=714;saved.tiles[index].flags&=~0x40;rows.push({x:index%world.width,y:Math.floor(index/world.width),layer:'fg',originalID:4712,replacementID:714});}});
    const plan=planPlannerRestoration(saved,desired,rows);assert.equal(plan.restored.length,rows.length);assert.deepEqual(plan.after,desired);
    assert.equal(planPlannerRestoration(plan.after,desired,rows).restored.length,0);
    if(rows.length){saved.tiles[rows[0].x+rows[0].y*world.width].bg=14;assert.equal(planPlannerRestoration(saved,desired,rows).skipped.length,1);}
  }
  assert.equal(total,35);
});
const executable=`${REFERENCE_APP}/Contents/MacOS/Growtopia`;
test('pinned native evidence: adventure packet 35, slot fields and Gorilla request 7', {skip:!existsSync(executable)}, () => {
  const binary=readFileSync(executable);assert.equal(createHash('sha256').update(binary).digest('hex'),'f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4');
  let arm;for(let i=0;i<binary.readUInt32BE(4);i++){const row=8+i*20;if(binary.readUInt32BE(row)===0x0100000c)arm=binary.subarray(binary.readUInt32BE(row+8),binary.readUInt32BE(row+8)+binary.readUInt32BE(row+12));}
  assert.equal(0x7f8334+4*arm.readUInt16LE(0x12b8f8c+35*2),0x7f84b8);
  for(const [offset,hex] of [[0x7ff12c,'290c4039'],[0x7ff1c4,'6a0640b9'],[0x7ff1d0,'618a4529'],[0x803144,'e8008052'],[0x816938,'81d48052'],[0xa8f1bc,'feb0fd97']])assert.equal(arm.subarray(offset,offset+4).toString('hex'),hex);
  assert.equal(0xaa3ac0+4*arm.readUInt16LE(0x12be3e2+(45-2)*2),0xaa42c0);
});
