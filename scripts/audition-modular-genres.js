// node scripts/audition-modular-genres.js [output directory] [name or subgenre substring]
// Each 4-second slot has a held note or repeated strikes, then room for the tail.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MODULAR_PRESETS, modular_init, modular_midi, modular_render, modular_set_patch,
  modular_transport } from '../src/dsp/modular.js';
import { integratedLoudness } from '../src/lib/loudness.js';
import { encodeWav } from '../src/lib/audiofile.js';

const [, , dir = '.cache/modular-genres', query = ''] = process.argv;
const presets = MODULAR_PRESETS.filter(p => ['Modular Synth', 'Modular Drums', 'Modular Ensemble', 'Modular FX', 'Motion Synth', 'Traditional', 'Acoustic Models'].includes(p.source)
  && [p.name, p.category, p.subgenre, p.tags, p.source].join(' ').toLowerCase().includes(query.toLowerCase()));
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
  const bpm = preset.bpm ?? 128;
  modular_transport(state, bpm, true, 0);
  const name = preset.name.split(' - ').at(-1);
  const low = preset.role === 'Bass' || /Bass|Reese|Sub\b|Growl|Hoover|Roller/.test(name);
  const sustained = preset.role === 'Pad' || /Pad|Drone|Wash|Choir|Strings|Texture/.test(name);
  const fx = preset.source === 'Modular FX';
  const held = fx || sustained || patch.nodes.some(n => n.type === 'gatedClock' || n.type === 'mseg');
  const kit = preset.category === 'Drum Kits';
  const notes = fx ? [60] : preset.source === 'Modular Ensemble' ? [55] : kit ? [36, 38, 39, 42, 46, 48, 55] : preset.source === 'Modular Drums' ? [36]
    : sustained || ['Keys', 'Chord'].includes(preset.role) || /Keys|Organ|Brass|Chord|Stab/.test(name) ? [55, 62, 70] : [low ? 40 : 64];
  const release = preset.bpm ? Math.round(rate * 240 / bpm) : rate * 2.5;
  const l = left.subarray(index * length, (index + 1) * length);
  const r = right.subarray(index * length, (index + 1) * length);
  let peak = 0;
  for (let i = 0; i < length; i++) {
    const start = i === 0 || (!held && (i === rate / 2 || i === rate));
    const end = held ? i === release : i === rate / 4 || i === rate * 0.75 || i === rate * 2;
    if (kit) {
      const key = notes[Math.floor(2 * i / rate)];
      if (key && i % (rate / 4) === 0) modular_midi(state, i % (rate / 2) ? 0x80 : 0x90, key, 105);
    } else if (start || end) {
      const velocity = preset.category === 'Drum Hits' && i === rate / 2 ? 65 : 105;
      for (const key of notes) modular_midi(state, start ? 0x90 : 0x80, key, start ? velocity : 0);
    }
    modular_render(state);
    peak = Math.max(peak, Math.abs(state.out_l), Math.abs(state.out_r));
    const fade = Math.min(1, (length - i) / (rate * 0.1));
    l[i] = state.out_l * fade;
    r[i] = state.out_r * fade;
  }
  const lufs = integratedLoudness(l, r, rate);
  if (!Number.isFinite(lufs + peak)) throw Error(preset.name);
  const gain = Math.min(0.92 / peak, 10 ** ((-20 - lufs) / 20));
  const row = { seconds: index * 4, name: preset.name, notes, bpm, peak, lufs, gain };
  rows.push(row);
  console.log(row.seconds, row.name, peak.toFixed(3), lufs.toFixed(1));
  writeFileSync(join(dir, 'raw-' + index + '.wav'), encodeWav(l, r, rate));
  for (let i = 0; i < length; i++) { l[i] *= gain; r[i] *= gain; }
}
writeFileSync(join(dir, 'index.json'), JSON.stringify(rows, null, 2));
writeFileSync(join(dir, 'matched.wav'), encodeWav(left, right, rate));
