import { writeMidi } from "midi-file";

// Small adapter for public, single-key TheoryTab scores. This is a melody plus
// newly arranged quarter-note root bass, not Hookpad's rendered band/export.
export function theoryTabToMIDI(bytes) {
  if (bytes.length > 4_000_000) throw new Error("TheoryTab score is too large");
  const response = JSON.parse(Buffer.from(bytes).toString("utf8"));
  const score = JSON.parse(response.jsonData);
  const fail = () => { throw new Error("Unsupported TheoryTab score: expected one unswung key/tempo and simple diatonic notes/chords"); };
  const tonics = { C: 0, "C#": 1, Db: 1, D: 2, "D#": 3, Eb: 3, E: 4, F: 5, "F#": 6, Gb: 6, G: 7, "G#": 8, Ab: 8, A: 9, "A#": 10, Bb: 10, B: 11 };
  if (score.keys?.length !== 1 || score.tempos?.length !== 1 || score.meters?.length !== 1) fail();
  const key = score.keys[0], tempo = score.tempos[0], meter = score.meters[0];
  const scale = key.scale === "minor" ? [0, 2, 3, 5, 7, 8, 10] : key.scale === "major" ? [0, 2, 4, 5, 7, 9, 11] : null;
  if (!scale || !Object.hasOwn(tonics, key.tonic) || key.beat !== 1 || tempo.beat !== 1 || tempo.swingFactor !== 0 ||
      !Number.isFinite(tempo.bpm) || tempo.bpm < 20 || tempo.bpm > 200 || meter.beat !== 1 || meter.beatUnit !== 1 || meter.numBeats !== 4 ||
      !Number.isInteger(score.endBeat) || score.endBeat <= 1 || score.endBeat > 10001 ||
      !Array.isArray(score.notes) || !Array.isArray(score.chords) || score.notes.length + score.chords.length > 20000) fail();
  const ppqn = 480, endTick = (score.endBeat - 1) * ppqn;
  const degree = value => { if (!/^[1-7]$/.test(String(value))) fail(); return scale[Number(value) - 1]; };
  const bounds = event => {
    if (!Number.isFinite(event.beat) || !Number.isFinite(event.duration) || event.beat < 1 || event.duration <= 0 || event.beat + event.duration > score.endBeat + 1e-8) fail();
    const start = Math.round((event.beat - 1) * ppqn), end = Math.round((event.beat - 1 + event.duration) * ppqn);
    if (end <= start) fail();
    return [start, end];
  };
  const lead = [{ tick: 0, type: "programChange", channel: 3, programNumber: 0 }];
  const bass = [{ tick: 0, type: "programChange", channel: 1, programNumber: 33 }];
  function note(track, channel, pitch, start, end, velocity) {
    if (!Number.isInteger(pitch) || pitch < 0 || pitch > 127) fail();
    track.push({ tick: start, type: "noteOn", channel, noteNumber: pitch, velocity },
      { tick: end, type: "noteOff", channel, noteNumber: pitch, velocity: 0 });
  }
  for (const event of score.notes) {
    const [start, end] = bounds(event);
    if (event.isRest) continue;
    if (!Number.isInteger(event.octave) || Math.abs(event.octave) > 5) fail();
    note(lead, 3, 60 + tonics[key.tonic] + degree(event.sd) + event.octave * 12, start, end, 100);
  }
  for (const chord of score.chords) {
    const [start, end] = bounds(chord);
    if (chord.isRest) continue;
    if (chord.applied || chord.borrowed || chord.alternate || chord.inversion || chord.pedal != null ||
        ["adds", "omits", "alterations", "suspensions", "substitutions"].some(k => chord[k]?.length)) fail();
    const pitch = 24 + tonics[key.tonic] + degree(chord.root);
    for (let tick = start; tick < end; tick += ppqn) note(bass, 1, pitch, tick, Math.min(end, tick + ppqn / 2), 100);
  }
  function track(events) {
    events.push({ tick: endTick, meta: true, type: "endOfTrack" });
    events.sort((a, b) => a.tick - b.tick || Number(b.type === "noteOff") - Number(a.type === "noteOff"));
    let last = 0;
    return events.map(({ tick, ...event }) => { const deltaTime = tick - last; last = tick; return { ...event, deltaTime }; });
  }
  return Buffer.from(writeMidi({ header: { format: 1, ticksPerBeat: ppqn }, tracks: [
    track([{ tick: 0, meta: true, type: "setTempo", microsecondsPerBeat: Math.round(60e6 / tempo.bpm) }]),
    track(lead), track(bass),
  ] }));
}
