// node scripts/audition-modular-genres.js [output directory] [name or subgenre substring]
// Each 4-second slot has a held note or repeated strikes, then room for the tail.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MODULAR_PRESETS, modular_init, modular_midi, modular_render, modular_set_patch,
  modular_transport } from '../src/dsp/modular.js';
import { integratedLoudness } from '../src/lib/loudness.js';
import { encodeWav } from '../src/lib/audiofile.js';

const [, , dir = '.cache/modular-genres', query = ''] = process.argv;
const presets = MODULAR_PRESETS.filter(p => p.source === 'Modular Synth'
  && (p.name + ' ' + p.tags).toLowerCase().includes(query.toLowerCase()));
if (!presets.length) throw Error('No matching presets');
mkdirSync(dir, { recursive: true });
const rate = 44100, length = rate * 4;
const left = new Float32Array(length * presets.length), right = new Float32Array(left.length);
const rows = [];
for (const [index, preset] of presets.entries()) {
  const state = {};
  modular_init(state, rate);
  const patch = preset.patch();
  modular_set_patch(state, patch);
  modular_transport(state, 128, true, 0);
  const name = preset.name.split(' - ').at(-1);
  const low = /Bass|Reese|Sub\b|Growl|Hoover|Roller/.test(name);
  const sustained = /Pad|Drone|Wash|Choir|Strings|Texture/.test(name);
  const held = sustained || patch.nodes.some(n => n.type === 'gatedClock');
  const notes = sustained || /Keys|Organ|Brass|Chord|Stab/.test(name) ? [55, 62, 70] : [low ? 40 : 64];
  const l = left.subarray(index * length, (index + 1) * length);
  const r = right.subarray(index * length, (index + 1) * length);
  let peak = 0;
  for (let i = 0; i < length; i++) {
    const start = i === 0 || (!held && (i === rate / 2 || i === rate));
    const end = held ? i === rate * 2.5 : i === rate / 4 || i === rate * 0.75 || i === rate * 2;
    if (start || end) for (const key of notes) modular_midi(state, start ? 0x90 : 0x80, key, start ? 105 : 0);
    modular_render(state);
    peak = Math.max(peak, Math.abs(state.out_l), Math.abs(state.out_r));
    const fade = Math.min(1, (length - i) / (rate * 0.1));
    l[i] = state.out_l * fade;
    r[i] = state.out_r * fade;
  }
  const lufs = integratedLoudness(l, r, rate);
  if (!Number.isFinite(lufs + peak)) throw Error(preset.name);
  const gain = Math.min(0.92 / peak, 10 ** ((-20 - lufs) / 20));
  const row = { seconds: index * 4, name: preset.name, notes, peak, lufs, gain };
  rows.push(row);
  console.log(row.seconds, row.name, peak.toFixed(3), lufs.toFixed(1));
  writeFileSync(join(dir, 'raw-' + index + '.wav'), encodeWav(l, r, rate));
  for (let i = 0; i < length; i++) { l[i] *= gain; r[i] *= gain; }
}
writeFileSync(join(dir, 'index.json'), JSON.stringify(rows, null, 2));
writeFileSync(join(dir, 'matched.wav'), encodeWav(left, right, rate));
