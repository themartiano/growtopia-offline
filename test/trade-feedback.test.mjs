import assert from "node:assert/strict";
import test from "node:test";
import { encodeTradeTransferEffect, planTradeFeedback } from "../src/trade-feedback.mjs";

test("trade effect encodes both avatar directions and the native mode-3 item/delay contract", () => {
  for (const [giver, receiver] of [[1, 2], [2, 1], [16777216, 4]]) {
    const p = encodeTradeTransferEffect(242, giver, receiver, 900);
    assert.equal(p.length, 60); assert.equal(p.readUInt32LE(0), 4);
    assert.equal(p[4], 19); assert.equal(p[7], 3);
    assert.equal(p.readInt32LE(8), receiver); assert.equal(p.readInt32LE(12), giver);
    assert.equal(p.readInt32LE(24), 900);
    assert.equal(p.readInt32LE(48), 242); assert.equal(p.readInt32LE(52), 242);
    const remaining = Buffer.from(p);
    for (const [start, end] of [[0, 5], [7, 16], [24, 28], [48, 56]]) remaining.fill(0, start, end);
    assert.equal(remaining.some(Boolean), false);
  }
});

test("trade feedback schedules one effect per offered stack in both directions without changing offers", () => {
  const players = [{ avatarNetID: 10 }, { avatarNetID: 20 }];
  const offers = [new Map([[2, 200], [242, 10]]), new Map([[156, 1]])];
  const before = structuredClone(offers), result = planTradeFeedback(players, offers);
  assert.deepEqual(result.transfers.map(t => [t.itemID, t.fromAvatarNetID, t.toAvatarNetID, t.delayMs]),
    [[2, 10, 20, 450], [242, 10, 20, 900], [156, 20, 10, 1350]]);
  assert.equal(result.sounds.length, 8);
  assert.deepEqual(result.sounds.slice(-2), [0, 1].map(recipient => ({ recipient, avatarNetID: 20, delayMs: 1250, file: "audio/keypad_hit.wav" })));
  assert.deepEqual(offers, before);
  players[1].controls = { feedbackSounds: false };
  assert.equal(planTradeFeedback(players, offers).sounds.some(s => s.recipient === 1), false);
  assert.equal(planTradeFeedback(players, offers).transfers.length, 3);
  players[0].controls = { feedbackSounds: false };
  assert.equal(planTradeFeedback(players, offers).sounds.length, 0);
  assert.deepEqual(planTradeFeedback(players, [new Map(), new Map()]), { transfers: [], sounds: [] });
});

test("trade effects reject invalid IDs, float-rounded avatars, delays, quantities and excess slots", () => {
  for (const id of [0, -1, 65536, 1.5, NaN, "242"]) assert.throws(() => encodeTradeTransferEffect(id, 1, 2, 450));
  for (const avatar of [0, -1, 1.5, 16777217, 0x80000000, NaN, "2"]) {
    assert.throws(() => encodeTradeTransferEffect(2, avatar, 2, 450));
    assert.throws(() => encodeTradeTransferEffect(2, 1, avatar, 450));
  }
  assert.throws(() => encodeTradeTransferEffect(2, 1, 1, 450));
  for (const delay of [-1, 0.5, NaN, Infinity, 0x80000000]) assert.throws(() => encodeTradeTransferEffect(2, 1, 2, delay));
  const players = [{ avatarNetID: 1 }, { avatarNetID: 2 }];
  for (const count of [0, -1, 201, 0.5, NaN]) assert.throws(() => planTradeFeedback(players, [new Map([[2, count]]), new Map()]));
  assert.throws(() => planTradeFeedback(players, [new Map([2, 4, 6, 8, 10].map(id => [id, 1])), new Map()]));
});
