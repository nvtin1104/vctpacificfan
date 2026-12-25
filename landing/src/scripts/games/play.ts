// Runs one game page: daily and practice rounds, guesses, result and sharing.
import { combobox } from './combobox';
import { iconsClue, imageClue, soundClue, type Clue } from './clues';
import {
  MAX_TRIES, answerPool, compare, currentStreak, dailyPick, dayKey, hash, isCorrect, msToNextDay, recordResult, shareText,
  type Cell, type Collection, type GameData, type GameId, type Mark, type Skin,
} from './engine';
import { el, load, loadData, save, skinImage, tr, type Saved } from './shared';

type Answer = Skin | Collection;
type Round = { mode: 'daily' | 'practice'; answer: Answer; guesses: Answer[]; state: Saved['state']; cropSeed: number };

const root = document.getElementById('game')!;
const game = root.dataset.game as GameId;
const slot = (name: string) => root.querySelector<HTMLElement>(`[data-slot="${name}"]`)!;
const max = MAX_TRIES[game];
const openedOn = dayKey(Date.now());

let data: GameData;
let pool: Answer[];
let round: Round;
let clue: Clue | undefined;

const tierOf = (id: string) => data.tiers.find(t => t.id === id);
const collectionName = (id: string) => data.collections.find(c => c.id === id)?.name ?? '';
const weaponOf = (id: string) => data.weapons.find(w => w.id === id);
const fxText = (skin: Skin) => skin.fx.map(f => tr(`fx.${f}`)).join(', ') || tr('none');
const isSkin = (x: Answer): x is Skin => 'weapon' in x;
const wrongGuesses = () => round.guesses.filter(g => !isCorrect(game, g, round.answer)).length;

function start(mode: Round['mode']) {
  const saved = load(game);
  if (mode === 'daily') {
    const answer = dailyPick(pool as { id: string }[], game, openedOn) as Answer;
    const today = saved.day === openedOn;
    const byId = new Map((game === 'icons' ? data.collections : data.skins).map(x => [x.id, x as Answer]));
    const guesses = today ? saved.guesses.map(id => byId.get(id)).filter((x): x is Answer => !!x) : [];
    round = { mode, answer, guesses, state: today ? saved.state : 'playing', cropSeed: hash(`${openedOn}|crop`) };
  } else {
    let answer: Answer;
    do answer = pool[Math.floor(Math.random() * pool.length)];
    while (pool.length > 1 && answer.id === round?.answer.id);
    round = { mode, answer, guesses: [], state: 'playing', cropSeed: Math.floor(Math.random() * 1000) };
  }
  clue?.destroy();
  clue = undefined;
  if (game === 'sound') clue = soundClue(slot('clue'), round.answer as Skin, data);
  if (game === 'image') clue = imageClue(slot('clue'), round.answer as Skin, data, round.cropSeed);
  if (game === 'icons') clue = iconsClue(slot('clue'), round.answer as Collection, data);
  for (const tab of root.querySelectorAll<HTMLElement>('[data-mode]')) tab.setAttribute('aria-pressed', String(tab.dataset.mode === mode));
  drawInput();
  draw();
}

function finish(state: 'won' | 'lost') {
  round.state = state;
  if (round.mode === 'daily') {
    const saved = load(game);
    persist(recordResult(saved.stats, state === 'won', openedOn));
  }
  // The input is gone now, so move focus to the result for keyboard and screen reader users.
  draw();
  slot('result').focus({ preventScroll: true });
  slot('result').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function persist(stats = load(game).stats) {
  if (round.mode === 'daily') save(game, { day: openedOn, guesses: round.guesses.map(g => g.id), state: round.state, stats });
}

function guess(item: Answer) {
  if (round.state !== 'playing' || round.guesses.some(g => g.id === item.id)) return;
  round.guesses.push(item);
  if (isCorrect(game, item, round.answer)) return finish('won');
  if (round.guesses.length >= max) return finish('lost');
  persist();
  draw();
}

function drawInput() {
  const exclude = () => new Set(round.guesses.map(g => g.id));
  if (game === 'icons') combobox(slot('input'), { placeholder: tr('collectionPlaceholder'), pool: pool as Collection[], exclude, onPick: guess });
  // Thumbnails would give the picture game away, so it lists names only.
  else combobox(slot('input'), { placeholder: tr('skinPlaceholder'), pool: pool as Skin[], exclude, thumb: game === 'image' ? undefined : s => skinImage(s.chromas[0]), onPick: guess });
}

const MARK_CLASS: Record<Mark, string> = {
  hit: 'bg-[#1f7a4d] text-white',
  partial: 'bg-[#8a6410] text-white',
  miss: 'bg-[#7c2529] text-white',
};

function cellText(cell: Cell, skin: Skin) {
  if (cell.col === 'weapon') return weaponOf(skin.weapon)?.name ?? '';
  if (cell.col === 'category') return tr(`category.${weaponOf(skin.weapon)?.category}`);
  if (cell.col === 'tier') return tierOf(skin.tier)?.name ?? '';
  if (cell.col === 'collection') return collectionName(skin.collection);
  if (cell.col === 'fx') return fxText(skin);
  return String(cell.col === 'variants' ? skin.chromas.length : skin.levels);
}

function cellNode(cell: Cell, skin: Skin, tag: 'td' | 'span', className: string) {
  const state = tr(cell.mark) + (cell.dir ? `, ${tr(cell.dir)}` : '');
  return el(tag, { class: `${className} ${MARK_CLASS[cell.mark]}`, title: `${tr(`cols.${cell.col}`)}: ${state}` },
    cellText(cell, skin), cell.dir && el('span', { 'aria-hidden': 'true' }, cell.dir === 'up' ? ' ▲' : ' ▼'), el('span', { class: 'sr-only' }, ` (${state})`));
}

function drawGuesses() {
  const box = slot('guesses');
  if (!round.guesses.length) return box.replaceChildren();
  const newest = [...round.guesses].reverse();
  if (game === 'classic') {
    const answer = round.answer as Skin;
    const cols = compare(answer, answer, data).map(c => c.col);
    const head = el('tr', {}, el('th', { scope: 'col', class: 'px-2 pb-1 text-left' }, 'Skin'), ...cols.map(c => el('th', { scope: 'col', class: 'px-1 pb-1' }, tr(`cols.${c}`))));
    const body = (newest as Skin[]).map(s => el('tr', {},
      el('th', { scope: 'row', class: 'w-44 rounded bg-surface-2 p-2 text-left align-middle text-xs font-semibold' }, el('img', { src: skinImage(s.chromas[0]), alt: '', class: 'mb-1 h-8 w-24 object-contain object-left' }), s.name),
      ...compare(s, answer, data).map(c => cellNode(c, s, 'td', 'rounded p-2 text-center align-middle text-xs font-semibold'))));
    return box.replaceChildren(
    // `relative` keeps the visually hidden labels inside the scroller instead of widening the page.
    el('div', { class: 'relative overflow-x-auto pb-2', tabindex: '0', role: 'region', 'aria-label': tr('guesses') },
      el('table', { class: 'w-full min-w-[52rem] table-fixed border-separate border-spacing-1' }, el('thead', { class: 'text-[0.6875rem] uppercase text-muted' }, head), el('tbody', {}, ...body))));
  }
  box.replaceChildren(el('ol', { class: 'space-y-2', 'aria-label': tr('guesses') }, ...newest.map(g => {
    const right = isCorrect(game, g, round.answer);
    // Telling which parts match turns every miss into a clue.
    const parts = isSkin(g) && isSkin(round.answer) ? compare(g, round.answer, data).filter(c => ['weapon', 'collection', 'tier'].includes(c.col)) : [];
    return el('li', { class: `flex flex-wrap items-center gap-2 rounded border-l-4 bg-surface-2 px-3 py-2 text-sm font-semibold ${right ? 'border-l-teal' : 'border-l-crimson'}` },
      el('span', { class: 'mr-auto' }, g.name, el('span', { class: 'sr-only' }, ` (${tr(right ? 'hit' : 'miss')})`)),
      ...parts.map(c => cellNode(c, g as Skin, 'span', 'rounded px-2 py-0.5 text-xs')));
  })));
}

function marks(): Mark[][] {
  return round.guesses.map(g => (game === 'classic' ? compare(g as Skin, round.answer as Skin, data).map(c => c.mark) : [isCorrect(game, g, round.answer) ? 'hit' : 'miss']));
}

async function share(button: HTMLButtonElement) {
  const text = shareText({ title: root.dataset.title!, day: openedOn, rows: marks(), won: round.state === 'won', max, url: location.origin + location.pathname });
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = tr('copied');
  } catch {
    button.textContent = tr('copyFailed');
  }
  setTimeout(() => (button.textContent = tr('share')), 2500);
}

function drawResult() {
  const box = slot('result');
  box.hidden = round.state === 'playing';
  if (box.hidden) return box.replaceChildren();
  const won = round.state === 'won';
  const answer = round.answer;
  const skins = isSkin(answer) ? [answer] : data.skins.filter(s => s.collection === answer.id);
  const library = `${root.dataset.library}?${isSkin(answer) ? `skin=${answer.id}` : `collection=${answer.id}`}`;
  const next = el('button', { type: 'button', class: 'btn btn-primary cursor-pointer' }, round.mode === 'daily' ? tr('practice') : tr('next'));
  next.addEventListener('click', () => start('practice'));
  const shareButton = el('button', { type: 'button', class: 'btn btn-ghost cursor-pointer' }, tr('share'));
  shareButton.addEventListener('click', () => share(shareButton));
  box.replaceChildren(el('div', { class: `panel border-t-2 p-5 text-center ${won ? '!border-t-teal' : '!border-t-crimson'}` },
    el('p', { class: `text-sm font-bold ${won ? 'text-teal' : 'text-muted'}` }, tr(won ? 'won' : 'lost')),
    el('p', { class: 'heading mt-1 text-2xl' }, answer.name),
    isSkin(answer) && el('p', { class: 'mt-1 text-sm text-muted' }, [weaponOf(answer.weapon)?.name, collectionName(answer.collection), tierOf(answer.tier)?.name].join(' · ')),
    el('div', { class: 'mt-4 flex flex-wrap items-center justify-center gap-4' }, ...skins.slice(0, 5).map(s => el('img', { src: skinImage(s.chromas[0]), alt: s.name, title: s.name, class: skins.length > 1 ? 'h-14 w-36 object-contain' : 'h-28 w-full max-w-sm object-contain' }))),
    el('div', { class: 'mt-5 flex flex-wrap justify-center gap-2' }, next, round.mode === 'daily' && round.guesses.length > 0 && shareButton, el('a', { href: library, class: 'btn btn-ghost' }, tr('openLibrary')))));
}

function drawStatus() {
  const { stats } = load(game);
  const rate = stats.played ? Math.round((stats.wins / stats.played) * 100) : 0;
  slot('stats').replaceChildren(...([[tr('streak'), currentStreak(stats, openedOn)], [tr('best'), stats.best], [tr('winRate'), `${rate}%`]] as const).map(([label, value]) =>
    el('div', {}, el('dt', { class: 'text-xs text-muted' }, label), el('dd', { class: 'text-lg font-bold tabular-nums' }, String(value)))));
  slot('tries').textContent = Number.isFinite(max) ? tr('triesLeft', { n: max - round.guesses.length }) : tr('triesUsed', { n: round.guesses.length });
}

function draw() {
  const playing = round.state === 'playing';
  slot('controls').hidden = !playing;
  clue?.update(wrongGuesses(), !playing);
  drawStatus();
  drawGuesses();
  drawResult();
  tick();
}

function tick() {
  const now = Date.now();
  if (dayKey(now) !== openedOn) return void (slot('countdown').textContent = tr('newDay'));
  const s = Math.floor(msToNextDay(now) / 1000);
  const time = [s / 3600, (s % 3600) / 60, s % 60].map(n => String(Math.floor(n)).padStart(2, '0')).join(':');
  slot('countdown').textContent = tr('nextDaily', { time });
}

for (const tab of root.querySelectorAll<HTMLElement>('[data-mode]')) {
  tab.addEventListener('click', () => {
    // Clicking the current tab must not throw away a practice round in progress.
    if (round && tab.dataset.mode !== round.mode) start(tab.dataset.mode as Round['mode']);
  });
}
slot('giveup').addEventListener('click', () => round?.state === 'playing' && finish('lost'));

loadData(root.dataset.src!).then(
  loaded => {
    data = loaded;
    pool = answerPool(data, game);
    slot('loading').hidden = true;
    slot('board').hidden = false;
    start('daily');
    setInterval(tick, 1000);
  },
  () => (slot('loading').textContent = tr('loadError')),
);
