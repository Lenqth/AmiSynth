import { integratedLoudness } from './loudness.js';
import { modular_init, modular_set_patch, modular_midi, modular_render, modular_transport } from '../dsp/modular.js';

// Times are quarter notes. A short tap deliberately lets the FX contour finish.
export function previewNotes({ role, category }) {
  if (category === 'Transition FX') return [[0, 60, 0.15]];
  if (category === 'Orchestra Hits') return [[0, 55, 1], [2, 60, 1]];
  if (category === 'Drum Kits') return [36, 38, 39, 42, 46, 42, 48, 55].map((key, i) => [i / 2, key, 0.25]);
  if (category === 'Drum Hits') return [[0, 36, 0.4, 75], [1, 36, 0.4, 112]];
  if (['Drum Loops', 'Rhythm', 'Sequence', 'Arp'].includes(role)) return [[0, 48, 4]];
  if (role === 'Bass') return [[0, 40, 0.8], [1, 47, 0.4], [1.5, 52, 0.4], [2, 40, 1.5]];
  if (['Pad', 'Keys', 'Strings', 'Organ'].includes(role)) return [55, 62, 70].map(key => [0, key, 3.5]);
  return [[0, 60, 0.7], [1, 67, 0.7], [2, 63, 1.5]];
}

// Render off the live graph. Yield between batches to allow cancellation even
// in the embedded editor, where the document cannot load a worker from disk.
export async function renderPreview(preset, cancelled = () => false, notes = previewNotes(preset)) {
  const rate = 24000, bpm = preset.bpm ?? 120;
  const state = {};
  modular_init(state, rate);
  modular_set_patch(state, preset.patch());
  modular_transport(state, bpm, true, 0);
  const at = beat => Math.round(beat * rate * 60 / bpm);
  const events = notes.flatMap(([start, key, duration, velocity = 103]) => [
    [at(start), 144, key, velocity], [at(start + duration), 128, key, 0],
  ]).sort((a, b) => a[0] - b[0]);
  const length = Math.max(rate * 3, events.at(-1)[0] + rate * 0.65);
  const left = new Float32Array(length), right = new Float32Array(length);
  let peak = 0, next = 0, deadline = performance.now() + 16;
  for (let i = 0; i < length; i++) {
    if (!(i % 256) && performance.now() > deadline) {
      await new Promise(resolve => setTimeout(resolve, 0));
      if (cancelled()) return null;
      deadline = performance.now() + 16;
    }
    while (events[next]?.[0] === i) {
      const [, status, key, velocity] = events[next++];
      modular_midi(state, status, key, velocity);
    }
    modular_render(state);
    const fade = Math.min(1, (length - 1 - i) / (rate * 0.09));
    left[i] = state.out_l * fade;
    right[i] = state.out_r * fade;
    peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
  }
  if (!Number.isFinite(peak) || !peak) throw Error('No preview signal');
  return { left, right, rate, peak };
}

// The peak ceiling also applies to unmatched clips. Never change the patch.
export function previewGain({ left, right, rate, peak }, matched) {
  const lufs = matched ? integratedLoudness(left, right, rate) : NaN;
  const gain = Number.isFinite(lufs) ? 10 ** ((-22 - lufs) / 20) : 1;
  return Math.min(4, 0.65 / peak, gain);
}
