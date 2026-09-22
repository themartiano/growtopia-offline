import { existsSync, readFileSync, mkdirSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { normalizeWorldName } from './local-sandbox.mjs';
import { worldLockTile } from './lock-behavior.mjs';
import { hasDirectLockAccess, ownsLock } from './lock-permissions.mjs';

export const WORLD_BAN_MS = 60 * 60 * 1000;
const validID = id => Number.isInteger(id) && id > 0 && id <= 0x7fffffff;
const validTime = time => Number.isSafeInteger(time) && time >= 0;
export function mayManageWorldBans(world, actor) {
  return Boolean(actor?.loggedIn && actor.inWorld && actor.worldName === world?.name &&
    hasDirectLockAccess(worldLockTile(world)?.tile, actor.userID));
}
export function mayBanWorldPlayer(world, actor, target) {
  return Boolean(mayManageWorldBans(world, actor) && target?.loggedIn && target.inWorld &&
    target.worldName === world.name && validID(target.userID) && actor.userID !== target.userID &&
    !ownsLock(worldLockTile(world)?.tile, target.userID));
}

// Store stable local account IDs, never session NetIDs or mutable display names.
// Read fresh on each operation; publish a complete record before ejecting anyone.
export class WorldBanStore {
  constructor(directory) { this.directory = directory; this.path = join(directory, 'world-bans.json'); }
  load() {
    if (!existsSync(this.path)) return { schema: 1, bans: [] };
    const value = JSON.parse(readFileSync(this.path, 'utf8'));
    const seen = new Set();
    if (value?.schema !== 1 || !Array.isArray(value.bans)) throw new Error('Invalid world ban save');
    for (const row of value.bans) {
      const key = `${row?.world}:${row?.userID}`;
      if (typeof row?.world !== 'string' || normalizeWorldName(row.world) !== row.world || !validID(row.userID) ||
          !validID(row.actorUserID) || !validTime(row.expiresAt) || seen.has(key)) throw new Error('Invalid world ban save');
      seen.add(key);
    }
    return value;
  }
  save(value) {
    mkdirSync(this.directory, { recursive: true });
    writeFileSync(this.path + '.tmp', JSON.stringify(value) + '\n', { mode: 0o600 });
    renameSync(this.path + '.tmp', this.path);
  }
  active(world, userID, now = Date.now()) {
    if (!validTime(now)) throw new Error('Invalid world ban clock');
    return this.load().bans.find(row => row.world === world && row.userID === userID && row.expiresAt > now) ?? null;
  }
  ban(world, userID, actorUserID, now = Date.now()) {
    if (typeof world !== 'string' || normalizeWorldName(world) !== world || !validID(userID) || !validID(actorUserID) ||
        !validTime(now) || !Number.isSafeInteger(now + WORLD_BAN_MS)) throw new Error('Invalid world ban');
    const value = this.load(), row = { world, userID, actorUserID, expiresAt: now + WORLD_BAN_MS };
    value.bans = value.bans.filter(b => b.expiresAt > now && !(b.world === world && b.userID === userID));
    value.bans.push(row); this.save(value); return row;
  }
  clear(world) {
    const value = this.load(), before = value.bans.length;
    value.bans = value.bans.filter(row => row.world !== world);
    if (value.bans.length !== before) this.save(value);
    return before - value.bans.length;
  }
}
