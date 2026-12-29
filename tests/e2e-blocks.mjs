// Шаблон дня: блоки, поєднання, нотатки, окремий день, зміна шаблону, синхронізація, телефон
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import { createFake } from './fake-github.mjs';
const URL = 'http://localhost:8123/';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errs = [];
const ok = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok', m); };
const fake = createFake({ users: { tokA: 'artem' } }); fake.addRepo('artem/plan-data', ['artem']);
async function device(opts = {}, scheme = 'light') {
  const c = await b.newContext({ viewport: { width: 1400, height: 900 }, locale: 'uk-UA', timezoneId: 'Europe/Zurich', serviceWorkers: 'block', colorScheme: scheme, ...opts });
  await c.route('https://api.github.com/**', r => fake.handle(r));
  await c.addInitScript(() => localStorage.setItem('plan.welcomed', '1'));
  const p = await c.newPage(); p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !m.text().includes('409')) errs.push(m.text()); });
  await p.clock.setFixedTime(new Date('2026-12-30T10:00:00+01:00')); // середа
  await p.goto(URL + '#/cal/blocks/2026-12-30'); await p.waitForFunction(() => window.__plan);
  await p.waitForSelector('.bk-seg'); return p;
}
const W = p => p.waitForTimeout(350);
const list = p => p.evaluate(() => window.__plan.store.entries().filter(e => e.block).map(e => [e.date, e.title, e.time, e.end]).sort());
const segs = (p, d) => p.$$eval(`.bk-seg[data-date="${d}"] .bk-time`, x => x.map(y => y.textContent));
const seg = (d, k) => `.bk-seg[data-date="${d}"][data-k="${k}"]`;
const eq = (a, c, m) => ok(JSON.stringify(a) === JSON.stringify(c), m + ' ' + JSON.stringify(a));

const p = await device();
eq(await segs(p, '2026-12-30'), ['08:00–09:45', '09:45–13:15', '13:15–15:00', '15:00–18:30', '18:30–22:00'], 'default layout');
// Порожній блок не лишає сліду
await p.click(seg('2026-12-30', 0)); await p.waitForSelector('.pn-title'); await W(p); await p.click('[data-pn=close]'); await W(p);
eq(await list(p), [], 'opened and closed block leaves nothing');
// Назва і нотатки
await p.click(seg('2026-12-30', 1)); await p.waitForSelector('.pn-title'); await W(p);
await p.keyboard.type('Робота над проєктом'); await p.keyboard.press('Enter'); await p.keyboard.type('Спершу шаблон дня'); await p.waitForTimeout(800);
ok((await p.textContent('.bk-bar')).includes('3 год роботи + 30 хв паузи'), 'panel shows load of the merged block');
await p.screenshot({ path: 'tests/blocks-panel.png' });
eq(await list(p), [['2026-12-30', 'Робота над проєктом', '09:45', '13:15']], 'merged block saved');
// Поєднати з панелі, потім розділити
await p.click('[data-bkact=next]'); await W(p);
eq(await list(p), [['2026-12-30', 'Робота над проєктом', '09:45', '15:00']], 'merge from the panel extends the entry');
ok((await p.textContent('.bk-bar')).includes('09:45–15:00'), 'panel bar follows');
await p.click('[data-pn=close]'); await W(p);
ok((await p.textContent(seg('2026-12-30', 1))).includes('Спершу шаблон дня'), 'notes preview on the block');
eq((await segs(p, '2026-12-31')).length, 5, 'other days keep the template');
await p.click(seg('2026-12-30', 1) + ' [data-bkmenu]'); await p.click('.menu-i:has-text("Розділити")'); await W(p);
eq((await segs(p, '2026-12-30')).length, 6, 'split into single blocks');
eq((await list(p))[0].slice(2), ['09:45', '11:30'], 'entry stays in the first block');
await p.click('[data-bkday="2026-12-30"]'); await p.click('[data-reset]'); await W(p);
eq((await list(p))[0].slice(2), ['09:45', '13:15'], 'back to template');
// Два записи в сусідніх блоках після поєднання лишаються обидва
for (const [k, name] of [[0, 'Англійська'], [1, 'Курсова']]) {
  await p.click(seg('2026-12-31', k)); await p.waitForSelector('.pn-title'); await W(p);
  await p.keyboard.type(name); await p.waitForTimeout(600); await p.click('[data-pn=close]'); await W(p);
}
await p.click(seg('2026-12-31', 0) + ' [data-bkmenu]'); await p.click('.menu-i:has-text("Поєднати з наступним")'); await W(p);
const both = await p.textContent(seg('2026-12-31', 0)); ok(both.includes('Англійська') && both.includes('Курсова'), 'both activities survive a merge');
await p.click('[data-bkday="2026-12-31"]'); await p.click('[data-reset]'); await W(p);
// Звичайна подія видна в блоці, минулий день
await p.evaluate(async () => {
  const s = window.__plan.store;
  await s.createEntry({ title: 'Лекція', date: '2027-01-01', time: '10:00', end: '11:30' });
  await s.createEntry({ title: 'Кіно', date: '2027-01-01', time: '22:15', end: '23:30' });
  await s.createEntry({ title: 'Учора', date: '2026-12-29', time: '08:00', end: '09:45', block: true });
  await s.createEntry({ title: 'Спорт', date: '2027-01-02', time: '13:15', end: '15:00', block: true, task: true });
  await s.createEntry({ title: 'Читання', date: '2026-12-28', time: '13:15', end: '15:00', block: true, repeat: { freq: 'weekly', days: [1, 5] } });
});
await W(p);
ok((await p.textContent(seg('2027-01-01', 1))).includes('Лекція') && (await p.textContent('.bk-loose')).includes('Кіно'), 'other events are visible');
await p.screenshot({ path: 'tests/blocks-week.png' });
// Шаблон: пізніший підйом, назва великого блоку
await p.click('.cal-bar [data-bktpl]'); await p.waitForSelector('.bk-form');
ok((await p.textContent('.bk-form .help')).includes('25%'), 'rest is 25% of blocks');
await W(p); await p.screenshot({ path: 'tests/blocks-template.png' });
await p.fill('[data-name="3"]', 'Великий проєкт');
await p.fill('[name=wake]', '09:00'); await p.dispatchEvent('[name=wake]', 'change');
await p.fill('[name=sleep]', '23:30'); await p.dispatchEvent('[name=sleep]', 'change');
ok(await p.inputValue('[data-name="3"]') === 'Великий проєкт', 'name survives redraw');
await p.selectOption('[name=len]', '105');
await p.click('.bk-form .btn.primary'); await W(p);
eq((await segs(p, '2026-12-30'))[1], '10:45–14:15', 'template applies from today');
eq((await segs(p, '2026-12-29'))[1], '09:45–13:15', 'past day keeps the old template');
eq((await list(p)).map(x => [x[1], x[2]]), [['Читання', '14:15'], ['Учора', '08:00'], ['Робота над проєктом', '10:45'], ['Англійська', '09:00'], ['Курсова', '10:45'], ['Спорт', '14:15']], 'entries follow the template');
ok((await p.textContent(seg('2026-12-31', 3))).includes('Великий проєкт'), 'template name on an empty block');
await p.goto(URL + '#/today'); await p.waitForSelector('.bk-today'); await W(p);
eq((await p.$$('.bk-today .bk-seg')).length, 5, 'plan on Today');
await p.screenshot({ path: 'tests/blocks-today.png' });
await p.goto(URL + '#/cal/week/2026-12-30'); await W(p); await p.screenshot({ path: 'tests/blocks-calendar.png' });
// Екран «План»: галочка, оцінка, рецензія, підсумок дня
await p.goto(URL + '#/plan'); await p.waitForSelector('.pl-day .review');
eq(await p.$$eval('.bk-rate', x => x.length), 1, 'only started blocks can be rated');
const rv = (q, id) => q.evaluate(id => window.__plan.store.review('2026-12-30', id), id);
const idOf = (q, title) => q.evaluate(t => (window.__plan.store.entries().find(e => e.title === t) || {}).id, title);
await p.clock.setFixedTime(new Date('2026-12-30T20:00:00+01:00')); await p.reload(); await p.waitForSelector('.pl-day .review');
eq(await p.$$eval('.bk-rate', x => x.length), 5, 'later in the day all blocks can be rated');
const work = await idOf(p, 'Робота над проєктом');
await p.click(seg('2026-12-30', 1) + ' [data-check]'); await W(p);
ok((await p.textContent('.pl-prog')).includes('Виконано 1 з 1'), 'check marks the block done');
await p.click(seg('2026-12-30', 1) + ' [data-mood="4"]'); await W(p);
eq((await rv(p, work)).mood, 4, 'mood saved from the plan');
await p.click(seg('2026-12-30', 4) + ' [data-mood="5"]'); await W(p);
const restId = await idOf(p, 'Відпочинок');
eq((await rv(p, restId)).mood, 5, 'unfilled rest block can be rated');
ok(!await p.$('body.panel-open'), 'rating does not open the panel');
await p.click(seg('2026-12-30', 1) + ' [data-bkreview]'); await p.waitForSelector('.panel .review'); await W(p);
eq(await p.evaluate(() => document.activeElement.dataset.rv), 'liked', 'review button focuses the first field');
await p.keyboard.type('Тиша'); await p.fill('.panel [data-rv=disliked]', 'Відволікався');
await p.evaluate(() => window.__plan.store.touch()); await W(p);
eq(await p.inputValue('.panel [data-rv=disliked]'), 'Відволікався', 'text survives a redraw');
await p.click('.panel .bk-done'); await W(p); ok(!await p.$('.panel .bk-done.on'), 'done toggles in the panel');
await p.click('.panel .bk-done'); await W(p);
await p.screenshot({ path: 'tests/plan-panel.png' });
await p.click('[data-pn=close]'); await W(p);
eq(await rv(p, work), { mood: 4, liked: 'Тиша', disliked: 'Відволікався' }, 'review saved');
await p.click('.pl-day [data-mood="3"]'); await p.click('.pl-day [data-rv=free]'); await p.keyboard.type('Добрий ');
await p.evaluate(() => window.__plan.store.touch()); await W(p); await p.keyboard.type('день');
await p.waitForTimeout(700);
const dayR = await rv(p, null); eq([dayR.mood, dayR.free], [3, 'Добрий день'], 'typing continues through a redraw');
await p.screenshot({ path: 'tests/plan-desk.png' });
await p.goto(URL + '#/plan/2027-01-01'); await W(p); ok(!await p.$('.pl-day .review'), 'no summary for a future day');
await p.goto(URL + '#/plan/2026-12-28'); await W(p); eq(await p.inputValue('.pl-day [data-rv=free]'), '', 'another day has its own summary');
// Синхронізація на другий пристрій
const conn = q => q.evaluate(async () => {
  const { store, sync } = window.__plan;
  store.saveSpaces([{ id: 'local', name: '', kind: 'personal', color: 'ink', login: 'artem', remote: { owner: 'artem', repo: 'plan-data', token: 'tokA', branch: 'main' } }]);
  await sync.syncAll();
});
await conn(p);
ok(fake.files('artem/plan-data')['plans/template.md'], 'template file is pushed');
const m = await device({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true }, 'dark');
await conn(m); await W(m);
eq((await segs(m, '2026-12-30'))[1], '10:45–14:15', 'second device has the template');
await m.screenshot({ path: 'tests/blocks-mobile.png' });
await m.tap('[data-bkgo="2026-12-31"]'); await W(m);
await m.tap(seg('2026-12-31', 3)); await m.waitForSelector('.pn-title'); await W(m);
await m.screenshot({ path: 'tests/blocks-mobile-panel.png' });
await m.tap('[data-pn=close]'); await W(m);
await m.tap('[data-bktpl]'); await m.waitForSelector('.bk-form'); await W(m); await m.screenshot({ path: 'tests/blocks-mobile-template.png' });
await m.tap('[data-cancel]');
await m.clock.setFixedTime(new Date('2026-12-30T20:00:00+01:00'));
await m.goto(URL + '#/plan/2026-12-30'); await m.reload(); await m.waitForSelector('.pl-day .review'); await W(m);
eq((await rv(m, work)).liked, 'Тиша', 'review reached the phone');
await m.screenshot({ path: 'tests/plan-mobile.png' });
await m.tap('[data-plgo="2026-12-31"]'); await W(m);
ok(await m.$eval('.plan .cal-bar', x => x.offsetHeight) < 60, 'plan buttons fit one row on the phone');
await m.tap('.pl-now'); await W(m);
// Різні блоки оцінено на різних пристроях: обидві оцінки лишаються
await m.tap(seg('2026-12-30', 1) + ' [data-mood="2"]');
await p.evaluate(id => window.__plan.store.saveReview('2026-12-30', id, { liked: 'Чай' }), restId);
await m.evaluate(() => window.__plan.sync.syncAll()); await p.evaluate(() => window.__plan.sync.syncAll()); await m.evaluate(() => window.__plan.sync.syncAll());
for (const q of [p, m]) eq([(await rv(q, work)).mood, (await rv(q, restId)).liked], [2, 'Чай'], 'reviews of different blocks merge');
await m.evaluate(() => { document.querySelector('#view').scrollTop = 1e5; }); await W(m); await m.screenshot({ path: 'tests/plan-mobile-end.png' });
await m.tap(seg('2026-12-30', 1) + ' .bk-name > span'); await m.waitForSelector('.panel .review'); await W(m); await m.screenshot({ path: 'tests/plan-mobile-panel.png' });
await m.tap('[data-pn=close]'); await W(m);
await m.goto(URL + '#/today'); await W(m); await m.screenshot({ path: 'tests/blocks-mobile-today.png' });
ok(await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways overflow on the phone');
// Лікар посеред дня: зсув одного дня
const x = await device();
await x.evaluate(async () => { const s = window.__plan.store;
  await s.createEntry({ title: 'Проєкт', date: '2026-12-31', time: '15:00', end: '18:30', block: true, body: 'деталі' });
  await s.createEntry({ title: 'Ранок', date: '2026-12-31', time: '08:00', end: '09:45', block: true }); });
await x.goto(URL + '#/plan/2026-12-31'); await W(x);
await x.click('[data-bkshift]'); await x.fill('[name=what]', 'Лікар'); await x.fill('[name=from]', '16:45'); await x.dispatchEvent('[name=from]', 'change'); await W(x);
await x.screenshot({ path: 'tests/shift-form.png' });
await x.click('.bk-form .btn.primary'); await W(x);
eq((await list(x)).map(e => e.slice(1)), [['Проєкт', '15:00', '16:45'], ['Проєкт', '17:45', '19:30'], ['Ранок', '08:00', '09:45']], 'project continues after the visit');
eq((await segs(x, '2026-12-31')).at(-1), '19:30–23:00', 'rest moves into the free hour');
ok((await x.textContent('.bk-gap')).includes('Лікар'), 'visit is shown in its place');
await x.screenshot({ path: 'tests/shift-plan.png' });
await x.goto(URL + '#/cal/blocks/2026-12-31'); await W(x); await x.screenshot({ path: 'tests/shift-week.png' });
eq((await segs(x, '2027-01-01')).length, 5, 'other days are untouched');
await x.click('[data-bkungap]'); await W(x);
eq((await segs(x, '2026-12-31')).at(-1), '18:30–22:00', 'shift can be removed');
await x.click('[data-bkday="2026-12-31"]'); await x.selectOption('[data-gap="2"]', '90'); await W(x); await x.screenshot({ path: 'tests/shift-editor.png' }); await x.click('.bk-form .btn.primary'); await W(x);
eq((await segs(x, '2026-12-31'))[3], '16:30–18:15', 'gap can be set by hand');
// Розумний мердж подій і блоків
const g = await device();
await g.evaluate(async () => { const s = window.__plan.store, d = '2026-12-31';
  await s.createEntry({ title: 'Проєкт', date: d, time: '15:00', end: '18:30', block: true });
  await s.createEntry({ title: 'Лекція', date: d, time: '10:00', end: '13:00' });
  await s.createEntry({ title: 'Лікар', date: d, time: '16:45', end: '17:45' });
  await s.createEntry({ title: 'Кіно', date: d, time: '22:15', end: '23:30' });
  await s.createEntry({ title: 'Минуле', date: '2026-12-30', time: '08:00', end: '09:00' }); });
await g.goto(URL + '#/plan'); await W(g); ok(!await g.$('.mg-banner'), 'finished events are not a conflict');
await g.goto(URL + '#/plan/2026-12-31'); await W(g);
ok((await g.textContent('.mg-banner')).includes('2 події'), 'banner counts overlaps');
await g.screenshot({ path: 'tests/merge-banner.png' });
await g.click('[data-bkmerge]'); await W(g);
const way = () => g.$$eval('[data-ev]:checked', x => x.map(y => y.value));
eq(await way(), ['fill', 'shift', 'trim'], 'suggested ways, including an overlap caused by the shift');
await g.screenshot({ path: 'tests/merge-form.png' });
await g.click('[data-cancel]'); await W(g); eq((await segs(g, '2026-12-31')).length, 5, 'cancel changes nothing');
await g.click('[data-bkmerge]'); await g.check('.mg-ev:nth-child(1) [value=keep]'); await g.check('.mg-ev:nth-child(1) [value=fill]'); await g.click('.bk-form .btn.primary'); await W(g);
eq(await segs(g, '2026-12-31'), ['08:00–09:45', '09:45–13:15', '13:15–15:00', '15:00–16:45', '17:45–19:30', '19:30–22:15'], 'day after the merge');
ok(!await g.$('.mg-banner'), 'nothing left to resolve');
ok((await g.textContent(seg('2026-12-31', 1) + ' .bk-name')).includes('Лекція'), 'lecture fills its block');
eq(await g.evaluate(() => window.__plan.store.entries().filter(e => ['Лекція', 'Лікар'].includes(e.title)).map(e => [e.title, e.time, e.end]).sort()), [['Лекція', '10:00', '13:00'], ['Лікар', '16:45', '17:45']], 'events keep their time');
await g.screenshot({ path: 'tests/merge-done.png' });
await g.click(seg('2026-12-31', 1) + ' .bk-name > span'); await g.waitForSelector('.panel .bk-done'); await g.click('.panel .bk-done'); await W(g); ok(await g.$('.panel .bk-done.on'), 'filled event can be checked off');
await g.click('.panel .bk-done'); await g.click('[data-pn=close]'); await W(g);
// Рішення можна змінити, а перенесена подія знову стає накладкою
await g.click(seg('2026-12-31', 1) + ' [data-bkmenu]'); await g.click('.menu-i:has-text("Розв’язати накладку")'); await W(g);
await g.check('.mg-ev:nth-child(1) [value=trim]'); await g.click('.bk-form .btn.primary'); await W(g);
eq((await segs(g, '2026-12-31')).length > 0 && !await g.$('.mg-banner'), true, 'decision changed');
await g.evaluate(async () => { const s = window.__plan.store, e = s.entries().find(x => x.title === 'Лікар'); await s.updateEntry(e.space, e.id, { time: '08:15', end: '09:00' }); }); await W(g);
ok((await g.textContent('.mg-banner')).includes('Лікар'), 'moved event becomes an overlap again');
const gm = await device({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true }, 'dark');
await gm.evaluate(async () => { const s = window.__plan.store; await s.createEntry({ title: 'Лекція', date: '2026-12-31', time: '10:00', end: '13:00' }); });
await gm.goto(URL + '#/plan/2026-12-31'); await W(gm); await gm.screenshot({ path: 'tests/merge-m1.png' });
await gm.tap('[data-bkmerge]'); await W(gm); await gm.screenshot({ path: 'tests/merge-m2.png' });
await gm.tap('[data-cancel]'); await gm.goto(URL + '#/cal/blocks/2026-12-31'); await W(gm); ok(await gm.$('.bk-warn'), 'week view marks the overlap');
eq(errs, [], 'no page errors');
await b.close();
