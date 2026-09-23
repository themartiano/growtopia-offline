import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { buildItemLookup,decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalWorld } from "../src/local-sandbox.mjs";
import { applyBasicTileAction } from "../src/sandbox-protocol.mjs";
import { governingLock,tileBuildPermission,tileEditPermission } from "../src/lock-permissions.mjs";
import { stageOwnedPlacement } from "../src/owned-placement.mjs";
import { stageOrdinaryFistBreak,stageMatureTreeHarvest,stageProviderHarvest } from "../src/loot-transactions.mjs";
import { stageInteractiveDialogReturn } from "../src/interactive-transactions.mjs";
import { buildWorldLockDialog } from "../src/interactive-tiles.mjs";
const itemLookup=buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat",import.meta.url))).items);
function fixture() {
  const world=LocalWorld.create("ACCESS",40,24,{itemLookup});
  applyBasicTileAction(world.tileAt(2,0),itemLookup.byID.get(242),{world});
  world.tileAt(2,0).extra.ownerUserID=2;
  return world;
}
const permission=(world,playerUserID,options={})=>tileBuildPermission(world,world.tileAt(10,0),{playerUserID,item:itemLookup.byID.get(2),...options});

test("all supported provider rewards honor owner, listed, public and Builder's Lock permissions",()=>{
  for (const providerID of [866,872,1044,1632,2798,3888,5116,928]) {
    for (const role of ["owner","listed","public","private","build-only","limited-admin"]) {
      const world=fixture(), lock=world.tileAt(2,0), tile=world.tileAt(10,0);
      applyBasicTileAction(tile,itemLookup.byID.get(providerID),{world,nowMs:1000});
      lock.extra.ownerUserID=role==="owner"?1:2;
      lock.extra.accessIDs=["listed","limited-admin"].includes(role)?[1]:[];
      lock.flags=role==="public"||role==="build-only"?0x80:0;
      if (["build-only","limited-admin"].includes(role)) {
        lock.fg=4994; tile.parent=2; lock.extra.settings=role==="limited-admin"?0xc0:0x40;
      }
      const before=world.toJSON(), inventory=new Map([[18,1],[32,1]]);
      const result=stageProviderHarvest(world,10,0,itemLookup,{inventory,
        nowMs:1000+itemLookup.byID.get(providerID).growTime*1000,rewardSample:0});
      assert.equal(result.changed,["owner","listed","public"].includes(role),`${providerID}: ${role}`);
      assert.deepEqual(world.toJSON(),before); assert.equal(inventory.size,2);
      if (!result.changed) assert.equal(result.afterWorld,undefined);
    }
  }
});

test("area ownership takes precedence over world ownership for provider harvesting",()=>{
  const world=fixture(), tile=world.tileAt(10,0);
  world.tileAt(2,0).extra.ownerUserID=1;
  applyBasicTileAction(world.tileAt(4,0),itemLookup.byID.get(202),{world});
  world.tileAt(4,0).extra.ownerUserID=2;
  applyBasicTileAction(tile,itemLookup.byID.get(866),{world,nowMs:1000}); tile.parent=4;
  const options={inventory:new Map(),nowMs:86_401_000};
  assert.equal(stageProviderHarvest(world,10,0,itemLookup,options).reason,"tile-access-required");
  world.tileAt(4,0).extra.accessIDs=[1];
  assert.equal(stageProviderHarvest(world,10,0,itemLookup,options).changed,true);
  assert.equal(stageProviderHarvest(world,10,0,itemLookup,{...options,playerUserID:0}).reason,"invalid-permission-context");
});

test("ordinary build/break permissions distinguish owner, access list, public and area-lock precedence",()=>{
  const world=fixture(),lock=world.tileAt(2,0);
  for(const operation of ["place","break"]) {
    assert.equal(permission(world,2,{operation}).accepted,true);
    assert.equal(permission(world,1,{operation}).reason,"tile-access-required");
    lock.extra.accessIDs=[1,-120];assert.equal(permission(world,1,{operation}).accepted,true);
    assert.equal(permission(world,-120,{operation}).accepted,false);
    lock.extra.accessIDs=[];lock.flags=0x80;assert.equal(permission(world,1,{operation}).accepted,true);lock.flags=0;
  }
  applyBasicTileAction(world.tileAt(11,0),itemLookup.byID.get(202),{world});
  const area=world.tileAt(11,0);area.extra.ownerUserID=3;area.extra.accessIDs=[];lock.flags=0x80;
  assert.equal(governingLock(world,world.tileAt(10,0)),area);
  assert.equal(permission(world,2).accepted,false);assert.equal(permission(world,3).accepted,true);
  area.flags=0x80;assert.equal(permission(world,1).accepted,true);
});

test("explicit local admin mode bypasses private lock build and edit permissions",()=>{
  const world=fixture(),tile=world.tileAt(10,0);
  assert.equal(permission(world,1).reason,"tile-access-required");
  assert.equal(tileEditPermission(world,tile,{playerUserID:1}).accepted,false);
  assert.equal(permission(world,1,{adminMode:true}).reason,"admin-mode");
  assert.equal(tileEditPermission(world,tile,{playerUserID:1,adminMode:true}).reason,"admin-mode");
});

test("public or admin access never grants lock removal, lock replacement or lock placement",()=>{
  const world=fixture(),lock=world.tileAt(2,0);lock.flags=0x80;lock.extra.accessIDs=[1];
  for(const operation of ["place","break"])assert.equal(tileBuildPermission(world,lock,{operation,playerUserID:1,item:itemLookup.byID.get(14)}).reason,"lock-owner-required");
  assert.equal(permission(world,1,{item:itemLookup.byID.get(202)}).reason,"lock-owner-required");
  assert.equal(permission(world,2,{item:itemLookup.byID.get(202)}).accepted,true);
  world.tileAt(2,0).fg=202;
  assert.equal(permission(world,1,{item:itemLookup.byID.get(242)}).reason,"other-lock-owner");
});

test("Builder's Lock restricts public building/breaking and limited admins, while public blocks remain breakable",()=>{
  const world=fixture();world.tileAt(2,0).fg=4994;world.tileAt(10,0).parent=2;
  const lock=world.tileAt(2,0);lock.flags=0x80;
  for(const settings of [0,0x40]) {
    lock.extra.settings=settings;
    assert.equal(permission(world,1,{operation:"place"}).accepted,settings===0x40);
    assert.equal(permission(world,1,{operation:"break"}).accepted,settings===0);
  }
  lock.extra.accessIDs=[1];lock.extra.settings=0x80;
  assert.equal(permission(world,1).reason,"builder-break-only");assert.equal(permission(world,1,{operation:"break"}).accepted,true);assert.equal(permission(world,2).accepted,true);
  lock.fg=242;lock.extra.accessIDs=[];lock.flags=0;
  const publicItem=[...itemLookup.byID.values()].find(item=>item.flags&0x1000 && item.type===17);
  assert.ok(publicItem);world.tileAt(10,0).fg=publicItem.id;
  assert.equal(permission(world,1,{operation:"break"}).reason,"public-block");
});

test("denied placement, breaking and harvesting cannot debit supplies or stage world/reward changes",()=>{
  const world=fixture(),inventory=new Map([[2,1],[242,1]]),before=structuredClone(world.toJSON());
  const placed=stageOwnedPlacement(world,inventory,itemLookup.byID.get(2),10,0);
  assert.equal(placed.reason,"tile-access-required");assert.equal(placed.inventory,undefined);
  Object.assign(world.tileAt(10,0),{fg:2});
  const broken=stageOrdinaryFistBreak(world,10,0,itemLookup.byID.get(18),itemLookup,{inventory,sample:0});
  assert.equal(broken.reason,"tile-access-required");assert.equal(broken.afterWorld,undefined);
  Object.assign(world.tileAt(10,0),{fg:3,extra:{kind:"seed",placedAtMs:0,fruitCount:3,willSpawnSeed:true}});
  const harvested=stageMatureTreeHarvest(world,10,0,itemLookup,{inventory,nowMs:1000000});
  assert.equal(harvested.reason,"tile-access-required");assert.equal(harvested.afterWorld,undefined);
  assert.equal(inventory.get(2),1);assert.deepEqual(world.tileAt(2,0),before.tiles[2]);
});

test("only the lock owner can edit public settings or reapply coverage, including forged dialog replies",()=>{
  const world=fixture(),lock=world.tileAt(2,0);lock.extra.accessIDs=[1];
  const fields={dialog_name:"lock_edit",tilex:"2",tiley:"0",checkbox_public:"1"};
  const before=structuredClone(world.toJSON());
  assert.equal(stageInteractiveDialogReturn(world,fields,{itemLookup}).reason,"lock-owner-required");
  assert.deepEqual(world.toJSON(),before);
  assert.doesNotMatch(buildWorldLockDialog(lock,2,0,"World Lock",{world}),/checkbox_public/);
  const allowed=stageInteractiveDialogReturn(world,fields,{itemLookup,playerUserID:2});
  assert.equal(allowed.accepted,true);assert.equal(allowed.world.tileAt(2,0).flags,0x80);
  assert.equal(lock.flags,0);
  lock.fg=202;
  assert.equal(stageInteractiveDialogReturn(world,{...fields,buttonClicked:"lock_reapply"},{itemLookup}).reason,"lock-owner-required");
});
