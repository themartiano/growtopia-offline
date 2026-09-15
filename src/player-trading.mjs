import { randomUUID } from "node:crypto";
import { planTradeExchange } from "./trade-exchange.mjs";
import { isClientInventorySafeItem } from "./sandbox-protocol.mjs";
import { isUntradeableInventoryItem } from "./inventory-actions.mjs";

const clean = value => String(value ?? "").replace(/[|`\u0000-\u001f\u007f]/gu, " ").slice(0, 100);
const integer = value => typeof value === "string" && /^\d{1,10}\|*$/.test(value) ? Number.parseInt(value, 10) : null;
const button = value => String(value ?? "").replace(/\|+$/, "");
const fingerprint = player => JSON.stringify([...player.inventory].sort((a, b) => a[0] - b[0]));
export const TRADE_ACCEPT_DELAY_MS = 2000;

// Resolve account handles in the current world, independently of display names.
// The pinned command accepts three-character prefixes; require uniqueness so
// connection iteration order cannot select the wrong trading partner.
export function resolveTradeCommandPartner(player, candidates, text) {
  if (!player?.loggedIn || !player.inWorld) return { reason: "Enter a world before trading." };
  const name = String(text ?? "").trim().toLowerCase();
  if (!/^[a-z0-9_-]{1,32}$/.test(name)) return { reason: "Usage: /trade <local profile handle>." };
  if (name === player.identityName?.toLowerCase()) return { reason: "You cannot trade with yourself." };
  const players = [...candidates].filter(p => p.loggedIn && p.inWorld && p.worldName === player.worldName &&
    p.userID !== player.userID && typeof p.identityName === "string");
  const exact = players.find(p => p.identityName.toLowerCase() === name);
  if (exact) return { partner: exact };
  const matches = name.length >= 3 ? players.filter(p => p.identityName.toLowerCase().startsWith(name)) : [];
  if (matches.length === 1) return { partner: matches[0] };
  return { reason: matches.length ? "More than one player matches. Use the full local profile handle."
    : "That local player is not in this world. Use their full handle or a unique prefix of at least three characters." };
}

export function createPlayerTrading({ itemLookup, send, console: message, inventory: publishInventory,
  appearance, fatal, completed = () => {}, canRequest = () => true, now = Date.now }) {
  const trades = new Map();
  const active = player => {
    const trade = trades.get(player.connectionID);
    if (!trade || !trade.players.every(p => p.inWorld && p.worldName === trade.worldName && trades.get(p.connectionID) === trade)) return null;
    return trade;
  };
  function cancel(player, reason = "Trade canceled.", { disconnected = false } = {}) {
    const trade = trades.get(player.connectionID);
    if (!trade) return;
    for (const p of trade.players) trades.delete(p.connectionID);
    for (const p of trade.players) {
      if (disconnected && p === player) continue;
      if (trade.opened.has(p.connectionID)) send(p, "OnForceTradeEnd");
      message(p, reason);
    }
  }
  function status(trade, reset = false) {
    for (const recipient of trade.players) {
      if (!trade.opened.has(recipient.connectionID)) continue;
      for (const [index, owner] of trade.players.entries()) {
        const fields = [...trade.offers[index]].map(([id, count]) => `add_slot|${id}|${count}`);
        fields.push(`locked|${Number(trade.locked[index])}`, `accepted|${Number(trade.accepted[index])}`);
        if (reset) fields.push("reset_locks|1");
        send(recipient, "OnTradeStatus", owner.avatarNetID, "Your offer.", `${clean(owner.displayName)}'s offer.`, fields.join("\n"));
      }
    }
  }
  function changed(trade) {
    trade.version = randomUUID(); trade.accepted = [false, false]; trade.confirmed = [false, false];
    trade.locked = [false, false]; trade.readyAt = now() + TRADE_ACCEPT_DELAY_MS;
    trade.quantity = [null, null];
    status(trade, true);
  }
  function inventoryChanged(player) {
    const trade = active(player);
    if (!trade) return;
    const index = trade.players.indexOf(player), current = fingerprint(player);
    if (trade.inventories[index] === current) return;
    trade.inventories[index] = current;
    if (trade.phase === "confirm") { cancel(player, "Inventory changed. Trade canceled; start again."); return; }
    for (const [id, count] of trade.offers[index]) {
      if ((player.inventory.get(id) ?? 0) < count) trade.offers[index].delete(id);
    }
    changed(trade);
  }
  function request(player, partner) {
    if (player === partner || player.userID === partner.userID || !player.inWorld || !partner.inWorld || player.worldName !== partner.worldName) return;
    if (!canRequest(player, partner)) { message(player, "That player is not accepting trade requests from you."); return; }
    let trade = active(player);
    if (trade && !trade.opened.has(player.connectionID) && !trade.players.includes(partner)) {
      cancel(player); trade = null;
    }
    if (trade) {
      if (!trade.players.includes(partner) || trade.phase !== "offer") { message(player, "Finish or cancel your current trade first."); return; }
      if (trade.opened.has(player.connectionID)) return;
    } else {
      if (active(partner)) { message(player, "That person is busy trading."); return; }
      trade = { players: [player, partner], worldName: player.worldName, opened: new Set(),
        offers: [new Map(), new Map()], locked: [false, false], accepted: [false, false], confirmed: [false, false],
        version: randomUUID(), readyAt: now(), phase: "offer", quantity: [null, null], inventories: [fingerprint(player), fingerprint(partner)] };
      for (const p of trade.players) trades.set(p.connectionID, trade);
      message(partner, `${clean(player.displayName)} wants to trade. Wrench them and choose Trade to join.`);
    }
    trade.opened.add(player.connectionID);
    send(player, "OnStartTrade", clean(partner.displayName), partner.avatarNetID);
    status(trade, true);
  }
  function offer(player, id, count, askQuantity = false) {
    const trade = active(player);
    if (!trade || !trade.opened.has(player.connectionID) || trade.phase !== "offer") return;
    const index = trade.players.indexOf(player), item = itemLookup.byID.get(id), owned = player.inventory.get(id) ?? 0;
    if (!isClientInventorySafeItem(item) || isUntradeableInventoryItem(item) || [18, 32, 1424, 5816].includes(id)) {
      message(player, "That item cannot be traded here."); return;
    }
    if (!Number.isInteger(count) || count < 1 || count > owned || count > 200) { message(player, "You do not have that quantity to trade."); return; }
    if (item.type === 64) { count = owned; askQuantity = false; }
    if (askQuantity && owned > 1) {
      const token = randomUUID(); trade.quantity[index] = { id, token };
      send(player, "OnDialogRequest", ["set_default_color|`o", `add_label_with_icon|big|Trade ${clean(item.name)}|left|${id}|`,
        "add_textbox|Trade how many?|left|", "add_text_input|count||1|3|", `embed_data|itemID|${id}`,
        `embed_data|trade_token|${token}`, "end_dialog|trade_item|Cancel|OK|"].join("\n"));
      return;
    }
    if (!trade.offers[index].has(id) && trade.offers[index].size >= 4) { message(player, "You can offer four different items."); return; }
    if (trade.offers[index].get(id) === count) return;
    trade.offers[index].set(id, count); changed(trade);
  }
  function confirmation(trade, index) {
    const lines = ["set_default_color|`o", "add_label_with_icon|big|Trade Confirmation|left|1366|", `embed_data|trade_token|${trade.version}`];
    for (const [label, offerIndex] of [["You'll give:", index], ["You'll get:", 1 - index]]) {
      lines.push(`add_textbox|${label}|left|`);
      if (!trade.offers[offerIndex].size) lines.push("add_textbox|Nothing!|left|");
      for (const [id, count] of trade.offers[offerIndex]) lines.push(`add_label_with_icon|small|${count} ${clean(itemLookup.byID.get(id)?.name)}|left|${id}|`);
    }
    if (!trade.offers[1 - index].size) lines.push("add_textbox|You will receive nothing in return. Confirm only if you intend to give these items away.|left|");
    lines.push("add_button|accept|Do The Trade!|noflags|0|0|", "add_button|back|Cancel|noflags|0|0|", "end_dialog|trade_confirm|||");
    return lines.join("\n");
  }
  function exchangePlan(trade) {
    return planTradeExchange(...trade.players.map((p, i) => ({ ...p, offer: trade.offers[i] })), { itemLookup });
  }
  function handle(player, fields) {
    const isDialog = fields.action === "dialog_return" && ["trade_item", "trade_confirm"].includes(fields.dialog_name);
    if (!isDialog && !["trade_started", "trade_cancel", "trade_lock", "trade_accept", "mod_trade", "rem_trade"].includes(fields.action)) return false;
    const trade = active(player);
    if (!trade) return true;
    const index = trade.players.indexOf(player);
    if (fields.action === "trade_cancel") { cancel(player); return true; }
    if (!trade.opened.has(player.connectionID)) return true;
    if (fields.action === "trade_started") {
      if (integer(fields.netid) !== trade.players[1 - index].avatarNetID) return true;
      status(trade); return true;
    }
    if (fields.dialog_name === "trade_item" && isDialog) {
      const pending = trade.quantity[index];
      if (!pending || fields.trade_token !== pending.token || integer(fields.itemID) !== pending.id) return true;
      trade.quantity[index] = null;
      if (button(fields.buttonClicked) === "OK") offer(player, pending.id, integer(fields.count));
      return true;
    }
    if (fields.dialog_name === "trade_confirm" && isDialog) {
      if (trade.phase !== "confirm" || fields.trade_token !== trade.version) return true;
      if (button(fields.buttonClicked) !== "accept") { cancel(player); return true; }
      // Recheck live inventory even if a previous code path omitted a publish.
      if (trade.players.some((p, i) => fingerprint(p) !== trade.inventories[i])) {
        cancel(player, "Inventory changed. Trade canceled; start again."); return true;
      }
      trade.confirmed[index] = true;
      if (!trade.confirmed.every(Boolean)) { message(player, "Waiting for the other player's confirmation."); return true; }
      const plan = exchangePlan(trade);
      if (!plan.accepted) { cancel(player, `Trade canceled (${plan.reason}).`); return true; }
      try {
        player.store.saveWorldAndPlayersState(player.world, [plan.left, plan.right].map((after, i) => ({
          ...trade.players[i], inventory: after.inventory, clothing: after.clothing,
        })));
      } catch (error) { fatal(error); return true; }
      // Retire the trade before inventory publication invokes change hooks.
      for (const p of trade.players) trades.delete(p.connectionID);
      for (const [i, p] of trade.players.entries()) {
        const after = i ? plan.right : plan.left;
        p.inventory = after.inventory; p.clothing = after.clothing;
        publishInventory(p); if (after.clothingChanged) appearance(p);
        send(p, "OnForceTradeEnd"); message(p, "Trade completed.");
      }
      completed(trade);
      return true;
    }
    if (trade.phase !== "offer") return true;
    if (fields.action === "mod_trade") offer(player, integer(fields.itemID), 1, true);
    if (fields.action === "rem_trade" && trade.offers[index].delete(integer(fields.itemID))) changed(trade);
    if (["trade_accept", "trade_lock"].includes(fields.action)) {
      const value = integer(fields.status);
      if (value !== 0 && value !== 1) return true;
      if (fields.action === "trade_lock") { trade.locked[index] = Boolean(value); status(trade); return true; }
      if (value && (trade.opened.size !== 2 || now() < trade.readyAt)) { message(player, "Wait for your partner and review the offer before accepting."); return true; }
      trade.accepted[index] = Boolean(value); status(trade);
      if (trade.accepted.every(Boolean)) {
        const plan = exchangePlan(trade);
        if (!plan.accepted) { trade.accepted = [false, false]; status(trade, true); message(player, `Cannot trade (${plan.reason}).`); return true; }
        trade.phase = "confirm"; trade.quantity = [null, null];
        for (const [i, p] of trade.players.entries()) { send(p, "OnForceTradeEnd"); send(p, "OnDialogRequest", confirmation(trade, i)); }
      }
    }
    return true;
  }
  return { request, cancel, handle, inventoryChanged,
    activate(player, itemID) {
      const trade = active(player);
      if (!trade || !trade.opened.has(player.connectionID)) return false;
      offer(player, itemID, 1, true); return true;
    } };
}
