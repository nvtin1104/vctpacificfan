// Skin library: search, filters and colour variants over the full data set.
import { normalize, type FxGroup, type GameData, type Skin } from './engine';
import { el, loadData, skinImage, swatchImage, tr } from './shared';

const PAGE = 48;
const root = document.getElementById('library')!;
const slot = (name: string) => root.querySelector<HTMLElement>(`[data-slot="${name}"]`)!;
const form = root.querySelector('form')!;
const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement;
const params = new URLSearchParams(location.search);
// Set when arriving from a finished game; cleared as soon as the visitor filters.
let only = { skin: params.get('skin'), collection: params.get('collection') };
let data: GameData;
let shown = PAGE;

function card(skin: Skin) {
  const tier = data.tiers.find(t => t.id === skin.tier);
  const weapon = data.weapons.find(w => w.id === skin.weapon);
  const img = el('img', { src: skinImage(skin.chromas[0]), alt: skin.name, loading: 'lazy', class: 'h-24 w-full object-contain' });
  const swatches = skin.chromas.length > 1 && el('div', { class: 'mt-3 flex flex-wrap gap-1.5' }, ...skin.chromas.map((id, i) => {
    const button = el('button', { type: 'button', 'aria-label': tr('variant', { n: i + 1 }), 'aria-pressed': String(i === 0), class: 'size-7 cursor-pointer overflow-hidden rounded border border-line-strong aria-pressed:border-white' }, el('img', { src: swatchImage(id), alt: '', loading: 'lazy', class: 'size-full object-cover' }));
    button.addEventListener('click', () => {
      img.src = skinImage(id);
      for (const b of button.parentElement!.children) b.setAttribute('aria-pressed', String(b === button));
    });
    return button;
  }));
  return el('li', { class: 'panel flex flex-col border-t-2 p-4', style: `border-top-color:${tier?.color ?? 'var(--color-line)'}` },
    img,
    el('h2', { class: 'mt-3 text-sm font-bold' }, skin.name),
    el('p', { class: 'mt-1 text-xs text-muted' }, [weapon?.name, tier?.name, tr('levelCount', { n: skin.levels })].join(' · ')),
    skin.fx.length > 0 && el('p', { class: 'mt-1 text-xs text-muted' }, skin.fx.map(f => tr(`fx.${f}`)).join(', ')),
    swatches);
}

function matches() {
  if (only.skin) return data.skins.filter(s => s.id === only.skin);
  if (only.collection) return data.skins.filter(s => s.collection === only.collection);
  const words = normalize(field('q').value).split(' ').filter(Boolean);
  const [weapon, tier, fx] = ['weapon', 'tier', 'fx'].map(n => field(n).value);
  return data.skins.filter(s => (!weapon || s.weapon === weapon) && (!tier || s.tier === tier) && (!fx || s.fx.includes(fx as FxGroup))
    && (!words.length || words.every(w => normalize(`${s.name} ${s.en ?? ''}`).includes(w))));
}

function draw() {
  const list = matches();
  slot('count').textContent = tr('count', { n: list.length });
  slot('grid').replaceChildren(...list.slice(0, shown).map(card));
  slot('empty').hidden = list.length > 0;
  slot('more').hidden = list.length <= shown;
}

form.addEventListener('submit', e => e.preventDefault());
form.addEventListener('input', () => {
  if (only.skin || only.collection) {
    only = { skin: null, collection: null };
    history.replaceState(null, '', location.pathname);
  }
  shown = PAGE;
  if (data) draw();
});
slot('more').addEventListener('click', () => {
  const from = shown;
  shown += PAGE;
  // Append only, so chosen colour variants and the scroll position stay put.
  const list = matches();
  slot('grid').append(...list.slice(from, shown).map(card));
  slot('more').hidden = list.length <= shown;
});

loadData(root.dataset.src!).then(
  loaded => {
    data = loaded;
    slot('loading').hidden = true;
    draw();
  },
  () => (slot('loading').textContent = tr('loadError')),
);
