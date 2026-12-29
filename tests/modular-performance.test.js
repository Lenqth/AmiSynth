import {test} from 'node:test';
import assert from 'node:assert/strict';
import { MODULAR_PRESETS, compileModularPatch, performancePatch, modular_init, modular_midi, modular_render, modular_set_patch } from '../src/dsp/modular.js';

test('Performance mappings keep the original attack and fit the rack for every unmapped preset', () => {
  let count = 0;
  for (const preset of MODULAR_PRESETS) {
    const raw = preset.patch();
    if (raw.nodes.some(n => n.type === 'macro')) continue;
    const patch = compileModularPatch(performancePatch(raw)).patch;
    assert.ok(patch.nodes.length <= 32 && patch.macroNames.some(Boolean), preset.name);
    assert.deepEqual(raw, preset.patch());
    const states = [raw, patch].map(p => {
      const state = {};
      modular_init(state, 24000);
      modular_set_patch(state, p);
      modular_midi(state, 144, preset.source === 'Drums' ? 36 : 55, 105);
      return state;
    });
    for (let i = 0; i < 512; i++) {
      for (const s of states) modular_render(s);
      for (const side of ['out_l', 'out_r'])
        assert.ok(Math.abs(states[0][side] - states[1][side]) < 1e-6, preset.name + ' ' + i);
    }
    count++;
  }
  assert.ok(count >= 213);
});
