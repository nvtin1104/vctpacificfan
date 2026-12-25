// Marks today's result next to each game and keeps the open game in view on phones.
import type { GameId } from './engine';
import { todayState } from './shared';

const COLOR = { open: '', started: 'bg-amber', won: 'bg-teal', lost: 'bg-crimson' };

function drawDots() {
  for (const dot of document.querySelectorAll<HTMLElement>('[data-nav-state]')) {
    const state = todayState(dot.dataset.navState as GameId);
    dot.className = `ml-auto size-2 shrink-0 rounded-full ${COLOR[state]}`;
    dot.hidden = state === 'open';
    dot.querySelector('span')!.textContent = dot.dataset[state] ?? '';
    dot.title = dot.dataset[state] ?? '';
  }
}
drawDots();
document.addEventListener('vct:game-saved', drawDots);

const bar = document.querySelector<HTMLElement>('[data-games-nav]');
const current = bar?.querySelector<HTMLElement>('[aria-current]');
if (bar && current) bar.scrollLeft = current.offsetLeft - (bar.clientWidth - current.offsetWidth) / 2;
