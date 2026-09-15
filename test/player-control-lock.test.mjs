import assert from "node:assert/strict";
import test from "node:test";
import { playerControlLock } from "../src/player-control-lock.mjs";

function fixture() {
  const tiles = Array.from({ length: 20 }, () => ({ fg: 0, parent: 0 }));
  const world = { width: 5, height: 4, tiles, tileAt(x,y) { return tiles[x+y*5]; } };
  tiles[1] = { fg: 202, extra: { ownerUserID: 1, accessIDs: [] } };
  tiles[2] = { fg: 2, parent: 1 };
  return world;
}

test("player-control coverage follows the target's tile and current area parent", () => {
  const world=fixture();
  assert.equal(playerControlLock(world,64,0),world.tiles[1]);
  assert.equal(playerControlLock(world,95.99,0),world.tiles[1]);
  assert.equal(playerControlLock(world,96,0),null);
  world.tiles[4]={fg:242,extra:{ownerUserID:2,accessIDs:[]}};
  assert.equal(playerControlLock(world,96,0),world.tiles[4]);
  assert.equal(playerControlLock(world,64,0),world.tiles[1]);
  world.tiles[2].parent=0;
  assert.equal(playerControlLock(world,64,0),world.tiles[4]);
  world.tiles[4].fg=0;
  assert.equal(playerControlLock(world,64,0),null);
});

test("White Doors and Bedrock require world-lock coverage and invalid positions never wrap", () => {
  for(const itemID of [6,6548,8]) {
    const world=fixture();world.tiles[2].fg=itemID;
    assert.equal(playerControlLock(world,64,0),null);
    world.tiles[4]={fg:242,extra:{ownerUserID:2}};
    assert.equal(playerControlLock(world,64,0),world.tiles[4]);
  }
  const world=fixture();world.tiles[4]={fg:242,extra:{ownerUserID:2}};
  for(const [x,y] of [[-1,0],[0,-1],[160,0],[0,128],[NaN,0],[0,Infinity],["64",0]]) {
    assert.equal(playerControlLock(world,x,y),null);
  }
  assert.equal(playerControlLock(null,0,0),null);
});
