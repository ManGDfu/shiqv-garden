import assert from 'node:assert/strict';
import {test} from 'node:test';
import {patternOffsetPercent, workAppearanceKey} from '../src/work-appearance';
import type {WorkAppearance} from '../src/work-appearance';

const work: WorkAppearance = {kind:'ceramic', recipe:{shape:'bowl', method:'wheel', palette:'white', pattern:'branch'}, variant:null, appearance:{patternOffset:0}};

test('crafting fractional offsets convert to bounded CSS percentages', () => {
  assert.equal(patternOffsetPercent({patternOffset:.15}), 15);
  assert.equal(patternOffsetPercent({patternOffset:-.075}), -7.5);
  assert.equal(patternOffsetPercent({patternOffset:10000}), 15);
  assert.equal(patternOffsetPercent({patternOffset:-10000}), -15);
  assert.equal(patternOffsetPercent({patternOffset:NaN}), 0);
  assert.equal(patternOffsetPercent({patternOffset:Infinity}), 0);
  assert.equal(patternOffsetPercent({}), 0);
  assert.equal(patternOffsetPercent(), 0);
});

test('texture identity follows saved visible layers, not unrelated save state', () => {
  const key = workAppearanceKey(work);
  assert.equal(key, workAppearanceKey({...work, appearance:{patternOffset:0, ignored:2}}));
  assert.notEqual(key, workAppearanceKey({...work, appearance:{patternOffset:.15}}));
  assert.notEqual(key, workAppearanceKey({...work, recipe:{...work.recipe, pattern:'lotus'}}));
  assert.notEqual(key, workAppearanceKey({...work, recipe:{...work.recipe, palette:'blue'}}));
  assert.notEqual(key, workAppearanceKey({...work, variant:'crackle'}));
  assert.equal(workAppearanceKey({...work, variant:'crack'}), workAppearanceKey({...work, variant:'crackle'}));
  assert.notEqual(key, workAppearanceKey(work, 128));
});
