import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileModularPatch, MODULAR_PRESETS, modular_init, modular_midi, modular_render, modular_set_patch,
  modular_transport, modularPresetIndex, searchModularPresets } from '../src/dsp/modular.js';

const rate = 12000;
const kit = MODULAR_PRESETS.find(p => p.name === 'Kit - House');
function start(patch) {
  const state = {};
  modular_init(state, rate);
  modular_set_patch(state, patch);
  return state;
}

function peak(s, length) {
  let value = 0;
  for (let i = 0; i < length; i++) {
    modular_render(s);
    value = Math.max(value, Math.abs(s.out_l), Math.abs(s.out_r));
  }
  return value;
}

test('All drum banks compile without clamping, recall and respond to velocity', () => {
  const drums = MODULAR_PRESETS.filter(p => p.source === 'Modular Drums');
  assert.equal(drums.length, 80);
  assert.equal(searchModularPresets('', 'Drum Loops', 'UK Garage').length, 3);
  assert.equal(searchModularPresets('808', 'Drum Hits', 'Kick').length, 1);
  for (const p of drums) {
    const raw = p.patch(), { patch } = compileModularPatch(raw);
    assert.equal(MODULAR_PRESETS[modularPresetIndex(patch)], p, p.name);
    for (const [i, node] of raw.nodes.entries()) {
      for (const [key, value] of Object.entries(node.params))
        assert.equal(patch.nodes[i].params[key], value, p.name + ' ' + node.id + '.' + key);
    }
    const s = start(patch);
    assert.equal(peak(s, 128), 0);
    modular_midi(s, 0x90, 36, 110);
    const high = peak(s, 1200);
    assert.ok(high > 0.01 && high < 1, p.name);
    const quiet = start(patch);
    modular_midi(quiet, 0x90, 36, 27);
    assert.ok(peak(quiet, 1200) < high, p.name);
  }
});

test('Drum Map splits raw notes, follows key edits, layers duplicates and ignores pitch bend', () => {
  for (const p of MODULAR_PRESETS.filter(p => p.category === 'Drum Kits')) {
    const s = start(p.patch());
    const map = s.graph.nodes.findIndex(n => n.type === 'drumMap');
    const keys = s.graph.nodes[map].params;
    for (const [lane, key] of Object.entries(keys)) {
      modular_midi(s, 0x90, key, 101);
      modular_midi(s, 0xe0, 127, 127);
      modular_render(s);
      const voice = s.voices.find(v => v.keyDown && v.note === key);
      for (const port of Object.keys(keys)) assert.equal(voice.signals[map][port], Number(lane === port));
      const drum = s.graph.nodes.findIndex(n => n.id === lane);
      assert.equal(voice.stages[drum].mode, 1);
      modular_midi(s, 0x80, key, 0);
      modular_render(s);
      assert.equal(voice.signals[map][lane], 0);
    }
  }
  const patch = kit.patch();
  patch.nodes.find(n => n.type === 'drumMap').params = { clap: 60, snare: 60 };
  const s = start(patch);
  modular_midi(s, 0x90, 38, 100);
  assert.equal(peak(s, 100), 0);
  modular_midi(s, 0x90, 60, 100);
  modular_render(s);
  const gates = s.voices[1].signals[s.graph.nodes.findIndex(n => n.type === 'drumMap')];
  assert.equal(gates.snare + gates.clap, 2);
});

test('Only a newer closed hat on the same channel chokes the open tail', () => {
  const s = start(kit.patch());
  const map = s.graph.nodes.findIndex(n => n.type === 'drumMap');
  const open = s.graph.nodes.findIndex(n => n.id === 'open');
  modular_midi(s, 0x90, 42, 100);
  modular_midi(s, 0x90, 46, 100);
  modular_render(s);
  const tail = s.voices[1];
  modular_midi(s, 0x80, 46, 0);
  modular_midi(s, 0x91, 42, 100);
  peak(s, 120);
  assert.equal(tail.signals[map].choke, 0);
  modular_midi(s, 0x90, 42, 100);
  modular_render(s);
  assert.equal(tail.signals[map].choke, 1);
  peak(s, 480);
  assert.equal(tail.stages[open].mode, 0);
});

test('Swing delays alternate pulses without drift, tracks tempo and resets with the key', () => {
  const p = MODULAR_PRESETS.find(p => p.name === 'Beat - UK Garage - 2-Step');
  const patch = p.patch();
  const idx = patch.nodes.findIndex(n => n.type === 'gatedClock');
  for (const bpm of [100, 150]) {
    const s = start(patch);
    modular_transport(s, bpm, true, 0);
    modular_midi(s, 0x90, 36, 100);
    const period = rate * 60 / (4 * bpm);
    const edges = [];
    let last = 0;
    for (let i = 0; i < 16 * period; i++) {
      modular_render(s);
      const { gate, phase } = s.voices[0].signals[idx];
      assert.ok(phase >= 0 && phase < 1);
      if (gate && !last) edges.push(i);
      last = gate;
    }
    assert.equal(edges.length, 16);
    edges.forEach((at, i) => assert.ok(Math.abs(at - period * (i + (i % 2 ? 0.28 : 0))) <= 1));
    modular_midi(s, 0x80, 36, 0);
    modular_render(s);
    assert.equal(s.voices[0].signals[idx].reset, 1);
    modular_midi(s, 0x90, 36, 100);
    modular_render(s);
    assert.equal(s.voices[0].signals[idx].phase, 0);
  }
});

test('Swing changes take effect at the next pair, even during the first pulse', () => {
  const patch = MODULAR_PRESETS.find(p => p.name === 'Beat - UK Garage - 2-Step').patch();
  const s = start(patch);
  const idx = patch.nodes.findIndex(n => n.type === 'gatedClock');
  modular_transport(s, 150, true, 0);
  modular_midi(s, 0x90, 36, 100);
  const edges = [];
  let last = 0;
  for (let i = 0; i < 4800; i++) {
    if (i === 100) s.graph.patch.macros[3] = 0;
    modular_render(s);
    const gate = s.voices[0].signals[idx].gate;
    if (gate && !last) edges.push(i);
    last = gate;
  }
  assert.equal(edges.length, 4);
  [0, 1536, 2400, 3600].forEach((at, i) => assert.ok(Math.abs(at - edges[i]) <= 1));
});
