import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {buildItemLookup,decodeItemCatalog} from '../src/item-catalog.mjs';
import {isClientInventorySafeItem,normalizeCreativeInventory,makeInventoryData,MAX_INVENTORY_ENTRIES} from '../src/sandbox-protocol.mjs';
const lookup=buildItemLookup(decodeItemCatalog(readFileSync(new URL('../runtime/items-v5.33-osx.dat',import.meta.url))).items);
const entries=[...lookup.byID.values()].filter(isClientInventorySafeItem).slice(0,MAX_INVENTORY_ENTRIES+1).map(item=>[item.id,1]);
test('oversized inventories cannot be silently truncated by normalization or serialization',()=>{
 const full=new Map(entries.slice(0,MAX_INVENTORY_ENTRIES));assert.deepEqual(normalizeCreativeInventory(full,lookup),full);assert.equal(makeInventoryData(full,lookup).readUInt16LE(5),500);
 const oversized=new Map(entries),before=structuredClone(oversized);assert.throws(()=>normalizeCreativeInventory(oversized,lookup),/exceeds backpack capacity/);assert.throws(()=>makeInventoryData(oversized,lookup),/exceeds backpack capacity/);assert.deepEqual(oversized,before);
 const invalidTail=new Map([...full,[0,1]]);assert.deepEqual(normalizeCreativeInventory(invalidTail,lookup),full);
});
