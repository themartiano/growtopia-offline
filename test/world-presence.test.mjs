import assert from "node:assert/strict";
import test from "node:test";
import { planWorldPresence } from "../src/world-presence.mjs";
const player = (id, values = {}) => ({ loggedIn: true, inWorld: true, avatarNetID: id, worldName: "LAB", displayName: `Player${id}`, ...values });

test("who puts the requester first, labels only same-world visible peers and preserves formatted Unicode names", () => {
  const self = player(1), other = player(2, { displayName: "Renée 🌱" });
  const excluded = [player(3, { worldName: "ELSEWHERE" }), player(4, { inWorld: false }), player(5, { loggedIn: false }), player(6, { invis: true })];
  const result = planWorldPresence(self, [other, ...excluded, self], { nameFor: p => `\`4Dr. ${p.displayName}` });
  assert.deepEqual(result.packets, [
    ["OnTalkBubble", 2, "`4Dr. Renée 🌱", 1, 1],
    ["OnConsoleMessage", "`wWho's in `$LAB``:`` `4Dr. Player1``, `4Dr. Renée 🌱``"],
  ]);
  assert.equal(other.displayName, "Renée 🌱");
});

test("who rejects lobby and invalid requesters and has no self bubble in a solo world", () => {
  for (const self of [null, player(1, { inWorld: false }), player(0), player(1, { loggedIn: false })]) {
    assert.deepEqual(planWorldPresence(self, []), { accepted: false, packets: [] });
  }
  const self = player(1);
  assert.equal(planWorldPresence(self, [self, player(-1)]).packets.length, 1);
  assert.equal(planWorldPresence(self, [self]).packets[0][0], "OnConsoleMessage");
});
