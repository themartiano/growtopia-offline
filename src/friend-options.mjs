import { MAX_LOCAL_USER_ID } from "./local-identities.mjs";
const validID=id=>Number.isInteger(id)&&id>0&&id<=MAX_LOCAL_USER_ID;
const exact=(value,keys)=>value&&typeof value==="object"&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
// GTPS3 Player.h:84 defaults show_location_ to true.
export const defaultFriendOptions=()=>({showLocation:true});
export function validateFriendOptions(value){
 if(!exact(value,["schema","players"])||value.schema!==1||!Array.isArray(value.players))throw Error("Invalid friend options");
 const seen=new Set();
 for(const entry of value.players){
  if(!exact(entry,["userID","showLocation"])||!validID(entry.userID)||typeof entry.showLocation!=="boolean"||seen.has(entry.userID))throw Error("Invalid friend option entry");
  seen.add(entry.userID);
 }
 return structuredClone(value);
}
export function friendOptionsFor(state,userID){
 if(!validID(userID))throw Error("Invalid friend option user");
 const value=validateFriendOptions(state).players.find(p=>p.userID===userID);
 return value?{showLocation:value.showLocation}:defaultFriendOptions();
}
export function planFriendOptions(state,userID,options){
 const checked=validateFriendOptions(state);
 if(!validID(userID)||!exact(options,["showLocation"])||typeof options.showLocation!=="boolean")return {accepted:false,changed:false};
 if(friendOptionsFor(checked,userID).showLocation===options.showLocation)return {accepted:true,changed:false,state:checked};
 const entry=checked.players.find(p=>p.userID===userID);
 if(entry)entry.showLocation=options.showLocation;else checked.players.push({userID,...options});
 checked.players.sort((a,b)=>a.userID-b.userID);
 return {accepted:true,changed:true,state:checked};
}
