import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { decodeItemCatalog } from "../src/item-catalog.mjs";
import { auditOfflineCatalog, referencedFeedbackSounds } from "../src/offline-audit.mjs";

test("every admitted catalogue placement serializes identically after save/load", () => {
  const { items } = decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url)));
  const report = auditOfflineCatalog(items, { nowMs: 1_700_000_000_000 });
  assert.equal(report.records.length, items.length);
  assert.equal(report.summary.catalogueItems, 15796);
  assert.ok(report.summary.supportedPlacements >= 10598);
  assert.equal(report.summary.placementErrors, 0);
  assert.deepEqual(report.records.filter((r) => r.persistenceRoundTrip === false), []);
  assert.equal(report.byType.reduce((total, family) => total + family.items, 0), items.length);
  assert.equal(report.byType.reduce((total, family) => total + family.supportedPlacements, 0), report.summary.supportedPlacements);
  const byID = new Map(report.records.map((r) => [r.id, r]));
  assert.equal(byID.get(2).placement, "supported");
  assert.equal(byID.get(928).providerReward, true);
  assert.equal(byID.get(1008).providerReward, false);
  assert.equal(byID.get(5318).placement, "unavailable");
  assert.equal(byID.get(5984).temporaryEffect, "highJump");
  assert.ok(byID.get(156).wearableEffects.includes("doubleJump"));
});

test("audio audit lists distinct literal WAV references without playing them", () => {
  assert.deepEqual(referencedFeedbackSounds([
    'play("eat.wav"); play("switch.wav");',
    'play("eat.wav"); play("audio/door_open.wav");',
  ]), ["door_open.wav", "eat.wav", "switch.wav"]);
  assert.deepEqual(referencedFeedbackSounds([]), []);
});
