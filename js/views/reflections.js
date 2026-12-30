// Розділ «Рефлексії» в нотатках: усе, що написано під час проходження дня. Підсумки днів, рецензії блоків і текст у самих блоках.
// Окремої копії немає: збираємо з файлів днів (store.days) і записів блоків.
import * as store from '../store.js';
import { t } from '../i18n.js';
import { todayYmd, addDays, norm } from '../util.js';
import { openKey, colorOf } from '../cal.js';
import { plainText } from '../md.js';
import { esc, icon, dayLabel } from '../ui.js';
import { FIELDS } from './review.js';

// Запис блоку або нотатка до одного повторення блоку
export const isPlanNote = e => !!(e.block || (e.parent && (store.entry(e.space, e.parent) || {}).block));

const filled = r => !!r && (r.mood || FIELDS.some(k => r[k]));

// [{ date, id, title, key, review, text }], новіші дні вище; у межах дня підсумок перший, далі блоки за часом
export function collect() {
  const map = new Map();
  const put = (date, id, p) => { const k = date + '|' + (id || ''); map.set(k, { date, id, ...(map.get(k) || {}), ...p }); };
  const visible = new Set(store.entries().map(e => e.space + '|' + e.id));
  const info = (e, date) => ({ title: e.title, time: e.time || '', color: colorOf(e), key: visible.has(e.space + '|' + e.id) ? openKey(e, e.repeat ? date : null) : null });
  for (const d of store.days()) {
    if (filled(d)) put(d.id, null, { review: d });
    for (const k of Object.keys(d)) {
      if (!k.startsWith('r_') || !filled(d[k])) continue;
      const id = k.slice(2), e = store.findEntry(id);
      if (e && store.hiddenSpaces.has(e.space)) continue;
      put(d.id, id, { ...(e ? info(e, d.id) : { title: '', time: '', key: null }), review: d[k] });
    }
  }
  for (const e of store.entries()) {
    if (!(e.body || '').trim() || !isPlanNote(e)) continue;
    const p = e.parent ? store.entry(e.space, e.parent) : e, date = e.parent ? e.occurrence : e.date;
    if (date) put(date, p.id, { ...info(p, date), text: plainText(e.body, true).trim() });
  }
  return [...map.values()].sort((a, b) => b.date.localeCompare(a.date) || (a.id ? 1 : 0) - (b.id ? 1 : 0) || (a.time || '').localeCompare(b.time || ''));
}

export function filter(list, range, q) {
  const r = range || { k: 'all' }, today = todayYmd();
  const from = r.k === 'own' ? r.a : r.k === 'all' ? null : addDays(today, 1 - +r.k), to = r.k === 'own' ? r.b : r.k === 'all' ? null : today;
  return list.filter(x => (!from || x.date >= from) && (!to || x.date <= to)
    && (!q || norm([x.id ? x.title : t('pl.sum'), x.text, ...FIELDS.map(k => (x.review || {})[k])].filter(Boolean).join('\n')).includes(q)));
}

export function barHtml(range) {
  const r = range || { k: 'all' };
  return `<div class="rf-range"><div class="seg sm">${['all', '7', '30', 'own'].map(k => `<button class="${r.k === k ? 'on' : ''}" data-rfk="${k}">${t('rf.' + k)}</button>`).join('')}</div>
    ${r.k === 'own' ? `<label>${t('sh.from')}<input type="date" data-rfd="a" value="${esc(r.a || '')}"></label><label>${t('sh.to')}<input type="date" data-rfd="b" value="${esc(r.b || '')}"></label>` : ''}</div>`;
}

export function listHtml(list) {
  if (!list.length) return `<p class="empty-t big">${t('rf.empty')}</p>`;
  let html = '', day = null;
  for (const x of list) {
    if (x.date !== day) { html += `${day ? '</section>' : ''}<section class="rf-day"><h3><a href="#/plan/${x.date}">${esc(dayLabel(x.date))}</a></h3>`; day = x.date; }
    const r = x.review || {};
    const name = x.id ? x.title || t('entry.untitled') : t('pl.sum');
    html += `<article class="rf ${x.id ? '' : 'sum'}" ${x.key ? `data-open="${esc(x.key)}"` : x.id ? '' : `data-rfday="${x.date}"`} style="--c:${x.color || 'var(--accent)'}">
      <h4>${x.time ? `<span>${esc(x.time)}</span>` : ''}${esc(name)}${r.mood ? `<i class="bk-md m${r.mood}" title="${t('rv.mood.' + r.mood)}">${icon('mood' + r.mood)}</i>` : ''}</h4>
      ${x.text ? `<p>${esc(x.text.slice(0, 600))}</p>` : ''}
      ${FIELDS.filter(k => r[k]).map(k => `<p><b>${t('rv.' + k)}</b>${esc(r[k])}</p>`).join('')}</article>`;
  }
  return `<div class="rf-list">${html}</section></div>`;
}
