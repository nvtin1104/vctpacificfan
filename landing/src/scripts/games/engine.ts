// Pure game rules: no DOM and no storage, so scripts/games.test.mjs can run them directly.

export type GameId = 'classic' | 'sound' | 'image' | 'icons';
export type FxGroup = 'sound' | 'vfx' | 'animation' | 'finisher' | 'banner' | 'special';
/** [kind, uuid, file name] on media.valorant-api.com. */
export type IconRef = [kind: string, id: string, file: string];
export type Skin = {
  id: string;
  name: string;
  en?: string;
  weapon: string;
  tier: string;
  collection: string;
  levels: number;
  fx: FxGroup[];
  chromas: string[];
  ratio: number;
  crops: [number, number][];
  audio?: [file: string, seconds: number, key: string];
};
export type Collection = { id: string; name: string; en?: string; icons: IconRef[] };
export type GameData = {
  version: string;
  asOf: string;
  weapons: { id: string; name: string; category: string }[];
  tiers: { id: string; name: string; color: string }[];
  collections: Collection[];
  skins: Skin[];
};

export const MAX_TRIES: Record<GameId, number> = { classic: Infinity, sound: 6, image: 6, icons: 6 };
/** Seconds of the clip unlocked after 0, 1, 2… wrong guesses. */
export const SOUND_STEPS = [1, 2, 3.5, 5, 6.5, 8];
/** Share of the picture's width that is visible after 0, 1, 2… wrong guesses. */
export const ZOOM_STEPS = [0.22, 0.3, 0.4, 0.55, 0.75, 1];
export const step = <T>(steps: T[], wrong: number) => steps[Math.min(wrong, steps.length - 1)];

// ---- Daily question -------------------------------------------------------------------------------

const DAY = 86_400_000;
const ICT = 7 * 3_600_000;
const FIRST_DAY = Date.UTC(2026, 11, 26);

/** Calendar day in Vietnam (UTC+7): the question changes at 00:00 ICT for everyone. */
export const dayKey = (now: number) => new Date(now + ICT).toISOString().slice(0, 10);
export const dayNumber = (day: string) => Math.round((Date.parse(`${day}T00:00:00Z`) - FIRST_DAY) / DAY) + 1;
export const msToNextDay = (now: number) => DAY - ((now + ICT) % DAY);

export function hash(text: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  // FNV alone barely moves the high bits for texts that differ at the end; finish with an avalanche.
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Lowest hash wins, so adding skins later only changes a day's answer if a new skin happens to win it. */
export function dailyPick<T extends { id: string }>(pool: T[], game: GameId, day: string): T {
  let best = pool[0];
  let low = Infinity;
  for (const item of pool) {
    const h = hash(`${day}|${game}|${item.id}`);
    if (h < low || (h === low && item.id < best.id)) [best, low] = [item, h];
  }
  return best;
}

export const iconKinds = (c: Collection) => new Set(c.icons.map(i => i[0])).size;

export function answerPool(data: GameData, game: GameId): (Skin | Collection)[] {
  if (game === 'icons') return data.collections.filter(c => iconKinds(c) > 1);
  if (game === 'sound') return data.skins.filter(s => s.audio);
  return data.skins;
}

/** Icons in reveal order: kinds alternate, order fixed by the seed. */
export function iconOrder(c: Collection, seed: string, max = 6): IconRef[] {
  const sorted = [...c.icons].sort((a, b) => hash(seed + a[1]) - hash(seed + b[1]));
  const byKind = [...new Set(sorted.map(i => i[0]))].map(k => sorted.filter(i => i[0] === k));
  const out: IconRef[] = [];
  for (let i = 0; out.length < Math.min(max, sorted.length); i++) for (const group of byKind) if (group[i] && out.length < max) out.push(group[i]);
  return out;
}

// ---- Guesses --------------------------------------------------------------------------------------

export type Mark = 'hit' | 'partial' | 'miss';
export type Cell = { col: 'weapon' | 'category' | 'tier' | 'collection' | 'fx' | 'variants' | 'levels'; mark: Mark; dir?: 'up' | 'down' };

/** `dir` says where the answer lies compared with the guess. */
export function compare(guess: Skin, answer: Skin, data: Pick<GameData, 'weapons' | 'tiers'>): Cell[] {
  const category = (s: Skin) => data.weapons.find(w => w.id === s.weapon)?.category;
  const tier = (s: Skin) => data.tiers.findIndex(t => t.id === s.tier);
  const ordered = (col: Cell['col'], g: number, a: number): Cell => (g === a ? { col, mark: 'hit' } : { col, mark: 'miss', dir: a > g ? 'up' : 'down' });
  const exact = (col: Cell['col'], same: boolean): Cell => ({ col, mark: same ? 'hit' : 'miss' });
  const shared = guess.fx.filter(f => answer.fx.includes(f)).length;
  const sameFx = shared === guess.fx.length && shared === answer.fx.length;
  return [
    exact('weapon', guess.weapon === answer.weapon),
    exact('category', category(guess) === category(answer)),
    ordered('tier', tier(guess), tier(answer)),
    exact('collection', guess.collection === answer.collection),
    { col: 'fx', mark: sameFx ? 'hit' : shared ? 'partial' : 'miss' },
    ordered('variants', guess.chromas.length, answer.chromas.length),
    ordered('levels', guess.levels, answer.levels),
  ];
}

/** In the sound game skins that share one recording are all correct. */
export function isCorrect(game: GameId, guess: Skin | Collection, answer: Skin | Collection) {
  if (guess.id === answer.id) return true;
  if (game !== 'sound') return false;
  const [a, b] = [(guess as Skin).audio, (answer as Skin).audio];
  return !!a && !!b && a[2] === b[2];
}

export const normalize = (text: string) =>
  text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC').toLowerCase().replaceAll('đ', 'd').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export function search<T extends { id: string; name: string; en?: string }>(pool: T[], query: string, exclude: Set<string>, max = 30): T[] {
  const words = normalize(query).split(' ').filter(Boolean);
  if (!words.length) return [];
  const hits: { item: T; score: number }[] = [];
  for (const item of pool) {
    if (exclude.has(item.id)) continue;
    const text = ` ${normalize(`${item.name} ${item.en ?? ''}`)}`;
    if (!words.every(w => text.includes(w))) continue;
    hits.push({ item, score: words.filter(w => text.includes(` ${w}`)).length });
  }
  return hits.sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name)).slice(0, max).map(h => h.item);
}

// ---- Statistics and sharing -----------------------------------------------------------------------

export type Stats = { played: number; wins: number; streak: number; best: number; lastWin: string | null };
export const EMPTY_STATS: Stats = { played: 0, wins: 0, streak: 0, best: 0, lastWin: null };
const previousDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - DAY).toISOString().slice(0, 10);

export function recordResult(stats: Stats, won: boolean, day: string): Stats {
  const streak = won ? (stats.lastWin === previousDay(day) ? stats.streak + 1 : 1) : 0;
  return { played: stats.played + 1, wins: stats.wins + (won ? 1 : 0), streak, best: Math.max(stats.best, streak), lastWin: won ? day : stats.lastWin };
}

/** A streak survives until a whole day passes without a win. */
export const currentStreak = (stats: Stats, today: string) => (stats.lastWin === today || stats.lastWin === previousDay(today) ? stats.streak : 0);

const SQUARE: Record<Mark, string> = { hit: '🟩', partial: '🟨', miss: '🟥' };

/** Only coloured squares: names never appear in the shared text. */
export function shareText({ title, day, rows, won, max, url }: { title: string; day: string; rows: Mark[][]; won: boolean; max: number; url: string }) {
  const score = `${won ? rows.length : 'X'}${Number.isFinite(max) ? `/${max}` : ''}`;
  const grid = rows.map(r => r.map(m => SQUARE[m]).join(''));
  const body = rows[0]?.length === 1 ? [grid.join('')] : grid.length > 8 ? [...grid.slice(0, 7), '…', grid.at(-1)!] : grid;
  return [`${title} #${dayNumber(day)} ${score}`, ...body, url].join('\n');
}
