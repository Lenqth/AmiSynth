import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MODULAR_PRESETS, MODULAR_TYPES, compileModularPatch, searchModularTypes, defaultModularPatch, modular_init, modular_meter_enable, modular_meter_snapshot, modular_midi, modularPresetIndex, modular_render, modular_set_patch, modular_transport, safeModularPatch } from '../src/dsp/modular.js';
import { renderPattern } from '../src/lib/render.js';
import { modularCardBounds, modularCardsOverlap, modularRackPoint, searchModularPresets } from '../src/dsp/modular.js';

test('modular default patch compiles and respects its dependency order', () => {
  const g = compileModularPatch(defaultModularPatch());
  const pos = new Map(g.order.map((index, order) => [g.nodes[index].id, order]));
  for (const c of g.patch.cables) assert.ok(pos.get(c.from) < pos.get(c.to));
});

test('factory rack card bounds do not overlap', () => {
  for (const preset of [{ name: 'Initial rack', patch: defaultModularPatch }, ...MODULAR_PRESETS]) {
    const { nodes } = compileModularPatch(preset.patch()).patch;
    const boxes = nodes.map((node, i) => modularCardBounds(node, modularRackPoint(node, i)));
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        assert.ok(!modularCardsOverlap(boxes[i], boxes[j]), `${preset.name}: ${nodes[i].id} overlaps ${nodes[j].id}`);
      }
    }
  }
});

test('preset search matches names, source, genre and tags without changing catalog indices', () => {
  const matched = searchModularPresets('physical wine', 'Mallets');
  assert.deepEqual(matched.map(item => item.preset.name), ['Wine Glass (Modular)']);
  assert.equal(MODULAR_PRESETS[matched[0].index], matched[0].preset);
  assert.ok(searchModularPresets('hip hop 808', 'Rhythm').some(item => item.preset.name === '808-ish Groove'));
  assert.ok(searchModularPresets('synth vowel', 'Pad').some(item => item.preset.name === 'Vowel Choir Pad'));
  assert.equal(searchModularPresets('physical wine', 'Bass').length, 0);
});

test('an autonomous rack clocks steps and rounds MIDI pitch without note input', () => {
  const s = {};
  modular_init(s, 1000);
  modular_set_patch(s, {
    nodes: [
      { id: 'clock', type: 'clock', params: { bpm: 300, pulses: 2 } },
      { id: 'seq', type: 'sequencer', params: { length: 2, step1: 60, step2: 61 } },
      { id: 'scale', type: 'quantizer', params: { scale: 2 } },
      { id: 'out', type: 'output' },
    ],
    cables: [
      { from: 'clock', port: 'gate', to: 'seq', input: 'clock' },
      { from: 'seq', port: 'cv', to: 'scale', input: 'pitch' },
      { from: 'scale', port: 'out', to: 'out', input: 'audio' },
    ],
  });
  const observed = [];
  for (let i = 0; i < 240; i++) {
    modular_render(s);
    if ([20, 70, 120, 220].includes(i)) {
      const [, sequence, scale] = s.voices[0].signals;
      observed.push([sequence.cv, sequence.gate, scale.out]);
    }
  }
  assert.deepEqual(observed, [[60, 1, 60], [60, 0, 60], [61, 1, 60], [60, 1, 60]]);
});

test('factory rhythm patches wait for a key and Patch Beat restarts on the next press', () => {
  for (const preset of MODULAR_PRESETS) {
    assert.ok(!preset.patch().nodes.some(node => node.type === 'clock'), preset.name);
  }
  const patch = MODULAR_PRESETS.find(preset => preset.name === 'Patch Beat').patch();
  const s = {};
  modular_init(s, 1000);
  modular_set_patch(s, patch);
  const beat = patch.nodes.findIndex(node => node.id === 'beat');
  const steps = patch.nodes.findIndex(node => node.id === 'kick_steps');
  const signal = (node, port) => s.voices[0].signals[node][port];
  const render = count => { for (let i = 0; i < count; i++) modular_render(s); };

  for (let i = 0; i < 600; i++) {
    modular_render(s);
    assert.equal(s.out_l, 0);
  }
  modular_midi(s, 0x90, 60, 100);
  render(1);
  assert.equal(signal(beat, 'gate'), 1);
  assert.equal(signal(steps, 'cv'), 1);
  render(274);
  assert.equal(signal(steps, 'cv'), 0);
  const phase = signal(beat, 'phase');

  modular_midi(s, 0x90, 64, 100);
  render(1);
  assert.ok(signal(beat, 'phase') > phase, 'a legato key must not restart the beat');
  modular_midi(s, 0xb0, 64, 127);
  modular_midi(s, 0x80, 64, 0);
  render(1);
  assert.equal(signal(beat, 'gate'), 1, 'one key is still down');
  modular_midi(s, 0x80, 60, 0);
  render(1);
  assert.equal(signal(beat, 'gate'), 0);
  assert.equal(signal(beat, 'phase'), 0);
  assert.equal(signal(beat, 'reset'), 1);

  modular_midi(s, 0x90, 67, 100);
  render(1);
  assert.equal(signal(beat, 'gate'), 1);
  assert.equal(signal(steps, 'cv'), 1);
});

test('Beat Grid routes one pulse to any selected lanes, wraps and restarts', () => {
  const patch = MODULAR_PRESETS.find(preset => preset.name === 'Four Lane Beat').patch();
  const clock = patch.nodes.find(node => node.id === 'clock');
  clock.params = { bpm: 300, pulses: 2 };
  const index = patch.nodes.findIndex(node => node.id === 'grid');
  patch.nodes[index].params = { length: 3 };
  const s = {};
  modular_init(s, 1000);
  modular_set_patch(s, patch);
  const state = () => ['a', 'b', 'c', 'd'].map(lane => s.voices[0].signals[index][lane]);
  const frames = count => { for (let i = 0; i < count; i++) modular_render(s); };
  modular_midi(s, 0x90, 60, 100);
  frames(21);
  assert.deepEqual(state(), [1, 0, 1, 0]);
  frames(50);
  assert.deepEqual(state(), [0, 0, 0, 0]);
  frames(50);
  assert.deepEqual(state(), [0, 0, 0, 1]);
  frames(100);
  assert.deepEqual(state(), [0, 1, 1, 0]);
  frames(100);
  assert.deepEqual(state(), [1, 0, 1, 0]);
  frames(100);
  assert.deepEqual(state(), [0, 0, 0, 1]);
  modular_midi(s, 0x80, 60, 0);
  frames(1);
  assert.deepEqual(state(), [0, 0, 0, 0]);
  modular_midi(s, 0x90, 60, 100);
  frames(1);
  assert.deepEqual(state(), [1, 0, 1, 0]);
});

test('Beat Grid plays column 32 and keeps its cells when the loop gets shorter', () => {
  const patch = MODULAR_PRESETS.find(preset => preset.name === 'Four Lane Beat').patch();
  patch.nodes.find(node => node.type === 'gatedClock').params = { bpm: 300, pulses: 2 };
  const index = patch.nodes.findIndex(node => node.id === 'grid');
  const grid = patch.nodes[index];
  grid.params = { length: 32 };
  grid.grid = Array(32).fill(0);
  grid.grid[31] = 8;
  const s = {};
  modular_init(s, 1000);
  modular_set_patch(s, patch);
  modular_midi(s, 0x90, 60, 100);
  const voice = s.voices[0];
  for (let i = 0; i < 3121; i++) modular_render(s);
  assert.equal(voice.signals[index].d, 1);
  grid.params.length = 4;
  modular_set_patch(s, patch);
  assert.equal(s.voices[0], voice);
  const saved = JSON.parse(JSON.stringify(s.graph.patch));
  assert.equal(saved.nodes[index].grid[31], 8);
  saved.nodes[index].params.length = 32;
  assert.equal(compileModularPatch(saved).patch.nodes[index].grid[31], 8);
});

test('a custom resonance table sets the audible frequency and survives patch serialization', () => {
  const modalTable = [{ ratio: 2.5, gain: 0.8, decay: 0.75 }];
  const patch = {
    nodes: [
      { id: 'modal', type: 'modal', modalTable },
      { id: 'out', type: 'output' },
    ],
    cables: [{ from: 'modal', port: 'out', to: 'out', input: 'audio' }],
  };
  const saved = JSON.parse(JSON.stringify(compileModularPatch(patch).patch));
  assert.deepEqual(saved.nodes[0].modalTable, modalTable);
  const s = {};
  modular_init(s, 48000);
  modular_set_patch(s, saved);
  modular_midi(s, 0x90, 69, 100);
  const samples = Array.from({ length: 4800 }, () => { modular_render(s); return s.out_l; });
  function amplitude(hz) {
    let real = 0, imaginary = 0;
    for (const [i, sample] of samples.entries()) {
      const angle = 2 * Math.PI * hz * i / 48000;
      real += sample * Math.cos(angle);
      imaginary += sample * Math.sin(angle);
    }
    return Math.hypot(real, imaginary);
  }
  assert.ok(amplitude(1100) > 10 * amplitude(440));
  assert.throws(() => compileModularPatch({
    ...patch, nodes: [{ ...patch.nodes[0], modalTable: [{ ratio: 0, gain: 0.8, decay: 1 }] }, patch.nodes[1]],
  }), /Frequency ratio/);
});

test('modular rejects cycles, duplicate input links, invalid ports, and malformed patches', () => {
  const p = defaultModularPatch();
  assert.throws(() => compileModularPatch({ ...p, cables: [...p.cables, { from: 'amp', port: 'out', to: 'osc', input: 'fm' }] }));
  assert.throws(() => compileModularPatch({ ...p, cables: [...p.cables, { from: 'osc', port: 'out', to: 'amp', input: 'audio' }] }));
  assert.throws(() => compileModularPatch({ ...p, cables: [...p.cables, { from: 'note', port: 'bad', to: 'osc', input: 'fm' }] }));
  assert.deepEqual(safeModularPatch({ nodes: [], cables: [] }), defaultModularPatch());
});

test('modular clamps bad parameters and accepts variable module count', () => {
  const p = defaultModularPatch();
  p.nodes.push({ id: 'lfo', type: 'lfo', params: { rate: 1000, depth: Number.NaN } });
  const g = compileModularPatch(p);
  assert.equal(g.nodes.length, 7);
  assert.equal(g.nodes[6].params.rate, MODULAR_TYPES.lfo.params.rate.max);
  assert.equal(g.nodes[6].params.depth, MODULAR_TYPES.lfo.params.depth.default);
});

test('modular renders finite audio and releases its voice', () => {
  const s = {};
  modular_init(s, 48000);
  modular_midi(s, 0x90, 69, 100);
  let peak = 0;
  for (let i = 0; i < 4800; i++) {
    modular_render(s);
    assert.ok(Number.isFinite(s.out_l));
    peak = Math.max(peak, Math.abs(s.out_l));
  }
  assert.ok(peak > 0.0001);
  modular_midi(s, 0x80, 69, 0);
  for (let i = 0; i < 48000; i++) modular_render(s);
  assert.ok(s.voices.every(v => !v.active));
});

test('modular graph replacement is atomic at the API boundary', () => {
  const s = {};
  modular_init(s, 44100);
  const old = s.graph;
  assert.throws(() => modular_set_patch(s, { nodes: [], cables: [] }));
  assert.equal(s.graph, old);
});

test('explicit feedback delay reads the previous sample and bounds the loop', () => {
  const patch = {
    nodes: [
      { id: 'constant', type: 'cv', params: { offset: 1 } }, { id: 'delay', type: 'delay' },
      { id: 'sum', type: 'mix', params: { a: 1, b: 0.5 } }, { id: 'out', type: 'output', params: { level: 1 } },
    ],
    cables: [
      { from: 'constant', port: 'out', to: 'sum', input: 'a' },
      { from: 'delay', port: 'out', to: 'sum', input: 'b' },
      { from: 'sum', port: 'out', to: 'delay', input: 'in' },
      { from: 'sum', port: 'out', to: 'out', input: 'audio' },
    ],
  };
  const s = {};
  modular_init(s, 48000);
  modular_set_patch(s, patch);
  modular_midi(s, 0x90, 60, 100);
  for (const expected of [1, 1.5, 1.75, 1.875]) {
    modular_render(s);
    assert.equal(s.out_l, Math.tanh(expected));
  }
  patch.nodes[2].params.b = 2;
  modular_set_patch(s, patch);
  for (let i = 0; i < 100; i++) modular_render(s);
  assert.equal(s.voices[0].stages[1].memory, 4);
});

test('channel note-off and sustain keep other notes and later retriggers held', () => {
  const s = {};
  modular_init(s, 48000);
  modular_midi(s, 0x92, 69, 100);
  modular_midi(s, 0x93, 69, 100);
  modular_midi(s, 0x92, 69, 100);
  modular_midi(s, 0xb2, 64, 127);
  modular_midi(s, 0x82, 69, 0);
  assert.deepEqual(s.voices.slice(0, 3).map(v => [v.keyDown, v.held]), [[false, true], [true, true], [true, true]]);
  modular_midi(s, 0xb2, 64, 0);
  assert.deepEqual(s.voices.slice(0, 3).map(v => v.held), [false, true, true]);
});

test('silent or externally gated envelopes cannot keep a released voice allocated forever', () => {
  const patch = defaultModularPatch();
  patch.nodes.push({ id: 'high', type: 'cv', params: { offset: 1 } });
  patch.cables[1] = { from: 'high', port: 'out', to: 'env', input: 'gate' };
  const s = {};
  modular_init(s, 1000);
  modular_set_patch(s, patch);
  modular_midi(s, 0x90, 60, 100);
  for (let i = 0; i < 20; i++) modular_render(s);
  modular_midi(s, 0x80, 60, 0);
  for (let i = 0; i < 10005; i++) modular_render(s);
  assert.equal(s.out_l, 0);
  assert.ok(s.voices.every(v => !v.active));
});

test('knob and macro changes keep active voices and update the output', () => {
  const s = {};
  modular_init(s, 48000);
  const patch = defaultModularPatch();
  patch.nodes.push({ id: 'macro', type: 'macro', params: {} });
  patch.cables.push({ from: 'macro', port: 'out', to: 'filter', input: 'cutoff' });
  modular_set_patch(s, patch);
  modular_midi(s, 0x90, 69, 100);
  for (let i = 0; i < 480; i++) modular_render(s);
  const voice = s.voices[0];
  patch.macros = [0.75];
  modular_set_patch(s, patch);
  assert.equal(s.voices[0], voice);
  assert.equal(voice.held, true);
  modular_render(s);
  assert.equal(voice.signals[6].out, 0.75);
});

test('extreme CV cascades stay finite, including when the result is muted', () => {
  const nodes = [{ id: 'cv', type: 'cv', params: { offset: 8 } }];
  const cables = [];
  for (let i = 1; i <= 15; i++) {
    const from = nodes.at(-1).id, to = 'amp' + i;
    nodes.push({ id: to, type: 'vca', params: { level: 2 } });
    cables.push({ from, port: 'out', to, input: 'audio' }, { from, port: 'out', to, input: 'gain' });
  }
  nodes.push({ id: 'out', type: 'output', params: { level: 0 } });
  cables.push({ from: 'amp15', port: 'out', to: 'out', input: 'audio' });
  const s = {};
  modular_init(s, 48000);
  modular_set_patch(s, { nodes, cables });
  modular_midi(s, 0x90, 60, 100);
  modular_render(s);
  assert.equal(s.out_l, 0);
  assert.ok(s.voices[0].signals.every(sig => Number.isFinite(sig.out)));
});

test('offline Modular export retains a ten-second envelope release', () => {
  const modularPatch = defaultModularPatch();
  modularPatch.nodes.find(n => n.type === 'adsr').params.release = 10;
  const { left } = renderPattern({
    pattern: { bpm: 240, melodic: 'modular', notes: [{ note: 69, vel: 100, start: 63, len: 1 }], drums: [] },
    params: {}, modularPatch, sampleRate: 8000,
  });
  assert.ok(left.length > 13.5 * 8000);
  assert.ok(left.slice(11 * 8000, 11.1 * 8000).some(x => Math.abs(x) > 0.001));
});

test('parameter CV replaces the saved knob value while connected and restores it when unplugged', () => {
  const patch = {
    nodes: [
      { id: 'audio', type: 'cv', params: { offset: 1 } },
      { id: 'macro', type: 'macro' },
      { id: 'out', type: 'output', params: { level: 0.2 } },
    ],
    cables: [
      { from: 'audio', port: 'out', to: 'out', input: 'audio' },
      { from: 'macro', port: 'out', to: 'out', input: 'param:level' },
    ],
    macros: [0.7],
  };
  const s = {};
  modular_init(s, 48000);
  modular_set_patch(s, patch);
  assert.equal(s.graph.patch.nodes[2].params.level, 0.2);
  modular_midi(s, 0x90, 69, 100);
  modular_render(s);
  assert.equal(s.out_l, Math.tanh(0.7));
  assert.throws(() => compileModularPatch({ ...patch, cables: [{ ...patch.cables[1], input: 'param:unknown' }] }));
  modular_set_patch(s, { ...patch, cables: [patch.cables[0]] });
  modular_midi(s, 0x90, 69, 100);
  modular_render(s);
  assert.equal(s.out_l, Math.tanh(0.2));
});

test('cable activity distinguishes changing signals from a constant gate', () => {
  const s = {};
  modular_init(s, 48000);
  modular_meter_enable(s, true);
  modular_midi(s, 0x90, 69, 100);
  for (let i = 0; i < 2048; i++) modular_render(s);
  const signals = Object.fromEntries(modular_meter_snapshot(s).map(signal => [signal.key, signal]));
  assert.ok(signals['osc/out'].span > 0.5);
  assert.ok(signals['osc/out'].rate > 100);
  assert.equal(signals['note/gate'].span, 0);
  assert.equal(signals['note/gate'].level, 1);
  assert.equal(signals['note/gate'].rate, 0);
  modular_midi(s, 0x80, 69, 0);
  for (let i = 0; i < 48000 * 4; i++) modular_render(s);
  modular_meter_snapshot(s);
  for (let i = 0; i < 2048; i++) modular_render(s);
  assert.equal(modular_meter_snapshot(s).find(signal => signal.key === 'osc/out').level, 0);
  modular_meter_enable(s, false);
  assert.equal(s.meter, null);
});

const stringPatch = (extra = {}) => ({
  nodes: [
    { id: 'note', type: 'midi' },
    { id: 'string', type: 'string', params: { decay: 3, release: 0.1, ...extra } },
    { id: 'out', type: 'output' },
  ],
  cables: [
    { from: 'note', port: 'pitch', to: 'string', input: 'pitch' },
    { from: 'note', port: 'gate', to: 'string', input: 'gate' },
    { from: 'string', port: 'out', to: 'out', input: 'audio' },
  ],
});

test('a plucked string sounds at the played pitch, rings while held and stops after its release', () => {
  const s = {};
  modular_init(s, 48000);
  modular_set_patch(s, stringPatch());
  modular_midi(s, 0x90, 57, 100); // A3, 220 Hz
  const out = new Float64Array(9600);
  for (let i = 0; i < out.length; i++) { modular_render(s); out[i] = s.out_l; }
  // The strongest autocorrelation lag after the first period is one period of 220 Hz.
  const tail = out.subarray(4800);
  let best = 0, period = 0;
  for (let lag = 100; lag < 400; lag++) {
    let sum = 0;
    for (let i = 0; i + lag < tail.length; i++) sum += tail[i] * tail[i + lag];
    if (sum > best) { best = sum; period = lag; }
  }
  assert.ok(Math.abs(48000 / period - 220) < 2, `pitch ${48000 / period} Hz`);
  assert.ok(s.voices.some(v => v.active));
  modular_midi(s, 0x80, 57, 0);
  for (let i = 0; i < 48000; i++) modular_render(s);
  assert.ok(s.voices.every(v => !v.active), 'released string kept its voice');
});

function stringTone(name, key, velocity, rate = 48000) {
  const s = {};
  modular_init(s, rate);
  modular_set_patch(s, MODULAR_PRESETS.find(p => p.name === name).patch());
  modular_midi(s, 0x90, key, velocity);
  return Float64Array.from({ length: rate / 2 }, () => {
    modular_render(s);
    return s.out_l;
  });
}

test('physical factory patches respond to playing velocity across strikes and sustained bows', () => {
  const bows = ['Bow Grain', 'Shivering Bow', 'Chamber Bow', 'Low Bow Cello'];
  for (const name of [...bows, 'Marimba', 'Church Bell', 'Twin Glass', 'Clockwork Plucks', 'Echo Hall Pluck']) {
    function energy(velocity) {
      const samples = stringTone(name, 60, velocity);
      const window = bows.includes(name) ? samples.subarray(12000) : samples.subarray(0, 4800);
      return window.reduce((sum, x) => sum + x * x, 0);
    }
    const soft = energy(32);
    assert.ok(soft > 0 && energy(110) > 4 * soft, name);
  }
});

test('bowed and plucked presets retain their intended fundamental', () => {
  for (const [name, key, hz, rate] of [
    ['Bow Grain', 69, 440, 48000],
    ['Low Bow Cello', 57, 110, 48000],
    ['Shivering Bow', 45, 110, 48000],
    ['Plucked String', 81, 880, 44100],
  ]) {
    const audio = stringTone(name, key, 100, rate).subarray(rate / 10);
    let real = 0, imag = 0, energy = 0;
    for (let i = 0; i < audio.length; i++) {
      const phase = 2 * Math.PI * hz * i / rate;
      real += audio[i] * Math.cos(phase);
      imag += audio[i] * Math.sin(phase);
      energy += audio[i] ** 2;
    }
    const fraction = 2 * (real ** 2 + imag ** 2) / (audio.length * energy);
    assert.ok(fraction > 0.01, `${name} at ${hz} Hz has fundamental energy fraction ${fraction}`);
  }
});

test('Plucked String responds to velocity and keeps DC out of the sustain', () => {
  const soft = stringTone('Plucked String', 69, 32);
  const loud = stringTone('Plucked String', 69, 112);
  const energy = audio => audio.reduce((sum, y) => sum + y * y, 0);
  assert.ok(energy(loud) > 4 * energy(soft));
  const tail = loud.subarray(4800);
  assert.ok(Math.abs(tail.reduce((sum, y) => sum + y, 0) / tail.length) < 0.001);
});

test('Tuned pluck decay follows the requested fundamental T60 across registers', () => {
  assert.equal(compileModularPatch(stringPatch()).nodes[1].params.lossModel, 0);
  for (const [rate, note, brightness] of [[44100, 57, 0], [48000, 81, 1], [48000, 93, 0.45], [96000, 105, 0]]) {
    const s = {};
    modular_init(s, rate);
    modular_set_patch(s, stringPatch({ lossModel: 1, decay: 2, brightness, pickNoise: 0 }));
    modular_midi(s, 0x90, note, 127);
    const w = 2 * Math.PI * 440 * 2 ** ((note - 69) / 12) / rate;
    function measure(seconds) {
      let x = 0, y = 0;
      for (let i = 0; i < Math.round(rate * seconds); i++) {
        modular_render(s);
        const sample = s.voices[0].signals[1].out;
        x += sample * Math.cos(w * i);
        y += sample * Math.sin(w * i);
      }
      return Math.hypot(x, y);
    }
    measure(0.1);
    const start = measure(0.1);
    measure(0.4);
    const end = measure(0.1);
    // Two seconds to -60 dB means -15 dB in the half-second between the windows.
    const db = 20 * Math.log10(end / start);
    assert.ok(start > 1 && Math.abs(db + 15) < 0.2, [rate, note, brightness, start, db].join(', '));
  }
});

test('picking the centre cancels even partials with and without pick noise', () => {
  // An exact 200-sample period lets us compare the two halves before loop losses.
  for (const pickNoise of [0, 0.65, 1]) {
    for (const pickPosition of [0.125, 0.5]) {
      const s = {};
      modular_init(s, 44000);
      modular_set_patch(s, stringPatch({ brightness: 1, pickPosition, pickNoise }));
      modular_midi(s, 0x90, 57, 100);
      const wave = Float64Array.from({ length: 200 }, () => {
        modular_render(s);
        return s.voices[0].signals[1].out;
      });
      let even = 0, total = 0;
      for (let i = 0; i < 100; i++) {
        even += (wave[i] + wave[i + 100]) ** 2;
        total += 2 * (wave[i] ** 2 + wave[i + 100] ** 2);
      }
      assert.ok(total > 0.1);
      assert.ok(pickPosition === 0.5 ? even / total < 1e-10 : even / total > 0.02);
    }
  }
});

test('bow hair adds only the isolated grain signal and stops when the bow leaves the string', () => {
  function bow(rosin) {
    const s = {};
    modular_init(s, 48000);
    const patch = MODULAR_PRESETS.find(p => p.name === 'Bow Grain').patch();
    patch.nodes[1].params = { rosin, level: 1 };
    modular_set_patch(s, patch);
    modular_midi(s, 0x90, 57, 100);
    return s;
  }
  const dry = bow(0), wet = bow(1);
  let noiseEnergy = 0, maxSlip = 0;
  for (let i = 0; i < 18000; i++) {
    if (i === 9000) for (const s of [dry, wet]) modular_midi(s, 0x80, 57, 0);
    modular_render(dry);
    modular_render(wet);
    const a = dry.voices[0].signals[1], b = wet.voices[0].signals[1];
    assert.equal(a.grain, 0);
    assert.equal(a.slip, b.slip);
    assert.ok(b.slip >= 0 && b.slip <= 1);
    assert.ok(Math.abs(a.out + b.grain - b.out) < 1e-12);
    if (i < 9000) {
      noiseEnergy += b.grain ** 2;
      maxSlip = Math.max(maxSlip, b.slip);
    } else if (i > 15000) {
      assert.equal(b.grain, 0);
      assert.equal(b.slip, 0);
    }
  }
  assert.ok(noiseEnergy > 0.01 && maxSlip > 0.5);
});

test('a struck modal resonator rings on after note-off and then frees its voice', () => {
  const s = {};
  modular_init(s, 48000);
  modular_set_patch(s, {
    nodes: [{ id: 'note', type: 'midi' }, { id: 'bar', type: 'modal', params: { decay: 1, release: 0.5 } }, { id: 'out', type: 'output' }],
    cables: [
      { from: 'note', port: 'pitch', to: 'bar', input: 'pitch' },
      { from: 'note', port: 'gate', to: 'bar', input: 'gate' },
      { from: 'bar', port: 'out', to: 'out', input: 'audio' },
    ],
  });
  modular_midi(s, 0x90, 72, 100);
  for (let i = 0; i < 480; i++) modular_render(s);
  modular_midi(s, 0x80, 72, 0);
  let after = 0;
  for (let i = 0; i < 2400; i++) { modular_render(s); after = Math.max(after, Math.abs(s.out_l)); }
  assert.ok(after > 0.001, 'the bar was cut off at note-off');
  for (let i = 0; i < 96000; i++) modular_render(s);
  assert.ok(s.voices.every(v => !v.active));
});

test('a mallet delivers normalized pulses with decreasing rebounds after an early release', () => {
  const s = {};
  modular_init(s, 48000);
  modular_set_patch(s, {
    nodes: [
      { id: 'mallet', type: 'mallet', params: { hardness: 0, texture: 1, contactMs: 1.25, rebound: 0.5, gapMs: 10 } },
      { id: 'out', type: 'output' },
    ],
    cables: [{ from: 'mallet', port: 'out', to: 'out', input: 'audio' }],
  });
  modular_midi(s, 0x90, 60, 127);
  const hits = [], areas = [], noise = [];
  let energy = 0;
  for (let i = 0; i < 1500 && s.voices[0].active; i++) {
    if (i === 5) modular_midi(s, 0x80, 60, 0);
    modular_render(s);
    const sig = s.voices[0].signals[0];
    if (sig.hit) { hits.push(i); areas.push(0); noise.push(0); }
    areas[areas.length - 1] += sig.force;
    noise[noise.length - 1] += sig.noise;
    energy += sig.noise ** 2;
    assert.equal(sig.out, sig.force + sig.noise);
  }
  // 96-sample raised cosine plus one final sample to finish the differenced noise.
  assert.deepEqual(hits, [0, 97 + 480, 194 + 480 + 312]);
  assert.ok(areas.every((area, i) => Math.abs(area - 0.5 ** i) < 1e-10));
  assert.ok(noise.every(mean => Math.abs(mean) < 1e-10));
  assert.ok(energy > 0.001);
  assert.ok(!s.voices[0].active);
});

test('a shared mallet can be disconnected without leaving a second built-in strike', () => {
  function render(hardness, connected) {
    const s = {}, patch = MODULAR_PRESETS.find(p => p.name === 'Felt and Wood').patch();
    patch.macros[0] = hardness;
    if (!connected) patch.cables = patch.cables.filter(c => c.from !== 'beater');
    modular_init(s, 48000);
    modular_set_patch(s, patch);
    modular_midi(s, 0x90, 60, 127);
    let energy = 0, duration = 0;
    const index = patch.nodes.findIndex(n => n.id === 'beater');
    for (let i = 0; i < 2400; i++) {
      modular_render(s);
      if (s.voices[0].signals[index].force > 0) duration++;
      energy += s.out_l ** 2;
    }
    return { energy, duration };
  }
  assert.equal(render(1, false).energy, 0);
  const hard = render(1, true), soft = render(0, true);
  assert.ok(hard.energy > 0 && soft.energy > 0);
  assert.ok(hard.duration < soft.duration / 4);
});

test('a single modal partial follows pitch bends without changing its decay envelope', () => {
  const s = {};
  modular_init(s, 48000);
  modular_set_patch(s, {
    nodes: [
      { id: 'note', type: 'midi', params: { bendRange: 48 } },
      { id: 'bar', type: 'modal', params: { decay: 2, level: 0.5 }, modalTable: [{ ratio: 1, gain: 1, decay: 1 }] },
      { id: 'out', type: 'output' },
    ],
    cables: [
      { from: 'note', port: 'pitch', to: 'bar', input: 'pitch' },
      { from: 'bar', port: 'out', to: 'out', input: 'audio' },
    ],
  });
  modular_midi(s, 0x90, 69, 100);
  let phase = 0, hz = 440;
  for (let i = 0; i < 4800; i++) {
    if (i === 109) { modular_midi(s, 0xe0, 0, 0); hz = 27.5; }
    if (i === 1500) { modular_midi(s, 0xe0, 0, 96); hz = 1760; }
    if (i === 3000) { modular_midi(s, 0xe0, 0, 64); hz = 440; }
    modular_render(s);
    phase += 2 * Math.PI * hz / 48000;
    const expected = 0.5 * Math.sin(phase) * 10 ** (-3 * i / 96000);
    assert.ok(Math.abs(s.voices[0].signals[1].out - expected) < 1e-8, 'sample ' + i);
  }
});

test('unpatched physical gates release on pedal-up or controller reset', () => {
  for (const type of ['string', 'modal']) for (const releaseCC of [64, 121]) {
    const s = {};
    modular_init(s, 48000);
    modular_set_patch(s, {
      nodes: [{ id: 'voice', type, params: { decay: 4, release: 0.05 } }, { id: 'out', type: 'output' }],
      cables: [{ from: 'voice', port: 'out', to: 'out', input: 'audio' }],
    });
    modular_midi(s, 0x90, 69, 110);
    for (let i = 0; i < 512; i++) modular_render(s);
    modular_midi(s, 0xb0, 64, 127);
    modular_midi(s, 0x80, 69, 0);
    let peak = 0;
    for (let i = 0; i < 24000; i++) {
      modular_render(s);
      if (i > 22000) peak = Math.max(peak, Math.abs(s.out_l));
    }
    assert.ok(peak > 0.001, type + ' did not sustain');
    modular_midi(s, 0xb0, releaseCC, 0);
    for (let i = 0; i < 24000; i++) modular_render(s);
    assert.ok(s.voices.every(v => !v.active), type + ' did not release');
  }
});

test('bowed strings, plucked strings and comb filters share four delay lines per voice', () => {
  const patch = { nodes: [{ id: 'out', type: 'output' }], cables: [] };
  for (let i = 0; i < 4; i++) patch.nodes.push({ id: 'line' + i, type: i % 2 ? 'comb' : 'string' });
  assert.equal(compileModularPatch(patch).lineCount, 4);
  patch.nodes.push({ id: 'line4', type: 'comb' });
  assert.throws(() => compileModularPatch(patch), /at most 4/);
  patch.nodes.splice(1, 2, { id: 'bow', type: 'bowed' });
  assert.throws(() => compileModularPatch(patch), /at most 4/);
  patch.nodes.pop();
  assert.equal(compileModularPatch(patch).lineCount, 4);
});

test('patches saved before filter modes keep a 12 dB lowpass without key tracking or drive', () => {
  const g = compileModularPatch(defaultModularPatch());
  assert.deepEqual(g.patch.nodes.find(n => n.type === 'vcf').params, { cutoff: 2400, resonance: 0.15, mode: 0, keytrack: 0, slope: 0, drive: 0 });
});

test('module search matches names, categories and keywords', () => {
  assert.equal(searchModularTypes('pluck')[0].type, 'string');
  assert.equal(searchModularTypes('portamento')[0].type, 'slew');
  assert.deepEqual(searchModularTypes('ring mod').map(r => r.type), ['ring']);
  assert.equal(searchModularTypes('').length, Object.keys(MODULAR_TYPES).length);
  assert.deepEqual(searchModularTypes('zzz'), []);
});

test('mono and legato voices use last-note priority, return to held keys and glide', () => {
  const run = (voices, glide = 0) => {
    const patch = defaultModularPatch();
    patch.nodes[0].params = { voices, glide };
    const s = {};
    modular_init(s, 48000);
    modular_set_patch(s, patch);
    return s;
  };
  const pitch = s => s.voices[0].signals[0].pitch;
  const env = s => s.voices[0].stages[2].env;

  const mono = run(1);
  modular_midi(mono, 0x90, 60, 100);
  for (let i = 0; i < 4800; i++) modular_render(mono);
  modular_midi(mono, 0x90, 64, 100);
  modular_render(mono);
  assert.equal(mono.voices.filter(v => v.active).length, 1);
  assert.equal(pitch(mono), 64);
  assert.ok(env(mono) < 0.01, 'Mono retriggers the envelope');
  modular_midi(mono, 0x80, 64, 0);
  modular_render(mono);
  assert.equal(pitch(mono), 60, 'releasing the newest key returns to the held one');
  assert.ok(mono.voices[0].held);

  const legato = run(2);
  modular_midi(legato, 0x90, 60, 100);
  for (let i = 0; i < 4800; i++) modular_render(legato);
  const before = env(legato);
  modular_midi(legato, 0x90, 67, 100);
  modular_render(legato);
  assert.equal(pitch(legato), 67);
  assert.ok(Math.abs(env(legato) - before) < 0.01, 'Legato keeps the envelope running');

  const glide = run(1, 0.1);
  modular_midi(glide, 0x90, 60, 100);
  modular_render(glide);
  modular_midi(glide, 0x90, 72, 100);
  modular_render(glide);
  assert.ok(pitch(glide) < 61, 'the new note starts from the old pitch');
  for (let i = 0; i < 4800; i++) modular_render(glide);
  assert.ok(pitch(glide) > 71 && pitch(glide) < 72, 'about 95% of the way after the glide time');
  for (let i = 0; i < 19200; i++) modular_render(glide);
  assert.equal(pitch(glide), 72);
});

test('voice mode and glide are patch settings that take no cable', () => {
  const patch = defaultModularPatch();
  patch.nodes.push({ id: 'lfo', type: 'lfo' });
  patch.cables.push({ from: 'lfo', port: 'out', to: 'note', input: 'param:glide' });
  assert.throws(() => compileModularPatch(patch), /Invalid or duplicate cable/);
});

test('Synth presets convert to Modular patches that fit the rack, or name what Modular cannot play', async () => {
  const { modularFromSynth, MODULAR_SYNTH_PORTS } = await import('../src/presets/modular.js');
  const { SYNTH_PRESETS } = await import('../src/presets/synth.js');
  assert.ok(MODULAR_SYNTH_PORTS.length >= 60);
  for (const preset of SYNTH_PRESETS) {
    let patch;
    try { patch = modularFromSynth(preset.params); } catch (e) {
      assert.match(e.message, /^Modular cannot play|no sound source/, preset.name);
      continue;
    }
    assert.ok(compileModularPatch(patch).nodes.length <= 32, preset.name);
  }
  assert.throws(() => modularFromSynth({ mod1_source: 1, mod1_destination: 4, mod1_amount: 0.5 }), /Pulse Width/);
  // The arpeggiator moves to the MIDI / Note module; Arp Step switches become the pattern bits.
  const arp = modularFromSynth({ arp_mode: 6, arp_rate: 1, arp_gate: 0.45, arp_steps: 2, arp_step_1: 0, arp_swing_percent: 60 });
  const note = arp.nodes.find(node => node.type === 'midi').params;
  assert.deepEqual([note.arp, note.arpRate, note.arpGate, note.arpSteps, note.arpPattern, note.arpSwing], [6, 1, 0.45, 2, 0xfffe, 60]);
});

test('Synth effects, Mod Env and mod matrix slots convert to patch modules', async () => {
  const { modularFromSynth } = await import('../src/presets/modular.js');
  const { MODULAR_ECHO_BEATS, MODULAR_TYPES } = await import('../src/dsp/modular.js');
  const { DELAY_SYNC_BEATS } = await import('../src/dsp/params.js');
  assert.equal(MODULAR_TYPES.echo.params.beats.choices.length, MODULAR_ECHO_BEATS.length);
  assert.equal(MODULAR_TYPES.echo.params.beats.max, MODULAR_ECHO_BEATS.length - 1);
  // Every tempo-synced Synth delay has an Echo note value.
  for (let sync = 1; sync < DELAY_SYNC_BEATS.length; sync++) {
    const patch = modularFromSynth({ fx_delay_on: 1, fx_delay_sync: sync });
    const echo = patch.nodes.find(node => node.type === 'echo');
    assert.equal(echo.params.sync, 1);
    assert.ok(Math.abs(MODULAR_ECHO_BEATS[echo.params.beats] - DELAY_SYNC_BEATS[sync]) < 1e-9, String(sync));
  }
  const fx = modularFromSynth({ fx_chorus_on: 1, fx_delay_on: 1, fx_reverb_on: 1, fx_reverb_mix: 0.4 });
  assert.deepEqual(fx.nodes.filter(node => MODULAR_TYPES[node.type].global).map(node => node.type),
    ['chorus', 'echo', 'reverb', 'fxOutput', 'fxOutput']);
  assert.ok(!fx.nodes.some(node => node.type === 'output'));
  assert.equal(fx.nodes.find(node => node.id === 'out').params.level, 0.6);
  const wet = fx.nodes.find(node => node.id === 'reverbout').params.level;
  assert.ok(wet > 0 && wet < 0.4);
  // A longer Synth decay gives a larger Reverb size.
  const size = decay => modularFromSynth({ fx_reverb_on: 1, fx_reverb_decay_ms: decay }).nodes.find(node => node.type === 'reverb').params.size;
  assert.ok(size(1500) < size(6000));

  const mod = modularFromSynth({ mod_env_decay_ms: 90, mod1_source: 3, mod1_destination: 1, mod1_amount: 1200,
    mod2_source: 8, mod2_destination: 8, mod2_amount: 0.5 });
  compileModularPatch(mod);
  assert.ok(mod.nodes.some(node => node.id === 'menv' && node.type === 'adsr'));
  assert.ok(mod.cables.some(cable => cable.from === 'note' && cable.to === 'random' && cable.input === 'trigger'));
  assert.ok(mod.cables.some(cable => cable.to === 'pan' && cable.input === 'param:pan'));
  assert.equal(mod.nodes.find(node => node.id === 'mod1').params.scale, 1);
  assert.throws(() => modularFromSynth({ mod1_source: 9, mod1_destination: 1, mod1_amount: 1 }), /Sidechain/);
  assert.throws(() => modularFromSynth({ mod1_source: 1, mod1_destination: 7, mod1_amount: 1 }), /Amp modulation destination/);
});

test('the factory preset match survives layout changes and returns when a sound edit is undone', () => {
  const index = MODULAR_PRESETS.findIndex(preset => preset.name === 'Feedback Bass');
  const patch = compileModularPatch(MODULAR_PRESETS[index].patch()).patch;
  const saved = JSON.parse(JSON.stringify(patch));
  saved.nodes[0].position = { x: 300, y: 400 };
  const selection = () => modularPresetIndex(compileModularPatch(saved).patch);
  assert.equal(selection(), index);
  saved.macros[0] = 0.42;
  assert.equal(selection(), -1);
  saved.macros[0] = patch.macros[0];
  assert.equal(selection(), index);
  saved.cables.pop();
  assert.equal(selection(), -1);
});

test('Wavetable position changes the sound and unison spread separates the stereo channels', () => {
  function render(position, spread) {
    const s = {};
    modular_init(s, 48000);
    modular_set_patch(s, {
      nodes: [
        { id: 'osc', type: 'wavetable', params: { bank: 0, voices: 3, position, spread } },
        { id: 'out', type: 'output' },
      ],
      cables: [
        { from: 'osc', port: 'left', to: 'out', input: 'audio' },
        { from: 'osc', port: 'right', to: 'out', input: 'right' },
      ],
    });
    modular_midi(s, 0x90, 60, 100);
    const left = [], right = [];
    for (let i = 0; i < 4800; i++) {
      modular_render(s);
      left.push(s.out_l);
      right.push(s.out_r);
    }
    return { left, right };
  }
  const sine = render(0, 0);
  const square = render(1, 0);
  assert.deepEqual(sine.left, sine.right);
  assert.ok(square.left.some((value, i) => Math.abs(value - sine.left[i]) > 0.1));
  const stereo = render(0, 1);
  assert.ok(stereo.left.some((value, i) => Math.abs(value - stereo.right[i]) > 0.1));
});

test('a pulse wave has no DC offset at any width', () => {
  const s = {};
  modular_init(s, 48000);
  modular_set_patch(s, {
    nodes: [{ id: 'note', type: 'midi' }, { id: 'osc', type: 'vco', params: { wave: 2, pw: 0.125, level: 0.2 } }, { id: 'out', type: 'output', params: { level: 1 } }],
    cables: [{ from: 'note', port: 'pitch', to: 'osc', input: 'pitch' }, { from: 'osc', port: 'out', to: 'out', input: 'audio' }],
  });
  modular_midi(s, 0x90, 69, 100);
  let sum = 0;
  for (let i = 0; i < 48000; i++) { modular_render(s); sum += s.out_l; }
  assert.ok(Math.abs(sum / 48000) < 0.002);
});

test('Velvet Reed keeps its fundamental at both Breath endpoints and follows velocity', () => {
  function fundamental(key, velocity, breath) {
    const s = {}, rate = 48000;
    const patch = MODULAR_PRESETS.find(p => p.name === 'Velvet Reed').patch();
    patch.macros[0] = breath;
    modular_init(s, rate);
    modular_set_patch(s, patch);
    modular_midi(s, 0x90, key, velocity);
    let x = 0, y = 0;
    const step = 2 * Math.PI * 440 * 2 ** ((key - 69) / 12) / rate;
    for (let i = 0; i < 28800; i++) {
      modular_render(s);
      if (i >= 14400) {
        x += s.out_l * Math.sin(step * i);
        y += s.out_l * Math.cos(step * i);
      }
    }
    return 2 * Math.hypot(x, y) / 14400;
  }
  for (const key of [45, 69, 93]) {
    const soft = fundamental(key, 30, 0);
    const strong = fundamental(key, 110, 0);
    const full = fundamental(key, 110, 1);
    assert.ok(soft > 0.005 && strong > 2 * soft && full > 2 * strong, [key, soft, strong, full].join(', '));
  }
});

test('Reed Pipe isolates the tongue transient and leaves connected legato notes untongued', () => {
  const patch = MODULAR_PRESETS.find(p => p.name === 'Velvet Reed').patch();
  patch.macros[1] = 1;
  const reed = patch.nodes.findIndex(n => n.type === 'reedPipe');
  patch.nodes[reed].params.noise = 0;
  const s = {};
  modular_init(s, 48000);
  modular_set_patch(s, patch);
  modular_midi(s, 0x90, 57, 110);
  let attack = 0, legato = 0;
  const gain = patch.nodes.find(n => n.id === 'level').params;
  const level = gain.from + patch.macros[0] * (gain.to - gain.from);
  for (let i = 0; i < 18000; i++) {
    if (i === 12000) modular_midi(s, 0x90, 60, 80);
    modular_render(s);
    const { tone, air, out } = s.voices[0].signals[reed];
    assert.ok(Math.abs(out - (tone + air) * level) < 1e-10);
    if (i < 2400) attack += air * air;
    if (i >= 12000) legato += air * air;
  }
  assert.ok(attack > 0.001);
  assert.equal(legato, 0);
});

test('the Reed Pipe sustains the played pitch and finishes its release', () => {
  const patch = MODULAR_PRESETS.find(preset => preset.name === 'Velvet Reed').patch();
  const s = {};
  modular_init(s, 48000);
  modular_set_patch(s, patch);
  modular_midi(s, 0x90, 57, 100);
  let previous = 0, crossings = 0, peak = 0;
  for (let i = 0; i < 24000; i++) {
    modular_render(s);
    if (i >= 12000) {
      if (previous < 0 && s.out_l >= 0) crossings++;
      peak = Math.max(peak, Math.abs(s.out_l));
    }
    previous = s.out_l;
  }
  assert.ok(peak > 0.1);
  assert.ok(Math.abs(crossings * 4 - 220) <= 4);
  modular_midi(s, 0x80, 57, 0);
  for (let i = 0; i < 48000; i++) modular_render(s);
  assert.ok(s.voices.every(voice => !voice.active));
});

test('Body Resonance scales its fixed modes, damps the tail and preserves the dry signal', () => {
  function response(rate, params) {
    const s = {};
    modular_init(s, rate);
    modular_set_patch(s, {
      nodes: [{ id: 'note', type: 'midi' }, { id: 'body', type: 'body', params }, { id: 'out', type: 'output' }],
      cables: [
        { from: 'note', port: 'gate', to: 'body', input: 'in' },
        { from: 'body', port: 'wet', to: 'out', input: 'audio' },
      ],
    });
    modular_midi(s, 0x90, 60, 100);
    return Float64Array.from({ length: rate / 2 }, () => {
      modular_render(s);
      const { wet, out } = s.voices[0].signals[1];
      assert.ok(Number.isFinite(wet));
      assert.ok(Math.abs(out - (params.mix === 0 ? 1 : wet)) < 1e-12);
      return wet;
    });
  }
  for (const rate of [8000, 48000]) {
    const normal = response(rate, { size: 1, damping: 0, mix: 0 });
    const large = response(rate, { size: 2, damping: 0, mix: 1 });
    const damped = response(rate, { size: 1, damping: 1, mix: 1 });
    const tail = a => a.subarray(rate / 8).reduce((e, y) => e + y * y, 0);
    assert.ok(tail(normal) > 10 * tail(damped));
    // Measure the step response at the air mode, then at half its frequency.
    function magnitude(a, hz) {
      let x = 0, y = 0;
      for (let i = 0; i < a.length; i++) {
        const w = 2 * Math.PI * i * hz / rate;
        x += a[i] * Math.cos(w);
        y += a[i] * Math.sin(w);
      }
      return Math.hypot(x, y);
    }
    assert.ok(magnitude(normal, 102) > 3 * magnitude(normal, 51));
    assert.ok(magnitude(large, 51) > 3 * magnitude(normal, 51));
    response(rate, { model: 2, size: 0.5, damping: 0, tone: 1, mix: 1 });
  }
});

test('a Drum Voice rings after its trigger falls and a choke input cuts its tail', () => {
  const patch = {
    nodes: [
      { id: 'midi', type: 'midi' }, { id: 'choke', type: 'macro' },
      { id: 'hat', type: 'drumVoice', params: { sound: 4 } }, { id: 'out', type: 'output' },
    ],
    cables: [
      { from: 'midi', port: 'gate', to: 'hat', input: 'trigger' },
      { from: 'choke', port: 'out', to: 'hat', input: 'choke' },
      { from: 'hat', port: 'out', to: 'out', input: 'audio' },
    ],
  };
  function tailEnergy(choked) {
    const s = {};
    modular_init(s, 48000);
    modular_set_patch(s, patch);
    modular_midi(s, 0x90, 69, 127);
    let energy = 0;
    for (let i = 0; i < 6000; i++) {
      if (i === 240) modular_midi(s, 0x80, 69, 0);
      if (i === 2400 && choked) modular_set_patch(s, { ...patch, macros: [1] });
      modular_render(s);
      if (i >= 4800) energy += s.out_l ** 2;
    }
    return energy;
  }
  const open = tailEnergy(false);
  assert.ok(open > 0.01);
  assert.ok(tailEnergy(true) < open / 100);
});

// Route one MIDI / Note output through a scale small enough that tanh at the output stays linear.
function midiPort(port, params = {}, scale = 0.01) {
  const s = {};
  modular_init(s, 1000);
  modular_set_patch(s, {
    nodes: [
      { id: 'note', type: 'midi', params },
      { id: 'scale', type: 'cv', params: { scale } },
      { id: 'out', type: 'output', params: { level: 1 } },
    ],
    cables: [
      { from: 'note', port, to: 'scale', input: 'in' },
      { from: 'scale', port: 'out', to: 'out', input: 'audio' },
    ],
  });
  return { s, value: () => { modular_render(s); return Math.atanh(s.out_l) / scale; } };
}

test('MIDI / Note outputs the mod wheel, a chosen CC and normalized pitch bend', () => {
  const mod = midiPort('mod');
  modular_midi(mod.s, 0x90, 60, 100);
  assert.ok(Math.abs(mod.value()) < 1e-9);
  modular_midi(mod.s, 0xb0, 1, 127);
  assert.ok(Math.abs(mod.value() - 1) < 1e-6);

  const breath = midiPort('cc', { cc: 2 });
  modular_midi(breath.s, 0x90, 60, 100);
  modular_midi(breath.s, 0xb0, 2, 64);
  assert.ok(Math.abs(breath.value() - 64 / 127) < 1e-6);
  modular_midi(breath.s, 0xb0, 121, 0);
  assert.ok(Math.abs(breath.value()) < 1e-9, 'reset all controllers clears the CC');

  const expression = midiPort('cc', { cc: 11 });
  modular_midi(expression.s, 0x90, 60, 100);
  assert.ok(Math.abs(expression.value() - 1) < 1e-6, 'expression defaults to full');

  const bend = midiPort('bend');
  modular_midi(bend.s, 0x90, 60, 100);
  modular_midi(bend.s, 0xe0, 0, 0);
  assert.ok(Math.abs(bend.value() + 1) < 1e-6);
});

test('the first MIDI / Note module sets the pitch bend range', () => {
  for (const [range, expected] of [[undefined, 62], [12, 72], [0, 60]]) {
    const pitch = midiPort('pitch', range === undefined ? {} : { bendRange: range }, 0.001);
    modular_midi(pitch.s, 0x90, 60, 100);
    modular_midi(pitch.s, 0xe0, 127, 127);
    assert.ok(Math.abs(pitch.value() - (60 + (expected - 60) * 8191 / 8192)) < 1e-3, `range ${range}`);
  }
});

test('pressure follows channel aftertouch and per-note polyphonic aftertouch', () => {
  const p = midiPort('pressure');
  modular_midi(p.s, 0x90, 60, 100);
  modular_midi(p.s, 0xa0, 61, 127);
  assert.ok(Math.abs(p.value()) < 1e-9, 'another key does not press this note');
  modular_midi(p.s, 0xa0, 60, 127);
  assert.ok(Math.abs(p.value() - 1) < 1e-6);
  modular_midi(p.s, 0xa0, 60, 0);
  modular_midi(p.s, 0xd0, 32, 0);
  assert.ok(Math.abs(p.value() - 32 / 127) < 1e-6);
});

test('a host-synced Clock pulses on the host beat grid and holds reset while stopped', () => {
  const s = {};
  modular_init(s, 1000);
  modular_set_patch(s, {
    nodes: [
      { id: 'clock', type: 'clock', params: { pulses: 1, duty: 0.25, sync: 1 } },
      { id: 'out', type: 'output', params: { level: 1 } },
    ],
    cables: [{ from: 'clock', port: 'gate', to: 'out', input: 'audio' }],
  });
  const gate = () => { modular_render(s); return Math.round(Math.atanh(s.out_l) * 1000) / 1000; };
  assert.equal(gate(), 0, 'stopped transport keeps the clock low');
  modular_transport(s, 120, true, 1.9); // 2 beats per second: 0.1 beat = 50 samples before the beat
  const pulses = Array.from({ length: 1200 }, gate);
  // Accumulated beat steps may land a sample late on the boundary.
  const first = pulses.indexOf(1), second = pulses.indexOf(1, 300);
  assert.ok(first >= 50 && first <= 51, `first pulse at ${first}`);
  assert.ok(second >= 550 && second <= 551, `second pulse at ${second}`);
  assert.ok(pulses.slice(first, first + 124).every(x => x === 1));
  assert.equal(pulses[first + 130], 0);
});

test('patch effects run on the voice sum, keep ringing after the voices end and only feed effects', () => {
  const s = {};
  modular_init(s, 8000);
  modular_set_patch(s, {
    nodes: [
      { id: 'note', type: 'midi' },
      { id: 'osc', type: 'vco', params: { wave: 0 } },
      { id: 'echo', type: 'echo', params: { time: 100, feedback: 0.5, mix: 1 } },
      { id: 'fx', type: 'fxOutput' },
    ],
    cables: [
      { from: 'note', port: 'pitch', to: 'osc', input: 'pitch' },
      { from: 'osc', port: 'out', to: 'echo', input: 'left' },
      { from: 'echo', port: 'left', to: 'fx', input: 'left' },
    ],
  });
  modular_midi(s, 0x90, 69, 100);
  const level = n => { let peak = 0; for (let i = 0; i < n; i++) { modular_render(s); peak = Math.max(peak, Math.abs(s.out_l)); } return peak; };
  assert.ok(level(790) < 1e-9, 'a fully wet echo is silent before its first repeat');
  assert.ok(level(200) > 0.1);
  modular_midi(s, 0x80, 69, 0);
  level(80); // the voice ends (no envelope) after its short fade
  assert.ok(s.voices.every(v => !v.active));
  assert.ok(level(1600) > 0.01, 'the echo tail continues without voices');

  const node = (id, type) => ({ id, type });
  assert.throws(() => compileModularPatch({ nodes: [node('a', 'reverb'), node('osc', 'vco'), node('out', 'output')],
    cables: [{ from: 'a', port: 'left', to: 'osc', input: 'fm' }] }), /feed only/);
  assert.throws(() => compileModularPatch({ nodes: [...['a', 'b', 'c', 'd', 'e'].map(id => node(id, 'chorus')), node('out', 'fxOutput')],
    cables: [] }), /at most 4/);
  assert.doesNotThrow(() => compileModularPatch({ nodes: [node('out', 'fxOutput')], cables: [] }));
});

test('GM program changes select the Modular port of each GM sound, and drum kits on channel 10', async () => {
  const { gmModularPreset } = await import('../src/presets/modular.js');
  const { GM_PROGRAMS } = await import('../src/presets/gm.js');
  const names = new Set(MODULAR_PRESETS.map(preset => preset.name));
  for (let program = 0; program < 128; program++) {
    const gm = GM_PROGRAMS[program];
    assert.equal(gmModularPreset(program), gm.kind === 'phys' ? gm.preset + ' (Modular)' : gm.preset, gm.name);
    assert.ok(names.has(gmModularPreset(program, 9)));
  }
  assert.equal(gmModularPreset(0, 9), 'AmiSynth Default (Modular)');
  assert.equal(gmModularPreset(25, 9), '808-ish (Modular)');
  assert.equal(gmModularPreset(30, 9), '808-ish (Modular)');
});
