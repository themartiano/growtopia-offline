import test from "node:test";
import assert from "node:assert/strict";
import { theoryTabToMIDI } from "../src/theorytab-midi.mjs";
import { parseMIDISequence } from "../src/midi-music-import.mjs";

// Original short fixture; no downloaded song notation is kept in Git.
function score() {
  return {
    keys: [{ beat: 1, tonic: "B", scale: "minor" }],
    tempos: [{ beat: 1, bpm: 170, swingFactor: 0 }],
    meters: [{ beat: 1, beatUnit: 1, numBeats: 4 }], endBeat: 5,
    notes: [
      { beat: 1, duration: 0.5, sd: "1", octave: 0 },
      { beat: 1.5, duration: 0.5, isRest: true },
      { beat: 2, duration: 1, sd: "7", octave: -2 },
      { beat: 3, duration: 2, sd: "3", octave: -1 },
    ],
    chords: [{ beat: 1, duration: 4, root: 1 }],
  };
}
const encode = s => Buffer.from(JSON.stringify({ jsonData: JSON.stringify(s) }));

test("public score adapter preserves melody pitches, rests, tempo and ending, with a quiet-mix-ready bass channel", () => {
  const bytes = theoryTabToMIDI(encode(score()));
  assert.deepEqual(bytes, theoryTabToMIDI(encode(score())));
  const sequence = parseMIDISequence(bytes);
  const lead = sequence.notes.filter(n => n.channel === 3), bass = sequence.notes.filter(n => n.channel === 1);
  assert.deepEqual(lead.map(n => n.midi), [71, 57, 62]);
  assert.deepEqual(lead.map(n => n.tick), [0, 480, 960]);
  assert.deepEqual(bass.map(n => [n.tick, n.midi, n.program]), [[0, 35, 33], [480, 35, 33], [960, 35, 33], [1440, 35, 33]]);
  assert.ok(Math.abs(sequence.durationSeconds - 4 * 60 / 170) < 0.00001);
  assert.equal(sequence.orphanOffs, 0); assert.equal(sequence.danglingNotes, 0);
});

test("adapter rejects notation it cannot faithfully interpret instead of guessing pitches/timing", () => {
  for (const modify of [
    s => s.keys.push({ ...s.keys[0], beat: 3 }),
    s => s.keys[0].scale = "dorian",
    s => s.tempos[0].swingFactor = 0.2,
    s => s.notes[0].sd = "b3",
    s => s.notes[0].octave = 9,
    s => s.notes[0].duration = 0,
    s => s.notes[0].beat = -1,
    s => s.chords[0].borrowed = "major",
    s => s.chords[0].inversion = 1,
    s => s.chords[0].duration = 20,
    s => s.endBeat = 10002,
  ]) { const value = score(); modify(value); assert.throws(() => theoryTabToMIDI(encode(value)), /Unsupported TheoryTab/); }
});
