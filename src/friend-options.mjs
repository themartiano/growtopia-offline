import { MAX_LOCAL_USER_ID } from "./local-identities.mjs";
const validID=id=>Number.isInteger(id)&&id>0&&id<=MAX_LOCAL_USER_ID;
const exact=(value,keys)=>value&&typeof value==="object"&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
// GTPS3 Player.h:84 defaults show_location_ and show_friend_notifications_ to true.
export const defaultFriendOptions=()=>({showLocation:true,notifications:true});
export function validateFriendOptions(value){
 if(!exact(value,["schema","players"])||![1,2].includes(value.schema)||!Array.isArray(value.players))throw Error("Invalid friend options");
 const seen=new Set();
 for(const entry of value.players){
  if(!exact(entry,value.schema===1?["userID","showLocation"]:["userID","showLocation","notifications"])||!validID(entry.userID)||typeof entry.showLocation!=="boolean"||(value.schema===2&&typeof entry.notifications!=="boolean")||seen.has(entry.userID))throw Error("Invalid friend option entry");
  seen.add(entry.userID);
 }
 return {schema:2,players:value.players.map(entry=>({...entry,notifications:value.schema===1?true:entry.notifications}))};
}
export function friendOptionsFor(state,userID){
 if(!validID(userID))throw Error("Invalid friend option user");
 const value=validateFriendOptions(state).players.find(p=>p.userID===userID);
 return value?{showLocation:value.showLocation,notifications:value.notifications}:defaultFriendOptions();
}
export function planFriendOptions(state,userID,options){
 const checked=validateFriendOptions(state);
 if(!validID(userID)||(!exact(options,["showLocation"])&&!exact(options,["showLocation","notifications"]))||typeof options.showLocation!=="boolean"||(Object.hasOwn(options,"notifications")&&typeof options.notifications!=="boolean"))return {accepted:false,changed:false};
 const previous=friendOptionsFor(checked,userID), next={showLocation:options.showLocation,notifications:options.notifications??previous.notifications};
 if(previous.showLocation===next.showLocation&&previous.notifications===next.notifications)return {accepted:true,changed:false,state:checked};
 const entry=checked.players.find(p=>p.userID===userID);
 if(entry)Object.assign(entry,next);else checked.players.push({userID,...next});
 checked.players.sort((a,b)=>a.userID-b.userID);
 return {accepted:true,changed:true,state:checked};
}
