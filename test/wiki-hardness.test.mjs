import test from 'node:test';
import assert from 'node:assert/strict';
import { parseWikiHardness, parseWikiItemHardness, parseWikiHardnessBatch, compareWikiHardness, wikiInfoboxSpriteID } from '../tools/lib/wiki-hardness.mjs';

test('wiki hardness audit reads only one labelled row and requires both tools', () => {
  const row = values => `<tr><td class="td-label">Hardness</td><td>${values}</td></tr>`;
  assert.deepEqual(parseWikiHardness('99 Hits in prose' + row('<b>3 Hits</b><img src="98.png"><b>3 Hits</b> Restores after 8s')), {fist:3,pickaxe:3});
  assert.deepEqual(parseWikiHardness(row('<b>0 Hits</b> <b>0 Hits</b>')), {fist:0,pickaxe:0});
  assert.equal(parseWikiHardness(row('3 Hits')), null);
  assert.equal(parseWikiHardness(row('3 Hits 3 Hits') + row('8 Hits 6 Hits')), null);
  assert.equal(parseWikiHardness('<p>Hardness: 3 Hits, 3 Hits</p>'), null);
});

test('batched wiki rendering associates counts by ID and rejects missing or duplicate markers', () => {
  const fragment = (id, fist, pickaxe) => `<div id="hardness-audit-${id}"><table><tr><td>Hardness</td><td>${fist} Hits ${pickaxe} Hits</td></tr></table></div>`;
  const html = fragment(10,10,8) + fragment(2,3,3);
  const rows = parseWikiHardnessBatch(html,[2,10]);
  assert.deepEqual(rows.get(2), {fist:3,pickaxe:3});
  assert.deepEqual(rows.get(10), {fist:10,pickaxe:8});
  assert.throws(()=>parseWikiHardnessBatch(html,[2,10,14]), /Incomplete/);
  assert.throws(()=>parseWikiHardnessBatch(html+fragment(2,3,3),[2,10]), /Duplicate/);
});

test('wiki coverage never treats missing data or seed parent redirects as verified hits', () => {
  const item = {breakDamage:18,type:17};
  assert.equal(compareWikiHardness(item,3,3,{status:'read',fist:3,pickaxe:3}), 'match');
  assert.equal(compareWikiHardness(item,3,3,{status:'read',fist:2,pickaxe:2}), 'mismatch');
  assert.equal(compareWikiHardness(item,3,3), 'not-individually-checked');
  assert.equal(compareWikiHardness(item,3,3,{status:'unavailable'}), 'unavailable');
  assert.equal(compareWikiHardness({...item,type:19},3,3,{status:'read',fist:3,pickaxe:3}), 'seed-harvesting-separate');
});

test('duplicate catalog names need an item identity match', () => {
  const html = '<div class="gtw-item-infobox-header"><span><img src="https://cdn.growtopiawiki.com/sprites/1494.png"></span><div class="item-title colorable">ERROR!</div>';
  assert.equal(wikiInfoboxSpriteID(html), 1494);
  assert.equal(wikiInfoboxSpriteID('<img src="https://cdn.growtopiawiki.com/sprites/18.png">'), null);
  const page = {status:'read',fist:2,pickaxe:2};
  assert.equal(compareWikiHardness({id:3308,breakDamage:24},4,3,page,true), 'ambiguous-name');
  assert.equal(compareWikiHardness({id:3308,breakDamage:24},4,3,{...page,wikiItemID:1494},true), 'different-item');
  assert.equal(compareWikiHardness({id:1494,breakDamage:12},2,2,{...page,wikiItemID:1494},true), 'match');
});

test('variant pages select the requested infobox instead of the first hardness row', () => {
  const box = (id,n) => `<div class="gtw-item-infobox-header"><img src="https://cdn.growtopiawiki.com/sprites/${id}.png"><div class="item-title">Variant</div></div><table><tr><td>Hardness</td><td>${n} Hits ${n} Hits</td></tr></table>`;
  const html=box(626,7)+box(628,6);
  assert.deepEqual(parseWikiItemHardness(html,628), {hits:{fist:6,pickaxe:6},wikiItemID:628});
  assert.deepEqual(parseWikiItemHardness(html,630), {hits:null,wikiItemID:null});
  assert.deepEqual(parseWikiItemHardness(html+box(628,8),628), {hits:null,wikiItemID:null});
});
