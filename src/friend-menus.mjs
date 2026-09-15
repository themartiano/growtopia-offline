import { randomUUID } from "node:crypto";
import { friendshipSettings, friendLastSeenLabel } from "./friendships.mjs";
const DIALOGS=new Set(["friends","friend_detail","friend_confirm","friend_message","friends_options","all_friends","friend_batch_confirm"]);
const clean=value=>String(value??"").replace(/[|`\u0000-\u001f\u007f]/gu," ");
const button=value=>String(value??"").replace(/\|+$/,"");

export function createFriendMenus({store,identities,players,send,sendMessage,warp,fatal,options=()=>({showLocation:true,notifications:true}),saveOptions,now=()=>Math.floor(Date.now()/1000)}) {
  const contexts=new Map();
  const cancel=player=>contexts.delete(player.connectionID);
  const online=id=>[...players()].some(p=>p.loggedIn&&p.userID===id);
  const name=id=>identities().find(p=>p.userID===id)?.name??`Local player ${id}`;
  function dialog(player,context,lines) {
    context.token=randomUUID();contexts.set(player.connectionID,context);
    send(player,"OnDialogRequest",["set_default_color|`o",...lines,
      `embed_data|friend_token|${context.token}`,`end_dialog|${context.dialog}|Close||`].join("\n"));
  }
  function show(player,all=false) {
    const state=store.load(),online=new Set([...players()].filter(p=>p.loggedIn).map(p=>p.userID));
    const friends=state.pairs.filter(pair=>pair.users.includes(player.userID)).map(pair=>{
      const id=pair.users.find(id=>id!==player.userID);return {id,name:name(id),online:online.has(id),settings:pair.settings[pair.users.indexOf(player.userID)],lastSeen:pair.lastSeen?.[pair.users.indexOf(player.userID)]??null};
    }).sort((a,b)=>Number(b.online)-Number(a.online)||a.name.localeCompare(b.name));
    const visible=friends.filter(p=>all||p.online&&!p.settings.mute);
    const lines=[`add_label_with_icon|big|${friends.filter(p=>p.online).length} of ${friends.length} Friends Online|left|1366|`];
    for(const p of visible) {
      const elapsed=p.online?null:friendLastSeenLabel(p.lastSeen,now());
      const label=`${elapsed===null?"":`(${elapsed}) `}${clean(p.name)}${p.online?"":" (offline)"}`;
      lines.push(`add_friend_image_label_button|friend_${p.id}|${label}|game/tiles_page14.rttex|1.6|${p.online?28:31}|23|32|${p.settings.mute}|${p.settings.blockTrade}|`);
    }
    if(!visible.length) lines.push(`add_textbox|${friends.length?"No friends match this view.":"Wrench another player and choose Add as friend to make a local friend."}|left|`);
    lines.push(`add_button|${all?"online_friends":"friend_all"}|${all?"Show online friends":"Show offline and muted too"}|noflags|0|0|`);
    lines.push("add_button|all_friends|Edit Friends|noflags|0|0|");
    lines.push("add_button|friends_options|Friend Options|noflags|0|0|");
    dialog(player,{dialog:"friends",ids:visible.map(p=>p.id)},lines);
  }
  function editAll(player) {
    const friends=store.load().pairs.filter(pair=>pair.users.includes(player.userID)).map(pair=>{
      const id=pair.users.find(id=>id!==player.userID);
      return {id,settings:pair.settings[pair.users.indexOf(player.userID)]};
    });
    dialog(player,{dialog:"all_friends",friends},[
      "add_label_with_icon|big|All Friends|left|1366|",
      "add_button|remove|Remove|noflags|0|0|", "add_button|block_trade|Block / Unblock Trade|noflags|0|0|", "add_button|mute|Mute / Unmute|noflags|0|0|",
      ...friends.map(p=>`add_checkbox|cf_${p.id}|${clean(name(p.id))}${p.settings.mute?" <Muted>":""}${p.settings.blockTrade?" <Trade Block>":""}|0|`),
      "add_button|back|Back|noflags|0|0|",
    ]);
  }
  function batchHandle(player,context,clicked,fields) {
    if(clicked==="back") {if(context.dialog==="friend_batch_confirm")editAll(player);else show(player,true);return;}
    if(context.dialog==="all_friends") {
      if(!["mute","block_trade","remove"].includes(clicked))return;
      const selected=[];
      for(const [key,value] of Object.entries(fields))if(key.startsWith("cf_")) {
        const entry=context.friends.find(p=>key===`cf_${p.id}`);
        if(!entry||!/^[01]\|*$/.test(value))return;
        if(Number.parseInt(value,10)===1)selected.push(entry);
      }
      if(!selected.length) {
        dialog(player,{dialog:"friend_batch_confirm",friends:[]},["add_label_with_icon|big|Confirm|left|1366|","add_textbox|You have not selected any friends.|left|","add_button|back|Back|noflags|0|0|"]);return;
      }
      const label=clicked==="mute"?"Toggle mute for":clicked==="block_trade"?"Toggle trade blocking for":"Remove";
      dialog(player,{dialog:"friend_batch_confirm",friends:selected,operation:clicked},[
        "add_label_with_icon|big|Confirm|left|1366|",`add_textbox|${label} ${selected.length} friends?|left|`,
        ...selected.map(p=>`add_smalltext|${clean(name(p.id))}|left|`),
        "add_button|confirm|Yes|noflags|0|0|","add_button|back|Back|noflags|0|0|",
      ]);return;
    }
    if(clicked!=="confirm"||!context.friends.length)return;
    const state=store.load();
    if(context.friends.some(p=>JSON.stringify(friendshipSettings(state,player.userID,p.id))!==JSON.stringify(p.settings))) {editAll(player);return;}
    const result=store.batch(player.userID,context.friends.map(p=>p.id),context.operation);
    if(!result.accepted)throw Error("Friend batch rejected");
    if(context.operation==="remove")for(const other of players())if(other.loggedIn&&context.friends.some(p=>p.id===other.userID))send(other,"OnConsoleMessage",`FRIEND ALERT: ${clean(name(player.userID))} has removed you as a friend.`);
    editAll(player);
  }
  function showOptions(player) {
    const current=options(player.userID);
    dialog(player,{dialog:"friends_options",options:current},[
      "add_label_with_icon|big|Friend Options|left|1366|",
      `add_checkbox|checkbox_public|Show location to friends|${Number(current.showLocation)}|`,
      `add_checkbox|checkbox_notifications|Show friend notifications|${Number(current.notifications??true)}|`,
      "add_button|save|OK|noflags|0|0|","add_button|back|Back|noflags|0|0|",
    ]);
  }
  function detail(player,id) {
    const settings=friendshipSettings(store.load(),player.userID,id);
    if(!settings){show(player,true);return;}
    const target=[...players()].find(p=>p.loggedIn&&p.userID===id);
    const location=target?(options(id).showLocation?`Online now in ${target.inWorld?clean(target.worldName):"EXIT"}`:"Online now; location is not shared with friends."):"Offline";
    dialog(player,{dialog:"friend_detail",id,settings},[
      `add_label_with_icon|big|${clean(name(id))}|left|1366|`,
      `add_smalltext|${location}|left|`,
      ...(target?.inWorld&&options(id).showLocation?[`add_button|goto|Warp to ${clean(target.worldName)}|noflags|0|0|`]:[]),
      `add_button|msg|${settings.mute?"Cannot message a muted friend":online(id)?"Send message":"Friend is offline"}|${settings.mute||!online(id)?"disabled":"noflags"}|0|0|`,
      "add_smalltext|Mute hides private messages and emotes from this friend.|left|",
      `add_button|mute|${settings.mute?"Unmute":"Mute"}|noflags|0|0|`,
      `add_button|block_trade|${settings.blockTrade?"Enable trading":"Disable trading"}|noflags|0|0|`,
      "add_button|remove|Remove friend|noflags|0|0|","add_button|back|Back|noflags|0|0|",
    ]);
  }
  function handle(player,fields) {
    const opening=fields.action==="friends";
    if(!opening&&!(fields.action==="dialog_return"&&DIALOGS.has(fields.dialog_name)))return false;
    try {
      if(opening){show(player);return true;}
      const context=contexts.get(player.connectionID),clicked=button(fields.buttonClicked);
      if(!context||fields.friend_token!==context.token||fields.dialog_name!==context.dialog)return true;
      cancel(player);
      if(!clicked||clicked==="Close")return true;
      if(context.dialog==="friends") {
        if(clicked==="all_friends")editAll(player);
        else if(clicked==="friends_options")showOptions(player);
        else if(clicked==="friend_all"||clicked==="online_friends")show(player,clicked==="friend_all");
        else {const id=Number(/^friend_(\d+)$/.exec(clicked)?.[1]);if(context.ids.includes(id))detail(player,id);}
        return true;
      }
      if(context.dialog==="all_friends"||context.dialog==="friend_batch_confirm"){batchHandle(player,context,clicked,fields);return true;}
      if(context.dialog==="friends_options") {
        if(clicked==="back"){show(player);return true;}
        if(clicked!=="save"||!/^[01]\|*$/.test(fields.checkbox_public??""))return true;
        if(JSON.stringify(options(player.userID))!==JSON.stringify(context.options)){showOptions(player);return true;}
        if(fields.checkbox_notifications!==undefined&&!/^[01]\|*$/.test(fields.checkbox_notifications))return true;
        const result=saveOptions(player.userID,{showLocation:Number.parseInt(fields.checkbox_public,10)===1,
          notifications:fields.checkbox_notifications===undefined?(context.options.notifications??true):Number.parseInt(fields.checkbox_notifications,10)===1});
        if(!result.accepted)throw Error("Friend options save rejected");
        show(player);return true;
      }
      if(clicked==="back"){if(context.dialog==="friend_confirm"||context.dialog==="friend_message")detail(player,context.id);else show(player,true);return true;}
      const current=friendshipSettings(store.load(),player.userID,context.id);
      if(!current||JSON.stringify(current)!==JSON.stringify(context.settings)){show(player,true);return true;}
      if(context.dialog==="friend_detail"&&clicked==="goto") {
        const target=[...players()].find(p=>p.loggedIn&&p.userID===context.id);
        if(!target?.inWorld||!options(context.id).showLocation){send(player,"OnConsoleMessage","That friend is not sharing a world to visit right now.");return true;}
        if(player.inWorld&&player.worldName===target.worldName){send(player,"OnConsoleMessage","You are already in that friend's world.");return true;}
        warp(player,target.worldName);
      } else if(context.dialog==="friend_detail"&&clicked==="msg") {
        if(current.mute||!online(context.id)){detail(player,context.id);return true;}
        dialog(player,{dialog:"friend_message",id:context.id,settings:current},[
          `add_label_with_icon|big|Message to ${clean(name(context.id))}|left|660|`,
          "add_text_input|message|||80|left|", "add_button|send|Send|noflags|0|0|", "add_button|back|Back|noflags|0|0|",
        ]);
      } else if(context.dialog==="friend_message"&&clicked==="send") {
        if(!online(context.id)){send(player,"OnConsoleMessage","That friend is not online right now.");return true;}
        if(!current.mute&&typeof fields.message==="string"&&fields.message.trim()) sendMessage(player,context.id,[...fields.message].slice(0,80).join(""));
      } else if(context.dialog==="friend_detail"&&["mute","block_trade","remove"].includes(clicked)) {
        const label=clicked==="remove"?"Remove friend":clicked==="mute"?(current.mute?"Unmute":"Mute"):(current.blockTrade?"Enable trading":"Disable trading");
        dialog(player,{dialog:"friend_confirm",id:context.id,settings:current,operation:clicked},[
          "add_label_with_icon|big|Confirm|left|1366|",`add_textbox|${label}: ${clean(name(context.id))}?|left|`,
          "add_button|confirm|OK|noflags|0|0|","add_button|back|Back|noflags|0|0|",
        ]);
      } else if(context.dialog==="friend_confirm"&&clicked==="confirm") {
        const patch={...current};if(context.operation==="mute")patch.mute=!patch.mute;if(context.operation==="block_trade")patch.blockTrade=!patch.blockTrade;
        const result=store.change(player.userID,context.id,context.operation==="remove"?"remove":"settings",context.operation==="remove"?null:patch);
        if(!result.accepted)throw Error(`Friend edit failed: ${result.reason}`);
        if(context.operation==="remove") {
          for(const other of players())if(other.loggedIn&&other.userID===context.id)send(other,"OnConsoleMessage",`FRIEND ALERT: ${clean(name(player.userID))} has removed you as a friend.`);
          show(player,true);
        }else detail(player,context.id);
      }
      return true;
    }catch(error){cancel(player);fatal(error);return true;}
  }
  return {handle,cancel,show};
}
