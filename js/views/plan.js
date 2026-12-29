// Екран «План»: один день за блоками. Тут день проходять: позначають виконане, оцінюють блоки й підсумовують день.
import * as store from '../store.js';
import { t, fmtDow } from '../i18n.js';
import { todayYmd, addDays, startOfWeek } from '../util.js';
import { icon, $ } from '../ui.js';
import { dayList, onClick } from './blocks.js';
import { mountReview } from './review.js';

let day = null; // рецензія дня; той самий елемент переходить з одного малювання в інше

export function leave() { if (day) { day.flush(); day = null; } }

export function render(el, st, ctx) {
  const d = st.planDay, today = todayYmd();
  const s = startOfWeek(d, store.settings.weekStart);
  if (day && day.date !== d) leave();
  // Поле з курсором під час вставки в нове місце втрачає фокус, тому запам'ятовуємо його
  const act = day && day.el.contains(document.activeElement) && document.activeElement.matches('textarea') ? document.activeElement : null;
  const sel = act && [act.selectionStart, act.selectionEnd];
  const { html, banner, done, total } = dayList(d);
  el.innerHTML = `<div class="plan">
    <div class="cal-bar">
      <div class="seg-nav"><button class="icon-btn" data-plgo="${addDays(d, -7)}" aria-label="${t('cal.prev')}">${icon('left')}</button><button class="icon-btn" data-plgo="${addDays(d, 7)}" aria-label="${t('cal.next')}">${icon('right')}</button></div>
      ${d === today ? '' : `<button class="btn pl-now" data-plgo="${today}" title="${t('cal.today')}" aria-label="${t('cal.today')}">${icon('today')}<span>${t('cal.today')}</span></button>`}
      <span class="grow"></span>
      <a class="btn" href="#/cal/blocks/${d}" title="${t('view.week')}" aria-label="${t('view.week')}">${icon('calendar')}<span>${t('view.week')}</span></a>
      <button class="btn pl-shift" data-bkshift="${d}">${icon('plus')}<span>${t('sh.title')}</span></button>
      <button class="btn bk-tpl" title="${t('pl.day')}" aria-label="${t('pl.day')}" data-bkday="${d}">${icon('clock')}<span>${t('pl.day')}</span></button>
      <button class="btn bk-tpl" data-bktpl title="${t('bk.template')}" aria-label="${t('bk.template')}">${icon('settings')}<span>${t('bk.template')}</span></button>
    </div>
    <div class="bk-strip">${Array.from({ length: 7 }, (_, i) => addDays(s, i)).map(x => `<button class="${x === d ? 'on' : ''} ${x === today ? 'today' : ''}" data-plgo="${x}"><span>${fmtDow(x)}</span><b>${+x.slice(8)}</b></button>`).join('')}</div>
    ${total ? `<div class="pl-prog"><span>${t('pl.done', { d: done, n: total })}</span><i><b style="width:${Math.round(done / total * 100)}%"></b></i></div>` : ''}
    ${banner}
    <div class="bk-list">${html}</div>
    <div class="pl-day"></div>
  </div>`;
  if (d <= today) {
    if (!day) day = mountReview(d, null, t('pl.sum'));
    $('.pl-day', el).appendChild(day.el);
    if (act) { act.focus({ preventScroll: true }); act.setSelectionRange(...sel); }
    day.refresh();
  } else day = null;
  el.onclick = e => {
    const g = e.target.closest('[data-plgo]');
    if (g) { e.stopPropagation(); ctx.go('#/plan/' + g.dataset.plgo, { replace: true }); return; }
    onClick(e, ctx);
  };
}
