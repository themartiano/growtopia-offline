import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { writeMidi } from "midi-file";
import { parseMIDISequence, convertMIDIMusic } from "../src/midi-music-import.mjs";
import { parseMusicFile, encodeMusicGMSF, convertMusicWorld } from "../src/music-world-import.mjs";
import { decodeItemCatalog, buildItemLookup } from "../src/item-catalog.mjs";
import { LocalWorld } from "../src/local-sandbox.mjs";

const itemLookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items);
function midi(tracks, options = {}) {
  return Buffer.from(writeMidi({ header: { format: tracks.length === 1 ? 0 : 1, ticksPerBeat: 480 }, tracks: tracks.map(events => {
    let previous = 0;
    return events.map(({ tick = 0, ...event }) => { const deltaTime = tick - previous; previous = tick; return { deltaTime, ...event }; });
  }) }, options));
}
const on = (tick, noteNumber = 60, channel = 0, velocity = 127) => ({ tick, type: "noteOn", channel, noteNumber, velocity });
const off = (tick, noteNumber = 60, channel = 0) => ({ tick, type: "noteOff", channel, noteNumber, velocity: 0 });
const end = tick => ({ tick, type: "endOfTrack" });
const tempo = (tick, microsecondsPerBeat) => ({ tick, type: "setTempo", microsecondsPerBeat });
const tokens = song => parseMusicFile(song.gmsf).cells.filter(c => c.itemID === 4632).flatMap(c => c.extra.notes.match(/.{3}/g));

test("SMF 0 running status, zero-velocity note-offs and overlapping same pitches pair correctly", () => {
  const bytes = midi([[on(0), on(120), off(240), off(480), end(480)]], { running: true, useByte9ForNoteOff: true });
  const parsed = parseMIDISequence(bytes);
  assert.equal(parsed.notes.length, 2);
  assert.deepEqual(parsed.notes.map(n => [n.time, n.end]), [[0, 0.25], [0.125, 0.5]]);
  assert.equal(parsed.danglingNotes, 0); assert.equal(parsed.orphanOffs, 0);
});

test("tempo map drives real-time onset positions across format-1 tracks", () => {
  const bytes = midi([[tempo(0, 500000), tempo(480, 1000000), end(1440)],
    [on(0), off(120), on(480, 62), off(600, 62), on(960, 64), off(1440, 64), end(1440)]]);
  const parsed = parseMIDISequence(bytes);
  assert.deepEqual(parsed.notes.map(n => n.time), [0, 0.5, 1.5]);
  const converted = convertMIDIMusic(bytes, { bpm: 120 });
  assert.deepEqual(converted.songs[0].cells.filter(c => c.itemID === 4632).map(c => c.column), [0, 4, 12]);
  assert.equal(converted.report.columns, 20);
  assert.equal(converted.report.maxTimingErrorMs, 0);
  assert.match(converted.report.warnings.join(" "), /Tempo changes flattened/);
});

test("sharp pitches, simultaneous instruments and velocity survive GMSF and world round-trip", () => {
  const events = [{ tick: 0, type: "programChange", channel: 1, programNumber: 32 }, on(0), on(0, 61), on(0, 83), on(0, 60, 1, 64),
    off(480), off(480, 61), off(480, 83), off(480, 60, 1), end(480)];
  const { songs, report } = convertMIDIMusic(midi([events]), { pitchPolicy: "reject" });
  assert.deepEqual(tokens(songs[0]).sort(), ["Bc-", "PB-", "Pc#", "Pc-"].sort());
  assert.equal(report.emittedNotes, 4);
  assert.deepEqual(songs[0].cells.filter(c => c.extra).map(c => c.extra.volumeRaw).sort((a, b) => a - b), [40, 80]);
  const parsed = parseMusicFile(songs[0].gmsf);
  assert.deepEqual(parseMusicFile(encodeMusicGMSF(parsed)), parsed);
  const { world } = convertMusicWorld(songs[0].gmsf, { name: "MIDICHORD", itemLookup, ownerUserID: 7 });
  assert.ok(world.serialize().equals(LocalWorld.fromJSON(world.toJSON(), { itemLookup }).serialize()));
  assert.equal(world.tileAt(4, 56).extra.ownerUserID, 7);
});

test("range selection is half-open, resets time, preserves edge rests and supports channels", () => {
  const bytes = midi([[on(0), off(960), on(960, 62), off(1200, 62), on(1440, 64), off(1920, 64), end(1920)]]);
  const result = convertMIDIMusic(bytes, { start: 0.75, end: 1.5 });
  assert.equal(result.report.selectedNotes, 1);
  assert.equal(result.report.columns, 6);
  assert.deepEqual(result.songs[0].cells.filter(c => c.extra).map(c => c.column), [2]);
  assert.deepEqual(result.songs[0].cells.filter(c => c.itemID === 412).map(c => c.column), [0, 5]);
  assert.equal(result.songs[0].startSeconds, 0.75); assert.equal(result.songs[0].endSeconds, 1.5);
  assert.throws(() => convertMIDIMusic(bytes, { start: 2, end: 1 }), /Invalid excerpt/);
  assert.throws(() => convertMIDIMusic(bytes, { end: 1, duration: 1 }), /not both/);
  assert.throws(() => convertMIDIMusic(bytes, { channels: [2] }), /no melodic/);
  assert.throws(() => convertMIDIMusic(bytes, { tracks: [2] }), /track selection/);
});

test("octave fitting and merged onsets are counted; strict range rejects loss", () => {
  const bytes = midi([[on(0, 36), on(0, 48), on(0, 96), off(480, 36), off(480, 48), off(480, 96), end(480)]]);
  const result = convertMIDIMusic(bytes);
  assert.equal(result.report.shiftedNotes, 3); assert.ok(result.report.foldedNotes > 0);
  assert.equal(result.report.emittedNotes + result.report.mergedNotes, 3);
  assert.throws(() => convertMIDIMusic(bytes, { pitchPolicy: "reject" }), /outside/);
  const middle = midi([[on(0, 48), off(480, 48), end(480)]]);
  assert.deepEqual(tokens(convertMIDIMusic(middle, { transpose: 12, pitchPolicy: "reject" }).songs[0]), ["Pc-"]);
});

test("MIDI channel mute and expression affect only later note-ons, including state before an excerpt", () => {
  const cc = (tick, controllerType, value) => ({ tick, type: "controller", channel: 0, controllerType, value });
  const bytes = midi([[cc(0, 7, 0), on(0), off(120), cc(120, 7, 127), cc(120, 11, 0),
    on(240, 62), off(360, 62), cc(360, 11, 64), on(480, 64), off(600, 64),
    cc(600, 11, 127), on(720, 65, 0, 1), off(840, 65), end(960)]]);
  const parsed = parseMIDISequence(bytes);
  assert.deepEqual(parsed.notes.map(n => [n.channelVolume, n.expression]), [[0,127], [127,0], [127,64], [127,127]]);
  const result = convertMIDIMusic(bytes);
  assert.equal(result.report.mutedNotes, 2); assert.equal(result.report.selectedNotes, 2);
  assert.equal(result.report.mixControllerEvents, 5); assert.equal(result.report.ignoredEvents.controllers, 0);
  assert.deepEqual(result.songs[0].cells.filter(c => c.extra).map(c => c.extra.volumeRaw), [50, 1]);
  const excerpt = convertMIDIMusic(bytes, { start: 0.4, end: 0.9 });
  assert.equal(excerpt.songs[0].cells.find(c => c.extra).extra.volumeRaw, 50);
});

test("lead uses piano sheets; backing stays quiet and colliding lead accidentals spill into a rack", () => {
  const bytes = midi([[{ tick:0, type:"programChange", channel:1, programNumber:32 }, on(0,60), on(0,61), on(0,60,1),
    off(480,60),off(480,61),off(480,60,1),end(480)]]);
  const result = convertMIDIMusic(bytes, { leadChannel: 1, backingPercent: 25 });
  const cells = result.songs[0].cells;
  assert.equal(result.report.sheetNotes, 1);
  assert.ok(cells.some(c => c.itemID === 420 && c.row === 13));
  assert.ok(cells.some(c => c.extra?.notes === "Pc#" && c.extra.volumeRaw === 100));
  assert.ok(cells.some(c => c.extra?.notes === "Bc-" && c.extra.volumeRaw === 20));
  assert.equal(new Set(cells.map(c => `${c.column}:${c.row}`)).size, cells.length);
  assert.equal(convertMIDIMusic(bytes, { leadChannel:1, backingPercent:0 }).report.mutedNotes,1);
  for(const options of [{leadChannel:10},{leadChannel:17},{leadChannel:3},{backingPercent:20},{leadChannel:1,backingPercent:101}]) assert.throws(()=>convertMIDIMusic(bytes,options));
});

test("longer Burn preset includes the chorus with unfolded piano melody and low-volume bass racks", { skip: !existsSync(new URL("../runtime/midi-sources/burn-demo.mid",import.meta.url)) }, () => {
  const preset=JSON.parse(readFileSync(new URL("../src/midi-test-sources.json",import.meta.url)))[0];
  const bytes=readFileSync(new URL("../runtime/midi-sources/burn-demo.mid",import.meta.url));
  const full=convertMIDIMusic(bytes,{split:true});
  assert.ok(full.report.mutedNotes >= 161, "silent channel 16 is not promoted into audible notes");
  assert.ok(!full.report.parts.some(p=>p.channel===16));
  const {songs,report}=convertMIDIMusic(bytes,preset.options);
  assert.equal(report.columns,385); assert.equal(report.sheetNotes,88); assert.equal(report.foldedNotes,0);
  assert.equal(report.bpm,173); assert.ok(songs[0].endSeconds-songs[0].startSeconds>33);
  const world=convertMusicWorld(songs[0].gmsf,{name:"MIDIBURN",itemLookup}).world;
  assert.deepEqual(world.tileAt(4,56).extra.accessIDs,[-173]);
  const racks=songs[0].cells.filter(c=>c.extra);
  assert.equal(racks.length,70);
  for(const rack of racks) {assert.ok(rack.extra.volumeRaw<=20);assert.match(rack.extra.notes,/^(?:B[A-Ga-g][#b-])+$/);}
});

test("long songs require explicit split and keep boundary notes and silent parts", () => {
  const bytes = midi([[on(0), off(120), on(96000, 62), off(96120, 62), end(96120)]]);
  assert.throws(() => convertMIDIMusic(bytes), /--split/);
  const { songs, report } = convertMIDIMusic(bytes, { split: true });
  assert.deepEqual(songs.map(s => s.columns), [400, 400, 1]);
  assert.equal(report.emittedNotes, 2);
  assert.deepEqual(tokens(songs[0]), ["Pc-"]); assert.deepEqual(tokens(songs[1]), []); assert.deepEqual(tokens(songs[2]), ["Pd-"]);
  assert.equal(songs[1].cells.length, 2);
});

test("percussion and unsupported expression are reported, and rack overflow fails explicitly", () => {
  const bytes = midi([[on(0), on(0, 36, 9), { tick: 0, type: "controller", channel: 0, controllerType: 64, value: 127 },
    { tick: 0, type: "pitchBend", channel: 0, value: 100 }, off(480), off(480, 36, 9), end(480)]]);
  const r = convertMIDIMusic(bytes).report;
  assert.equal(r.percussionSkipped, 1); assert.equal(r.ignoredEvents.sustain, 1); assert.equal(r.ignoredEvents.pitchBend, 1);
  const events = [], programs = [0, 32, 24, 26];
  for (let ch = 0; ch < 4; ch++) {
    events.push({ tick: 0, type: "programChange", channel: ch, programNumber: programs[ch] });
    for (let pitch = 60; pitch <= 83; pitch++) events.push(on(0, pitch, ch));
  }
  for (let ch = 0; ch < 4; ch++) for (let pitch = 60; pitch <= 83; pitch++) events.push(off(480, pitch, ch));
  events.push(end(480));
  assert.throws(() => convertMIDIMusic(midi([events])), /more than 14 Audio Racks/);
});

test("malformed headers, chunks, unsupported timing and invalid options fail before conversion", () => {
  const bytes = midi([[on(0), off(480), end(480)]]);
  for (const source of [Buffer.alloc(0), Buffer.from("not midi"), bytes.subarray(0, 12), bytes.subarray(0, -1), Buffer.concat([bytes, Buffer.from([0])])]) assert.throws(() => parseMIDISequence(source));
  for (const [offset, value] of [[9, 2], [12, 128], [13, 0], [10, 1], [18, 127]]) {
    const invalid = Buffer.from(bytes); invalid[offset] = value;
    if (offset === 13) invalid[12] = 0;
    assert.throws(() => parseMIDISequence(invalid), `offset ${offset}`);
  }
  const truncated = bytes.subarray(0, 24); truncated.writeUInt32BE(2, 18);
  assert.throws(() => parseMIDISequence(truncated), /Truncated/);
  for (const options of [{ bpm: 201 }, { bpm: NaN }, { baseMidi: 61 }, { transpose: 0.5 }, { pitchPolicy: "clip" }, { instrument: "X" }, { channels: [0] }]) assert.throws(() => convertMIDIMusic(bytes, options));
});

for (const fixture of JSON.parse(readFileSync(new URL("../src/midi-test-sources.json", import.meta.url)))) {
  const path = new URL(`../runtime/midi-sources/${fixture.file}`, import.meta.url);
  test(`${fixture.title}: complete file and selected range survive conversion`, { skip: !existsSync(path) }, () => {
    const bytes = readFileSync(path);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), fixture.sha256);
    for (const options of [{ split: true }, fixture.options]) {
      const { songs, report } = convertMIDIMusic(bytes, options);
      let count = 0;
      for (const song of songs) {
        count += tokens(song).length + song.cells.filter(c => [420, 422].includes(c.itemID)).length;
        assert.ok(song.columns <= 400);
        const { world } = convertMusicWorld(song.gmsf, { name: fixture.name, itemLookup });
        assert.ok(world.serialize().equals(LocalWorld.fromJSON(world.toJSON(), { itemLookup }).serialize()));
      }
      assert.equal(count, report.emittedNotes);
      assert.equal(report.selectedNotes, report.emittedNotes + report.mergedNotes);
      assert.ok(report.maxTimingErrorMs <= report.stepSeconds * 500 + 1e-7);
    }
    if (["MIDISTRANGERS", "MIDISTARBOY", "MIDISORRY"].includes(fixture.name)) {
      const { songs, report } = convertMIDIMusic(bytes, fixture.options);
      const expected = { MIDISTRANGERS: [170, 256, 66, 0], MIDISTARBOY: [93, 384, 192, 2], MIDISORRY: [100, 256, 83, 0] }[fixture.name];
      assert.deepEqual([report.bpm, report.columns, report.sheetNotes, report.foldedNotes], expected);
      assert.equal(songs.length, 1);
      assert.ok(songs[0].endSeconds - songs[0].startSeconds > 22);
      for (const rack of songs[0].cells.filter(c => c.extra)) assert.ok(rack.extra.volumeRaw <= 20);
      const { world } = convertMusicWorld(songs[0].gmsf, { name: fixture.name, itemLookup, ownerUserID: 2 });
      assert.deepEqual(world.tileAt(4, 56).extra.accessIDs, [-expected[0]]);
      assert.equal(world.tileAt(4, 56).extra.ownerUserID, 2);
    }
  });
}
