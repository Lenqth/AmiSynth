// A one-shot contour drives the VCA, filter, pitch and (optionally) pulse rate.
// Time changes the long leg of a rise/drop, or both legs of a passing sound.
function transition({ rise, fall, curve, cutoff, sweep, resonance, mode = 0, noise, pink = false, tone,
  wave = 0, octave = 0, span = 0, pulse, room, delay, gain }) {
  const nodes = [], cables = [];
  function node(id, type, params, x, y) {
    nodes.push({ id, type, params, position: { x: 22 + 274 * x, y: 22 + 360 * y } });
  }
  function wire(from, to, input, port = 'out') {
    cables.push({ from, port, to, input });
  }
  function control(id, index, target, key, value, y) {
    node(id, 'macro', { index, from: value * (index === 1 ? 0.5 : 0.25), to: value * (index === 1 ? 2.5 : 1.75) }, 0, y);
    wire(id, target, 'param:' + key);
  }
  node('note', 'midi', {}, 0, 0);
  node('shape', 'functionGen', { rise, fall, curve }, 1, 0);
  wire('note', 'shape', 'trigger', 'gate');
  if (rise >= fall / 5) control('riseTime', 1, 'shape', 'rise', rise, 1);
  if (fall >= rise / 5) control('fallTime', 1, 'shape', 'fall', fall, 2);

  // Stop a rising pitch from diving back down during the short fade at its peak.
  node('travel', 'slew', { rise: 0, fall: rise > 5 * fall ? 0.55 : 0 }, 2, 0);
  wire('shape', 'travel', 'in');
  node('range', 'cv', { scale: sweep / 2 }, 3, 0);
  wire('travel', 'range', 'in');
  node('air', 'noise', { color: pink ? 1 : 0, level: noise }, 3, 1);
  let source = 'air';
  if (tone) {
    node('bend', 'cv', { scale: span }, 3, 2);
    wire('travel', 'bend', 'in');
    node('carrier', 'vco', { wave, octave, level: tone }, 4, 2);
    wire('note', 'carrier', 'pitch', 'pitch');
    wire('bend', 'carrier', 'fm');
    node('blend', 'mix', { a: 1, b: 1 }, 5, 1);
    wire('air', 'blend', 'a');
    wire('carrier', 'blend', 'b');
    source = 'blend';
  }
  node('filter', 'vcf', { cutoff, resonance, mode }, 6, 1);
  wire(source, 'filter', 'audio');
  wire('range', 'filter', 'cutoff');
  control('tone', 2, 'filter', 'cutoff', cutoff, 3);
  control('motion', 3, 'range', 'scale', sweep / 2, 4);
  if (mode === 1) {
    // Round off the top of the high-passed noise before the room and repeats.
    node('soften', 'vcf', { cutoff: 8800, resonance: 0.06 }, 6, 2);
    wire('filter', 'soften', 'audio');
  }
  node('envelope', 'vca', {}, 7, 1);
  wire(mode === 1 ? 'soften' : 'filter', 'envelope', 'audio');
  wire('shape', 'envelope', 'gain');
  let signal = 'envelope';
  if (pulse) {
    const [start, end] = pulse;
    node('speed', 'cv', { scale: end - start, offset: start }, 2, 3);
    wire('shape', 'speed', 'in');
    node('chop', 'lfo', { rate: start, wave: 0, depth: 1 }, 3, 3);
    wire('speed', 'chop', 'param:rate');
    node('depth', 'cv', { scale: 0.48, offset: 0.52 }, 4, 3);
    wire('chop', 'depth', 'in');
    node('pulse', 'vca', {}, 7, 3);
    wire(signal, 'pulse', 'audio');
    wire('depth', 'pulse', 'gain');
    signal = 'pulse';
  }
  node('touch', 'vca', {}, 8, 1);
  wire(signal, 'touch', 'audio');
  wire('note', 'touch', 'gain', 'velocity');
  if (delay) {
    node('repeat', 'echo', { sync: 1, beats: delay, feedback: 0.37, damping: 0.53, pingPong: 1, mix: 0.31 }, 9, 1);
    wire('touch', 'repeat', 'left');
    for (const side of ['left', 'right']) wire('repeat', 'space', side, side);
  } else {
    wire('touch', 'space', 'left');
  }
  node('space', 'reverb', { size: 0.55 + room, damping: 0.48, mix: room }, 10, 1);
  node('out', 'fxOutput', { level: gain }, 11, 1);
  for (const side of ['left', 'right']) wire('space', 'out', side, side);
  // Collapse unused source and effect columns for simple noise sweeps.
  const columns = [...new Set(nodes.map(n => n.position.x))].sort((a, b) => a - b);
  for (const n of nodes) n.position.x = 22 + columns.indexOf(n.position.x) * 274;
  return { nodes, cables, macros: [0.25, 0.5, 0.5], macroNames: ['Time', 'Tone', 'Sweep'] };
}

function bank(subgenre, tags, entries) {
  return entries.map(([name, description, settings]) => ({
    name, description, category: 'Transition FX', subgenre, tags, source: 'Modular FX',
    patch: () => transition(settings),
  }));
}

export const TRANSITION_FX = [
  ...bank('Risers', 'riser uplifter build up reverse swell ライザー 上昇', [
    ['White Ascent', 'A white noise build that opens over two seconds.',
      { rise: 2, fall: 0.026, curve: -0.29, cutoff: 440, sweep: 4, resonance: 0.28, noise: 0.57, room: 0.14, gain: 0.62 }],
    ['Runway Lights', 'A bright saw climbs two octaves through a thin layer of air.',
      { rise: 1.5, fall: 0.022, curve: 0.19, cutoff: 610, sweep: 2.8, resonance: 0.16, noise: 0.22, tone: 0.31, wave: 1, octave: -1, span: 2, room: 0.19, gain: 1 }],
    ['Steam Valve', 'A quick narrow hiss rushes up to the cut.',
      { rise: 0.75, fall: 0.015, curve: -0.12, cutoff: 870, sweep: 2.4, resonance: 0.44, mode: 2, noise: 0.45, room: 0.08, gain: 0.74 }],
    ['Reverse Halo', 'A soft reverse cymbal with a long shimmering room.',
      { rise: 1, fall: 0.046, curve: 0.38, cutoff: 6500, sweep: -2, resonance: 0.18, mode: 1, noise: 0.41, room: 0.39, gain: 0.91 }],
    ['Orbital Lift', 'A high sine emerges over a rising pink noise bed.',
      { rise: 2, fall: 0.055, curve: -0.19, cutoff: 280, sweep: 3.6, resonance: 0.38, pink: true, noise: 0.34, tone: 0.19, span: 2.5, room: 0.32, delay: 2, gain: 0.99 }],
  ]),
  ...bank('Downlifters', 'downlifter downer fall wash ダウンリフター 下降', [
    ['White Landing', 'A broad white tail settles into the next bar.',
      { rise: 0.004, fall: 2, curve: -0.35, cutoff: 560, sweep: 3.5, resonance: 0.12, noise: 0.61, room: 0.21, gain: 0.74 }],
    ['Jet Wake', 'A falling resonant band with a short room.',
      { rise: 0.018, fall: 1.5, curve: -0.18, cutoff: 285, sweep: 3.9, resonance: 0.49, mode: 2, noise: 0.54, room: 0.12, gain: 0.69 }],
    ['Power Cut', 'A saw motor spins down abruptly.',
      { rise: 0.002, fall: 0.81, curve: 0.27, cutoff: 730, sweep: 2, resonance: 0.18, pink: true, noise: 0.19, tone: 0.36, wave: 1, octave: -2, span: 3.2, room: 0.08, gain: 0.92 }],
    ['Winter Dust', 'A high, thin tail that leaves the bass clear.',
      { rise: 0.041, fall: 1.81, curve: 0.15, cutoff: 5200, sweep: -1.5, resonance: 0.16, mode: 1, pink: true, noise: 0.69, room: 0.31, delay: 1, gain: 1.2 }],
    ['Falling Star', 'A descending triangle trails dotted echoes.',
      { rise: 0.009, fall: 1.2, curve: 0.37, cutoff: 970, sweep: 2.2, resonance: 0.26, noise: 0.09, tone: 0.38, wave: 3, span: 2.7, room: 0.29, delay: 2, gain: 1.31 }],
  ]),
  ...bank('Whooshes', 'whoosh swoosh flyby pass sweep 通過 スイープ', [
    ['Silk Pass', 'A soft symmetric sweep for a scene change.',
      { rise: 0.51, fall: 0.51, curve: -0.27, cutoff: 410, sweep: 3.1, resonance: 0.22, pink: true, noise: 0.81, room: 0.12, gain: 0.56 }],
    ['Blade Zip', 'Very short bright band-pass swipe.',
      { rise: 0.095, fall: 0.16, curve: -0.21, cutoff: 890, sweep: 2.5, resonance: 0.55, mode: 2, noise: 0.64, room: 0.08, gain: 0.91 }],
    ['Tunnel Rush', 'Low air rises quickly then recedes into a tunnel.',
      { rise: 0.36, fall: 1.29, curve: 0.11, cutoff: 95, sweep: 3.6, resonance: 0.59, pink: true, noise: 0.67, room: 0.36, gain: 0.95 }],
    ['Foil Turn', 'A reverse filter arc with a whistle at the centre.',
      { rise: 0.71, fall: 0.33, curve: -0.31, cutoff: 4700, sweep: -2.5, resonance: 0.65, mode: 2, noise: 0.52, room: 0.16, gain: 0.9 }],
    ['Neon Pass', 'A two-way pitched flyby with stereo repeats.',
      { rise: 0.26, fall: 0.59, curve: -0.34, cutoff: 610, sweep: 2.8, resonance: 0.24, noise: 0.33, tone: 0.24, wave: 3, span: 1.6, room: 0.18, delay: 1, gain: 1.14 }],
  ]),
  ...bank('Bass Drops', 'sub drop impact boom bass dive サブドロップ 低音', [
    ['Floor Sink', 'Clean sine drop. Start around middle C.',
      { rise: 0.004, fall: 1.57, curve: 0.09, cutoff: 155, sweep: 1.5, resonance: 0.13, noise: 0.04, tone: 0.54, octave: -3, span: 1.9, room: 0.06, gain: 0.65 }],
    ['Iron Hatch', 'A short gritty low slam.',
      { rise: 0.002, fall: 0.58, curve: 0.81, cutoff: 205, sweep: 2.7, resonance: 0.34, pink: true, noise: 0.33, tone: 0.6, wave: 1, octave: -3, span: 1.7, room: 0.14, gain: 1.1 }],
    ['Under Ice', 'Slow triangular dive with a dark room.',
      { rise: 0.026, fall: 2, curve: 0.19, cutoff: 230, sweep: 1.8, resonance: 0.12, pink: true, noise: 0.26, tone: 0.54, wave: 3, octave: -3, span: 1.2, room: 0.28, gain: 0.87 }],
    ['Broken Lift', 'Square bass with a decelerating pulse.',
      { rise: 0.013, fall: 1.29, curve: 0.43, cutoff: 155, sweep: 2.3, resonance: 0.28, noise: 0.19, tone: 0.33, wave: 2, octave: -3, span: 1.6, pulse: [3, 11], room: 0.16, gain: 1.14 }],
    ['Submarine Bell', 'A low round sonar drop with short repeats.',
      { rise: 0.012, fall: 0.69, curve: -0.2, cutoff: 240, sweep: 1.9, resonance: 0.25, noise: 0.11, tone: 0.49, octave: -2, span: 1.8, room: 0.23, delay: 1, gain: 0.88 }],
  ]),
  ...bank('Lasers', 'laser zap blip sci-fi space dub レーザー 電子音', [
    ['Ray Gun', 'A short steep electronic zap.',
      { rise: 0.001, fall: 0.24, curve: 0.56, cutoff: 1120, sweep: 2.2, resonance: 0.17, noise: 0.12, tone: 0.41, octave: -1, span: 4, room: 0.09, gain: 1 }],
    ['Dub Beacon', 'A falling square chirp with dotted ping-pong echoes.',
      { rise: 0.002, fall: 0.33, curve: -0.11, cutoff: 750, sweep: 2.1, resonance: 0.19, noise: 0.05, tone: 0.31, wave: 2, span: 1.5, room: 0.22, delay: 2, gain: 1.32 }],
    ['Plasma Ricochet', 'A rising saw zap that ricochets between the speakers.',
      { rise: 0.19, fall: 0.013, curve: 0.19, cutoff: 580, sweep: 3.2, resonance: 0.41, noise: 0.13, tone: 0.39, wave: 1, octave: -1, span: 3, room: 0.15, delay: 7, gain: 1.35 }],
    ['Tractor Beam', 'A pulsed descending beam with a long echo.',
      { rise: 0.021, fall: 1.31, curve: -0.24, cutoff: 810, sweep: 1.7, resonance: 0.21, pink: true, noise: 0.18, tone: 0.41, wave: 3, span: 2, pulse: [6, 13], room: 0.25, delay: 1, gain: 1.48 }],
    ['Data Spark', 'A tiny upward chirp for glitch edits.',
      { rise: 0.084, fall: 0.009, curve: -0.23, cutoff: 2400, sweep: 1.5, resonance: 0.21, noise: 0.19, tone: 0.26, octave: 1, span: 1.2, room: 0.07, gain: 1.04 }],
  ]),
  ...bank('Pulse FX', 'pulse stutter chopper build roll glitch 連打 パルス', [
    ['Rotor Start', 'Accelerating filtered air for a two-second build.',
      { rise: 2, fall: 0.019, curve: -0.19, cutoff: 510, sweep: 3.5, resonance: 0.38, noise: 0.68, pulse: [4, 12], room: 0.09, gain: 0.84 }],
    ['Clock Collapse', 'Rapid chops slow down through a descending band.',
      { rise: 0.006, fall: 1.6, curve: -0.35, cutoff: 540, sweep: 2.9, resonance: 0.51, mode: 2, noise: 0.68, pulse: [2, 10], room: 0.19, gain: 0.92 }],
    ['Alarm Ladder', 'A pulsing pitched build with eighth-note repeats.',
      { rise: 1.5, fall: 0.031, curve: 0.19, cutoff: 820, sweep: 1.8, resonance: 0.22, noise: 0.13, tone: 0.33, wave: 2, octave: -1, span: 1.3, pulse: [3, 9], room: 0.17, delay: 1, gain: 0.92 }],
    ['Static Flutter', 'A soft flutter that crosses the downbeat.',
      { rise: 0.83, fall: 0.83, curve: -0.16, cutoff: 850, sweep: 2.3, resonance: 0.15, pink: true, noise: 0.86, pulse: [7, 14], room: 0.29, gain: 0.98 }],
    ['Radar Trail', 'A pulsing sine bends down and up in stereo echoes.',
      { rise: 0.42, fall: 0.91, curve: 0.29, cutoff: 1550, sweep: -1.4, resonance: 0.39, noise: 0.18, tone: 0.4, octave: 1, span: -1.3, pulse: [6, 12], room: 0.24, delay: 2, gain: 1.22 }],
  ]),
];
