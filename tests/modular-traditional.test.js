import { test } from 'node:test';
import assert from 'node:assert/strict';
import { modular_init, modular_midi, modular_render, modular_set_patch, compileModularPatch, modularPresetIndex, searchModularPresets } from '../src/dsp/modular.js';

test('Traditional instruments append after existing patches and recall their own rack', () => {
  const rows = searchModularPresets('', 'Traditional').filter(r => r.preset.source === 'Traditional');
  assert.equal(rows.length, 24);
  assert.equal(rows[0].index, 585);
  assert.equal(new Set(rows.map(({ preset }) => preset.subgenre)).size, 6);
  for (const { preset, index } of rows) {
    const patch = compileModularPatch(preset.patch()).patch;
    assert.equal(modularPresetIndex(patch), index, preset.name);
    assert.ok(patch.nodes.some(n => ['physString', 'physWind', 'physBowed', 'modal'].includes(n.type)));
  }
});

test('Traditional aliases combine with the region and instrument selectors', () => {
  for (const [query, region, role, name] of [
    ['雅楽 篳篥', 'Japan', 'Winds', 'Hichiriki'],
    ['民族楽器 サロード', 'South Asia', 'Pluck', 'Sarod'],
    ['ウード', 'West Asia', 'Pluck', 'Oud'],
    ['ムビラ', 'Africa', 'Mallets', 'Mbira'],
    ['ケーナ', 'Latin America', 'Winds', 'Quena'],
    ['スウェーデン', 'Europe', 'Strings', 'Nyckelharpa'],
  ]) {
    assert.deepEqual(searchModularPresets(query, 'Traditional', region, role).map(r => r.preset.name), [name]);
  }
});

test('Sho projects the second and fourth partials and responds to breath controls', () => {
  const [{ preset, index }] = searchModularPresets('合竹', 'Traditional');
  assert.equal(preset.name, 'Sho');
  assert.equal(index, 588);
  const rate = 24000;
  function spectrum(key, control) {
    const s = {};
    modular_init(s, rate);
    modular_set_patch(s, preset.patch());
    modular_midi(s, 144, key, 100);
    if (control) modular_midi(s, ...control);
    const w = 2 * Math.PI * 440 * 2 ** ((key - 69) / 12) / rate;
    const samples = new Float32Array(rate / 4);
    for (let i = -rate / 2; i < samples.length; i++) {
      modular_render(s);
      if (i >= 0) samples[i] = s.out_l;
    }
    return [1, 2, 3, 4].map(h => {
      let re = 0, im = 0;
      samples.forEach((x, i) => {
        re += x * Math.cos(h * w * i);
        im += x * Math.sin(h * w * i);
      });
      return Math.hypot(re, im) * 2 / samples.length;
    });
  }
  for (const key of [69, 76, 81]) {
    const [base, second, third, fourth] = spectrum(key);
    assert.ok(second > base && fourth > base && fourth > third, String(key));
  }
  const normal = spectrum(69);
  for (const control of [[208, 127, 0], [176, 1, 127]]) {
    assert.ok(spectrum(69, control)[3] > 1.15 * normal[3]);
  }
});
