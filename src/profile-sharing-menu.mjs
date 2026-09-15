import { randomUUID } from "node:crypto";
import { localAccountAge } from "./profile-sharing.mjs";
import { buildOtherPlayerDialog } from "./player-inspection.mjs";
export function createProfileSharingMenu({send,back,now=Date.now}) {
  const contexts=new Map();
  const cancel=player=>contexts.delete(player.connectionID);
  function show(player,draft=null){
    if(!player.loggedIn||!player.inWorld)return;
    const settings=draft??player.profileSharing.load(),home=player.homeWorld.load().world,token=randomUUID();
    contexts.set(player.connectionID,{token,settings,home,world:player.worldName});
    send(player,"OnDialogRequest",[
      "set_default_color|`o","add_label_with_icon|big|Personalize Wrench Menu|left|12436|",
      "add_textbox|Select what other players see when they wrench you.|left|",
      `add_checkbox|checkbox_show_account_age|Display days since local account creation?|${Number(settings.showAge)}`,
      `add_smalltext|Local account age: ${localAccountAge(player.accountCreatedAt,now())}|left|`,
      ...(home?[`add_checkbox|checkbox_show_homeworld|Display home world?|${Number(settings.showHome)}`,`add_smalltext|Home world: ${home}|left|`]:["add_smalltext|No home world set. Use /sethome to assign this world.|left|"]),
      `embed_data|personalize_token|${token}`,"add_button|preview|Preview|noflags|0|0|",
      "add_button|save|Save Changes|noflags|0|0|","add_button|discard|Discard Changes|noflags|0|0|",
      "end_dialog|personalize_profile|||","add_quick_exit|",
    ].join("\n"));
  }
  function handle(player,fields){
    if(fields.action!=="dialog_return"||!["personalize_profile","personalize_preview"].includes(fields.dialog_name))return false;
    const context=contexts.get(player.connectionID);
    if(!context||context.token!==fields.personalize_token)return true;
    cancel(player);
    if(!player.loggedIn||!player.inWorld||context.world!==player.worldName)return true;
    const button=String(fields.buttonClicked??"").replace(/\|+$/,"");
    if(fields.dialog_name==="personalize_preview"){
      if(button==="back")show(player,context.settings);
      return true;
    }
    if(button==="discard"){back(player);return true;}
    if(!["save","preview"].includes(button))return true;
    if(!["0","1"].includes(fields.checkbox_show_account_age)|| (context.home&&!["0","1"].includes(fields.checkbox_show_homeworld)))return true;
    const settings={schema:1,showAge:fields.checkbox_show_account_age==="1",showHome:context.home?fields.checkbox_show_homeworld==="1":context.settings.showHome};
    if(button==="save"){player.profileSharing.save(settings);back(player);return true;}
    const token=randomUUID();contexts.set(player.connectionID,{...context,token,settings});
    const preview=buildOtherPlayerDialog(player,{sharing:settings,home:player.homeWorld.load().world,nowMs:now()});
    send(player,"OnDialogRequest",preview.split("\n").filter(line=>!line.startsWith("add_button|")&&!line.startsWith("end_dialog|")&&!line.startsWith("add_quick_exit|")).concat([
      `embed_data|personalize_token|${token}`,"add_button|back|Back to editing|noflags|0|0|","end_dialog|personalize_preview|Close||",
    ]).join("\n"));return true;
  }
  return {show,handle,cancel};
}
