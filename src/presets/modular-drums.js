// Drum Voice layers for individual hits, seven-key kits and clocked grooves.
// Decay is in Drum Voice units: the engine scales it for each type of drum.
const lanes = ['kick', 'snare', 'clap', 'closed', 'open', 'tom', 'perc'];
const ports = ['a', 'b', 'c', 'd'];
const voice = sound => (tune, decay, tone, level) => ({ sound, tune, decay, tone, level });
const kick = (tune, decay, tone, level, kickSweep, kickSweepTime) =>
  ({ ...voice(0)(tune, decay, tone, level), kickSweep, kickSweepTime });
const foldedKick = (...args) => ({ ...kick(...args), fold: true });
const snare = voice(1), clap = voice(2), closed = voice(3), open = voice(4), tom = voice(5);
const rim = voice(6), bell = voice(7), shaker = voice(8), crash = voice(9), ride = voice(10);

function rack() {
  const nodes = [], cables = [];
  const add = (id, type, params, x, y) => {
    const node = { id, type, params, position: { x: 22 + 274 * x, y: 22 + 420 * y } };
    nodes.push(node);
    return node;
  };
  const wire = (from, port, to, input) => cables.push({ from, port, to, input });
  return { nodes, cables, add, wire };
}

// Map a normalized knob around a given centre value.
function control({ add, wire }, id, index, target, param, centre, span, row) {
  add(id, 'macro', { index, from: centre - span, to: centre + span }, 0, row);
  wire(id, 'out', target, 'param:' + param);
}

// Thin out the pitched component of the cymbals. Drive the long-sweep
// hardcore kicks separately so the rest of the kit stays clean.
function route(r, id, params, x, y, mix, port) {
  const { add, wire } = r;
  const { sound, fold } = params;
  if ([3, 4, 9, 10].includes(sound)) {
    const cutoff = sound === 3 ? 4900 : sound === 4 ? 3700 : 2400;
    add(id + 'HP', 'vcf', { mode: 1, cutoff, resonance: 0.15, slope: 1 }, x, y);
    wire(id, 'out', id + 'HP', 'audio');
    wire(id + 'HP', 'out', mix, port);
  } else if (fold) {
    add(id + 'Drive', 'wavefolder', { drive: 8.4, mix: 0.69, shape: 0 }, x, y);
    wire(id, 'out', id + 'Drive', 'in');
    wire(id + 'Drive', 'out', mix, port);
  } else wire(id, 'out', mix, port);
}

function mixLevels(sounds) {
  return Object.fromEntries(ports.map((port, i) => [port, sounds[i]?.fold ? 0.31 : 1]));
}

function hitPatch(layers) {
  const r = rack(), { nodes, cables, add, wire } = r;
  add('note', 'midi', {}, 0, 0);
  add('mix', 'mix4', mixLevels(layers), 3, 0);
  add('out', 'output', { level: 1 }, 4, 0);
  wire('mix', 'out', 'out', 'audio');
  layers.forEach((params, i) => {
    const id = 'layer' + i;
    const { fold, ...drum } = params;
    add(id, 'drumVoice', drum, 1, i * 2);
    wire('note', 'gate', id, 'trigger');
    route(r, id, params, 2, i * 2, 'mix', ports[i]);
    control(r, 'pitch' + i, 1, id, 'tune', params.tune, Math.min(9, 24 - Math.abs(params.tune)), 1 + i * 2);
    control(r, 'tail' + i, 2, id, 'decay', params.decay,
      Math.min(params.decay * 0.72, params.decay - 0.025, 2.5 - params.decay), 2 + i * 2);
  });
  return { nodes, cables, macros: [0.5, 0.5], macroNames: ['Tune', 'Decay'] };
}

function hit(subgenre, name, tags, ...layers) {
  return { name, category: 'Drum Hits', subgenre, tags,
    source: 'Modular Drums', description: 'Play any key. Velocity controls the hit level.',
    patch: () => hitPatch(layers) };
}

// Two grids share a clock. Rows follow the same order as the kit outputs.
// Each character is one sixteenth note, including rests.
function sequence({ add, wire }, steps) {
  if (steps.length !== lanes.length || steps.some(row => !/^[x.]{16}$/.test(row)))
    throw new Error('Expected seven 16-step drum lanes');
  add('clock', 'gatedClock', { sync: 1, pulses: 4, duty: 0.37 }, 1, 0);
  wire('note', 'gate', 'clock', 'run');
  add('swing', 'macro', { index: 4, from: 0, to: 0.4 }, 0, 5);
  wire('swing', 'out', 'clock', 'param:swing');
  add('accent', 'sequencer', { length: 8, step1: 1, step2: 0.58, step3: 0.86, step4: 0.64,
    step5: 0.92, step6: 0.52, step7: 1, step8: 0.71 }, 1, 2);
  wire('clock', 'gate', 'accent', 'clock');
  wire('clock', 'reset', 'accent', 'reset');
  add('touch', 'ring', { level: 1 }, 2, 3);
  wire('accent', 'cv', 'touch', 'a');
  wire('note', 'velocity', 'touch', 'b');
  for (const id of ['closed', 'open', 'perc']) wire('touch', 'out', id, 'velocity');
  for (let g = 0; g < 2; g++) {
    const id = 'grid' + g;
    const grid = add(id, 'beatGrid', { length: 16 }, 2, g);
    grid.grid = Array.from({ length: 16 }, (_, i) => ports.reduce((bits, _, lane) =>
      bits | (Number(steps[4 * g + lane]?.[i] === 'x') << lane), 0));
    wire('clock', 'gate', id, 'clock');
    wire('clock', 'reset', id, 'reset');
  }
}

function kitPatch(sounds, steps, swing = 0) {
  const r = rack(), { nodes, cables, add, wire } = r;
  add('note', 'midi', { voices: steps ? 2 : 0 }, 0, 0);
  if (steps) sequence(r, steps);
  else add('map', 'drumMap', {}, 1, 0);
  const column = steps ? 3 : 2;
  for (let g = 0; g < 2; g++) {
    add('mix' + g, 'mix4', mixLevels(sounds.slice(4 * g)), column + 3, g);
    wire('mix' + g, 'out', 'sum', ports[g]);
  }
  add('sum', 'mix', { a: 1, b: 1 }, column + 4, 0);
  add('out', 'output', { level: 1 }, column + 5, 0);
  wire('sum', 'out', 'out', 'audio');
  lanes.forEach((id, i) => {
    const group = Math.floor(i / 4), port = ports[i % 4];
    const { fold, ...drum } = sounds[i];
    add(id, 'drumVoice', drum, column + group, 2 * (i % 4));
    if (steps) wire('grid' + group, port, id, 'trigger');
    else wire('map', id, id, 'trigger');
    route(r, id, sounds[i], column + 2, i, 'mix' + group, port);
  });
  if (steps) wire('grid0', 'd', 'open', 'choke');
  else wire('map', 'choke', 'open', 'choke');
  control(r, 'kickPitch', 1, 'kick', 'tune', sounds[0].tune, 6, 1);
  control(r, 'snareTone', 2, 'snare', 'tone', 0.5, 0.5, 2);
  for (const i of [3, 4]) control(r, lanes[i] + 'Tail', 3, lanes[i], 'decay', sounds[i].decay, sounds[i].decay * 0.65, i);
  const macros = [0.5, sounds[1].tone, 0.5], macroNames = ['Kick Tune', 'Snare Tone', 'Hat Decay'];
  if (steps) { macros.push(swing / 0.4); macroNames.push('Swing'); }
  return { nodes, cables, macros, macroNames };
}

const swingByStyle = {
  Chillsynth: 0.09, 'Deep House': 0.11, 'Tech House': 0.08, 'French House': 0.13, Jungle: 0.07,
  'Ambient Dub': 0.15, 'Boom Bap': 0.22, Trap: 0.04, Drill: 0.15, '2-Step': 0.28, 'Speed Garage': 0.22,
  Bassline: 0.16, 'Deep Dubstep': 0.12, 'City Pop': 0.12, Horror: 0.16,
};

function kit(genre, name, sounds, ...patterns) {
  return [
    { name, category: 'Drum Kits', subgenre: genre, source: 'Modular Drums', tags: 'midi',
      description: '36 kick, 38 snare, 39 clap, 42 closed hat, 46 open hat, 48 tom, 55 percussion.',
      patch: () => kitPatch(sounds) },
    ...patterns.map(([style, name, bpm, ...steps]) => ({
      name, style, category: 'Drum Loops', subgenre: genre,
      tags: 'groove sync ' + bpm, source: 'Modular Drums', bpm,
      description: 'Hold a key for one looping bar at host tempo. Try ' + bpm + ' BPM.',
      patch: () => kitPatch(sounds, steps, swingByStyle[style]),
    })),
  ];
}

export const MODULAR_DRUM_PRESETS = [
  hit('Kick', 'Velvet Sub', '808 hip hop', kick(-2, 1.55, 0.12, 0.44, 2.3, 0.029)),
  hit('Kick', 'Short Stack', 'house punch', kick(1, 0.49, 0.57, 0.5, 2.9, 0.017), tom(9, 0.08, 0.21, 0.16)),
  hit('Kick', 'Steel Toe', 'hardcore gabber', foldedKick(3, 0.57, 0.89, 0.48, 3.7, 0.024), rim(-16, 0.14, 0.82, 0.19)),
  hit('Kick', 'Dust Bowl', 'lo fi boom bap', kick(0, 0.41, 0.31, 0.5, 1.5, 0.019), snare(-7, 0.14, 0.25, 0.21)),
  hit('Snare', 'Basement', 'boom bap', snare(-4, 0.45, 0.42, 0.74), clap(-7, 0.27, 0.3, 0.37)),
  hit('Snare', 'Wire Snap', 'dnb jungle', snare(4, 0.26, 0.78, 0.87), rim(-7, 0.29, 0.45, 0.21)),
  hit('Snare', 'Big Room', 'dubstep rock', snare(1, 0.68, 0.65, 0.63), tom(8, 0.36, 0.3, 0.21), clap(2, 0.46, 0.61, 0.39)),
  hit('Snare', 'Pocket', 'funk pop', snare(7, 0.33, 0.28, 0.84), closed(-3, 0.42, 0.22, 0.21)),
  hit('Clap', 'Small Crowd', 'house', clap(3, 0.59, 0.73, 0.93), clap(-5, 0.55, 0.31, 0.51)),
  hit('Clap', 'Paper Cut', 'trap', clap(9, 0.33, 0.86, 0.9), rim(1, 0.13, 0.5, 0.17)),
  hit('Clap', 'Warehouse', 'techno', clap(-6, 0.95, 0.62, 0.83), snare(-3, 0.46, 0.79, 0.37)),
  hit('Closed Hat', 'Needle', 'trap', closed(8, 0.52, 0.65, 0.81)),
  hit('Closed Hat', 'Tape', 'lo fi', closed(-7, 0.64, 0.23, 0.57), shaker(-4, 0.17, 0.4, 0.52)),
  hit('Closed Hat', 'Chrome', 'electro', closed(1, 0.98, 0.95, 0.69), ride(4, 0.055, 0.83, 0.24)),
  hit('Open Hat', 'Steam', 'house', open(-2, 0.36, 0.48, 0.39)),
  hit('Open Hat', 'Whitewater', 'trance', open(6, 0.52, 0.26, 0.32), crash(0, 0.23, 0.34, 0.13)),
  hit('Open Hat', 'Foot Splash', 'disco', open(-6, 0.2, 0.94, 0.41), shaker(4, 0.48, 0.49, 0.26)),
  hit('Tom', 'Floor', 'cinematic', tom(-6, 1.19, 0.25, 0.53), tom(1, 0.37, 0.32, 0.21)),
  hit('Tom', 'Rack', 'pop', tom(5, 0.66, 0.42, 0.58), snare(3, 0.11, 0.62, 0.22)),
  hit('Tom', 'Bongo', 'latin', tom(14, 0.39, 0.73, 0.55), rim(-11, 0.2, 0.45, 0.2)),
  hit('Rim', 'Clave', 'latin', rim(9, 0.44, 0.26, 0.43)),
  hit('Rim', 'Sidestick', 'garage', rim(-3, 0.39, 0.43, 0.49), snare(5, 0.15, 0.6, 0.25)),
  hit('Bell', 'Transit', 'cowbell electro', bell(1, 0.61, 0.83, 0.74)),
  hit('Bell', 'Low Agogo', 'cowbell latin', bell(-6, 0.78, 0.29, 0.77), tom(12, 0.24, 0.21, 0.15)),
  hit('Shaker', 'Sand', 'organic', shaker(-7, 0.64, 0.53, 0.62)),
  hit('Shaker', 'Cabasa', 'funk', shaker(4, 0.35, 0.85, 0.69), closed(8, 0.18, 0.25, 0.18)),
  hit('Cymbal', 'Brass Ride', 'ride', ride(-2, 0.44, 0.73, 0.36), bell(7, 0.27, 0.31, 0.22)),
  hit('Cymbal', 'Dark Crash', 'crash', crash(-5, 0.56, 0.37, 0.23), ride(-4, 0.29, 0.52, 0.14)),
  hit('Cymbal', 'Small Splash', 'crash', crash(9, 0.16, 0.72, 0.32)),
  hit('Impact', 'Thunder', 'cinematic', kick(-10, 1.78, 0.35, 0.34, 4.1, 0.072), tom(-8, 1.54, 0.47, 0.24), crash(-9, 0.47, 0.21, 0.1)),
  hit('Impact', 'Anvil', 'industrial', bell(-10, 1.27, 0.88, 0.67), rim(-6, 0.41, 0.94, 0.29), ride(6, 0.33, 0.78, 0.21)),
  hit('Impact', 'Door Slam', 'industrial', tom(-4, 0.58, 0.87, 0.41), snare(-11, 0.39, 0.45, 0.58), clap(-8, 0.31, 0.51, 0.38)),

  ...kit('Synthwave', 'Neon Kit', [
    kick(0, 0.72, 0.55, 0.43, 2.7, 0.023), snare(-1, 0.58, 0.52, 0.56), clap(-1, 0.58, 0.68, 0.51),
    closed(0, 0.58, 0.6, 0.21), open(-2, 0.29, 0.54, 0.18), tom(0, 0.8, 0.55, 0.39), bell(0, 0.41, 0.51, 0.23),
  ],
    ['Outrun', 'Night Drive', 114, 'x...x...x...x...', '....x.......x...', '............x...',
      'x.x.x.x.x.x.x...', '..............x.', '...........x...x', '...x......x.....'],
    ['Darksynth', 'Red Horizon', 126, 'x..x..x.x.x.x...', '....x.......x...', '....x.......x...',
      'xxxxxx.xxxxxxx.x', '......x.......x.', '...............x', '.......x...x....'],
    ['Chillsynth', 'Coast Road', 88, 'x......xx.......', '....x.......x...', '....x...........',
      'x.x.x.x.x...x.x.', '..........x.....', '.............x.x', '...........x....']),

  ...kit('House', 'Loft Kit', [
    kick(-1, 0.66, 0.33, 0.46, 2.9, 0.016), snare(3, 0.31, 0.48, 0.49), clap(2, 0.47, 0.7, 0.61),
    closed(5, 0.41, 0.55, 0.23), open(1, 0.32, 0.46, 0.21), tom(4, 0.51, 0.41, 0.33), shaker(-1, 0.42, 0.7, 0.26),
  ],
    ['Deep House', 'Soft Steps', 122, 'x...x...x...x...', '....x.......x...', '....x.......x...',
      '.x.x...x.x.x...x', '..x...x...x...x.', '...........x....', 'x..x.x.xx..x.x.x'],
    ['Tech House', 'Side Room', 127, 'x...x...x...x...', '....x.......x..x', '....x.......x...',
      'xx.xxx.xxx.xxx.x', '..x...x...x...x.', '...x.....x......', '.....x.x.....x..'],
    ['French House', 'Disco Cut', 116, 'x...x...x...x...', '....x.......x...', '....x.......x...',
      'x.x.x.x.x...x...', '..........x...x.', '.......x.......x', 'xxxxxxxxxxxxxxxx']),

  ...kit('Techno', 'Foundry Kit', [
    kick(0, 0.87, 0.66, 0.46, 3.35, 0.021), snare(-2, 0.42, 0.63, 0.49), clap(-4, 0.65, 0.47, 0.54),
    closed(-2, 0.61, 0.71, 0.21), open(-3, 0.31, 0.57, 0.19), tom(-4, 0.61, 0.54, 0.36), ride(0, 0.31, 0.64, 0.22),
  ],
    ['Acid Techno', 'Steel Rail', 139, 'x...x...x...x...', '....x.......x...', '....x.......x...',
      'xx.xxx.xxx.xxx.x', '..x...x...x...x.', '...x.....x.....x', '........x.......'],
    ['Dub Techno', 'Echo Vault', 119, 'x...x...x...x...', '............x...', '....x...........',
      'x.x.x.x.x.x.x...', '..............x.', '.......x........', '...x.......x....'],
    ['Industrial Techno', 'Press Line', 145, 'x...x...x...x..x', '....x.......x...', '......x.......x.',
      'xxx.xxx.xxx.xxx.', '...x...x...x...x', '..x..x....x..x..', 'x...x...x...x...']),

  ...kit('Trance', 'Summit Kit', [
    kick(1, 0.54, 0.67, 0.47, 3.2, 0.013), snare(2, 0.37, 0.68, 0.52), clap(4, 0.56, 0.62, 0.57),
    closed(4, 0.44, 0.53, 0.19), open(3, 0.38, 0.5, 0.22), tom(3, 0.56, 0.72, 0.32), crash(2, 0.44, 0.42, 0.13),
  ],
    ['Uplifting Trance', 'Cloud Nine', 138, 'x...x...x...x...', '....x.......x...', '....x.......x...',
      'xx.xxx.xxx.xxx.x', '..x...x...x...x.', '...............x', 'x...............'],
    ['Psytrance', 'Spiral Run', 146, 'x...x...x...x...', '....x.......x...', '............x...',
      'xxxxxx.xxxxxxx.x', '......x.......x.', '.......x...x....', 'x...............'],
    ['Goa Trance', 'Sun Temple', 142, 'x...x...x...x...', '....x.......x...', '....x...........',
      'x..x.x.x.x.x.x.x', '..x...x...x...x.', '...x..x...x....x', '........x.......']),

  ...kit('Drum & Bass', 'Rail Kit', [
    kick(1, 0.45, 0.71, 0.47, 2.4, 0.013), snare(3, 0.32, 0.74, 0.67), clap(5, 0.32, 0.69, 0.46),
    closed(6, 0.33, 0.51, 0.22), open(2, 0.17, 0.53, 0.18), tom(2, 0.4, 0.59, 0.29), ride(2, 0.19, 0.52, 0.2),
  ],
    ['Liquid', 'River Rush', 172, 'x.........x.....', '....x.......x...', '............x...',
      'x.x.x...x.x.x...', '......x.......x.', '...............x', '..x.....x.......'],
    ['Jungle', 'Chopped Up', 164, 'x.x.....x.x.....', '....x..x.x..x..x', '....x...........',
      'xxx.xxx.xxx.xxx.', '...x.......x....', '.............x.x', 'x.......x.......'],
    ['Neurofunk', 'Black Circuit', 174, 'x..x...x..x.....', '....x.......x...', '....x.......x...',
      'xx.xxxxxxxxxxx.x', '..x...........x.', '.....x.....x....', '........x.......']),

  ...kit('Ambient', 'Mist Kit', [
    kick(-4, 1.28, 0.19, 0.39, 1.4, 0.041), snare(-5, 0.82, 0.32, 0.42), clap(-7, 0.8, 0.31, 0.47),
    closed(-6, 0.56, 0.27, 0.15), open(-5, 0.58, 0.22, 0.14), tom(-5, 1.15, 0.31, 0.36), shaker(-7, 0.76, 0.32, 0.24),
  ],
    ['Ambient Dub', 'Distant Rain', 80, 'x.........x.....', '........x.......', '........x.......',
      '..x...x...x.....', '..............x.', '.......x.....x..', '...x.....x.....x'],
    ['Berlin School', 'Pulse Train', 102, 'x.......x.......', '............x...', '....x...........',
      'x..x.x..x.x..x..', '.......x........', '..x...x....x...x', '.x..x....x..x...'],
    ['Dark Ambient', 'Cold Tunnel', 72, 'x...............', '..........x.....', '...............x',
      '...x...x...x....', '..............x.', '.....x...x...x..', '......x.....x...']),

  ...kit('Hip Hop', 'Crate Kit', [
    kick(-4, 1.08, 0.26, 0.52, 2.4, 0.025), snare(-3, 0.47, 0.48, 0.66), clap(3, 0.34, 0.64, 0.66),
    closed(7, 0.32, 0.45, 0.23), open(2, 0.23, 0.47, 0.2), tom(0, 0.49, 0.54, 0.31), rim(-4, 0.31, 0.56, 0.23),
  ],
    ['Boom Bap', 'Loose Change', 92, 'x..x......x.....', '....x.......x...', '............x...',
      'x.x.x.x.x.x.x...', '..............x.', '.......x........', '...........x....'],
    ['Trap', 'Triplet Roll', 144, 'x.....x....x.x..', '........x.......', '........x.......',
      'x.x.xxxxxxx.x..x', '..............x.', '.......x........', '...x.......x....'],
    ['Drill', 'Back Alley', 140, 'x....x....x....x', '....x.........x.', '....x.........x.',
      'x.xx.xx.xx.xx.x.', '.......x........', '.............x..', '...x......x.....']),

  ...kit('UK Garage', 'Shuffle Kit', [
    kick(1, 0.53, 0.45, 0.44, 2.8, 0.018), snare(4, 0.28, 0.41, 0.57), clap(1, 0.42, 0.7, 0.61),
    closed(1, 0.46, 0.69, 0.21), open(0, 0.23, 0.39, 0.18), tom(6, 0.4, 0.64, 0.32), rim(4, 0.29, 0.7, 0.22),
  ],
    ['2-Step', 'Skip Step', 132, 'x......x..x.....', '....x.......x...', '....x.......x...',
      'x.x..x.xx.x..x.x', '......x.......x.', '...........x....', '...x.....x......'],
    ['Speed Garage', 'Quick Turn', 135, 'x...x...x...x...', '....x.......x...', '....x.......x...',
      'xx.x.x.xxx.x.x.x', '..x...x...x...x.', '..........x....x', '...x...x...x....'],
    ['Bassline', 'Low Bounce', 138, 'x...x...x...x...', '....x.......x...', '............x...',
      'x...xxx.x...x.xx', '..x.......x.....', '.......x.....x..', '...x.......x....']),

  ...kit('Dubstep', 'Quake Kit', [
    kick(-2, 0.75, 0.53, 0.51, 3.2, 0.019), snare(0, 0.71, 0.64, 0.69), clap(-1, 0.56, 0.67, 0.6),
    closed(1, 0.49, 0.63, 0.21), open(-1, 0.32, 0.57, 0.17), tom(-3, 0.7, 0.58, 0.34), crash(-3, 0.42, 0.43, 0.13),
  ],
    ['Deep Dubstep', 'Half Time', 140, 'x.....x...x.....', '........x.......', '........x.......',
      'x.x..xx.x.x.x...', '..............x.', '...........x.x..', 'x...............'],
    ['Brostep', 'Drop Zone', 150, 'x..x...x....x...', '........x.......', '........x.......',
      'xxxxxx.xxxxxxx.x', '......x.......x.', '.............x.x', 'x...............'],
    ['Melodic Dubstep', 'Skyline Drop', 142, 'x....x......x...', '........x.......', '........x.......',
      'x.x.x...x.x.x...', '......x.......x.', '...............x', 'x...............']),

  ...kit('Hardcore', 'Forge Kit', [
    foldedKick(3, 0.49, 0.87, 0.43, 4.2, 0.029), snare(5, 0.37, 0.81, 0.58), clap(6, 0.42, 0.7, 0.56),
    closed(5, 0.41, 0.81, 0.2), open(4, 0.24, 0.77, 0.21), tom(7, 0.34, 0.68, 0.37), ride(5, 0.18, 0.78, 0.21),
  ],
    ['Gabber', 'Iron Boot', 182, 'x...x...x...x.x.', '....x.......x...', '....x.......x...',
      'x...x...x...x...', '..x...x...x...x.', '...........x...x', 'x...x...x...x...'],
    ['Happy Hardcore', 'Sugar Rush', 175, 'x...x...x...x...', '....x.......x...', '....x.......x...',
      'xx.xxx.xxx.xxx.x', '..x...x...x...x.', '.......x.......x', 'x.......x.......'],
    ['Frenchcore', 'Fast Lane', 202, 'x...x...x...xx.x', '....x.......x...', '............x...',
      'x...x...x...x...', '..x...x...x...x.', '...x...x...x....', '..x...x...x...x.']),

  ...kit('Pop', 'Studio Kit', [
    kick(1, 0.54, 0.45, 0.44, 2.45, 0.018), snare(2, 0.43, 0.52, 0.65), clap(3, 0.43, 0.51, 0.56),
    closed(0, 0.47, 0.47, 0.21), open(-2, 0.29, 0.42, 0.21), tom(5, 0.52, 0.55, 0.34), shaker(0, 0.48, 0.62, 0.25),
  ],
    ['City Pop', 'Late Train', 112, 'x..x....x.x.....', '....x.......x...', '............x...',
      'x.x.x...x.x.x...', '......x.......x.', '.............x.x', '.x.x.x.x.x.x.x.x'],
    ['Electropop', 'Radio Lights', 121, 'x...x...x...x...', '....x.......x...', '....x.......x...',
      'x.x.x.x.x.x.x...', '..............x.', '...x.......x....', '.x.....x.x.....x'],
    ['Hyperpop', 'Sugar Glitch', 158, 'x..x......x..x..', '........x.......', '........x.......',
      'xxx.xx.xxx.xxxxx', '......x...x.....', '...............x', '...x...x...x....']),

  ...kit('Cinematic', 'Stage Kit', [
    kick(-6, 1.49, 0.38, 0.48, 3.3, 0.06), snare(-5, 0.81, 0.49, 0.61), clap(-8, 0.74, 0.54, 0.43),
    closed(-4, 0.6, 0.3, 0.16), open(-6, 0.6, 0.33, 0.15), tom(-5, 1.05, 0.58, 0.44), crash(-7, 0.47, 0.61, 0.15),
  ],
    ['Trailer', 'Final Call', 86, 'x.......x.x.....', '....x.......x...', '............x...',
      '..x...x...x.....', '..............x.', 'x..x...xx..x.x.x', 'x...............'],
    ['Sci-Fi', 'Airlock', 99, 'x.....x....x....', '........x.......', '..............x.',
      'x..x.x...x..x..x', '.......x........', '..x.....x....x..', '..........x.....'],
    ['Horror', 'Cellar Door', 73, 'x........x......', '..............x.', '.......x........',
      '..x..x.....x....', '...............x', '...x....x.x.....', '......x.........']),
];
