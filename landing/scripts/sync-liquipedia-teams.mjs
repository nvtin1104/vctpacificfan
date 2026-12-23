// Sync team name + square logo into src/data/teams.json and public/images/teams/.
// Prefers VLR team icons (square) when Liquipedia lists a |vlr= id; otherwise uses
// the Liquipedia infobox image. Every logo is trimmed and normalized to 512×512 PNG.
// Usage: node scripts/sync-liquipedia-teams.mjs [--team <id>]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const API = 'https://liquipedia.net/valorant/api.php';
const HEADERS = {
  'User-Agent': 'valorant-pacific-fan/1.0 (https://vctpacific.likecactus.com)',
  'Accept-Encoding': 'gzip',
};
const TEAMS_PATH = path.resolve('src/data/teams.json');
const LOGO_DIR = path.resolve('public/images/teams');
const DELAY_MS = 2000;
const LOGO_SIZE = 512;

// Riot's Kickoff qualifier graphics for teams without VLR icons or Liquipedia pages.
const RIOT_LOGOS = {
  // https://valorantesports.com/en-US/event/117438613189942370
  godx: '1796561594190_godx-Photoroom.png',
  'm-m': '1796561458674_mnm-Photoroom.png',
  // https://valorantesports.com/en-US/event/117438608767062011/stage/117438608767455228
  lft: '1795962546950_lft_w.png',
  // https://valorantesports.com/en-US/event/117438590217346078/stage/117438606311021601
  '30-attack': '1795770265207_30ALOGOW1.png',
};

/** Fallback VLR team ids when Liquipedia infobox omits |vlr=. */
const VLR_IDS = {
  fnatic: '2593',
  'g2-esports': '11058',
  loud: '6961',
  sentinels: '2',
  '100-thieves': '120',
  envy: '427',
  yfp: '5038',
  'shopify-rebellion-black': '9353',
  nrg: '1034',
  t1: '14',
  'paper-rex': '624',
  'gen-g': '17',
  'crazy-raccoon': '277',
  'zeta-division': '5448',
  'rex-regum-qeon': '878',
  'full-sense': '4050',
  'gam-esports': '23700',
  varrel: '11229',
  'qt-dig': '18299',
  'xipto-esports': '17167',
  'sharper-esports': '623',
};

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function parseArgs(argv) {
  const idx = argv.indexOf('--team');
  return { teamId: idx !== -1 ? argv[idx + 1] : null };
}

async function fetchJson(params) {
  const url = `${API}?${new URLSearchParams({ format: 'json', ...params })}`;
  const res = await fetch(url, { headers: HEADERS });
  if (!res.ok) throw new Error(`Liquipedia API ${res.status} for ${url}`);
  return res.json();
}

async function fetchText(url) {
  const res = await fetch(url, { headers: { ...HEADERS, Accept: 'text/html' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.text();
}

/** Extract key=value fields from the first {{Infobox team ...}} block in wikitext. */
function parseInfobox(wikitext) {
  const start = wikitext.search(/\{\{\s*Infobox team\b/i);
  if (start === -1) return {};
  let depth = 0;
  let end = wikitext.length;
  for (let i = start; i < wikitext.length - 1; i++) {
    if (wikitext[i] === '{' && wikitext[i + 1] === '{') {
      depth++;
      i++;
    } else if (wikitext[i] === '}' && wikitext[i + 1] === '}') {
      depth--;
      i++;
      if (depth === 0) {
        end = i + 1;
        break;
      }
    }
  }
  const block = wikitext.slice(start, end);
  const fields = {};
  for (const line of block.split(/\r?\n/)) {
    const m = line.match(/^\s*\|\s*([a-zA-Z0-9_]+)\s*=\s*(.*)$/);
    if (!m) continue;
    const value = m[2].replace(/<!--[\s\S]*?-->/g, '').trim();
    if (value) fields[m[1].toLowerCase()] = value;
  }
  return fields;
}

async function resolveImageInfo(filename) {
  const normalized = filename.replace(/^File:/i, '').trim();
  const data = await fetchJson({
    action: 'query',
    prop: 'imageinfo',
    iiprop: 'url|mime|size',
    titles: `File:${normalized}`,
  });
  const page = Object.values(data.query?.pages ?? {})[0];
  return page?.imageinfo?.[0] ?? null;
}

/** VLR team pages expose a square icon via og:image (owcdn.net). */
async function resolveVlrLogoUrl(vlrId) {
  const html = await fetchText(`https://www.vlr.gg/team/${vlrId}/`);
  const og = html.match(/<meta\s+property="og:image"\s+content="([^"]+)"/i)?.[1];
  if (og && /owcdn\.net/i.test(og)) return og;
  const img = html.match(/<img[^>]+class="[^"]*team-header-logo[^"]*"[^>]+src="([^"]+)"/i)?.[1]
    || html.match(/src="(https:\/\/owcdn\.net\/img\/[^"]+)"[^>]*class="[^"]*team-header-logo/i)?.[1];
  return img || null;
}

/** Trim transparent padding, then fit into a transparent LOGO_SIZE square PNG. */
async function normalizeLogo(input) {
  const trimmed = await sharp(input).ensureAlpha().trim({ threshold: 5 }).toBuffer();
  return sharp(trimmed)
    .resize(LOGO_SIZE, LOGO_SIZE, {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 },
      kernel: sharp.kernel.lanczos3,
    })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

async function download(url) {
  const res = await fetch(url, { headers: HEADERS });
  if (!res.ok) throw new Error(`failed to download ${url} (${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}

async function syncTeam(team) {
  const riotLogo = RIOT_LOGOS[team.id];
  if (riotLogo) {
    return saveLogo(team, `https://static.lolesports.com/teams/${riotLogo}`, 'Riot Games');
  }
  const lpUrl = team.socials?.liquipedia;
  if (!lpUrl) {
    console.log(`- ${team.id}: skipped (no socials.liquipedia)`);
    return false;
  }
  const title = decodeURIComponent(new URL(lpUrl).pathname.replace(/^\/valorant\//, ''));
  const data = await fetchJson({
    action: 'query',
    prop: 'revisions',
    rvprop: 'content',
    rvslots: 'main',
    redirects: '1',
    titles: title,
  });
  const page = Object.values(data.query?.pages ?? {})[0];
  const wikitext = page?.revisions?.[0]?.slots?.main?.['*'] ?? '';
  if (!wikitext) throw new Error(`${team.id}: empty wikitext for "${title}"`);

  const info = parseInfobox(wikitext);
  let changed = false;

  if (info.name && info.name !== team.name) {
    console.log(`- ${team.id}: name "${team.name}" -> "${info.name}"`);
    team.name = info.name;
    changed = true;
  }

  let sourceUrl = null;
  let sourceLabel = null;

  // Prefer square VLR icons (infobox |vlr= first, then local fallback map).
  const vlrId = (info.vlr && /^\d+$/.test(info.vlr) ? info.vlr : null) || VLR_IDS[team.id] || null;
  if (vlrId) {
    try {
      sourceUrl = await resolveVlrLogoUrl(vlrId);
      if (sourceUrl) sourceLabel = `vlr:${vlrId}`;
    } catch (err) {
      console.log(`- ${team.id}: VLR lookup failed (${err.message})`);
    }
  }

  // Fall back to Liquipedia infobox art (often a wide wordmark).
  if (!sourceUrl) {
    const imageFile = info.imagedark || info.image;
    if (imageFile) {
      const imageInfo = await resolveImageInfo(imageFile);
      if (!imageInfo?.url) throw new Error(`${team.id}: could not resolve image "${imageFile}"`);
      sourceUrl = imageInfo.url;
      sourceLabel = `liquipedia:${imageFile}`;
    }
  }

  if (!sourceUrl) {
    console.log(`- ${team.id}: no image found`);
    return changed;
  }

  return saveLogo(team, sourceUrl, sourceLabel);
}

async function saveLogo(team, sourceUrl, sourceLabel) {
  const raw = await download(sourceUrl);
  const normalized = await normalizeLogo(raw);
  mkdirSync(LOGO_DIR, { recursive: true });
  const filename = `${team.id}.png`;
  writeFileSync(path.join(LOGO_DIR, filename), normalized);

  const logoPath = `/images/teams/${filename}`;
  team.logo = logoPath;
  // Always rewrite file → treat as update for logging.
  const meta = await sharp(normalized).metadata();
  console.log(`- ${team.id}: logo ${logoPath} ${meta.width}x${meta.height} from ${sourceLabel}`);
  return true;
}

async function main() {
  const { teamId } = parseArgs(process.argv.slice(2));
  const teams = JSON.parse(readFileSync(TEAMS_PATH, 'utf8'));
  const targets = teamId ? teams.filter(t => t.id === teamId) : teams;
  if (targets.length === 0) {
    console.error(`Team not found: ${teamId}`);
    process.exit(1);
  }

  let updated = 0;
  for (let i = 0; i < targets.length; i++) {
    if (i > 0) await sleep(DELAY_MS);
    if (await syncTeam(targets[i])) updated++;
  }

  writeFileSync(TEAMS_PATH, JSON.stringify(teams, null, 2) + '\n', 'utf8');
  console.log(`Done. ${updated} team(s) updated in src/data/teams.json.`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
