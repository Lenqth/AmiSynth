// Modular-only synth banks. Flat CLAP lists use the full name as the load key.
import { modularFromSynth } from './modular.js';

const chorus = (mix, rate = 0.42, depth = 3) => ({ type: 'chorus', params: { mix, rate, depth } });
const hall = (mix, size = 0.72, damping = 0.43) => ({ type: 'reverb', params: { mix, size, damping } });
const echo = (mix, feedback = 0.35, beats = 2) => ({
  type: 'echo', params: { sync: 1, beats, feedback, damping: 0.52, pingPong: 1, mix },
});

// The first effect duplicates its mono input. Keep both channels through the rest
// of the chain and replace the dry output so the effects' mix knobs stay meaningful.
function addEffects(patch, effects) {
  const output = patch.nodes.find(n => n.id === 'out');
  const input = patch.cables.find(c => c.to === output.id);
  output.type = 'fxOutput';
  output.position = { x: 22 + (6 + effects.length) * 274, y: 22 };
  input.to = effects[0].type;
  input.input = 'left';
  effects.forEach(({ type, params }, i) => {
    patch.nodes.push({ id: type, type, params, position: { x: 22 + (6 + i) * 274, y: 22 } });
    for (const port of ['left', 'right'])
      patch.cables.push({ from: type, port, to: effects[i + 1]?.type ?? output.id, input: port });
  });
}

// A = amplitude, B = filter accent. The gate follows the key, so a fresh
// press restarts the grid and note-off leaves only the release and FX tail.
function addRhythm(patch, pattern, pulses) {
  patch.nodes.push(
    { id: 'clock', type: 'gatedClock', params: { sync: 1, pulses, duty: 0.58 }, position: { x: 296, y: 1522 } },
    { id: 'rhythm', type: 'beatGrid', params: { length: pattern.length },
      grid: [...pattern].map(step => step === 'X' ? 3 : step === 'x' ? 1 : 0), position: { x: 570, y: 1522 } },
    { id: 'width', type: 'macro', params: { index: 3, from: 0.22, to: 0.94 }, position: { x: 22, y: 2122 } },
  );
  for (const cable of patch.cables) {
    if (cable.from !== 'note' || cable.port !== 'gate') continue;
    cable.from = 'rhythm';
    cable.port = cable.to === 'aenv' ? 'a' : 'b';
  }
  patch.cables.push(
    { from: 'note', port: 'gate', to: 'clock', input: 'run' },
    { from: 'width', port: 'out', to: 'clock', input: 'param:duty' },
    { from: 'clock', port: 'gate', to: 'rhythm', input: 'clock' },
    { from: 'clock', port: 'reset', to: 'rhythm', input: 'reset' },
  );
  patch.macros.push(0.5);
  patch.macroNames.push('Gate Width');
}

function synthPatch(params, effects) {
  const patch = modularFromSynth(params);
  if (effects.length) addEffects(patch, effects);
  // At 25% each macro reproduces the programmed value. Keep cutoff CV from
  // velocity, filter envelope and LFO independent of the base cutoff.
  const envelope = patch.nodes.find(n => n.id === 'aenv').params;
  const decay = envelope.sustain === 0;
  function macro(id, index, to, input, value, span) {
    patch.nodes.push({ id, type: 'macro', position: { x: 22, y: 22 + (4 + index) * 300 },
      params: { index, from: value - span, to: value + 3 * span } });
    patch.cables.push({ from: id, port: 'out', to, input: 'param:' + input });
  }
  macro('tone', 1, 'filter', 'cutoff', params.filter_cutoff_hz, params.filter_cutoff_hz * 0.6);
  const stage = decay ? 'decay' : 'release';
  const time = envelope[stage];
  macro('length', 2, 'aenv', stage, time, Math.min(time * 0.7, ((decay ? 5 : 10) - time) / 3));
  return { ...patch, macros: [0.25, 0.25], macroNames: ['Tone', decay ? 'Decay' : 'Release'] };
}

function genrePatch(category, name, tags, description, params, ...effects) {
  return { name: category + ' - ' + name, category, tags, description, source: 'Modular Synth',
    patch: () => synthPatch(params, effects) };
}

const sound = (name, description, params, ...effects) => ({ name, description, params, effects });
const rhythm = (pattern, pulses, ...args) => ({ ...sound(...args), pattern, pulses });

function bank(category, subgenre, tags, ...sounds) {
  return sounds.map(({ name, description, params, effects, pattern, pulses }) => ({
    name: [category, subgenre, name].join(' - '), category, subgenre, description, source: 'Modular Synth',
    tags: pattern ? tags + ' rhythm gated sync' : tags,
    patch() {
      const patch = synthPatch(params, effects);
      if (pattern) addRhythm(patch, pattern, pulses);
      return patch;
    },
  }));
}

const bass = { voice_mode: 1, amp_attack_ms: 2, amp_release_ms: 75, filter_env_sustain: 0 };
const pluck = { amp_attack_ms: 2, amp_decay_ms: 340, amp_sustain: 0, amp_release_ms: 145,
  filter_env_attack_ms: 1, filter_env_decay_ms: 130, filter_env_sustain: 0 };
const pad = { amp_attack_ms: 480, amp_release_ms: 1600, filter_env_attack_ms: 820,
  filter_env_release_ms: 1700, filter_resonance: 0.12, master_volume_db: -10 };
const fm = { osc1_waveform: 3, osc2_waveform: 3, osc2_level: 0, osc2_detune_cents: 0 };

const saws = { osc2_waveform: 0, osc2_detune_cents: -12 };
const lead = { voice_mode: 2, glide_ms: 55, amp_attack_ms: 9, amp_release_ms: 270 };
const keys = { amp_attack_ms: 5, amp_decay_ms: 980, amp_sustain: 0.33, amp_release_ms: 360,
  filter_env_decay_ms: 410, master_volume_db: -9 };
const sweep = (bank, position, rate, depth) => ({
  osc1_waveform: 4, osc1_wt_bank: bank, osc1_wt_position: position, lfo_rate_hz: rate, wt_position_lfo: depth,
});
const pulse = (width, rate, depth) => ({
  osc1_waveform: 1, osc1_pulse_width: width, lfo_rate_hz: rate, lfo_pulse_width: depth,
});
const stack = (voices, cents) => ({ ...saws, unison_voices: voices, unison_detune_cents: cents });
const slide = (glide_ms, decay, sustain) => ({
  ...bass, ...fm, voice_mode: 2, glide_ms, osc2_transpose_cents: 1200, fm_index: 0.31,
  amp_decay_ms: decay, amp_sustain: sustain, filter_resonance: 0.12,
});
const tines = (ratioCents, index) => ({
  ...keys, ...fm, osc2_transpose_cents: ratioCents, fm_index: index, amp_decay_ms: 1700, amp_sustain: 0.13,
});
const syncLead = (pitch, sweepCents) => ({
  ...lead, ...saws, osc1_level: 0.38, osc2_level: 0.8, osc2_hard_sync: 1,
  osc2_transpose_cents: pitch, osc2_env_pitch_cents: sweepCents,
});

export const MODULAR_GENRE_PRESETS = [
  genrePatch('Synthwave', 'Night Drive Bass', 'retro analog octave', 'Short octave pulses with a saw edge.', {
    ...bass, osc2_transpose_cents: 1200, osc2_pulse_width: 0.32, filter_cutoff_hz: 340,
    filter_env_decay_ms: 165, amp_decay_ms: 230, amp_sustain: 0.38, sub_osc_level: 0.24, master_volume_db: -3,
  }),
  genrePatch('Synthwave', 'Neon Brass', 'retro keys stab', 'Twin saws swell into a bright brass attack.', {
    osc2_waveform: 0, osc2_detune_cents: -11, amp_attack_ms: 24, filter_env_attack_ms: 65,
    filter_cutoff_hz: 680, filter_env_amount_oct: 3.6, filter_env_sustain: 0.36, master_volume_db: -9,
  }, chorus(0.23, 0.51), hall(0.11, 0.48)),
  genrePatch('Synthwave', 'Tape Pad', 'retro strings pwm', 'Slow pulse-width drift under a soft saw.', {
    ...pad, master_volume_db: -12, lfo_rate_hz: 0.28, lfo_pulse_width: 0.32, lfo_pitch_cents: 5,
    filter_cutoff_hz: 950, filter_env_amount_oct: 1.4, osc2_level: 0.73,
  }, chorus(0.34, 0.23, 4), hall(0.24)),
  genrePatch('House', 'Cellar Bass', 'deep fm organ', 'Rounded sine bass with a percussive octave modulator.', {
    ...bass, ...fm, master_volume_db: -3, fm_index: 0.23, osc2_transpose_cents: 1200, osc2_env_pitch_cents: 500,
    filter_cutoff_hz: 520, filter_env_decay_ms: 82, amp_decay_ms: 370, amp_sustain: 0.48,
  }),
  genrePatch('House', 'Loft Organ', 'deep keys chord', 'Pulse and flute-like sine a fifth above the octave.', {
    osc1_waveform: 1, osc1_pulse_width: 0.26, osc2_waveform: 3, osc2_transpose_cents: 1900,
    filter_cutoff_hz: 1450, filter_env_amount_oct: 1, amp_release_ms: 95, lfo_rate_hz: 5.7, lfo_amp: 0.17, master_volume_db: -13,
  }, chorus(0.2, 1.3, 1.4)),
  genrePatch('House', 'Vinyl Stab', 'deep chord keys', 'A clipped saw fifth with a little noise on top.', {
    ...pluck, osc2_waveform: 0, osc2_transpose_cents: 700, noise_level: 0.055,
    filter_cutoff_hz: 480, filter_env_amount_oct: 4, amp_decay_ms: 540, master_volume_db: -5,
  }, hall(0.14, 0.47)),
  genrePatch('Techno', 'Acid Bass', '303 squelch mono', 'Resonant sliding saw for short accented notes.', {
    ...bass, voice_mode: 2, glide_ms: 64, osc2_level: 0, filter_cutoff_hz: 430,
    filter_resonance: 0.73, filter_env_amount_oct: 4, filter_env_decay_ms: 210, filter_drive: 0.45,
  }),
  genrePatch('Techno', 'Alloy Pluck', 'industrial metallic fm', 'Inharmonic FM strike with a fast pitch drop.', {
    ...pluck, ...fm, osc2_transpose_cents: 1570, fm_index: 1.55, osc2_env_pitch_cents: 730,
    filter_cutoff_hz: 2300, filter_env_decay_ms: 73, amp_decay_ms: 580, master_volume_db: -2,
  }, hall(0.21, 0.45)),
  genrePatch('Techno', 'Rotor Lead', 'industrial sync', 'Hard sync sweeps through a pulsing filter.', {
    voice_mode: 1, osc1_level: 0.24, osc2_waveform: 0, osc2_level: 0.8, osc2_hard_sync: 1,
    osc2_transpose_cents: 1200, osc2_env_pitch_cents: 1750, filter_cutoff_hz: 820,
    lfo_rate_hz: 4, lfo_filter_oct: 1.3, filter_env_amount_oct: 1.5, master_volume_db: -4,
  }, echo(0.15, 0.23, 1)),
  genrePatch('Trance', 'Summit Lead', 'uplifting supersaw', 'Five detuned saw pairs for sustained hooks.', {
    osc2_waveform: 0, unison_voices: 5, unison_detune_cents: 39, filter_cutoff_hz: 3500,
    filter_env_amount_oct: 1, amp_release_ms: 510, master_volume_db: -4,
  }, chorus(0.19), hall(0.22)),
  genrePatch('Trance', 'Prism Pluck', 'uplifting arp', 'A bright upper octave that closes quickly between notes.', {
    ...pluck, osc2_waveform: 0, osc2_transpose_cents: 1200, unison_voices: 3, unison_detune_cents: 22,
    filter_cutoff_hz: 630, filter_env_amount_oct: 4, amp_decay_ms: 940, amp_release_ms: 620, filter_env_decay_ms: 330, master_volume_db: 1,
  }, echo(0.29, 0.43), hall(0.17)),
  genrePatch('Trance', 'Rolling Bass', 'psy offbeat', 'Fast filter snap with a steady sine foundation.', {
    ...bass, osc2_waveform: 3, osc2_detune_cents: 0, filter_cutoff_hz: 275,
    filter_env_attack_ms: 1, filter_env_decay_ms: 72, amp_release_ms: 38, filter_resonance: 0.14,
  }),
  genrePatch('Drum & Bass', 'Tunnel Reese', 'dnb jungle bass', 'Beating saws with a slow filter sweep.', {
    ...bass, osc2_waveform: 0, osc2_level: 0.8, osc2_detune_cents: 32, sub_osc_level: 0.28,
    filter_cutoff_hz: 670, filter_env_amount_oct: 0.8, lfo_rate_hz: 0.73, lfo_filter_oct: 1.2,
  }),
  genrePatch('Drum & Bass', 'Siren Lead', 'dnb jungle hoover', 'A diving pulse stack with animated width.', {
    voice_mode: 2, glide_ms: 90, osc1_waveform: 1, osc2_transpose_cents: -1200, osc2_env_pitch_cents: 1200,
    unison_voices: 3, unison_detune_cents: 46, lfo_rate_hz: 2.1, lfo_pulse_width: 0.29,
    filter_cutoff_hz: 2100, filter_env_decay_ms: 390, master_volume_db: -10,
  }, echo(0.16)),
  genrePatch('Drum & Bass', 'Liquid Keys', 'dnb fm piano', 'Quiet bell harmonics over a long decaying sine.', {
    ...pluck, ...fm, fm_index: 0.39, osc2_transpose_cents: 2400, osc2_detune_cents: 4,
    filter_cutoff_hz: 1100, amp_decay_ms: 1350, amp_release_ms: 450, filter_env_decay_ms: 420,
  }, chorus(0.24, 0.25), hall(0.18)),
  genrePatch('Ambient', 'Tidal Pad', 'wavetable evolving', 'Slow wavetable motion over a low triangle.', {
    ...pad, osc1_waveform: 4, osc1_wt_bank: 2, osc1_wt_position: 0.5, wt_position_lfo: 0.43,
    lfo_rate_hz: 0.13, osc2_waveform: 2, osc2_transpose_cents: -1200, filter_cutoff_hz: 1250, master_volume_db: -4,
  }, chorus(0.31, 0.18), hall(0.41, 0.89)),
  genrePatch('Ambient', 'Frost Bell', 'fm mallets keys', 'Long glassy decay with a shimmering high partial.', {
    ...pluck, ...fm, fm_index: 0.91, osc2_transpose_cents: 2310, filter_cutoff_hz: 2600,
    amp_attack_ms: 16, amp_decay_ms: 2900, amp_release_ms: 2100, lfo_rate_hz: 3.2, lfo_amp: 0.23,
    master_volume_db: -4,
  }, echo(0.2, 0.45, 4), hall(0.37, 0.88)),
  genrePatch('Ambient', 'Dusk Drone', 'pad texture noise', 'A soft fifth with filtered air and slow tremolo.', {
    ...pad, osc1_waveform: 2, osc2_transpose_cents: 700, noise_level: 0.14, filter_cutoff_hz: 540,
    filter_env_amount_oct: 1.2, amp_attack_ms: 840, amp_release_ms: 3200, lfo_rate_hz: 0.19,
    lfo_amp: 0.44, lfo_filter_oct: 0.85,
  }, hall(0.47, 0.93, 0.67)),

  ...bank('Synthwave', 'Outrun', 'retro driving arpeggio',
    sound('Interceptor Bass', 'Octave saws with a fast resonant bite for sixteenths.', {
      ...bass, ...saws, osc2_transpose_cents: 1200, filter_cutoff_hz: 510, filter_env_decay_ms: 96,
      amp_decay_ms: 270, amp_sustain: 0.57, amp_release_ms: 47, filter_drive: 0.34, master_volume_db: -4,
    }),
    sound('Overpass Lead', 'Glide into a rising sync sweep, then hold for vibrato.', {
      ...lead, ...saws, osc2_hard_sync: 1, osc1_level: 0.31, osc2_level: 0.81, osc2_transpose_cents: 1900,
      osc2_env_pitch_cents: 930, filter_env_attack_ms: 145, filter_cutoff_hz: 1650, lfo_rate_hz: 5.3, lfo_pitch_cents: 12,
    }, echo(0.21), hall(0.13)),
    sound('Tail Light Pluck', 'Narrow pulses and an upper fifth leave dotted echoes.', {
      ...pluck, ...pulse(0.27, 0.57, 0.13), osc2_waveform: 2, osc2_transpose_cents: 700,
      filter_cutoff_hz: 1350, amp_decay_ms: 640, filter_env_decay_ms: 260, master_volume_db: -4,
    }, echo(0.26, 0.39))),
  ...bank('Synthwave', 'Darksynth', 'dark synth cyberpunk industrial',
    sound('Breaker Bass', 'Driven, detuned saws grind against a stable sub.', {
      ...bass, ...saws, osc2_detune_cents: 29, sub_osc_level: 0.36, filter_cutoff_hz: 880,
      filter_drive: 0.84, filter_env_amount_oct: 1.4, filter_env_decay_ms: 260, filter_resonance: 0.16,
      master_volume_db: -2,
    }),
    sound('Laser Grid Lead', 'Fast PWM on a descending hard-sync octave.', {
      ...lead, ...pulse(0.42, 3.2, 0.31), osc2_hard_sync: 1, osc2_transpose_cents: 1200, osc2_env_pitch_cents: 2110,
      osc2_level: 0.87, filter_cutoff_hz: 1130, filter_drive: 0.55, filter_env_decay_ms: 620,
    }, hall(0.17, 0.56)),
    sound('Cold Steel Pad', 'A dark digital swell with a hollow octave underneath.', {
      ...pad, ...sweep(4, 0.52, 0.27, 0.41), osc2_transpose_cents: -1200, filter_cutoff_hz: 710,
      filter_env_amount_oct: 1.8, filter_resonance: 0.43, filter_drive: 0.29,
    }, chorus(0.28), hall(0.34, 0.82))),
  ...bank('Synthwave', 'Dreamwave', 'dream pop retro lush',
    sound('Pastel Keys', 'Soft triangle keys with a drifting pulse and a long stereo tail.', {
      ...keys, osc1_waveform: 2, osc2_level: 0.3, lfo_rate_hz: 0.34, lfo_pulse_width: 0.29,
      amp_attack_ms: 32, amp_release_ms: 860, filter_cutoff_hz: 940, filter_env_amount_oct: 1.7,
      master_volume_db: -5,
    }, chorus(0.36, 0.3), hall(0.29, 0.8)),
    sound('Ocean Glass Bell', 'Octave FM chimes with a slowly beating upper partial.', {
      ...pluck, ...fm, fm_index: 0.78, osc2_transpose_cents: 2400, osc2_detune_cents: -8,
      amp_decay_ms: 1850, amp_release_ms: 820, filter_cutoff_hz: 1680, master_volume_db: -4,
    }, echo(0.18, 0.37), hall(0.36)),
    sound('Horizon Strings', 'A slow ensemble of six saws, gently bowed in pitch.', {
      ...pad, ...stack(3, 23), filter_cutoff_hz: 1390, lfo_rate_hz: 0.43, lfo_pitch_cents: 6,
      filter_env_amount_oct: 0.83, amp_attack_ms: 650, amp_release_ms: 2200,
    }, chorus(0.32, 0.25), hall(0.28))),
  ...bank('Synthwave', 'Chillsynth', 'chillwave lo fi mellow',
    sound('Cassette Bass', 'Soft sub with a quiet pulse and a little wow.', {
      ...bass, osc1_waveform: 3, osc2_level: 0.28, filter_cutoff_hz: 370, filter_resonance: 0.12,
      lfo_rate_hz: 0.48, lfo_pitch_cents: 6, amp_attack_ms: 15, amp_release_ms: 180, master_volume_db: -2,
    }),
    sound('Boardwalk Pluck', 'A low-passed triangle double with a dusty attack.', {
      ...pluck, osc1_waveform: 2, osc2_waveform: 2, osc2_detune_cents: -14, noise_level: 0.09,
      amp_decay_ms: 960, amp_release_ms: 370, filter_cutoff_hz: 560, filter_env_decay_ms: 290,
      master_volume_db: -3,
    }, chorus(0.29, 0.52, 5), echo(0.16, 0.29, 3)),
    sound('Polaroid Pad', 'A slowly breathing PWM layer for extended chords.', {
      ...pad, ...pulse(0.46, 0.16, 0.34), osc2_waveform: 3, filter_cutoff_hz: 630,
      lfo_amp: 0.32, filter_env_amount_oct: 1.1, amp_attack_ms: 250,
    }, chorus(0.24, 0.18, 6), hall(0.26, 0.65, 0.73))),

  ...bank('House', 'Deep House', 'warm soulful garage',
    sound('Basement Bass', 'Round triangle body with a short octave knock.', {
      ...bass, osc1_waveform: 2, osc2_waveform: 3, osc2_transpose_cents: 1200, osc2_env_pitch_cents: 320,
      filter_cutoff_hz: 295, filter_env_decay_ms: 74, amp_decay_ms: 410, amp_sustain: 0.52, master_volume_db: -4,
    }),
    sound('Velour Keys', 'A tine-like third harmonic settles into a muted chord.', {
      ...keys, ...fm, fm_index: 0.63, osc2_transpose_cents: 1902, filter_cutoff_hz: 780,
      filter_env_decay_ms: 350, amp_decay_ms: 1620, lfo_rate_hz: 4.8, lfo_amp: 0.17, master_volume_db: -7,
    }, chorus(0.26), hall(0.16, 0.51)),
    sound('Smoked Chord', 'Filtered pulse fifths with a slow-moving stereo image.', {
      ...keys, ...pulse(0.34, 0.58, 0.19), osc2_waveform: 0, osc2_transpose_cents: 700,
      filter_cutoff_hz: 410, filter_env_amount_oct: 2.3, amp_sustain: 0.16, filter_resonance: 0.38,
    }, chorus(0.21), echo(0.18, 0.23))),
  ...bank('House', 'Tech House', 'minimal club groove',
    sound('Pocket Bass', 'Descending sync chirp with a firm low end.', {
      ...bass, osc2_hard_sync: 1, osc2_env_pitch_cents: 1420, filter_cutoff_hz: 395, filter_drive: 0.39,
      filter_env_decay_ms: 130, amp_decay_ms: 240, amp_sustain: 0.28, master_volume_db: 3,
    }),
    sound('Woodblock Pluck', 'A short detuned FM hit that leaves the next beat clear.', {
      ...pluck, ...fm, fm_index: 1.13, osc2_transpose_cents: 1350, osc2_env_pitch_cents: -450,
      filter_cutoff_hz: 1260, filter_env_decay_ms: 140, amp_decay_ms: 365, master_volume_db: -1,
    }, hall(0.11, 0.27)),
    sound('Cut In Stab', 'A pinched bandpass sweep through a bright saw octave.', {
      ...pluck, ...saws, osc2_transpose_cents: 1200, filter_mode: 2, filter_cutoff_hz: 680,
      filter_resonance: 0.38, filter_env_amount_oct: 1.9, filter_env_decay_ms: 270, amp_decay_ms: 560,
      master_volume_db: 1,
    }, echo(0.17, 0.2, 0))),
  ...bank('House', 'French House', 'disco filter funk',
    sound('Velvet Rope Bass', 'Bouncy pulse bass with a quick filter accent.', {
      ...bass, ...pulse(0.36, 1.4, 0.12), osc2_waveform: 0, osc2_transpose_cents: -1200,
      filter_cutoff_hz: 480, filter_resonance: 0.48, filter_env_decay_ms: 240, amp_sustain: 0.49,
    }),
    sound('Mirrors Strings', 'A bright octave ensemble with a sweeping lowpass.', {
      ...pad, ...stack(2, 19), osc2_transpose_cents: 1200, filter_cutoff_hz: 970, amp_attack_ms: 105,
      filter_env_attack_ms: 320, lfo_rate_hz: 0.51, lfo_filter_oct: 1.4,
    }, chorus(0.37, 0.61), hall(0.14)),
    sound('Chrome Chord', 'Detuned saws open late for a wah-like accent.', {
      ...keys, ...saws, filter_cutoff_hz: 490, filter_env_attack_ms: 92, filter_env_decay_ms: 520,
      filter_drive: 0.36, filter_resonance: 0.51, amp_release_ms: 150,
    }, chorus(0.24, 0.81))),
  ...bank('House', 'Progressive House', 'prog melodic festival',
    sound('Ridge Pluck', 'A rounded saw stack with staggered stereo repeats.', {
      ...pluck, ...stack(3, 16), filter_cutoff_hz: 870, filter_env_decay_ms: 470, amp_decay_ms: 1080, amp_release_ms: 430,
      master_volume_db: -1,
    }, echo(0.24, 0.41), hall(0.19)),
    sound('Beacon Lead', 'A singing octave pair for legato lines.', {
      ...lead, ...stack(3, 25), osc2_transpose_cents: 1200, filter_cutoff_hz: 2230, amp_attack_ms: 24,
      filter_env_amount_oct: 1.2, lfo_pitch_cents: 9, lfo_rate_hz: 5.1,
    }, echo(0.19), hall(0.25)),
    sound('Skyline Pad', 'Slowly opening harmonic table above a steady root.', {
      ...pad, ...sweep(3, 0.44, 0.19, 0.34), osc2_waveform: 3, amp_attack_ms: 320, filter_cutoff_hz: 1850,
      filter_env_amount_oct: 1.5, filter_env_attack_ms: 1280, master_volume_db: -6,
    }, chorus(0.33), hall(0.32, 0.81))),

  ...bank('Techno', 'Acid Techno', '303 squelch slide',
    sound('Corrosive Bass', 'A narrow pulse through a driven, sharply resonant filter.', {
      ...bass, ...lead, osc1_waveform: 1, osc1_pulse_width: 0.32, osc2_level: 0, amp_release_ms: 58,
      filter_cutoff_hz: 615, filter_drive: 0.68, filter_resonance: 0.79, filter_env_decay_ms: 315,
      filter_velocity_amount: 0.76, filter_env_amount_oct: 3.8,
    }),
    sound('Bend Lead', 'A rising resonant whistle that slides between held notes.', {
      ...lead, osc2_waveform: 0, osc2_hard_sync: 1, osc2_transpose_cents: 700, osc2_env_pitch_cents: -670,
      filter_env_attack_ms: 170, filter_cutoff_hz: 745, filter_resonance: 0.71, filter_env_decay_ms: 420,
      master_volume_db: -8,
    }, echo(0.19, 0.29, 1)),
    sound('Citric Pluck', 'A sharp octave pair with a downward filter snap.', {
      ...pluck, osc2_transpose_cents: 1200, filter_resonance: 0.63, filter_cutoff_hz: 970, filter_drive: 0.32,
      filter_env_decay_ms: 370, amp_decay_ms: 750, filter_env_amount_oct: 2.7, master_volume_db: -4,
    }, echo(0.24, 0.39, 2))),
  ...bank('Techno', 'Dub Techno', 'dub delay space',
    sound('Mist Chord', 'A low-passed stab that dissolves into dotted repeats.', {
      ...keys, ...saws, filter_cutoff_hz: 390, filter_env_decay_ms: 240, filter_resonance: 0.46,
      amp_release_ms: 480, amp_sustain: 0.08, noise_level: 0.07, master_volume_db: -2,
    }, echo(0.42, 0.65), hall(0.34, 0.83, 0.62)),
    sound('Sound System Sub', 'A sine foundation with a faint octave of phase modulation.', {
      ...bass, ...fm, fm_index: 0.32, osc2_transpose_cents: 1200, amp_attack_ms: 14, filter_cutoff_hz: 235,
      filter_env_amount_oct: 1.1, amp_release_ms: 270, filter_resonance: 0.07, master_volume_db: -3,
    }),
    sound('Dust Wash', 'High-passed noise over slow moving pulse harmonics.', {
      ...pad, ...pulse(0.42, 0.22, 0.29), noise_level: 0.44, osc2_level: 0.13, filter_mode: 1,
      filter_cutoff_hz: 1070, filter_env_amount_oct: -1.6, lfo_filter_oct: 1.3, master_volume_db: -6,
    }, echo(0.33, 0.51, 4), hall(0.48, 0.87))),
  ...bank('Techno', 'Industrial Techno', 'warehouse metal distorted',
    sound('Forge Bass', 'Rough FM overtones with a sliding modulator and filter drive.', {
      ...bass, ...fm, fm_index: 2.4, osc2_transpose_cents: 711, osc2_env_pitch_cents: 420,
      filter_cutoff_hz: 830, filter_drive: 0.89, filter_env_decay_ms: 440, sub_osc_level: 0.19,
      master_volume_db: -3,
    }),
    sound('Hydraulic Stab', 'An abrasive sync transient backed by filtered noise.', {
      ...pluck, ...saws, osc2_hard_sync: 1, osc2_transpose_cents: 1900, osc2_env_pitch_cents: 2080,
      filter_mode: 2, filter_cutoff_hz: 890, filter_drive: 0.62, noise_level: 0.27,
      amp_decay_ms: 760, filter_env_decay_ms: 410, master_volume_db: 2,
    }, hall(0.22, 0.37)),
    sound('Sparks Lead', 'A stepped random LFO jumps between digital harmonics.', {
      ...lead, ...sweep(4, 0.5, 7.4, 0.44), lfo_waveform: 4, lfo_filter_oct: 0.8, osc2_transpose_cents: -1200,
      filter_drive: 0.73, filter_cutoff_hz: 1920, filter_resonance: 0.42,
    }, echo(0.16, 0.25, 0))),
  ...bank('Techno', 'Melodic Techno', 'hypnotic progressive',
    sound('Eventide Pluck', 'A plucked vowel sweep with a soft triangle underneath.', {
      ...pluck, ...sweep(2, 0.36, 0.33, 0.2), wt_position_filter_env: 0.41, osc2_waveform: 2,
      filter_cutoff_hz: 1230, amp_decay_ms: 1270, amp_release_ms: 590, filter_env_decay_ms: 620,
      master_volume_db: 1,
    }, echo(0.29, 0.48), hall(0.23)),
    sound('Pendulum Bass', 'Steady root with a swaying resonant midrange.', {
      ...bass, ...saws, osc2_transpose_cents: 700, filter_cutoff_hz: 420, filter_env_amount_oct: 1.6,
      filter_resonance: 0.41, lfo_rate_hz: 2, lfo_filter_oct: 1.25,
    }),
    sound('Umbra Pad', 'A slowly beating fifth behind a rising bandpass.', {
      ...pad, ...saws, osc2_transpose_cents: 700, filter_mode: 2, filter_cutoff_hz: 480, filter_env_amount_oct: 1.8,
      filter_env_attack_ms: 1460, filter_env_sustain: 0.54, filter_resonance: 0.39, master_volume_db: -2,
    }, chorus(0.27, 0.22), hall(0.41, 0.89))),

  ...bank('Trance', 'Uplifting Trance', 'anthem euphoric supersaw',
    sound('Cloudbreak Lead', 'A broad wall of saws with a slower filter bloom.', {
      ...lead, ...stack(5, 52), filter_cutoff_hz: 2350, filter_env_attack_ms: 118,
      filter_env_amount_oct: 1.6, amp_release_ms: 590, amp_attack_ms: 19,
    }, echo(0.2, 0.43), hall(0.29, 0.8)),
    sound('Satellite Pluck', 'Octave pulses float above a triangle foundation.', {
      ...pluck, ...pulse(0.33, 0.84, 0.18), osc2_waveform: 2, osc2_transpose_cents: -1200,
      filter_cutoff_hz: 1480, filter_env_decay_ms: 470, amp_decay_ms: 1160, amp_release_ms: 740,
      master_volume_db: -4,
    }, echo(0.31, 0.42), hall(0.21)),
    sound('Halo Choir', 'A sustained vowel sweep with a high octave glint.', {
      ...pad, ...sweep(2, 0.51, 0.17, 0.36), osc2_waveform: 3, osc2_level: 0.2, osc2_transpose_cents: 1200,
      filter_cutoff_hz: 2800, amp_attack_ms: 770, amp_release_ms: 2480, master_volume_db: -3,
    }, chorus(0.39), hall(0.38, 0.86))),
  ...bank('Trance', 'Psytrance', 'psy full on psychedelic',
    sound('Kinetic Bass', 'A tiny saw click over a short, clean fundamental.', {
      ...bass, osc2_level: 0, filter_cutoff_hz: 455, filter_resonance: 0.08, filter_drive: 0.29,
      filter_env_attack_ms: 1, filter_env_decay_ms: 49, amp_decay_ms: 195, amp_sustain: 0.39, amp_release_ms: 24,
      master_volume_db: 0,
    }),
    sound('Spore Lead', 'A stepped random filter speaks through a vowel table.', {
      ...lead, ...sweep(2, 0.5, 9.5, 0.46), lfo_waveform: 4, lfo_filter_oct: 1.4, osc2_level: 0.19,
      filter_cutoff_hz: 1640, filter_resonance: 0.51, filter_drive: 0.39,
    }, echo(0.23, 0.43, 0)),
    sound('Ion Ping', 'A steep FM pitch drop with sixteenth-note ricochets.', {
      ...pluck, ...fm, fm_index: 1.83, osc2_transpose_cents: 1200, osc2_env_pitch_cents: 2160,
      filter_cutoff_hz: 2660, filter_env_decay_ms: 280, amp_decay_ms: 490, amp_release_ms: 260,
      master_volume_db: -2,
    }, echo(0.32, 0.53, 0))),
  ...bank('Trance', 'Progressive Trance', 'prog atmospheric',
    sound('Contour Bass', 'An offbeat pulse with a soft attack and a saw sub.', {
      ...bass, ...pulse(0.46, 0.44, 0.27), osc2_waveform: 0, osc2_transpose_cents: -1200,
      filter_cutoff_hz: 450, filter_env_attack_ms: 29, filter_env_decay_ms: 360, amp_attack_ms: 13,
      master_volume_db: -8,
    }),
    sound('Blue Hour Pad', 'A slowly modulated harmonic table under a pulsing amplitude envelope.', {
      ...pad, ...sweep(3, 0.5, 2.1, 0.22), lfo_amp: 0.56, osc2_waveform: 2, filter_cutoff_hz: 1470,
      amp_attack_ms: 510, filter_env_amount_oct: 1.25, master_volume_db: -4,
    }, chorus(0.24, 0.16), hall(0.23)),
    sound('Crossing Lead', 'A curved sync attack settles into a clear fifth.', {
      ...lead, ...saws, osc2_hard_sync: 1, osc2_transpose_cents: 700, osc2_env_pitch_cents: 1170,
      filter_cutoff_hz: 1180, filter_env_decay_ms: 820, amp_release_ms: 410,
    }, echo(0.28, 0.37), hall(0.16))),
  ...bank('Trance', 'Hard Trance', 'rave hard dance',
    sound('Impact Bass', 'A driven octave saw designed for the upbeat.', {
      ...bass, ...saws, osc2_transpose_cents: -1200, osc2_level: 0.81, filter_cutoff_hz: 710,
      filter_drive: 0.71, amp_decay_ms: 280, amp_sustain: 0.54, filter_env_decay_ms: 115, master_volume_db: -1,
    }),
    sound('Stadium Lead', 'Bright narrow pulses cut through a detuned saw stack.', {
      ...lead, ...stack(3, 44), osc2_waveform: 1, osc2_pulse_width: 0.23, filter_cutoff_hz: 3620,
      amp_attack_ms: 4, filter_drive: 0.37, filter_env_amount_oct: 1,
    }, echo(0.17, 0.32, 1), hall(0.17, 0.58)),
    sound('Riot Stab', 'Short rave fifths with a downward pitch snap.', {
      ...pluck, ...stack(3, 21), osc2_transpose_cents: 700, osc2_env_pitch_cents: 330,
      filter_cutoff_hz: 1980, filter_env_decay_ms: 160, amp_decay_ms: 710,
    }, hall(0.23, 0.55))),

  ...bank('Drum & Bass', 'Liquid', 'dnb liquid funk soulful',
    sound('Undertow Sub', 'A gliding sine with a gentle triangle edge.', {
      ...bass, voice_mode: 2, glide_ms: 110, osc1_waveform: 3, osc2_waveform: 2, osc2_level: 0.28,
      osc2_transpose_cents: 1200, filter_cutoff_hz: 310, amp_attack_ms: 12, amp_release_ms: 220,
    }),
    sound('Rainfall Keys', 'A falling FM overtone and a quiet, sustained root.', {
      ...keys, ...fm, osc2_transpose_cents: 1200, osc2_env_pitch_cents: 170, fm_index: 1.02,
      filter_cutoff_hz: 1160, filter_env_decay_ms: 95, amp_decay_ms: 2040, amp_release_ms: 630,
      master_volume_db: -7,
    }, chorus(0.27, 0.32), hall(0.31)),
    sound('Dawn Pad', 'A broad, mellow saw chord that opens from below.', {
      ...pad, ...saws, filter_cutoff_hz: 660, filter_env_attack_ms: 1260, amp_release_ms: 2500,
      filter_env_amount_oct: 1.95, lfo_rate_hz: 0.23, lfo_pitch_cents: 7, master_volume_db: -7,
    }, chorus(0.32), hall(0.38, 0.84))),
  ...bank('Drum & Bass', 'Neurofunk', 'dnb neuro techstep',
    sound('Mandible Growl', 'Scanning vowel harmonics under a driven resonant filter.', {
      ...bass, ...sweep(2, 0.5, 2.7, 0.47), osc2_waveform: 0, osc2_detune_cents: 37,
      filter_cutoff_hz: 1260, filter_drive: 0.67, lfo_filter_oct: 1.57, filter_resonance: 0.41,
      master_volume_db: -4,
    }),
    sound('Vector Reese', 'Detuned saws move in and out of a swept notch.', {
      ...bass, ...stack(3, 61), filter_mode: 3, filter_cutoff_hz: 720, lfo_rate_hz: 1.6, lfo_filter_oct: 2.8,
      sub_osc_level: 0.26, filter_env_amount_oct: 1, filter_drive: 0.53, master_volume_db: -3,
    }),
    sound('Servo Lead', 'An inharmonic FM sweep skips across a bandpass.', {
      ...lead, ...fm, fm_index: 2.6, osc2_transpose_cents: 1370, osc2_env_pitch_cents: -980,
      filter_cutoff_hz: 980, filter_mode: 2, filter_env_decay_ms: 610, lfo_rate_hz: 6, lfo_filter_oct: 0.81,
      master_volume_db: -1,
    }, echo(0.14, 0.24, 1))),
  ...bank('Drum & Bass', 'Jump Up', 'dnb jumpup wobble',
    sound('Elastic Bass', 'A fast resonant filter wobble over a solid octave.', {
      ...bass, ...saws, osc2_transpose_cents: 1200, filter_cutoff_hz: 610, filter_resonance: 0.61,
      lfo_rate_hz: 5.8, lfo_filter_oct: 2.15, filter_env_amount_oct: 0.53, filter_drive: 0.4,
    }),
    sound('Croak Growl', 'A hollow FM croak with a plunging modulator.', {
      ...bass, ...fm, fm_index: 3.2, osc2_transpose_cents: 1900, osc2_env_pitch_cents: 1690,
      filter_cutoff_hz: 750, filter_env_decay_ms: 480, filter_drive: 0.65, amp_sustain: 0.51,
      master_volume_db: -1,
    }),
    sound('Air Horn Lead', 'A sharp upward pitch scoop into a thick fifth.', {
      ...lead, ...stack(3, 28), osc2_transpose_cents: 700, osc2_env_pitch_cents: -560,
      filter_cutoff_hz: 1820, filter_env_decay_ms: 255, filter_drive: 0.42, amp_release_ms: 142,
    }, hall(0.16, 0.48))),
  ...bank('Drum & Bass', 'Jungle', 'dnb old school breaks',
    sound('Pressure Sub', 'Short downward pitch kick on a rounded sine tail.', {
      ...bass, osc1_waveform: 3, osc1_level: 0.09, osc2_waveform: 3, osc2_level: 0.84,
      osc2_detune_cents: 0, osc2_env_pitch_cents: 1140, filter_env_decay_ms: 147, filter_cutoff_hz: 440,
      amp_decay_ms: 1320, amp_sustain: 0.33, amp_release_ms: 245,
    }),
    sound('Pirate Hoover', 'Detuned PWM stack with a long octave dive.', {
      ...lead, ...stack(3, 55), ...pulse(0.42, 1.4, 0.33), osc2_env_pitch_cents: 1930,
      osc2_transpose_cents: -1200, osc2_level: 0.87, filter_env_decay_ms: 1120, filter_cutoff_hz: 2200,
      master_volume_db: -8,
    }, chorus(0.35, 0.62, 5)),
    sound('Ragga Organ', 'Short square organ chops with a trailing dub repeat.', {
      ...keys, osc1_waveform: 1, osc2_waveform: 3, osc2_transpose_cents: 1200, filter_cutoff_hz: 1080,
      filter_env_amount_oct: 1.2, amp_decay_ms: 430, amp_sustain: 0.55, amp_release_ms: 74, master_volume_db: -12,
    }, echo(0.3, 0.54, 2))),

  ...bank('Ambient', 'Dark Ambient', 'cinematic horror atmosphere',
    sound('Submerged Drone', 'A slowly shifting dissonant low interval in a dark hall.', {
      ...pad, ...saws, osc2_transpose_cents: -1100, filter_cutoff_hz: 380, filter_env_amount_oct: 1.14,
      lfo_rate_hz: 0.093, lfo_filter_oct: 0.94, amp_attack_ms: 1070, amp_release_ms: 3450, master_volume_db: -8,
    }, hall(0.48, 0.96, 0.76)),
    sound('Iron Bell', 'An inharmonic FM strike with a slow pitch descent.', {
      ...pluck, ...fm, fm_index: 1.67, osc2_transpose_cents: 1610, osc2_env_pitch_cents: 54,
      filter_cutoff_hz: 1290, amp_decay_ms: 3610, amp_release_ms: 2650, filter_env_decay_ms: 1830,
      master_volume_db: -8,
    }, hall(0.48, 0.93, 0.62)),
    sound('Cinder Texture', 'Filtered air and digital harmonics swell in narrow bands.', {
      ...pad, ...sweep(4, 0.48, 0.16, 0.42), noise_level: 0.51, osc2_level: 0.08, filter_mode: 2,
      filter_cutoff_hz: 710, filter_resonance: 0.41, filter_env_amount_oct: -1, lfo_filter_oct: 0.81,
      master_volume_db: -1,
    }, echo(0.26, 0.61, 4), hall(0.41, 0.88))),
  ...bank('Ambient', 'Space Ambient', 'cosmic space music',
    sound('Redshift Pad', 'Sustained octaves with a fine shimmer and long release.', {
      ...pad, ...stack(3, 15), osc2_transpose_cents: 1200, filter_cutoff_hz: 1250, amp_release_ms: 3600,
      filter_env_attack_ms: 1890, lfo_pitch_cents: 4, lfo_rate_hz: 0.18,
    }, chorus(0.29, 0.16, 5), hall(0.45, 0.93)),
    sound('Pulsar Pluck', 'Small digital points of light with long stereo repeats.', {
      ...pluck, ...sweep(4, 0.36, 0.49, 0.25), osc2_waveform: 3, osc2_transpose_cents: 1200,
      filter_cutoff_hz: 2180, filter_env_decay_ms: 520, amp_decay_ms: 1350, amp_release_ms: 790,
      master_volume_db: 2,
    }, echo(0.41, 0.64, 4), hall(0.33, 0.83)),
    sound('Orbit Lead', 'A gliding sine doubled by a high, drifting triangle.', {
      ...lead, glide_ms: 340, osc1_waveform: 3, osc2_waveform: 2, osc2_transpose_cents: 1900,
      lfo_amp: 0.24, amp_attack_ms: 135, amp_release_ms: 1680, filter_cutoff_hz: 2060, lfo_rate_hz: 4.1, lfo_pitch_cents: 14,
      master_volume_db: -3,
    }, echo(0.29, 0.52, 3), hall(0.38, 0.89))),
  ...bank('Ambient', 'Drone', 'minimal sustained meditation',
    sound('Root Drone', 'Near-unison triangles swell against a soft sub octave.', {
      ...pad, osc1_waveform: 2, osc2_waveform: 2, osc2_detune_cents: -5, sub_osc_level: 0.12,
      filter_cutoff_hz: 610, filter_env_amount_oct: 0.64, amp_attack_ms: 960, amp_release_ms: 4200,
    }, hall(0.32, 0.9)),
    sound('Breathing Choir', 'A slow vowel cycle follows the rise and fall of the amplitude.', {
      ...pad, ...sweep(2, 0.28, 0.09, 0.23), wt_position_amp_env: 0.41, osc2_waveform: 3, osc2_level: 0.19,
      filter_cutoff_hz: 1950, lfo_amp: 0.52, amp_attack_ms: 1440, amp_release_ms: 3800, master_volume_db: -2,
    }, chorus(0.35, 0.18, 4), hall(0.43, 0.9)),
    sound('Harmonic Tide Drone', 'A slow lowpass sweep across a bank of overtones.', {
      ...pad, ...sweep(3, 0.5, 0.071, 0.47), osc2_transpose_cents: -1200, osc2_level: 0.22,
      filter_cutoff_hz: 970, lfo_filter_oct: 1.78, amp_attack_ms: 1130, amp_release_ms: 3950,
      master_volume_db: -3,
    }, echo(0.19, 0.57, 5), hall(0.32, 0.84))),
  ...bank('Ambient', 'Ambient Dub', 'downtempo dub chillout',
    sound('Lagoon Keys', 'A soft sine mallet with a long, syncopated echo.', {
      ...keys, ...fm, fm_index: 0.52, osc2_transpose_cents: 2400, filter_cutoff_hz: 820, amp_attack_ms: 17,
      amp_sustain: 0.19, amp_release_ms: 870, amp_decay_ms: 1490, master_volume_db: -4,
    }, echo(0.38, 0.61), hall(0.3, 0.79)),
    sound('Low Current Bass', 'A mellow triangle slides above a deep sine layer.', {
      ...bass, voice_mode: 2, glide_ms: 175, osc1_waveform: 2, osc2_waveform: 3, osc2_transpose_cents: -1200,
      filter_cutoff_hz: 315, filter_env_amount_oct: 1.2, filter_env_attack_ms: 64, amp_release_ms: 390,
    }),
    sound('Lichen Stab', 'Muted PWM chords trail into filtered stereo repeats.', {
      ...pluck, ...pulse(0.37, 0.31, 0.26), osc2_waveform: 2, osc2_transpose_cents: 700,
      amp_attack_ms: 23, amp_decay_ms: 1180, amp_release_ms: 520, filter_cutoff_hz: 640, filter_env_decay_ms: 570,
      master_volume_db: -8,
    }, echo(0.4, 0.59, 3), hall(0.25, 0.77))),

  // Hold a key. X opens both envelopes, x opens only the amp and . is a rest.
  ...bank('Synthwave', 'Spacesynth', 'italo disco retro',
    rhythm('XxXxXxxX', 4, 'Rocket Bass', 'Even sixteenths with shifting octave accents.', {
      ...bass, ...saws, osc2_transpose_cents: 1200, filter_cutoff_hz: 365, filter_env_decay_ms: 118, amp_release_ms: 56,
    }),
    rhythm('X.x.Xx.x', 4, 'Starlight Chord', 'Bright syncopated pulse chords.', {
      ...keys, ...pulse(0.35, 0.53, 0.21), osc2_waveform: 0, amp_release_ms: 96, filter_cutoff_hz: 850,
      master_volume_db: -11,
    }, chorus(0.26), echo(0.17, 0.31)),
    rhythm('X.xX.xX.', 4, 'Comet Bell', 'A glassy repeating figure with a long echo.', {
      ...pluck, ...fm, fm_index: 1.1, osc2_transpose_cents: 1902, filter_cutoff_hz: 1130, amp_release_ms: 145,
      master_volume_db: -1,
    }, echo(0.28, 0.44), hall(0.24))),
  ...bank('House', 'Electro House', 'electro club',
    rhythm('X.xx.Xx.', 4, 'Jack Bass', 'Staggered saw pulses with a snappy attack.', {
      ...bass, ...saws, osc2_detune_cents: 23, filter_cutoff_hz: 510, filter_drive: 0.42, filter_env_decay_ms: 167,
      master_volume_db: -4,
    }),
    rhythm('X.Xx.X.x', 4, 'Flash Stab', 'Driven sync stabs with upper-octave accents.', {
      ...keys, osc2_hard_sync: 1, osc2_transpose_cents: 1200, osc2_env_pitch_cents: 1300,
      filter_cutoff_hz: 810, filter_drive: 0.52, amp_release_ms: 87, master_volume_db: -11,
    }, hall(0.16, 0.41)),
    rhythm('Xxx.X.Xx', 4, 'Voltage Lead', 'A bouncing fifth with sixteenth-note gaps.', {
      ...lead, ...stack(2, 31), osc2_transpose_cents: 700, filter_cutoff_hz: 1460, amp_release_ms: 78,
    }, echo(0.19, 0.32, 1))),
  ...bank('Techno', 'Minimal Techno', 'minimal microhouse',
    rhythm('X..x.X.', 4, 'Seven Pluck', 'A seven-step FM loop that slips across the bar.', {
      ...pluck, ...fm, fm_index: 1.3, osc2_transpose_cents: 820, filter_cutoff_hz: 1120, amp_decay_ms: 275,
      master_volume_db: -1,
    }, echo(0.21, 0.34, 1)),
    rhythm('X.x.x', 4, 'Five Bass', 'A repeating five-step triangle pulse.', {
      ...bass, osc1_waveform: 2, osc2_level: 0.35, filter_cutoff_hz: 320, amp_release_ms: 66,
    }),
    rhythm('X...x.X...x.', 4, 'Porcelain Keys', 'A spare, airy chord sequence over three beats.', {
      ...keys, ...sweep(3, 0.5, 0.24, 0.38), noise_level: 0.087, filter_cutoff_hz: 680, amp_release_ms: 231,
      master_volume_db: -6,
    }, hall(0.3, 0.66))),
  ...bank('Trance', 'Goa Trance', 'psy goa',
    rhythm('XxxXxxXx', 4, 'Spiral Lead', 'A resonant sync line with three-step accents.', {
      ...lead, ...saws, osc2_hard_sync: 1, osc2_env_pitch_cents: 1900, filter_cutoff_hz: 880,
      filter_resonance: 0.67, amp_release_ms: 53, filter_env_decay_ms: 128, master_volume_db: -10,
    }, echo(0.21, 0.44)),
    rhythm('X.xXx.xX', 4, 'Mirage Chord', 'Shimmering gated fifths with vowel harmonics.', {
      ...keys, ...sweep(2, 0.5, 0.49, 0.44), osc2_transpose_cents: 700, filter_cutoff_hz: 1390, amp_release_ms: 97,
    }, chorus(0.21), hall(0.23)),
    rhythm('Xxx.Xxx.', 4, 'Tripwire Bass', 'Three tight pulses and a rest for each beat.', {
      ...bass, osc2_waveform: 3, osc2_detune_cents: 0, filter_cutoff_hz: 340, amp_release_ms: 38,
      filter_env_decay_ms: 89, filter_resonance: 0.15,
    })),
  ...bank('Drum & Bass', 'Dancefloor', 'dnb anthem',
    rhythm('X..x.Xx.', 4, 'Floodlight Lead', 'A wide octave hook with clipped note endings.', {
      ...lead, ...stack(3, 36), osc2_transpose_cents: 1200, filter_cutoff_hz: 1720, amp_release_ms: 115,
      master_volume_db: -3,
    }, echo(0.16), hall(0.16)),
    rhythm('X.xx.X..', 4, 'Charge Reese', 'Short reese stabs that alternate dark and bright.', {
      ...bass, ...saws, osc2_detune_cents: 47, sub_osc_level: 0.24, filter_cutoff_hz: 470, amp_release_ms: 88,
      master_volume_db: -4,
    }),
    rhythm('Xx.Xx.x.', 2, 'Backlight Chord', 'Half-speed chord chops with a long stereo tail.', {
      ...keys, ...pulse(0.48, 0.9, 0.28), osc2_waveform: 2, filter_cutoff_hz: 1120, amp_release_ms: 190,
    }, chorus(0.29), hall(0.29))),
  ...bank('Ambient', 'Berlin School', 'kosmische sequencer',
    rhythm('Xxx.X.x', 2, 'Observatory Pluck', 'A seven-step filter pulse across a slow echo.', {
      ...pluck, ...saws, osc2_transpose_cents: 1200, filter_cutoff_hz: 540, filter_resonance: 0.55, amp_decay_ms: 775,
      master_volume_db: -2,
    }, echo(0.31, 0.49), hall(0.19)),
    rhythm('X...x..X..', 2, 'Pendulum Bell', 'A sparse ten-step chime with long decays.', {
      ...pluck, ...fm, fm_index: 0.87, osc2_transpose_cents: 2170, filter_cutoff_hz: 1570,
      amp_decay_ms: 2070, amp_release_ms: 1420, master_volume_db: -1,
    }, echo(0.33, 0.51, 4), hall(0.39, 0.84)),
    rhythm('X.xX.x..', 2, 'Phases Pad', 'A soft gated chord layer with a rolling harmonic sweep.', {
      ...pad, ...sweep(3, 0.43, 0.15, 0.41), amp_attack_ms: 42, amp_release_ms: 435,
      filter_env_attack_ms: 87, filter_cutoff_hz: 820, master_volume_db: -5,
    }, chorus(0.32), hall(0.36))),

  ...bank('Hip Hop', 'Boom Bap', 'east coast vinyl sample',
    sound('Crate Bass', 'Filtered octave bass with a short plucked attack.', {
      ...bass, osc1_waveform: 2, osc2_waveform: 0, osc2_transpose_cents: 1200, osc2_level: 0.25,
      filter_cutoff_hz: 320, filter_env_decay_ms: 160, amp_decay_ms: 810, amp_sustain: 0.21,
      master_volume_db: 1,
    }),
    sound('Dust Cap Keys', 'Muted electric keys with vinyl-like pitch drift.', {
      ...tines(1902, 0.81), noise_level: 0.047, lfo_rate_hz: 0.63, lfo_pitch_cents: 9, filter_cutoff_hz: 670,
    }, chorus(0.22, 0.31), hall(0.12, 0.44)),
    sound('Horn Cut Stab', 'A brassy hit with a quick swell and an abrupt tail.', {
      ...pluck, ...saws, osc2_transpose_cents: 700, amp_attack_ms: 17, filter_env_attack_ms: 41,
      filter_cutoff_hz: 570, amp_decay_ms: 860, amp_release_ms: 90, master_volume_db: -8,
    }, hall(0.17, 0.49))),
  ...bank('Hip Hop', 'Trap', '808 south',
    sound('Trunk Sub', 'A pitched attack rolls into a long sliding sub.', {
      ...slide(84, 2340, 0.3), fm_index: 0.62, osc1_level: 0.36, osc2_level: 0.74, osc2_transpose_cents: 0,
      osc2_env_pitch_cents: 1070, filter_env_decay_ms: 91, filter_cutoff_hz: 460, filter_drive: 0.5,
      master_volume_db: -3,
    }),
    sound('Ice Bell', 'A bright high chime with a tumbling echo.', {
      ...pluck, ...fm, fm_index: 0.92, osc2_transpose_cents: 2320, amp_decay_ms: 1910,
      amp_release_ms: 1120, filter_cutoff_hz: 2470, master_volume_db: -4,
    }, echo(0.22, 0.42, 1), hall(0.32, 0.82)),
    sound('Pocket Flute Lead', 'A breathy triangle with a small scoop on each attack.', {
      ...lead, osc1_waveform: 2, osc2_waveform: 3, osc2_env_pitch_cents: -135, filter_env_decay_ms: 145,
      noise_level: 0.1, amp_attack_ms: 33, lfo_rate_hz: 5.7, lfo_pitch_cents: 11, filter_cutoff_hz: 1310,
    }, hall(0.24))),
  ...bank('Hip Hop', 'Drill', 'uk 808',
    sound('Switchback Bass', 'Long portamento and a hard third harmonic for overlapping notes.', {
      ...slide(210, 1570, 0.63), fm_index: 0.85, osc2_transpose_cents: 1902, filter_drive: 0.71,
      filter_cutoff_hz: 590, amp_release_ms: 120, master_volume_db: -3,
    }),
    sound('Frosted Pluck', 'A hollow triangle with a cold metallic onset.', {
      ...pluck, osc1_waveform: 2, osc2_waveform: 3, osc2_transpose_cents: 1900, osc2_level: 0.32,
      filter_cutoff_hz: 810, amp_decay_ms: 1420, amp_release_ms: 510, master_volume_db: -1,
    }, echo(0.21, 0.34, 3), hall(0.29)),
    sound('Underpass Choir', 'A dark vowel layer doubled an octave below.', {
      ...pad, ...sweep(2, 0.64, 0.21, 0.23), osc2_transpose_cents: -1200, osc2_level: 0.28,
      amp_attack_ms: 265, filter_cutoff_hz: 780, filter_env_amount_oct: 1.2, master_volume_db: -6,
    }, hall(0.36, 0.91, 0.72))),
  ...bank('Hip Hop', 'Lo-Fi', 'lofi lo fi chill beats',
    sound('Felt Keys', 'Soft FM keys with a quiet noise floor and tape flutter.', {
      ...tines(1200, 0.45), noise_level: 0.071, filter_cutoff_hz: 610, amp_attack_ms: 21,
      lfo_rate_hz: 0.77, lfo_pitch_cents: 13, filter_env_amount_oct: 1.5, master_volume_db: -5,
    }, chorus(0.29, 0.37, 4), hall(0.17, 0.54, 0.7)),
    sound('Sunroom Pad', 'Dusty upper harmonics above a drifting sine.', {
      ...pad, ...sweep(3, 0.27, 0.38, 0.18), osc2_waveform: 3, noise_level: 0.1, lfo_pitch_cents: 9,
      filter_cutoff_hz: 570, amp_attack_ms: 315, filter_env_amount_oct: 1.45,
    }, chorus(0.29, 0.16), hall(0.22)),
    sound('Cardboard Bass', 'A short soft bass that leaves space after each hit.', {
      ...bass, osc1_waveform: 3, osc2_waveform: 2, osc2_transpose_cents: 1200, filter_cutoff_hz: 310,
      amp_decay_ms: 860, amp_sustain: 0.065, filter_env_amount_oct: 1.7, amp_attack_ms: 11, master_volume_db: -2,
    })),
  ...bank('Hip Hop', 'G-Funk', 'west coast g funk',
    sound('Boulevard Lead', 'A smooth portamento whistle with a fine saw edge.', {
      ...lead, glide_ms: 144, osc1_waveform: 3, osc2_waveform: 0, osc2_level: 0.16, filter_cutoff_hz: 1540,
      lfo_rate_hz: 5.2, lfo_pitch_cents: 17,
    }, echo(0.13, 0.23, 1)),
    sound('Chrome Bass', 'A rubbery low pulse with an accented filter.', {
      ...bass, ...pulse(0.34, 0.75, 0.24), osc2_waveform: 3, filter_cutoff_hz: 390, filter_resonance: 0.56,
      filter_env_decay_ms: 315, amp_sustain: 0.52, master_volume_db: -4,
    }),
    sound('Cruise Chord', 'A bright wah chord for short offbeat hits.', {
      ...keys, ...saws, filter_cutoff_hz: 510, filter_env_attack_ms: 123, filter_env_decay_ms: 510,
      filter_resonance: 0.63, amp_release_ms: 155,
    }, chorus(0.25, 0.51))),

  ...bank('UK Garage', '2-Step', 'ukg two step shuffle',
    sound('Skip Bass', 'A short low triangle with a tuned FM knock.', {
      ...bass, ...fm, osc1_waveform: 2, fm_index: 0.73, osc2_transpose_cents: 1200, filter_cutoff_hz: 440,
      amp_decay_ms: 550, amp_sustain: 0.18, filter_env_decay_ms: 127, master_volume_db: 1,
    }),
    sound('Night Bus Organ', 'A bright pulse under a round, chiming fifth.', {
      ...keys, osc1_waveform: 1, osc1_pulse_width: 0.23, osc2_waveform: 3, osc2_transpose_cents: 1900,
      filter_cutoff_hz: 1460, amp_release_ms: 125, filter_env_amount_oct: 0.7, amp_sustain: 0.62,
      master_volume_db: -14,
    }, chorus(0.23, 0.67)),
    sound('Button Pluck', 'A descending bell fragment followed by a tight delay.', {
      ...pluck, ...fm, osc2_transpose_cents: 1630, osc2_env_pitch_cents: 680, fm_index: 0.86,
      amp_decay_ms: 690, filter_cutoff_hz: 1190, filter_env_decay_ms: 260, master_volume_db: -2,
    }, echo(0.22, 0.26, 0))),
  ...bank('UK Garage', 'Speed Garage', 'ukg 4x4 speed',
    sound('Rewind Reese', 'Detuned saw bass with a rising filter and a long glide.', {
      ...bass, ...saws, voice_mode: 2, glide_ms: 131, filter_cutoff_hz: 320, osc2_detune_cents: 34,
      filter_env_attack_ms: 235, filter_env_amount_oct: 2.6, filter_env_decay_ms: 730, filter_drive: 0.43,
    }),
    sound('Siren Fifth Lead', 'A steep upward scoop above a square root.', {
      ...lead, osc1_waveform: 1, osc2_waveform: 0, osc2_transpose_cents: 700, osc2_env_pitch_cents: -1100,
      filter_env_decay_ms: 650, filter_cutoff_hz: 1440, master_volume_db: -10,
    }, echo(0.24, 0.39)),
    sound('Warehouse Chord', 'Clipped midrange chords with a dub-like echo.', {
      ...keys, ...saws, filter_mode: 2, filter_cutoff_hz: 540, filter_env_amount_oct: 1.35,
      amp_sustain: 0.19, amp_release_ms: 130, filter_resonance: 0.26, master_volume_db: 3,
    }, echo(0.23, 0.42, 1), hall(0.15))),
  ...bank('UK Garage', 'Bassline', 'ukg 4x4 northern',
    sound('Spring Bass', 'A lively FM bend with an accented resonant attack.', {
      ...bass, ...fm, fm_index: 2.2, osc2_transpose_cents: 1200, osc2_env_pitch_cents: 540, filter_cutoff_hz: 620,
      filter_resonance: 0.48, filter_env_decay_ms: 245, filter_drive: 0.28, master_volume_db: -9,
    }),
    sound('Lurch Growl', 'A stuttering vowel table over a steady sub.', {
      ...bass, ...sweep(2, 0.5, 4.6, 0.43), osc2_waveform: 3, filter_cutoff_hz: 920, lfo_filter_oct: 1.86,
      filter_env_amount_oct: 0.67, filter_resonance: 0.53, master_volume_db: -3,
    }),
    sound('Arcade Lead', 'A slender high pulse with a chirping sync transient.', {
      ...syncLead(1200, 910), osc2_waveform: 1, osc2_pulse_width: 0.23, filter_cutoff_hz: 1690,
      filter_env_decay_ms: 128, amp_release_ms: 145, master_volume_db: -9,
    }, echo(0.17, 0.28, 1))),
  ...bank('UK Garage', 'Future Garage', 'ukg chill atmospheric',
    sound('Streetlamp Pad', 'A slow exhale of noise behind a filtered pulse.', {
      ...pad, ...pulse(0.46, 0.29, 0.31), osc2_waveform: 2, noise_level: 0.23, filter_cutoff_hz: 580,
      filter_env_amount_oct: 1.46, amp_release_ms: 2420, lfo_amp: 0.32,
    }, chorus(0.27, 0.14), hall(0.41, 0.89)),
    sound('Raindrop Keys', 'Pitch-worn FM mallets with soft, uneven repeats.', {
      ...tines(2210, 0.43), lfo_rate_hz: 0.67, lfo_pitch_cents: 8, filter_cutoff_hz: 1110, amp_release_ms: 820,
      master_volume_db: -4,
    }, echo(0.32, 0.44), hall(0.29)),
    sound('Nightfall Sub', 'A legato sine layer softened at both ends.', {
      ...slide(170, 980, 0.72), amp_attack_ms: 34, amp_release_ms: 280, filter_cutoff_hz: 275, fm_index: 0.16,
    })),
  ...bank('UK Garage', 'Dub Garage', 'ukg dubby',
    sound('Mailbox Stab', 'A plucked fifth with a filtered rhythmic echo.', {
      ...pluck, ...pulse(0.39, 0.83, 0.28), osc2_transpose_cents: 700, filter_cutoff_hz: 745,
      filter_env_decay_ms: 390, amp_decay_ms: 760, amp_release_ms: 320,
    }, echo(0.39, 0.58), hall(0.17)),
    sound('Pull Up Bass', 'A short sine slide with a bright initial buzz.', {
      ...slide(97, 740, 0.39), filter_cutoff_hz: 380, filter_drive: 0.46, filter_env_decay_ms: 165,
      fm_index: 1.12, osc2_transpose_cents: 1902, master_volume_db: -1,
    }),
    rhythm('X..x.Xx.', 4, 'Chop Organ', 'A pulsing, hollow organ figure with feedback.', {
      ...keys, osc1_waveform: 1, osc2_waveform: 3, osc2_transpose_cents: 1200, filter_cutoff_hz: 690,
      amp_release_ms: 112, master_volume_db: -11,
    }, echo(0.29, 0.51))),

  ...bank('Dubstep', 'Deep Dubstep', '140 soundsystem',
    sound('Void Sub', 'A low sliding sine with a faint grain of FM.', {
      ...slide(128, 1810, 0.86), filter_cutoff_hz: 335, filter_drive: 0.31, fm_index: 0.29, amp_release_ms: 206,
    }),
    sound('Pressure Wobble Bass', 'Slow resonant filter pulses shade a sine foundation.', {
      ...bass, osc2_waveform: 3, osc2_detune_cents: 0, osc2_level: 0.69, filter_cutoff_hz: 420, filter_resonance: 0.57,
      filter_env_amount_oct: 0.71, lfo_rate_hz: 2.34, lfo_filter_oct: 2.28, master_volume_db: -9,
    }),
    sound('Pipe Bell', 'A hollow, inharmonic hit with long stereo repeats.', {
      ...pluck, ...fm, osc2_transpose_cents: 1460, fm_index: 1.27, filter_cutoff_hz: 1540,
      amp_decay_ms: 980, amp_release_ms: 780, master_volume_db: 2,
    }, echo(0.38, 0.68, 4), hall(0.25, 0.86))),
  ...bank('Dubstep', 'Brostep', 'growl bass music',
    sound('Hydra Growl', 'Two moving formants with a driven low octave.', {
      ...bass, ...sweep(2, 0.5, 3.5, 0.47), osc2_waveform: 4, osc2_wt_bank: 4, osc2_wt_position: 0.48,
      osc2_transpose_cents: -1200, filter_cutoff_hz: 1350, lfo_filter_oct: 2, filter_drive: 0.88,
      master_volume_db: -2,
    }),
    sound('Plasma Lead', 'A torn sync octave with a stepped filter.', {
      ...syncLead(1200, 1960), lfo_waveform: 4, lfo_rate_hz: 8.1, lfo_filter_oct: 1.7,
      filter_cutoff_hz: 1740, filter_env_decay_ms: 570, filter_drive: 0.62,
    }, echo(0.13, 0.27, 0)),
    rhythm('Xx..X.xx', 4, 'Piston Bass', 'A gated, sliding FM burst with a biting upper edge.', {
      ...bass, ...fm, osc2_transpose_cents: 1900, osc2_env_pitch_cents: 920, fm_index: 3.8,
      filter_cutoff_hz: 860, filter_env_decay_ms: 280, filter_drive: 0.58, amp_release_ms: 63,
      master_volume_db: -2,
    })),
  ...bank('Dubstep', 'Melodic Dubstep', 'melodic bass future',
    sound('Sunburst Chord', 'A soaring detuned octave for big chord changes.', {
      ...keys, ...stack(4, 47), osc2_transpose_cents: 1200, filter_cutoff_hz: 2350, filter_env_attack_ms: 76,
      amp_attack_ms: 33, amp_sustain: 0.78, amp_release_ms: 655,
    }, chorus(0.23), hall(0.32)),
    sound('Skylark Lead', 'A high PWM lead with a soft delayed double.', {
      ...lead, ...pulse(0.46, 0.78, 0.26), osc2_waveform: 3, osc2_transpose_cents: 1200, amp_attack_ms: 27,
      filter_cutoff_hz: 2030, filter_env_amount_oct: 1.2,
    }, echo(0.24), hall(0.27)),
    sound('Glacier Pad', 'A rising harmonic bed on top of a solid low square.', {
      ...pad, ...sweep(3, 0.54, 0.2, 0.42), osc2_transpose_cents: -1200, filter_cutoff_hz: 1540,
      lfo_amp: 0.3, filter_env_attack_ms: 1160, master_volume_db: -7,
    }, chorus(0.37), hall(0.4, 0.91))),
  ...bank('Dubstep', 'Riddim', 'minimal bass chop',
    rhythm('X.X.XxX.', 4, 'Spring Trap Growl', 'A clocked square and digital table with a nasal filter.', {
      ...bass, ...sweep(4, 0.47, 1.21, 0.41), filter_mode: 2, filter_cutoff_hz: 515,
      filter_env_amount_oct: 2, filter_resonance: 0.43, amp_release_ms: 53, master_volume_db: 3,
    }),
    sound('Scrap Bass', 'A resonant FM clang with a slow downward pitch sweep.', {
      ...bass, ...fm, fm_index: 4.3, osc2_transpose_cents: 2230, osc2_env_pitch_cents: 430, filter_env_decay_ms: 725,
      filter_cutoff_hz: 1080, filter_drive: 0.54, filter_resonance: 0.52,
    }),
    sound('Alarm Stab', 'A squealing band-limited hard sync snap.', {
      ...syncLead(1900, 1450), ...pluck, filter_cutoff_hz: 1830, filter_env_decay_ms: 246, amp_decay_ms: 710,
      master_volume_db: -3,
    }, echo(0.21, 0.29, 1))),
  ...bank('Dubstep', 'Tearout', 'heavy distorted bass',
    sound('Crusher Growl', 'Dark detuned saws with a pulsing notch and heavy drive.', {
      ...bass, ...stack(3, 55), filter_mode: 3, filter_cutoff_hz: 935, filter_drive: 0.95,
      lfo_rate_hz: 4.75, lfo_filter_oct: 2.72, sub_osc_level: 0.35, master_volume_db: -1,
    }),
    sound('Torque Lead', 'Rapidly moving sidebands from a detuned FM pair.', {
      ...lead, ...fm, osc2_transpose_cents: 920, osc2_env_pitch_cents: -1420, fm_index: 3.55,
      filter_cutoff_hz: 1080, filter_env_decay_ms: 490, filter_drive: 0.78, amp_release_ms: 115,
    }, hall(0.18, 0.38)),
    rhythm('Xxx.X.Xx', 4, 'Saw Cutter Bass', 'Repeated sync attacks for rapid bass cuts.', {
      ...syncLead(700, 2400), ...bass, filter_cutoff_hz: 1260, filter_drive: 0.69,
      filter_env_decay_ms: 147, sub_osc_level: 0.27, master_volume_db: -3,
    })),

  ...bank('Hardcore', 'Gabber', 'rave hardcore rotterdam',
    sound('Hangar Hoover', 'Wide PWM over a diving saw octave.', {
      ...stack(3, 54), ...pulse(0.43, 3.4, 0.33), osc2_transpose_cents: -1200, osc2_level: 0.8,
      osc2_env_pitch_cents: 2150, filter_env_decay_ms: 830, filter_cutoff_hz: 2800, amp_release_ms: 220,
    }, chorus(0.37, 0.9, 4)),
    sound('Factory Stab', 'A gritty sync stab with a pitched top layer.', {
      ...pluck, ...saws, osc2_hard_sync: 1, osc2_transpose_cents: 1900, osc2_env_pitch_cents: -1450,
      filter_cutoff_hz: 1630, filter_drive: 0.77, amp_decay_ms: 730, filter_env_decay_ms: 260,
    }, hall(0.17, 0.35)),
    sound('Concrete Bass', 'A driven low saw pair with a quick pitch kick.', {
      ...bass, ...saws, osc2_env_pitch_cents: 1240, filter_env_decay_ms: 82, filter_cutoff_hz: 820,
      filter_drive: 0.91, amp_release_ms: 32, amp_sustain: 0.72, master_volume_db: -3,
    })),
  ...bank('Hardcore', 'Happy Hardcore', 'uk rave euphoric',
    sound('Candy Lead', 'A clear square melody over two detuned saw voices.', {
      ...lead, ...stack(2, 29), osc1_waveform: 1, osc2_transpose_cents: 1200, filter_cutoff_hz: 3200,
      amp_attack_ms: 6, amp_release_ms: 218, glide_ms: 41, master_volume_db: -9,
    }, echo(0.18, 0.22, 1), hall(0.19)),
    sound('Rush Keys', 'A bright percussive piano-like layer for fast chords.', {
      ...tines(1902, 1.21), osc2_detune_cents: -5, filter_cutoff_hz: 1460, filter_env_decay_ms: 150,
      amp_decay_ms: 970, amp_release_ms: 280, master_volume_db: -6,
    }, chorus(0.22, 0.72), hall(0.16, 0.48)),
    sound('Bounce Bass', 'A snappy saw octave under a steady square.', {
      ...bass, osc1_waveform: 1, osc2_waveform: 0, osc2_transpose_cents: -1200, filter_cutoff_hz: 555,
      filter_env_decay_ms: 116, amp_sustain: 0.52, amp_release_ms: 43,
    })),
  ...bank('Hardcore', 'Frenchcore', 'fast hard dance',
    sound('Crossfire Lead', 'Clipped saw fifths race into a rising sync attack.', {
      ...syncLead(700, -590), unison_voices: 3, unison_detune_cents: 38, filter_drive: 0.56,
      filter_cutoff_hz: 2460, filter_env_decay_ms: 253, amp_release_ms: 147,
    }, hall(0.24, 0.61)),
    sound('Aftershock Bass', 'A downward FM bite with a heavy octave undertone.', {
      ...bass, ...fm, fm_index: 2.82, osc2_transpose_cents: 1200, osc2_env_pitch_cents: 1160,
      filter_drive: 0.86, filter_env_decay_ms: 191, filter_cutoff_hz: 755, sub_osc_level: 0.36,
      master_volume_db: -3,
    }),
    rhythm('X.xXx.X.', 4, 'Rail Gun Pluck', 'A fast resonant gate with a short stairstep echo.', {
      ...pluck, ...pulse(0.32, 2.6, 0.26), osc2_transpose_cents: 1200, filter_cutoff_hz: 1260,
      filter_resonance: 0.58, amp_release_ms: 62, filter_env_decay_ms: 173, master_volume_db: -8,
    }, echo(0.18, 0.27, 0))),
  ...bank('Hardcore', 'Hardstyle', 'euphoric hard dance',
    sound('Floodgate Lead', 'A sharp glide into wide detuned octave saws.', {
      ...lead, ...stack(4, 58), glide_ms: 91, osc2_transpose_cents: 1200, filter_cutoff_hz: 2750, filter_drive: 0.38,
      amp_attack_ms: 5, amp_release_ms: 380,
    }, echo(0.16, 0.34), hall(0.25)),
    sound('Screech Lead', 'A rising sync scream through a narrow moving band.', {
      ...syncLead(1900, -1860), filter_mode: 2, filter_cutoff_hz: 1030, filter_env_amount_oct: 1.4,
      filter_env_decay_ms: 930, filter_resonance: 0.44, lfo_rate_hz: 6.1, lfo_filter_oct: 0.46,
      master_volume_db: 0,
    }, hall(0.21, 0.64)),
    sound('Reverse Bass', 'A reversed filter swell for the offbeat.', {
      ...bass, ...saws, filter_cutoff_hz: 250, filter_env_attack_ms: 173, filter_env_decay_ms: 144,
      filter_env_amount_oct: 3.8, amp_attack_ms: 131, filter_drive: 0.64, sub_osc_level: 0.24,
      master_volume_db: -3,
    })),
  ...bank('Hardcore', 'Breakbeat Hardcore', 'old skool rave breaks',
    sound('Pirate Chord', 'A pitched minor third with a sampled brass attack.', {
      ...keys, ...saws, osc2_transpose_cents: 300, filter_cutoff_hz: 920, filter_env_attack_ms: 25,
      filter_env_decay_ms: 355, amp_decay_ms: 570, amp_sustain: 0.07, amp_release_ms: 132, master_volume_db: -4,
    }, chorus(0.26, 0.7), hall(0.18)),
    sound('Bleep Lead', 'A hard triangle blip with a resonant electronic chirp.', {
      ...pluck, osc1_waveform: 2, osc2_waveform: 3, osc2_transpose_cents: 1200, osc2_env_pitch_cents: 1270,
      filter_cutoff_hz: 905, filter_resonance: 0.61, amp_decay_ms: 570, master_volume_db: 1,
    }, echo(0.29, 0.47)),
    sound('Breaks Sub', 'A sine bass that pitches down and hangs under breaks.', {
      ...slide(38, 1340, 0.46), osc2_env_pitch_cents: 1430, filter_env_decay_ms: 178, fm_index: 0.87,
      filter_cutoff_hz: 410, amp_release_ms: 248, master_volume_db: -4,
    })),

  ...bank('Pop', 'City Pop', 'japanese funk disco',
    sound('Harbour Keys', 'A clean electric tine with a wide stereo chorus.', {
      ...tines(2400, 0.7), filter_cutoff_hz: 1540, filter_env_decay_ms: 337, amp_release_ms: 570,
      lfo_rate_hz: 5.1, lfo_amp: 0.12, master_volume_db: -5,
    }, chorus(0.39, 0.59, 4), hall(0.19, 0.61)),
    sound('Freeway Brass', 'Two saws open into a soft brass section.', {
      ...keys, ...stack(2, 15), filter_env_attack_ms: 69, filter_env_decay_ms: 530, filter_cutoff_hz: 740,
      filter_env_sustain: 0.43, amp_attack_ms: 23, amp_sustain: 0.62,
    }, chorus(0.23, 0.48), hall(0.18)),
    sound('Slap Bass', 'An FM pop above a rounded, rapidly closing root.', {
      ...bass, ...fm, fm_index: 1.63, osc2_transpose_cents: 2400, osc2_env_pitch_cents: 420,
      filter_cutoff_hz: 348, filter_env_amount_oct: 4, filter_env_decay_ms: 220, amp_sustain: 0.35,
      master_volume_db: 0,
    })),
  ...bank('Pop', 'Electropop', 'synth pop synthpop',
    sound('Bubble Lead', 'A square wave with an elastic pitch scoop.', {
      ...lead, ...pulse(0.39, 1.7, 0.21), osc2_waveform: 3, osc2_env_pitch_cents: -420, filter_cutoff_hz: 1520,
      filter_env_decay_ms: 214, amp_attack_ms: 14, master_volume_db: -9,
    }, echo(0.19, 0.37), hall(0.13)),
    sound('Snap Pluck', 'A tight, breathy digital pluck for sparse hooks.', {
      ...pluck, ...sweep(4, 0.26, 0.41, 0.22), wt_position_filter_env: 0.39, osc2_waveform: 2,
      filter_cutoff_hz: 1430, amp_decay_ms: 912, noise_level: 0.11, master_volume_db: 1,
    }, chorus(0.19), echo(0.24, 0.32, 1)),
    sound('Motion Bass', 'A pulsing octave with a little grit and glide.', {
      ...bass, ...saws, voice_mode: 2, glide_ms: 67, osc2_transpose_cents: 1200, filter_cutoff_hz: 490,
      lfo_rate_hz: 1.85, lfo_filter_oct: 0.94, filter_drive: 0.33,
    })),
  ...bank('Pop', 'Hyperpop', 'glitch bubblegum',
    sound('Pixel Lead', 'A narrow high octave with stepped digital chatter.', {
      ...lead, ...sweep(4, 0.48, 12, 0.38), osc2_transpose_cents: 1200, osc2_pulse_width: 0.16,
      lfo_waveform: 4, filter_cutoff_hz: 2330, glide_ms: 103,
    }, echo(0.17, 0.4, 0)),
    sound('Candy Wrapper Chord', 'Aggressively detuned saws and a pitched noise edge.', {
      ...keys, ...stack(3, 63), filter_cutoff_hz: 2630, filter_drive: 0.49, noise_level: 0.16,
      amp_attack_ms: 13, amp_sustain: 0.69, amp_release_ms: 226,
    }, chorus(0.31, 0.88, 4), hall(0.15)),
    rhythm('Xx.xXX.x', 4, 'Bubble Wrap Bass', 'Chopped octave FM with a short pitch flick.', {
      ...bass, ...fm, fm_index: 2.4, osc2_transpose_cents: 1200, osc2_env_pitch_cents: 870,
      filter_env_decay_ms: 143, filter_cutoff_hz: 733, amp_release_ms: 47,
    })),
  ...bank('Pop', 'Dream Pop', 'indie shoegaze',
    sound('Afterimage Pad', 'Soft pulsing fifths with a blurred attack.', {
      ...pad, ...pulse(0.44, 0.29, 0.36), osc2_waveform: 2, osc2_transpose_cents: 700,
      filter_cutoff_hz: 870, filter_env_amount_oct: 1.63, lfo_pitch_cents: 6, amp_release_ms: 3150,
      master_volume_db: -8,
    }, chorus(0.39, 0.22, 5), hall(0.47, 0.92)),
    sound('Porch Bell', 'A clear glass bell with a slightly worn echo.', {
      ...pluck, ...fm, fm_index: 0.67, osc2_transpose_cents: 1887, filter_cutoff_hz: 1450, amp_attack_ms: 16,
      amp_decay_ms: 2410, amp_release_ms: 1530, lfo_rate_hz: 0.56, lfo_pitch_cents: 8, master_volume_db: -3,
    }, echo(0.26, 0.5, 3), hall(0.33, 0.88)),
    sound('Faded Organ', 'Breathy octave pulses with a gentle rotating tremolo.', {
      ...keys, ...pulse(0.36, 4.24, 0.16), osc2_transpose_cents: 1200, lfo_amp: 0.29, amp_sustain: 0.8,
      amp_attack_ms: 89, filter_cutoff_hz: 780, filter_env_amount_oct: 0.8, master_volume_db: -12,
    }, chorus(0.29, 0.47), hall(0.24))),
  ...bank('Pop', 'Disco Pop', 'nu disco funk',
    sound('Mirrorball Strings', 'A bright high ensemble for octave lines and chords.', {
      ...pad, ...stack(3, 18), osc2_transpose_cents: 1200, amp_attack_ms: 74, amp_release_ms: 560,
      filter_cutoff_hz: 1920, filter_env_attack_ms: 231, filter_env_amount_oct: 1.35,
    }, chorus(0.31, 0.4), hall(0.21)),
    sound('Strut Bass', 'A fast downward pulse sweep and a firm, clean bottom.', {
      ...bass, ...pulse(0.3, 1.28, 0.18), osc2_waveform: 3, osc2_level: 0.67, filter_cutoff_hz: 459,
      filter_env_decay_ms: 189, filter_resonance: 0.45, amp_sustain: 0.38, master_volume_db: -3,
    }),
    sound('Parquet Stab', 'A clav-like harmonic snap with a fast wah.', {
      ...pluck, ...sweep(3, 0.22, 0.73, 0.16), wt_position_filter_env: 0.56, filter_cutoff_hz: 860,
      filter_env_attack_ms: 48, filter_env_decay_ms: 360, filter_resonance: 0.57, amp_decay_ms: 695,
    }, chorus(0.23, 0.67))),

  ...bank('Cinematic', 'Trailer', 'epic hybrid score',
    sound('Monolith Brass', 'A deep octave swells into a brassy wall of sound.', {
      ...pad, ...stack(3, 31), osc2_transpose_cents: -1200, osc2_level: 0.74, filter_drive: 0.47,
      filter_cutoff_hz: 510, filter_env_attack_ms: 297, amp_attack_ms: 111, filter_env_amount_oct: 3.6,
    }, hall(0.32, 0.86)),
    sound('Fault Line Bass', 'A low sine drop with an FM crack and a long rumbling tail.', {
      ...bass, ...fm, osc1_level: 0.32, osc2_level: 0.9, osc2_env_pitch_cents: 1920, fm_index: 1.8,
      filter_env_decay_ms: 970, amp_decay_ms: 2700, amp_sustain: 0.11, amp_release_ms: 1530, filter_cutoff_hz: 820,
    }, hall(0.18, 0.72)),
    rhythm('X.xxX.x.', 4, 'March Strings', 'Short saw ensemble attacks with alternating accents.', {
      ...keys, ...stack(2, 21), amp_attack_ms: 22, amp_release_ms: 184, filter_env_attack_ms: 31,
      filter_env_decay_ms: 224, filter_cutoff_hz: 890,
    }, hall(0.21, 0.79))),
  ...bank('Cinematic', 'Sci-Fi', 'science fiction space',
    sound('Radar Bell', 'An FM ping suspended in broad stereo repeats.', {
      ...pluck, ...fm, fm_index: 1.08, osc2_transpose_cents: 1928, osc2_env_pitch_cents: -114,
      amp_decay_ms: 1540, amp_release_ms: 930, filter_cutoff_hz: 2120, master_volume_db: 0,
    }, echo(0.36, 0.63, 3), hall(0.31, 0.89)),
    sound('Cryosleep Texture', 'Digital harmonics drift against a quiet high sine.', {
      ...pad, ...sweep(4, 0.5, 0.16, 0.46), osc2_waveform: 3, osc2_transpose_cents: 1900, osc2_level: 0.21,
      amp_attack_ms: 990, filter_cutoff_hz: 1450, filter_mode: 3, lfo_filter_oct: 1.63, master_volume_db: -5,
    }, chorus(0.31, 0.11, 6), hall(0.46, 0.92)),
    sound('Beacon Sweep Lead', 'A slow upward sync sweep with a wavering tail.', {
      ...syncLead(2400, -2190), glide_ms: 220, filter_env_decay_ms: 1740, lfo_rate_hz: 2.9,
      lfo_pitch_cents: 25, amp_attack_ms: 151, amp_release_ms: 890, filter_cutoff_hz: 940,
    }, echo(0.31, 0.51, 2))),
  ...bank('Cinematic', 'Horror', 'suspense dark eerie',
    sound('Hallway Drone', 'A slow pulse cluster a semitone apart.', {
      ...pad, ...pulse(0.4, 0.24, 0.32), osc2_transpose_cents: 100, osc2_detune_cents: -13,
      filter_cutoff_hz: 413, filter_resonance: 0.39, lfo_filter_oct: 0.84, amp_release_ms: 3190,
      master_volume_db: -12,
    }, chorus(0.27, 0.39, 6), hall(0.41, 0.94)),
    sound('The Attic Bell', 'A wavering metallic strike with an uneasy tritone.', {
      ...pluck, ...fm, fm_index: 1.25, osc2_transpose_cents: 600, osc2_env_pitch_cents: -71,
      filter_cutoff_hz: 1690, filter_env_decay_ms: 1600, amp_decay_ms: 3230, amp_release_ms: 2190,
      lfo_rate_hz: 2.7, lfo_pitch_cents: 14,
    }, hall(0.43, 0.89)),
    sound('Cold Breath Texture', 'A slow, narrow noise band over a whispered vowel.', {
      ...pad, ...sweep(2, 0.48, 0.29, 0.45), osc1_level: 0.26, osc2_level: 0, noise_level: 0.78,
      filter_mode: 2, filter_cutoff_hz: 1210, filter_env_amount_oct: -1.26, lfo_filter_oct: 1.22,
      master_volume_db: 3,
    }, echo(0.19, 0.58, 4), hall(0.39, 0.87))),
  ...bank('Cinematic', 'Fantasy', 'magic orchestral',
    sound('Crystal Harp Pluck', 'A bright harmonic attack fading to a soft triangle.', {
      ...pluck, ...sweep(3, 0.23, 0.25, 0.19), wt_position_filter_env: 0.57, osc2_waveform: 2,
      amp_decay_ms: 2010, amp_release_ms: 1140, filter_cutoff_hz: 1730, filter_env_decay_ms: 617,
      master_volume_db: -2,
    }, hall(0.32, 0.86)),
    sound('Mist Choir', 'Two moving vowels a fifth apart with a long release.', {
      ...pad, ...sweep(2, 0.31, 0.13, 0.27), osc2_waveform: 4, osc2_wt_bank: 2, osc2_wt_position: 0.57,
      osc2_transpose_cents: 700, amp_attack_ms: 788, amp_release_ms: 2760, filter_cutoff_hz: 2350,
      master_volume_db: -5,
    }, chorus(0.35, 0.36), hall(0.44, 0.92)),
    sound('Willow Lead', 'A breathy sine and pulse blend with slow legato.', {
      ...lead, osc1_waveform: 3, osc2_level: 0.2, osc2_pulse_width: 0.14, glide_ms: 99,
      noise_level: 0.055, amp_attack_ms: 67, lfo_rate_hz: 4.8, lfo_pitch_cents: 12, filter_cutoff_hz: 1480,
      master_volume_db: -3,
    }, echo(0.15, 0.35, 3), hall(0.33))),
  ...bank('Cinematic', 'Minimal Score', 'piano underscore drama',
    sound('Felt Tines Keys', 'A soft sine pair with a short, muted hammer transient.', {
      ...tines(1200, 0.61), noise_level: 0.026, osc2_env_pitch_cents: 89, filter_env_decay_ms: 92,
      filter_cutoff_hz: 790, amp_attack_ms: 12, amp_decay_ms: 2510, amp_release_ms: 810,
    }, hall(0.23, 0.68)),
    sound('Trace Strings', 'A restrained ensemble that opens with velocity.', {
      ...pad, ...stack(2, 14), filter_cutoff_hz: 820, filter_velocity_amount: 0.87, amp_attack_ms: 336,
      filter_env_amount_oct: 1.6, lfo_rate_hz: 4.3, lfo_pitch_cents: 5,
    }, chorus(0.24), hall(0.29, 0.82)),
    rhythm('X..x.X.', 2, 'Seven Shadows Pluck', 'A low seven-step ostinato with a faint ticking attack.', {
      ...pluck, osc1_waveform: 2, osc2_waveform: 3, osc2_transpose_cents: -1200, noise_level: 0.06,
      filter_cutoff_hz: 643, amp_decay_ms: 1140, amp_release_ms: 330, filter_env_decay_ms: 260,
      master_volume_db: -3,
    }, echo(0.17, 0.38, 2), hall(0.16))),
];
