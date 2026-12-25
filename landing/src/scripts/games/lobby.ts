// Fills today's state and the streak on the lobby cards.
import { currentStreak, dayKey, type GameId } from './engine';
import { load, todayState } from './shared';

const today = dayKey(Date.now());
for (const card of document.querySelectorAll<HTMLElement>('[data-lobby]')) {
  const saved = load(card.dataset.lobby as GameId);
  const state = todayState(card.dataset.lobby as GameId);
  const chip = card.querySelector<HTMLElement>('[data-state]')!;
  chip.textContent = chip.dataset[state] ?? '';
  chip.classList.toggle('chip-teal', state === 'won');
  chip.classList.toggle('chip-amber', state === 'started');
  const streak = currentStreak(saved.stats, today);
  const node = card.querySelector<HTMLElement>('[data-streak]')!;
  node.hidden = streak === 0;
  node.querySelector('b')!.textContent = String(streak);
}
