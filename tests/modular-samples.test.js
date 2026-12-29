import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileModularPatch } from '../src/dsp/modular.js';

test('Sampler preserves signed PCM and rejects invalid payloads and oversized banks', () => {
  const pcm = Buffer.from([0, 128, 255, 127, 0, 0]).toString('base64');
  function compile(data) {
    return compileModularPatch({ nodes: [{ id: 'in', type: 'sampler', pcm: data }, { id: 'out', type: 'output' }],
      cables: [{ from: 'in', port: 'out', to: 'out', input: 'audio' }] });
  }
  assert.deepEqual([...compile(pcm).nodes[0].samples], [-1, 32767 / 32768, 0]);
  assert.equal(compile(pcm).patch.nodes[0].pcm, pcm);
  for (const length of [2, 4, 8192, 42000]) {
    const bytes = Buffer.alloc(length);
    for (let i = 0; i < length; i++) bytes[i] = i % 256;
    const node = compile(bytes.toString('base64')).nodes[0];
    for (let i = 0; i < length; i += 2) assert.equal(node.samples[i / 2], bytes.readInt16LE(i) / 32768);
  }
  for (const value of ['AAAA', 'a!!!', 'AAAA====', 'AAABAC==', 'A'.repeat(56004)])
    assert.throws(() => compile(value), /PCM|64 KiB/);
});
