import { closeSync, existsSync, fchmodSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { normalizeWorldName } from "./local-sandbox.mjs";
export const HOME_COOLDOWN_MS = 15000;
export function validateHomeWorld(value) {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 2 ||
      value.schema !== 1 || !(value.world === null || typeof value.world === "string" && normalizeWorldName(value.world) === value.world)) throw Error("Invalid home world");
  return { schema: 1, world: value.world };
}
export class LocalHomeWorldStore {
  constructor(directory) { this.directory=directory; this.path=join(directory,"home-world.json"); }
  load() { return existsSync(this.path)?validateHomeWorld(JSON.parse(readFileSync(this.path,"utf8"))):{schema:1,world:null}; }
  toggle(name) {
    const current=this.load();
    if(typeof name!=="string"||!normalizeWorldName(name))return {accepted:false};
    const state=validateHomeWorld({schema:1,world:current.world?null:normalizeWorldName(name)});
    mkdirSync(this.directory,{recursive:true});const temporary=`${this.path}.tmp`;let fd;
    try {fd=openSync(temporary,"w",0o600);fchmodSync(fd,0o600);writeFileSync(fd,`${JSON.stringify(state)}\n`);fsyncSync(fd);}finally{if(fd!==undefined)closeSync(fd);}
    renameSync(temporary,this.path);let dir;
    try {dir=openSync(this.directory,"r");fsyncSync(dir);}catch(error){if(!["EINVAL","ENOTSUP","EBADF"].includes(error?.code))throw error;}finally{if(dir!==undefined)closeSync(dir);}
    return {accepted:true,world:state.world,previous:current.world};
  }
}
// GTPS3 World.h:8873 and HOME_TIME:15 seconds. Cooldown survives reconnect
// within this server process, keyed by stable identity, but not server restart.
export function createHomeCommands({send,warp,setFeedback=send,now=Date.now}) {
  const used=new Map();
  return (player,command)=>{
    if(command!=="home"&&command!=="sethome")return false;
    if(command==="sethome") {
      if(!player.inWorld){send(player,"Enter a world before using /sethome.");return true;}
      const result=player.homeWorld.toggle(player.worldName);
      if(!result.accepted)return true;
      setFeedback(player,`${result.world??result.previous} has been ${result.world?"set as":"removed as"} your home world!`);
    } else {
      const home=player.homeWorld.load().world;
      if(!home){send(player,"You haven't set a home world yet!");return true;}
      const time=now(),last=used.get(player.userID);
      if(last!==undefined&&time-last<HOME_COOLDOWN_MS){send(player,`Cooldown active - You can use /home in ${Math.ceil((HOME_COOLDOWN_MS-(time-last))/1000)} seconds.`);return true;}
      used.set(player.userID,time);send(player,`Magically warping to home world ${home}...`);warp(player,home);
    }
    return true;
  };
}

// The selector's Home action is lobby-only. GTPS3 Source.cpp:4577 does
// not apply the in-world /home cooldown to this ordinary selector entry.
export function createHomeSelection({send,warp}) {
  return player=>{
    if(!player?.loggedIn||player.inWorld)return false;
    const home=player.homeWorld.load().world;
    if(!home) {
      send(player,"OnDialogRequest",[
        "set_default_color|`o", "add_label_with_icon|big|`9No Home World Set ``|left|1432|",
        "add_spacer|small|", "add_textbox|Use /sethome to assign the current world as your home world.|left|",
        "add_spacer|small|", "end_dialog||OK||",
      ].join("\n"));
      send(player,"OnFailedToEnterWorld");
      return true;
    }
    send(player,"OnConsoleMessage",`Magically warping to home world ${home}...`);
    warp(player,home);
    return true;
  };
}
