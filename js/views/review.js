// Оцінка й рецензія: для одного блоку або для всього дня (id = null). П'ять піктограм і три короткі поля.
// Елемент живе довше за перемальовування екрана: оновлюємо лише те, що змінилося, щоб не збити курсор і недописаний текст.
import * as store from '../store.js';
import { t } from '../i18n.js';
import { debounce } from '../util.js';
import { esc, icon, h, $, $$ } from '../ui.js';

export const FIELDS = ['liked', 'disliked', 'free'];
export const MOODS = [1, 2, 3, 4, 5];

// attrs — додаткові data-атрибути, за якими екран упізнає, чию оцінку змінюють
export const moodHtml = (mood, attrs = '') => `<div class="mood" role="group" aria-label="${t('rv.mood')}" ${attrs}>${MOODS.map(m => `<button type="button" class="mood-b m${m} ${mood === m ? 'on' : ''}" data-mood="${m}" aria-pressed="${mood === m}" title="${t('rv.mood.' + m)}" aria-label="${t('rv.mood.' + m)}">${icon('mood' + m)}</button>`).join('')}</div>`;
export const hasText = r => FIELDS.some(k => r[k]);

export function mountReview(date, id, title) {
  const el = h(`<section class="review"><div class="review-h"><b>${esc(title)}</b>${moodHtml(null)}</div>
    <div class="review-f">${FIELDS.map(k => `<label class="rv-${k}"><span>${t('rv.' + k)}</span><textarea rows="2" data-rv="${k}"></textarea></label>`).join('')}</div></section>`);
  const grow = x => { x.style.height = 'auto'; if (x.scrollHeight) x.style.height = x.scrollHeight + 2 + 'px'; };
  const save = {};
  for (const x of $$('[data-rv]', el)) {
    const k = x.dataset.rv;
    const d = debounce(() => { d.wait = false; store.saveReview(date, id, { [k]: x.value.trim() }, { silent: true }); }, 500);
    save[k] = d;
    x.addEventListener('input', () => { d.wait = true; d(); grow(x); });
    x.addEventListener('blur', () => { if (d.wait) d.flush(); });
  }
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-mood]'); if (!b) return;
    e.stopPropagation();
    const m = +b.dataset.mood;
    store.saveReview(date, id, { mood: store.review(date, id).mood === m ? null : m });
    api.refresh();
  });
  const api = {
    el, date, id,
    refresh() {
      const r = store.review(date, id);
      $$('[data-mood]', el).forEach(b => { const on = r.mood === +b.dataset.mood; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
      $$('[data-rv]', el).forEach(x => {
        if (x !== document.activeElement && !save[x.dataset.rv].wait && x.value.trim() !== (r[x.dataset.rv] || '')) x.value = r[x.dataset.rv] || '';
        grow(x);
      });
    },
    flush() { for (const d of Object.values(save)) if (d.wait) d.flush(); },
  };
  api.refresh();
  return api;
}
