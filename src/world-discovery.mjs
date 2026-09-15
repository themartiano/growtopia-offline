import { TILE_FLAG_IS_ON } from "./mechanical-tiles.mjs";

export function isSignalJammed(world) {
  return Boolean(world?.tiles?.some(tile => tile.fg === 226 && (tile.flags & TILE_FLAG_IS_ON)));
}

// This is the shared discovery list, not an owner's list or travel history.
export function hiddenDiscoveryWorlds(store) {
  return store.listWorldNames().filter(name => isSignalJammed(store.loadWorld(name)));
}
