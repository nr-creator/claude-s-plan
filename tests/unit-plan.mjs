import assert from 'node:assert/strict';
import * as P from '../js/plan.js';
import { serialize, parse, canon } from '../js/format.js';
let n = 0; const ok = (name, fn) => { try { fn(); n++; } catch (e) { console.error('FAIL', name); throw e; } };
const times = c => P.segments(c).map(s => `${s.start}-${s.end}`);
const D = P.normalize(null);
const at = (time, end) => ({ time, end });

ok('8:00–23:00 на 8 блоків = 1 год 45 хв, кінець о 22:00', () => {
  const m = P.metrics(D); assert.equal(m.len, 105); assert.equal(m.end, 22 * 60); assert.equal(m.spare, 60);
  assert.deepEqual(times(D), ['480-585', '585-795', '795-900', '900-1110', '1110-1320']);
  const s = P.segments(D); assert.deepEqual([s[0].work, s[0].pause, s[1].work, s[1].pause, s[4].rest], [90, 15, 180, 30, true]);
});
ok('сон після півночі: блоки до 24:00', () => { const m = P.metrics(P.normalize({ wake: '10:00', sleep: '02:00' })); assert.equal(m.len, 105); assert.equal(m.end, 1440); assert.ok(m.fits); });
ok('завелика довжина не вміщається', () => assert.equal(P.metrics(P.normalize({ len: 180 })).fits, false));
ok('кількість блоків: відпочинок лишається в кінці', () => {
  for (const c of [2, 3, 5, 6, 8, 10, 16]) { const g = P.normalize({ count: c }).groups; assert.equal(g.reduce((a, x) => a + x.n, 0), c); assert.ok(g.at(-1).rest); }
});
ok('поєднати й розділити', () => {
  const m = P.mergeAt(D.groups, 0); assert.deepEqual(m.map(g => g.n), [3, 1, 2, 2]);
  assert.deepEqual(P.splitAt(m, 0).map(g => g.n), [1, 1, 1, 1, 2, 2]);
  assert.ok(!P.mergeAt(D.groups, 3)[3].rest); assert.equal(P.mergeAt(D.groups, 4), D.groups);
});
ok('пізніший підйом зсуває записи', () => {
  const to = P.normalize({ wake: '09:00', sleep: '24:00'.replace('24', '00') });
  const r = P.retime([at('09:45', '13:15'), at('10:00', '11:00')], D, to);
  assert.equal(r.length, 1); assert.deepEqual([r[0].time, r[0].end], ['10:45', '14:15']);
});
ok('поєднання: один запис займає все, два лишаються на місцях', () => {
  const to = { ...D, groups: P.mergeAt(D.groups, 0) };
  assert.deepEqual(P.retime([at('09:45', '13:15')], D, to).map(x => [x.time, x.end]), [['08:00', '13:15']]);
  assert.deepEqual(P.retime([at('08:00', '09:45'), at('09:45', '13:15')], D, to), []);
});
ok('розділення: запис лишається в першому блоці', () => {
  const to = { ...D, groups: P.splitAt(D.groups, 1) };
  assert.deepEqual(P.retime([at('09:45', '13:15')], D, to).map(x => [x.time, x.end]), [['09:45', '11:30']]);
});
ok('блок до півночі', () => { const c = P.normalize({ wake: '10:00', sleep: '02:00' }); assert.deepEqual(P.blockSpan(at('20:30', '23:59'), c), [6, 8]); });
ok('історія шаблону', () => {
  const B = P.normalize({ wake: '09:00' }), C = P.normalize({ wake: '07:00' });
  const r1 = P.changeTemplate(null, B, '2026-12-30');
  assert.equal(P.templateOn(r1, '2026-12-29').wake, '08:00'); assert.equal(P.templateOn(r1, '2026-12-30').wake, '09:00');
  const r2 = P.changeTemplate(r1, C, '2026-12-29');
  assert.equal(P.templateOn(r2, '2026-12-28').wake, '08:00'); assert.equal(P.templateOn(r2, '2026-12-29').wake, '07:00'); assert.equal(r2.history.length, 1);
  const r3 = P.changeTemplate(r2, B, '2027-01-05');
  assert.equal(P.templateOn(r3, '2027-01-04').wake, '07:00'); assert.equal(P.templateOn(r3, '2027-01-05').wake, '09:00'); assert.equal(r3.history.length, 2);
});
ok('файл шаблону читається назад', () => { const o = canon({ id: 'template', ...P.pick(D), pause: 0 }); const b = parse(serialize(o)); assert.deepEqual(P.normalize(b), P.normalize(o)); assert.equal(P.normalize(b).pause, 0); });
const ins = (c, a, b) => { const r = P.insertBusy(c, a, b); return [times(r.cfg), r.cut]; };
ok('лікар 9:45–11:00: далі все зсувається, вільна година і відпочинок стискаються', () => {
  assert.deepEqual(ins(D, 585, 660), [['480-585', '660-870', '870-975', '975-1185', '1185-1380'], null]);
  assert.equal(times(P.insertBusy({ ...D, late: true }, 585, 660).cfg).at(-1), '1185-1395');
});
ok('справа посеред великого блоку ділить його', () => assert.deepEqual(ins(D, 1005, 1065), [['480-585', '585-795', '795-900', '900-1005', '1065-1170', '1170-1380'], 7 - 2]));
ok('понад половину блоку минуло: блок лишається', () => assert.deepEqual(ins(D, 860, 930)[0], ['480-585', '585-795', '795-860', '930-1140', '1140-1350']));
ok('менше половини: блок переноситься', () => assert.deepEqual(ins(D, 810, 870)[0].slice(1, 4), ['585-795', '870-975', '975-1185']));
ok('справа після блоків нічого не зсуває', () => { assert.equal(P.insertBusy(D, 1330, 1370).cfg, D); });
ok('два зсуви за день додаються, відпочинок не менший за 15 хв', () => {
  const a = P.insertBusy(D, 480, 600).cfg, b = P.insertBusy(a, 705, 825).cfg;
  assert.deepEqual(times(b), ['600-705', '825-1035', '1035-1140', '1140-1350', '1350-1380']);
  assert.equal(P.segments(P.insertBusy(b, 1035, 1065).cfg).at(-1).end - P.segments(P.insertBusy(b, 1035, 1065).cfg).at(-1).start, 15);
});
ok('записи йдуть за зсувом і повертаються', () => {
  const to = P.insertBusy(D, 585, 660).cfg, e = at('18:30', '22:00');
  const r = P.retime([e, at('08:00', '09:45')], D, to); assert.deepEqual(r.map(x => [x.time, x.end]), [['19:45', '23:00']]);
  assert.deepEqual(P.retime([at('19:45', '23:00')], to, D).map(x => [x.time, x.end]), [['18:30', '22:00']]);
});
ok('поєднання через проміжок не рухає решту дня', () => { const c = P.insertBusy(D, 795, 855).cfg; assert.deepEqual(times({ ...c, groups: P.mergeAt(c.groups, 1) }).slice(-2), times(c).slice(-2)); });
const S = (a, b, busy = []) => { const r = P.solve(D, a, b, new Set(busy)); return r && [r.best, Object.keys(r.opts).sort().join()]; };
ok('скоротити: день не рухається', () => {
  assert.deepEqual(times(P.trimAround(D, 765, 795)), ['480-585', '585-765', '795-900', '900-1110', '1110-1320']);
  assert.deepEqual(times(P.trimAround(D, 560, 620)), ['480-560', '620-795', '795-900', '900-1110', '1110-1320']);
  assert.deepEqual(times(P.trimAround(D, 1290, 1330)).at(-1), '1110-1290');
  assert.equal(P.trimAround(D, 480, 580), null); assert.equal(P.trimAround(D, 1330, 1380), null);
  const c = P.trimAround(D, 765, 795); assert.deepEqual(times({ ...c, groups: P.dropGap(c.groups, 2) }), times(D));
  assert.deepEqual(times({ ...c, groups: P.splitAt(c.groups, 1, 105) }), ['480-585', '585-690', '690-765', '795-900', '900-1110', '1110-1320']);
  assert.deepEqual(P.retime([at('09:45', '13:15')], D, c).map(x => [x.time, x.end]), [['09:45', '12:45']]);
});
ok('поради', () => {
  assert.equal(S(1330, 1380), null);                                            // поза блоками
  assert.deepEqual(S(600, 780), ['fill', 'fill,keep,shift,trim']);              // лекція у вільному великому блоці
  assert.equal(S(600, 640)[0], 'trim');                                         // коротка подія у вільному блоці
  assert.deepEqual(S(600, 690, [1, 2]), ['shift', 'keep,shift,trim']);          // блок зайнятий: зсув
  assert.equal(S(780, 805, [1, 2])[0], 'trim');                                 // зачепила край зайнятого
  assert.equal(P.solve({ ...D, late: true }, 600, 720, new Set([1])).best, 'trim'); // зсув вийшов би за сон
});
console.log('plan ok:', n);
