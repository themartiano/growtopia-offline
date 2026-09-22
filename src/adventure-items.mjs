import { TankPacket } from 'growtopia.js';

export const ADVENTURE_ITEM_IDS = new Set([1694, 1696, 1698, 1700, 1702, 4716, 4738]);
export const GORILLA_ID = 4712;
export const GORILLA_FEED_MS = 10_000;
export const isAdventureItem = item => item?.type === 31 && ADVENTURE_ITEM_IDS.has(item.id);
export const isAdventureGorilla = item => item?.id === GORILLA_ID && item.type === 45;
const ON = 0x40;

// Session-only progress. Native clients hold five pointers to placed items;
// neither the source blocks nor backpack stacks are consumed by collecting.
export const createAdventureState = () => ({ slots: Array(5).fill(null), gorillas: new Map() });
export function adventureSlotPacket(slot, source = null) {
  return TankPacket.from({ type: 35, state: 0, punchRange: 0, netID: slot,
    xPunch: source?.x ?? -1, yPunch: source?.y ?? -1 });
}
export function collectAdventureItem(state, world, x, y, itemLookup) {
  const item = itemLookup.byID.get(world?.tileAt(x, y)?.fg);
  if (!isAdventureItem(item)) return { accepted: false, reason: 'not-adventure-item' };
  if (state.slots.some(source => source?.itemID === item.id)) return { accepted: false, reason: 'adventure-already-carried' };
  const slot = state.slots.indexOf(null);
  if (slot < 0) return { accepted: false, reason: 'adventure-full' };
  const source = { x, y, itemID: item.id };
  state.slots[slot] = source;
  return { accepted: true, slot, packet: adventureSlotPacket(slot, source) };
}
export function feedAdventureGorilla(state, world, x, y, nowMs = Date.now()) {
  const key = x + y * world.width;
  if (world.tileAt(x, y)?.fg !== GORILLA_ID || !Number.isFinite(nowMs)) return { accepted: false, reason: 'not-gorilla' };
  if ((state.gorillas.get(key)?.untilMs ?? 0) > nowMs) return { accepted: false, reason: 'gorilla-eating' };
  const slot = state.slots.findIndex(source => source?.itemID === 1700 && world.tileAt(source.x, source.y)?.fg === 1700);
  if (slot < 0) return { accepted: false, reason: 'adventure-banana-required' };
  state.slots[slot] = null;
  state.gorillas.set(key, { x, y, untilMs: nowMs + GORILLA_FEED_MS });
  return { accepted: true, packet: adventureSlotPacket(slot) };
}
export function adventureTileFlags(state, tile, x, y, width, nowMs = Date.now()) {
  if (tile.fg === GORILLA_ID && (state?.gorillas.get(x + y * width)?.untilMs ?? 0) > nowMs) return tile.flags & ~ON;
  if (state?.slots.some(source => source?.x === x && source.y === y && source.itemID === tile.fg)) return tile.flags | ON;
  return tile.flags;
}
export function projectAdventureTile(data, state, world, x, y, nowMs = Date.now()) {
  const tile = world.tileAt(x, y);
  if (!data || !tile) return data;
  const flags = adventureTileFlags(state, tile, x, y, world.width, nowMs);
  if (flags === tile.flags) return data;
  const projected = Buffer.from(data);
  projected.writeUInt16LE((projected.readUInt16LE(6) & ~ON) | (flags & ON), 6);
  return projected;
}
export function invalidateAdventureTile(state, world, x, y) {
  if (!state) return [];
  const packets = [];
  state.slots.forEach((source, slot) => {
    if (source?.x === x && source.y === y && world.tileAt(x, y)?.fg !== source.itemID) {
      state.slots[slot] = null; packets.push(adventureSlotPacket(slot));
    }
  });
  if (world.tileAt(x, y)?.fg !== GORILLA_ID) state.gorillas.delete(x + y * world.width);
  return packets;
}
export function expireAdventureGorillas(state, nowMs = Date.now()) {
  const expired = [];
  for (const [index, value] of state?.gorillas ?? []) if (nowMs >= value.untilMs) {
    state.gorillas.delete(index); expired.push(value);
  }
  return expired;
}
export function breakAdventureGoblet(state) {
  const slot = state?.slots.findIndex(source => source?.itemID === 4738) ?? -1;
  if (slot < 0) return null;
  state.slots[slot] = null;
  return adventureSlotPacket(slot);
}
