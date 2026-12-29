import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileModularPatch, modularPresetIndex, searchModularPresets } from '../src/dsp/modular.js';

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
