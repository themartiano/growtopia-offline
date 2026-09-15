export const MAX_INVENTORY_ENTRIES = 500;
// Native inventory payload: version, uint32 capacity, versioned entry count,
// then uint16 item ID, uint8 amount and uint8 flags per entry.
// v1 requires the login's bigBackpack=1 feature (installed client decoder).
export function encodeInventoryData(entries, {capacity=MAX_INVENTORY_ENTRIES,version=1,equippedItemIDs=[]}={}) {
  if(![0,1].includes(version)||!Number.isInteger(capacity)||capacity<0||capacity>0xffffffff||!Array.isArray(entries))throw Error("Invalid inventory header");
  const limit=version===0?255:65535;
  if(entries.length>limit||entries.length>capacity)throw Error("Inventory exceeds encoded capacity");
  const seen=new Set(),equipped=new Set(equippedItemIDs);
  for(const entry of entries){
    if(!Array.isArray(entry)||entry.length!==2)throw Error("Invalid inventory entry");
    const [id,count]=entry;
    if(!Number.isInteger(id)||id<1||id>65535||!Number.isInteger(count)||count<1||count>255||seen.has(id))throw Error("Invalid inventory entry");
    seen.add(id);
  }
  const header=version===0?6:7,data=Buffer.alloc(header+entries.length*4);
  data.writeUInt8(version,0);data.writeUInt32LE(capacity,1);
  if(version===0)data.writeUInt8(entries.length,5);else data.writeUInt16LE(entries.length,5);
  for(const [index,[id,count]] of entries.entries()){
    const offset=header+index*4;
    data.writeUInt16LE(id,offset);data.writeUInt8(count,offset+2);data.writeUInt8(equipped.has(id)?1:0,offset+3);
  }
  return data;
}
