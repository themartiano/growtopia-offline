import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {LocalProfileSharingStore,defaultProfileSharing,validateProfileSharing} from '../src/profile-sharing.mjs';
import {createProfileSharingMenu} from '../src/profile-sharing-menu.mjs';
import {buildOtherPlayerDialog} from '../src/player-inspection.mjs';
test('profile sharing defaults hidden, persists independently and preserves committed settings on failure',()=>{
 const dir=mkdtempSync(join(tmpdir(),'gt-sharing-'));
 try{
  const a=new LocalProfileSharingStore(join(dir,'a')),b=new LocalProfileSharingStore(join(dir,'b'));
  assert.deepEqual(a.load(),defaultProfileSharing());a.save({schema:1,showAge:true,showHome:true});
  assert.equal(new LocalProfileSharingStore(join(dir,'a')).load().showHome,true);assert.equal(b.load().showAge,false);
  const before=readFileSync(a.path,'utf8');mkdirSync(a.path+'.tmp');assert.throws(()=>a.save(defaultProfileSharing()));assert.equal(readFileSync(a.path,'utf8'),before);
  writeFileSync(a.path,'{}');assert.throws(()=>a.load());assert.throws(()=>a.save(defaultProfileSharing()));assert.equal(readFileSync(a.path,'utf8'),'{}');
  for(const value of [{},{...defaultProfileSharing(),extra:1},{...defaultProfileSharing(),showAge:1}])assert.throws(()=>validateProfileSharing(value));
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('personalization preview is unsaved, save is explicit, and stale/invalid submissions cannot change settings',()=>{
 let stored=defaultProfileSharing(),home='LAB',writes=0,dialog='',backs=0;
 const p={loggedIn:true,inWorld:true,worldName:'LAB',connectionID:'a',displayName:'Alice',avatarNetID:1,profile:{level:1},accountCreatedAt:0,homeWorld:{load:()=>({world:home})},profileSharing:{load:()=>stored,save:s=>{stored=s;writes++;}}};
 const menu=createProfileSharingMenu({send:(_,kind,text)=>dialog=text,back:()=>backs++,now:()=>86400000});
 const fields=(button,extra={})=>({action:'dialog_return',dialog_name:'personalize_profile',personalize_token:dialog.match(/embed_data\|personalize_token\|([^\n]+)/)[1],buttonClicked:button,checkbox_show_account_age:'1',checkbox_show_homeworld:'1',...extra});
 menu.show(p);assert.match(dialog,/Display home world\?\|0/);const preview=fields('preview');menu.handle(p,preview);assert.match(dialog,/Local account age: 1 days/);assert.match(dialog,/Home world: LAB/);assert.equal(writes,0);assert.doesNotMatch(dialog,/add_button\|visit_home_world/);
 menu.handle(p,fields('back',{dialog_name:'personalize_preview'}));assert.match(dialog,/Display home world\?\|1/);const save=fields('save');menu.handle(p,save);assert.equal(writes,1);assert.equal(stored.showHome,true);menu.handle(p,save);assert.equal(writes,1);
 menu.show(p);menu.handle(p,fields('discard',{checkbox_show_homeworld:'0'}));assert.equal(writes,1);assert.equal(backs,2);
 for(const extra of [{checkbox_show_account_age:'2'},{checkbox_show_homeworld:undefined},{personalize_token:'forged'}]){menu.show(p);menu.handle(p,fields('save',extra));assert.equal(writes,1);}
 menu.show(p);const stale=fields('save');p.worldName='OTHER';menu.handle(p,stale);assert.equal(writes,1);p.worldName='LAB';
 home=null;menu.show(p);assert.doesNotMatch(dialog,/add_checkbox\|checkbox_show_homeworld/);menu.handle(p,fields('save',{checkbox_show_homeworld:'0'}));assert.equal(stored.showHome,true);
 menu.show(p);const cancelled=fields('save');menu.cancel(p);menu.handle(p,cancelled);assert.equal(writes,2);
});
test('other player profile reveals only selected current fields',()=>{
 const p={displayName:'A',avatarNetID:1,profile:{level:1},accountCreatedAt:0};
 assert.doesNotMatch(buildOtherPlayerDialog(p),/account age|Home world/);
 assert.match(buildOtherPlayerDialog(p,{sharing:{showAge:true},nowMs:86400000}),/1 days/);
 assert.doesNotMatch(buildOtherPlayerDialog(p,{sharing:{showHome:true},home:null}),/visit_home_world/);
 assert.match(buildOtherPlayerDialog(p,{sharing:{showHome:true},home:'LAB'}),/Home world: LAB/);
});
