import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MODULAR_PRESETS } from '../src/dsp/modular.js';
import { previewNotes, previewGain, renderPreview } from '../src/lib/modular-preview.js';

test('Browser previews use role-specific notes, finish FX and leave the source intact', async () => {
  const fx = MODULAR_PRESETS.find(p => p.name === 'White Ascent');
  const before = fx.patch();
  assert.equal(previewNotes(fx).length, 1);
  assert.equal(previewNotes({ role: 'Pad' }).length, 3);
  assert.equal(previewNotes({ category: 'Drum Kits' }).length, 8);
  const clip = await renderPreview(fx);
  const { left, rate, peak } = clip;
  assert.ok(previewGain(clip, true) * peak <= 0.651);
  assert.equal(previewGain({ ...clip, peak: 1 }, false), 0.65);
  assert.ok(peak > 0 && left.slice(rate, rate * 2).some(x => Math.abs(x) > 0.01));
  assert.ok(left.at(-1) === 0);
  assert.deepEqual(fx.patch(), before);
});
