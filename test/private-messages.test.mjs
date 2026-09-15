import assert from "node:assert/strict";
import test from "node:test";
import { planPrivateMessage, redactPrivateMessageLog, resolvePrivateMessageRecipient } from "../src/private-messages.mjs";
import { TILE_FLAG_IS_ON } from "../src/mechanical-tiles.mjs";
const player = (userID, identityName) => ({ userID, identityName, displayName: identityName, loggedIn: true, inWorld: true,
  worldName: "LAB", world: { tiles: [] }, controls: { feedbackSounds: true } });

test("private message addressing uses exact local handles or unique prefixes, never ambiguous broadcast", () => {
  const players = [player(1, "Alice"), player(2, "AliceTwo"), player(3, "Bob")];
  assert.equal(resolvePrivateMessageRecipient(players, "aLiCe").recipient, players[0]);
  assert.equal(resolvePrivateMessageRecipient(players, "AliceT").recipient, players[1]);
  assert.equal(resolvePrivateMessageRecipient(players.slice(1), "Alice").recipient, players[1]);
  players.push(player(4, "AliceThree"));
  assert.equal(resolvePrivateMessageRecipient(players, "AliceT").reason, "ambiguous-name");
  assert.equal(resolvePrivateMessageRecipient(players, "Ali").reason, "not-online");
  players[2].loggedIn = false;
  assert.equal(resolvePrivateMessageRecipient(players, "Bob").reason, "not-online");
  assert.equal(resolvePrivateMessageRecipient(players, "../Bob").reason, "invalid-name");
});

test("private messages preserve Unicode, pipes and titles while bounding body code points", () => {
  const a = player(1, "Alice"), b = player(2, "Bob"); b.worldName = "ELSEWHERE";
  const result = planPrivateMessage(a, [a, b], "msg", "bOB héllo | 🌱", { formattedName: "`4Dr. Alice of Legend``" });
  assert.equal(result.recipient, b); assert.equal(result.message, "héllo | 🌱");
  assert.match(result.received[1], /_CT:\[MSG\]_/); assert.match(result.received[1], /Dr\. Alice of Legend/);
  assert.ok(result.received[1].includes("LAB")); assert.ok(result.sent[1].includes("Bob"));
  assert.equal(result.sound, "audio/pay_time.wav");
  assert.equal([...planPrivateMessage(a, [b], "msg", `Bob ${"🌱".repeat(300)}`).message].length, 256);
  assert.equal(a.lastPrivateMessageUserID, undefined); assert.equal(b.lastPrivateMessageUserID, undefined);
});

test("reply targets the last incoming user ID across reconnect/rename and fails if offline", () => {
  const a = player(1, "Alice"), b = player(2, "Bob");
  assert.equal(planPrivateMessage(a, [b], "r", "hello").reason, "reply-required");
  a.lastPrivateMessageUserID = 2; b.identityName = "NewBob"; b.connectionID = "new connection";
  assert.equal(planPrivateMessage(a, [b], "r", "hello").recipient, b);
  b.loggedIn = false;
  assert.equal(planPrivateMessage(a, [b], "r", "hello").reason, "not-online");
});

test("presence queries, empty commands, sound suppression and Signal Jammer location privacy", () => {
  const a = player(1, "Alice"), b = player(2, "Bob");
  assert.equal(planPrivateMessage(a, [b], "msg", "Bob").presenceOnly, true);
  assert.equal(planPrivateMessage(a, [b], "msg", "").accepted, false);
  assert.equal(planPrivateMessage(a, [b], "notmsg", "").handled, false);
  b.controls.feedbackSounds = false; a.world.tiles.push({ fg: 226, flags: TILE_FLAG_IS_ON });
  let result = planPrivateMessage(a, [b], "msg", "Bob secret");
  assert.equal(result.sound, null); assert.match(result.received[1], /JAMMED!/); assert.doesNotMatch(result.received[1], /LAB/);
  a.world.tiles[0].flags = 0;
  assert.match(planPrivateMessage(a, [b], "msg", "Bob secret").received[1], /LAB/);
  a.inWorld = false;
  assert.doesNotMatch(planPrivateMessage(a, [b], "msg", "Bob secret").received[1], /LAB|JAMMED/);
});

test("diagnostic redaction removes private command bodies without hiding ordinary world chat", () => {
  for (const command of ["msg Bob secret🌱", "r secret🌱", "MSG Bob secret🌱", "R secret🌱"]) {
    for (const prefix of ["text|", "|text|"]) {
      const result = redactPrivateMessageLog(`action|input\n${prefix}/${command}`);
      assert.doesNotMatch(result, /secret|Bob|🌱/); assert.match(result, /private message redacted/);
    }
  }
  assert.doesNotMatch(redactPrivateMessageLog("action|dialog_return\ndialog_name|private_message\nmessage|secret🌱\nbuttonClicked|Send"), /secret|🌱/);
  assert.doesNotMatch(redactPrivateMessageLog("action|dialog_return\ndialog_name|friend_message\nmessage|friend_secret🌱\nbuttonClicked|send"), /friend_secret|🌱/);
  const ordinary = "action|input\n|text|hello Bob";
  assert.equal(redactPrivateMessageLog(ordinary), ordinary);
  assert.equal(redactPrivateMessageLog("text|/respawn"), "text|/respawn");
});
