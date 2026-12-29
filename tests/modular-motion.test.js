import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileModularPatch, modularPresetIndex, searchModularPresets, modular_init, modular_midi, modular_render, modular_set_patch, modular_transport } from '../src/dsp/modular.js';

export function envelopeSignal(type, params, bpm) {
  const s = {};
  modular_init(s, 8000);
  modular_set_patch(s, {
    nodes: [{ id: 'note', type: 'midi' }, { id: 'shape', type, params }, { id: 'out', type: 'output' }],
    cables: [{ from: 'note', port: 'gate', to: 'shape', input: type === 'mseg' ? 'gate' : 'trigger' },
      { from: 'shape', port: 'out', to: 'out', input: 'audio' }],
  });
  modular_transport(s, bpm, true, 0);
  modular_midi(s, 144, 60, 100);
  return Array.from({ length: 9000 }, (_, i) => {
    if (i === 801) modular_midi(s, 128, 60, 0);
    modular_render(s);
    return s.out_l;
  });
}

test('MSEG scales points by tempo and finishes a tapped cycle', () => {
  const a = envelopeSignal('mseg', { sync: 1 }, 120);
  const b = envelopeSignal('mseg', { sync: 1 }, 60);
  const c = envelopeSignal('mseg', { sync: 0 }, 120);
  assert.deepEqual(b, c);
  for (const [signal, n] of [[a, 4000], [b, 8000]]) {
    assert.ok(Math.abs(signal.indexOf(Math.max(...signal)) - n / 8) <= 1);
    assert.ok(signal[n * 0.75] > 0);
    assert.ok(signal.slice(n + 2).every(x => x === 0));
  }
});

test('Function Generator keeps seconds by default and optionally tracks beats', () => {
  const params = { rise: 0.5, fall: 0.25 };
  const seconds = envelopeSignal('functionGen', params, 120);
  const beats = envelopeSignal('functionGen', { ...params, sync: 1 }, 120);
  assert.deepEqual(seconds, envelopeSignal('functionGen', { ...params, sync: 1 }, 60));
  assert.ok(Math.abs(beats.indexOf(Math.max(...beats)) - 2000) <= 1);
});

test('Motion Synth covers six styles with distinct editable factory patches', () => {
  const matches = searchModularPresets('', 'Motion Synth');
  assert.equal(matches.length, 36);
  assert.equal(new Set(matches.map(({ preset }) => preset.subgenre)).size, 6);
  for (const { preset, index } of matches) {
    const patch = compileModularPatch(preset.patch()).patch;
    assert.equal(modularPresetIndex(patch), index, preset.name);
    assert.ok(patch.nodes.some(n => n.type === 'fmOperator' || n.type === 'superSaw'));
    assert.ok(patch.macroNames.filter(Boolean).length >= 3);
  }
});
