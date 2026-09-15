import assert from "node:assert/strict";
import test from "node:test";
import { playerXPText } from "../src/player-xp.mjs";
import { buildPlayerInfoDialog } from "../src/player-info.mjs";
import { buildPlayerStatus } from "../src/player-status.mjs";

test("XP information and status distinguish unknown credit, residual progress and the cap", () => {
  for (const [progression, expected] of [
    [null,"XP: Unknown"],
    [{level:2,xp:0},"XP: 0 / 300 (300 to level 3)"],
    [{level:2,xp:299},"XP: 299 / 300 (1 to level 3)"],
    [{level:125,xp:0},"XP: Maximum level (125)"],
  ]) {
    const before = structuredClone(progression);
    assert.equal(playerXPText(progression), expected);
    assert.ok(buildPlayerInfoDialog({progression}).includes(`add_smalltext|${expected}|left|`));
    assert.ok(buildPlayerStatus({loggedIn:true,displayName:"Alice"},[],{progression}).split("\n").includes(expected));
    assert.deepEqual(progression,before);
  }
  assert.throws(()=>playerXPText({level:2,xp:300}),/Invalid player XP/);
});
