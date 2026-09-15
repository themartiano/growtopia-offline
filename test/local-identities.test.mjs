import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLocalIdentityState, localIdentityStateFromJSON, planLocalIdentity, LocalIdentityRegistry, MAX_LOCAL_USER_ID } from '../src/local-identities.mjs';
test('local names resolve case-insensitively to stable distinct UIDs without mutating the input', () => {
  const original = createLocalIdentityState(), first = planLocalIdentity(original, 'Alice');
  assert.equal(first.identity.userID, 1); assert.deepEqual(original, createLocalIdentityState());
  const duplicate = planLocalIdentity(first.state, ' aLiCe '); assert.equal(duplicate.created, false); assert.deepEqual(duplicate.identity, first.identity);
  const bob = planLocalIdentity(duplicate.state, 'Bob'); assert.equal(bob.identity.userID, 2);
  assert.equal(planLocalIdentity(bob.state, 'offline-headless').identity.userID, 3);
});
test('registry rejects unsafe names, malformed identities and duplicate keys instead of resetting state', () => {
  for (const name of ['', '../Alice', 'A/B', 'A|B', 'A\nB', 'x'.repeat(33), null, 2]) assert.equal(planLocalIdentity(createLocalIdentityState(), name).accepted, false);
  const valid = planLocalIdentity(createLocalIdentityState(), 'Alice').state;
  for (const bad of [{ ...valid, extra: true }, { ...valid, nextUserID: 1 }, { ...valid, identities: [...valid.identities, { userID: 1, name: 'Bob', key: 'bob' }] }, { ...valid, nextUserID: 3, identities: [...valid.identities, { userID: 2, name: 'ALICE', key: 'alice' }] }, { ...valid, identities: [{ userID: 1, name: 'Alice', key: '../alice' }] }]) assert.throws(() => localIdentityStateFromJSON(bad));
  const exhausted = { schema: 1, nextUserID: MAX_LOCAL_USER_ID + 1, identities: [{ userID: 1, name: 'Alice', key: 'alice' }] };
  assert.equal(planLocalIdentity(exhausted, 'Bob').reason, 'local-user-ids-exhausted'); assert.equal(planLocalIdentity(exhausted, 'alice').accepted, true);
});
test('independent registry instances reload allocation state and leave existing legacy player data untouched', () => {
  const dir = mkdtempSync(join(tmpdir(), 'growtopia-identity-registry-'));
  try {
    const legacy = '{"privateLegacyFixture":true}\n'; writeFileSync(join(dir, 'player.json'), legacy);
    const a = new LocalIdentityRegistry(dir), b = new LocalIdentityRegistry(dir);
    assert.equal(a.resolve('Alice').identity.userID, 1); assert.equal(b.resolve('Bob').identity.userID, 2); assert.equal(a.resolve('Carol').identity.userID, 3);
    assert.equal(new LocalIdentityRegistry(dir).resolve('ALICE').identity.userID, 1);
    assert.equal(readFileSync(join(dir, 'player.json'), 'utf8'), legacy);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test('a failed registry write cannot consume an ID or replace the committed mapping', () => {
  const dir = mkdtempSync(join(tmpdir(), 'growtopia-identity-registry-'));
  try {
    const registry = new LocalIdentityRegistry(dir); registry.resolve('Alice'); const before = registry.load();
    mkdirSync(registry.path + '.tmp'); assert.throws(() => registry.resolve('Bob')); assert.deepEqual(registry.load(), before);
    rmSync(registry.path + '.tmp', { recursive: true }); assert.equal(registry.resolve('Bob').identity.userID, 2);
    writeFileSync(registry.path, '{"invalid":true}'); assert.throws(() => registry.resolve('Carol')); assert.equal(readFileSync(registry.path, 'utf8'), '{"invalid":true}');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test('creation dates persist for new identities and remain unknown for legacy profiles', () => {
  const dir = mkdtempSync(join(tmpdir(), 'growtopia-identity-age-'));
  try {
    const registry = new LocalIdentityRegistry(dir, { now: () => 123456 });
    assert.equal(registry.resolve('Alice').identity.createdAt, 123456);
    assert.equal(new LocalIdentityRegistry(dir, { now: () => 999999 }).resolve('Alice').identity.createdAt, 123456);
    writeFileSync(registry.path, JSON.stringify({schema: 1, nextUserID: 2, identities: [{userID: 1, name: 'Alice', key: 'alice'}]}));
    assert.equal(registry.resolve('Alice').identity.createdAt, null);
    assert.equal(registry.resolve('Bob').identity.createdAt, 123456);
    assert.equal(registry.load().identities[0].createdAt, null);
    rmSync(registry.path);
    writeFileSync(join(dir, 'player.json'), '{}');
    assert.equal(registry.resolve('Legacy').identity.createdAt, null);
    assert.equal(registry.resolve('New').identity.createdAt, 123456);
    const state = registry.load();
    for (const createdAt of [-1, 1.2, '123', undefined, 8640000000000001]) {
      assert.throws(() => localIdentityStateFromJSON({...state, identities: [{...state.identities[0], createdAt}]}));
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
