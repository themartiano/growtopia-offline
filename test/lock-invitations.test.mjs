import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildWorldLockDialog } from '../src/interactive-tiles.mjs';
import { buildSandboxPlayerDialog } from '../src/sandbox-dashboard.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { LocalWorld, LocalSandboxStore } from '../src/local-sandbox.mjs';
import { createWorldLockExtra, LOCK_ITEM_IDS } from '../src/tile-extra.mjs';
import { tileBuildPermission } from '../src/lock-permissions.mjs';
import { planLockInvitation, stageLockInvitationAcceptance, stageOwnerLockAccessRemoval, lockAccessSnapshot, MAX_LOCK_ACCESS_PLAYERS } from '../src/lock-invitations.mjs';
function fixture(itemID = 242) {
  const world=LocalWorld.create('INVITES',40,24);
  Object.assign(world.tileAt(3,0),{fg:itemID,extra:createWorldLockExtra({ownerUserID:73})});
  const owner={userID:73,avatarNetID:1,connectionID:'owner-session',inWorld:true,worldName:world.name};
  const target={userID:2,avatarNetID:2,connectionID:'target-session',inWorld:true,worldName:world.name};
  return {world,owner,target};
}
test('invitation acceptance is bound to persistent users and active connections rather than avatar numbers',()=>{
 const {world,owner,target}=fixture();const before=world.toJSON();
 const plan=planLockInvitation(world,3,0,owner,target,{revision:4});assert.equal(plan.accepted,true);
 assert.deepEqual(world.toJSON(),before);assert.deepEqual(world.tileAt(3,0).extra.accessIDs,[]);
 const accepted=stageLockInvitationAcceptance(world,plan.invitation,owner,target,{revision:4,confirmed:true});
 assert.equal(accepted.changed,true);assert.deepEqual(accepted.world.tileAt(3,0).extra.accessIDs,[2]);assert.deepEqual(world.toJSON(),before);
 assert.equal(tileBuildPermission(accepted.world,accepted.world.tileAt(9,0),{playerUserID:2}).accepted,true);
 assert.equal(stageLockInvitationAcceptance(accepted.world,plan.invitation,owner,target,{revision:4,confirmed:true}).changed,false);
});
test('cancellation, disconnect, travel, changed lock and reconnect with reused avatar IDs cannot grant access',()=>{
 const {world,owner,target}=fixture(),plan=planLockInvitation(world,3,0,owner,target,{revision:7});
 assert.equal(stageLockInvitationAcceptance(world,plan.invitation,owner,target,{revision:7,confirmed:false}).changed,false);
 for(const [o,t,revision] of [[{...owner,inWorld:false},target,7],[owner,{...target,worldName:'ELSEWHERE'},7],[{...owner,connectionID:'rejoined'},target,7],[owner,{...target,connectionID:'rejoined'},7],[owner,target,8],[{...owner,userID:1},target,7],[owner,{...target,userID:1},7]]) {
  assert.equal(stageLockInvitationAcceptance(world,plan.invitation,o,t,{revision,confirmed:true}).accepted,false);
  assert.deepEqual(world.tileAt(3,0).extra.accessIDs,[]);
 }
 world.tileAt(3,0).extra.ownerUserID=1;
 assert.equal(stageLockInvitationAcceptance(world,plan.invitation,owner,target,{revision:7,confirmed:true}).changed,false);
});
test('owners alone issue invitations and capacity is checked again on acceptance',()=>{
 const {world,owner,target}=fixture();
 assert.equal(planLockInvitation(world,3,0,target,owner).accepted,false);
 assert.equal(planLockInvitation(world,3,0,owner,owner).reason,'lock-access-already-held');
 const ids=Array.from({length:MAX_LOCK_ACCESS_PLAYERS-1},(_,i)=>100+i);
 world.tileAt(3,0).extra.accessIDs=ids;
 const invitation=planLockInvitation(world,3,0,owner,target).invitation;
 const added=stageLockInvitationAcceptance(world,invitation,owner,target,{confirmed:true});
 assert.equal(added.world.tileAt(3,0).extra.accessIDs.length,MAX_LOCK_ACCESS_PLAYERS);
 assert.equal(planLockInvitation(added.world,3,0,owner,{...target,userID:3}).reason,'lock-access-full');
 world.tileAt(3,0).extra.accessIDs.push(900);
 assert.equal(stageLockInvitationAcceptance(world,invitation,owner,target,{confirmed:true}).changed,false);
});
test('revocation preserves other entries, owner and Builder permissions and rejects stale or forged removals',()=>{
 const {world,owner,target}=fixture(4994);world.tileAt(3,0).extra.accessIDs=[2,5,-120];world.tileAt(4,0).parent=3;
 world.tileAt(3,0).extra.settings=0xc0;
 assert.equal(tileBuildPermission(world,world.tileAt(4,0),{playerUserID:2,operation:'place'}).accepted,true);
 assert.equal(tileBuildPermission(world,world.tileAt(4,0),{playerUserID:2,operation:'break'}).accepted,false);
 const snapshot=lockAccessSnapshot(world.tileAt(3,0)),before=world.toJSON();
 for(const id of [0,73,999,'2']) assert.equal(stageOwnerLockAccessRemoval(world,3,0,73,[id],{snapshot}).accepted,false);
 assert.equal(stageOwnerLockAccessRemoval(world,3,0,2,[5],{snapshot}).reason,'lock-owner-required');
 assert.equal(stageOwnerLockAccessRemoval(world,3,0,73,[2],{snapshot:'stale'}).reason,'lock-edit-expired');
 const removed=stageOwnerLockAccessRemoval(world,3,0,73,[2],{snapshot});
 assert.equal(removed.changed,true);assert.deepEqual(removed.world.tileAt(3,0).extra.accessIDs,[5,-120]);assert.deepEqual(world.toJSON(),before);
 assert.equal(tileBuildPermission(removed.world,removed.world.tileAt(4,0),{playerUserID:2,operation:'place'}).accepted,false);
});


test('every supported lock exposes access management while negative tempo does not consume a slot', () => {
  for (const itemID of LOCK_ITEM_IDS) {
    const { world, owner, target } = fixture(itemID);
    const tile = world.tileAt(3, 0);
    tile.extra.accessIDs = [-120];
    const dialog = buildWorldLockDialog(tile, 3, 0, 'Lock', { playerUserID: owner.userID });
    assert.match(dialog, /add_player_picker\|playerNetID/);
    assert.doesNotMatch(dialog, /checkbox_-120/);
    const plan = planLockInvitation(world, 3, 0, owner, target);
    assert.equal(plan.accepted, true, String(itemID));
    const added = stageLockInvitationAcceptance(world, plan.invitation, owner, target, { confirmed: true });
    assert.deepEqual(added.world.tileAt(3, 0).extra.accessIDs, [-120, target.userID]);
    assert.match(buildSandboxPlayerDialog({ pendingLockName: 'World Lock' }), /add_button\|acceptlock/);
    tile.extra.accessIDs = Array.from({ length: 26 }, (_, i) => i + 100);
    assert.doesNotMatch(buildWorldLockDialog(tile, 3, 0, 'Lock', { playerUserID: owner.userID }), /add_player_picker/);
    assert.doesNotMatch(buildWorldLockDialog(tile, 3, 0, 'Lock', { playerUserID: target.userID }), /add_player_picker/);
  }
});

test('failed acceptance and revocation writes leave both shared world and durable state unchanged', () => {
  const directory = mkdtempSync(join(tmpdir(), 'growtopia-invites-'));
  try {
    const { world, owner, target } = fixture();
    const store = new LocalSandboxStore(directory);
    store.saveWorldAndPlayerState(world, { inventory: new Map([[242, 4]]), gems: 321 });
    const player = store.loadPlayerState();
    const invite = planLockInvitation(world, 3, 0, owner, target).invitation;
    const added = stageLockInvitationAcceptance(world, invite, owner, target, { confirmed: true });
    for (const operation of ['add', 'remove']) {
      const result = operation === 'add' ? added : stageOwnerLockAccessRemoval(world, 3, 0, owner.userID, [target.userID], { snapshot: lockAccessSnapshot(world.tileAt(3, 0)) });
      const before = structuredClone(world.toJSON());
      const blocked = store.worldPath(world.name) + '.tmp'; mkdirSync(blocked);
      assert.throws(() => store.saveWorld(result.world));
      assert.deepEqual(world.toJSON(), before);
      assert.deepEqual(new LocalSandboxStore(directory).loadWorld(world.name).toJSON(), before);
      rmSync(blocked, { recursive: true }); store.saveWorld(result.world);
      assert.deepEqual(new LocalSandboxStore(directory).loadWorld(world.name).toJSON(), world.toJSON());
      assert.deepEqual(store.loadPlayerState(), player);
    }
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
