// The Web and native Modular engines are separate sample loops over one catalog.
// Render the same patches and notes through both and require the same audio.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MODULAR_PRESETS, MODULAR_TYPES, modular_init, modular_midi, modular_render, modular_set_patch, modular_transport } from '../src/dsp/modular.js';

const win = process.platform === 'win32';
const tool = join(import.meta.dirname, '..', '.cache', 'clap-build', win ? 'Release' : '', win ? 'modular_render.exe' : 'modular_render');
const rate = 48000;
const notes = [
  { key: 48, velocity: 100, on: 0, off: 9000 },
  { key: 55, velocity: 64, on: 3000, off: 14000 },
  { key: 79, velocity: 127, on: 6000, off: 7000 },
];
const samples = 24000;

function renderWeb(patch, right = false, midi = [], transport = [], list = notes) {
  const s = {};
  modular_init(s, rate);
  modular_set_patch(s, patch);
  const out = new Float32Array(samples);
  for (let n = 0; n < samples; n++) {
    for (const note of list) {
      if (note.on === n) modular_midi(s, 0x90, note.key, note.velocity);
      if (note.off === n) modular_midi(s, 0x80, note.key, 0);
    }
    for (const t of transport) if (t.at === n) modular_transport(s, t.bpm, t.playing, t.beat);
    for (const event of midi) if (event.at === n) modular_midi(s, ...event.data);
    modular_render(s);
    out[n] = right ? s.out_r : s.out_l;
  }
  return out;
}

function renderNative(patch, dir, right = false, midi = [], expressions = [], transport = [], list = notes) {
  const spec = join(dir, 'spec.json'), out = join(dir, 'out.f32');
  writeFileSync(spec, JSON.stringify({ rate, samples, patch, notes: list, right, midi, expressions, transport }));
  execFileSync(tool, [spec, out]);
  const bytes = readFileSync(out);
  return new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4);
}

const voice = (extra, cables) => ({
  nodes: [{ id: 'note', type: 'midi' }, { id: 'out', type: 'output' }, ...extra],
  cables,
});
const PATCHES = {
  'wavetable sync, FM, and phase modulation': voice([
    { id: 'sync', type: 'vco', params: { wave: 0, octave: -1 } },
    { id: 'table', type: 'wavetable', params: { bank: 1, position: 0.67, octave: 1, phase: 0.15 } },
  ], [
    { from: 'note', port: 'pitch', to: 'sync', input: 'pitch' },
    { from: 'note', port: 'pitch', to: 'table', input: 'pitch' },
    { from: 'sync', port: 'sync', to: 'table', input: 'sync' },
    { from: 'sync', port: 'out', to: 'table', input: 'fm' },
    { from: 'sync', port: 'out', to: 'table', input: 'pm' },
    { from: 'table', port: 'out', to: 'out', input: 'audio' },
  ]),
  'Body Resonance with modulated size and isolated wet signal': voice([
    { id: 'noise', type: 'noise' },
    { id: 'body', type: 'body', params: { model: 2, tone: 0.25, mix: 0.2 } },
    { id: 'lfo', type: 'lfo', params: { rate: 4 } },
    { id: 'size', type: 'cv', params: { scale: 0.6, offset: 1.2 } },
  ], [
    { from: 'lfo', port: 'out', to: 'size', input: 'in' },
    { from: 'size', port: 'out', to: 'body', input: 'param:size' },
    { from: 'noise', port: 'out', to: 'body', input: 'in' },
    { from: 'body', port: 'out', to: 'out', input: 'audio' },
    { from: 'body', port: 'wet', to: 'out', input: 'right' },
  ]),
  'looping function generator and end-of-cycle pulse': voice([
    { id: 'fn', type: 'functionGen', params: { rise: 0.003, fall: 0.01, curve: 0.3, loop: 1 } },
    { id: 'sum', type: 'mix' },
  ], [
    { from: 'fn', port: 'out', to: 'sum', input: 'a' },
    { from: 'fn', port: 'eoc', to: 'sum', input: 'b' },
    { from: 'sum', port: 'out', to: 'out', input: 'audio' },
  ]),
  'wavefolder and soft clip': voice([
    { id: 'osc', type: 'vco', params: { wave: 0 } },
    { id: 'fold', type: 'wavefolder', params: { drive: 8, bias: 0.2 } },
    { id: 'shape', type: 'wavefolder', params: { drive: 3, shape: 1, mix: 0.6 } },
  ], [
    { from: 'note', port: 'pitch', to: 'osc', input: 'pitch' },
    { from: 'osc', port: 'out', to: 'fold', input: 'in' },
    { from: 'fold', port: 'out', to: 'shape', input: 'in' },
    { from: 'shape', port: 'out', to: 'out', input: 'audio' },
  ]),
  'autonomous stereo clock division, probability, and quantized steps': {
    nodes: [
      { id: 'clock', type: 'clock', params: { bpm: 300, pulses: 12, duty: 0.25 } },
      { id: 'divide', type: 'divider', params: { division: 3 } },
      { id: 'seq', type: 'sequencer', params: { length: 3, step1: 48, step2: 51.4, step3: 55, probability: 0.7 } },
      { id: 'scale', type: 'quantizer', params: { scale: 1 } },
      { id: 'osc', type: 'vco' },
      { id: 'amp', type: 'vca' },
      { id: 'pan', type: 'pan' },
      { id: 'out', type: 'output' },
    ],
    cables: [
      { from: 'clock', port: 'gate', to: 'divide', input: 'clock' },
      { from: 'divide', port: 'gate', to: 'seq', input: 'clock' },
      { from: 'seq', port: 'cv', to: 'scale', input: 'pitch' },
      { from: 'scale', port: 'out', to: 'osc', input: 'pitch' },
      { from: 'seq', port: 'gate', to: 'amp', input: 'gain' },
      { from: 'osc', port: 'out', to: 'amp', input: 'audio' },
      { from: 'amp', port: 'out', to: 'pan', input: 'in' },
      { from: 'clock', port: 'phase', to: 'pan', input: 'param:pan' },
      { from: 'pan', port: 'left', to: 'out', input: 'audio' },
      { from: 'pan', port: 'right', to: 'out', input: 'right' },
    ],
  },
  'stereo pan and voice spread': voice([
    { id: 'osc', type: 'vco' },
    { id: 'pan', type: 'pan', params: { pan: 0.2, spread: 0.85 } },
  ], [
    { from: 'note', port: 'pitch', to: 'osc', input: 'pitch' },
    { from: 'osc', port: 'out', to: 'pan', input: 'in' },
    { from: 'pan', port: 'left', to: 'out', input: 'audio' },
    { from: 'pan', port: 'right', to: 'out', input: 'right' },
  ]),
  'filter modes and key tracking': voice([
    { id: 'osc', type: 'vco', params: { wave: 1 } },
    { id: 'lp', type: 'vcf', params: { mode: 0, keytrack: 1, resonance: 0.6, cutoff: 800 } },
    { id: 'hp', type: 'vcf', params: { mode: 1, cutoff: 1500 } },
    { id: 'bp', type: 'vcf', params: { mode: 2, cutoff: 3000 } },
    { id: 'notch', type: 'vcf', params: { mode: 3, cutoff: 600 } },
    { id: 'sum', type: 'mix', params: { a: 0.5, b: 0.5 } },
    { id: 'sum2', type: 'mix', params: { a: 1, b: 0.5 } },
    { id: 'env', type: 'adsr', params: { release: 0.05 } },
    { id: 'amp', type: 'vca' },
  ], [
    { from: 'note', port: 'pitch', to: 'osc', input: 'pitch' },
    { from: 'note', port: 'pitch', to: 'lp', input: 'pitch' },
    { from: 'osc', port: 'out', to: 'lp', input: 'audio' },
    { from: 'lp', port: 'out', to: 'hp', input: 'audio' },
    { from: 'osc', port: 'out', to: 'bp', input: 'audio' },
    { from: 'osc', port: 'out', to: 'notch', input: 'audio' },
    { from: 'hp', port: 'out', to: 'sum', input: 'a' },
    { from: 'bp', port: 'out', to: 'sum', input: 'b' },
    { from: 'sum', port: 'out', to: 'sum2', input: 'a' },
    { from: 'notch', port: 'out', to: 'sum2', input: 'b' },
    { from: 'sum2', port: 'out', to: 'amp', input: 'audio' },
    { from: 'note', port: 'gate', to: 'env', input: 'gate' },
    { from: 'env', port: 'out', to: 'amp', input: 'gain' },
    { from: 'amp', port: 'out', to: 'out', input: 'audio' },
  ]),
  'noise, sample and hold, slew and ring modulation': voice([
    { id: 'white', type: 'noise', params: { color: 0, level: 0.3 } },
    { id: 'pink', type: 'noise', params: { color: 1, level: 0.3 } },
    { id: 'clock', type: 'lfo', params: { rate: 13, wave: 1 } },
    { id: 'random', type: 'sh', params: { rate: 9 } },
    { id: 'stepped', type: 'sh' },
    { id: 'glide', type: 'slew', params: { rise: 0.02, fall: 0.2 } },
    { id: 'osc', type: 'vco', params: { wave: 2 } },
    { id: 'ring', type: 'ring', params: { level: 0.8 } },
    { id: 'sum', type: 'mix', params: { a: 1, b: 1 } },
    { id: 'env', type: 'adsr', params: { release: 0.1 } },
    { id: 'amp', type: 'vca' },
  ], [
    { from: 'random', port: 'out', to: 'osc', input: 'fm' },
    { from: 'white', port: 'out', to: 'stepped', input: 'in' },
    { from: 'clock', port: 'out', to: 'stepped', input: 'trigger' },
    { from: 'note', port: 'pitch', to: 'glide', input: 'in' },
    { from: 'glide', port: 'out', to: 'osc', input: 'pitch' },
    { from: 'osc', port: 'out', to: 'ring', input: 'a' },
    { from: 'stepped', port: 'out', to: 'ring', input: 'b' },
    { from: 'ring', port: 'out', to: 'sum', input: 'a' },
    { from: 'pink', port: 'out', to: 'sum', input: 'b' },
    { from: 'sum', port: 'out', to: 'amp', input: 'audio' },
    { from: 'note', port: 'gate', to: 'env', input: 'gate' },
    { from: 'env', port: 'out', to: 'amp', input: 'gain' },
    { from: 'amp', port: 'out', to: 'out', input: 'audio' },
  ]),
  'comb filter and envelope follower': voice([
    { id: 'osc', type: 'vco', params: { wave: 1 } },
    { id: 'env', type: 'adsr', params: { attack: 0.001, decay: 0.05, sustain: 0, release: 0.05 } },
    { id: 'amp', type: 'vca' },
    { id: 'comb', type: 'comb', params: { time: 7.3, feedback: -0.85, damping: 0.4, mix: 0.7 } },
    { id: 'follow', type: 'follower', params: { attack: 0.002, release: 0.08, gain: 1.5 } },
    { id: 'duck', type: 'vca' },
  ], [
    { from: 'note', port: 'pitch', to: 'osc', input: 'pitch' },
    { from: 'osc', port: 'out', to: 'amp', input: 'audio' },
    { from: 'note', port: 'gate', to: 'env', input: 'gate' },
    { from: 'env', port: 'out', to: 'amp', input: 'gain' },
    { from: 'amp', port: 'out', to: 'comb', input: 'in' },
    { from: 'comb', port: 'out', to: 'follow', input: 'in' },
    { from: 'comb', port: 'out', to: 'duck', input: 'audio' },
    { from: 'follow', port: 'out', to: 'duck', input: 'gain' },
    { from: 'duck', port: 'out', to: 'out', input: 'audio' },
  ]),
  'mallet impact timing, noise and force': voice([
    { id: 'hammer', type: 'mallet', params: { rebound: 0.55, gapMs: 60, texture: 0.8 } },
    { id: 'sum', type: 'mix', params: { a: 0.7, b: 0.3 } },
  ], [
    { from: 'note', port: 'velocity', to: 'hammer', input: 'velocity' },
    { from: 'note', port: 'pitch', to: 'hammer', input: 'pitch' },
    { from: 'hammer', port: 'hit', to: 'sum', input: 'a' },
    { from: 'hammer', port: 'force', to: 'sum', input: 'b' },
    { from: 'sum', port: 'out', to: 'out', input: 'audio' },
    { from: 'hammer', port: 'noise', to: 'out', input: 'right' },
  ]),
  'bow contact noise and slip outputs': voice([
    { id: 'bow', type: 'bowed', params: { rosin: 0.63, pressure: 3.4 } },
  ], [
    { from: 'note', port: 'pitch', to: 'bow', input: 'pitch' },
    { from: 'note', port: 'gate', to: 'bow', input: 'gate' },
    { from: 'note', port: 'velocity', to: 'bow', input: 'bow' },
    { from: 'bow', port: 'grain', to: 'out', input: 'audio' },
    { from: 'bow', port: 'slip', to: 'out', input: 'right' },
  ]),
  'plucked string and struck modal bar': voice([
    { id: 'string', type: 'string', params: { decay: 2, release: 0.15, brightness: 0.7 } },
    { id: 'bar', type: 'modal', params: { material: 4, decay: 1.5, release: 0.3, brightness: 0.4 } },
    { id: 'tine', type: 'modal', params: { material: 7 } },
    { id: 'sum', type: 'mix', params: { a: 0.6, b: 0.6 } },
    { id: 'sum2', type: 'mix', params: { a: 1, b: 0.4 } },
  ], [
    { from: 'note', port: 'pitch', to: 'string', input: 'pitch' },
    { from: 'note', port: 'gate', to: 'string', input: 'gate' },
    { from: 'note', port: 'pitch', to: 'bar', input: 'pitch' },
    { from: 'note', port: 'gate', to: 'bar', input: 'gate' },
    { from: 'note', port: 'pitch', to: 'tine', input: 'pitch' },
    { from: 'string', port: 'out', to: 'sum', input: 'a' },
    { from: 'bar', port: 'out', to: 'sum', input: 'b' },
    { from: 'sum', port: 'out', to: 'sum2', input: 'a' },
    { from: 'tine', port: 'out', to: 'sum2', input: 'b' },
    { from: 'sum2', port: 'out', to: 'out', input: 'audio' },
  ]),
  'pulse width, hard sync, phase modulation, 24 dB slope and drive': voice([
    { id: 'master', type: 'vco', params: { wave: 0, level: 1 } },
    { id: 'slave', type: 'vco', params: { wave: 1, octave: 1, detune: 700 } },
    { id: 'pulse', type: 'vco', params: { wave: 2, pw: 0.2 } },
    { id: 'pwm', type: 'lfo', params: { rate: 4, depth: 0.3 } },
    { id: 'width', type: 'cv', params: { offset: 0.5 } },
    { id: 'carrier', type: 'vco', params: { wave: 0 } },
    { id: 'index', type: 'vca', params: { level: 2.5 } },
    { id: 'sum', type: 'mix', params: { a: 0.6, b: 0.6 } },
    { id: 'sum2', type: 'mix', params: { a: 1, b: 0.6 } },
    { id: 'filter', type: 'vcf', params: { cutoff: 900, resonance: 0.7, slope: 1, drive: 0.6, mode: 0 } },
    { id: 'bandpass', type: 'vcf', params: { cutoff: 1200, slope: 1, mode: 2 } },
    { id: 'sum3', type: 'mix', params: { a: 1, b: 1 } },
  ], [
    { from: 'note', port: 'pitch', to: 'master', input: 'pitch' },
    { from: 'note', port: 'pitch', to: 'slave', input: 'pitch' },
    { from: 'master', port: 'out', to: 'slave', input: 'sync' },
    { from: 'note', port: 'pitch', to: 'pulse', input: 'pitch' },
    { from: 'pwm', port: 'out', to: 'width', input: 'in' },
    { from: 'width', port: 'out', to: 'pulse', input: 'param:pw' },
    { from: 'note', port: 'pitch', to: 'carrier', input: 'pitch' },
    { from: 'master', port: 'out', to: 'index', input: 'audio' },
    { from: 'index', port: 'out', to: 'carrier', input: 'pm' },
    { from: 'slave', port: 'out', to: 'sum', input: 'a' },
    { from: 'pulse', port: 'out', to: 'sum', input: 'b' },
    { from: 'sum', port: 'out', to: 'sum2', input: 'a' },
    { from: 'carrier', port: 'out', to: 'sum2', input: 'b' },
    { from: 'sum2', port: 'out', to: 'filter', input: 'audio' },
    { from: 'sum2', port: 'out', to: 'bandpass', input: 'audio' },
    { from: 'filter', port: 'out', to: 'sum3', input: 'a' },
    { from: 'bandpass', port: 'out', to: 'sum3', input: 'b' },
    { from: 'sum3', port: 'out', to: 'out', input: 'audio' },
  ]),
};
// The overlapping notes exercise last-note priority, retriggering and returning to a held key.
for (const [mode, glideMode] of [[1, 0], [2, 1], [2, 0]]) {
  const patch = MODULAR_PRESETS[0].patch();
  patch.nodes.find(n => n.type === 'midi').params = { voices: mode, glide: 0.08, glideMode };
  PATCHES[`${['', 'mono', 'legato'][mode]} voice with glide mode ${glideMode}`] = patch;
}
const drumNames = ['kick', 'snare', 'clap', 'closed hat', 'open hat', 'tom',
  'rimshot', 'cowbell', 'shaker', 'crash', 'ride'];
for (const [sound, name] of drumNames.entries()) {
  PATCHES['drum voice: ' + name] = voice([{ id: 'drum', type: 'drumVoice', params: { sound } }], [
    { from: 'note', port: 'gate', to: 'drum', input: 'trigger' },
    { from: 'note', port: 'velocity', to: 'drum', input: 'velocity' },
    { from: 'drum', port: 'out', to: 'out', input: 'audio' },
  ]);
}
for (const preset of MODULAR_PRESETS) PATCHES['factory: ' + preset.name] = preset.patch();
// Route the parity phrase through the two hats, including a later closed hit.
const mappedKit = MODULAR_PRESETS.find(p => p.name === 'Loft Kit').patch();
mappedKit.nodes.find(n => n.type === 'drumMap').params = { open: 48, closed: 55, tom: 49, perc: 79 };
PATCHES['Drum Map custom keys and cross-voice choke'] = mappedKit;
const fastGrid = MODULAR_PRESETS.find(preset => preset.name === 'Four Lane Beat').patch();
fastGrid.nodes.find(node => node.type === 'gatedClock').params = { bpm: 300, pulses: 8 };
const longGrid = fastGrid.nodes.find(node => node.type === 'beatGrid');
longGrid.params = { length: 12 };
longGrid.grid.push(0, 0, 0, 9);
PATCHES['Beat Grid exercises four output lanes and columns beyond eight'] = fastGrid;

// Controllers sent during the parity notes, per patch name.
const MIDI = {};
for (const name of ['Bow Grain', 'Shivering Bow', 'Chamber Bow', 'Low Bow Cello']) {
  const key = 'bow pressure: ' + name;
  PATCHES[key] = MODULAR_PRESETS.find(p => p.name === name).patch();
  MIDI[key] = [
    { at: 2500, data: [0xd0, 63, 0] },
    { at: 5000, data: [0xd0, 127, 0] },
  ];
}
const TUNED_PLUCK = 'tuned pluck crosses integer delay boundaries while bending';
PATCHES[TUNED_PLUCK] = voice([
  { id: 'pluck', type: 'string', params: { lossModel: 1, decay: 2, pickPosition: 0.38 } },
  { id: 'lfo', type: 'lfo', params: { rate: 4.7, depth: 0.55 } },
  { id: 'pitch', type: 'mix', params: { a: 1, b: 1 } },
], [
  { from: 'note', port: 'pitch', to: 'pitch', input: 'a' },
  { from: 'lfo', port: 'out', to: 'pitch', input: 'b' },
  { from: 'pitch', port: 'out', to: 'pluck', input: 'pitch' },
  { from: 'note', port: 'gate', to: 'pluck', input: 'gate' },
  { from: 'pluck', port: 'out', to: 'out', input: 'audio' },
]);
MIDI[TUNED_PLUCK] = [
  { at: 750, data: [0xe0, 0, 32] },
  { at: 2600, data: [0xe0, 0, 115] },
];
const RINGING = 'modal pitch bends and unpatched string and modal gates under sustain';
PATCHES[RINGING] = voice([
  { id: 'metal', type: 'modal', params: { material: 4, decay: 2, release: 0.08 } },
  { id: 'pluck', type: 'string', params: { decay: 2, release: 0.05 } },
], [
  { from: 'note', port: 'pitch', to: 'metal', input: 'pitch' },
  { from: 'metal', port: 'out', to: 'out', input: 'audio' },
  { from: 'pluck', port: 'out', to: 'out', input: 'right' },
]);
PATCHES[RINGING].nodes[0].params = { bendRange: 48 };
MIDI[RINGING] = [
  { at: 109, data: [0xe0, 0, 0] },
  { at: 1500, data: [0xe0, 0, 96] },
  { at: 3000, data: [0xe0, 0, 64] },
  { at: 6200, data: [0xb0, 64, 127] },
  { at: 11000, data: [0xb0, 64, 0] },
  { at: 13000, data: [0xb0, 64, 127] },
  { at: 16000, data: [0xb0, 121, 0] },
];
const performance = voice([
  { id: 'osc', type: 'vco', params: { wave: 1 } },
  { id: 'filter', type: 'vcf', params: { cutoff: 300, resonance: 0.4 } },
  { id: 'vib', type: 'lfo', params: { rate: 6 } },
  { id: 'depth', type: 'ring', params: { level: 0.2 } },
  { id: 'sum', type: 'mix4', params: { a: 1, b: 1, c: 0.5, d: 0.3 } },
  { id: 'amp', type: 'vca' },
], [
  { from: 'note', port: 'pitch', to: 'osc', input: 'pitch' },
  { from: 'vib', port: 'out', to: 'depth', input: 'a' },
  { from: 'note', port: 'mod', to: 'depth', input: 'b' },
  { from: 'depth', port: 'out', to: 'osc', input: 'fm' },
  { from: 'osc', port: 'out', to: 'filter', input: 'audio' },
  { from: 'note', port: 'pressure', to: 'sum', input: 'a' },
  { from: 'note', port: 'cc', to: 'sum', input: 'b' },
  { from: 'note', port: 'bend', to: 'sum', input: 'c' },
  { from: 'note', port: 'velocity', to: 'sum', input: 'd' },
  { from: 'sum', port: 'out', to: 'filter', input: 'cutoff' },
  { from: 'filter', port: 'out', to: 'amp', input: 'audio' },
  { from: 'note', port: 'gate', to: 'amp', input: 'gain' },
  { from: 'amp', port: 'out', to: 'out', input: 'audio' },
]);
performance.nodes[0].params = { bendRange: 7, cc: 2 };
const REED = 'Reed Pipe tone and air under legato, vibrato and pressure';
const reedPatch = MODULAR_PRESETS.find(p => p.name === 'Velvet Reed').patch();
reedPatch.cables.find(c => c.to === 'out').port = 'tone';
reedPatch.cables.push({ from: 'reed', port: 'air', to: 'out', input: 'right' });
PATCHES[REED] = reedPatch;
MIDI[REED] = [
  { at: 1500, data: [0xb0, 1, 95] },
  { at: 4500, data: [0xd0, 85, 0] },
  { at: 9800, data: [0xb0, 1, 0] },
];
const PERFORMANCE = 'performance controllers: bend range, mod wheel, pressure and a chosen CC';
PATCHES[PERFORMANCE] = performance;
MIDI[PERFORMANCE] = [
  { at: 1000, data: [0xb0, 1, 100] },   // mod wheel
  { at: 2000, data: [0xe0, 0, 96] },    // bend up
  { at: 2500, data: [0xb0, 2, 90] },    // breath, read by the cc output
  { at: 3500, data: [0xd0, 70, 0] },    // channel pressure
  { at: 6500, data: [0xa0, 79, 127] },  // poly pressure on the third note only
  { at: 8000, data: [0xb0, 7, 20] },    // volume: stored, not patched
  { at: 12000, data: [0xb0, 121, 0] },  // reset all controllers
];

// Host transport changes during the parity notes, per patch name.
const TRANSPORT = {};
const HOST_CLOCKS = 'host-synced Clock and Gated Clock follow tempo, position and stop';
PATCHES[HOST_CLOCKS] = voice([
  { id: 'clock', type: 'clock', params: { pulses: 4, duty: 0.3, sync: 1 } },
  { id: 'seq', type: 'sequencer', params: { length: 3, step1: 0, step2: 7, step3: 12 } },
  { id: 'held', type: 'gatedClock', params: { pulses: 2, bpm: 300, sync: 1 } },
  { id: 'osc', type: 'vco', params: { wave: 1 } },
  { id: 'sum', type: 'mix', params: { a: 1, b: 0.3 } },
  { id: 'trigger', type: 'mix4', params: { a: 1, b: 1, c: 0.5, d: 0.2 } },
  { id: 'amp', type: 'vca' },
], [
  { from: 'clock', port: 'gate', to: 'seq', input: 'clock' },
  { from: 'clock', port: 'reset', to: 'seq', input: 'reset' },
  { from: 'note', port: 'pitch', to: 'sum', input: 'a' },
  { from: 'seq', port: 'cv', to: 'sum', input: 'b' },
  { from: 'sum', port: 'out', to: 'osc', input: 'pitch' },
  { from: 'seq', port: 'gate', to: 'trigger', input: 'a' },
  { from: 'held', port: 'gate', to: 'trigger', input: 'b' },
  { from: 'clock', port: 'phase', to: 'trigger', input: 'c' },
  { from: 'held', port: 'phase', to: 'trigger', input: 'd' },
  { from: 'osc', port: 'out', to: 'amp', input: 'audio' },
  { from: 'trigger', port: 'out', to: 'amp', input: 'gain' },
  { from: 'amp', port: 'out', to: 'out', input: 'audio' },
]);
TRANSPORT[HOST_CLOCKS] = [
  { at: 0, bpm: 150, playing: true, beat: 3.25 },
  { at: 5000, bpm: 150, playing: true, beat: 3.25 + 5000 * 150 / 60 / rate },
  { at: 9000, bpm: 97, playing: true, beat: 12.5 },  // a jump, as when the play cursor moves
  { at: 15000, bpm: 97, playing: false, beat: 0 },
  { at: 19000, bpm: 180, playing: true, beat: 0 },
];

const HOST_LFOS = 'host-synced LFOs follow tempo and position and run free while stopped';
PATCHES[HOST_LFOS] = voice([
  { id: 'osc', type: 'vco', params: { wave: 1 } },
  { id: 'sum', type: 'mix', params: { a: 1, b: 1 } },
  { id: 'vib', type: 'lfo', params: { rate: 3, depth: 0.2, wave: 0, sync: 1, beats: 9 } },
  { id: 'trem', type: 'lfo', params: { rate: 2, depth: 0.5, wave: 4, sync: 1, beats: 6 } },
  { id: 'gain', type: 'cv', params: { scale: 1, offset: 0.5 } },
  { id: 'amp', type: 'vca' },
], [
  { from: 'note', port: 'pitch', to: 'sum', input: 'a' },
  { from: 'vib', port: 'out', to: 'sum', input: 'b' },
  { from: 'sum', port: 'out', to: 'osc', input: 'pitch' },
  { from: 'trem', port: 'out', to: 'gain', input: 'in' },
  { from: 'osc', port: 'out', to: 'amp', input: 'audio' },
  { from: 'gain', port: 'out', to: 'amp', input: 'gain' },
  { from: 'amp', port: 'out', to: 'out', input: 'audio' },
]);
TRANSPORT[HOST_LFOS] = TRANSPORT[HOST_CLOCKS];

// Arpeggiator patches: a plucked VCO with a short envelope, so each step is audible.
const arpVoice = midi => ({
  nodes: [
    { id: 'note', type: 'midi', params: midi },
    { id: 'out', type: 'output' },
    { id: 'osc', type: 'vco', params: { wave: 1 } },
    { id: 'env', type: 'adsr', params: { attack: 0.001, decay: 0.05, sustain: 0.5, release: 0.01 } },
    { id: 'amp', type: 'vca' },
  ],
  cables: [
    { from: 'note', port: 'pitch', to: 'osc', input: 'pitch' },
    { from: 'note', port: 'gate', to: 'env', input: 'gate' },
    { from: 'osc', port: 'out', to: 'amp', input: 'audio' },
    { from: 'env', port: 'out', to: 'amp', input: 'gain' },
    { from: 'amp', port: 'out', to: 'out', input: 'audio' },
  ],
});
const ARP_TRANSPORT = [
  { at: 0, bpm: 200, playing: true, beat: 1.3 },
  { at: 9000, bpm: 200, playing: true, beat: 1.3 + 9000 * 200 / 60 / rate },
  { at: 12000, bpm: 200, playing: true, beat: 0.5 },  // a loop back
  { at: 19000, bpm: 260, playing: false, beat: 0 },   // stopped: runs on at the tempo
];
const ARPS = {
  'arpeggiator Up over 2 octaves with swing and a 5-step pattern': [{ arp: 1, arpRate: 5, arpOctaves: 2, arpGate: 0.6, arpSwing: 62, arpSteps: 5, arpPattern: 0xfffb }, ARP_TRANSPORT],
  'arpeggiator Random on a Legato voice, Every Bar, gate 1': [{ voices: 2, glide: 0.02, arp: 4, arpRate: 6, arpOctaves: 3, arpGate: 1, arpRetrigger: 2 }, [{ at: 0, bpm: 300, playing: false, beat: 0 }]],
  'arpeggiator Chord stabs with New Chord': [{ arp: 6, arpRate: 1, arpGate: 0.45, arpSteps: 3, arpPattern: 0b101, arpRetrigger: 1 }, ARP_TRANSPORT],
  'arpeggiator Up-Down with Free Run': [{ arp: 3, arpRate: 4, arpOctaves: 2, arpGate: 0.5, arpRetrigger: 3 }, ARP_TRANSPORT],
  'arpeggiator Down on a Mono voice': [{ voices: 1, arp: 2, arpRate: 3, arpOctaves: 4, arpGate: 0.8 }, [{ at: 0, bpm: 170, playing: true, beat: 7.9 }]],
  'arpeggiator As Played': [{ arp: 5, arpRate: 2, arpOctaves: 2, arpGate: 0.3, arpSwing: 75 }, [{ at: 0, bpm: 150, playing: true, beat: 0 }]],
};
for (const [name, [midi, transport]] of Object.entries(ARPS)) {
  PATCHES[name] = arpVoice(midi);
  TRANSPORT[name] = transport;
}

// GM Drum Kit patches play their own notes: every kind of hit, hat and triangle chokes and a
// retriggered kick.
const NOTES = {};
const hits = keys => keys.map(([key, on, velocity = 100]) => ({ key, velocity, on, off: on + 500 }));
const drumKit = (params, cables) => ({
  nodes: [{ id: 'note', type: 'midi' }, { id: 'out', type: 'output', params: { level: 1 } }, { id: 'kit', type: 'drumKit', params }],
  cables: [{ from: 'kit', port: 'left', to: 'out', input: 'audio' }, { from: 'kit', port: 'right', to: 'out', input: 'right' }, ...cables],
});
const KIT_808 = 'GM Drum Kit: 808 kit, chokes and retriggers';
PATCHES[KIT_808] = drumKit({ kit: 1 }, []);
NOTES[KIT_808] = hits([[36, 0], [42, 1000, 70], [46, 1500], [42, 4000], [38, 5000], [39, 6000, 127], [45, 7000], [37, 8000],
  [56, 9000], [70, 10000], [36, 11000, 40], [49, 12000], [51, 16000], [35, 18000]]);
const KIT_PERC = 'GM Drum Kit: Latin percussion, tuned and shortened, velocity from a cable';
PATCHES[KIT_PERC] = drumKit({ kit: 4, tune: 2, decay: 0.7, level: 0.8 }, [{ from: 'vel', port: 'out', to: 'kit', input: 'velocity' },
  { from: 'note', port: 'velocity', to: 'vel', input: 'in' }]);
PATCHES[KIT_PERC].nodes.push({ id: 'vel', type: 'cv', params: { scale: 0.5, offset: 0.4 } });
NOTES[KIT_PERC] = hits([[54, 0], [62, 1000], [66, 2000], [67, 3000], [76, 4000], [81, 5000], [80, 7000], [58, 8000],
  [72, 9000], [74, 10000], [79, 11000], [53, 12000], [44, 13000], [60, 14000], [71, 15000], [73, 16000], [78, 17000], [55, 18000]]);

const PATCH_FX = 'patch effects: echo (free and host-synced ping-pong), chorus and reverb on the voice sum';
PATCHES[PATCH_FX] = {
  nodes: [
    { id: 'note', type: 'midi' },
    { id: 'osc', type: 'vco', params: { wave: 1 } },
    { id: 'env', type: 'adsr', params: { attack: 0.002, decay: 0.08, sustain: 0.3, release: 0.05 } },
    { id: 'amp', type: 'vca' },
    { id: 'pan', type: 'pan', params: { pan: -0.3, spread: 0.5 } },
    { id: 'dry', type: 'output', params: { level: 0.5 } },
    { id: 'chorus', type: 'chorus', params: { rate: 1.3, depth: 4, delay: 7, spread: 0.8, mix: 0.5 } },
    { id: 'echo', type: 'echo', params: { time: 90, feedback: 0.55, damping: 0.4, mix: 0.4 } },
    { id: 'synced', type: 'echo', params: { sync: 1, beats: 0, pingPong: 1, feedback: 0.6, mix: 0.5 } },
    { id: 'reverb', type: 'reverb', params: { size: 0.8, damping: 0.3, width: 0.7, mix: 0.45 } },
    { id: 'fx', type: 'fxOutput', params: { level: 0.9 } },
  ],
  cables: [
    { from: 'note', port: 'pitch', to: 'osc', input: 'pitch' },
    { from: 'note', port: 'gate', to: 'env', input: 'gate' },
    { from: 'osc', port: 'out', to: 'amp', input: 'audio' },
    { from: 'env', port: 'out', to: 'amp', input: 'gain' },
    { from: 'amp', port: 'out', to: 'pan', input: 'in' },
    { from: 'pan', port: 'left', to: 'dry', input: 'audio' },
    { from: 'pan', port: 'right', to: 'dry', input: 'right' },
    { from: 'pan', port: 'left', to: 'chorus', input: 'left' },
    { from: 'pan', port: 'right', to: 'chorus', input: 'right' },
    { from: 'chorus', port: 'left', to: 'echo', input: 'left' },
    { from: 'chorus', port: 'right', to: 'echo', input: 'right' },
    { from: 'echo', port: 'left', to: 'synced', input: 'left' },
    { from: 'echo', port: 'right', to: 'synced', input: 'right' },
    { from: 'synced', port: 'left', to: 'reverb', input: 'left' },
    { from: 'synced', port: 'right', to: 'reverb', input: 'right' },
    { from: 'reverb', port: 'left', to: 'fx', input: 'left' },
    { from: 'reverb', port: 'right', to: 'fx', input: 'right' },
  ],
};
TRANSPORT[PATCH_FX] = [{ at: 0, bpm: 160, playing: false, beat: 0 }, { at: 12000, bpm: 100, playing: true, beat: 4 }];

PATCHES['Motion Volume Shaper'] = voice([
  { id: 'carrier', type: 'vco' },
  { id: 'unit', type: 'volumeShaper', params: {"beats":0.25} },
], [
  { from: 'note', port: 'pitch', to: 'carrier', input: 'pitch' },
  { from: 'carrier', port: 'out', to: 'unit', input: 'audio' },
  { from: 'unit', port: 'out', to: 'out', input: 'audio' },
]);

PATCHES['Motion FM Operator'] = voice([
  { id: 'unit', type: 'fmOperator', params: {"modRatio":3.51} },
], [
  { from: 'note', port: 'pitch', to: 'unit', input: 'pitch' },
  { from: 'unit', port: 'out', to: 'out', input: 'audio' },
]);

PATCHES['Motion Supersaw'] = voice([
  { id: 'unit', type: 'superSaw', params: {} },
], [
  { from: 'note', port: 'pitch', to: 'unit', input: 'pitch' },
  { from: 'unit', port: 'out', to: 'out', input: 'audio' },
]);

PATCHES['Motion Formant Filter'] = voice([
  { id: 'carrier', type: 'vco' },
  { id: 'unit', type: 'formant', params: {"vowel":1.4} },
], [
  { from: 'note', port: 'pitch', to: 'carrier', input: 'pitch' },
  { from: 'carrier', port: 'out', to: 'unit', input: 'audio' },
  { from: 'unit', port: 'out', to: 'out', input: 'audio' },
]);

PATCHES['Motion Bitcrusher'] = voice([
  { id: 'carrier', type: 'vco' },
  { id: 'unit', type: 'bitCrusher', params: {} },
], [
  { from: 'note', port: 'pitch', to: 'carrier', input: 'pitch' },
  { from: 'carrier', port: 'out', to: 'unit', input: 'audio' },
  { from: 'unit', port: 'out', to: 'out', input: 'audio' },
]);

PATCHES['Motion Compressor'] = voice([
  { id: 'carrier', type: 'vco' },
  { id: 'unit', type: 'compressor', params: {} },
], [
  { from: 'note', port: 'pitch', to: 'carrier', input: 'pitch' },
  { from: 'carrier', port: 'out', to: 'unit', input: 'audio' },
  { from: 'unit', port: 'out', to: 'out', input: 'audio' },
]);

const clipBytes = Buffer.alloc(2048);
for (let i = 0; i < 1024; i++) clipBytes.writeInt16LE(Math.round(16000 * Math.sin(i * Math.PI / 32)), i * 2);
PATCHES['Sampler playback'] = voice([
  { id: 'sample', type: 'sampler', pcm: clipBytes.toString('base64'), params: { loop: 1, start: 0.125 } },
], [
  { from: 'note', port: 'pitch', to: 'sample', input: 'pitch' },
  { from: 'note', port: 'gate', to: 'sample', input: 'gate' },
  { from: 'sample', port: 'out', to: 'out', input: 'audio' },
]);

PATCHES['Granular reverse scan'] = voice([
  { id: 'sample', type: 'granular', pcm: clipBytes.toString('base64'), params: { speed: -0.4, size: 39 } },
], [
  { from: 'note', port: 'pitch', to: 'sample', input: 'pitch' },
  { from: 'note', port: 'gate', to: 'sample', input: 'gate' },
  { from: 'sample', port: 'out', to: 'out', input: 'audio' },
]);

PATCHES['Beat ramp'] = voice([
  { id: 'shape', type: 'functionGen', params: { sync: 1, rise: 0.25, fall: 0.5 } },
], [
  { from: 'note', port: 'gate', to: 'shape', input: 'trigger' },
  { from: 'shape', port: 'out', to: 'out', input: 'audio' },
]);

PATCHES['MSEG clocked loop'] = voice([
  { id: 'shape', type: 'mseg', params: { duration: 0.25, sync: 1, loop: 1, point3: 0.15 } },
], [
  { from: 'note', port: 'gate', to: 'shape', input: 'gate' },
  { from: 'shape', port: 'out', to: 'out', input: 'audio' },
]);

test('the parity patches use every module type', () => {
  const used = new Set(Object.values(PATCHES).flatMap(p => p.nodes.map(n => n.type)));
  assert.deepEqual([...Object.keys(MODULAR_TYPES)].filter(t => !used.has(t) && t !== 'delay' && t !== 'cv' && t !== 'macro'), []);
});

for (const [name, patch] of Object.entries(PATCHES)) {
  test(`Web and native engines render the same audio: ${name}`, { skip: !existsSync(tool) && 'modular_render unavailable' }, () => {
    const dir = mkdtempSync(join(tmpdir(), 'amisynth-parity-'));
    try {
      const midi = MIDI[name] ?? [];
      const transport = TRANSPORT[name] ?? [];
      const list = NOTES[name] ?? notes;
      const web = renderWeb(patch, false, midi, transport, list), native = renderNative(patch, dir, false, midi, [], transport, list);
      assert.equal(native.length, web.length);
      let worst = 0, at = 0, energy = 0;
      for (let i = 0; i < web.length; i++) {
        const diff = Math.abs(web[i] - native[i]);
        if (diff > worst) { worst = diff; at = i; }
        energy += web[i] * web[i];
      }
      assert.ok(energy > 1e-3, `${name} is silent`);
      assert.ok(worst < 1e-4, `${name} differs by ${worst} at sample ${at}`);
      // Patch effects return stereo through FX output.
      const stereo = patch.nodes.some(node => node.type === 'fxOutput') || patch.cables.some(cable => cable.input === 'right' &&
        patch.nodes.some(node => node.id === cable.to && node.type === 'output'));
      if (stereo) {
        const webRight = renderWeb(patch, true, midi, transport, list), nativeRight = renderNative(patch, dir, true, midi, [], transport, list);
        // A mono source through a plain Echo stays mono; reverb, chorus and ping-pong widen it.
        const widens = patch.cables.some(cable => cable.input === 'right' && patch.nodes.some(node =>
          node.id === cable.to && node.type === 'output')) || patch.nodes.some(node => node.type === 'pan' || node.type === 'reverb' || node.type === 'chorus' || (node.type === 'echo' && node.params?.pingPong));
        if (widens) assert.ok(webRight.some((value, i) => Math.abs(value - web[i]) > 1e-3), `${name} plays the same in both channels`);
        assert.ok(webRight.every((value, i) => Math.abs(value - nativeRight[i]) < 1e-4));
      } else {
        assert.deepEqual(renderWeb(patch, true, midi, transport, list), web);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

// Probe the strum gate directly as audio so both DSP implementations must
// obey the expected schedule, not merely match each other's output.
const strumProbe = voice([
  { id: 'strum', type: 'strummer', params: { spacing: 11, strings: 6 } },
], [
  { from: 'note', port: 'pitch', to: 'strum', input: 'pitch' },
  { from: 'note', port: 'gate', to: 'strum', input: 'gate' },
  { from: 'strum', port: 'out', to: 'out', input: 'audio' },
]);
const strumNotes = [
  { key: 61, velocity: 100, on: 0, off: 1000 },
  { key: 62, velocity: 100, on: 1200, off: 3000 },
];
const strumBends = [
  { at: 240, data: [0xe0, 0, 80] }, // cross C# -> D after attack
  { at: 1100, data: [0xe0, 0, 64] }, // center before next note
  { at: 1250, data: [0xe0, 0, 32] }, // cross D -> C# before delayed attack
];
function assertStrumSchedule(bent, center) {
  const edges = signal => Array.from(signal, (v, i) =>
    (v > 0) !== (i > 0 && signal[i - 1] > 0) ? i : -1).filter(i => i >= 0);
  assert.deepEqual(edges(center), [0, 1000, 1727, 3000]);
  assert.deepEqual(edges(bent), edges(center));
  assert.deepEqual(bent, center);
}
test('Web Strummer holds its attack schedule across pitch bends and subsequent notes', () => {
  assertStrumSchedule(renderWeb(strumProbe, false, strumBends, [], strumNotes),
    renderWeb(strumProbe, false, [], [], strumNotes));
});
test('Native Strummer holds its attack schedule across pitch bends and subsequent notes', {
  skip: !existsSync(tool) && 'modular_render unavailable',
}, () => {
  const dir = mkdtempSync(join(tmpdir(), 'amisynth-strum-'));
  try {
    assertStrumSchedule(renderNative(strumProbe, dir, false, strumBends, [], [], strumNotes),
      renderNative(strumProbe, dir, false, [], [], [], strumNotes));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('CLAP note expressions reach the native MIDI / Note outputs', { skip: !existsSync(tool) && 'modular_render unavailable' }, () => {
  const probe = (port, scale, expressions) => {
    const patch = {
      nodes: [
        { id: 'note', type: 'midi', params: { cc: 74 } },
        { id: 'scale', type: 'cv', params: { scale } },
        { id: 'out', type: 'output', params: { level: 1 } },
      ],
      cables: [
        { from: 'note', port, to: 'scale', input: 'in' },
        { from: 'scale', port: 'out', to: 'out', input: 'audio' },
      ],
    };
    const dir = mkdtempSync(join(tmpdir(), 'amisynth-expression-'));
    try { return Array.from(renderNative(patch, dir, false, [], expressions), x => Math.atanh(x) / scale); }
    finally { rmSync(dir, { recursive: true, force: true }); }
  };
  // Expression IDs from clap/events.h: tuning 2, brightness 5, pressure 6. Only key 48 sounds at sample 200.
  const tuning = probe('pitch', 0.001, [{ at: 200, id: 2, key: 48, value: 1.5 }]);
  assert.ok(Math.abs(tuning[199] - 48) < 1e-3 && Math.abs(tuning[200] - 49.5) < 1e-3);
  const pressure = probe('pressure', 0.1, [{ at: 200, id: 6, key: 48, value: 0.5 }]);
  assert.ok(Math.abs(pressure[199]) < 1e-6 && Math.abs(pressure[200] - 0.5) < 1e-4);
  const brightness = probe('cc', 0.1, [{ at: 200, id: 5, key: 48, value: 0.25 }, { at: 300, id: 5, key: 55, value: 1 }]);
  assert.ok(Math.abs(brightness[199]) < 1e-6 && Math.abs(brightness[300] - 0.25) < 1e-4);
});
