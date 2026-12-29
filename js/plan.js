// Шаблон дня: від підйому до сну день ділиться на однакові блоки. Сусідні блоки можна поєднувати в один відрізок.
// Чистий модуль без DOM: лише обчислення. Час усередині — хвилини від півночі.
import { timeToMin, minToTime } from './util.js';

const DAY = 1440;
export const MIN_COUNT = 2, MAX_COUNT = 16;
// groups — відрізки по порядку: n — скільки блоків поєднано, rest — відпочинок, name — звична назва,
// gap — скільки хвилин вільно перед відрізком (усе після нього зсувається), cut — на скільки хвилин відрізок скорочено.
// late — що робити, коли зсунутий день не вміщається до сну: false — скоротити відпочинок у кінці, true — лишити як є
export const DEFAULT = {
  wake: '08:00', sleep: '23:00', count: 8, len: 0, pause: 15, late: false,
  groups: [{ n: 1 }, { n: 2 }, { n: 1 }, { n: 2 }, { n: 2, rest: true }],
};

const group = (n, rest, name, gap, cut) => ({ n, ...(rest ? { rest: true } : {}), ...(name ? { name } : {}), ...(gap > 0 ? { gap } : {}), ...(cut > 0 ? { cut } : {}) });

// Приводить збережене до робочого вигляду: відсутні поля беруться зі стандартного, сума groups = count
export function normalize(c) {
  const o = { ...DEFAULT, ...(c || {}) };
  const count = Math.max(MIN_COUNT, Math.min(MAX_COUNT, Math.round(+o.count) || DEFAULT.count));
  const gs = (Array.isArray(o.groups) ? o.groups : DEFAULT.groups).filter(g => g && g.n > 0).map(g => group(Math.round(g.n), g.rest, g.name, Math.round(+g.gap || 0), Math.round(+g.cut || 0)));
  return { wake: o.wake, sleep: o.sleep, count, len: +o.len || 0, pause: Math.max(0, +o.pause || 0), late: !!o.late, groups: resize(gs, count) };
}

// Інша кількість блоків: відпочинок наприкінці лишається наприкінці, міняється те, що перед ним
export function resize(groups, count) {
  const gs = groups.map(g => ({ ...g }));
  let sum = gs.reduce((a, g) => a + g.n, 0);
  const tail = () => (gs.length > 1 && gs[gs.length - 1].rest ? gs.length - 1 : gs.length);
  while (sum < count) { gs.splice(tail(), 0, group(1)); sum++; }
  while (sum > count) {
    const g = gs[tail() - 1];
    if (g.n > 1) g.n--; else gs.splice(tail() - 1, 1);
    sum--;
  }
  return gs;
}

// Довжина блоку: час від підйому до сну, поділений на кількість блоків і округлений униз до 15 хв.
// Записи живуть у межах однієї дати, тому блоки закінчуються не пізніше півночі.
function base(cfg) {
  const wake = timeToMin(cfg.wake);
  let sleep = timeToMin(cfg.sleep); if (sleep <= wake) sleep += DAY;
  const raw = (Math.min(sleep, DAY) - wake) / cfg.count;
  const step = raw >= 15 ? 15 : 5;
  const auto = Math.max(5, Math.floor(raw / step) * step);
  return { wake, sleep, auto, len: cfg.len || auto };
}
export function metrics(cfg) {
  const b = base(cfg), end = segments(cfg).at(-1).end;
  return { ...b, end, fits: end <= DAY, spare: b.sleep - end };
}

// Відрізки дня: i — номер першого блоку, n — скільки блоків, work і pause — хвилини роботи й паузи
export function segments(cfg) {
  const { wake, sleep, len } = base(cfg);
  const durs = cfg.groups.map(g => Math.max(5, g.n * len - (g.cut || 0)));
  const gaps = cfg.groups.reduce((a, g) => a + (g.gap || 0), 0);
  if (gaps && !cfg.late) {
    // Спершу зсув з'їдає вільний час перед сном, потім відпочинок у кінці дня (не менше 15 хв). Робочі блоки цілі
    let over = wake + gaps + durs.reduce((a, d) => a + d, 0) - sleep;
    for (let k = durs.length - 1; k >= 0 && over > 0 && cfg.groups[k].rest; k--) { const cut = Math.max(0, Math.min(over, durs[k] - 15)); durs[k] -= cut; over -= cut; }
  }
  let i = 0, at = wake;
  return cfg.groups.map((g, k) => {
    at += g.gap || 0;
    const s = { k, i, n: g.n, start: at, end: at + durs[k], rest: !!g.rest, name: g.name || '', gap: g.gap || 0, cut: g.cut || 0 };
    s.pause = Math.min(Math.min(cfg.pause, len) * g.n, s.end - s.start); s.work = s.end - s.start - s.pause;
    i += g.n; at = s.end; return s;
  });
}
// Межі кожного окремого блоку: [початок, кінець]
function bounds(cfg) {
  const { len } = base(cfg);
  return segments(cfg).flatMap(s => Array.from({ length: s.n }, (_, j) => [Math.min(s.start + j * len, s.end), j === s.n - 1 ? s.end : Math.min(s.start + (j + 1) * len, s.end)]));
}

// 24:00 у полі часу записати не можна, тому кінець доби — 23:59
export const endTime = m => (m >= DAY ? '23:59' : minToTime(m));
const endMin = s => (s === '23:59' ? DAY : timeToMin(s));

export function mergeAt(groups, k) {
  if (k < 0 || k + 1 >= groups.length) return groups;
  const a = groups[k], b = groups[k + 1];
  const out = [...groups.slice(0, k), group(a.n + b.n, a.rest && b.rest, a.name || b.name, a.gap, (a.cut || 0) + (b.cut || 0)), ...groups.slice(k + 2)];
  // Вільний час між поєднаними переходить за них, щоб решта дня лишилася на місці
  return b.gap && out[k + 1] ? patchGroup(out, k + 1, { gap: (out[k + 1].gap || 0) + b.gap }) : out;
}
// len — довжина блоку: скорочення відрізка дістається останнім його блокам
export function splitAt(groups, k, len) {
  const g = groups[k], cuts = Array(g.n).fill(0);
  for (let j = g.n - 1, left = g.cut || 0; j >= 0 && left > 0; j--) { cuts[j] = Math.min(left, Math.max(0, len - 5)); left -= cuts[j]; }
  return [...groups.slice(0, k), ...Array.from({ length: g.n }, (_, j) => group(1, g.rest, j ? '' : g.name, j ? 0 : g.gap, cuts[j])), ...groups.slice(k + 1)];
}
export const patchGroup = (groups, k, p) => groups.map((g, j) => { if (j !== k) return g; const x = { ...g, ...p }; return group(x.n, x.rest, x.name, x.gap, x.cut); });

// Справа посеред дня, з from до to (хвилини). Усе після неї зсувається так, щоб наступний блок почався одразу після справи.
// Межа — найближча до початку справи: блок, у якому минуло менше половини, переноситься, інакше лишається.
// Поєднаний відрізок за потреби ділиться. cut — номер блоку, з якого почалася друга частина поділеного, або null.
export function insertBusy(cfg, from, to) {
  const { len } = base(cfg), segs = segments(cfg);
  let k = segs.findIndex(s => s.end > from), cut = null, groups = cfg.groups;
  if (k < 0) return { cfg, cut };
  const s = segs[k];
  let start = s.start;
  if (from > s.start) {
    const j = Math.min(s.n, Math.round((from - s.start) / len));
    if (j === s.n || s.start + j * len >= s.end) { k++; if (!segs[k]) return { cfg, cut }; start = segs[k].start; }
    else if (j > 0) {
      const g = groups[k];
      groups = [...groups.slice(0, k), group(j, g.rest, g.name, g.gap), group(g.n - j, g.rest, g.name, 0, g.cut), ...groups.slice(k + 1)];
      k++; cut = s.i + j; start = s.start + j * len;
    }
  }
  if (to <= start) return { cfg, cut: null };
  const out = { ...cfg, groups: patchGroup(groups, k, { gap: (groups[k].gap || 0) + to - start }) };
  // Блок, що лишився, закінчується там, де починається справа
  return { cfg: (start > from && trimAround(out, from, to)) || out, cut };
}

// Скоротити відрізки, на які лягла подія, не рухаючи решту дня. Лишається довша частина: до події або після неї.
// null, якщо від якогось відрізка лишилося б менше за 15 хв
export function trimAround(cfg, from, to) {
  const { len } = base(cfg), segs = segments(cfg);
  let groups = cfg.groups;
  const add = (k, p) => { groups = patchGroup(groups, k, p); };
  for (const s of segs) {
    if (s.start >= to || s.end <= from) continue;
    const left = from - s.start, right = s.end - to, keep = Math.max(left, right);
    if (keep < 15) return null;
    add(s.k, { cut: s.n * len - keep });
    if (left >= right) { if (groups[s.k + 1]) add(s.k + 1, { gap: (groups[s.k + 1].gap || 0) + s.end - from }); }
    else add(s.k, { gap: (groups[s.k].gap || 0) + to - s.start });
  }
  return groups === cfg.groups ? null : { ...cfg, groups };
}
// Прибрати проміжок перед відрізком разом зі скороченням, через яке він з'явився
export const dropGap = (groups, k) => { const g = patchGroup(groups, k, { gap: 0, cut: 0 }); return k ? patchGroup(g, k - 1, { cut: 0 }) : g; };

// ---------- події календаря, що накладаються на блоки ----------
const over = (s, a, b) => Math.min(s.end, b) - Math.max(s.start, a);
export const overlaps = (cfg, a, b) => segments(cfg).filter(s => over(s, a, b) > 0);
// Відрізки, заняттям яких стає подія: де вона займає щонайменше половину, а якщо таких немає — де займає найбільше
export function filledBy(segs, a, b) {
  const hit = segs.filter(s => over(s, a, b) > 0), big = hit.filter(s => over(s, a, b) * 2 >= s.end - s.start);
  return big.length ? big : hit.sort((x, y) => over(y, a, b) - over(x, a, b)).slice(0, 1);
}
// Що можна зробити з подією a–b. busy — номери блоків, де вже є заняття. Повертає варіанти й радить один із них
export function solve(cfg, a, b, busy) {
  const hit = overlaps(cfg, a, b); if (!hit.length) return null;
  const has = s => Array.from({ length: s.n }, (_, j) => s.i + j).some(i => busy.has(i));
  const opts = { keep: { cfg } };
  const sh = insertBusy(cfg, a, b);
  if (sh.cfg.groups !== cfg.groups && metrics(sh.cfg).fits && !overlaps(sh.cfg, a, b).length) opts.shift = sh;
  const tr = trimAround(cfg, a, b); if (tr) opts.trim = { cfg: tr };
  const fills = filledBy(segments(cfg), a, b);
  if (!fills.some(has)) opts.fill = { cfg, blocks: fills.flatMap(s => Array.from({ length: s.n }, (_, j) => s.i + j)) };
  const most = Math.max(...hit.map(s => over(s, a, b) / (s.end - s.start))), total = hit.reduce((x, s) => x + over(s, a, b), 0);
  let order;
  if (!hit.some(has)) order = most >= 0.5 ? ['fill'] : ['trim', 'fill']; // блок вільний: рухати день немає заради чого
  else if (total <= 30) order = ['trim', 'shift'];
  else order = opts.shift && metrics(opts.shift.cfg).spare >= 0 ? ['shift'] : ['trim', 'shift'];
  return { opts, best: [...order, 'keep'].find(x => opts[x]) };
}

// Яким блокам відповідає запис. null, якщо його час не збігається з межами блоків (наприклад, перетягнули в календарі)
export function blockSpan(e, cfg) {
  if (!e.time || !e.end) return null;
  const bs = bounds(cfg), a = bs.findIndex(x => x[0] === timeToMin(e.time)), b = bs.findLastIndex(x => x[1] === endMin(e.end));
  return a >= 0 && b >= a ? [a, b + 1] : null;
}

// Розкладка дня змінилася: новий час для записів у блоках. Запис лишається у своєму блоці;
// якщо він у відрізку один, займає його весь. Повертає [{ e, time, end }] лише для тих, що справді змінилися.
export function retime(list, from, to) {
  const bs = bounds(to), segs = segments(to);
  const spans = list.map(e => ({ e, s: blockSpan(e, from) })).filter(x => x.s && x.s[0] < to.count);
  const out = [];
  for (const { e, s } of spans) {
    const g = segs.find(x => s[0] >= x.i && s[0] < x.i + x.n);
    const alone = spans.filter(x => x.s[0] >= g.i && x.s[0] < g.i + g.n).length === 1;
    const alone2 = alone || bs[s[0]][0] >= bs[Math.min(s[1], g.i + g.n) - 1][1]; // скорочений блок: окремої частини для запису вже немає
    const time = minToTime(alone2 ? g.start : bs[s[0]][0]), end = endTime(alone2 ? g.end : bs[Math.min(s[1], g.i + g.n) - 1][1]);
    if (time !== e.time || end !== e.end) out.push({ e, time, end });
  }
  return out;
}

// Шаблон пам'ятає попередні версії (history: [{ until, ...налаштування }]), щоб минулі дні не змінювалися
const FIELDS = ['wake', 'sleep', 'count', 'len', 'pause', 'late', 'groups'];
export const pick = c => Object.fromEntries(FIELDS.map(k => [k, c[k]]));
export function templateOn(rec, date) {
  if (!rec) return normalize(null);
  return normalize((rec.history || []).find(x => date < x.until) || rec);
}
export function changeTemplate(rec, cfg, from) {
  const hist = (rec && rec.history) || [];
  const keep = hist.filter(x => x.until <= from), cut = hist.find(x => x.until > from);
  return { ...pick(cfg), history: [...keep, ...(keep.some(x => x.until === from) ? [] : [{ ...pick(cut || normalize(rec)), until: from }])] };
}
