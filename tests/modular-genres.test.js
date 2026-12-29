import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileModularPatch, modular_init, modular_midi, modular_render, modular_set_patch,
  modular_transport, modularPresetIndex, searchModularPresets } from '../src/dsp/modular.js';

const banks = {
  Synthwave: ['Outrun', 'Darksynth', 'Dreamwave', 'Chillsynth', 'Spacesynth'],
  House: ['Deep House', 'Tech House', 'French House', 'Progressive House', 'Electro House'],
  Techno: ['Acid Techno', 'Dub Techno', 'Industrial Techno', 'Melodic Techno', 'Minimal Techno'],
  Trance: ['Uplifting Trance', 'Psytrance', 'Progressive Trance', 'Hard Trance', 'Goa Trance'],
  'Drum & Bass': ['Liquid', 'Neurofunk', 'Jump Up', 'Jungle', 'Dancefloor'],
  Ambient: ['Dark Ambient', 'Space Ambient', 'Drone', 'Ambient Dub', 'Berlin School'],
  'Hip Hop': ['Boom Bap', 'Trap', 'Drill', 'Lo-Fi', 'G-Funk'],
  'UK Garage': ['2-Step', 'Speed Garage', 'Bassline', 'Future Garage', 'Dub Garage'],
  Dubstep: ['Deep Dubstep', 'Brostep', 'Melodic Dubstep', 'Riddim', 'Tearout'],
  Hardcore: ['Gabber', 'Happy Hardcore', 'Frenchcore', 'Hardstyle', 'Breakbeat Hardcore'],
  Pop: ['City Pop', 'Electropop', 'Hyperpop', 'Dream Pop', 'Disco Pop'],
  Cinematic: ['Trailer', 'Sci-Fi', 'Horror', 'Fantasy', 'Minimal Score'],
};

function render(patch, macro = -1) {
  const state = {};
  modular_init(state, 24000);
  const macros = [...patch.macros];
  if (macro >= 0) macros[macro] = 1;
  modular_set_patch(state, { ...patch, macros });
  modular_midi(state, 0x90, 55, 110);
  return Float32Array.from({ length: 14400 }, (_, i) => {
    if (i === 9600) modular_midi(state, 0x80, 55, 0);
    modular_render(state);
    return state.out_l;
  });
}

for (const [genre, subgenres] of Object.entries(banks)) {
  test('Modular subgenres, preset recall and macro response: ' + genre, () => {
    const matches = searchModularPresets('synth', genre);
    if (['Synthwave', 'House', 'Techno', 'Trance', 'Drum & Bass', 'Ambient'].includes(genre))
      assert.ok(matches.filter(({ preset }) => !preset.subgenre).length >= 3);
    for (const subgenre of subgenres) {
      const filtered = searchModularPresets('synth', genre, subgenre);
      assert.ok(filtered.length >= 3, subgenre);
      assert.deepEqual(filtered, matches.filter(({ preset }) => preset.subgenre === subgenre));
    }
    for (const { preset, index } of matches) {
      const raw = preset.patch();
      const patch = compileModularPatch(raw).patch;
      assert.equal(modularPresetIndex(patch), index, preset.name);
      for (const [i, node] of raw.nodes.entries()) {
        for (const [key, value] of Object.entries(node.params))
          assert.equal(patch.nodes[i].params[key], value, preset.name + ' ' + node.id + '.' + key);
      }
      assert.equal(patch.macroNames[0], 'Tone');
      assert.match(patch.macroNames[1], /^(Decay|Release)$/);
      const normal = render(patch);
      assert.ok(normal.every(Number.isFinite) && normal.some(x => Math.abs(x) > 0.001), preset.name);
      for (const [i, name] of raw.macroNames.entries()) {
        const changed = render(patch, i);
        assert.ok(changed.every(Number.isFinite), preset.name);
        assert.ok(normal.some((x, j) => Math.abs(x - changed[j]) > 0.00001), preset.name + ' ' + name);
      }
    }
  });
}

test('Subgenre search combines tags and names, even where genres share a prefix', () => {
  assert.deepEqual(searchModularPresets('dnb reese', 'Drum & Bass', 'Neurofunk')
    .map(({ preset }) => preset.name), ['Vector Reese']);
  assert.equal(searchModularPresets('', 'House', 'Progressive Trance').length, 0);
});

test('The gated synth banks follow tempo while held and reset when released', () => {
  const rhythms = searchModularPresets('synth gated sync');
  assert.ok(rhythms.length >= 18);
  for (const { preset } of rhythms) {
    const state = {};
    modular_init(state, 24000);
    const patch = preset.patch();
    modular_set_patch(state, patch);
    const clock = patch.nodes.findIndex(n => n.type === 'gatedClock');
    modular_transport(state, 150, true, 0);
    modular_midi(state, 0x90, 48, 100);
    const gate = () => state.voices[0].signals[clock].gate;
    let edges = 0, last = 0;
    for (let i = 0; i < 9600; i++) {
      modular_render(state);
      if (gate() && !last) edges++;
      last = gate();
    }
    assert.equal(edges, patch.nodes[clock].params.pulses, preset.name);
    modular_midi(state, 0x80, 48, 0);
    modular_render(state);
    assert.equal(state.voices[0].signals[clock].reset, 1);
    assert.equal(gate(), 0);
  }
});

test('Short preset names stay unique and genre labels remain searchable', () => {
  const names = searchModularPresets('').map(({ preset }) => preset.name);
  assert.equal(new Set(names).size, names.length);
  assert.ok(names.every(name => !name.includes(' - ')));
  assert.deepEqual(searchModularPresets('UK Garage 2-Step', 'Drum Loops')
    .map(({ preset }) => preset.name), ['Skip Step']);
  assert.deepEqual(searchModularPresets('House', 'Drum Kits', 'House')
    .map(({ preset }) => preset.name), ['Loft Kit']);
});

test('Orchestra Hits are searchable, velocity sensitive and respond to each section control', () => {
  const groups = ['Tutti', 'Retro', 'Brass', 'Strings', 'Impact'];
  const hits = searchModularPresets('オケヒ', 'Orchestra Hits');
  assert.equal(hits.length, 20);
  for (const group of groups) {
    const section = searchModularPresets('orchestra hit', 'Orchestra Hits', group);
    assert.equal(section.length, 4);
    for (const { preset } of section) {
      const patch = preset.patch();
      assert.deepEqual(patch.macroNames, ['Tone', 'Body', 'Bloom', 'Impact']);
      function energy(velocity, macro = -1) {
        const state = {};
        modular_init(state, 16000);
        const macros = [...patch.macros];
        if (macro >= 0) macros[macro] = 1;
        modular_set_patch(state, { ...patch, macros });
        modular_midi(state, 0x90, 55, velocity);
        let sum = 0;
        for (let i = 0; i < 3200; i++) {
          modular_render(state);
          sum += state.out_l ** 2;
        }
        return sum;
      }
      const strong = energy(110);
      assert.ok(Number.isFinite(strong) && strong > 1 && strong > 2 * energy(46), preset.name);
      if (preset === section[0].preset) {
        for (const [index, name] of patch.macroNames.entries())
          assert.ok(Math.abs(energy(110, index) / strong - 1) > 0.001, preset.name + ' ' + name);
      }
    }
  }
});
