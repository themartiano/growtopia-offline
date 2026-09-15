import { closeSync, existsSync, fchmodSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
export const defaultProfileSharing = () => ({schema:1,showAge:false,showHome:false});
export function validateProfileSharing(value) {
  if(!value || typeof value!=="object" || Array.isArray(value) || Object.keys(value).length!==3 || value.schema!==1 || typeof value.showAge!=="boolean" || typeof value.showHome!=="boolean") throw Error("Invalid profile sharing settings");
  return {schema:1,showAge:value.showAge,showHome:value.showHome};
}
export class LocalProfileSharingStore {
  constructor(directory){this.directory=directory;this.path=join(directory,"profile-sharing.json");}
  load(){return existsSync(this.path)?validateProfileSharing(JSON.parse(readFileSync(this.path,"utf8"))):defaultProfileSharing();}
  save(value){
    const state=validateProfileSharing(value);this.load();
    mkdirSync(this.directory,{recursive:true});const temporary=`${this.path}.tmp`;let fd;
    try{fd=openSync(temporary,"w",0o600);fchmodSync(fd,0o600);writeFileSync(fd,`${JSON.stringify(state)}\n`);fsyncSync(fd);}finally{if(fd!==undefined)closeSync(fd);}
    renameSync(temporary,this.path);let dir;
    try{dir=openSync(this.directory,"r");fsyncSync(dir);}catch(error){if(!["EINVAL","ENOTSUP","EBADF"].includes(error?.code))throw error;}finally{if(dir!==undefined)closeSync(dir);}
    return state;
  }
}
export function localAccountAge(createdAt,nowMs=Date.now()) {
  return Number.isSafeInteger(createdAt)&&createdAt>=0&&createdAt<=nowMs?`${Math.floor(nowMs/86400000)-Math.floor(createdAt/86400000)} days`:"Unknown (legacy profile)";
}
