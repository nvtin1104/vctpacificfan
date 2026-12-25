// Pulls every VALORANT weapon skin plus related collection icons from valorant-api.com into src/data/games/.
//   pnpm sync:skins            refresh data, analyse only images that are new
//   pnpm sync:skins --recrop   recompute the crop points of every image
// Nothing is written unless every request succeeds.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const API = 'https://valorant-api.com/v1/';
const OUT = path.resolve('src/data/games');
const LANGS = { vi: 'vi-VN', en: 'en-US', ko: 'ko-KR', ja: 'ja-JP' };
// The default skins and the "random favourite" entries are not real answers.
const NON_SKIN_THEMES = new Set(['5a629df4-4765-0214-bd40-fbb96542941f', '0d7a5bfb-4850-098e-1821-d989bbfd58a8']);
const recrop = process.argv.includes('--recrop');

async function get(url, as = 'json') {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return as === 'json' ? (await res.json()).data : Buffer.from(await res.arrayBuffer());
    } catch (error) {
      if (attempt === 4) throw new Error(`${url}: ${error.message}`);
      await new Promise(r => setTimeout(r, attempt * 1500));
    }
  }
}
const all = p => get(`${API}${p}?language=all`);
const readJson = (file, fallback) => (existsSync(path.join(OUT, file)) ? JSON.parse(readFileSync(path.join(OUT, file), 'utf8')) : fallback);
const clean = s => String(s ?? '').replace(/\s+/g, ' ').replaceAll('—', '-').trim();
const names = field => Object.fromEntries(Object.entries(LANGS).map(([k, code]) => [k, clean(field[code] || field['en-US'])]));
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const norm = s => clean(s).toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim();

/** Up to four [x, y] centres (0-1) where a window of ~1/5 of the width is well covered and has the most detail. */
async function cropPoints(uuid) {
  const png = await get(`https://media.valorant-api.com/weaponskinchromas/${uuid}/fullrender.png`, 'buffer');
  const { data, info } = await sharp(png).resize({ width: 200 }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const half = 18;
  // Thin melee weapons never fill a window, so the coverage they need drops until something qualifies.
  let found = [];
  for (const min of [0.3, 0.15, 0.04]) if (!found.length) found = scan(min);
  function scan(minCover) {
    const found = [];
    for (let cy = 0; cy < h; cy += 4) {
      for (let cx = half; cx < w - half; cx += 4) {
        let covered = 0, sum = 0, sq = 0, n = 0;
        for (let y = cy - half; y < cy + half; y += 2) {
          for (let x = cx - half; x < cx + half; x += 2) {
            n++;
            if (y < 0 || y >= h) continue;
            const i = (y * w + x) * 4;
            if (data[i + 3] < 128) continue;
            covered++;
            const l = 0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2];
            sum += l;
            sq += l * l;
          }
        }
        if (covered / n < minCover) continue;
        const dev = Math.sqrt(Math.max(0, sq / covered - (sum / covered) ** 2));
        found.push({ x: cx / w, y: cy / h, score: (dev + 6) * Math.min(1, covered / n / 0.6) });
      }
    }
    return found;
  }
  found.sort((a, b) => b.score - a.score);
  const picked = [];
  for (const p of found) {
    if (picked.length === 4 || p.score < found[0].score * 0.45) break;
    if (picked.every(q => Math.abs(q.x - p.x) > 0.17)) picked.push(p);
  }
  return { ratio: +(w / h).toFixed(3), crops: picked.map(p => [+p.x.toFixed(3), +p.y.toFixed(3)]) };
}

const [weapons, tiers, themes, buddies, sprays, cards, version] = await Promise.all([
  all('weapons'), all('contenttiers'), all('themes'), all('buddies'), all('sprays'), all('playercards'), get(`${API}version`),
]);

const TIER_ORDER = ['Select', 'Deluxe', 'Premium', 'Exclusive', 'Ultra'];
const tierId = new Map(tiers.map(t => [t.uuid, t.devName.toLowerCase()]));
const previous = new Map((readJson('skins.json', { skins: [] }).skins).map(s => [s.id, s]));

const skins = [];
for (const weapon of weapons) {
  const w = slug(weapon.displayName['en-US']);
  for (const s of weapon.skins) {
    if (NON_SKIN_THEMES.has(s.themeUuid)) continue;
    const fx = [...new Set(s.levels.map(l => l.levelItem?.split('::')[1]).filter(Boolean))].sort();
    skins.push({
      id: s.uuid,
      name: names(s.displayName),
      weapon: w,
      tier: tierId.get(s.contentTierUuid) ?? null,
      collection: s.themeUuid,
      levels: s.levels.length,
      fx,
      chromas: s.chromas.map(c => c.uuid),
      video: s.levels.some(l => l.streamedVideo),
    });
  }
}

let done = 0;
const queue = skins.filter(s => {
  const old = previous.get(s.id);
  if (recrop || !old?.crops?.length || old.chromas[0] !== s.chromas[0]) return true;
  Object.assign(s, { ratio: old.ratio, crops: old.crops });
  return false;
});
console.log(`${skins.length} skins, ${queue.length} images to analyse`);
await Promise.all(Array.from({ length: 12 }, async () => {
  for (let s; (s = queue.pop()); ) {
    Object.assign(s, await cropPoints(s.chromas[0]));
    if (++done % 200 === 0) console.log(`  ${done} images`);
  }
}));

// Buddies, sprays and cards carry no usable collection id, so they are matched on the English name:
// "<Collection> Buddy". The longest collection name wins, so "Prime//2.0 Card" never lands in "Prime".
const used = new Set(skins.map(s => s.collection));
// A collection re-released later (Reaver, Prime, RGX 11z Pro) is a new theme with the same name: one answer for players.
const byName = new Map();
const mergedInto = new Map();
for (const t of themes.filter(t => used.has(t.uuid)).sort((a, b) => a.uuid.localeCompare(b.uuid))) {
  const name = names(t.displayName);
  const key = norm(name.en);
  if (!byName.has(key)) byName.set(key, { id: t.uuid, name, icons: [] });
  mergedInto.set(t.uuid, byName.get(key).id);
}
const collections = [...byName.values()];
const byId = new Map(collections.map(c => [c.id, c]));
for (const s of skins) s.collection = mergedInto.get(s.collection);
const overrides = readJson('icon-overrides.json', { exclude: [], include: {} });
const loose = [];
const SUFFIX = /\s+(gun buddy|buddy|spray|player card|card)$/;
for (const [kind, list, file] of [
  ['buddy', buddies, () => 'displayicon'],
  ['spray', sprays, i => (i.fullTransparentIcon ? 'fulltransparenticon' : 'displayicon')],
  ['card', cards, () => 'smallart'],
]) {
  for (const item of list) {
    if (overrides.exclude.includes(item.uuid)) continue;
    const full = norm(item.displayName['en-US']);
    const base = full.replace(SUFFIX, '');
    let hit = overrides.include[item.uuid] ? byId.get(overrides.include[item.uuid]) : byName.get(base);
    if (!hit) {
      const words = base.split(' ');
      for (let n = words.length - 1; n > 0 && !hit; n--) {
        // One-word names are ordinary words too ("Prime Time Buddy"), so there only a release tag may follow.
        const release = /^(ep ?\d+|v\d+)$/.test(words.slice(n).join(' '));
        if (n > 1 || release) hit = byName.get(words.slice(0, n).join(' '));
      }
      if (hit) loose.push(`${kind} ${item.uuid} "${item.displayName['en-US']}" -> ${hit.name.en}`);
    }
    hit?.icons.push({ kind, id: item.uuid, file: file(item) });
  }
}

const weaponRows = weapons.map(w => ({ id: slug(w.displayName['en-US']), name: names(w.displayName), category: w.category.split('::')[1].toLowerCase() }));
const tierRows = tiers
  .map(t => ({ id: t.devName.toLowerCase(), name: names(t.displayName), color: `#${t.highlightColor.slice(0, 6)}`, uuid: t.uuid }))
  .sort((a, b) => TIER_ORDER.findIndex(x => x.toLowerCase() === a.id) - TIER_ORDER.findIndex(x => x.toLowerCase() === b.id));

const write = (file, value) => {
  writeFileSync(path.join(OUT, `${file}.tmp`), value);
  renameSync(path.join(OUT, `${file}.tmp`), path.join(OUT, file));
};
// One record per line keeps diffs of later syncs readable.
const rows = list => `[\n${list.map(x => `    ${JSON.stringify(x)}`).join(',\n')}\n  ]`;
write('skins.json', `{
  "version": ${JSON.stringify(version.version)},
  "asOf": ${JSON.stringify(new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10))},
  "weapons": ${rows(weaponRows)},
  "tiers": ${rows(tierRows)},
  "skins": ${rows(skins)}
}\n`);
write('collections.json', `{\n  "collections": ${rows(collections)}\n}\n`);
console.log(`version ${version.version}: ${skins.length} skins, ${collections.length} collections, ${collections.filter(c => new Set(c.icons.map(i => i.kind)).size > 1).length} with 2+ icon kinds`);
console.log(`${loose.length} loose icon matches (review, fix in icon-overrides.json):\n${loose.join('\n')}`);
