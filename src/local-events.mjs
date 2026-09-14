// Local event timing policy. Official dates are service-selected; these explicit
// offline recurrences are reproducible defaults, not a prediction of live dates.
export const HOUR_MS = 3_600_000;
export const LOCAL_EVENT_DEFINITIONS = Object.freeze({
  carnival: Object.freeze({ name: "Carnival", durationHours: 72, query: "carnival" }),
  winterfest: Object.freeze({ name: "WinterFest", durationHours: 336, query: "winterfest" }),
  lunarnewyear: Object.freeze({ name: "Lunar New Year", durationHours: 336, query: "lucky" }),
});
const IDS = Object.keys(LOCAL_EVENT_DEFINITIONS);
// Leave one year of headroom for the next automatic recurrence.
const MAX_DATE_MS = Date.UTC(9998, 11, 31, 23, 59, 59, 999);

function timestamp(value) {
  return Number.isSafeInteger(value) && value >= 0 && value <= MAX_DATE_MS;
}

function keys(value, expected) {
  return value !== null && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).sort().join(",") === [...expected].sort().join(",");
}

export function createLocalEventState() {
  return { schema: 2, events: Object.fromEntries(IDS.map((id) => [id, { mode: "off" }])) };
}

function exactState(state, schema, ids) {
  return keys(state, ["schema", "events"]) && state.schema === schema &&
    keys(state.events, ids) && ids.every((id) => {
      const entry = state.events[id];
      if (entry?.mode === "off") return keys(entry, ["mode"]);
      if (entry?.mode === "auto") return id !== "lunarnewyear" && keys(entry, ["mode"]);
      return entry?.mode === "scheduled" && keys(entry, ["mode", "startMs", "endMs"]) &&
        timestamp(entry.startMs) && timestamp(entry.endMs) && entry.endMs > entry.startMs &&
        entry.endMs - entry.startMs <= 31 * 24 * HOUR_MS;
    });
}

export function isExactLocalEventState(state) {
  return exactState(state, 2, IDS);
}

export function localEventStateFromJSON(state) {
  if (isExactLocalEventState(state)) return structuredClone(state);
  if (exactState(state, 1, ["carnival", "winterfest"])) {
    const migrated = createLocalEventState();
    Object.assign(migrated.events, structuredClone(state.events));
    return migrated;
  }
  throw new Error("Invalid local event save");
}

function automaticStart(id, year, month) {
  if (id === "winterfest") return Date.UTC(year, 11, 15);
  const firstWeekday = new Date(Date.UTC(year, month, 1)).getUTCDay();
  const secondFriday = 1 + ((5 - firstWeekday + 7) % 7) + 7;
  return Date.UTC(year, month, secondFriday);
}

/** Half-open time windows avoid a repeated or extra reward at the end boundary. */
export function localEventSnapshot(state, nowMs = Date.now()) {
  if (!isExactLocalEventState(state) || !timestamp(nowMs)) throw new Error("Invalid local event state or clock");
  const date = new Date(nowMs);
  return IDS.map((id) => {
    const entry = state.events[id];
    let startMs = null;
    let endMs = null;
    if (entry.mode === "scheduled") ({ startMs, endMs } = entry);
    if (entry.mode === "auto") {
      startMs = automaticStart(id, date.getUTCFullYear(), date.getUTCMonth());
      endMs = startMs + LOCAL_EVENT_DEFINITIONS[id].durationHours * HOUR_MS;
      if (nowMs >= endMs) {
        startMs = id === "winterfest"
          ? automaticStart(id, date.getUTCFullYear() + 1, 11)
          : automaticStart(id, date.getUTCFullYear(), date.getUTCMonth() + 1);
        endMs = startMs + LOCAL_EVENT_DEFINITIONS[id].durationHours * HOUR_MS;
      }
    }
    return {
      id, name: LOCAL_EVENT_DEFINITIONS[id].name, mode: entry.mode,
      active: startMs !== null && nowMs >= startMs && nowMs < endMs,
      startMs, endMs,
    };
  });
}

export function nextLocalEventBoundary(state, nowMs = Date.now()) {
  const boundaries = localEventSnapshot(state, nowMs)
    .flatMap(({ startMs, endMs }) => [startMs, endMs])
    .filter((value) => value !== null && value > nowMs);
  return boundaries.length ? Math.min(...boundaries) : null;
}

export function parseLocalEventCommand(argument, nowMs = Date.now()) {
  const parts = String(argument ?? "").trim().split(/\s+/u);
  const id = parts[0].toLowerCase();
  if (!Object.hasOwn(LOCAL_EVENT_DEFINITIONS, id)) return { accepted: false };
  const action = (parts[1] ?? "status").toLowerCase();
  if (id === "lunarnewyear" && action === "auto") return { accepted: false };
  if (["status", "items", "stop", "auto"].includes(action) && parts.length <= 2) {
    return { accepted: true, id, action };
  }
  if (!timestamp(nowMs)) return { accepted: false };
  let startMs = nowMs;
  let hoursText;
  if (action === "start" && parts.length <= 3) hoursText = parts[2];
  else if (action === "schedule" && parts.length >= 3 && parts.length <= 4) {
    // Require UTC explicitly, and reject JS Date's normalization of Feb 30 etc.
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/u.test(parts[2])) return { accepted: false };
    startMs = Date.parse(parts[2]);
    if (!timestamp(startMs) || new Date(startMs).toISOString().replace(".000Z", "Z") !== parts[2]) return { accepted: false };
    if (startMs < nowMs) return { accepted: false };
    hoursText = parts[3];
  } else return { accepted: false };
  const hours = hoursText === undefined ? LOCAL_EVENT_DEFINITIONS[id].durationHours
    : /^\d{1,3}$/u.test(hoursText) ? Number(hoursText) : NaN;
  const endMs = startMs + hours * HOUR_MS;
  if (!Number.isInteger(hours) || hours < 1 || hours > 744 || !timestamp(endMs)) return { accepted: false };
  return { accepted: true, id, action, startMs, endMs };
}

export function stageLocalEventCommand(state, command) {
  if (!isExactLocalEventState(state) || command?.accepted !== true || !IDS.includes(command.id)) {
    throw new Error("Invalid local event command");
  }
  const next = structuredClone(state);
  if (command.action === "stop") next.events[command.id] = { mode: "off" };
  else if (command.action === "auto") next.events[command.id] = { mode: "auto" };
  else if (["start", "schedule"].includes(command.action)) {
    next.events[command.id] = { mode: "scheduled", startMs: command.startMs, endMs: command.endMs };
  } else if (!["status", "items"].includes(command.action)) throw new Error("Invalid local event action");
  if (!isExactLocalEventState(next)) throw new Error("Invalid local event window");
  return next;
}

export function localEventStatusLines(state, nowMs = Date.now()) {
  return localEventSnapshot(state, nowMs).map((event) => {
    const label = `${event.name} (${event.mode})`;
    if (event.mode === "off") return `${label}: inactive.`;
    if (event.active) return `${label}: active until ${new Date(event.endMs).toISOString()}.`;
    if (event.endMs <= nowMs) return `${label}: ended ${new Date(event.endMs).toISOString()}.`;
    return `${label}: starts ${new Date(event.startMs).toISOString()}.`;
  });
}
