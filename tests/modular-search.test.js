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
