import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileModularPatch, modular_init, modular_midi, modular_render, modular_set_patch,
  modularPresetIndex, searchModularPresets } from '../src/dsp/modular.js';

const category = 'Transition FX';

test('Transition FX can be found by use and recalled without changing the patch', () => {
  const hits = searchModularPresets('', category);
  assert.equal(hits.length, 30);
  for (const [group, query] of Object.entries({
    Risers: 'ライザー', Downlifters: 'ダウンリフター', Whooshes: '通過',
    'Bass Drops': 'sub drop', Lasers: 'レーザー', 'Pulse FX': 'pulse',
  })) assert.equal(searchModularPresets(query, category, group).length, 5);

  for (const { preset, index } of hits) {
    const raw = preset.patch();
    const { patch } = compileModularPatch(raw);
    assert.equal(modularPresetIndex(patch), index, preset.name);
    assert.deepEqual(patch.macroNames.slice(0, 3), ['Time', 'Tone', 'Sweep']);
    for (const [i, node] of raw.nodes.entries()) {
      for (const [key, value] of Object.entries(node.params))
        assert.equal(patch.nodes[i].params[key], value, preset.name + ' ' + node.id + '.' + key);
    }
  }
});

// Trigger with a 10 ms tap. Measure output energy in 100 ms windows so the
// direction and timing checks allow for filter transients and reverb tails.
function windows(name, macros, velocity = 106) {
  const [{ preset }] = searchModularPresets(name, category);
  const state = {};
  modular_init(state, 16000);
  const patch = preset.patch();
  if (macros) patch.macros = macros;
  modular_set_patch(state, patch);
  modular_midi(state, 0x90, 60, velocity);
  const bins = new Float64Array(24);
  for (let i = 0; i < bins.length * 1600; i++) {
    if (i === 160) modular_midi(state, 0x80, 60, 0);
    modular_render(state);
    bins[Math.floor(i / 1600)] += state.out_l ** 2 + state.out_r ** 2;
  }
  assert.ok(bins.every(Number.isFinite) && Math.max(...bins) > 0.01, name);
  return bins;
}

test('Short taps finish the sweep and Time moves the peak of a riser', () => {
  const rise = windows('White Ascent');
  const drop = windows('White Landing');
  const fast = windows('White Ascent', [0, 0.5, 0.5]);
  assert.ok(rise[18] > 4 * rise[1] && drop[1] > 4 * drop[18]);
  assert.ok(rise[18] > 4 * rise[23] && fast[8] > 4 * fast[14]);
  assert.ok(rise[18] > 2 * windows('White Ascent', undefined, 45)[18]);
  for (const macros of [[0.25, 0, 0.5], [0.25, 0.5, 0]])
    assert.ok(windows('White Ascent', macros)[18] < 0.8 * rise[18]);
});
