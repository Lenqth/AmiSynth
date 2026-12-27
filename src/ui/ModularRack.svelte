<script>
  import { renderPreview, previewGain, previewNotes } from '../lib/modular-preview.js';
  import { onMount, tick } from 'svelte';
  import {
    BEAT_GRID_LANES, BEAT_GRID_MAX_STEPS,
    MODULAR_MACROS, MODULAR_MODAL_FIELDS, MODULAR_MODES, MODULAR_PATCH_BYTES, MODULAR_POSITION_MAX, MODULAR_PRESETS, MODULAR_TYPES,
    MODULAR_RACK, compileModularPatch, defaultModularPatch, modularCardBounds, modularMaterialTable,
    arrangeModularPatch, performancePatch, modularParamInput, modularPresetIndex, modularRackPoint, searchModularPresets, searchModularTypes,
  } from '../dsp/modular.js';

  let { patch = defaultModularPatch(), onchange = () => {}, signalSource = null } = $props();
  let showSignals = $state(false);
  let probe = $state('');
  let trace = $state(null);
  // Smoothed cable activity per source key: swing and level (0..1), dash period and offset.
  let flow = $state({});
  let menu = $state(null);
  let menuElement = $state();
  let menuQuery = $state('');
  const menuResults = $derived(searchModularTypes(menuQuery));
  let error = $state('');
  let drag = $state(null);
  let selected = $state(null);
  let moving = $state(null);
  let foreground = $state('');
  let pan = $state(null);
  let suppressJackClick = false;
  let rack = $state();
  let viewport = $state();
  let viewWidth = $state(0);
  let viewHeight = $state(0);
  let zoom = $state(1);
  let file = $state();
  let fragmentFile = $state();
  let marked = $state([]);
  let past = $state.raw([]);
  let future = $state.raw([]);
  let lastEdit = null;
  let positions = $state({});
  let observer;
  const graph = $derived(compileModularPatch(patch).patch);
  const presetIndex = $derived(modularPresetIndex(graph));
  // WebView hosts can disable storage. Keep these lists usable for the open rack.
  let temporaryLists = $state(false);
  function readList(key) {
    try {
      const names = JSON.parse(localStorage.getItem('amisynth.modular.' + key) ?? '[]');
      if (Array.isArray(names)) return names.filter(name => typeof name === 'string');
    } catch { temporaryLists = true; }
    return [];
  }
  function saveList(key, names) {
    try { localStorage.setItem('amisynth.modular.' + key, JSON.stringify(names)); }
    catch { temporaryLists = true; }
    return names;
  }
  let favorites = $state(readList('favorites'));
  let recent = $state(readList('recent'));
  let shelf = $state('');
  function star(name) {
    favorites = saveList('favorites', favorites.includes(name)
      ? favorites.filter(x => x !== name) : [...favorites, name]);
  }
  let slots = $state.raw([null, null]);
  function capture(i) {
    const source = MODULAR_PRESETS[presetIndex];
    const snapshot = compileModularPatch(graph).patch;
    const name = source?.name ?? 'Edited patch';
    slots = slots.with(i, { ...source, name, patch: () => snapshot });
  }
  function compare(i) {
    // Both renders use the same tempo and phrase, even across instrument roles.
    const reference = slots[0] ?? slots[1];
    listen({ ...slots[i], bpm: reference.bpm ?? 120 }, previewNotes(reference));
  }
  let matched = $state(true);
  let context, playing, ticket = 0;
  let previewStatus = $state('');
  function stopPreview() {
    ticket++;
    playing?.stop();
    playing = null;
    previewStatus = '';
  }
  onMount(() => () => {
    stopPreview();
    context?.close();
  });
  async function listen(preset, notes) {
    stopPreview();
    const id = ticket;
    try {
      previewStatus = 'Rendering ' + preset.name;
      context ??= new AudioContext();
      await context.resume();
      if (id !== ticket) return;
      const clip = await renderPreview(preset, () => id !== ticket, notes);
      if (!clip || id !== ticket) return;
      const buffer = context.createBuffer(2, clip.left.length, clip.rate);
      buffer.copyToChannel(clip.left, 0);
      buffer.copyToChannel(clip.right, 1);
      const level = context.createGain();
      level.gain.value = previewGain(clip, matched);
      playing = context.createBufferSource();
      playing.buffer = buffer;
      playing.connect(level).connect(context.destination);
      playing.onended = () => {
        if (id === ticket) { previewStatus = ''; playing = null; }
      };
      playing.start();
      previewStatus = 'Playing ' + preset.name;
    } catch (e) {
      if (id === ticket) previewStatus = 'Preview unavailable: ' + e.message;
    }
  }
  let performing = $state(false);
  const activeMacros = $derived(new Set(graph.nodes.filter(n => n.type === 'macro').map(n => n.params.index)));
  let browsing = $state(false);
  let role = $state('');
  const roles = [...new Set(MODULAR_PRESETS.map(p => p.role))].sort();
  function loadPreset(index) {
    const preset = MODULAR_PRESETS[index];
    if (!preset) return;
    stopPreview();
    replace(preset.patch());
    recent = saveList('recent', [preset.name, ...recent.filter(x => x !== preset.name)].slice(0, 24));
  }
  let presetQuery = $state('');
  let presetCategory = $state('');
  let presetSubgenre = $state('');
  const presetCategories = [...new Set(MODULAR_PRESETS.map(preset => preset.category))].sort();
  const subgenres = $derived([...new Set(MODULAR_PRESETS
    .filter(preset => preset.category === presetCategory && preset.subgenre)
    .map(preset => preset.subgenre))].sort());
  const presetMatches = $derived.by(() => {
    const results = searchModularPresets(presetQuery, presetCategory, presetSubgenre, role);
    if (shelf === 'stars') return results.filter(({ preset }) => favorites.includes(preset.name));
    if (shelf === 'recent') {
      const byName = new Map(results.map(item => [item.preset.name, item]));
      return recent.map(name => byName.get(name)).filter(Boolean);
    }
    return results;
  });
  const presetGroups = $derived.by(() => {
    const groups = new Map();
    for (const category of presetCategories) {
      for (const item of presetMatches) {
        if (item.preset.category !== category) continue;
        const label = [category, item.preset.subgenre, item.preset.style].filter(Boolean).join(' / ');
        if (!groups.has(label)) groups.set(label, []);
        groups.get(label).push(item);
      }
    }
    return groups;
  });
  const currentOutsideFilter = $derived(presetIndex >= 0 && !presetMatches.some(item => item.index === presetIndex));
  const nodes = $derived(graph.nodes);
  const drumMaps = $derived(nodes.filter(node => node.type === 'drumMap'));
  let modalId = $state('');
  let modeRows = $state([]);
  let modalEditor = $state();
  const editedModal = $derived(nodes.find(n => n.id === modalId && n.type === 'modal'));
  const modeFields = Object.entries(MODULAR_MODAL_FIELDS);
  const probes = $derived(nodes.flatMap(n => MODULAR_TYPES[n.type].outputs.map(port => ({
    key: n.id + '/' + port, label: n.id + '.' + port,
  }))));
  const scope = $derived(probes.some(item => item.key === probe) ? probe : '');
  const scopePlot = $derived.by(() => {
    if (!trace?.waveform.length) return null;
    const samples = trace.waveform;
    const min = Math.min(...samples), max = Math.max(...samples);
    const lower = Math.min(0, min), span = Math.max(0.01, max - lower, -lower);
    const y = value => 72 - (value - lower) * 64 / span;
    const points = samples.map((value, i) => `${4 + i * 312 / Math.max(1, samples.length - 1)},${y(value)}`).join(' ');
    return { points, zero: y(0), last: samples.at(-1), min, max, ms: trace.seconds * 1000 };
  });
  const { width: cardWidth, column: columnPitch, row: rowPitch, pad } = MODULAR_RACK;
  const anchor = (column, row) => ({ x: pad + column * columnPitch, y: pad + row * rowPitch });
  const cards = $derived(nodes.map((node, index) => {
    const point = moving?.id === node.id ? moving.point : modularRackPoint(node, index);
    return { node, ...point };
  }));
  const rackWidth = $derived(Math.max(5 * columnPitch - 10, ...cards.map(c => c.x + cardWidth + 100)));
  const rackHeight = $derived(Math.max(rowPitch, ...cards.map(c => c.y + modularCardBounds(c.node, c).height + pad)));
  // Fill the viewport with canvas when zoomed out.
  const stageWidth = $derived(Math.max(rackWidth, viewWidth / zoom));
  const stageHeight = $derived(Math.max(rackHeight, viewHeight / zoom));
  const zoomMin = 0.3;
  const zoomMax = 2;
  const jackKey = (id, port, direction) => id + '/' + port + '/' + direction;
  const wiredInputs = $derived(new Set(graph.cables.map(c => jackKey(c.to, c.input, 'in'))));
  const wiredOutputs = $derived(new Set(graph.cables.map(c => jackKey(c.from, c.port, 'out'))));
  const outputCount = $derived(nodes.filter(n => n.type === 'output').length);
  const signalColors = { Audio: '#ffb547', Pitch: '#71c7ff', Gate: '#91e6b3', CV: '#f499b8', Other: '#c3a7ff' };
  const signalKinds = $derived.by(() => {
    const types = new Map(nodes.map(n => [n.id, n.type]));
    return graph.cables.map(({ from, port, input }) => {
      if (input === 'pitch') return 'Pitch';
      if (['gate', 'trigger', 'clock', 'reset', 'run', 'choke', 'sync'].includes(input)) return 'Gate';
      if (input.startsWith('param:') || ['gain', 'cutoff', 'velocity', 'fm', 'pm', 'index'].includes(input)) return 'CV';
      if (['audio', 'left', 'right', 'key'].includes(input)) return 'Audio';
      if (port === 'pitch') return 'Pitch';
      if (['gate', 'reset', 'eoc', 'sync'].includes(port)) return 'Gate';
      if (['midi', 'macro', 'mseg', 'adsr', 'lfo', 'cv', 'functionGen', 'sh'].includes(types.get(from))) return 'CV';
      return 'Other';
    });
  });

  function measure() {
    if (!rack) return;
    const bounds = rack.getBoundingClientRect();
    positions = Object.fromEntries(Array.from(rack.querySelectorAll('[data-jack]'), jack => {
      const rect = jack.querySelector('.socket').getBoundingClientRect();
      return [jack.dataset.jack, { x: (rect.left + rect.width / 2 - bounds.left) / zoom, y: (rect.top + rect.height / 2 - bounds.top) / zoom }];
    }));
  }

  onMount(() => {
    observer = new ResizeObserver(measure);
    observer.observe(rack);
    return () => observer.disconnect();
  });

  $effect(() => {
    // Wait for jack positions to settle after a module or parameter control changes.
    void cards;
    const frame = requestAnimationFrame(measure);
    return () => cancelAnimationFrame(frame);
  });

  $effect(() => {
    const source = scope;
    if ((!showSignals && !source) || !signalSource) return;
    let targets = {};
    signalSource.setModularSignals(signals => {
      targets = Object.fromEntries(signals.filter(signal => !signal.waveform).map(signal => [signal.key, signal]));
      trace = signals.find(signal => signal.waveform && signal.key === source) ?? null;
    }, source);
    if (!showSignals) return () => { signalSource.setModularSignals(null); trace = null; };
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let previous = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const dt = Math.min(0.1, (now - previous) / 1000);
      previous = now;
      // Snapshots arrive about 24 times a second; ease between them.
      const ease = 1 - Math.exp(-dt * 14);
      const next = {};
      for (const [key, target] of Object.entries(targets)) {
        const last = flow[key] ?? { swing: 0, level: 0, period: 20, offset: 0 };
        const swing = last.swing + (1 - Math.exp(-target.span * 2) - last.swing) * ease;
        const level = last.level + (1 - Math.exp(-target.level * 1.5) - last.level) * ease;
        // Faster signals flow faster with shorter dashes.
        const octaves = Math.log2(1 + target.rate);
        const period = last.period + (Math.max(8, 24 - 2.2 * octaves) - last.period) * ease;
        const speed = still || target.span < 1e-4 ? 0 : (20 + 40 * octaves) * (0.3 + 0.7 * swing);
        next[key] = { swing, level, period, offset: (last.offset - speed * dt) % 1000 };
      }
      flow = next;
      frame = requestAnimationFrame(step);
    });
    return () => {
      cancelAnimationFrame(frame);
      signalSource.setModularSignals(null);
      flow = {};
      trace = null;
    };
  });

  $effect(() => {
    // Ctrl/Cmd + wheel (and trackpad pinch) zooms; the listener must not be passive to stop page zoom.
    if (!viewport) return;
    const wheel = e => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1);
      zoomTo(zoom * Math.exp(-delta * 0.002), e.clientX, e.clientY);
    };
    viewport.addEventListener('wheel', wheel, { passive: false });
    return () => viewport.removeEventListener('wheel', wheel);
  });

  async function zoomTo(next, clientX, clientY) {
    next = Math.max(zoomMin, Math.min(zoomMax, next));
    if (next === zoom) return;
    // Keep the canvas point under the cursor (or the view centre) in place.
    const bounds = viewport.getBoundingClientRect();
    const x = (clientX ?? bounds.left + viewport.clientLeft + viewport.clientWidth / 2) - bounds.left - viewport.clientLeft;
    const y = (clientY ?? bounds.top + viewport.clientTop + viewport.clientHeight / 2) - bounds.top - viewport.clientTop;
    const point = { x: (viewport.scrollLeft + x) / zoom, y: (viewport.scrollTop + y) / zoom };
    zoom = next;
    await tick();
    viewport.scrollTo(point.x * next - x, point.y * next - y);
  }

  async function zoomToFit() {
    const modules = [...rack.querySelectorAll('[data-module]')];
    if (!modules.length) return;
    const left = Math.max(0, Math.min(...modules.map(m => m.offsetLeft)) - pad);
    const top = Math.max(0, Math.min(...modules.map(m => m.offsetTop)) - pad);
    const right = Math.max(...modules.map(m => m.offsetLeft + m.offsetWidth)) + pad;
    const bottom = Math.max(...modules.map(m => m.offsetTop + m.offsetHeight)) + pad;
    zoom = Math.max(zoomMin, Math.min(1, viewport.clientWidth / (right - left), viewport.clientHeight / (bottom - top)));
    await tick();
    viewport.scrollTo(left * zoom, top * zoom);
  }

  function closeMenu(restoreFocus = false) {
    const trigger = menu?.trigger;
    menu = null;
    if (restoreFocus) trigger?.focus({ preventScroll: true });
  }

  function outsideMenu(e) {
    if (menu && !menuElement?.contains(e.target)) closeMenu();
  }

  function escape(e) {
    if (e.key !== 'Escape') return;
    if (menu) closeMenu(true);
    else selected = drag = null;
  }

  async function openMenu(e, id) {
    e.preventDefault();
    const point = rack.getBoundingClientRect();
    const target = e.currentTarget.getBoundingClientRect();
    const x = e.clientX || target.left + target.width / 2;
    const y = e.clientY || target.top + target.height / 2;
    const card = id && cards.find(c => c.node.id === id);
    menuQuery = '';
    menu = { id, left: x, top: y, trigger: e.target instanceof HTMLElement && e.target.closest('button'),
      position: card ? boundedPoint(card.x + 30, card.y + 46) : boundedPoint((x - point.left) / zoom, (y - point.top) / zoom) };
    await tick();
    if (!menu || !menuElement) return;
    const bounds = menuElement.getBoundingClientRect();
    menu.left = Math.max(4, Math.min(x, innerWidth - bounds.width - 4));
    menu.top = Math.max(4, Math.min(y, innerHeight - bounds.height - 4));
    menuElement.querySelector('input, button:not(:disabled)')?.focus({ preventScroll: true });
  }

  function contextMenu(e) {
    if (e.target.closest('[data-jack]')) return;
    openMenu(e, e.target.closest('[data-module]')?.dataset.module);
  }

  function menuKey(e) {
    if (e.key === 'Tab') { closeMenu(true); return; }
    if (e.key === 'Enter' && e.target.matches('input')) {
      e.preventDefault();
      const first = menuResults[0];
      if (first && nodes.length < 32) add(first.type, menu.position);
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = [...menuElement.querySelectorAll('input, button:not(:disabled)')];
    const index = items.indexOf(document.activeElement);
    items[(index + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
  }

  function commit(next, options) {
    try {
      const normalized = compileModularPatch(next).patch;
      if (JSON.stringify(normalized) === JSON.stringify(graph)) return false;
      if (!options?.skipHistory) {
        const now = performance.now();
        if (!options?.gesture || lastEdit?.key !== options.gesture || now - lastEdit.time > 400)
          past = [...past.slice(-49), graph];
        lastEdit = options?.gesture ? { key: options.gesture, time: now } : null;
        future = [];
      }
      onchange(normalized, options);
      error = '';
      return true;
    } catch (e) { error = e.message; return false; }
  }

  function history(redo) {
    const source = redo ? future : past;
    if (!source.length) return;
    const before = graph;
    const next = source.at(-1);
    // Host automation owns the current macro values, independent of rack edits.
    commit({ ...next, macros: before.macros }, { skipHistory: true });
    if (redo) {
      past = [...past, before];
      future = future.slice(0, -1);
    } else {
      future = [...future, before];
      past = past.slice(0, -1);
    }
    marked = [];
    modalId = '';
    lastEdit = null;
  }

  function toggleMarked(id) {
    marked = marked.includes(id) ? marked.filter(item => item !== id) : [...marked, id];
  }

  function fragment() {
    return {
      format: 'amisynth-modular-fragment',
      version: 1,
      nodes: cards.filter(c => marked.includes(c.node.id)).map(c => ({
        ...c.node, position: { x: c.x, y: c.y },
      })),
      cables: graph.cables.filter(c => marked.includes(c.from) && marked.includes(c.to)),
    };
  }

  function insertFragment(part, x, y) {
    if (part?.format !== 'amisynth-modular-fragment' || part.version !== 1 ||
        !Array.isArray(part.nodes) || !part.nodes.length || !Array.isArray(part.cables) ||
        nodes.length + part.nodes.length > 32)
      throw new Error('Invalid fragment or the rack would exceed 32 modules');
    const ids = new Map();
    for (const node of part.nodes) {
      if (typeof node?.id !== 'string' || ids.has(node.id) ||
          !Number.isFinite(node.position?.x) || !Number.isFinite(node.position?.y))
        throw new Error('Invalid fragment module');
      ids.set(node.id, 'module_' + Array.from(crypto.getRandomValues(new Uint8Array(8)), n => n.toString(16).padStart(2, '0')).join(''));
    }
    const minX = Math.min(...part.nodes.map(n => n.position.x));
    const minY = Math.min(...part.nodes.map(n => n.position.y));
    const inserted = part.nodes.map(n => ({ ...n, id: ids.get(n.id),
      position: boundedPoint(x + n.position.x - minX, y + n.position.y - minY) }));
    const cables = part.cables.map(c => ({ ...c, from: ids.get(c?.from), to: ids.get(c?.to) }));
    if (commit({ ...graph, nodes: [...nodes, ...inserted], cables: [...graph.cables, ...cables] }))
      marked = inserted.map(n => n.id);
  }

  function duplicateFragment() {
    const part = fragment();
    insertFragment(part, Math.min(...part.nodes.map(n => n.position.x)) + 30,
      Math.min(...part.nodes.map(n => n.position.y)) + 46);
  }

  function replace(next) {
    drag = selected = moving = null;
    foreground = '';
    marked = [];
    modalId = '';
    commit(next);
  }

  function add(type, preferred, { params = {}, modalTable, grid } = {}) {
    if (nodes.length >= 32) return;
    // Embedded offline pages do not always expose randomUUID (secure-context API).
    const id = 'module_' + Array.from(crypto.getRandomValues(new Uint8Array(4)), n => n.toString(16).padStart(2, '0')).join('');
    // Put new modules in an open slot near the current viewport.
    const startColumn = Math.floor(viewport.scrollLeft / zoom / columnPitch);
    const startRow = Math.floor(viewport.scrollTop / zoom / rowPitch);
    let position = preferred;
    for (let i = 0; !position && i <= nodes.length; i++) {
      const candidate = anchor(startColumn + i % 3, startRow + Math.floor(i / 3));
      if (!cards.some(c => Math.abs(c.x - candidate.x) < cardWidth + 16 && Math.abs(c.y - candidate.y) < 250)) {
        position = candidate;
        break;
      }
    }
    commit({ ...graph, nodes: [...nodes, { id, type, params, position, modalTable, grid }] });
    foreground = id;
    closeMenu();
  }

  function duplicate(card, position = boundedPoint(card.x + 30, card.y + 46)) {
    add(card.node.type, position, card.node);
  }

  function toggleGridCell(node, step, row) {
    const grid = node.grid.with(step, node.grid[step] ^ (1 << row));
    commit({ ...graph, nodes: nodes.map(n => n.id === node.id ? { ...n, grid } : n) });
  }

  function setGridLength(node, input) {
    const entered = input.valueAsNumber;
    const length = Number.isFinite(entered) ? Math.min(BEAT_GRID_MAX_STEPS, Math.max(1, Math.round(entered))) : node.params.length;
    input.value = String(length);
    if (length !== node.params.length) knob(node.id, 'length', length);
  }

  async function editModes(node) {
    modalId = node.id;
    modeRows = node.modalTable?.map(row => ({ ...row })) ?? modularMaterialTable(node.params.material);
    await tick();
    modalEditor?.scrollIntoView({ block: 'nearest' });
    modalEditor?.querySelector('input')?.focus({ preventScroll: true });
  }

  function setModalTable(modalTable) {
    const next = { ...graph, nodes: nodes.map(n => n.id === modalId ? { ...n, modalTable } : n) };
    if (commit(next) || JSON.stringify(modalTable) === JSON.stringify(editedModal?.modalTable)) modalId = '';
  }

  function remove(id) {
    drag = selected = moving = null;
    closeMenu();
    marked = marked.filter(item => item !== id);
    if (modalId === id) modalId = '';
    commit({ ...graph, nodes: nodes.filter(n => n.id !== id), cables: graph.cables.filter(c => c.from !== id && c.to !== id) });
  }

  const pointKeys = Array.from({ length: 9 }, (_, i) => 'point' + i);
  function drawEnvelope(e, id) {
    if (e.type === 'pointerdown') e.currentTarget.setPointerCapture(e.pointerId);
    else if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const box = e.currentTarget.getBoundingClientRect();
    const i = Math.min(8, Math.max(0, Math.round(8 * (e.clientX - box.left) / box.width)));
    const level = Math.max(0, Math.min(1, 1 - (e.clientY - box.top) / box.height));
    knob(id, pointKeys[i], Math.round(level * 100) / 100);
  }

  async function loadSample(event, node) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    const original = graph;
    try {
      if (file.size > 8 * 1024 * 1024) throw Error('Select a short WAV smaller than 8 MiB.');
      const decoder = new OfflineAudioContext(1, 1, 16000);
      const buffer = await decoder.decodeAudioData(await file.arrayBuffer());
      if (buffer.length > 21000) throw Error('Select a sample up to 1.31 seconds long.');
      const pcm = new DataView(new ArrayBuffer(2 * buffer.length));
      const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
      for (let i = 0; i < buffer.length; i++) {
        const x = channels.reduce((sum, ch) => sum + ch[i], 0) / channels.length;
        pcm.setInt16(2 * i, Math.max(-32768, Math.min(32767, Math.round(x * 32768))), true);
      }
      const data = btoa(String.fromCharCode(...new Uint8Array(pcm.buffer)));
      if (graph !== original) throw Error('Patch changed. Select the sample again.');
      commit({ ...graph, nodes: nodes.map(n => n.id === node.id ? { ...n, pcm: data } : n) });
    } catch (e) { error = e.message; }
  }

  function knob(id, key, value) {
    commit({ ...graph, nodes: nodes.map(n => n.id === id ? { ...n, params: { ...n.params, [key]: Number(value) } } : n) },
      { gesture: id + '/' + key });
  }

  function setNumeric(input, current, min, max, integer, apply) {
    const entered = input.valueAsNumber;
    let value = current;
    if (Number.isFinite(entered)) {
      value = Math.min(max, Math.max(min, entered));
      if (integer) value = Math.round(value);
    }
    input.value = String(value);
    if (value !== current) apply(value);
  }

  function numericKey(event, current) {
    if (event.key !== 'Enter' && event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') event.currentTarget.value = String(current);
    event.currentTarget.blur();
  }

  function setMacro(index, value) {
    commit({ ...graph, macros: graph.macros.with(index, Number(value)) }, { skipHistory: true });
  }

  function connect(a, b) {
    if (!a || !b || a.dir === b.dir) return;
    const [output, input] = a.dir === 'out' ? [a, b] : [b, a];
    const cables = graph.cables.filter(c => c.to !== input.id || c.input !== input.port);
    commit({ ...graph, cables: [...cables, { from: output.id, port: output.port, to: input.id, input: input.port }] });
    selected = null;
  }

  const insertTypes = ['vcf', 'formant', 'bitCrusher', 'volumeShaper', 'compressor', 'vca'];
  async function insertEffect(cable, select) {
    const type = select.value;
    select.value = '';
    if (!type || nodes.length >= 32) return;
    const id = 'insert_' + crypto.getRandomValues(new Uint32Array(1))[0].toString(16);
    const next = {
      ...graph, nodes: [...nodes, { id, type, params: {} }],
      cables: [...graph.cables.map(c => c === cable ? { ...c, to: id, input: 'audio' } : c),
        { from: id, port: 'out', to: cable.to, input: cable.input }],
    };
    try {
      if (commit(arrangeModularPatch(next))) {
        await tick();
        await zoomToFit();
      }
    } catch (e) { error = e.message; }
  }

  function disconnect(id, port) {
    commit({ ...graph, cables: graph.cables.filter(c => c.to !== id || c.input !== port) });
    selected = null;
  }

  function boundedPoint(x, y) {
    return {
      x: Math.round(Math.max(0, Math.min(MODULAR_POSITION_MAX, x))),
      y: Math.round(Math.max(0, Math.min(MODULAR_POSITION_MAX, y))),
    };
  }

  function place(id, position) {
    commit({ ...graph, nodes: nodes.map(n => n.id === id ? { ...n, position } : n) }, { layoutOnly: true });
  }

  function panStart(e) {
    if (e.target !== rack || e.pointerType !== 'mouse' || e.button !== 0) return;
    rack.setPointerCapture(e.pointerId);
    pan = { pointer: e.pointerId, x: e.clientX, y: e.clientY, left: viewport.scrollLeft, top: viewport.scrollTop };
  }

  function panMove(e) {
    if (pan?.pointer !== e.pointerId) return;
    viewport.scrollTo(pan.left + pan.x - e.clientX, pan.top + pan.y - e.clientY);
  }

  function moveStart(e, card) {
    if (!e.isPrimary || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = rack.getBoundingClientRect();
    foreground = card.node.id;
    moving = {
      id: card.node.id, pointer: e.pointerId,
      offsetX: (e.clientX - rect.left) / zoom - card.x, offsetY: (e.clientY - rect.top) / zoom - card.y,
      point: { x: card.x, y: card.y }, changed: false,
    };
  }

  function moveCard(e) {
    if (moving?.pointer !== e.pointerId) return;
    const rect = rack.getBoundingClientRect();
    const point = boundedPoint((e.clientX - rect.left) / zoom - moving.offsetX, (e.clientY - rect.top) / zoom - moving.offsetY);
    if (point.x !== moving.point.x || point.y !== moving.point.y) moving.changed = true;
    moving.point = point;
  }

  function moveEnd(e) {
    if (moving?.pointer !== e.pointerId) return;
    moveCard(e);
    if (moving.changed) place(moving.id, moving.point);
    moving = null;
  }

  function moveKey(e, card) {
    const offsets = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const offset = offsets[e.key];
    if (!offset) return;
    e.preventDefault();
    foreground = card.node.id;
    const step = e.shiftKey ? 40 : 10;
    place(card.node.id, boundedPoint(card.x + offset[0] * step, card.y + offset[1] * step));
  }

  function chooseJack(e, id, port, dir) {
    if (e.detail && suppressJackClick) return;
    const jack = { id, port, dir };
    if (selected && selected.dir !== dir) return connect(selected, jack);
    if (dir === 'in' && wiredInputs.has(jackKey(id, port, dir))) return disconnect(id, port);
    selected = selected?.id === id && selected?.port === port && selected?.dir === dir ? null : jack;
  }

  function pointerStart(e, id, port, dir) {
    if (!e.isPrimary || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    suppressJackClick = false;
    drag = { id, port, dir, pointer: e.pointerId, startX: e.clientX, startY: e.clientY, point: null };
  }

  function pointerMove(e) {
    if (drag?.pointer !== e.pointerId) return;
    if (!drag.point && Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 4) return;
    const rect = rack.getBoundingClientRect();
    drag.point = { x: (e.clientX - rect.left) / zoom, y: (e.clientY - rect.top) / zoom };
  }

  function pointerEnd(e) {
    if (drag?.pointer !== e.pointerId) return;
    if (drag.point) {
      suppressJackClick = true;
      selected = null;
      const hit = document.elementFromPoint(e.clientX, e.clientY);
      const jack = hit?.closest('[data-jack]');
      if (jack && rack.contains(jack) && jack.dataset.dir !== drag.dir) {
        connect(drag, { id: jack.dataset.node, port: jack.dataset.port, dir: jack.dataset.dir });
      } else if (drag.dir === 'in') {
        // A single-output card is unambiguous even when the drop misses its jack.
        const card = hit?.closest('[data-module]');
        if (card && rack.contains(card)) {
          const node = nodes.find(n => n.id === card.dataset.module);
          const ports = MODULAR_TYPES[node.type].outputs;
          if (ports.length === 1) connect(drag, { id: node.id, port: ports[0], dir: 'out' });
        }
      }
    }
    drag = null;
  }

  function curve(a, b) {
    const slack = Math.min(170, 40 + Math.abs(b.x - a.x) * 0.42 + Math.abs(b.y - a.y) * 0.15);
    return `M ${a.x} ${a.y} C ${a.x + slack} ${a.y}, ${b.x - slack} ${b.y}, ${b.x} ${b.y}`;
  }

  function download(value = graph, name = 'amisynth.modular.json') {
    const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, value.nodes?.some(n => n.pcm) ? 0 : 2) + '\n'], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function upload(e) {
    const input = e.currentTarget;
    const selectedFile = input.files?.[0];
    input.value = '';
    if (!selectedFile) return;
    if (selectedFile.size > MODULAR_PATCH_BYTES) { error = 'Patch file is larger than 64 KiB'; return; }
    try { replace(JSON.parse(await selectedFile.text())); }
    catch (e) { error = e.message; }
  }

  async function uploadFragment(e) {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (!file) return;
    try {
      if (file.size > MODULAR_PATCH_BYTES) throw new Error('Fragment file is larger than 64 KiB');
      insertFragment(JSON.parse(await file.text()), viewport.scrollLeft / zoom + pad, viewport.scrollTop / zoom + pad);
    } catch (e) { error = e.message; }
  }
</script>

{#snippet numericValue(label, current, min, max, step, disabled, apply)}
  <input class="param-number" type="number" aria-label={label + ' value'} {min} {max}
    step={step >= 1 ? 1 : 'any'} value={current} {disabled}
    onchange={(e) => setNumeric(e.currentTarget, current, min, max, step >= 1, apply)}
    onkeydown={(e) => numericKey(e, current)} />
{/snippet}

<svelte:window onpointerdown={outsideMenu} onkeydown={escape} />

{#snippet jack(n, port, dir, label, parameter = false)}
  {@const key = jackKey(n.id, port, dir)}
  {@const connected = dir === 'in' ? wiredInputs.has(key) : wiredOutputs.has(key)}
  <button type="button" class="jack" class:in={dir === 'in'} class:out={dir === 'out'}
    class:parameter class:patched={connected} data-jack={key} data-node={n.id} data-port={port} data-dir={dir}
    aria-label="{n.id} {dir === 'in' ? 'input' : 'output'} {parameter ? 'parameter ' : ''}{label}"
    title={dir === 'out' ? label + ': drag or click to connect' : connected ? label + ': click to disconnect or drag to rewire' : label + ': drag or click to connect'}
    aria-pressed={selected?.id === n.id && selected?.port === port && selected?.dir === dir}
    onclick={(e) => chooseJack(e, n.id, port, dir)}
    onpointerdown={(e) => pointerStart(e, n.id, port, dir)} onpointermove={pointerMove}
    onpointerup={pointerEnd} onpointercancel={() => drag = null} onlostpointercapture={() => drag = null}>
    {#if dir === 'out'}{label}{/if}<span class="socket"></span>{#if dir === 'in' && !parameter}{label}{/if}
  </button>
{/snippet}

<section class="card modular" class:performing aria-label="Modular rack">
  <div class="modular-toolbar">
    <button aria-pressed={performing} onclick={() => { performing = !performing; menu = null; }}>
      {performing ? 'Full rack' : 'Performance'}
    </button>
    <label class="edit-only">Add module
      <select disabled={nodes.length >= 32} onchange={(e) => { if (e.currentTarget.value) add(e.currentTarget.value); e.currentTarget.value = ''; }}>
        <option value="">Select…</option>
        {#each Object.entries(MODULAR_TYPES) as [type, def]}
          <option value={type}>{def.label}</option>
        {/each}
      </select>
    </label>
    <label>Search presets
      <input data-preset-search type="search" placeholder="Name, genre, source…" bind:value={presetQuery} />
    </label>
    <label>Instrument
      <select data-role-filter bind:value={role}>
        <option value="">All instruments</option>
        {#each roles as name}<option value={name}>{name}</option>{/each}
      </select>
    </label>
    <label>Collection
      <select data-collection bind:value={shelf}>
        <option value="">All presets</option>
        <option value="stars">Favorites</option>
        <option value="recent">Recently loaded</option>
      </select>
    </label>
    <button aria-expanded={browsing} onclick={() => { stopPreview(); browsing = !browsing; }}>Browse ({presetMatches.length})</button>
    <label>Preset genre
      <select bind:value={presetCategory} onchange={() => presetSubgenre = ''}>
        <option value="">All genres</option>
        {#each presetCategories as category}<option value={category}>{category}</option>{/each}
      </select>
    </label>
    {#if subgenres.length}
      <label>Subgenre
        <select bind:value={presetSubgenre}>
          <option value="">All subgenres</option>
          {#each subgenres as subgenre}<option value={subgenre}>{subgenre}</option>{/each}
        </select>
      </label>
    {/if}
    <label>Preset
      <select data-preset-picker value={presetIndex} onchange={(e) => {
        loadPreset(Number(e.currentTarget.value));
      }}>
        <option value={-1} disabled>Custom</option>
        {#if currentOutsideFilter}
          <optgroup label="Current preset">
            <option value={presetIndex}>{MODULAR_PRESETS[presetIndex].name}</option>
          </optgroup>
        {/if}
        {#each presetGroups as [label, presets] (label)}
          <optgroup {label}>
            {#each presets as { preset, index } (index)}<option value={index}>{preset.name}</option>{/each}
          </optgroup>
        {/each}
        {#if !presetMatches.length}<option disabled>No matching presets</option>{/if}
      </select>
    </label>
    {#if signalSource}
      <label class="signal-toggle"><input type="checkbox" bind:checked={showSignals} /> Cable activity</label>
      <label>Scope <select bind:value={probe}><option value="">Off</option>
        {#each probes as item (item.key)}<option value={item.key}>{item.label}</option>{/each}
      </select></label>
    {/if}
    {#if presetIndex >= 0 && !nodes.some(n => n.type === 'macro')}
      <button onclick={() => replace(performancePatch(graph))}>Add performance macros</button>
    {/if}
    <button onclick={() => download()}>Save patch</button>
    <button onclick={() => file.click()}>Open patch</button>
    <input type="file" accept=".json,application/json" hidden bind:this={file} onchange={upload} />
    <button disabled={!past.length} onclick={() => history(false)}>Undo</button>
    <button disabled={!future.length} onclick={() => history(true)}>Redo</button>
    <button disabled={!marked.length || nodes.length + marked.length > 32} onclick={duplicateFragment}>Duplicate selection</button>
    <button disabled={!marked.length} onclick={() => download(fragment(), 'amisynth.modular-fragment.json')}>Save selection</button>
    <button onclick={() => fragmentFile.click()}>Insert fragment</button>
    <input type="file" accept=".json,application/json" hidden bind:this={fragmentFile} onchange={uploadFragment} />
    <div class="zoom-controls" role="group" aria-label="Zoom">
      <button title="Zoom out" aria-label="Zoom out" disabled={zoom <= zoomMin} onclick={() => zoomTo(zoom / 1.25)}>−</button>
      <button class="zoom-level" title="Reset zoom to 100%" aria-label="Reset zoom (now {Math.round(zoom * 100)}%)" onclick={() => zoomTo(1)}>{Math.round(zoom * 100)}%</button>
      <button title="Zoom in" aria-label="Zoom in" disabled={zoom >= zoomMax} onclick={() => zoomTo(zoom * 1.25)}>+</button>
      <button onclick={async () => {
        commit(arrangeModularPatch(graph), { layoutOnly: true });
        await tick();
        await zoomToFit();
      }}>Auto layout</button>
      <button title="Fit all modules in view" onclick={zoomToFit}>Fit</button>
    </div>
  </div>
  {#if browsing}
    <section class="bank" aria-label="Preset browser">
      <div class="bank-tools">
        {#if temporaryLists}<small>Favorites and history are available in this session only.</small>{/if}
        <strong>{presetMatches.length} presets</strong>
        <button onclick={() => { shelf = role = presetQuery = presetCategory = presetSubgenre = ''; }}>Reset filters</button>
        <button onclick={() => { stopPreview(); browsing = false; }}>Close browser</button>
      </div>
      <div class="bank-tools">
        <label><input type="checkbox" bind:checked={matched} /> Match preview levels</label>
        <button disabled={!previewStatus} onclick={stopPreview}>Stop preview</button>
        <small role="status">{previewStatus || 'Preview uses system audio outside the project.'}</small>
      </div>
      <div class="bank-tools">
        {#each ['A', 'B'] as label, i}
          <button onclick={() => capture(i)}>Capture {label}</button>
          <button disabled={!slots[i]} onclick={() => compare(i)}>Play {label} · {slots[i]?.name ?? 'Empty'}</button>
          <button disabled={!slots[i]} onclick={() => { stopPreview(); replace(slots[i].patch()); }}>Recall {label}</button>
        {/each}
        <small>A sets the comparison phrase and tempo. Slots last until the rack closes.</small>
      </div>
      <div class="bank-list">
        {#each presetMatches as { preset, index } (index)}
          <div class="bank-row" class:chosen={index === presetIndex}>
            <button aria-label={'Favorite ' + preset.name} aria-pressed={favorites.includes(preset.name)}
              onclick={() => star(preset.name)}>{favorites.includes(preset.name) ? '★' : '☆'}</button>
            <button aria-label={'Preview ' + preset.name} onclick={() => listen(preset)}>▶</button>
            <button class="bank-name" data-load={index} aria-pressed={index === presetIndex} onclick={() => loadPreset(index)}>
              <strong>{preset.name}</strong>
              <small>{[preset.role, preset.category, preset.subgenre, preset.style].filter((x, i, a) => x && a.indexOf(x) === i).join(' · ')}</small>
              {#if preset.description}<span>{preset.description}</span>{/if}
            </button>
          </div>
        {:else}<p>No matching presets</p>{/each}
      </div>
    </section>
  {/if}
  {#if scope}
    <div class="scope-panel" aria-label="Signal scope">
      <svg viewBox="0 0 320 80" role="img" aria-label="Signal waveform">
        {#if scopePlot}
          <line x1="4" x2="316" y1={scopePlot.zero} y2={scopePlot.zero} stroke="currentColor" opacity="0.35" />
          <polyline points={scopePlot.points} fill="none" stroke="currentColor" />
        {/if}
      </svg>
      {#if scopePlot}<small>Value {scopePlot.last.toFixed(3)} · Min {scopePlot.min.toFixed(3)} · Max {scopePlot.max.toFixed(3)} · {scopePlot.ms.toFixed(1)} ms</small>
      {:else}<small>Waiting for signal</small>{/if}
    </div>
  {/if}
  <p class="muted hint">Right-click the rack to add a module. Drag either jack to connect. Click a connected input to unplug it. Ctrl + wheel zooms.</p>
  {#if error}<p role="alert" class="error">{error}</p>{/if}
  {#if editedModal}
    <form class="modal-editor" aria-label="Resonance table for {modalId}" bind:this={modalEditor}
      onsubmit={(event) => { event.preventDefault(); setModalTable($state.snapshot(modeRows)); }}>
      <h4>Resonance table · {modalId}</h4>
      <table>
        <thead><tr><th scope="col">Mode</th>
          {#each modeFields as [, field]}<th scope="col">{field.label}</th>{/each}
          <th scope="col">Remove</th>
        </tr></thead>
        <tbody>
          {#each modeRows as row, i (row)}
            <tr><th scope="row">{i + 1}</th>
              {#each modeFields as [key, field]}
                <td><input type="number" step="any" min={field.min} max={field.max} required
                  aria-label="Mode {i + 1} {field.label}" bind:value={row[key]} /></td>
              {/each}
              <td><button type="button" disabled={modeRows.length === 1} aria-label="Remove mode {i + 1}"
                onclick={() => modeRows = modeRows.filter((_, index) => index !== i)}>×</button></td>
            </tr>
          {/each}
        </tbody>
      </table>
      <div class="modal-actions">
        <button type="button" disabled={modeRows.length >= MODULAR_MODES}
          onclick={() => modeRows = [...modeRows, { ratio: 1, gain: 0.25, decay: 1 }]}>Add mode</button>
        <button type="button" onclick={() => modeRows = modularMaterialTable(editedModal.params.material)}>Copy selected material</button>
        <button type="submit">Apply table</button>
        <button type="button" disabled={!editedModal.modalTable} onclick={() => setModalTable(undefined)}>Use built-in material</button>
        <button type="button" onclick={() => modalId = ''}>Cancel</button>
      </div>
    </form>
  {/if}
  <p class="muted selection" role="status">
    {#if selected}
      Selected {selected.dir === 'out' ? 'output' : 'input'} {selected.id}.{selected.port.replace('param:', '')}. Choose {selected.dir === 'out' ? 'an input' : 'an output'}.
    {:else if drumMaps.length}
      {#each drumMaps as map}
        <span>MIDI {map.id} · {Object.entries(map.params).map(([port, note]) => note + ' ' + port).join(' · ')}</span>
      {/each}
    {:else if MODULAR_PRESETS[presetIndex]?.description}
      {MODULAR_PRESETS[presetIndex].description}
    {/if}
  </p>
  <div class="rack-scroll" bind:this={viewport} bind:clientWidth={viewWidth} bind:clientHeight={viewHeight}>
    <div class="rack-zoom" style:width={stageWidth * zoom + 'px'} style:height={stageHeight * zoom + 'px'}>
    <div class="modular-rack" role="group" aria-label="Patch canvas" class:panning={pan} bind:this={rack} style:width={stageWidth + 'px'}
      style:height={stageHeight + 'px'} style:transform="scale({zoom})" style:--card-width={cardWidth + 'px'}
      oncontextmenu={contextMenu} onpointerdown={panStart} onpointermove={panMove} onlostpointercapture={() => pan = null}>
      {#each cards as card (card.node.id)}
        {@const n = card.node}
        <article class="modular-module" class:foreground={foreground === n.id}
          style:left={card.x + 'px'} style:top={card.y + 'px'} data-module={n.id}>
          <header>
            <button class="module-handle" data-move-module title="Drag to move, or use arrow keys" aria-label="Move {n.id}"
              onpointerdown={(e) => moveStart(e, card)} onpointermove={moveCard}
              onpointerup={moveEnd} onpointercancel={() => moving = null} onkeydown={(e) => moveKey(e, card)}>
              {MODULAR_TYPES[n.type].label}
            </button>
            <button class="node-action" title="Duplicate module" aria-label="Duplicate {n.id}"
              disabled={nodes.length >= 32} onclick={() => duplicate(card)}>
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor">
                <path d="M5 5V2H2v9h3M5 5h9v9H5z" />
              </svg>
            </button>
            <button class="node-action" title="Remove module" aria-label="Remove {n.id}" disabled={n.type === 'output' && outputCount === 1} onclick={() => remove(n.id)}>×</button>
          </header>
          <label class="muted"><input type="checkbox" checked={marked.includes(n.id)} onchange={() => toggleMarked(n.id)}
            aria-label="Select {n.id}" /> <small>{n.id}</small></label>
          {#if n.type === 'modal'}
            <button type="button" class="resonance-button" aria-label="Edit resonance table for {n.id}"
              aria-expanded={modalId === n.id} onclick={() => editModes(n)}>{n.modalTable ? 'Edit custom resonance' : 'Edit resonance'}</button>
          {/if}
          {#if n.type === 'sampler' || n.type === 'granular'}
            <label class="sample-load">WAV · up to 1.31 s total
              <input type="file" accept=".wav,audio/wav" onchange={e => loadSample(e, n)} />
            </label>
            {#if n.pcm}
              <button onclick={() => commit({ ...graph, nodes: nodes.map(m => m.id === n.id ? { ...m, pcm: undefined } : m) })}>
                Clear sample ({(atob(n.pcm).length / 32000).toFixed(2)} s)
              </button>
            {/if}
          {/if}
          {#if n.type === 'mseg'}
            <svg role="img" aria-label="Draw envelope" class="envelope" viewBox="0 0 200 100"
              onpointerdown={e => drawEnvelope(e, n.id)} onpointermove={e => drawEnvelope(e, n.id)}>
              <polyline points={pointKeys.map((k,i) => (i*25) + ',' + (100-n.params[k]*100)).join(' ')}
                fill="none" stroke="currentColor" stroke-width="2" />
              {#each pointKeys as key, i}
                <circle cx={25*i} cy={100-n.params[key]*100} r="3" fill="currentColor" />
              {/each}
            </svg>
            <div class="point-controls">
              {#each pointKeys as key, i}
                <label>{i+1}<input type="range" aria-label={n.id + ' ' + key} min="0" max="1" step="0.01"
                  value={n.params[key]} oninput={e => knob(n.id, key, e.currentTarget.value)} /></label>
              {/each}
            </div>
          {/if}
          {#if n.type === 'beatGrid'}
            {@const steps = Array.from({ length: n.params.length }, (_, index) => index)}
            <label class="grid-length">Steps
              <input type="number" min="1" max={BEAT_GRID_MAX_STEPS} step="1" value={n.params.length}
                aria-label="{n.id} steps" onchange={(e) => setGridLength(n, e.currentTarget)}
                onkeydown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
            </label>
            <div class="grid-scroll" role="region" aria-label="{n.id} pattern">
              <table class="beat-grid" aria-label="Beat Grid {n.id}">
                <thead>
                  <tr><th scope="col">Out</th>
                    {#each steps as step (step)}<th scope="col">{step + 1}</th>{/each}
                  </tr>
                </thead>
                <tbody>
                  {#each BEAT_GRID_LANES as lane, row}
                    <tr><th scope="row">{lane.toUpperCase()}</th>
                      {#each steps as step (step)}
                        {@const on = (n.grid[step] & (1 << row)) !== 0}
                        <td><button type="button" class:enabled={on} aria-pressed={on}
                          aria-label="{n.id} output {lane.toUpperCase()}, step {step + 1}"
                          onclick={() => toggleGridCell(n, step, row)}></button></td>
                      {/each}
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          {/if}
          {#each Object.entries(MODULAR_TYPES[n.type].params).filter(([key]) => n.type === 'mseg' ? !pointKeys.includes(key) : n.type !== 'beatGrid' || key !== 'length') as [key, def]}
            {@const input = modularParamInput(key)}
            {@const connected = wiredInputs.has(jackKey(n.id, input, 'in'))}
            {@const customMaterial = key === 'material' && !!n.modalTable}
            {@const disabled = connected || customMaterial}
            {@const label = n.id + ' ' + key}
            <div class="parameter-row">
              {#if def.fixed}<span aria-hidden="true"></span>{:else}{@render jack(n, input, 'in', key, true)}{/if}
              <div class="modular-param" class:driven={connected}>
                <span>{key}</span>
                {#if def.choices}
                  <select class="param-choice" aria-label={label}
                    title={customMaterial ? 'Custom' : def.choices[n.params[key] - def.min]}
                    value={customMaterial ? 'custom' : n.params[key]} {disabled}
                    onchange={(e) => knob(n.id, key, e.currentTarget.value)}>
                    {#if customMaterial}<option value="custom" disabled>Custom</option>{/if}
                    {#each def.choices as choice, index}
                      <option value={def.min + index}>{choice}</option>
                    {/each}
                  </select>
                {:else}
                  <div class="param-controls">
                    {#if !(n.type === 'macro' && (key === 'from' || key === 'to'))}
                      <input aria-label={label} type="range" min={def.min} max={def.max} step={def.step}
                        value={n.params[key]} {disabled} oninput={(e) => knob(n.id, key, e.currentTarget.value)} />
                    {/if}
                    {@render numericValue(label, n.params[key], def.min, def.max, def.step, disabled,
                      (value) => knob(n.id, key, value))}
                  </div>
                {/if}
              </div>
            </div>
          {/each}
          <div class="jacks">
            <div class="jack-column inputs">
              {#each MODULAR_TYPES[n.type].inputs as input}
                {@render jack(n, input, 'in', n.type === 'vcf' && input === 'cutoff' ? 'cutoff mod' : input)}
              {/each}
            </div>
            <div class="jack-column outputs">
              {#each MODULAR_TYPES[n.type].outputs as port}
                {@render jack(n, port, 'out', port)}
              {/each}
            </div>
          </div>
        </article>
      {/each}
      <svg class="wires" aria-hidden="true">
        {#each graph.cables as c, i}
          {@const a = positions[jackKey(c.from, c.port, 'out')]}
          {@const b = positions[jackKey(c.to, c.input, 'in')]}
          {#if a && b}
            {@const d = curve(a, b)}
            {@const f = showSignals ? flow[c.from + '/' + c.port] : null}
            {#if f && f.level > 0.01}
              <path class="signal-glow" {d} stroke={signalColors[signalKinds[i]]} style:stroke-width={6 + 10 * f.level} stroke-opacity={0.55 * f.level} />
            {/if}
            <path data-wire={c.to + '/' + c.input} {d} stroke={signalColors[signalKinds[i]]} style:stroke-width={f ? 2 + 3 * f.swing : null} />
            {#if f && f.swing > 0.02}
              <path class="signal-flow" {d} style:stroke-width={2 + 3 * f.swing} stroke-opacity={0.25 + 0.65 * f.swing}
                stroke-dasharray="{f.period * 0.55} {f.period * 0.45}" stroke-dashoffset={f.offset % f.period} />
            {/if}
          {/if}
        {/each}
        {#if drag?.point && positions[jackKey(drag.id, drag.port, drag.dir)]}
          {@const origin = positions[jackKey(drag.id, drag.port, drag.dir)]}
          <path d={drag.dir === 'out' ? curve(origin, drag.point) : curve(drag.point, origin)}
            stroke="#fff" stroke-dasharray="4 4" />
        {/if}
      </svg>
    </div>
    </div>
  </div>
  {#if !performing}
    <h4>Patch cables</h4>
    <div class="signal-key">
      {#each Object.entries(signalColors) as [name, color]}
        <span style:border-color={color}>{name}</span>
      {/each}
    </div>
  {/if}
  <div class="modular-cables">
    {#each graph.cables as c, i (`${c.to}/${c.input}`)}
      <div class="modular-cable" style:border-color={signalColors[signalKinds[i]]}>
        <small>{signalKinds[i]}</small>
        <code>{c.from}.{c.port} → {c.to}.{c.input}</code>
        {#if signalKinds[i] === 'Audio' && !MODULAR_TYPES[nodes.find(n => n.id === c.from).type].global}
          <select aria-label="Insert before {c.to} {c.input}" disabled={nodes.length >= 32}
            onchange={e => insertEffect(c, e.currentTarget)}>
            <option value="">Insert…</option>
            {#each insertTypes as type}<option value={type}>{MODULAR_TYPES[type].label}</option>{/each}
          </select>
        {/if}
        <button onclick={() => disconnect(c.to, c.input)}
          aria-label="Disconnect {c.to} input {c.input}">×</button>
      </div>
    {/each}
  </div>
  <h4>{performing ? 'Performance' : 'Macros'}</h4>
  {#if performing && !activeMacros.size}
    <p>No macros connected. Choose a factory preset and add performance macros, or connect a Macro CV in Full rack.</p>
  {/if}
  <div class="macros">
    {#each Array(MODULAR_MACROS) as _, i}
      {@const label = graph.macroNames[i] || 'Macro ' + (i + 1)}
      {#if !performing || activeMacros.has(i + 1)}
      <div class="macro-control">
        {#if performing}
          <strong>{label}</strong>
        {:else}
        <input type="text" aria-label="Macro {i + 1} name" placeholder="Macro {i + 1}" value={graph.macroNames[i]}
          onchange={(e) => commit({ ...graph, macroNames: graph.macroNames.with(i, e.currentTarget.value.trim()) })} />
        {/if}
        <div class="param-controls">
          <input type="range" aria-label={label} min="0" max="1" step="0.01" value={graph.macros[i]}
            oninput={(e) => setMacro(i, e.currentTarget.value)} />
          {@render numericValue(label, graph.macros[i], 0, 1, 0.01, false, (value) => setMacro(i, value))}
        </div>
      </div>
      {/if}
    {/each}
  </div>
  {#if menu}
    <div class="context-actions" role="menu" tabindex="-1" data-modular-menu aria-label={menu.id ? 'Module actions' : 'Add module at cursor'}
      style:left={menu.left + 'px'} style:top={menu.top + 'px'} bind:this={menuElement} onkeydown={menuKey}>
      {#if menu.id}
        {@const card = cards.find(c => c.node.id === menu.id)}
        <button role="menuitem" disabled={nodes.length >= 32} onclick={() => duplicate(card, menu.position)}>Duplicate module</button>
        <button role="menuitem" disabled={card.node.type === 'output' && outputCount === 1} onclick={() => remove(card.node.id)}>Remove module</button>
      {:else}
        <input type="search" class="menu-search" placeholder="Search modules" aria-label="Search modules"
          autocomplete="off" spellcheck="false" bind:value={menuQuery} />
        {#each menuResults as { type, def }, i (type)}
          {#if !menuQuery && def.category !== menuResults[i - 1]?.def.category}
            <span class="menu-group" role="presentation">{def.category}</span>
          {/if}
          <button role="menuitem" disabled={nodes.length >= 32} onclick={() => add(type, menu.position)}>{def.label}</button>
        {:else}
          <span class="menu-empty muted" role="presentation">No module matches “{menuQuery}”.</span>
        {/each}
      {/if}
    </div>
  {/if}
</section>

<style>
  .signal-key { display:flex; flex-wrap:wrap; gap:1rem; margin-bottom:0.5rem }
  .signal-key span { font-size:0.8rem; border-bottom:3px solid }
  .modular-cable small { font-size:0.7rem }
  .sample-load input { display:block; width:100% }
  .envelope { width:100%; background:#122233; color:#62daca; cursor:crosshair; touch-action:none }
  .point-controls { display:flex; justify-content:space-between }
  .point-controls label { display:grid; text-align:center; font-size:0.7rem }
  .point-controls input { writing-mode:vertical-lr; direction:rtl; height:55px; width:16px; margin:0 }
  .performing .rack-scroll, .performing .modular-cables, .performing .edit-only,
  .performing .zoom-controls, .performing .hint { display:none }
  .performing .macro-control { flex:1 1 14rem; padding:1rem; border:1px solid var(--line,#667); border-radius:10px; font-size:1rem }
  .performing .macro-control input[type=range] { height:2.5rem; flex:1; min-width:4rem }
  .bank { margin:0.6rem 0; border:1px solid var(--border, #748198); border-radius:8px; padding:0.6rem }
  .bank-tools,.bank-row { display:flex; gap:0.4rem; align-items:center; flex-wrap:wrap }
  .bank-tools { margin-bottom:0.5rem }
  .bank-list { overflow:auto; max-height: min(42vh, 440px); overscroll-behavior:contain }
  .bank-row { padding:5px; border-bottom:1px solid #8899aa4d }
  .bank-row.chosen { background:#26ae9d30; box-shadow:inset 3px 0 #26ae9d }
  .bank-name { flex:1 1 15rem; height:auto; white-space:normal; text-align:left; background:transparent; color:inherit; border:0 }
  .bank-name small { margin-left:0.6rem; opacity:0.85 }
  .bank-name span { display:block; margin-top:0.15rem; font-size:0.8rem; opacity:0.8 }
  .modular-toolbar,.modular-cables,.macros { display:flex; align-items:center; flex-wrap:wrap; gap:0.6rem }
  .modular-toolbar label { display:grid; gap:0.3rem }
  .modular-toolbar [data-preset-picker] { max-width:min(28rem, 75vw) }
  .modular-toolbar .signal-toggle { display:flex; align-items:center }
  .zoom-controls { display:flex; gap:2px; margin-left:auto }
  .zoom-controls button { min-width:2rem; padding:4px 8px }
  .zoom-level { min-width:3.6rem; font-variant-numeric:tabular-nums }
  .context-actions { position:fixed; z-index:20; display:grid; min-width:185px; max-height:calc(100dvh - 8px);
    overflow:auto; padding:4px; background:var(--panel-2); border:1px solid var(--line); border-radius:8px; box-shadow:0 5px 20px #0008 }
  .context-actions button { text-align:left; border-color:transparent; padding:5px 8px }
  .context-actions button:hover,.context-actions button:focus-visible { background:var(--panel) }
  .menu-search { margin:0 0 4px; padding:5px 8px; min-width:0 }
  .menu-group { padding:6px 8px 2px; font-size:0.72rem; text-transform:uppercase; letter-spacing:0.04em; color:var(--muted) }
  .menu-empty { padding:5px 8px; font-size:0.8rem }
  .selection { min-height:1.2em; margin:0 0 0.4rem; font-size:0.8rem }
  .rack-scroll { overflow:auto; max-height:70vh; min-height:250px; border:1px solid var(--line,#555); border-radius:8px }
  .rack-zoom { overflow:clip }
  .modular-rack { position:relative; transform-origin:0 0; isolation:isolate; cursor:grab; background-image:radial-gradient(#46505e 1px,transparent 1px); background-size:18px 18px }
  .modular-rack.panning { cursor:grabbing; user-select:none }
  .modular-module { position:absolute; cursor:auto; z-index:1; width:var(--card-width); box-sizing:border-box; border:1px solid var(--line,#555); border-radius:8px; background:var(--panel,#202631); box-shadow:0 3px 14px #0005; padding:0 0.7rem 0.65rem }
  .modular-module.foreground { z-index:2 }
  .modular-module header { display:flex; align-items:center; margin:0 -0.7rem 0.4rem; border-bottom:1px solid var(--line,#555) }
  .module-handle { flex:1; min-width:0; padding:0.5rem 0.6rem; text-align:left; font-weight:bold; border:0; background:transparent; cursor:grab; touch-action:none; user-select:none }
  .module-handle:active { cursor:grabbing }
  .node-action { flex:none; display:grid; place-items:center; width:24px; height:24px; margin-right:0.25rem; padding:0; color:var(--muted) }
  .node-action:hover { color:inherit }
  .parameter-row { display:grid; grid-template-columns:22px minmax(0,1fr); align-items:center; margin-left:-0.7rem }
  .jack.parameter { width:22px; min-height:28px; }
  .modular-param.driven { opacity:0.45 }
  .modular-module small,.modular-cable code { overflow-wrap:anywhere }
  .modular-param { display:grid; gap:0.15rem; margin:0.25rem 0; min-width:0 }
  .param-controls { display:flex; align-items:center; gap:0.3rem; min-width:0 }
  .param-controls input[type="range"] { flex:1; min-width:0; width:100%; margin:0 }
  .param-choice { box-sizing:border-box; width:100%; min-width:0; max-width:100%; text-overflow:ellipsis }
  .param-number { box-sizing:border-box; width:5.4rem; min-width:0; font-variant-numeric:tabular-nums }
  .jacks { display:grid; grid-template-columns:1fr 1fr; gap:2px; margin:0 -0.7rem; padding-top:0.45rem }
  .jack-column { display:grid; min-width:0; gap:2px; align-content:start }
  .jack { display:flex; align-items:center; gap:0.35rem; min-height:25px; touch-action:none; padding:2px 5px; border:0; background:transparent; font-size:0.76rem }
  .jack.in { justify-content:flex-start; color:#71c7ff }
  .jack.out { justify-content:flex-end; color:#ffb547; cursor:grab }
  .socket { display:inline-block; flex:none; width:0.65rem; height:0.65rem; border:1px solid currentColor; border-radius:50%; background:var(--panel,#202631) }
  .jack.patched .socket,.jack[aria-pressed=true] .socket { background:currentColor }
  .jack[aria-pressed=true] .socket { outline:2px solid currentColor; outline-offset:2px }
  .wires { position:absolute; z-index:3; inset:0; width:100%; height:100%; pointer-events:none; overflow:visible; opacity:0.72 }
  .wires path { fill:none; stroke-width:2 }
  .wires .signal-glow { stroke-linecap:round }
  .wires .signal-flow { stroke:#fff }
  .modular-cable { display:flex; align-items:center; gap:0.4rem; border:1px solid; border-radius:6px; padding:0.15rem 0.35rem }
  .macro-control { display:grid; gap:0.35rem; width:11rem; font-size:0.8rem }
  .macro-control > input { box-sizing:border-box; width:100%; min-width:0 }
  .scope-panel { width:min(100%, 320px); margin:0.5rem 0; }
  .scope-panel svg { display:block; width:100%; background:var(--panel, #172033); color:#71c7ff; }
  .modal-editor { margin:0.6rem 0; padding:0.7rem; border:1px solid var(--border, #34405a); overflow-x:auto; }
  .modal-editor h4 { margin:0 0 0.5rem; }
  .modal-editor table { border-spacing:0.35rem; text-align:left; }
  .modal-editor input { width:6rem; }
  .modal-actions { display:flex; flex-wrap:wrap; gap:0.4rem; }
  .resonance-button { margin:0.25rem 0; }
  .grid-length { display:flex; gap:0.35rem; align-items:center; margin-top:0.25rem }
  .grid-length input { width:4rem }
  .grid-scroll { overflow-x:auto; max-width:100%; }
  .beat-grid { width:100%; border-spacing:0.1rem; margin:0.35rem 0; font-size:0.7rem; text-align:center }
  .beat-grid th, .beat-grid td { padding:0; }
  .beat-grid th:first-child { position:sticky; left:0; background:var(--panel, #172033); }
  .beat-grid button { box-sizing:border-box; width:100%; min-width:1.05rem; height:1.15rem; padding:0; border-radius:0.2rem }
  .beat-grid button.enabled { background:var(--accent, #71c7ff); border-color:var(--accent, #71c7ff) }
  h4 { margin:0.8rem 0 0.5rem }
</style>
