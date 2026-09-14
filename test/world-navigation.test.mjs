import assert from "node:assert/strict";
import test from "node:test";
import {
  buildWorldValidationMessage,
  buildWorldSelectMenu,
  MAX_WORLD_MENU_ENTRIES,
  normalizeWorldMenuNames,
  parseWorldTravelArgument,
} from "../src/world-navigation.mjs";

test("saved-world menu is alphabetical, deduplicated, bounded, and always includes LAB", () => {
  assert.deepEqual(normalizeWorldMenuNames(["zeta", "ALPHA", "lab", "bad name"]), [
    "ALPHA",
    "LAB",
    "ZETA",
  ]);
  const many = Array.from({ length: 120 }, (_, index) => `W${index}`);
  const bounded = normalizeWorldMenuNames(many);
  assert.equal(bounded.length, MAX_WORLD_MENU_ENTRIES);
  assert.ok(bounded.includes("LAB"));
});

test("world selector payload uses only validated floater names", () => {
  const payload = buildWorldSelectMenu(["BETA", "ALPHA", "A|B", "../../BAD"]);
  assert.equal(
    payload,
    [
      "add_heading|Offline Worlds|",
      "add_floater|ALPHA|0|0.5|3529161471",
      "add_floater|BETA|0|0.5|3529161471",
      "add_floater|LAB|0|0.5|3529161471",
      "",
    ].join("\n"),
  );
  assert.doesNotMatch(payload, /\.\.|A\|B/);
});

test("world travel parsing normalizes valid names and rejects unsafe input", () => {
  assert.deepEqual(parseWorldTravelArgument(" science42 "), {
    accepted: true,
    name: "SCIENCE42",
  });
  assert.deepEqual(parseWorldTravelArgument("has spaces"), {
    accepted: false,
    reason: "invalid-world-name",
  });
  assert.equal(parseWorldTravelArgument("A".repeat(25)).accepted, false);
});

test("typed world validation emits the exact bounded client response fields", () => {
  assert.deepEqual(buildWorldValidationMessage(" science42 "), {
    accepted: true,
    name: "SCIENCE42",
    body: "available|1\nworld_name|SCIENCE42",
  });
  for (const value of ["bad name", "A|B\navailable|1", "A".repeat(25)]) {
    assert.deepEqual(buildWorldValidationMessage(value), {
      accepted: false,
      name: "",
      body: "available|0\nworld_name|",
    });
  }
});
