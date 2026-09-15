import test from 'node:test';
import assert from 'node:assert/strict';
import {encodeInventoryData} from '../src/inventory-codec.mjs';
// Read the documented client layout independently from the encoder.
function read(data){
 const version=data[0],capacity=data.readUInt32LE(1),count=version?data.readUInt16LE(5):data[5],start=version?7:6;
 assert.equal(data.length,start+count*4);
 return {version,capacity,entries:Array.from({length:count},(_,i)=>{const at=start+i*4;return [data.readUInt16LE(at),data[at+2],data[at+3]];})};
}
test('version 1 preserves every entry across the 255 boundary and a full 500-slot backpack',()=>{
 for(const count of [0,1,250,255,256,499,500]){
  const entries=Array.from({length:count},(_,i)=>[i+1,i%255+1]);
  const result=read(encodeInventoryData(entries,{equippedItemIDs:[1,256,500]}));
  assert.equal(result.capacity,500);assert.equal(result.version,1);
  assert.deepEqual(result.entries,entries.map(([id,n])=>[id,n,[1,256,500].includes(id)?1:0]));
 }
});
test('legacy payload remains byte-compatible and rejects overflow without truncation',()=>{
 assert.deepEqual(encodeInventoryData([[18,1],[32,1],[242,200]],{version:0,capacity:500,equippedItemIDs:[242]}),Buffer.from([0,244,1,0,0,3,18,0,1,0,32,0,1,0,242,0,200,1]));
 assert.throws(()=>encodeInventoryData(Array.from({length:256},(_,i)=>[i+1,1]),{version:0}));
 assert.throws(()=>encodeInventoryData([[1,1],[2,1]],{capacity:1}));
});
test('codec rejects malformed headers and entries before returning bytes',()=>{
 for(const options of [{version:2},{capacity:-1},{capacity:1.1},{capacity:0x100000000}])assert.throws(()=>encodeInventoryData([],options));
 for(const entries of [[[0,1]],[[65536,1]],[[1,0]],[[1,256]],[[1,1],[1,2]],[[1,1,0]],[null]])assert.throws(()=>encodeInventoryData(entries));
});
