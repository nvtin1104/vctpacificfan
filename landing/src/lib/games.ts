import audioJson from '../data/games/audio.json';
import collectionsJson from '../data/games/collections.json';
import skinsJson from '../data/games/skins.json';
import en from '../data/i18n/en.json';
import ja from '../data/i18n/ja.json';
import ko from '../data/i18n/ko.json';
import vi from '../data/i18n/vi.json';
import type { Lang, Localized } from '../i18n';
import type { FxGroup, GameData, IconRef } from '../scripts/games/engine';

/** Pages of the games area, in menu order. `skins` is the browsable library, the rest are playable. */
export const GAME_PAGES = ['classic', 'sound', 'image', 'icons', 'skins'] as const;
export const GAMES = ['classic', 'sound', 'image', 'icons'] as const;
export type GamePage = (typeof GAME_PAGES)[number];
export const gamePath = (page: GamePage) => `/games/${page}`;

type SkinRow = {
  id: string;
  name: Localized;
  weapon: string;
  tier: string;
  collection: string;
  levels: number;
  fx: string[];
  chromas: string[];
  ratio: number;
  crops: [number, number][];
};
const rows = skinsJson.skins as unknown as SkinRow[];
const clips = audioJson.clips as Record<string, { file: string; seconds: number; key: string }>;

export const skinsVersion = skinsJson.version.split('.').slice(0, 2).join('.');
export const skinsAsOf = skinsJson.asOf;
export const skinCount = rows.length;
export const collectionCount = collectionsJson.collections.length;

/** The `games.ui` strings for the browser scripts, safe to inline in a <script> tag. */
export const uiStrings = (lang: Lang) => JSON.stringify({ vi, en, ko, ja }[lang].games.ui).replace(/</g, '\\u003c');

// Riot has 16 upgrade types; players think in these six.
const FX: Record<string, FxGroup> = { SoundEffects: 'sound', VFX: 'vfx', Animation: 'animation', Finisher: 'finisher', KillBanner: 'banner' };

/** The compact payload the game pages download, in one language. English names stay searchable everywhere. */
export function gameData(lang: Lang): GameData {
  const named = (name: Localized) => ({ name: name[lang], ...(name.en !== name[lang] && { en: name.en }) });
  return {
    version: skinsVersion,
    asOf: skinsAsOf,
    weapons: skinsJson.weapons.map(w => ({ id: w.id, name: w.name[lang], category: w.category })),
    tiers: skinsJson.tiers.map(t => ({ id: t.id, name: t.name[lang], color: t.color })),
    collections: collectionsJson.collections.map(c => ({ id: c.id, ...named(c.name), icons: c.icons.map(i => [i.kind, i.id, i.file] as IconRef) })),
    skins: rows.map(s => ({
      id: s.id,
      ...named(s.name),
      weapon: s.weapon,
      tier: s.tier,
      collection: s.collection,
      levels: s.levels,
      fx: [...new Set(s.fx.map(f => FX[f] ?? 'special'))].sort(),
      chromas: s.chromas,
      ratio: s.ratio,
      crops: s.crops,
      ...(clips[s.id] && { audio: [clips[s.id].file, clips[s.id].seconds, clips[s.id].key] as [string, number, string] }),
    })),
  };
}
