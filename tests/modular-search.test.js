import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchModularPresets } from '../src/dsp/modular.js';

test('Japanese preset searches work without preselecting a category', () => {
  const find = query => searchModularPresets(query).map(item => item.index);
  assert.equal(find('ライザー').length, 5);
  assert.equal(find('ダウンリフター').length, 5);
  assert.equal(find('オケヒ').length, 20);
  assert.deepEqual(find('ﾗｲｻﾞｰ'), find('ライザー'));
  assert.deepEqual(find('ハウス　ベース'), find('house bass'));
  assert.ok(find('ベース').length > 0);
  assert.deepEqual(find('ベース'), find('ＢＡＳＳ'));
  assert.deepEqual(find('該当しない検索語'), []);
});

test('Roles filter independently of genre and keep factory indices', () => {
  const all = searchModularPresets('');
  assert.ok(all.every(({ preset }) => preset.tags && preset.role));
  const pads = searchModularPresets('', 'Drum & Bass', '', 'Pad');
  assert.ok(pads.length);
  for (const { index } of pads) assert.equal(all[index].preset.role, 'Pad');
  assert.ok(searchModularPresets('', 'House', '', 'Bass').length);
  assert.equal(searchModularPresets('', 'Transition FX', '', 'FX').length, 30);
});
