// Each row supplies the exciter, its playing controls and an optional body.
// Control signals run per voice, so pitch bends and pressure remain independent.
const strings = [
  ['Tsugaru Snap', 'Japan', '津軽三味線 日本 shamisen', .96, { brightness: .71, decay: 1.35, pick: .08, plectrum: .65 },
    ['buzzBridge', { gap: .03, hardness: .83, buzz: .72 }], ['handMute', { time: 49 }]],
  ['Silk Courses', 'West Asia', 'カーヌーン qanun', .56, { brightness: .81, decay: 3, pick: .16, damping: .16 },
    ['coupledStrings', { cents: 9, coupling: .31, mix: .46 }], ['strummer', { spacing: 11 }]],
  ['Jawari Bloom', 'South Asia', 'シタール sitar', .65, { decay: 4.8, pick: .12, brightness: .59, damping: .18 },
    ['buzzBridge', { gap: .019, curvature: .36, buzz: .62 }], ['sympatheticBank', { interval: 0, mix: .32 }]],
  ['Mandolin Roll', 'Europe', 'マンドリン トレモロ', .34, { decay: 1.1, release: .09, pick: .09, brightness: .84 },
    ['coupledStrings', { cents: 12, coupling: .66, mix: .24 }], ['tremoloPicker', { speed: 10.5, width: .73 }]],
  ['Gourd Lute', 'Africa', 'コラ kora ひょうたん', .64, { decay: 1.7, pick: .28, damping: .42 },
    ['bodyResonator', { size: .77, mix: .31 }], ['expressiveSlide', { depth: -.65, time: 87 }]],
  ['Open Fifths', 'Europe', '純正律 just intonation harp', .56, { decay: 3.7, pick: .21, damping: .21 },
    ['sympatheticBank', { interval: 7, decay: 2.8, mix: .3 }],
    ['microtuning', { note2: 3.91, note4: -13.69, note5: -1.96, note7: 1.96, note9: -15.64, note11: -11.73 }]],
];
const winds = [
  ['Ryuteki', 'Japan', '日本 雅楽 龍笛 りゅうてき flute', .49, 'airJet', { pressure: .94, angle: .61, overblow: .88 }, { attack: 44, flutter: .14 }],
  ['Shinobue', 'Japan', '日本 篠笛 しのぶえ flute', .68, 'airJet', { angle: .48, noise: .18 }, { attack: 22 }, ['ornament', { interval: 2, time: 42 }]],
  ['Mura Breath', 'Japan', '日本 尺八 shakuhachi flute', .68, 'airJet', { noise: .91, angle: .32, pressure: .84 }, { attack: 164, flutter: .85 }, ['expressiveSlide', { depth: -2.2 }]],
  ['Zurna', 'West Asia', 'ズルナ ズルナイ shawm', .4, 'doubleReed', { pressure: .93, opening: .71, stiffness: .82 }, { attack: 29 }],
  ['Duduk Dusk', 'West Asia', 'ドゥドゥク reed', .89, 'doubleReed', { pressure: .6, opening: .38, stiffness: .15 }, { attack: 180, flutter: .42 }, ['bodyResonator', { size: .51, mix: .28 }]],
  ['Sheng', 'East Asia', '中国 笙 ション mouth organ', .82, 'freeReedBank', { spread: 4, bite: .66 }, { attack: 107, flutter: .06 }],
  ['Khene Pulse', 'Southeast Asia', 'ラオス ケーン khaen mouth organ', .86, 'freeReedBank', { spread: 11, bite: .33 }, { attack: 45 }],
  ['Highland Pipes', 'Europe', 'バグパイプ bagpipe', .51, 'doubleReed', { stiffness: .73, opening: .3 }, { attack: 39, flutter: .04 }, ['dronePipe', { root: 46 }]],
];
const hits = [
  ['Tabla Dayan', 'South Asia', 'インド タブラ 右', .95, 'loadedMembrane', { loading: .94, decay: .8, strike: .27 }],
  ['Tabla Bayan', 'South Asia', 'インド タブラ 左', .78, 'loadedMembrane', { loading: .51, decay: 1.27, strike: .11, bend: 7 }, ['transpose', { offset: -12 }]],
  ['Daf', 'West Asia', 'ダフ frame drum', .83, 'loadedMembrane', { loading: .14, decay: .46, strike: .34 }, ['skinSnare', { rattle: .9 }]],
  ['Bonang Mist', 'Southeast Asia', 'インドネシア ガムラン ボナン gamelan', .71, 'gongResonator', { decay: 2.3, spread: .71, bloom: .33 }],
  ['Tam Tam', 'East Asia', '銅鑼 ドラ gong', .68, 'gongResonator', { decay: 6, spread: .19, bloom: .87 }, ['transpose', { offset: -12 }]],
  ['Maracas', 'Latin America', 'マラカス shaker', .87, 'rattle', { density: .85, decay: .28, tone: .6 }],
  ['Bead Cabasa', 'Latin America', 'カバサ shaker', .94, 'rattle', { density: .51, decay: .56, tone: .74 }],
  ['Angklung', 'Southeast Asia', 'インドネシア アンクルン bamboo', .65, 'loadedMembrane', { loading: .9, decay: .34 }, ['bambooResonator', { size: .9, mix: .47 }]],
];
const special = [
  ['Mukkuri', 'Japan', '日本 アイヌ ムックリ 口琴', .73, 'jawHarp', { decay: 1.5 }, ['mouthCavity', { size: .43, mix: .84 }]],
  ['Khomus', 'North Asia', 'サハ ホムス 口琴', .65, 'jawHarp', { decay: 2.4, buzz: .9 }, ['mouthCavity', { size: .81, mix: .82 }]],
  ['Hurdy Gurdy', 'Europe', 'ハーディガーディ 回転弓', .36, 'wheelBow', { uneven: .48 }, ['dronePipe', { root: 43, fifth: .48 }]],
  ['Kokyu', 'Japan', '日本 胡弓 こきゅう', .17, 'physBowed', { level: 1, position: .15, speed: .51, brightness: .65 }, ['bowArticulation', { speed: 1.9 }]],
];

function rack(level, type, params, extras) {
  const nodes = [], cables = [];
  function add(id, type, params = {}, column = 1, row = 0) {
    nodes.push({ id, type, params, position: { x: 22 + column * 274, y: 22 + row * 490 } });
  }
  function wire(from, to, input, port = 'out') { cables.push({ from, port, to, input }); }
  add('note', 'midi', {}, 0);
  add('voice', type, params, 2);
  let pitch = 'note', gate = 'note', audio = 'voice', column = 3;
  for (const [effect, settings] of extras) {
    if (effect === 'strummer' || effect === 'tremoloPicker') {
      add(effect, effect, settings);
      wire('note', effect, 'gate', 'gate');
      if (effect === 'strummer') wire('note', effect, 'pitch', 'pitch');
      gate = effect;
    } else if (['ornament', 'expressiveSlide', 'microtuning', 'transpose'].includes(effect)) {
      const transpose = effect === 'transpose';
      add(effect, transpose ? 'cv' : effect, settings);
      wire('note', effect, transpose ? 'in' : 'pitch', 'pitch');
      if (effect === 'ornament' || effect === 'expressiveSlide') wire('note', effect, 'gate', 'gate');
      pitch = effect;
    }
  }
  if (type !== 'rattle') wire(pitch, 'voice', 'pitch', pitch === 'note' ? 'pitch' : 'out');
  const wind = ['airJet', 'doubleReed', 'freeReedBank'].includes(type);
  if (wind || type === 'physBowed') {
    const control = wind ? 'breathControl' : 'bowArticulation';
    add('expression', control, extras.find(([key]) => key === control)[1], 1, 1);
    wire('note', 'expression', 'gate', 'gate');
    wire('note', 'expression', 'pressure', 'pressure');
    wire('expression', 'voice', wind ? 'breath' : 'bow');
  } else {
    wire(gate, 'voice', 'gate', gate === 'note' ? 'gate' : 'out');
    if (type !== 'wheelBow') wire('note', 'voice', 'velocity', 'velocity');
    if (type === 'loadedMembrane' || type === 'gongResonator') wire('note', 'voice', 'pressure', 'pressure');
  }
  for (const [effect, settings] of extras) {
    if (nodes.some(n => n.id === effect) || ['breathControl', 'bowArticulation'].includes(effect)) continue;
    if (effect === 'dronePipe') {
      add('drone', effect, settings, 2, 1);
      if (!wind) {
        add('bellows', 'breathControl', { attack: 160 }, 1, 1);
        wire('note', 'bellows', 'gate', 'gate');
      }
      wire(wind ? 'expression' : 'bellows', 'drone', 'breath');
      add('blend', 'mix', { a: 1, b: .48 }, column++);
      wire(audio, 'blend', 'a');
      wire('drone', 'blend', 'b');
      audio = 'blend';
    } else {
      add(effect, effect, settings, column++);
      wire(audio, effect, 'audio');
      if (effect === 'mouthCavity') {
        add('tongue', 'lfo', { rate: settings.size < .5 ? 2.7 : 4.3, depth: .37 }, 1, 1);
        add('opening', 'cv', { offset: .5, scale: .94 }, 2, 1);
        wire('tongue', 'opening', 'in');
        wire('opening', effect, 'param:size');
      }
      if (['coupledStrings', 'sympatheticBank', 'bambooResonator'].includes(effect)) wire('note', effect, 'pitch', 'pitch');
      if (effect === 'handMute') {
        wire('note', effect, 'gate', 'gate');
        wire('note', effect, 'pressure', 'pressure');
      }
      audio = effect;
    }
  }
  if (wind || type === 'wheelBow' || type === 'physBowed') {
    add('velocity', 'vca', { level: 1 }, column++);
    wire(audio, 'velocity', 'audio');
    wire('note', 'velocity', 'gain', 'velocity');
    audio = 'velocity';
  }
  add('out', 'output', { level }, column);
  wire(audio, 'out', 'audio');
  return { nodes, cables };
}

function bank(rows, role) {
  return rows.map(([name, subgenre, tags, level, type, params, ...extras]) => ({
    name, subgenre, category: 'Traditional', source: 'Acoustic Models', role,
    tags: ['民族楽器 伝統楽器 folk world', tags, type, ...extras.map(([key]) => key)].join(' '),
    description: [subgenre, tags, role].join(' · '),
    patch: () => rack(level, type, params, extras),
  }));
}
export const ACOUSTIC_PRESETS = [
  ...bank(strings.map(([name, region, tags, level, params, ...effects]) =>
    [name, region, tags, level, 'physString', { level: 1, ...params }, ...effects]), 'Pluck'),
  ...bank(winds.map(([name, region, tags, level, type, params, breath, ...effects]) =>
    [name, region, tags, level, type, params, ['breathControl', breath], ...effects]), 'Winds'),
  ...bank(hits, 'Percussion'),
  ...bank(special.slice(0, 2), 'Pluck'),
  ...bank(special.slice(2), 'Strings'),
];
