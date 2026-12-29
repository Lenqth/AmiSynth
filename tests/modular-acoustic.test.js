import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  compileModularPatch, modularPresetIndex, searchModularPresets,
  modular_init, modular_midi, modular_render, modular_set_patch,
} from '../src/dsp/modular.js';

const models = searchModularPresets('', 'Traditional').filter(r => r.preset.source === 'Acoustic Models');

test('Acoustic racks append without replacing any original Traditional slot', () => {
  assert.equal(models.length, 26);
  assert.equal(models[0].index, 609);
  for (const { preset, index } of models) {
    const { patch } = compileModularPatch(preset.patch());
    assert.equal(modularPresetIndex(patch), index, preset.name);
  }
  assert.equal(searchModularPresets('津軽三味線', 'Traditional')[0].preset.name, 'Tsugaru Snap');
  assert.equal(searchModularPresets('口琴', 'Traditional').length, 2);
});

function play(patch, rate = 12000, key = 64) {
  const state = {};
  modular_init(state, rate);
  modular_set_patch(state, patch);
  modular_midi(state, 144, key, 98);
  return state;
}

test('Articulation gates repeat and release, strums stagger and scales retain fractional pitch', () => {
  function signal(type, params, port, key = 64) {
    const state = play({
      nodes: [{ id: 'note', type: 'midi' }, { id: 'shape', type, params }, { id: 'out', type: 'output' }],
      cables: [...(type === 'microtuning' ? ['pitch'] : type === 'tremoloPicker' ? ['gate'] : ['pitch', 'gate'])
        .map(input => ({ from: 'note', port: input, to: 'shape', input })),
      { from: 'shape', port: 'out', to: 'out', input: 'audio' }],
    }, 12000, key);
    const index = state.graph.nodes.findIndex(n => n.id === 'shape');
    return Array.from({ length: 3000 }, () => {
      modular_render(state);
      return state.voices[0].signals[index][port];
    });
  }
  const tremolo = signal('tremoloPicker', { speed: 10, width: .5 }, 'out');
  assert.deepEqual([tremolo[20], tremolo[800], tremolo[1250]], [1, 0, 1]);
  const strum = key => signal('strummer', { spacing: 12 }, 'out', key).findIndex(v => v > 0);
  assert.ok(strum(60) < strum(64) && strum(64) < strum(67));
  const grace = signal('ornament', { interval: 2, time: 50 }, 'out');
  assert.deepEqual([grace[0], grace[700]], [66, 64]);
  const slide = signal('expressiveSlide', { depth: -3, time: 125 }, 'out');
  assert.ok(slide[0] < slide[500] && slide[500] < slide[1500] && slide[1500] === 64);
  assert.ok(Math.abs(signal('microtuning', { note4: -13.69 }, 'out')[0] - 63.8631) < 1e-5);
});

test('Silk Courses bends the held pitch without retriggering the strum', () => {
  const preset = models.find(({ preset }) => preset.name === 'Silk Courses').preset;
  const state = play(preset.patch(), 48000, 61);
  const strummer = state.graph.nodes.findIndex(n => n.type === 'strummer');
  const midi = state.graph.nodes.findIndex(n => n.type === 'midi');
  const gates = [];
  for (let i = 0; i < 1200; i++) {
    if (i === 240) modular_midi(state, 0xe0, 0, 80); // +50 cents at the default 2-semitone range
    if (i === 1000) modular_midi(state, 0x80, 61, 0);
    modular_render(state);
    gates.push(state.voices[0].signals[strummer].out);
    if (i === 240) assert.equal(state.voices[0].signals[midi].pitch, 61.5);
  }
  assert.ok(gates.slice(0, 1000).every(gate => gate === 1), "held gate must not drop");
  assert.ok(gates.slice(1000).every(gate => gate === 0), "note-off must release the gate");
});

test('Acoustic patches sound, respond safely to pressure, and release', () => {
  for (const { preset } of models) {
    const state = play(preset.patch());
    let peak = 0;
    for (let i = 0; i < 12000 * 15; ++i) {
      if (i === 1200) modular_midi(state, 208, 105, 0);
      if (i === 4200) modular_midi(state, 128, 64, 0);
      modular_render(state);
      peak = Math.max(peak, Math.abs(state.out_l), Math.abs(state.out_r));
      if (i > 4200 && !state.voices[0].active) break;
    }
    assert.ok(peak > .001 && peak < .99, preset.name + ' peak ' + peak);
    assert.ok(!state.voices.some(v => v.active), preset.name);
  }
});
