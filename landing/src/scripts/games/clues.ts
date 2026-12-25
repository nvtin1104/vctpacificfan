// What the player sees before guessing: a sound, a zoomed picture or a row of icons.
import { SOUND_STEPS, ZOOM_STEPS, iconOrder, step, type Collection, type GameData, type Skin } from './engine';
import { el, iconImage, skinImage, tr } from './shared';

/** Redraws the clue for a number of wrong guesses; `over` reveals everything. */
export type Clue = { update: (wrong: number, over: boolean) => void; destroy: () => void };

const chips = (values: string[]) => values.map(v => el('span', { class: 'chip !whitespace-normal !px-3 !py-1 text-center' }, v));
const tierName = (data: GameData, id: string) => data.tiers.find(t => t.id === id)?.name ?? id;

function categoryHint(skin: Skin, data: GameData) {
  const category = data.weapons.find(w => w.id === skin.weapon)?.category ?? '';
  return tr('hintCategory', { value: tr(`category.${category}`) });
}

export function soundClue(root: HTMLElement, skin: Skin, data: GameData): Clue {
  const [file, length] = skin.audio!;
  const audio = new Audio(`/audio/skins/${file}.mp3`);
  audio.preload = 'auto';
  let unlocked = 0;
  let frame = 0;

  const fill = el('div', { class: 'absolute inset-y-0 left-0 bg-crimson', style: 'width:0' });
  const open = el('div', { class: 'absolute inset-y-0 left-0 bg-line-strong', style: 'width:0' });
  const marks = SOUND_STEPS.slice(0, -1).map(s => el('div', { class: 'absolute inset-y-0 w-px bg-obsidian', style: `left:${(s / length) * 100}%` }));
  const button = el('button', { type: 'button', class: 'btn btn-primary min-w-32 cursor-pointer' }, tr('play'));
  const label = el('p', { class: 'text-sm text-muted' });
  const hints = el('div', { class: 'flex flex-wrap justify-center gap-2 empty:hidden' });

  const stop = () => {
    cancelAnimationFrame(frame);
    audio.pause();
    button.textContent = tr('play');
  };
  const tick = () => {
    fill.style.width = `${Math.min(100, (audio.currentTime / length) * 100)}%`;
    if (audio.currentTime >= unlocked || audio.ended) return stop();
    frame = requestAnimationFrame(tick);
  };
  // rAF pauses in background tabs; timeupdate still enforces the limit there.
  audio.addEventListener('timeupdate', () => audio.currentTime >= unlocked && !audio.paused && stop());
  audio.addEventListener('ended', stop);
  button.addEventListener('click', async () => {
    if (!audio.paused) return stop();
    audio.currentTime = 0;
    try {
      await audio.play();
      button.textContent = tr('stop');
      tick();
    } catch {
      label.textContent = tr('audioError');
    }
  });

  root.replaceChildren(
    el('div', { class: 'panel flex flex-col items-center gap-4 p-6' }, button, el('div', { class: 'relative h-3 w-full max-w-md overflow-hidden rounded-full bg-surface-3' }, open, fill, ...marks), label, hints),
  );
  return {
    update(wrong, over) {
      unlocked = over ? length : Math.min(length, step(SOUND_STEPS, wrong));
      open.style.width = `${(unlocked / length) * 100}%`;
      label.textContent = tr('unlocked', { n: unlocked });
      hints.replaceChildren(...chips([...(wrong >= 3 ? [categoryHint(skin, data)] : []), ...(wrong >= 4 ? [tr('hintTier', { value: tierName(data, skin.tier) })] : [])]));
    },
    destroy: stop,
  };
}

export function imageClue(root: HTMLElement, skin: Skin, data: GameData, cropIndex: number): Clue {
  const [cx, cy] = skin.crops[cropIndex % skin.crops.length];
  // At the last step the whole picture fits the square: this is the image width as a share of the box.
  const fit = Math.min(0.92, 0.92 * skin.ratio);
  const img = el('img', { src: skinImage(skin.chromas[0]), alt: tr('imageAlt'), draggable: 'false', class: 'pointer-events-none absolute max-w-none select-none transition-all duration-500' });
  const hints = el('div', { class: 'flex flex-wrap justify-center gap-2 empty:hidden' });
  root.replaceChildren(el('div', { class: 'flex flex-col items-center gap-4' }, el('div', { class: 'panel relative aspect-square w-full max-w-64 sm:max-w-72 overflow-hidden' }, img), hints));
  return {
    update(wrong, over) {
      const share = over ? 1 : step(ZOOM_STEPS, wrong);
      const width = share === 1 ? fit : 1 / share;
      const height = width / skin.ratio;
      // Slide from the crop point to the centre as the view widens.
      const blend = (share - ZOOM_STEPS[0]) / (1 - ZOOM_STEPS[0]);
      const x = cx + (0.5 - cx) * blend;
      const y = cy + (0.5 - cy) * blend;
      Object.assign(img.style, { width: `${width * 100}%`, left: `${(0.5 - x * width) * 100}%`, top: `${(0.5 - y * height) * 100}%` });
      hints.replaceChildren(...chips(wrong >= 4 ? [tr('hintTier', { value: tierName(data, skin.tier) })] : []));
    },
    destroy() {},
  };
}

export function iconsClue(root: HTMLElement, collection: Collection, data: GameData): Clue {
  const icons = iconOrder(collection, collection.id);
  const members = data.skins.filter(s => s.collection === collection.id);
  const tiers = [...new Set(members.map(s => s.tier))].map(t => tierName(data, t)).join(', ');
  const weapons = [...new Set(members.map(s => s.weapon))].map(id => data.weapons.find(w => w.id === id)?.name ?? id).join(', ');
  const row = el('div', { class: 'flex flex-wrap justify-center gap-3' });
  const hints = el('div', { class: 'flex flex-wrap justify-center gap-2 empty:hidden' });
  root.replaceChildren(el('div', { class: 'flex flex-col items-center gap-4' }, row, hints));
  return {
    update(wrong, over) {
      const shown = over ? icons.length : Math.min(icons.length, wrong + 1);
      while (row.children.length < shown) {
        const n = row.children.length;
        row.append(el('div', { class: 'panel grid size-24 place-items-center p-2 sm:size-28' }, el('img', { src: iconImage(icons[n]), alt: tr('iconAlt', { n: n + 1 }), draggable: 'false', class: 'max-h-full max-w-full object-contain' })));
      }
      hints.replaceChildren(...chips([...(wrong >= 3 ? [tr('hintTier', { value: tiers })] : []), ...(wrong >= 5 ? [tr('hintWeapons', { value: weapons })] : [])]));
    },
    destroy() {},
  };
}
