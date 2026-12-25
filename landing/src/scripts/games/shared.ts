// Browser helpers shared by the lobby, the games and the skin library.
import { EMPTY_STATS, dayKey, type GameData, type GameId, type IconRef, type Stats } from './engine';

const MEDIA = 'https://media.valorant-api.com';
export const skinImage = (chroma: string) => `${MEDIA}/weaponskinchromas/${chroma}/fullrender.png`;
export const swatchImage = (chroma: string) => `${MEDIA}/weaponskinchromas/${chroma}/swatch.png`;
const ICON_DIR: Record<string, string> = { buddy: 'buddies', spray: 'sprays', card: 'playercards' };
export const iconImage = ([kind, id, file]: IconRef) => `${MEDIA}/${ICON_DIR[kind]}/${id}/${file}.png`;

type Attrs = Record<string, string | number | boolean | undefined>;
/** Builds elements with textContent only, so skin names can never inject markup. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: (Node | string | null | undefined | false)[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) if (value !== undefined && value !== false) node.setAttribute(name, value === true ? '' : String(value));
  node.append(...children.filter((c): c is Node | string => !!c));
  return node;
}

type Dict = { [key: string]: string | Dict };
const dictNode = document.getElementById('games-i18n');
const dict: Dict = dictNode ? JSON.parse(dictNode.textContent ?? '{}') : {};
export function tr(key: string, vars: Record<string, string | number> = {}) {
  let node: string | Dict | undefined = dict;
  for (const part of key.split('.')) node = typeof node === 'object' ? node[part] : undefined;
  return typeof node === 'string' ? node.replace(/\{(\w+)\}/g, (m, name) => (name in vars ? String(vars[name]) : m)) : key;
}

export async function loadData(url: string): Promise<GameData> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export type Saved = { day: string; guesses: string[]; state: 'playing' | 'won' | 'lost'; stats: Stats };
const key = (game: GameId) => `vct:game:${game}`;

export function load(game: GameId): Saved {
  const blank: Saved = { day: '', guesses: [], state: 'playing', stats: EMPTY_STATS };
  try {
    const raw = JSON.parse(localStorage.getItem(key(game)) ?? 'null');
    if (!raw || !Array.isArray(raw.guesses)) return blank;
    return { ...blank, ...raw, stats: { ...EMPTY_STATS, ...raw.stats } };
  } catch {
    return blank;
  }
}

/** Where a game stands today, for the lobby cards and the navigation. */
export function todayState(game: GameId): 'open' | 'started' | 'won' | 'lost' {
  const saved = load(game);
  if (saved.day !== dayKey(Date.now())) return 'open';
  if (saved.state !== 'playing') return saved.state;
  return saved.guesses.length ? 'started' : 'open';
}

export function save(game: GameId, value: Saved) {
  try {
    localStorage.setItem(key(game), JSON.stringify(value));
  } catch {
    // Private mode or full storage: the game still works, it just is not remembered.
  }
  document.dispatchEvent(new Event('vct:game-saved'));
}
