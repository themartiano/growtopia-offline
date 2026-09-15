import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createPlayerTrading, resolveTradeCommandPartner } from "../src/player-trading.mjs";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
const itemLookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items);
function fixture({ failure = false } = {}) {
  let clock = 0;
  const packets = [], commits = [], errors = [], completions = [];
  const players = [1, 2, 3].map(userID => ({ userID, connectionID: `connection${userID}`, avatarNetID: userID,
    inWorld: true, worldName: "TRADE", world: {}, displayName: `Trader${userID}`,
    inventory: new Map([[2, 100], [242, 10], [156, 1]]), clothing: { back: 156 },
    store: { saveWorldAndPlayersState: (world, values) => { if (failure) throw Error("write failed"); commits.push(values); } } }));
  const controller = createPlayerTrading({ itemLookup, now: () => clock,
    send: (p, ...values) => packets.push([p.userID, ...values]), console: (p, text) => packets.push([p.userID, "console", text]),
    inventory: p => { packets.push([p.userID, "inventory"]); controller.inventoryChanged(p); },
    appearance: p => packets.push([p.userID, "appearance"]), fatal: e => errors.push(e),
    completed: trade => { assert.equal(commits.length, 1); assert.equal(packets.filter(row => row[1] === "inventory").length, 2); completions.push(trade); } });
  const action = (p, action, fields = {}) => controller.handle(p, { action, ...fields });
  const dialog = (p, name) => packets.findLast(row => row[0] === p.userID && row[1] === "OnDialogRequest" && row[2].includes(`end_dialog|${name}|`))?.[2];
  const token = text => /embed_data\|trade_token\|([^\n]+)/.exec(text)[1];
  const open = () => { controller.request(players[0], players[1]); controller.request(players[1], players[0]); };
  const offer = (p, id, count) => {
    controller.activate(p, id);
    const text = dialog(p, "trade_item");
    if (text) action(p, "dialog_return", { dialog_name: "trade_item", itemID: String(id), count: String(count), buttonClicked: "OK", trade_token: token(text) });
  };
  const accept = () => { clock += 2001; for (const p of players.slice(0, 2)) action(p, "trade_accept", { status: "1" }); };
  const confirm = (p, override = {}) => action(p, "dialog_return", { dialog_name: "trade_confirm", buttonClicked: "accept",
    trade_token: token(dialog(p, "trade_confirm")), ...override });
  return { controller, players, packets, commits, errors, completions, action, dialog, token, open, offer, accept, confirm };
}

test("bilateral native trade requires both offer and final acceptances and journals before publication", () => {
  const f = fixture(), [a, b] = f.players;
  f.open(); f.offer(a, 156, 1); f.offer(b, 242, 3);
  assert.equal(a.inventory.get(156), 1);
  f.accept(); assert.equal(f.commits.length, 0);
  f.confirm(a); assert.equal(f.commits.length, 0);
  assert.equal(f.completions.length, 0);
  f.confirm(b); assert.equal(f.commits.length, 1);
  assert.equal(f.completions.length, 1);
  assert.equal(a.inventory.has(156), false); assert.equal(a.clothing.back, 0);
  assert.equal(a.inventory.get(242), 13); assert.equal(b.inventory.get(156), 2);
  f.confirm(b); assert.equal(f.commits.length, 1);
  assert.equal(f.completions.length, 1);
  assert.equal(f.controller.activate(a, 2), false);
});

test("pending invitation requires recipient consent and outsiders cannot change its offers", () => {
  const f = fixture(), [a, b, c] = f.players;
  f.controller.request(a, b);
  assert.equal(f.controller.activate(b, 2), false);
  f.action(c, "mod_trade", { itemID: "2" });
  f.controller.request(c, a);
  f.offer(a, 2, 10); f.accept();
  assert.equal(f.dialog(a, "trade_confirm"), undefined);
  assert.equal(f.commits.length, 0);
  f.controller.request(b, a); f.accept();
  assert.match(f.dialog(a, "trade_confirm"), /receive nothing in return/);
});

test("offer edits invalidate acceptance and old quantity tokens without mutating inventories", () => {
  const f = fixture(), [a, b] = f.players;
  f.open(); f.offer(a, 2, 10);
  f.action(a, "trade_accept", { status: "1" });
  assert.equal(f.dialog(a, "trade_confirm"), undefined, "immediate acceptance must wait");
  f.controller.activate(a, 242);
  const stale = f.token(f.dialog(a, "trade_item"));
  f.action(a, "rem_trade", { itemID: "2" });
  f.action(a, "dialog_return", { dialog_name: "trade_item", trade_token: stale, itemID: "242", count: "5", buttonClicked: "OK" });
  f.accept(); assert.equal(f.dialog(a, "trade_confirm"), undefined);
  assert.equal(a.inventory.get(242), 10); assert.equal(b.inventory.get(2), 100);
});

test("forged confirmations and changed inventories cannot finish previously accepted terms", () => {
  const f = fixture(), [a, b] = f.players;
  f.open(); f.offer(a, 2, 10); f.accept();
  f.confirm(a, { trade_token: "forged" }); f.confirm(b); assert.equal(f.commits.length, 0);
  a.inventory.set(2, 99); // Deliberately omit publish: final validation must still catch it.
  f.confirm(a); assert.equal(f.commits.length, 0);
  assert.equal(f.controller.activate(b, 2), false);
});

test("inventory publication cancels final confirmation and travel cancels both participants", () => {
  const f = fixture(), [a, b] = f.players;
  f.open(); f.offer(a, 2, 10); f.accept();
  a.inventory.set(2, 99); f.controller.inventoryChanged(a);
  f.confirm(a); f.confirm(b); assert.equal(f.commits.length, 0);
  f.open(); f.controller.cancel(a, "left world");
  assert.equal(f.controller.activate(b, 2), false);
});

test("failed durable commit invokes fatal handling without publishing either inventory", () => {
  const f = fixture({ failure: true }), [a, b] = f.players;
  const before = structuredClone([a.inventory, b.inventory]);
  f.open(); f.offer(a, 2, 10); f.accept(); f.confirm(a); f.confirm(b);
  assert.equal(f.errors.length, 1); assert.match(f.errors[0].message, /write failed/);
  assert.deepEqual([a.inventory, b.inventory], before);
  assert.equal(f.packets.some(row => row[1] === "inventory"), false);
  assert.equal(f.completions.length, 0);
});

test("native offers reject protected items, bound four slots and recheck capacity before confirmation", () => {
  const f = fixture(), [a, b] = f.players;
  a.inventory = new Map([[18, 1], [2, 1], [4, 1], [6, 1], [8, 1], [10, 1]]);
  b.inventory.set(2, 200);
  f.open();
  f.controller.activate(a, 18);
  for (const id of [2, 4, 6, 8, 10]) f.controller.activate(a, id);
  const status = f.packets.findLast(row => row[0] === a.userID && row[1] === "OnTradeStatus" && row[2] === a.avatarNetID)[5];
  assert.equal((status.match(/add_slot/g) ?? []).length, 4);
  assert.doesNotMatch(status, /add_slot\|18\||add_slot\|10\|/);
  f.accept(); assert.equal(f.dialog(a, "trade_confirm"), undefined);
  assert.equal(f.commits.length, 0);
  assert.ok(f.packets.some(row => row[1] === "console" && row[2].includes("trade-stack-full")));
});

test("disconnect cancellation retires both sessions without sending to the closed peer", () => {
  const f = fixture(), [a, b] = f.players;
  f.open(); const mark = f.packets.length;
  f.controller.cancel(b, "left", { disconnected: true });
  assert.equal(f.packets.slice(mark).some(row => row[0] === b.userID), false);
  assert.ok(f.packets.slice(mark).some(row => row[0] === a.userID && row[1] === "OnForceTradeEnd"));
  assert.equal(f.controller.activate(a, 2), false);
  assert.equal(f.controller.activate(b, 2), false);
});


test("trade commands prefer exact handles and require unique current-world three-character prefixes", () => {
  const self = { loggedIn: true, inWorld: true, worldName: "LAB", userID: 1, identityName: "Alice" };
  const make = (userID, identityName, extra = {}) => ({ ...self, userID, identityName, ...extra });
  const bob = make(2, "Bob"), bobby = make(3, "Bobby"), boris = make(4, "Boris");
  const peers = [self, bob, bobby, boris, make(5, "AliceOther", { worldName: "OTHER" })];
  assert.equal(resolveTradeCommandPartner(self, peers, "BOB").partner, bob);
  assert.equal(resolveTradeCommandPartner(self, peers, "bobB").partner, bobby);
  assert.equal(resolveTradeCommandPartner(self, peers, "bo").partner, undefined);
  assert.equal(resolveTradeCommandPartner(self, [bobby, make(6, "Bobcat")], "bob").partner, undefined);
  for (const text of ["Alice", "AliceOther", "", "Bob extra", "Bob|", "missing"]) assert.ok(resolveTradeCommandPartner(self, peers, text).reason);
});

test("trade commands exclude lobby, unlogged and other-world sessions without changing candidates", () => {
  const self = { loggedIn: true, inWorld: true, worldName: "LAB", userID: 1, identityName: "Alice" };
  const peers = [{ ...self, userID: 2, identityName: "Bob", inWorld: false },
    { ...self, userID: 3, identityName: "Bobby", loggedIn: false }];
  const before = structuredClone(peers);
  assert.ok(resolveTradeCommandPartner(self, peers, "Bob").reason);
  assert.ok(resolveTradeCommandPartner({ ...self, inWorld: false }, peers, "Bob").reason);
  assert.deepEqual(peers, before);
});
