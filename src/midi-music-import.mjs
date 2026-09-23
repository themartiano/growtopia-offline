import { parseMidi } from "midi-file";
import { encodeMusicGMSF, MAX_MUSIC_COLUMNS } from "./music-world-import.mjs";

const MAX_BYTES = 4_000_000, MAX_EVENTS = 200_000, MAX_SECONDS = 3600;
const PITCH_NAMES = ["c", "c", "d", "d", "e", "f", "f", "g", "g", "a", "a", "b"];
const SHARPS = new Set([1, 3, 6, 8, 10]);

// midi-file deliberately accepts incomplete chunks. Validate framing first so
// truncated events, invalid running status and overlong VLQs never become notes.
function validateMIDI(bytes) {
  if (bytes.length < 14 || bytes.length > MAX_BYTES || bytes.toString("ascii", 0, 4) !== "MThd" || bytes.readUInt32BE(4) !== 6) throw new Error("Invalid standard MIDI header/size");
  const format = bytes.readUInt16BE(8), tracks = bytes.readUInt16BE(10), division = bytes.readUInt16BE(12);
  if (format > 1 || !tracks || tracks > 128 || (format === 0 && tracks !== 1)) throw new Error("Only synchronous MIDI format 0/1 with 1–128 tracks is supported");
  if (!division || division & 0x8000) throw new Error("MIDI must use PPQN timing; SMPTE timing is unsupported");
  let offset = 14, eventCount = 0;
  for (let track = 0; track < tracks; track++) {
    if (offset + 8 > bytes.length || bytes.toString("ascii", offset, offset + 4) !== "MTrk") throw new Error("Missing MIDI track");
    const end = offset + 8 + bytes.readUInt32BE(offset + 4);
    offset += 8;
    if (end > bytes.length) throw new Error("Truncated MIDI track");
    const read = () => { if (offset >= end) throw new Error("Truncated MIDI event"); return bytes[offset++]; };
    const vlq = () => {
      let value = 0;
      for (let i = 0; i < 4; i++) { const b = read(); value = value * 128 + (b & 127); if (!(b & 128)) return value; }
      throw new Error("Overlong MIDI variable-length number");
    };
    let running = 0, ended = false;
    while (offset < end) {
      if (ended || ++eventCount > MAX_EVENTS) throw new Error("Unexpected events after track end or MIDI event limit exceeded");
      vlq(); let status = read();
      if (status < 128) { if (!running) throw new Error("Missing MIDI running status"); offset--; status = running; }
      if (status < 0xf0) {
        running = status;
        const length = [0xc, 0xd].includes(status >> 4) ? 1 : 2;
        for (let i = 0; i < length; i++) if (read() > 127) throw new Error("Invalid MIDI channel data");
      } else if ([0xff, 0xf0, 0xf7].includes(status)) {
        // Meta events do not replace channel running status in an SMF.
        if (status !== 0xff) running = 0;
        const kind = status === 0xff ? read() : null, length = vlq();
        if (offset + length > end || (status === 0xff && length > 65535)) throw new Error("Invalid MIDI event payload length");
        if (kind === 0x2f) { if (length) throw new Error("Invalid MIDI end-of-track"); ended = true; }
        offset += length;
      } else throw new Error("Unsupported MIDI system status");
    }
    if (!ended) throw new Error("Missing MIDI end-of-track event");
  }
  if (offset !== bytes.length) throw new Error("Unexpected trailing MIDI data");
}

export function parseMIDISequence(source) {
  const bytes = Buffer.isBuffer(source) ? source : Buffer.from(source);
  validateMIDI(bytes);
  let midi;
  try { midi = parseMidi(bytes); } catch (error) { throw new Error(`Invalid MIDI: ${String(error)}`); }
  const events = [], tracks = [];
  for (const [track, data] of midi.tracks.entries()) {
    let tick = 0;
    tracks.push({ index: track, name: (data.find(e => e.type === "trackName")?.text ?? "").replace(/[\x00-\x1f\x7f]/g, "").slice(0, 80), notes: 0 });
    for (const [order, event] of data.entries()) {
      tick += event.deltaTime;
      if (!Number.isSafeInteger(tick) || tick < 0) throw new Error("Invalid MIDI tick position");
      events.push({ ...event, tick, track, order });
    }
  }
  events.sort((a, b) => a.tick - b.tick || a.track - b.track || a.order - b.order);
  const programs = Array(16).fill(0), active = new Map(), notes = [], tempos = [{ tick: 0, time: 0, bpm: 120 }];
  const channelVolumes = Array(16).fill(100), expressions = Array(16).fill(127);
  let mixControllerEvents = 0;
  let lastTick = 0, seconds = 0, micros = 500000, orphanOffs = 0, danglingNotes = 0;
  const ignored = { sustain: 0, pitchBend: 0, controllers: 0, sysex: 0, aftertouch: 0 };
  for (const event of events) {
    seconds += (event.tick - lastTick) / midi.header.ticksPerBeat * micros / 1e6;
    lastTick = event.tick;
    if (!Number.isFinite(seconds) || seconds > MAX_SECONDS) throw new Error("MIDI exceeds the one-hour conversion limit");
    const key = `${event.channel}:${event.noteNumber}`;
    if (event.type === "setTempo") {
      if (!(event.microsecondsPerBeat > 0)) throw new Error("Invalid MIDI tempo");
      micros = event.microsecondsPerBeat;
      const tempo = { tick: event.tick, time: seconds, bpm: 60e6 / micros };
      if (tempos.at(-1).tick === event.tick) tempos[tempos.length - 1] = tempo;
      else if (tempos.at(-1).bpm !== tempo.bpm) tempos.push(tempo);
    } else if (event.type === "programChange") programs[event.channel] = event.programNumber;
    else if (event.type === "noteOn") {
      const note = { track: event.track, channel: event.channel, program: programs[event.channel], midi: event.noteNumber,
        velocity: event.velocity, channelVolume: channelVolumes[event.channel], expression: expressions[event.channel], tick: event.tick, time: seconds, end: null };
      notes.push(note); tracks[event.track].notes++;
      if (!active.has(key)) active.set(key, []);
      active.get(key).push(note);
    } else if (event.type === "noteOff") {
      const note = active.get(key)?.shift();
      if (note) note.end = seconds; else orphanOffs++;
    } else if (event.type === "controller") {
      if (event.controllerType === 7) { channelVolumes[event.channel] = event.value; mixControllerEvents++; }
      else if (event.controllerType === 11) { expressions[event.channel] = event.value; mixControllerEvents++; }
      else if (event.controllerType === 121) { expressions[event.channel] = 127; mixControllerEvents++; }
      else { ignored.controllers++; if (event.controllerType === 64) ignored.sustain++; }
    }
    else if (event.type === "pitchBend" && event.value) ignored.pitchBend++;
    else if (["sysEx", "endSysEx"].includes(event.type)) ignored.sysex++;
    else if (["noteAftertouch", "channelAftertouch"].includes(event.type)) ignored.aftertouch++;
  }
  for (const note of notes) if (note.end === null) { note.end = seconds; danglingNotes++; }
  if (!notes.length) throw new Error("MIDI contains no note-on events");
  return { format: midi.header.format, ppqn: midi.header.ticksPerBeat, tracks, notes, tempos,
    durationSeconds: notes.reduce((max, n) => Math.max(max, n.end), 0), ignored, mixControllerEvents, orphanOffs, danglingNotes };
}

// GM program families approximate the instruments available in Growtopia.
export function midiInstrument(program) {
  if (program >= 32 && program <= 39) return "B";
  if (program === 46) return "L";
  if (program >= 40 && program <= 51) return "V";
  if (program >= 56 && program <= 63) return "T";
  if (program >= 64 && program <= 71) return "S";
  if (program >= 72 && program <= 79) return "F";
  if (program === 24 || program === 25) return "G";
  if (program >= 26 && program <= 31) return "E";
  return "P";
}

function integer(value, min, max, name) {
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(`${name} must be an integer from ${min} to ${max}`);
  return value;
}

export function convertMIDIMusic(source, options = {}) {
  const midi = parseMIDISequence(source);
  const transpose = integer(options.transpose ?? 0, -96, 96, "Transpose");
  const base = integer(options.baseMidi ?? 60, 0, 96, "Base MIDI note");
  if (base % 12) throw new Error("Base MIDI note must be a C (multiple of 12)");
  const pitchPolicy = options.pitchPolicy ?? "fold";
  if (!["fold", "reject"].includes(pitchPolicy)) throw new Error("Pitch policy must be fold or reject");
  if (options.instrument !== undefined && !/^[PBGESFTVL]$/.test(options.instrument)) throw new Error("Invalid Growtopia instrument code");
  const leadChannel = options.leadChannel === undefined ? null : integer(options.leadChannel, 1, 16, "Lead channel");
  if (leadChannel === 10) throw new Error("Percussion cannot be the sheet-music lead");
  const backingPercent = integer(options.backingPercent ?? 25, 0, 100, "Backing percent");
  if (options.backingPercent !== undefined && leadChannel === null) throw new Error("Backing percent requires a lead channel");
  const start = options.start ?? 0;
  if (options.end !== undefined && options.duration !== undefined) throw new Error("Use end or duration, not both");
  const duration = options.end !== undefined ? options.end - start : options.duration ?? Math.max(0, midi.durationSeconds - start);
  if (!Number.isFinite(start) || start < 0 || !Number.isFinite(duration) || duration <= 0 || duration > MAX_SECONDS) throw new Error("Invalid excerpt start/duration in seconds");
  if (options.tracks !== undefined && (!Array.isArray(options.tracks) || !options.tracks.length || options.tracks.some(i => !Number.isInteger(i) || !midi.tracks[i]))) throw new Error("Invalid MIDI track selection");
  if (options.channels !== undefined && (!Array.isArray(options.channels) || !options.channels.length || options.channels.some(i => !Number.isInteger(i) || i < 1 || i > 16))) throw new Error("MIDI channels must be 1–16");
  const selected = midi.notes.filter(n => (!options.tracks || options.tracks.includes(n.track)) && (!options.channels || options.channels.includes(n.channel + 1)) && n.time >= start && n.time < start + duration);
  const notesAlreadySoundingAtStart = midi.notes.filter(n => n.channel !== 9 && (!options.tracks || options.tracks.includes(n.track)) && (!options.channels || options.channels.includes(n.channel + 1)) && n.time < start && n.end > start).length;
  const percussionSkipped = selected.filter(n => n.channel === 9).length;
  const mutedNotes = selected.filter(n => n.channel !== 9 && (!n.channelVolume || !n.expression || (leadChannel !== null && n.channel + 1 !== leadChannel && !backingPercent))).length;
  const notes = selected.filter(n => n.channel !== 9 && n.channelVolume && n.expression && (leadChannel === null || n.channel + 1 === leadChannel || backingPercent));
  if (!notes.length) throw new Error("Selection contains no melodic notes; percussion-only conversion is unsupported");
  if (leadChannel !== null && !notes.some(n => n.channel + 1 === leadChannel)) throw new Error("Selected lead channel has no audible notes in this range");
  const firstTempo = midi.tempos.findLast(t => t.time <= notes[0].time)?.bpm ?? 120;
  const bpm = integer(options.bpm ?? Math.max(20, Math.min(200, Math.round(firstTempo))), 20, 200, "BPM");
  const step = 60 / (bpm * 4), groups = new Map();
  for (const note of notes) {
    const key = `${note.track}:${note.channel}:${note.program}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(note);
  }
  const parts = [], placed = [], errors = [];
  let folded = 0, shifted = 0;
  for (const [key, group] of groups) {
    // One octave shift per part minimizes out-of-range notes and keeps melodic
    // contour. Remaining outliers fold by octaves, with exact counts reported.
    let octave = 0;
    if (pitchPolicy === "fold") {
      let best = Infinity;
      for (let shift = -120; shift <= 120; shift += 12) {
        const score = group.reduce((sum, n) => sum + (n.midi + transpose + shift < base || n.midi + transpose + shift > base + 23 ? 1 : 0), 0) * 1000 + Math.abs(shift);
        if (score < best) { best = score; octave = shift; }
      }
    }
    const lead = group[0].channel + 1 === leadChannel;
    const instrument = lead ? "P" : options.instrument ?? midiInstrument(group[0].program);
    const part = { key, track: group[0].track, channel: group[0].channel + 1, program: group[0].program,
      instrument, octaveShift: octave, notes: group.length, foldedNotes: 0 };
    parts.push(part);
    for (const note of group) {
      let pitch = note.midi + transpose + octave;
      if (pitch < base || pitch > base + 23) {
        if (pitchPolicy === "reject") throw new Error(`MIDI pitch ${note.midi + transpose} outside ${base}–${base + 23}; use --pitch-policy fold or transpose`);
        while (pitch < base) pitch += 12;
        while (pitch > base + 23) pitch -= 12;
        folded++; part.foldedNotes++;
      }
      if (pitch !== note.midi + transpose) shifted++;
      const relative = pitch - base, pc = relative % 12;
      const letter = relative >= 12 ? PITCH_NAMES[pc].toUpperCase() : PITCH_NAMES[pc];
      const token = instrument + letter + (SHARPS.has(pc) ? "#" : "-");
      const column = Math.round((note.time - start) / step);
      errors.push(Math.abs(column * step - (note.time - start)) * 1000);
      // Sample the MIDI mix at note-on; fixed game samples cannot implement
      // subsequent fades. Exact zero stays silent; quiet notes never jump to 25%.
      const gain = note.velocity / 127 * note.channelVolume / 127 * note.expression / 127;
      const scale = leadChannel !== null && !lead ? backingPercent / 100 : 1;
      const volume = lead ? 100 : Math.max(1, Math.round(gain * scale * 20) * 5);
      placed.push({ column, token, volume, lead });
    }
  }
  // Explicit ranges retain their requested end (including silence), while a
  // whole-score import ends with the last selected note. Ranges are half-open.
  const end = options.end !== undefined || options.duration !== undefined ? start + duration : notes.reduce((max, n) => Math.max(max, n.end), 0);
  const columns = placed.reduce((max, n) => Math.max(max, n.column + 1), Math.max(1, Math.ceil((end - start) / step - 1e-8)));
  if (columns > MAX_MUSIC_COLUMNS && !options.split) throw new Error(`Arrangement needs ${columns} columns (${Math.ceil(columns / MAX_MUSIC_COLUMNS)} worlds); use --split or an explicit --start/--duration excerpt`);
  if (columns > MAX_MUSIC_COLUMNS * 100) throw new Error("Arrangement exceeds the 100-world limit");
  const byColumn = new Map(); let duplicates = 0;
  for (const note of placed) {
    if (!byColumn.has(note.column)) byColumn.set(note.column, new Map());
    const chord = byColumn.get(note.column), previous = chord.get(note.token);
    if (previous !== undefined) duplicates++;
    chord.set(note.token, { token: note.token, volume: Math.max(previous?.volume ?? 0, note.volume), lead: note.lead || previous?.lead === true });
  }
  const songs = [];
  for (let first = 0; first < columns; first += MAX_MUSIC_COLUMNS) {
    const width = Math.min(MAX_MUSIC_COLUMNS, columns - first), cells = [];
    for (let column = first; column < first + width; column++) {
      const volumes = new Map(), occupied = new Set();
      // A selected lead uses ordinary piano sheet backgrounds. Colliding lead
      // pitches spill into racks so accidentals never overwrite another note.
      for (const { token, volume, lead } of byColumn.get(column)?.values() ?? []) {
        const pitchRow = "BAGFEDCbagfedc".indexOf(token[1]);
        if (lead && !occupied.has(pitchRow)) {
          cells.push({ column: column - first, row: pitchRow, itemID: token[2] === "#" ? 422 : 420 });
          occupied.add(pitchRow); continue;
        }
        if (!volumes.has(volume)) volumes.set(volume, []);
        volumes.get(volume).push(token);
      }
      let row = 0;
      for (const [volumeRaw, tokens] of [...volumes].sort((a, b) => a[0] - b[0])) {
        tokens.sort();
        for (let n = 0; n < tokens.length; n += 5) {
          while (occupied.has(row)) row++;
          if (row === 14) throw new Error(`Chord at column ${column} needs more than 14 Audio Racks; select fewer tracks`);
          cells.push({ column: column - first, row: row++, itemID: 4632, extra: { notes: tokens.slice(n, n + 5).join(""), volumeRaw } });
        }
      }
    }
    // Native playback trims empty edges. Silent boundary markers preserve rests
    // and part lengths even when a segment has no notes at all.
    for (const column of new Set([0, width - 1])) if (!cells.some(c => c.column === column)) cells.push({ column, row: 13, itemID: 412 });
    const song = { bpm, columns: width, cells };
    songs.push({ ...song, gmsf: encodeMusicGMSF(song), startSeconds: start + first * step, endSeconds: start + (first + width) * step });
  }
  const warnings = ["MIDI note lengths and sustain are represented by one-shot game samples; notes are not held or retriggered.",
    "GM instruments are approximated by game timbres; velocity × channel volume × expression is sampled at note-on and rounded to 5% rack-volume steps (minimum 1% for audible notes)."];
  if (leadChannel !== null) warnings.push(`Channel ${leadChannel} uses fixed-volume piano sheet notes; accompaniment is scaled to ${backingPercent}% of its MIDI mix.`);
  if (mutedNotes) warnings.push(`${mutedNotes} muted melodic note-ons omitted; MIDI volume/expression zero remains silent.`);
  if (percussionSkipped) warnings.push(`${percussionSkipped} percussion note-ons omitted (GM channel 10 has no exact game drum mapping).`);
  if (notesAlreadySoundingAtStart) warnings.push(`${notesAlreadySoundingAtStart} notes already sounding at the range start are not retriggered; selection includes note onsets only.`);
  if (shifted) warnings.push(`${shifted} notes moved by octaves; ${folded} outliers folded beyond the per-part shift.`);
  if (duplicates) warnings.push(`${duplicates} same-instrument/pitch onsets merged after timing/pitch quantization.`);
  if (midi.tempos.length > 1) warnings.push("Tempo changes flattened onto a fixed real-time grid; onset times are quantized, not played at a single source tempo.");
  if (midi.ignored.controllers || midi.ignored.pitchBend || midi.ignored.sysex || midi.ignored.aftertouch) warnings.push("Other controller automation, pitch bend, aftertouch and SysEx are not reproduced; counts are in the report.");
  if (midi.danglingNotes || midi.orphanOffs) warnings.push("Unmatched note events found; dangling notes end at the sequence end. See report counts.");
  if (songs.length > 1) warnings.push("Parts are separate looping worlds; world-to-world playback is not automatic or seamless.");
  return { songs, report: { schema: 1, format: midi.format, ppqn: midi.ppqn, tracks: midi.tracks, tempos: midi.tempos,
    sourceDurationSeconds: midi.durationSeconds, sourceNotes: midi.notes.length, selectedNotes: notes.length,
    percussionSkipped, mutedNotes, mixControllerEvents: midi.mixControllerEvents, leadChannel, backingPercent: leadChannel === null ? null : backingPercent,
    sheetNotes: songs.reduce((sum, song) => sum + song.cells.filter(c => c.itemID === 420 || c.itemID === 422).length, 0),
    notesAlreadySoundingAtStart, excludedNotes: midi.notes.length - selected.length, bpm, stepSeconds: step, columns,
    worldCount: songs.length, startSeconds: start, requestedDurationSeconds: duration, pitchBaseMidi: base, transpose, pitchPolicy,
    parts, shiftedNotes: shifted, foldedNotes: folded, mergedNotes: duplicates, emittedNotes: notes.length - duplicates,
    maxTimingErrorMs: errors.reduce((max, n) => Math.max(max, n), 0), meanTimingErrorMs: errors.reduce((sum, n) => sum + n, 0) / errors.length,
    ignoredEvents: midi.ignored, orphanNoteOffs: midi.orphanOffs, danglingNotes: midi.danglingNotes, warnings } };
}
