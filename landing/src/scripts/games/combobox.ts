// Accessible autocomplete: type, arrow keys, Enter or click.
import { search } from './engine';
import { el, tr } from './shared';

type Item = { id: string; name: string; en?: string };

export function combobox<T extends Item>(root: HTMLElement, options: { placeholder: string; pool: T[]; exclude: () => Set<string>; thumb?: (item: T) => string; onPick: (item: T) => void }) {
  const list = el('ul', { id: 'guess-options', role: 'listbox', hidden: true, class: 'absolute inset-x-0 top-full z-30 mt-1 max-h-72 overflow-y-auto overscroll-contain rounded border border-line-strong bg-surface-2 py-1' });
  const input = el('input', {
    type: 'text', role: 'combobox', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'go',
    'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-controls': 'guess-options', 'aria-label': options.placeholder, placeholder: options.placeholder,
    class: 'w-full rounded border border-line-strong bg-surface-2 px-4 py-3 text-base text-bone placeholder:text-muted',
  });
  let results: T[] = [];
  let active = 0;

  const close = () => {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  };
  const highlight = (index: number) => {
    active = index;
    [...list.children].forEach((li, i) => li.setAttribute('aria-selected', String(i === active)));
    const current = list.children[active];
    if (!current || !results.length) return;
    input.setAttribute('aria-activedescendant', current.id);
    current.scrollIntoView({ block: 'nearest' });
  };
  const pick = (item: T) => {
    input.value = '';
    close();
    options.onPick(item);
    input.focus({ preventScroll: true });
  };
  const update = () => {
    if (!input.value.trim()) return close();
    results = search(options.pool, input.value, options.exclude());
    list.replaceChildren(
      ...(results.length
        ? results.map((item, i) => {
            const row = el(
              'li',
              { id: `guess-option-${i}`, role: 'option', class: 'flex cursor-pointer items-center gap-3 px-3 py-2 text-sm font-semibold hover:bg-surface-3 aria-selected:bg-surface-3' },
              options.thumb && el('img', { src: options.thumb(item), alt: '', loading: 'lazy', class: 'h-8 w-20 shrink-0 object-contain' }),
              el('span', { class: 'min-w-0' }, item.name, item.en && el('span', { class: 'block text-xs font-normal text-muted' }, item.en)),
            );
            // pointerdown would blur the input first; keep focus so the list is still open on click.
            row.addEventListener('pointerdown', e => e.preventDefault());
            row.addEventListener('click', () => pick(item));
            return row;
          })
        : [el('li', { class: 'px-3 py-2 text-sm text-muted' }, tr('noMatch'))]),
    );
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    list.scrollTop = 0;
    highlight(0);
  };

  input.addEventListener('input', update);
  input.addEventListener('focus', update);
  input.addEventListener('blur', close);
  input.addEventListener('keydown', event => {
    if (event.isComposing) return;
    if (event.key === 'Escape') return close();
    if (list.hidden || !results.length) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      highlight((active + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      pick(results[active]);
    }
  });
  root.replaceChildren(el('div', { class: 'relative' }, input, list));
}
