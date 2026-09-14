import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";
import { LocalSandboxStore } from "../src/local-sandbox.mjs";
import {
  HOUR_MS, createLocalEventState, isExactLocalEventState, localEventSnapshot,
  localEventStatusLines, nextLocalEventBoundary, parseLocalEventCommand, stageLocalEventCommand,
} from "../src/local-events.mjs";

const NOW = Date.parse("2026-09-14T12:00:00Z");
function apply(state, text, nowMs = NOW) {
  return stageLocalEventCommand(state, parseLocalEventCommand(text, nowMs));
}

test("event runs use exact half-open windows and independent persisted overrides", () => {
  const empty = createLocalEventState();
  const carnival = apply(empty, "carnival start");
  assert.deepEqual(empty, createLocalEventState());
  const state = apply(carnival, "winterfest start");
  assert.equal(state.events.carnival.endMs, NOW + 72 * HOUR_MS);
  assert.equal(state.events.winterfest.endMs, NOW + 336 * HOUR_MS);
  assert.deepEqual(localEventSnapshot(state, NOW - 1).map((e) => e.active), [false, false]);
  assert.deepEqual(localEventSnapshot(state, NOW).map((e) => e.active), [true, true]);
  assert.deepEqual(localEventSnapshot(state, NOW + 72 * HOUR_MS).map((e) => e.active), [false, true]);
  assert.deepEqual(localEventSnapshot(state, NOW + 336 * HOUR_MS).map((e) => e.active), [false, false]);
  assert.equal(nextLocalEventBoundary(state, NOW), NOW + 72 * HOUR_MS);
  assert.equal(nextLocalEventBoundary(state, NOW + 336 * HOUR_MS), null);
  assert.equal(apply(state, "carnival stop").events.winterfest.endMs, state.events.winterfest.endMs);
});

test("explicit offline recurrences cross month and year boundaries without replaying old runs", () => {
  let state = apply(createLocalEventState(), "carnival auto");
  state = apply(state, "winterfest auto");
  const check = (iso) => localEventSnapshot(state, Date.parse(iso));
  assert.equal(check("2026-09-11T00:00:00Z")[0].active, true);
  assert.equal(check("2026-09-13T23:59:59Z")[0].active, true);
  assert.equal(check("2026-09-14T00:00:00Z")[0].startMs, Date.parse("2026-10-09T00:00:00Z"));
  assert.equal(check("2026-12-31T00:00:00Z")[0].startMs, Date.parse("2027-01-08T00:00:00Z"));
  assert.equal(check("2026-12-15T00:00:00Z")[1].active, true);
  assert.equal(check("2026-12-28T23:59:59Z")[1].active, true);
  assert.equal(check("2026-12-29T00:00:00Z")[1].startMs, Date.parse("2027-12-15T00:00:00Z"));
  assert.equal(check("2028-02-11T00:00:00Z")[0].active, true);
  assert.equal(check("2028-02-29T12:00:00Z")[0].startMs, Date.parse("2028-03-10T00:00:00Z"));
});

test("scheduled starts work across New Year and reject ambiguous/normalized dates", () => {
  const state = apply(createLocalEventState(), "winterfest schedule 2026-12-25T12:00:00Z 336");
  assert.equal(nextLocalEventBoundary(state, NOW), Date.parse("2026-12-25T12:00:00Z"));
  assert.equal(localEventSnapshot(state, Date.parse("2027-01-01T00:00:00Z"))[1].active, true);
  for (const command of [
    "winterfest schedule 2027-02-30T00:00:00Z", "winterfest schedule 2027-12-15",
    "winterfest schedule 2027-12-15T00:00:00+01:00", "winterfest schedule 2026-01-01T00:00:00Z",
    "carnival start 0", "carnival start 745", "carnival start -1", "carnival start 1.5",
    "carnival start 1 extra", "carnival stop extra", "__proto__ start", "toString start", "unknown start",
  ]) assert.equal(parseLocalEventCommand(command, NOW).accepted, false, command);
  assert.equal(parseLocalEventCommand("CARNIVAL START 1", NOW).accepted, true);
});

test("malformed event saves and forged command windows fail before persistence", () => {
  const state = createLocalEventState();
  for (const invalid of [null, [], {}, { ...state, schema: 2 }, { ...state, extra: true },
    { schema: 1, events: { carnival: { mode: "auto" } } },
    { ...state, events: { ...state.events, carnival: { mode: "scheduled", startMs: NOW, endMs: NOW } } },
    { ...state, events: { ...state.events, carnival: { mode: "off", startMs: NOW } } },
  ]) assert.equal(isExactLocalEventState(invalid), false);
  assert.throws(() => stageLocalEventCommand(state, { accepted: true, id: "carnival", action: "start", startMs: NOW, endMs: Infinity }), /window/);
  assert.throws(() => localEventSnapshot(state, NaN), /clock/);
});

test("store reload preserves active/future/expired runs and does not reset their deadlines", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-local-events-"));
  try {
    const first = new LocalSandboxStore(directory);
    assert.deepEqual(first.loadLocalEvents(), createLocalEventState());
    const state = apply(first.loadLocalEvents(), "carnival start");
    first.saveLocalEvents(state);
    const loaded = new LocalSandboxStore(directory).loadLocalEvents();
    assert.deepEqual(loaded, state);
    assert.equal(localEventSnapshot(loaded, NOW + HOUR_MS)[0].active, true);
    assert.equal(localEventSnapshot(loaded, NOW + 73 * HOUR_MS)[0].active, false);
    assert.match(localEventStatusLines(loaded, NOW + 73 * HOUR_MS)[0], /ended/);
    const before = readFileSync(join(directory, "local-events.json"), "utf8");
    assert.throws(() => first.saveLocalEvents({ schema: 99 }), /event save/);
    assert.equal(readFileSync(join(directory, "local-events.json"), "utf8"), before);
    writeFileSync(join(directory, "local-events.json"), '{"schema":99}');
    assert.throws(() => first.loadLocalEvents(), /event save/);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
