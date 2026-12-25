// Cuts short effect clips out of Riot's skin preview videos for the sound game.
//   pnpm sync:skin-audio              only skins without a clip yet
//   pnpm sync:skin-audio --limit 10   try a few first
// Needs ffmpeg on PATH. Run by hand after sync:skins; the site build only reads the committed results.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

const CLIP_SECONDS = 8;
const MIN_SECONDS = 2;
const MIN_PEAK_DB = -30;
// The upgrade that shows the effects best comes first; the plain preview is the last resort.
const PRIORITY = ['VFX', 'SoundEffects', 'Finisher', 'KillEffect', 'Animation', 'Transformation'];

const DATA = path.resolve('src/data/games');
const AUDIO = path.resolve('public/audio/skins');
const INDEX = path.join(DATA, 'audio.json');
const limitArg = process.argv.indexOf('--limit');
const limit = limitArg > 0 ? Number(process.argv[limitArg + 1]) : Infinity;

function ffmpeg(args) {
  return new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', ['-hide_banner', '-nostdin', '-y', ...args]);
    let log = '';
    const timer = setTimeout(() => child.kill(), 120_000);
    child.stderr.on('data', d => (log += d));
    child.on('error', reject);
    child.on('close', code => {
      clearTimeout(timer);
      if (code === 0) resolve(log);
      else reject(new Error(log.trim().split('\n').at(-1) || `ffmpeg exit ${code}`));
    });
  });
}

const { skins } = JSON.parse(readFileSync(path.join(DATA, 'skins.json'), 'utf8'));
const index = existsSync(INDEX) ? JSON.parse(readFileSync(INDEX, 'utf8')) : { clips: {}, skipped: {} };
const res = await fetch('https://valorant-api.com/v1/weapons');
if (!res.ok) throw new Error(`weapons: HTTP ${res.status}`);
const live = new Map((await res.json()).data.flatMap(w => w.skins).map(s => [s.uuid, s]));

const save = () => {
  const lines = o => Object.entries(o).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n');
  writeFileSync(INDEX, `{\n  "clips": {\n${lines(index.clips)}\n  },\n  "skipped": {\n${lines(index.skipped)}\n  }\n}\n`);
};

mkdirSync(AUDIO, { recursive: true });
const tmp = mkdtempSync(path.join(os.tmpdir(), 'skin-audio-'));
const queue = skins
  .filter(s => s.video && s.fx.length && !index.skipped[s.id])
  .filter(s => !(index.clips[s.id] && existsSync(path.join(AUDIO, `${index.clips[s.id].file}.mp3`))))
  .slice(0, limit);
const total = queue.length;
console.log(`${total} skins to process`);
let done = 0;

async function clip(skin) {
  const levels = live.get(skin.id)?.levels.filter(l => l.streamedVideo) ?? [];
  const rank = l => { const i = PRIORITY.indexOf(l.levelItem?.split('::')[1]); return i < 0 ? 99 : i; };
  levels.sort((a, b) => rank(a) - rank(b));
  const wav = path.join(tmp, `${skin.id}.wav`);
  let reason = 'no video';
  for (const level of levels.slice(0, 4)) {
    try {
      // Opening silence is dropped so that even the first second the player hears contains a sound.
      const log = await ffmpeg(['-i', level.streamedVideo, '-vn', '-map', '0:a:0', '-af', 'silenceremove=start_periods=1:start_threshold=-42dB,volumedetect', '-ac', '1', '-ar', '44100', '-t', String(CLIP_SECONDS), wav]);
      const peak = Number(log.match(/max_volume: (-?[\d.]+)/)?.[1] ?? -99);
      const pcm = readFileSync(wav);
      const seconds = (pcm.length - 44) / 88200;
      if (peak < MIN_PEAK_DB || seconds < MIN_SECONDS) {
        reason = `too quiet or short (${peak} dB, ${seconds.toFixed(1)} s)`;
        continue;
      }
      const file = createHash('sha256').update(`skin-clip:${skin.id}`).digest('hex').slice(0, 16);
      await ffmpeg(['-i', wav, '-af', `loudnorm=I=-18:TP=-1.5:LRA=11,afade=t=out:st=${(seconds - 0.3).toFixed(2)}:d=0.3`, '-ar', '44100', '-b:a', '64k', '-map_metadata', '-1', path.join(AUDIO, `${file}.mp3`)]);
      // Skins that share one recording get the same key, and the game accepts either as the answer.
      index.clips[skin.id] = { file, seconds: +seconds.toFixed(1), key: createHash('md5').update(pcm).digest('hex').slice(0, 10) };
      return;
    } catch (error) {
      reason = `failed: ${error.message}`.slice(0, 160);
    } finally {
      rmSync(wav, { force: true });
    }
  }
  // Network failures are retried on the next run; only a real lack of sound is remembered.
  if (!reason.startsWith('failed')) index.skipped[skin.id] = reason;
  console.log(`- ${skin.name.en}: ${reason}`);
}

await Promise.all(Array.from({ length: 12 }, async () => {
  for (let s; (s = queue.shift()); ) {
    await clip(s);
    if (++done % 25 === 0) { save(); console.log(`${done}/${total}`); }
  }
}));
save();
rmSync(tmp, { recursive: true, force: true });
const known = new Set(Object.values(index.clips).map(c => `${c.file}.mp3`));
const orphans = readdirSync(AUDIO).filter(f => !known.has(f));
console.log(`${known.size} clips, ${Object.keys(index.skipped).length} skipped${orphans.length ? `, unused files: ${orphans.join(', ')}` : ''}`);
