import {closeSync,existsSync,fchmodSync,fsyncSync,mkdirSync,openSync,readFileSync,renameSync,writeFileSync} from "node:fs";
import {join} from "node:path";
export function validatePlayerActivity(value) {
  if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).length!==3||value.schema!==1||
    !Number.isSafeInteger(value.totalMs)||value.totalMs<0||!Number.isSafeInteger(value.trackingSince)||value.trackingSince<0||value.trackingSince>8640000000000000)throw Error("Invalid player activity");
  return {schema:1,totalMs:value.totalMs,trackingSince:value.trackingSince};
}
export function activityHours(totalMs) {
  if(!Number.isSafeInteger(totalMs)||totalMs<0)return "Unavailable";
  return (Math.floor(totalMs/36000)/100).toFixed(2);
}
// Use elapsed monotonic time: wall-clock changes must not add offline time.
export class LocalPlayerActivity {
  constructor(directory,{now=Date.now,elapsed=()=>performance.now()}={}) {
    this.directory=directory;this.path=join(directory,"player-activity.json");this.elapsed=elapsed;
    this.state=existsSync(this.path)?validatePlayerActivity(JSON.parse(readFileSync(this.path,"utf8"))):validatePlayerActivity({schema:1,totalMs:0,trackingSince:now()});
    this.started=null;this.closed=false;
  }
  start() {if(this.started!==null)return;this.save(this.state);this.started=this.elapsed();}
  snapshot() {
    const delta=this.started===null||this.closed?0:Math.max(0,Math.floor(this.elapsed()-this.started));
    return validatePlayerActivity({...this.state,totalMs:this.state.totalMs+delta});
  }
  checkpoint() {
    if(this.started===null||this.closed)return;
    // Always derive from the session baseline, never add already-saved time again.
    this.save(this.snapshot());
  }
  close() {if(this.closed)return;const final=this.snapshot();this.save(final);this.state=final;this.closed=true;}
  save(value) {
    mkdirSync(this.directory,{recursive:true});const temporary=`${this.path}.tmp`;let fd;
    try{fd=openSync(temporary,"w",0o600);fchmodSync(fd,0o600);writeFileSync(fd,`${JSON.stringify(validatePlayerActivity(value))}\n`);fsyncSync(fd);}finally{if(fd!==undefined)closeSync(fd);}
    renameSync(temporary,this.path);let dir;
    try{dir=openSync(this.directory,"r");fsyncSync(dir);}catch(error){if(!["EINVAL","ENOTSUP","EBADF"].includes(error?.code))throw error;}finally{if(dir!==undefined)closeSync(dir);}
  }
}
