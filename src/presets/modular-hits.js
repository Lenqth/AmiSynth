// Two independently articulated sections. Pitches are offsets from the played
// key in cents, including the small tuning differences between desks.
function ensemble({ low, high, attack, decay, tail, cutoff, strike, room, gain, pulse = false }) {
  const nodes = [], cables = [];
  function node(id, type, params, column, row) {
    nodes.push({ id, type, params, position: { x: 22 + column * 274, y: 22 + row * 350 } });
  }
  function wire(from, to, input, port = 'out') {
    cables.push({ from, port, to, input });
  }
  function macro(id, index, target, param, value) {
    node(id, 'macro', { index, from: value * 0.35, to: value * 2.95 }, 0, index + 1);
    wire(id, target, 'param:' + param);
  }
  node('note', 'midi', {}, 0, 0);
  // A brief settling of the low section's pitch separates the attack from the tail.
  node('lip', 'adsr', { attack: 0.001, decay: 0.105, sustain: 0, release: 0.04, curve: 1 }, 3, 2);
  node('scoop', 'cv', { scale: pulse ? 0.05 : -0.09 }, 3, 3);
  wire('note', 'lip', 'gate', 'gate');
  wire('lip', 'scoop', 'in');
  function section(id, pitches, rise, fall, row) {
    const mix = id + 'Mix', env = id + 'Env';
    node(mix, 'mix4', { a: 0.54, b: 0.44, c: 0.36, d: 0.31 }, 2, row);
    pitches.forEach((cents, i) => {
      const octave = Math.round(cents / 1200), osc = id + i;
      node(osc, 'vco', { octave, detune: cents - octave * 1200, phase: [0, 0.32, 0.81, 0.19][i],
        level: 0.52, wave: pulse && i % 2 ? 2 : 1, pw: 0.39 }, 1, row + i);
      wire('note', osc, 'pitch', 'pitch');
      if (id === 'brass') wire('scoop', osc, 'fm');
      wire(osc, mix, 'abcd'[i]);
    });
    node(env, 'adsr', { attack: rise, decay: fall, sustain: 0, release: fall * 0.48, curve: id === 'strings' && !pulse ? 0 : 1 }, 2, row + 1);
    wire('note', env, 'gate', 'gate');
    node(id, 'vca', {}, 3, row);
    wire(mix, id, 'audio');
    wire(env, id, 'gain');
  }
  section('brass', low, attack, decay, 0);
  section('strings', high, attack * 2.5, pulse ? tail : tail * 0.57, 4);
  node('desks', 'mix', { a: 1, b: 0.62 }, 4, 0);
  wire('brass', 'desks', 'a');
  wire('strings', 'desks', 'b');
  node('filter', 'vcf', { cutoff, keytrack: 0.42, resonance: 0.08 }, 5, 0);
  wire('desks', 'filter', 'audio');
  wire('brassEnv', 'filter', 'cutoff');
  wire('note', 'filter', 'pitch', 'pitch');
  node('touch', 'vca', {}, 6, 0);
  wire('filter', 'touch', 'audio');
  wire('note', 'touch', 'gain', 'velocity');
  node('strike', 'drumVoice', strike, 5, 2);
  wire('note', 'strike', 'trigger', 'gate');
  wire('note', 'strike', 'velocity', 'velocity');
  node('stage', 'mix', { a: 1, b: 0.6 }, 7, 0);
  wire('touch', 'stage', 'a');
  wire('strike', 'stage', 'b');
  node('width', 'chorus', { delay: 13, rate: 0.47, depth: 2.6, mix: pulse ? 0.09 : 0.24 }, 8, 0);
  node('hall', 'reverb', { size: 0.48 + room, damping: 0.51, mix: room }, 9, 0);
  node('out', 'fxOutput', { level: gain }, 10, 0);
  wire('stage', 'width', 'left');
  for (const side of ['left', 'right']) wire('width', 'hall', side, side);
  for (const side of ['left', 'right']) wire('hall', 'out', side, side);
  macro('brightness', 1, 'filter', 'cutoff', cutoff);
  macro('body', 2, 'brassEnv', 'decay', decay);
  macro('bloom', 3, 'stringsEnv', 'decay', pulse ? tail : tail * 0.57);
  macro('impact', 4, 'stage', 'b', 0.6);
  return { nodes, cables, macros: [0.25, 0.25, 0.25, 0.25], macroNames: ['Tone', 'Body', 'Bloom', 'Impact'] };
}

const tom = (tune, decay, level) => ({ sound: 5, tune, decay, level, tone: 0.44 });
const snare = (tune, decay, level) => ({ sound: 1, tune, decay, level, tone: 0.62 });
const crash = (tune, decay, level) => ({ sound: 9, tune, decay, level, tone: 0.37 });
const kick = (tune, decay, level) => ({ sound: 0, tune, decay, level, tone: 0.3, kickSweep: 1.5 });
const octaves = [-1200, -6, 5, 1200], unison = [0, 9, 1192, 1206];
const fifths = [-1200, 0, 702, 1193], crown = [6, 1200, 1908, 2395];
const minor = [0, 307, 695, 1208], major = [0, 393, 705, 1194];

function hit(subgenre, name, description, low, high, options) {
  return { name, category: 'Orchestra Hits', subgenre, description, source: 'Modular Ensemble',
    tags: 'orchestra hit orchestral stab tutti オケヒ オーケストラヒット ' + subgenre,
    patch: () => ensemble({ low, high, ...options }) };
}

export const ENSEMBLE_HITS = [
  hit('Tutti', 'Grand Entrance', 'Full fifths with a low timpani strike and ringing high strings.', fifths, crown,
    { attack: 0.006, decay: 0.56, tail: 0.91, cutoff: 1250, strike: tom(-9, 0.46, 0.43), room: 0.27, gain: 1.09 }),
  hit('Tutti', 'Curtain Call', 'Major fanfare over an octave stack and crash.', octaves, major,
    { attack: 0.011, decay: 0.84, tail: 1.21, cutoff: 1650, strike: crash(-3, 0.51, 0.13), room: 0.31, gain: 0.94 }),
  hit('Tutti', 'Opera Trapdoor', 'Minor chord with a low octave drop and a short drum.', [-2400, -1200, 0, 698], minor,
    { attack: 0.004, decay: 0.69, tail: 0.59, cutoff: 790, strike: tom(-13, 0.34, 0.51), room: 0.24, gain: 1.05 }),
  hit('Tutti', 'Unison Cut', 'Octaves only. Play your own chords in quick succession.', octaves, unison,
    { attack: 0.003, decay: 0.31, tail: 0.38, cutoff: 1110, strike: snare(-5, 0.13, 0.24), room: 0.11, gain: 1.01 }),
  hit('Retro', 'Arcade Victory', 'Bright major triad doubled above a punchy snare.', major, [1200, 1595, 1901, 2405],
    { attack: 0.002, decay: 0.38, tail: 0.27, cutoff: 1900, strike: snare(5, 0.16, 0.4), room: 0.12, gain: 0.83, pulse: true }),
  hit('Retro', 'Tape Punch', 'Band-limited fifths with a low snare for boom bap.', fifths, [0, -19, 721, 1182],
    { attack: 0.008, decay: 0.48, tail: 0.34, cutoff: 530, strike: snare(-9, 0.21, 0.48), room: 0.08, gain: 0.97 }),
  hit('Retro', 'Breakbeat Minor', 'Minor seventh rave stab with a dry kick.', minor, [1000, 1209, 1500, 1900],
    { attack: 0.002, decay: 0.33, tail: 0.55, cutoff: 1570, strike: kick(4, 0.15, 0.29), room: 0.16, gain: 0.95, pulse: true }),
  hit('Retro', 'Pixel Smash', 'Two octaves of square and saw over a pitched tom.', unison, [1190, 1207, 2400, 2411],
    { attack: 0.001, decay: 0.21, tail: 0.17, cutoff: 1920, strike: tom(11, 0.12, 0.4), room: 0.05, gain: 0.71, pulse: true }),
  hit('Brass', 'Tower Horns', 'Low open brass fifths blooming into a cymbal wash.', [-1200, -500, 0, 702], fifths,
    { attack: 0.035, decay: 1.15, tail: 0.81, cutoff: 550, strike: crash(-8, 0.62, 0.11), room: 0.28, gain: 0.89 }),
  hit('Brass', 'Disco Sforzando', 'Snappy octave brass with a short snare. Play syncopated chords.', octaves, [0, 14, 1188, 1211],
    { attack: 0.012, decay: 0.34, tail: 0.24, cutoff: 1400, strike: snare(6, 0.11, 0.18), room: 0.09, gain: 0.54, pulse: true }),
  hit('Brass', 'Big Band Button', 'A dominant ninth with an accented high section.', [0, 400, 700, 1000], [407, 993, 1400, 1900],
    { attack: 0.015, decay: 0.49, tail: 0.64, cutoff: 1410, strike: crash(3, 0.35, 0.19), room: 0.19, gain: 0.92 }),
  hit('Brass', 'Royal Salute', 'Low major chord answered by high fifths and a field snare.', [-1200, -800, -500, 0], crown,
    { attack: 0.024, decay: 0.77, tail: 0.96, cutoff: 1100, strike: snare(-1, 0.32, 0.33), room: 0.23, gain: 0.83 }),
  hit('Strings', 'Rosin Flick', 'Short spiccato octaves for repeated notes.', unison, [11, 1196, 1214, 2391],
    { attack: 0.005, decay: 0.26, tail: 0.35, cutoff: 1780, strike: snare(11, 0.055, 0.16), room: 0.17, gain: 1.12 }),
  hit('Strings', 'Cello Chop', 'Low octave strings with a woody knock.', [-1206, -1193, 0, 7], octaves,
    { attack: 0.015, decay: 0.41, tail: 0.21, cutoff: 710, strike: tom(5, 0.09, 0.19), room: 0.13, gain: 1.09 }),
  hit('Strings', 'Suspended Silk', 'A suspended fourth opens slowly above the initial bow stroke.', fifths, [501, 1193, 1704, 1900],
    { attack: 0.052, decay: 0.65, tail: 1.62, cutoff: 1300, strike: crash(7, 0.42, 0.1), room: 0.39, gain: 0.86 }),
  hit('Strings', 'Knife Cluster', 'High semitone dissonance for a horror sting.', [0, 100, 1206, 1291], [1192, 1305, 2400, 2508],
    { attack: 0.002, decay: 0.46, tail: 0.89, cutoff: 2350, strike: crash(4, 0.24, 0.15), room: 0.31, gain: 0.74 }),
  hit('Impact', 'Vault Slam', 'Deep octaves and a bass drum for trailer downbeats.', [-2400, -1200, -1191, 0], octaves,
    { attack: 0.003, decay: 1.24, tail: 0.52, cutoff: 380, strike: kick(-5, 0.76, 0.55), room: 0.28, gain: 1.05 }),
  hit('Impact', 'Fault Line', 'A low tritone under a widening minor string cluster.', [-2400, -1200, -600, 0], [0, 301, 593, 1214],
    { attack: 0.017, decay: 1.41, tail: 1.59, cutoff: 630, strike: tom(-16, 0.85, 0.62), room: 0.41, gain: 0.82 }),
  hit('Impact', 'Steel Fanfare', 'Stacked fourths with a metallic crash and short low punch.', [-1200, -700, -200, 300], [301, 803, 1301, 1792],
    { attack: 0.004, decay: 0.32, tail: 1.1, cutoff: 1860, strike: crash(-11, 0.76, 0.21), room: 0.33, gain: 0.94 }),
  hit('Impact', 'Final Stamp', 'A clipped fifth with a heavy drum for a hard stop.', fifths, [0, 699, 1200, 1900],
    { attack: 0.002, decay: 0.23, tail: 0.14, cutoff: 930, strike: kick(1, 0.19, 0.56), room: 0.04, gain: 0.82, pulse: true }),
];
