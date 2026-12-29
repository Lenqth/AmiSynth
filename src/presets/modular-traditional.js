import { modularFromPhysical } from './modular.js';

// Voicings for the existing waveguides and resonators. Tunings, drones and
// ornaments are left to the player. Times are in ms and gains in dB.
function pluck(gain, decay, release, pick, brightness, damping, plectrum, body, buzz = 0) {
  return { phys_model: 0, phys_volume_db: gain, string_decay_ms: decay, phys_release_ms: release,
    string_pick_position: pick, string_brightness: brightness, string_damping: damping,
    string_plectrum: plectrum, string_plectrum_hardness: brightness, string_body_mix: body, string_sawari: buzz };
}
function wind(gain, type, attack, pressure, noise, opening, vibrato, rate, detune = 0) {
  return { phys_model: 3, phys_volume_db: gain, wind_type: type, wind_attack_ms: attack,
    breath_pressure: pressure, breath_noise: noise, wind_embouchure: opening, phys_vibrato_cents: vibrato,
    phys_vibrato_rate_hz: rate, free_reed_detune_cents: detune, phys_release_ms: attack + 60 };
}
function bow(gain, attack, position, pressure, speed, brightness, vibrato, rate) {
  return { phys_model: 2, phys_volume_db: gain, bow_attack_ms: attack, bow_position: position,
    bow_pressure: pressure, bow_speed: speed, bowed_brightness: brightness,
    phys_vibrato_cents: vibrato, phys_vibrato_rate_hz: rate, phys_release_ms: attack + 95 };
}
function strike(gain, material, decay, position, hardness, damping) {
  return { phys_model: 1, phys_volume_db: gain, modal_material: material, modal_decay_ms: decay,
    phys_release_ms: decay * 0.75, modal_strike_position: position, modal_hardness: hardness, modal_high_damping: damping };
}

const banks = [
  ['Japan', '日本 和楽器', [
    ['Biwa', '琵琶 びわ lute', 'Accent short, buzzing downstrokes', pluck(4, 1150, 180, .067, .89, .46, .78, .34, .38)],
    ['Sanshin', '三線 さんしん 沖縄 Okinawa', 'Alternate crisp single notes with rests', pluck(5, 920, 145, .145, .74, .57, .56, .23, .06)],
    ['Hichiriki', '篳篥 ひちりき 雅楽 gagaku reed', 'Bend into sustained nasal tones', wind(-9, 3, 47, .72, .09, .55, 15, 4.6)],
    ['Sho', '笙 しょう 雅楽 合竹 aitake gagaku mouth organ', 'Overlap high notes and use pressure to brighten the pipes',
      { ...wind(-11.5, 4, 210, .48, .052, .2, 0, 5), phys_release_ms: 480, phys_room_mix: .2,
        phys_room_decay_ms: 1750, phys_stereo_width: .29, phys_velocity_amount: .58 }],
  ]],
  ['South Asia', '南アジア インド India', [
    ['Sarod', 'サロード lute', 'Use slides between bright plucks', pluck(2, 3200, 710, .085, .86, .23, .42, .18, .09)],
    ['Veena', 'ヴィーナ ビーナ vina', 'Let low buzzing notes overlap', pluck(-2, 4200, 1100, .19, .55, .29, .28, .23, .32)],
    ['Sarangi', 'サーランギー fiddle', 'Swell into slow slides', bow(-14, 102, .135, .51, .47, .56, 17, 5.3)],
    ['Bansuri', 'バーンスリー バンスリ bamboo flute', 'Leave space for the breath onset', wind(-9, 1, 91, .47, .27, .32, 8, 4.8)],
  ]],
  ['West Asia', '西アジア 中東 Middle East', [
    ['Oud', 'ウード عود lute', 'Play low alternating pick strokes', pluck(2, 1670, 290, .24, .52, .51, .4, .36)],
    ['Qanun', 'カーヌーン kanun zither', 'Roll bright chords and let them ring', pluck(2, 4800, 1700, .103, .93, .16, .49, .08)],
    ['Kamancheh', 'ケマンチェ ケマンチェク spike fiddle', 'Use light bow changes and quick turns', bow(-14, 49, .092, .39, .52, .77, 11, 6.1)],
    ['Ney', 'ネイ ナーイ nay flute', 'Hold airy notes in the middle register', wind(-10, 1, 74, .56, .56, .52, 6, 4.1)],
  ]],
  ['Africa', 'アフリカ', [
    ['Kora', 'コラ 西アフリカ harp', 'Interlock high and low ringing notes', pluck(0, 3550, 1060, .215, .73, .21, .08, .1)],
    ['Ngoni', 'ンゴニ 西アフリカ lute', 'Play muted, syncopated low notes', pluck(3, 740, 105, .28, .59, .63, .17, .39, .13)],
    ['Balafon', 'バラフォン 西アフリカ xylophone', 'Bounce across wooden bars', strike(-7, 0, 640, .31, .72, .43)],
    ['Mbira', 'ムビラ ンビラ ジンバブエ thumb piano', 'Overlap metallic thumb strokes', strike(-8, 7, 2360, .13, .81, .37)],
  ]],
  ['Latin America', '中南米 ラテンアメリカ', [
    ['Charango', 'チャランゴ アンデス Andes lute', 'Strum short chords up high', pluck(4, 1320, 270, .11, .98, .34, .32, .08)],
    ['Cuatro', 'クアトロ ベネズエラ Venezuela', 'Mute the chord between strums', pluck(3, 1010, 120, .195, .62, .49, .23, .21)],
    ['Quena', 'ケーナ アンデス Andes flute', 'Accent a clear high melody', wind(-10, 1, 34, .66, .33, .64, 12, 5.6)],
    ['Zampona', 'サンポーニャ zampoña siku アンデス Andes panpipes', 'Alternate short, breathy notes', wind(-10, 1, 23, .51, .65, .26, 0, 5)],
  ]],
  ['Europe', 'ヨーロッパ 欧州', [
    ['Kantele', 'カンテレ フィンランド Finland zither', 'Let open strings ring through arpeggios', pluck(-1, 5900, 2200, .175, .82, .13, .1, .07)],
    ['Bouzouki', 'ブズーキ ギリシャ Greece lute', 'Repeat bright pick strokes rapidly', pluck(4, 2690, 510, .072, .96, .28, .68, .13)],
    ['Nyckelharpa', 'ニッケルハルパ スウェーデン Sweden keyed fiddle', 'Play even bow strokes with little vibrato', bow(-13, 38, .21, .59, .44, .49, 3, 4.4)],
    ['Tin Whistle', 'ティンホイッスル アイルランド Ireland Irish flute', 'Tap quick grace notes in the upper register', wind(-9, 1, 16, .58, .074, .72, 4, 5.9)],
  ]],
];

const air = new Map([
  ['Bansuri', [1700, .09]], ['Ney', [2500, .19]], ['Quena', [3600, .105]],
  ['Zampona', [1250, .25]], ['Tin Whistle', [5800, .035]],
]);
const courses = new Map([['Charango', 7], ['Bouzouki', -5], ['Qanun', 3]]);

const colors = new Map([
  ['Biwa', ['buzzBridge', { gap: .026, buzz: .44, damping: .2 }]],
  ['Veena', ['buzzBridge', { gap: .042, buzz: .38, curvature: .6 }]],
  ['Sarod', ['sympatheticBank', { interval: 0, mix: .24, decay: 1.65 }]],
  ['Nyckelharpa', ['sympatheticBank', { interval: 7, mix: .18, decay: 1.1 }]],
  ['Charango', ['coupledStrings', { coupling: .64, mix: .21, decay: .63 }]],
  ['Qanun', ['coupledStrings', { coupling: .24, mix: .23, decay: 1.76 }]],
  ['Oud', ['bodyResonator', { size: .8, mix: .2 }]],
  ['Kora', ['bodyResonator', { size: .56, mix: .17 }]],
  ['Hichiriki', ['mouthCavity', { size: .7, mix: .14 }]],
  ['Ney', ['mouthCavity', { size: .32, mix: .17 }]],
]);

function voice(name, params) {
  const patch = modularFromPhysical({ phys_room_mix: 0.12, ...params });
  const { nodes, cables } = patch;
  const add = (id, type, params, col) => nodes.push({ id, type, params, position: { x: 22 + col * 274, y: 970 } });
  const link = (from, to, input, port = 'out') => cables.push({ from, port, to, input });
  // Combine before the velocity VCA so the extra layer follows dynamics and panning.
  function blend(layer, a, b) {
    const input = cables.find(c => c.to === 'dynamics' && c.input === 'audio');
    add('blend', 'mix4', { a, b }, 3);
    link(input.from, 'blend', 'a');
    link(layer, 'blend', 'b');
    input.from = 'blend';
  }
  if (name === 'Sho') {
    // Boost the second and fourth partials of each reed. Both passbands follow
    // MIDI pitch (including bends), with cutoffs specified at middle C.
    const input = cables.find(c => c.to === 'dynamics' && c.input === 'audio');
    add('pipes', 'mix4', { a: .66, b: .16, c: .26, d: 0 }, 3);
    link(input.from, 'pipes', 'a');
    input.from = 'pipes';
    for (const [id, cutoff, port] of [['second', 523, 'b'], ['fourth', 1047, 'c']]) {
      add(id, 'vcf', { mode: 2, cutoff, keytrack: 1, resonance: .88 }, 2);
      link('wind', id, 'audio');
      link('note', id, 'pitch', 'pitch');
      link(id, 'pipes', port);
    }
    // The fourth partial blooms after the reed speaks. Both wheel and
    // aftertouch can swell a held chord without changing its pitch.
    const breath = nodes.find(n => n.id === 'breath');
    Object.assign(breath.params, { decay: .92, sustain: .96, release: .32, curve: 0 });
    add('bloom', 'mix4', { a: .27, b: .13, c: .1, d: 0 }, 1);
    link('breath', 'bloom', 'a');
    link('note', 'bloom', 'b', 'pressure');
    link('note', 'bloom', 'c', 'mod');
    link('bloom', 'pipes', 'param:c');
  }
  if (air.has(name)) {
    const [cutoff, level] = air.get(name);
    add('air', 'noise', { level }, 0);
    add('edge', 'vcf', { mode: 2, cutoff, resonance: .27 }, 1);
    add('flow', 'vca', { level: 1 }, 2);
    link('air', 'edge', 'audio');
    link('edge', 'flow', 'audio');
    link('breath', 'flow', 'gain');
    blend('flow', 1, 1);
  }
  if (courses.has(name)) {
    const first = nodes.find(n => n.id === 'string');
    add('detune', 'cv', { scale: 1, offset: courses.get(name) / 100 }, 0);
    add('course', 'physString', { ...first.params, pick: first.params.pick + .035 }, 1);
    link('note', 'detune', 'in', 'pitch');
    link('detune', 'course', 'pitch');
    link('note', 'course', 'gate', 'gate');
    link('note', 'course', 'velocity', 'velocity');
    blend('course', .88, .61);
  }
  // Preserve the dry instrument and its MIDI routing. Put the bridge or
  // resonator before velocity and the room send, including both courses.
  const color = colors.get(name);
  if (color) {
    const [type, settings] = color;
    const input = cables.find(c => c.to === 'dynamics' && c.input === 'audio');
    add('color', type, settings, 4);
    link(input.from, 'color', 'audio');
    if (type === 'sympatheticBank' || type === 'coupledStrings') link('note', 'color', 'pitch', 'pitch');
    input.from = 'color';
  }
  return patch;
}

const roles = ['Pluck', 'Mallets', 'Strings', 'Winds'];
export const TRADITIONAL_PRESETS = banks.flatMap(([subgenre, region, rows]) =>
  rows.map(([name, aliases, hint, params]) => ({
    name, category: 'Traditional', source: 'Traditional', subgenre, role: roles[params.phys_model],
    tags: ['伝統楽器 民族楽器 world folk', region, aliases].join(' '),
    description: [subgenre, 'Physical model', hint].join(' · '),
    patch: () => voice(name, params),
  })));
