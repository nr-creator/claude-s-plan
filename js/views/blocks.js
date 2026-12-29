// Блоки дня: тиждень або один день за шаблоном, картка дня на «Сьогодні», налаштування шаблону й окремого дня.
// Заповнений блок — звичайний запис із датою, часом і позначкою block, тому він має нотатки, синхронізується і видно в календарі.
import * as store from '../store.js';
import * as plan from '../plan.js';
import { t, fmtDow } from '../i18n.js';
import { todayYmd, addDays, startOfWeek, isoDow, timeToMin, minToTime, nowMin } from '../util.js';
import { itemsIn, itemsOn, colorOf, openKey, spaceMark } from '../cal.js';
import { plainText } from '../md.js';
import { moodHtml, hasText } from './review.js';
import { esc, icon, h, $, menu, modal, toast, isNarrow, dayLabel, fmtRange } from '../ui.js';

const TEMPLATE = 'template';
const ownDay = date => store.planRec(date);
const templateFor = date => plan.templateOn(store.planRec(TEMPLATE), date);
export const planFor = date => { const own = ownDay(date); return own ? plan.normalize(own) : templateFor(date); };

export function fmtDur(m) {
  const hr = Math.floor(m / 60), mn = m % 60;
  return [hr ? t('misc.hours', { n: hr }) : '', mn || !hr ? t('misc.min', { n: mn }) : ''].filter(Boolean).join(' ');
}
const segTime = s => fmtRange(minToTime(s.start), s.end >= 1440 ? '24:00' : minToTime(s.end));
const loadText = s => (s.rest ? t('bk.rest') + ' · ' + fmtDur(s.end - s.start) : t('bk.load', { w: fmtDur(s.work), p: fmtDur(s.pause) }));
const segName = s => s.name || (s.rest ? t('bk.rest') : '');

// ---------- зміни ----------
async function applyMoves(moves) {
  for (const m of moves) await store.updateEntry(m.e.space, m.e.id, { time: m.time, end: m.end }, { silent: true });
}
const blockEntries = () => store.entries({ all: true }).filter(e => e.block && e.date && e.time && !e.parent);

export async function saveDay(date, cfg) {
  const moves = plan.retime(blockEntries().filter(e => !e.repeat && e.date === date), planFor(date), cfg);
  await applyMoves(moves);
  await store.savePlan(date, plan.pick(cfg));
}
async function resetDay(date) {
  await applyMoves(plan.retime(blockEntries().filter(e => !e.repeat && e.date === date), planFor(date), templateFor(date)));
  await store.removePlan(date);
}
export async function saveTemplate(cfg, from) {
  const byDay = new Map();
  const moves = [];
  for (const e of blockEntries()) {
    if (e.repeat) { moves.push(...plan.retime([e], templateFor(from), cfg)); continue; }
    if (e.date < from || ownDay(e.date)) continue;
    byDay.set(e.date, [...(byDay.get(e.date) || []), e]);
  }
  for (const [d, list] of byDay) moves.push(...plan.retime(list, templateFor(d), cfg));
  await applyMoves(moves);
  await store.savePlan(TEMPLATE, plan.changeTemplate(store.planRec(TEMPLATE), cfg, from));
  return moves.length;
}
// Дія над відрізком одного дня: next/prev — поєднати із сусіднім, split — розділити, rest — відпочинок чи робота
function act(date, k, what) {
  const cfg = planFor(date), g = cfg.groups;
  const groups = what === 'next' ? plan.mergeAt(g, k) : what === 'prev' ? plan.mergeAt(g, k - 1) : what === 'split' ? plan.splitAt(g, k) : plan.patchGroup(g, k, { rest: !g[k].rest });
  return saveDay(date, { ...cfg, groups });
}

// ---------- що лежить у відрізках ----------
function fill(date, items) {
  const cfg = planFor(date), segs = plan.segments(cfg).map(s => ({ ...s, items: [] }));
  const own = !!ownDay(date), loose = [];
  for (const it of itemsOn(date, items)) {
    if (!it.e.time) continue;
    // Повторюваний блок має час із шаблону. Якщо саме цей день зсунуто, шукаємо місце за номером блоку
    const span = own && it.e.block && it.e.repeat ? plan.blockSpan(it.e, templateFor(date)) : null;
    const a = timeToMin(it.e.time), b = Math.max(a + 1, it.e.end ? timeToMin(it.e.end) : a + 60);
    const hit = segs.filter(s => (span ? s.i < span[1] && s.i + s.n > span[0] : s.start < b && s.end > a));
    hit.forEach(s => s.items.push(it));
    if (!hit.length) loose.push(it);
  }
  // Справи, що лягли у вільний проміжок перед блоком, показуємо саме там
  for (const s of segs) if (s.gap) { const g = gapOf(s); s.inGap = loose.filter(it => timeToMin(it.e.time) < g.end && (timeToMin(it.e.end) || timeToMin(it.e.time) + 60) > g.start); }
  return { cfg, segs, own, loose: loose.filter(it => !segs.some(s => s.inGap && s.inGap.includes(it))) };
}

const gapOf = s => ({ start: s.start - s.gap, end: s.start });
const chip = it => `<div class="chip-ev ${it.done ? 'done' : ''}" data-open="${esc(it.key)}" style="--c:${colorOf(it.e)}">${spaceMark(it.e)}<b>${esc(it.e.time)}</b>${esc(it.e.title || t('entry.untitled'))}</div>`;

function segHtml(date, s, opts = {}) {
  const main = s.items.find(it => it.e.block);
  const rest = s.items.filter(it => it !== main && (it.e.block || !opts.blocksOnly));
  const now = date === todayYmd() && s.start <= nowMin() && s.end > nowMin();
  const title = main ? main.e.title || segName(s) || t('entry.untitled') : segName(s);
  const passed = date < todayYmd() || (date === todayYmd() && s.start <= nowMin());
  const rv = main ? store.review(date, main.e.id) : {};
  const todos = main ? (main.e.body || '').match(/^\s*- \[[ xX]\]/gm) || [] : [];
  const note = main ? plainText(main.e.body || '', true).trim() : '';
  const g = gapOf(s);
  const gap = s.gap ? `<div class="bk-gap"><span class="bk-time">${segTime(g)}</span><div>${s.inGap.map(chip).join('') || `<span class="muted">${t('sh.free')}</span>`}</div><button class="icon-btn sm" data-bkungap="${s.k}" data-date="${date}" title="${t('sh.remove')}" aria-label="${t('sh.remove')}">${icon('x')}</button></div>` : '';
  return `${gap}<div class="bk-seg ${s.rest ? 'rest' : ''} ${main ? 'filled' : ''} ${main && main.done ? 'done' : ''} ${now ? 'now' : ''}" role="button" tabindex="0"
      data-date="${date}" data-k="${s.k}" ${main ? `data-open="${esc(main.key)}"` : ''} style="--span:${s.n};${main ? `--c:${colorOf(main.e)}` : ''}">
    <div class="bk-top"><span class="bk-time">${segTime(s)}</span><button class="icon-btn sm bk-more" data-bkmenu aria-label="${t('nav.more')}">${icon('more')}</button></div>
    <div class="bk-name">${main ? `<button class="check ${main.done ? 'on' : ''}" data-check="${esc(main.key)}" aria-label="${t('entry.done')}">${icon('check')}</button>` : ''}<span>${title ? esc(title) : `<em>${t('bk.empty')}</em>`}</span>${todos.length ? `<small class="bk-todo">${icon('todo')}${todos.filter(x => /x\]/i.test(x)).length}/${todos.length}</small>` : ''}${!opts.mood && rv.mood ? `<span class="bk-md m${rv.mood}" title="${t('rv.mood.' + rv.mood)}">${icon('mood' + rv.mood)}</span>` : ''}</div>
    ${note ? `<div class="bk-note">${esc(note.slice(0, 300))}</div>` : ''}
    ${rest.length ? `<div class="bk-items">${rest.map(chip).join('')}</div>` : ''}
    ${opts.mood && passed ? `<div class="bk-rate">${moodHtml(rv.mood, 'data-bkmood')}<button class="btn-text sm" data-bkreview>${icon('notes')}${t(hasText(rv) ? 'rv.open' : 'rv.add')}</button></div>` : ''}
  </div>`;
}

// ---------- екран «Блоки» в календарі ----------
export function blocksHtml(from, to, cursor) {
  const narrow = isNarrow(), today = todayYmd();
  let days = []; for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  if (!narrow && !store.settings.look.showWeekends) days = days.filter(d => isoDow(d) <= 5);
  const items = itemsIn(from, to);
  let strip = '';
  if (narrow) {
    const s = startOfWeek(cursor, store.settings.weekStart);
    strip = `<div class="bk-strip">${Array.from({ length: 7 }, (_, i) => addDays(s, i)).map(d => `<button class="${d === cursor ? 'on' : ''} ${d === today ? 'today' : ''}" data-bkgo="${d}"><span>${esc(fmtDow(d))}</span><b>${+d.slice(8)}</b></button>`).join('')}</div>`;
  }
  const cols = days.map(d => {
    const { cfg, segs, own, loose } = fill(d, items);
    const gear = `<button class="icon-btn sm ${own ? 'on' : ''}" data-bkday="${d}" title="${esc(t(own ? 'bk.dayOwn' : 'bk.dayEdit'))}" aria-label="${esc(t('bk.dayEdit'))}">${icon('settings')}</button>`;
    const head = narrow ? `<div class="bk-dh"><b>${own ? esc(t('bk.dayOwn')) : ''}</b>${gear}</div>`
      : `<div class="bk-dh ${d === today ? 'today' : ''}"><button class="bk-d" data-goday="${d}"><span class="tg-dow">${esc(fmtDow(d))}</span><span class="tg-num">${+d.slice(8)}</span></button>${gear}</div>`;
    return `<section class="bk-col" style="--n:${cfg.count}">${head}<div class="bk-segs">${segs.map(s => segHtml(d, s)).join('')}</div>${loose.length ? `<div class="bk-loose"><span>${t('bk.outside')}</span>${loose.map(chip).join('')}</div>` : ''}</section>`;
  }).join('');
  return `${strip}<div class="bk" style="--cols:${days.length}">${cols}</div>`;
}

// Список блоків для екрана «План»
export function dayList(d) {
  const { segs, loose } = fill(d, itemsIn(d, d));
  const main = segs.map(s => s.items.find(it => it.e.block)).filter(Boolean);
  return {
    html: segs.map(s => segHtml(d, s, { mood: true })).join('') + (loose.length ? `<div class="bk-loose"><span>${t('bk.outside')}</span>${loose.map(chip).join('')}</div>` : ''),
    done: main.filter(it => it.done).length, total: main.length,
  };
}

// Картка на «Сьогодні»
export function todayCard() {
  if (!store.settings.blocksToday) return '';
  const d = todayYmd();
  const { segs } = fill(d, itemsIn(d, d));
  return `<section class="bk-today card"><div class="card-h"><h3>${t('bk.today')}</h3><span><a class="btn-text sm" href="#/plan/${d}">${t('pl.open')}</a><button class="icon-btn sm" data-bktpl title="${t('bk.template')}" aria-label="${t('bk.template')}">${icon('settings')}</button></span></div>
    <div class="bk-list">${segs.map(s => segHtml(d, s, { blocksOnly: true })).join('')}</div></section>`;
}

let creating = false;
async function openSeg(date, k, ctx, mood) {
  if (creating) return; creating = true;
  try {
    const s = plan.segments(planFor(date))[k];
    const e = await store.createEntry({ title: mood ? segName(s) : '', date, time: minToTime(s.start), end: plan.endTime(s.end), block: true });
    // Оцінити можна й незаповнений блок, наприклад відпочинок: тоді запис з'являється без відкриття панелі
    if (mood) await store.saveReview(date, e.id, { mood });
    else ctx.open(openKey(e), { isNew: true, focus: 'title' });
  } finally { creating = false; }
}

// Повертає true, якщо клік оброблено тут
export function onClick(e, ctx) {
  const hit = s => e.target.closest(s);
  const stop = () => { e.stopPropagation(); return true; };
  const m = hit('[data-bkmenu]');
  if (m) { const s = m.closest('.bk-seg'); segMenu(m, s.dataset.date, +s.dataset.k, ctx); return stop(); }
  if (hit('[data-bktpl]')) { planEditor(null, ctx); return stop(); }
  const mb = hit('[data-bkmood] [data-mood]');
  if (mb) {
    const s = mb.closest('.bk-seg'), v = +mb.dataset.mood;
    if (!s.dataset.open) openSeg(s.dataset.date, +s.dataset.k, ctx, v);
    else { const id = s.dataset.open.split('|')[1]; store.saveReview(s.dataset.date, id, { mood: store.review(s.dataset.date, id).mood === v ? null : v }); }
    return stop();
  }
  const rv = hit('[data-bkreview]');
  if (rv && rv.closest('.bk-seg').dataset.open) { ctx.open(rv.closest('.bk-seg').dataset.open, { focus: 'review' }); return stop(); }
  const ug = hit('[data-bkungap]');
  if (ug) { const d = ug.dataset.date, c = planFor(d); saveDay(d, { ...c, groups: plan.patchGroup(c.groups, +ug.dataset.bkungap, { gap: 0 }) }); return stop(); }
  const sh = hit('[data-bkshift]'); if (sh) { shiftForm(sh.dataset.bkshift, null); return stop(); }
  const day = hit('[data-bkday]'); if (day) { planEditor(day.dataset.bkday, ctx); return stop(); }
  const go = hit('[data-bkgo]'); if (go) { ctx.go('#/cal/blocks/' + go.dataset.bkgo, { replace: true }); return stop(); }
  if (hit('[data-open], [data-check]')) return false; // відкриє оболонка
  const seg = hit('.bk-seg'); if (seg) { openSeg(seg.dataset.date, +seg.dataset.k, ctx); return stop(); }
  return false;
}

function segMenu(btn, date, k, ctx) {
  const g = planFor(date).groups;
  menu(btn, [
    { header: t('bk.onlyDay', { d: dayLabel(date, 'short') }) },
    { label: t('sh.title'), icon: 'clock', act: () => shiftForm(date, k) },
    k + 1 < g.length && { label: t('bk.mergeNext'), icon: 'down', act: () => act(date, k, 'next') },
    k > 0 && { label: t('bk.mergePrev'), icon: 'up', act: () => act(date, k, 'prev') },
    g[k].n > 1 && { label: t('bk.split'), icon: 'divider', act: () => act(date, k, 'split') },
    { label: t(g[k].rest ? 'bk.toWork' : 'bk.toRest'), icon: g[k].rest ? 'target' : 'moon', act: () => act(date, k, 'rest') },
    '-',
    { label: t('bk.dayEdit'), icon: 'calendar', act: () => planEditor(date, ctx) },
    { label: t('bk.template'), icon: 'settings', act: () => planEditor(null, ctx) },
  ], { align: 'right' });
}

// ---------- справа посеред дня: вставити й зсунути решту ----------
function shiftForm(date, k) {
  const cfg = planFor(date), segs = plan.segments(cfg);
  const now = Math.ceil(nowMin() / 15) * 15;
  let from = k != null ? segs[k].start : date === todayYmd() ? Math.min(now, 1380) : segs[0].start;
  let dur = 60, late = cfg.late;
  const body = h(`<form class="form bk-form"><label>${t('sh.what')}<input name="what" placeholder="${esc(t('sh.whatPh'))}" autocomplete="off"></label>
    <div class="bk-f4"><label>${t('sh.from')}<input type="time" name="from" step="300" value="${minToTime(from)}" required></label><label>${t('sh.to')}<input type="time" name="to" step="300" required></label></div>
    <div class="sh-dur">${[15, 30, 45, 60, 90, 120, 180].map(n => `<button type="button" class="chip" data-dur="${n}">${fmtDur(n)}</button>`).join('')}</div>
    <div class="sh-late set-row"><span>${t('sh.end')}</span><div class="seg"><button type="button" data-late="">${t('sh.cut')}</button><button type="button" data-late="1">${t('sh.keep')}</button></div></div>
    <div class="sh-out"></div>
    <div class="row-end"><button type="button" class="btn" data-cancel>${t('misc.cancel')}</button><button class="btn primary">${t('sh.do')}</button></div></form>`);
  const m = modal(t('sh.title') + ' · ' + dayLabel(date, 'short'), body);
  const f = n => $(`[name=${n}]`, body);
  let res = null;
  const draw = () => {
    f('to').value = plan.endTime(from + dur);
    body.querySelectorAll('[data-dur]').forEach(b => b.classList.toggle('on', +b.dataset.dur === dur));
    body.querySelectorAll('[data-late]').forEach(b => b.classList.toggle('on', !!b.dataset.late === late));
    res = plan.insertBusy({ ...cfg, late }, from, from + dur);
    const x = plan.metrics(res.cfg), good = x.fits && from + dur <= 1440;
    $('.btn.primary', body).disabled = !good;
    $('.sh-out', body).innerHTML = !good ? `<p class="form-msg err">${esc(t('sh.noFit'))}</p>`
      : `<p class="help">${esc(res.cfg.groups === cfg.groups ? t('sh.same') : t('sh.then'))}${x.spare < 0 ? ' ' + esc(t('bk.sumLate', { d: fmtDur(-x.spare) })) : ''}</p><ul class="sh-list">${plan.segments(res.cfg).map(s => `<li class="${s.rest ? 'rest' : ''} ${segs.some(o => o.start === s.start && o.end === s.end) ? '' : 'moved'}"><b>${segTime(s)}</b><span>${esc(nameAt(date, cfg, s))}</span></li>`).join('')}</ul>`;
  };
  draw();
  body.addEventListener('change', e => {
    if (e.target.name === 'from' && e.target.value) { from = timeToMin(e.target.value); draw(); }
    if (e.target.name === 'to' && e.target.value) { const v = timeToMin(e.target.value); dur = Math.max(5, (e.target.value === '23:59' ? 1440 : v) - from); draw(); }
  });
  body.addEventListener('click', e => {
    const d = e.target.closest('[data-dur]'); if (d) { dur = +d.dataset.dur; draw(); }
    const l = e.target.closest('[data-late]'); if (l) { late = !!l.dataset.late; draw(); }
    if (e.target.closest('[data-cancel]')) m.close();
  });
  body.onsubmit = async e => {
    e.preventDefault(); if ($('.btn.primary', body).disabled) return;
    const what = f('what').value.trim(), a = from, b = from + dur, r = res;
    m.close();
    // Поділений запис продовжується після справи: друга частина отримує ту саму назву
    const whole = r.cut == null ? null : blockEntries().find(x => !x.repeat && x.date === date && (s => s && s[0] < r.cut && s[1] > r.cut)(plan.blockSpan(x, cfg)));
    if (r.cfg.groups !== cfg.groups) await saveDay(date, r.cfg);
    if (whole) {
      const s = plan.segments(r.cfg).find(x => x.i === r.cut);
      await store.createEntry({ title: whole.title || '', subject: whole.subject, color: whole.color, date, time: minToTime(s.start), end: plan.endTime(s.end), block: true }, whole.space);
    }
    if (what) await store.createEntry({ title: what, date, time: minToTime(a), end: plan.endTime(b) });
  };
}
// Що заплановано у блоці з цим номером за поточною розкладкою
function nameAt(date, cfg, s) {
  const own = blockEntries().find(x => !x.repeat && x.date === date && (p => p && s.i >= p[0] && s.i < p[1])(plan.blockSpan(x, cfg)));
  return (own && own.title) || segName(s) || t('bk.empty');
}

// ---------- смужка блоку в панелі запису ----------
const segOf = (e, date) => {
  const cfg = e.repeat ? templateFor(date) : planFor(date);
  const span = plan.blockSpan(e, cfg);
  return span ? plan.segments(planFor(date)).find(s => span[0] >= s.i && span[0] < s.i + s.n) || null : null;
};
export function panelBar(e, date, key) {
  const s = e.block && date && segOf(e, date); if (!s) return '';
  const last = s.k === planFor(date).groups.length - 1;
  const done = e.repeat ? (e.doneDates || []).includes(date) : !!e.done;
  const b = (k, l) => `<button class="btn sm" data-bkact="${k}">${t(l)}</button>`;
  return `<div class="bk-bar"><button class="bk-done ${done ? 'on' : ''}" data-check="${esc(key)}" aria-pressed="${done}"><span class="check ${done ? 'on' : ''}">${icon('check')}</span>${t('entry.done')}</button><span>${icon('clock')}<b>${segTime(s)}</b>${esc(loadText(s))}</span>
    <div>${s.k > 0 ? b('prev', 'bk.mergePrev') : ''}${last ? '' : b('next', 'bk.mergeNext')}${s.n > 1 ? b('split', 'bk.split') : ''}</div></div>`;
}
export const panelAct = (e, date, what) => { const s = segOf(e, date); return s && act(date, s.k, what); };
// Рецензія з'являється, щойно блок почався
export const canReview = (e, date) => !!(e.block && date && e.time && (date < todayYmd() || (date === todayYmd() && timeToMin(e.time) <= nowMin())));
// Назва відрізка з шаблону: підказка в порожній назві, і вона ж стає назвою, якщо лишити поле порожнім, але додати нотатки
export const defaultTitle = (e, date) => { const s = e.block && date && segOf(e, date); return s ? segName(s) : ''; };

// ---------- налаштування шаблону (date = null) або одного дня ----------
export function planEditor(date, ctx) {
  let cfg = date ? planFor(date) : templateFor(addDays(todayYmd(), 1));
  let from = todayYmd();
  const body = h('<form class="form bk-form"></form>');
  const m = modal(date ? t('bk.dayTitle', { d: dayLabel(date) }) : t('bk.template'), body, { wide: true });
  const lens = [30, 45, 60, 75, 90, 105, 120, 135, 150, 180, 210, 240];
  const opt = (v, l, cur) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`;
  const withCur = (list, cur) => (cur && !list.includes(cur) ? [...list, cur].sort((a, b) => a - b) : list);

  function info() {
    const x = plan.metrics(cfg);
    if (!x.fits) return `<p class="form-msg err">${esc(t('bk.noFit'))}</p>`;
    const rest = plan.segments(cfg).filter(s => s.rest).reduce((a, s) => a + s.end - s.start, 0);
    const p = Math.min(cfg.pause, x.len);
    return `<p class="help">${esc(t('bk.sum', { n: cfg.count, l: fmtDur(x.len), w: fmtDur(x.len - p), p: fmtDur(p) }))} ${esc(t('bk.sumEnd', { e: x.end >= 1440 ? '24:00' : minToTime(x.end) }))}${x.spare > 0 ? ' ' + esc(t('bk.sumSpare', { d: fmtDur(x.spare) })) : x.spare < 0 ? ' ' + esc(t('bk.sumLate', { d: fmtDur(-x.spare) })) : ''}${rest ? ' ' + esc(t('bk.sumRest', { d: fmtDur(rest), p: Math.round(rest / (x.len * cfg.count) * 100) })) : ''}</p>`;
  }
  function draw() {
    const x = plan.metrics(cfg), segs = plan.segments(cfg);
    const y = body.parentElement.scrollTop;
    body.innerHTML = `
      <div class="bk-f4">
        <label>${t('bk.wake')}<input type="time" name="wake" value="${cfg.wake}" step="300" required></label>
        <label>${t('bk.sleep')}<input type="time" name="sleep" value="${cfg.sleep}" step="300" required></label>
        <label>${t('bk.count')}<select name="count">${Array.from({ length: plan.MAX_COUNT - plan.MIN_COUNT + 1 }, (_, i) => i + plan.MIN_COUNT).map(n => opt(n, String(n), cfg.count)).join('')}</select></label>
        <label>${t('bk.len')}<select name="len">${opt(0, t('bk.auto', { l: fmtDur(x.auto) }), cfg.len)}${withCur(lens, cfg.len).map(n => opt(n, fmtDur(n), cfg.len)).join('')}</select></label>
        <label>${t('bk.pause')}<select name="pause">${withCur([0, 5, 10, 15, 20, 30], cfg.pause).map(n => opt(n, fmtDur(n), cfg.pause)).join('')}</select></label>
      </div>
      ${info()}
      <div class="bk-rows">${segs.map((s, k) => `<div class="bk-between">${k ? `<button type="button" class="bk-join" data-join="${k - 1}" title="${t('bk.join')}">${icon('link')}<span>${t('bk.join')}</span></button>` : ''}<label class="${s.gap ? 'on' : ''}">${t('sh.gap')}<select data-gap="${k}">${withCur([0, 15, 30, 45, 60, 90, 120, 180], s.gap).map(n => opt(n, n ? fmtDur(n) : t('misc.no'), s.gap)).join('')}</select></label></div>
        <div class="bk-row ${s.rest ? 'rest' : ''}">
          <span class="bk-rt"><b>${segTime(s)}</b><small>${esc(loadText(s))}</small></span>
          <input data-name="${k}" value="${esc(s.name)}" placeholder="${esc(s.rest ? t('bk.rest') : t('bk.namePh'))}" aria-label="${esc(t('bk.namePh'))}">
          <button type="button" class="chip ${s.rest ? 'on' : ''}" data-rest="${k}" aria-pressed="${s.rest}">${icon('moon')}${t('bk.rest')}</button>
          ${s.n > 1 ? `<button type="button" class="chip" data-split="${k}">${t('bk.split')}</button>` : ''}
        </div>`).join('')}</div>
      ${segs.some(s => s.gap) ? `<div class="set-row"><span>${t('sh.end')}</span><div class="seg"><button type="button" class="${cfg.late ? '' : 'on'}" data-late="">${t('sh.cut')}</button><button type="button" class="${cfg.late ? 'on' : ''}" data-late="1">${t('sh.keep')}</button></div></div>` : ''}
      ${date ? '' : `<div class="set-row"><span>${t('bk.from')}<small>${esc(t('bk.fromHint'))}</small></span><div class="seg">${[[todayYmd(), 'agenda.today'], [addDays(todayYmd(), 1), 'agenda.tomorrow']].map(([v, l]) => `<button type="button" class="${from === v ? 'on' : ''}" data-from="${v}">${t(l)}</button>`).join('')}</div></div>
      <label class="set-row chk"><span>${t('bk.showToday')}</span><span class="switch"><input type="checkbox" name="show" ${store.settings.blocksToday ? 'checked' : ''}><i></i></span></label>`}
      <div class="row-end">${date ? (ownDay(date) ? `<button type="button" class="btn-text" data-reset>${t('bk.toTemplate')}</button>` : '') : `<button type="button" class="btn-text" data-default>${t('bk.default')}</button>`}<span class="grow"></span>
        <button type="button" class="btn" data-cancel>${t('misc.cancel')}</button><button class="btn primary" ${x.fits ? '' : 'disabled'}>${t('misc.save')}</button></div>`;
    body.parentElement.scrollTop = y;
  }
  draw();
  body.addEventListener('input', e => { const n = e.target.closest('[data-name]'); if (n) cfg.groups = plan.patchGroup(cfg.groups, +n.dataset.name, { name: n.value.trim() }); });
  body.addEventListener('change', e => {
    const g = e.target.closest('[data-gap]');
    if (g) { cfg = { ...cfg, groups: plan.patchGroup(cfg.groups, +g.dataset.gap, { gap: +g.value }) }; draw(); return; }
    const k = e.target.name; if (!k) return;
    if (k === 'show') { store.saveSettings({ blocksToday: e.target.checked }); ctx.rerender(); return; }
    if (k === 'wake' || k === 'sleep') { if (!e.target.value) { e.target.value = cfg[k]; return; } cfg = { ...cfg, [k]: e.target.value }; }
    else cfg = plan.normalize({ ...cfg, [k]: +e.target.value });
    draw(); const f = $(`[name=${k}]`, body); f && f.focus();
  });
  body.addEventListener('click', async e => {
    const at = k => { const b = e.target.closest(`[data-${k}]`); return b ? b.dataset[k] : null; };
    const j = at('join'), s = at('split'), r = at('rest'), f = at('from'), l = at('late');
    if (l != null) { cfg = { ...cfg, late: !!l }; draw(); return; }
    if (j != null) { cfg = { ...cfg, groups: plan.mergeAt(cfg.groups, +j) }; draw(); }
    else if (s != null) { cfg = { ...cfg, groups: plan.splitAt(cfg.groups, +s) }; draw(); }
    else if (r != null) { cfg = { ...cfg, groups: plan.patchGroup(cfg.groups, +r, { rest: !cfg.groups[+r].rest }) }; draw(); }
    else if (f != null) { from = f; draw(); }
    else if (at('default') != null) { cfg = plan.normalize(null); draw(); }
    else if (at('cancel') != null) m.close();
    else if (at('reset') != null) { await resetDay(date); m.close(); }
  });
  body.onsubmit = async e => {
    e.preventDefault();
    if (!plan.metrics(cfg).fits) return;
    if (date) await saveDay(date, cfg);
    else { const n = await saveTemplate(cfg, from); toast(n ? t('bk.savedMoved', { n }) : t('bk.saved')); }
    m.close();
  };
}
