import { randomUUID } from "node:crypto";
import { ownedWorldNames } from "./personal-worlds.mjs";

export function createMyWorldsMenu({worlds,send,warp,home,back}) {
  const contexts=new Map();
  const cancel=player=>contexts.delete(player.connectionID);
  function show(player) {
    if(!player.loggedIn||!player.inWorld)return;
    const owned=ownedWorldNames(worlds(),player.userID),savedHome=player.homeWorld.load().world,token=randomUUID();
    contexts.set(player.connectionID,{token,names:new Set([...owned,...(savedHome?[savedHome]:[])])});
    send(player,"OnDialogRequest",[
      "set_default_color|`o","add_label|big|Worlds Locked|right|","add_spacer|small|",
      ...(savedHome?["add_textbox|Your home world|left|",`add_button|world_${savedHome}|${savedHome}|noflags|0|0|`,"add_spacer|small|"]:[]),
      "add_textbox|Your locked worlds|left|",
      ...(owned.length?owned.map(name=>`add_button|world_${name}|${name}|noflags|0|0|`):["add_textbox|You do not have any World-Locked worlds.|left|"]),
      `embed_data|worlds_token|${token}`,"add_button|back|Back|noflags|0|0|","end_dialog|worlds_list|Close||",
    ].join("\n"));
  }
  function handle(player,fields) {
    if(fields.action!=="dialog_return"||fields.dialog_name!=="worlds_list")return false;
    const context=contexts.get(player.connectionID);
    if(!context||fields.worlds_token!==context.token)return true;
    cancel(player);
    const clicked=String(fields.buttonClicked??"").replace(/\|+$/,"");
    if(!player.inWorld||!clicked||clicked==="Close")return true;
    if(clicked==="back"){back(player);return true;}
    const name=clicked.startsWith("world_")?clicked.slice(6):null;
    if(!context.names.has(name))return true;
    const savedHome=player.homeWorld.load().world;
    if(name===savedHome)home(player);
    else if(ownedWorldNames(worlds(),player.userID).includes(name))warp(player,name);
    else show(player);
    return true;
  }
  return {show,handle,cancel};
}
