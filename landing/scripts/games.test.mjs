// Data and rules of the skin games.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import * as engine from '../src/scripts/games/engine.ts';

const load = f => JSON.parse(readFileSync(path.resolve('src/data/games', f), 'utf8'));
const { skins, weapons, tiers } = load('skins.json');
const { collections } = load('collections.json');
const { clips } = load('audio.json');
const LOCALES = ['vi', 'en', 'ko', 'ja'];
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

test('skins are unique, localized and reference known rows', () => {
  assert.ok(skins.length > 1300, `only ${skins.length} skins`);
  const known = { weapon: new Set(weapons.map(x => x.id)), tier: new Set(tiers.map(x => x.id)), collection: new Set(collections.map(x => x.id)) };
  assert.equal(new Set(skins.map(s => s.id)).size, skins.length);
  for (const s of skins) {
    assert.match(s.id, UUID);
    for (const [key, ids] of Object.entries(known)) assert.ok(ids.has(s[key]), `${s.name.en}: unknown ${key} ${s[key]}`);
    assert.ok(s.chromas.length >= 1 && s.levels >= 1, s.name.en);
    assert.ok(s.crops.length >= 1 && s.crops.flat().every(v => v >= 0 && v <= 1) && s.ratio > 0, `${s.name.en}: crops`);
  }
  for (const row of [...skins, ...collections, ...weapons, ...tiers]) {
    for (const l of LOCALES) assert.ok(row.name[l] && !row.name[l].includes('—'), `${row.id}: name.${l}`);
  }
});

test('names are unambiguous in the guess box', () => {
  for (const [label, list] of Object.entries({ skins, collections })) {
    for (const l of LOCALES) assert.equal(new Set(list.map(x => x.name[l])).size, list.length, `duplicate ${label} name in ${l}`);
  }
});

test('every audio clip has a file and every file is used', () => {
  const ids = new Set(skins.map(s => s.id));
  const dir = path.resolve('public/audio/skins');
  const files = new Set();
  for (const [id, clip] of Object.entries(clips)) {
    assert.ok(ids.has(id), `clip for unknown skin ${id}`);
    const file = path.join(dir, `${clip.file}.mp3`);
    assert.ok(existsSync(file) && statSync(file).size > 5000, `${id}: ${clip.file}.mp3`);
    assert.ok(clip.seconds >= 2 && clip.seconds <= 8.1, `${id}: ${clip.seconds}s`);
    files.add(`${clip.file}.mp3`);
  }
  assert.equal(files.size, Object.keys(clips).length);
  assert.deepEqual(readdirSync(dir).filter(f => !files.has(f)), []);
});

test('the daily question is stable, changes at midnight in Vietnam and barely moves when skins are added', () => {
  assert.equal(engine.dayKey(Date.UTC(2027, 0, 1, 16, 59)), '2027-01-01');
  assert.equal(engine.dayKey(Date.UTC(2027, 0, 1, 17, 0)), '2027-01-02');
  assert.equal(engine.dayNumber('2026-12-26'), 1);
  const days = Array.from({ length: 200 }, (_, i) => new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10));
  const picks = days.map(d => engine.dailyPick(skins, 'classic', d).id);
  assert.deepEqual(days.map(d => engine.dailyPick([...skins].reverse(), 'classic', d).id), picks);
  assert.ok(new Set(picks).size > 170, `only ${new Set(picks).size} different answers in 200 days`);
  const fewer = days.map(d => engine.dailyPick(skins.slice(20), 'classic', d).id);
  assert.ok(fewer.filter((id, i) => id !== picks[i]).length < 15);
});

const skin = o => ({ id: 'a', name: 'A', weapon: 'vandal', tier: 'premium', collection: 'c1', levels: 4, fx: ['sound', 'vfx'], chromas: ['1', '2'], ratio: 3, crops: [[0.5, 0.5]], ...o });

test('comparison marks exact, partial and direction', () => {
  const answer = skin({});
  const by = Object.fromEntries(engine.compare(skin({ id: 'b', weapon: 'phantom', tier: 'ultra', collection: 'c2', levels: 1, fx: ['vfx'] }), answer, { weapons, tiers }).map(c => [c.col, c]));
  assert.equal(by.weapon.mark, 'miss');
  assert.equal(by.category.mark, 'hit');
  assert.deepEqual([by.tier.mark, by.tier.dir], ['miss', 'down']);
  assert.deepEqual([by.levels.mark, by.levels.dir], ['miss', 'up']);
  assert.equal(by.fx.mark, 'partial');
  assert.equal(by.variants.mark, 'hit');
  assert.ok(engine.compare(answer, answer, { weapons, tiers }).every(c => c.mark === 'hit'));
  const bare = skin({ fx: [] });
  assert.equal(engine.compare(bare, bare, { weapons, tiers }).find(c => c.col === 'fx').mark, 'hit');
});

test('skins sharing one recording are both right in the sound game only', () => {
  const [a, b] = [skin({ audio: ['f1', 8, 'k'] }), skin({ id: 'b', audio: ['f2', 8, 'k'] })];
  assert.equal(engine.isCorrect('sound', b, a), true);
  assert.equal(engine.isCorrect('image', b, a), false);
  assert.equal(engine.isCorrect('sound', skin({ id: 'b' }), skin({})), false);
});

test('search ignores accents and finds English names', () => {
  const pool = [{ id: '1', name: 'Vandal Kẻ Đoạt Hồn', en: 'Reaver Vandal' }, { id: '2', name: 'Ghost X' }];
  assert.deepEqual(engine.search(pool, 'doat hon', new Set()).map(x => x.id), ['1']);
  assert.deepEqual(engine.search(pool, 'reaver', new Set()).map(x => x.id), ['1']);
  assert.deepEqual(engine.search(pool, 'reaver', new Set(['1'])), []);
  assert.ok(engine.search(skins.map(s => ({ id: s.id, name: s.name.ko })), '약탈자', new Set()).length > 5);
});

test('streaks need consecutive days', () => {
  let s = engine.recordResult(engine.EMPTY_STATS, true, '2027-01-01');
  s = engine.recordResult(s, true, '2027-01-02');
  assert.deepEqual([s.streak, engine.currentStreak(s, '2027-01-03'), engine.currentStreak(s, '2027-01-04')], [2, 2, 0]);
  s = engine.recordResult(s, true, '2027-01-05');
  assert.deepEqual([s.streak, s.best], [1, 2]);
  s = engine.recordResult(s, false, '2027-01-06');
  assert.deepEqual([s.streak, s.played, s.wins], [0, 4, 3]);
});

test('icon questions have two kinds and shared text hides the answer', () => {
  const pool = collections.map(c => ({ ...c, icons: c.icons.map(i => [i.kind, i.id, i.file]) })).filter(c => engine.iconKinds(c) > 1);
  assert.ok(pool.length > 150);
  for (const c of pool) {
    const order = engine.iconOrder(c, 'x');
    assert.ok(order.length >= 2 && order.length <= 6);
    assert.equal(new Set(order.map(i => i[1])).size, order.length);
  }
  const text = engine.shareText({ title: 'Sound', day: '2026-12-27', rows: [['miss'], ['hit']], won: true, max: 6, url: 'https://x/' });
  assert.equal(text, 'Sound #2 2/6\n🟥🟩\nhttps://x/');
});
