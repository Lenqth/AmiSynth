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
