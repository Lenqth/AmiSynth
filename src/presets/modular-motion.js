// Articulations are shared across banks. Each instrument chooses its own
// oscillator, filter and optional insert. Motion patches use a beat envelope.
const shapes = {
  Keys: [0.008, 0.72, 0.19, 0.39],
  Pad: [0.34, 0.75, 0.72, 0.83],
  Bass: [0.006, 0.25, 0.57, 0.093],
  Lead: [0.014, 0.29, 0.73, 0.19],
  Pluck: [0.004, 0.47, 0, 0.21],
  Mallets: [0.003, 0.78, 0, 0.44],
  Chord: [0.022, 0.34, 0.49, 0.28],
};
const fm = (modRatio, index, ratio = 1) => ['fmOperator', { modRatio, index, ratio, level: 0.48 }];
const saw = (detune, blend) => ['superSaw', { detune, blend, level: 0.49 }];
const vowel = (vowel, shift, mix) => ['formant', { vowel, shift, mix }];
const chop = (beats, depth, recover) => ['volumeShaper', { beats, depth, recover }];
const chip = (bits, hold, mix) => ['bitCrusher', { bits, hold, mix }];
const glue = ['compressor', { threshold: -17, ratio: 3, makeup: 3 }];
const stride = [0, 1, 0.37, 0.1, 0.9, 0.25, 0.12, 0.04, 0];
const lilt = [0, 0.09, 0.7, 1, 0.56, 0.71, 0.35, 0.21, 0];
const skip = [0, 1, 0.09, 0.06, 0.16, 0.95, 0.41, 0.03, 0];

function build({ role, source, cutoff, insert, room, gain, rhythm }) {
  const nodes = [], cables = [];
  function add(id, type, params, x, y = 0) {
    nodes.push({ id, type, params, position: { x: 22 + x * 274, y: 22 + y * 420 } });
  }
  function link(from, to, input, port = 'out') { cables.push({ from, port, to, input }); }
  const names = [];
  function control(label, id, key, value, span) {
    const index = names.push(label);
    add('control' + index, 'macro', { index, from: value - span, to: value + span }, 0, index + 1);
    link('control' + index, id, 'param:' + key);
  }
  const [attack, decay, sustain, release] = shapes[role];
  add('note', 'midi', {}, 0);
  add('osc', ...source, 1);
  link('note', 'osc', 'pitch', 'pitch');
  add('shape', 'adsr', { attack, decay, sustain, release, curve: 1 }, 1, 1);
  link('note', 'shape', 'gate', 'gate');
  add('filter', 'vcf', { cutoff, keytrack: 0.47, resonance: 0.22 }, 2);
  link('osc', 'filter', 'audio');
  link('note', 'filter', 'pitch', 'pitch');
  link('shape', 'filter', 'cutoff');
  if (source[0] === 'fmOperator') link('shape', 'osc', 'index');
  control('Tone', 'filter', 'cutoff', cutoff, Math.round(cutoff * 0.7));
  if (source[0] === 'fmOperator') control('FM', 'osc', 'index', source[1].index, Math.min(source[1].index, 4));
  else control('Detune', 'osc', 'detune', source[1].detune, Math.min(source[1].detune, 22));
  control('Decay', 'shape', 'decay', decay, decay * 0.88);
  add('amp', 'vca', {}, 3);
  link('filter', 'amp', 'audio');
  link('shape', 'amp', 'gain');
  let signal = 'amp', column = 4;
  if (rhythm) {
    const [duration, points] = rhythm;
    add('movement', 'mseg', { duration, loop: 1, sync: 1,
      ...Object.fromEntries(points.map((v, i) => ['point' + i, v])) }, 3, 1);
    link('note', 'movement', 'gate', 'gate');
    add('pulse', 'vca', {}, column++);
    link(signal, 'pulse', 'audio');
    link('movement', 'pulse', 'gain');
    signal = 'pulse';
  }
  if (insert) {
    add('color', ...insert, column++);
    link(signal, 'color', 'audio');
    signal = 'color';
    if (insert[0] === 'formant') control('Vowel', 'color', 'vowel', insert[1].vowel, Math.min(insert[1].vowel, 4 - insert[1].vowel));
  }
  add('touch', 'vca', {}, column++);
  link(signal, 'touch', 'audio');
  link('note', 'touch', 'gain', 'velocity');
  add('space', 'reverb', { size: 0.66, damping: 0.48, mix: room }, column++);
  link('touch', 'space', 'left');
  add('out', 'fxOutput', { level: gain }, column);
  for (const side of ['left', 'right']) link('space', 'out', side, side);
  return { nodes, cables, macroNames: names, macros: names.map(() => 0.5) };
}

function bank(subgenre, tags, sounds) {
  return sounds.map(([name, role, source, cutoff, insert, room, gain, rhythm]) => ({
    name, role, category: 'Motion Synth', subgenre, tags, source: 'Motion Synth',
    description: [role, source[0] === 'fmOperator' ? 'FM' : 'Supersaw', insert?.[0],
      rhythm && ('Hold for a ' + rhythm[0] + '-beat pattern')].filter(Boolean).join(' · '),
    patch: () => build({ role, source, cutoff, insert, room, gain, rhythm }),
  }));
}

export const MOTION_PRESETS = [
  ...bank('Vintage FM', 'digital retro fm エフエム', [
    ['Suitcase Tines', 'Keys', fm(3, 2.15), 1750, glue, 0.19, 0.45],
    ['Porcelain Rain', 'Mallets', fm(3.53, 3.8, 2), 3400, null, 0.31, 0.67],
    ['Neon Thumb', 'Bass', fm(1, 4.7), 490, glue, 0.04, 0.52],
    ['Lunar Reed', 'Lead', fm(2, 1.6), 1400, vowel(1.3, 0.86, 0.34), 0.17, 0.43],
    ['Wire Harp', 'Pluck', fm(5, 3.9), 2550, null, 0.24, 1.11],
    ['Cloud Terminal', 'Pad', fm(1.003, 2.1), 1530, null, 0.38, 0.38],
  ]),
  ...bank('Future Bass', 'future bass swell supersaw フューチャーベース', [
    ['Folded Skyline', 'Chord', saw(33, 0.97), 1450, chop(1, 0.93, 0.68), 0.26, 0.77],
    ['Laser Sail', 'Lead', saw(18, 0.8), 2150, glue, 0.21, 0.62],
    ['Blush Gate', 'Pad', saw(24, 0.89), 1150, null, 0.29, 0.72, [2, skip]],
    ['Carbon Swell', 'Bass', saw(11, 0.45), 310, chop(1, 0.81, 0.42), 0.05, 1.41],
    ['Ribbon Cut', 'Pluck', saw(28, 0.93), 2800, null, 0.23, 1.96],
    ['Skyline Lilt', 'Chord', saw(39, 1), 1890, vowel(1.8, 1.3, 0.24), 0.32, 0.97, [1, lilt]],
  ]),
  ...bank('Vocal Synth', 'voice formant choir ボーカル 母音', [
    ['Copper Mouth', 'Bass', saw(8, 0.38), 1400, vowel(0.7, 0.71, 0.93), 0.07, 1.73],
    ['Air Choir', 'Pad', saw(25, 0.95), 2950, vowel(2, 1.1, 0.89), 0.37, 0.53],
    ['Answer Back', 'Lead', fm(1, 3.8), 2300, vowel(1.2, 1.2, 0.7), 0.15, 0.78],
    ['Bamboo Syllable', 'Pluck', saw(14, 0.63), 1740, vowel(2.8, 0.94, 0.53), 0.14, 1.96],
    ['Circuit Choir', 'Chord', saw(29, 0.91), 2730, vowel(2.4, 1.11, 0.74), 0.26, 1.37, [2, stride]],
    ['Round Whisper', 'Keys', fm(2, 4.8), 2360, vowel(3.1, 0.78, 0.68), 0.28, 0.99],
  ]),
  ...bank('Chiptune', 'retro pixel arcade game チップチューン', [
    ['Arcade Ramp', 'Lead', saw(4, 0.06), 2300, chip(5, 9, 0.9), 0.04, 0.47],
    ['Coin Rail', 'Mallets', fm(4, 2.2, 2), 3300, chip(6, 6, 0.73), 0.14, 0.64],
    ['Pixel Engine', 'Bass', fm(2, 3.4), 860, chip(4, 11, 0.68), 0.03, 0.55],
    ['Binary Dash', 'Lead', saw(9, 0.41), 1440, chip(5, 11, 0.68), 0.07, 1.05, [1, skip]],
    ['Pocket Quartz', 'Pluck', fm(6.01, 3.2), 3850, chip(6, 7, 0.8), 0.21, 1.19],
    ['Scanline Lake', 'Pad', saw(16, 0.81), 780, chip(6, 22, 0.54), 0.31, 0.37],
  ]),
  ...bank('Industrial', 'metal machine dark grit インダストリアル', [
    ['Blast Furnace', 'Bass', fm(1.43, 6.6), 1250, glue, 0.07, 0.52],
    ['Foundry Strike', 'Mallets', fm(4.19, 5.3), 2330, chip(5, 8, 0.5), 0.35, 1.14],
    ['Corroded Teeth', 'Lead', saw(51, 0.97), 1320, chip(5, 18, 0.72), 0.12, 0.52],
    ['Valve Sequence', 'Bass', saw(17, 0.71), 590, glue, 0.08, 1.32, [1, stride]],
    ['Catwalk Steel', 'Keys', fm(2.73, 6), 1370, chop(0.5, 0.63, 0.49), 0.28, 0.66],
    ['Welded Sky', 'Pad', fm(1.414, 2.75), 1080, chip(7, 15, 0.45), 0.39, 0.32],
  ]),
  ...bank('Lo-Fi', 'dust mellow worn ローファイ', [
    ['Dusted Tines', 'Keys', fm(2.005, 1.3), 910, chip(7, 16, 0.47), 0.22, 0.53],
    ['Cotton Reel', 'Pad', saw(13, 0.67), 425, chop(2, 0.39, 0.69), 0.33, 0.48],
    ['Soft Motor', 'Bass', fm(1, 1.07), 275, glue, 0.02, 0.62],
    ['Dusty Flute', 'Lead', fm(3.01, 0.57), 1160, chip(7, 12, 0.37), 0.32, 0.57],
    ['Cardboard Tick', 'Pluck', saw(7, 0.31), 430, chip(5, 23, 0.42), 0.13, 1.96],
    ['Porch Lantern', 'Chord', saw(18, 0.74), 550, null, 0.23, 0.94, [2, lilt]],
  ]),
];
