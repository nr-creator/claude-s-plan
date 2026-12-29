// Шаблон дня: від підйому до сну день ділиться на однакові блоки. Сусідні блоки можна поєднувати в один відрізок.
// Чистий модуль без DOM: лише обчислення. Час усередині — хвилини від півночі.
import { timeToMin, minToTime } from './util.js';

const DAY = 1440;
export const MIN_COUNT = 2, MAX_COUNT = 16;
// groups — відрізки по порядку: n — скільки блоків поєднано, rest — відпочинок, name — звична назва
export const DEFAULT = {
  wake: '08:00', sleep: '23:00', count: 8, len: 0, pause: 15,
  groups: [{ n: 1 }, { n: 2 }, { n: 1 }, { n: 2 }, { n: 2, rest: true }],
};

const group = (n, rest, name) => ({ n, ...(rest ? { rest: true } : {}), ...(name ? { name } : {}) });

// Приводить збережене до робочого вигляду: відсутні поля беруться зі стандартного, сума groups = count
export function normalize(c) {
  const o = { ...DEFAULT, ...(c || {}) };
  const count = Math.max(MIN_COUNT, Math.min(MAX_COUNT, Math.round(+o.count) || DEFAULT.count));
  const gs = (Array.isArray(o.groups) ? o.groups : DEFAULT.groups).filter(g => g && g.n > 0).map(g => group(Math.round(g.n), g.rest, g.name));
  return { wake: o.wake, sleep: o.sleep, count, len: +o.len || 0, pause: Math.max(0, +o.pause || 0), groups: resize(gs, count) };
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
export function metrics(cfg) {
  const wake = timeToMin(cfg.wake);
  let sleep = timeToMin(cfg.sleep); if (sleep <= wake) sleep += DAY;
  const raw = (Math.min(sleep, DAY) - wake) / cfg.count;
  const step = raw >= 15 ? 15 : 5;
  const auto = Math.max(5, Math.floor(raw / step) * step);
  const len = cfg.len || auto;
  const end = wake + len * cfg.count;
  return { wake, sleep, auto, len, end, fits: end <= DAY, spare: sleep - end };
}

// Відрізки дня: i — номер першого блоку, n — скільки блоків, work і pause — хвилини роботи й паузи
export function segments(cfg) {
  const { wake, len } = metrics(cfg);
  let i = 0;
  return cfg.groups.map((g, k) => {
    const s = { k, i, n: g.n, start: wake + i * len, end: wake + (i + g.n) * len, rest: !!g.rest, name: g.name || '' };
    s.pause = Math.min(cfg.pause, len) * g.n; s.work = s.end - s.start - s.pause;
    i += g.n; return s;
  });
}

// 24:00 у полі часу записати не можна, тому кінець доби — 23:59
export const endTime = m => (m >= DAY ? '23:59' : minToTime(m));
const endMin = s => (s === '23:59' ? DAY : timeToMin(s));

export function mergeAt(groups, k) {
  if (k < 0 || k + 1 >= groups.length) return groups;
  const a = groups[k], b = groups[k + 1];
  return [...groups.slice(0, k), group(a.n + b.n, a.rest && b.rest, a.name || b.name), ...groups.slice(k + 2)];
}
export function splitAt(groups, k) {
  const g = groups[k];
  return [...groups.slice(0, k), ...Array.from({ length: g.n }, (_, j) => group(1, g.rest, j ? '' : g.name)), ...groups.slice(k + 1)];
}
export const patchGroup = (groups, k, p) => groups.map((g, j) => { if (j !== k) return g; const x = { ...g, ...p }; return group(x.n, x.rest, x.name); });

// Яким блокам відповідає запис. null, якщо його час не збігається з межами блоків (наприклад, перетягнули в календарі)
export function blockSpan(e, cfg) {
  const { wake, len } = metrics(cfg);
  if (!e.time || !e.end) return null;
  const a = (timeToMin(e.time) - wake) / len, b = (endMin(e.end) - wake) / len;
  return Number.isInteger(a) && Number.isInteger(b) && a >= 0 && b > a && b <= cfg.count ? [a, b] : null;
}

// Розкладка дня змінилася: новий час для записів у блоках. Запис лишається у своєму блоці;
// якщо він у відрізку один, займає його весь. Повертає [{ e, time, end }] лише для тих, що справді змінилися.
export function retime(list, from, to) {
  const { wake, len } = metrics(to), segs = segments(to);
  const spans = list.map(e => ({ e, s: blockSpan(e, from) })).filter(x => x.s && x.s[0] < to.count);
  const out = [];
  for (const { e, s } of spans) {
    const g = segs.find(x => s[0] >= x.i && s[0] < x.i + x.n);
    const alone = spans.filter(x => x.s[0] >= g.i && x.s[0] < g.i + g.n).length === 1;
    const a = alone ? g.i : s[0], b = alone ? g.i + g.n : Math.min(s[1], g.i + g.n);
    const time = minToTime(wake + a * len), end = endTime(wake + b * len);
    if (time !== e.time || end !== e.end) out.push({ e, time, end });
  }
  return out;
}

// Шаблон пам'ятає попередні версії (history: [{ until, ...налаштування }]), щоб минулі дні не змінювалися
const FIELDS = ['wake', 'sleep', 'count', 'len', 'pause', 'groups'];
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
