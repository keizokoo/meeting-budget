/**
 * 마이라이프 계산 기준값 테스트(N1, 2026-12-03). 공개 저장소라 데이터는 전부 가짜 예시.
 * index.html의 "// <CALC> … // </CALC>" 구간(화면과 무관한 순수 계산: 가격 비교 Calc, 의료비 Med)을 떼어 Node에서 직접 부른다.
 * 공휴일 표(N3): 의료비 HOL·연차 LV_HOL = holidays.json 공휴일, 오늘 화면 AG_HOLIDAYS = holidays.json 휴장일(표가 시작하는 날 이후),
 * HOLIDAY_LAST_YEAR = 기준표 마지막 해. holidays.json은 머니트레일 저장소와 같은 파일.
 * 기댓값은 손계산(아래 주석). 계산 규칙을 일부러 바꾸면, 손계산을 다시 한 뒤 기댓값도 같이 고친다.
 * [2026-12-09 동기화 시험] 합치기 규칙(SHOPCALC·MERGECALC), 앱·서버 의료비 계산 일치, 그리고 가짜 서버로 두 기기 동기화를
 * 실제 브라우저에서 돌린다(외부 주소는 모두 막음, 실제 시트에 닿지 않음).
 * "알려진 문제"(soft:true)는 지금 코드에서 실패하는 게 정상이다 — ⚠️로만 보이고 병합은 막지 않는다.
 * 고치는 PR에서 soft를 떼어 그때부터는 실패하면 병합을 막게 한다.
 */
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import vm from 'node:vm';
import { same, report, loadHolidayRef, holidayListResult, holidayRefResults, holidayFlat, loadGas, withApp } from './golden-lib.mjs';

const html = readFileSync('index.html', 'utf8');
const blocks = [...html.matchAll(/\/\/ <CALC>([\s\S]*?)\/\/ <\/CALC>/g)].map(m => m[1]);
const ctx = { console: { log() {}, warn() {}, error() {} } };
vm.createContext(ctx);
vm.runInContext(blocks.join('\n;\n') + '\n;globalThis.__calc = { Calc: typeof Calc !== "undefined" ? Calc : null, Med: typeof Med !== "undefined" ? Med : null };', ctx);
const { Calc, Med } = ctx.__calc;

const results = [];
const add = (name, expected, actual, tol = 0) => results.push({ name, ok: same(expected, actual, tol), expected, actual });
add('계산 구간(<CALC>) 2개를 찾음', 2, blocks.length);

/* 손계산 — 가격 비교
   결제 10,000원 − 적립 1,000원 = 9,000원 / (500ml×2개 + 증정 100ml = 1,100ml) × 100 ⇒ 100ml당 818.18…원
   적립금이 결제금 이상이면 계산하지 않음(null)
   이번 90원 vs 지난 기록 100·110·120(평균 110) ⇒ (90/110 − 1)×100 = −18.18% → "싸요", 역대 최저 */
add('가격 단가(적립·증정 반영)', 818.181818, Calc.unitOf({ paid: 10000, points: 1000, amount: 500, qty: 2, bonus: 100 }, 100), 1e-5);
add('적립금 ≥ 결제금 → 계산 안 함', null, Calc.unitOf({ paid: 1000, points: 1000, amount: 500 }, 100));
const a = Calc.analyze({ u: 90, g: 95, vol: 1000 }, [{ u: 100, g: 100 }, { u: 110, g: 110 }, { u: 120, g: 120 }], 5);
add('가격 판정(평균 대비 %·판정·최저가)', [-18.1818, 'cheap', true], a && [Math.round(a.vsAvg * 1e4) / 1e4, a.verdict, a.isLowest]);

/* 손계산 — 의료비 회사 지원금 = 기준금액 − 세금 6.6%(반올림) − 배우자 공제 10,000
   본인: 총 100,000 중 비급여 20,000 제외 → 80,000 − 5,280 = 74,720
   배우자·비급여 포함: 100,000 − 6,600 − 10,000 = 83,400 */
add('회사 지원금(본인, 비급여 제외)', 74720, Med.coExp({ total: 100000, extra: 20000, incl: false, who: '본인' }, {}));
add('회사 지원금(배우자, 비급여 포함)', 83400, Med.coExp({ total: 100000, extra: 20000, incl: true, who: '배우자' }, {}));
/* 실비 예상 = 묶음(같은 사람·같은 날, 또는 직접 묶은 vg)마다 (합계 − 보험 제외액 − 공제 5,000)
   01-05 병원 30,000 + 약국 8,000 = 38,000 − 5,000 = 33,000 · 01-06 4,000 → 0 · 직접 묶음 12,000 + 3,000 = 15,000 − 5,000 = 10,000 ⇒ 43,000 */
add('실비 예상(묶음별 공제)', 43000, Med.insExp([
  { who: '본인', date: '2027-01-05', total: 30000, place: '가짜내과' },
  { who: '본인', date: '2027-01-05', total: 8000, place: '가짜약국' },
  { who: '본인', date: '2027-01-06', total: 4000, place: '가짜의원' },
  { who: '본인', date: '2027-02-01', total: 12000, vg: 'x', place: '가짜정형외과' },
  { who: '본인', date: '2027-02-03', total: 3000, vg: 'x', place: '가짜약국' },
], 5000));
/* 손계산 — 회사 지급일: 신청일 11~25일 → 다음 달 10일, 26일~ → 다음 달 25일, 1~10일 → 같은 달 25일, 주말·공휴일이면 앞 평일
   2027-01-15 → 2027-02-10(수) · 2027-01-28 → 2027-02-25(목) · 2027-09-01 → 09-25(토) → 09-24(금)
   2026-09-12 → 10-10(토) → 10-09(금, 한글날) → 10-08(목) · 2027-12-28 → 해 넘김 2028-01-25(화) */
[['2027-01-15', '2027-02-10'], ['2027-01-28', '2027-02-25'], ['2027-09-01', '2027-09-24'], ['2026-09-12', '2026-10-08'], ['2027-12-28', '2028-01-25']]
  .forEach(([c, e]) => add(`회사 지급일 ${c} 신청`, e, Med.dueFor(c)));

// 공휴일·휴장일 표(N3)
const ref = loadHolidayRef();
holidayRefResults(ref).forEach(r => results.push(r));
const arr = name => { const m = html.match(new RegExp('const ' + name + ' = \\[([^\\]]*)\\]')); return m ? (m[1].match(/\d{4}-\d{2}-\d{2}/g) || []) : []; };
results.push(holidayListResult('의료비 지급일 공휴일 HOL = 기준표 공휴일', arr('HOL'), holidayFlat(ref.public)));
results.push(holidayListResult('연차 달력 공휴일 LV_HOL = 기준표 공휴일', arr('LV_HOL'), holidayFlat(ref.public)));
const ag = arr('AG_HOLIDAYS');
results.push(holidayListResult('오늘 화면 휴장일 AG_HOLIDAYS = 기준표 휴장일(표 시작일 이후)', ag, holidayFlat(ref.krx), ag.slice().sort()[0] || ''));
const ly = (html.match(/const HOLIDAY_LAST_YEAR = (\d{4})/) || [])[1];
add('HOLIDAY_LAST_YEAR = 기준표 마지막 해', ref.lastYear, Number(ly));

/* ===== [2026-12-09] 합치기 규칙 — SHOPCALC(Shop.mergeById: 회의비 외 16종) · MERGECALC(MergeM: 회의비) =====
   규칙: 같은 id는 수정시각(u)이 더 늦은 쪽이 이김 · 지운 항목은 del에 시각을 남기고, 지운 시각 ≥ 수정시각이면 계속 지워진 상태 */
const mc = { console: { log() {}, warn() {}, error() {} } };
vm.createContext(mc);
const blk = n => { const m = html.match(new RegExp('// <' + n + '>([\\s\\S]*?)// </' + n + '>')); return m ? m[1] : ''; };
vm.runInContext(blk('SHOPCALC') + '\n;\n' + blk('MERGECALC') + '\n;globalThis.__m = { Shop: typeof Shop !== "undefined" ? Shop : null, MergeM: typeof MergeM !== "undefined" ? MergeM : null };', mc);
const { Shop, MergeM } = mc.__m;
add('합치기 구간(SHOPCALC·MERGECALC)을 찾음', [true, true], [!!Shop, !!MergeM]);
const T = d => '2027-01-0' + d + 'T00:00:00.000Z';   // 가짜 시각
const mb = (l, r, dl, dr) => JSON.parse(JSON.stringify(Shop.mergeById(l, r, dl || {}, dr || {})));
add('합치기: 더 늦게 고친 쪽이 이김', 2, mb([{ id: 'x', v: 1, u: T(2) }], [{ id: 'x', v: 2, u: T(3) }]).items[0].v);
add('합치기: 지운 뒤 다른 기기의 옛 사본은 계속 지워짐', 0, mb([], [{ id: 'x', u: T(3) }], { x: T(5) }).items.length);
add('합치기: 지운 뒤 다른 기기에서 더 늦게 고치면 되살아남', 1, mb([], [{ id: 'x', u: T(6) }], { x: T(5) }).items.length);
add('합치기: 지운 시각 = 고친 시각이면 지워진 상태', 0, mb([], [{ id: 'x', u: T(5) }], { x: T(5) }).items.length);
add('합치기: 수정시각 없는 쪽이 짐', 2, mb([{ id: 'x', v: 1 }], [{ id: 'x', v: 2, u: T(1) }]).items[0].v);
add('합치기: 수정시각이 같으면 이 기기 값 유지', 1, mb([{ id: 'x', v: 1, u: T(1) }], [{ id: 'x', v: 2, u: T(1) }]).items[0].v);
add('합치기: 삭제 기록은 더 늦은 시각으로 합침', { x: T(7) }, mb([], [], { x: T(5) }, { x: T(7) }).del);
add('합치기: 양쪽에만 있는 항목은 모두 남음(id 순서 무관)', ['a', 'b'], mb([{ id: 'a', u: T(1) }], [{ id: 'b', u: T(1) }]).items.map(x => x.id).sort());
{ // 회의비: 변경 감지(stamp) — 바뀐 항목만 u를 새로 찍고, 사라진 항목은 del에 기록
  const d0 = { expenses: [{ id: 'e1', amount: 1000, u: T(1) }, { id: 'e2', amount: 2000, u: T(1) }, { id: 'e3', amount: 3000, u: T(1) }], budgets: { '2027-01': 100000 } };
  const snap = MergeM.snapOf(d0), d = JSON.parse(JSON.stringify(d0));
  d.expenses[0].amount = 1500; d.expenses.splice(2, 1); d.budgets['2027-01'] = 120000;
  MergeM.stamp(d, snap, 'NOW');
  add('회의비 변경 감지: 고친 항목만 수정시각 갱신·지운 항목은 삭제 기록·예산 수정시각', [['NOW', T(1)], { e3: 'NOW' }, { '2027-01': 'NOW' }], [d.expenses.map(x => x.u), d.del, d.bu]);
}
{ // 회의비 합치기: 지출은 mergeById, 예산은 월별로 예산 수정시각(bu)이 늦은 쪽
  const L = { cardTypes: ['MG'], expenses: [{ id: 'e1', amount: 1, u: T(1) }], del: {}, budgets: { '2027-01': 100, '2027-02': 50 }, bu: { '2027-01': T(1) }, settings: { k: 'L' } };
  const R = { cardTypes: ['MG'], expenses: [{ id: 'e2', amount: 2, u: T(1) }], del: {}, budgets: { '2027-01': 200 }, bu: { '2027-01': T(2) } };
  const m = JSON.parse(JSON.stringify(MergeM.merge(L, R)));
  add('회의비 합치기: 지출 합집합·예산은 늦게 고친 쪽·이 기기 설정 유지', [['e1', 'e2'], { '2027-01': 200, '2027-02': 50 }, { k: 'L' }], [m.expenses.map(x => x.id).sort(), m.budgets, m.settings]);
  // 카드 종류(앱 2026-12-09-b): 지우면 stamp가 cdel에, 더하면 cu에 시각을 남기고 합칠 때 '지운 시각 ≥ 더한 시각'이면 뺌
  const base = () => ({ cardTypes: ['MG', '원더', '토스'], expenses: [], del: {}, budgets: {} });
  const LC = base(), snapC = MergeM.snapOf(LC); LC.cardTypes = ['MG', '원더']; MergeM.stamp(LC, snapC, T(5));
  add('카드 종류: 이 기기에서 지운 종류가 다른 기기 사본과 합칠 때 되살아나지 않음', ['MG', '원더'], MergeM.merge(LC, base()).cardTypes);
  add('카드 종류: 지운 뒤 다른 기기에서 더 늦게 다시 더하면 살아남', ['MG', '원더', '토스'], MergeM.merge(LC, Object.assign(base(), { cu: { '토스': T(6) } })).cardTypes);
  add('카드 종류: 받은 쪽이 지운 기록을 그대로 이어받음(세 번째 기기)', ['MG', '원더'], MergeM.merge(base(), MergeM.merge(LC, base())).cardTypes);
  const old = base(); MergeM.stamp(old, { e: {}, b: {} }, T(5));
  add('카드 종류: 옛 스냅샷(카드 목록 없음)이면 기록 없이 목록만 기억', [undefined, undefined, ['MG', '원더', '토스']], [old.cu, old.cdel, MergeM.snapOf(old).c]);
}

/* ===== [2026-12-09] 의료비 지급일 경계(손계산: 1~10일 → 같은 달 25일 / 11~25일 → 다음 달 10일 / 26일~ → 다음 달 25일, 주말·공휴일이면 앞 평일)
   2027-03-10 → 03-25(목) · 03-11 → 04-10(토) → 04-09(금) · 03-25 → 04-09 · 03-26 → 04-25(일) → 04-23(금) · 03-31 → 04-23 · 12-11 → 2028-01-10(월) */
[['2027-03-10', '2027-03-25'], ['2027-03-11', '2027-04-09'], ['2027-03-25', '2027-04-09'], ['2027-03-26', '2027-04-23'], ['2027-03-31', '2027-04-23'], ['2027-12-11', '2028-01-10']]
  .forEach(([c, e]) => add(`회사 지급일 경계 ${c} 신청`, e, Med.dueFor(c)));

/* ===== [2026-12-09] 앱·서버 의료비 계산이 같은지(같은 규칙이 index.html Med와 gas/Code.gs med*_에 따로 있음) ===== */
{
  const G = loadGas('gas/Code.gs');
  const days = []; for (let t = Date.UTC(2026, 0, 1); t <= Date.UTC(2027, 11, 31); t += 864e5) days.push(new Date(t).toISOString().slice(0, 10));
  add('앱·서버 회사 지급일 2026~2027 전체 날짜에서 같음', [], days.filter(d => Med.dueFor(d) !== G.medDueFor_(d)));
  const co = [{ total: 100000, extra: 20000, incl: false, who: '본인' }, { total: 100000, extra: 20000, incl: true, who: '배우자' }, { total: '', extra: 0, who: '본인' },
    { total: 50000, extra: 80000, incl: false, who: '본인' }, { total: 30000, who: '배우자', cOv: 1234 }];
  const cfgs = [{}, { taxPct: 3.3, spouse: 5000 }, { taxPct: 0, spouse: 0 }];
  add('앱·서버 회사 지원금 15가지 같음', [], cfgs.flatMap((c, ci) => co.map((it, ii) => [ci, ii, Med.coExp(it, c), G.medCoExp_(it, c)])).filter(x => x[2] !== x[3]));
  const items = [
    { id: 'i1', who: '본인', date: '2027-01-05', total: 30000, place: '가짜내과' }, { id: 'i2', who: '본인', date: '2027-01-05', total: 8000, place: '가짜약국' },
    { id: 'i3', who: '본인', date: '2027-01-06', total: 4000, place: '가짜의원' }, { id: 'i4', who: '본인', date: '2027-02-01', total: 12000, vg: 'x', place: '가짜정형외과' },
    { id: 'i5', who: '본인', date: '2027-02-03', total: 3000, vg: 'x', place: '가짜약국' }, { id: 'i6', who: '배우자', date: '2027-01-05', total: 20000, place: '가짜치과' }];
  const claims = [{ id: 'c1', t: 'co', ids: ['i1', 'i2'], st: 'paid', paid: 30000 }, { id: 'c2', t: 'ins', ids: ['i4', 'i5'], st: 'req', exp: 10000 }];
  const pick = o => { const r = {}; Object.keys(o).sort().forEach(k => { const { co, ins, oop, sure } = o[k]; r[k] = { co, ins, oop, sure }; }); return r; };
  add('앱·서버 본인부담 계산 같음(청구·묶음 포함 가짜 예시)', pick(G.medOop_(items, claims, {})), pick(Med.oop(items, claims, {})));
  // 서버 표 = 기준표 공휴일(code.gs v33에서 2026-07-17·2027-07-17·2027-07-19 보충)
  const srvHol = (readFileSync('gas/Code.gs', 'utf8').match(/var MED_HOL_ = \[([^\]]*)\]/) || [])[1] || '';
  results.push(holidayListResult('서버 의료비 공휴일 MED_HOL_ = 기준표 공휴일', srvHol.match(/\d{4}-\d{2}-\d{2}/g) || [], holidayFlat(ref.public)));
}

/* ===== [2026-12-09] 동기화 시험 — 실제 앱(index.html)을 기기 여러 대로 열고, 시트 대신 가짜 서버(Code.gs v32처럼 답함)에 붙여
   받기·합치기·보내기를 끝까지 돌린다. 외부 주소는 모두 막아 실제 시트·서버에 닿지 않는다. 데이터는 가짜 예시. */
const GAS = 'https://script.google.com/macros/s/GOLDEN_FAKE/exec';
function fakeServer(init) {
  const s = { raw: JSON.stringify(init), ver: 's0', n: 0, posts: [], inbox: [], hold: null };
  s.handle = async (route, who) => {
    const req = route.request(), u = new URL(req.url()), act = u.searchParams.get('action');
    const H = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
    const send = o => route.fulfill({ status: 200, headers: H, body: typeof o === 'string' ? o : JSON.stringify(o) });
    if (req.method() === 'POST') {
      const body = req.postData() || '', p = JSON.parse(body);
      if (Array.isArray(p._photoPut)) return send({ ok: true, ph: true, saved: 0, bad: 0, codeVersion: 'v32 (golden)' });
      s.raw = body; s.ver = 's' + (++s.n); s.posts.push(who);
      return send({ ok: true, rev: String(p._rev || ''), length: body.length, ver: s.ver, codeVersion: 'v32 (golden)' });
    }
    if (act === 'meta') return send({ ok: true, meta: true, ver: s.ver, len: s.raw.length, inbox: s.inbox.length ? s.inbox.length + ':' + JSON.stringify(s.inbox).length : '', codeVersion: 'v32 (golden)' });
    if (act === 'phhas') return send({ ok: true, ph: true, fps: [], codeVersion: 'v32 (golden)' });
    if (act) return send({ ok: true });
    const snap = s.raw, inbox = s.inbox.slice();
    if (s.hold && s.hold.who === who) { const h = s.hold; s.hold = null; h.arrived(); await h.wait; }   // 이 기기의 받기 응답만 잠시 붙잡아 "동시 저장"을 만든다
    const o = JSON.parse(snap); if (inbox.length) o.inbox = inbox;
    return send(o);
  };
  s.ids = (k, f = 'items') => { const o = JSON.parse(s.raw); return k === 'expenses' ? (o.expenses || []).map(x => x.id) : ((o[k] || {})[f] || []).map(x => x.id); };
  return s;
}
async function device(browser, srv, who, seed) {
  const root = resolve(process.cwd());
  const ctx = await browser.newContext({ serviceWorkers: 'block' });
  await ctx.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.hostname === 'script.google.com') return srv.handle(route, who);
    if (u.hostname !== 'golden.local') return route.fulfill({ status: 404, body: '' });
    const f = join(root, u.pathname === '/' ? 'index.html' : u.pathname);
    if (existsSync(f) && statSync(f).isFile()) return route.fulfill({ path: f });
    return route.fulfill({ status: 404, body: '' });
  });
  const page = await ctx.newPage(), errs = [];
  page.on('pageerror', e => errs.push(String(e.message || e)));
  await page.addInitScript(([d]) => {
    if (sessionStorage.getItem('golden_seeded')) return; sessionStorage.setItem('golden_seeded', '1');
    localStorage.setItem('meeting_budget_app_v1', JSON.stringify(d));
    localStorage.setItem('srv_info_v1', JSON.stringify({ v: 'v32 (golden)', at: Date.now(), ms: 0 }));
  }, [seed]);
  await page.goto('http://golden.local/index.html', { waitUntil: 'load' });
  await page.waitForTimeout(1200);
  const sync = () => page.evaluate(() => window.AppSync.up(true));
  const local = (key, f = 'items') => page.evaluate(([k, f]) => { const o = JSON.parse(localStorage.getItem(k) || '{}'); return (k === 'meeting_budget_app_v1' ? o.expenses : o[f] || []).map(x => x.id); }, [key, f]);
  return { page, ctx, errs, sync, local };
}
const exp = (id, amount, u) => ({ id, date: '2027-01-08', month: '2027-01', item: '가짜 ' + id, amount, cardType: 'MG', u });
const baseData = extra => ({ cardTypes: ['MG'], budgets: { '2027-01': 300000 }, expenses: [exp('e1', 10000, T(1))].concat(extra || []),
  settings: { sheetUrl: GAS, lastSync: null, autoBackup: false, periodicBackup: false, periodicIntervalMinutes: 60 } });
try {
  await withApp('index.html', async (page0) => {
    const browser = page0.context().browser(), allErrs = [];
    { // ① 두 기기가 거의 동시에 저장: A의 받기 응답을 붙잡은 사이 B가 저장 → A는 B 항목을 모른 채 보냄
      const srv = fakeServer(Object.assign(baseData(), { _rev: 'r0' }));
      const A = await device(browser, srv, 'A', baseData([exp('eA', 7000, '2027-01-08T10:00:02.000Z')]));
      const B = await device(browser, srv, 'B', baseData([exp('eB', 5000, '2027-01-08T10:00:01.000Z')]));
      let release, arrived; const got = new Promise(r => { arrived = r; });
      srv.hold = { who: 'A', arrived, wait: new Promise(r => { release = r; }) };
      const pa = A.sync(); await got;                                  // A의 받기 요청이 서버에 닿은 것을 확인한 뒤(시간 기다리기 아님)
      await B.sync(); release(); await pa;
      await B.sync(); await B.sync();                                   // B의 다음 자동 백업 두 번
      results.push({ name: '동시 저장 뒤에도 B 기기에만 있던 항목이 시트에 올라감', ok: srv.ids('expenses').includes('eB'),
        expected: '시트에 eB 있음', actual: { 시트: srv.ids('expenses'), B기기: await B.local('meeting_budget_app_v1') } });
      allErrs.push(...A.errs, ...B.errs); await A.ctx.close(); await B.ctx.close();
    }
    // ② 등록대기: 시트 '등록대기'에 적힌 줄을 앱이 가져온 뒤 시트 원본에도 올리는지(소비·가이드·쿠폰)
    const inboxCases = [
      ['shop', { id: 'sh_golden1', cat: 'fashion', item: '가짜 셔츠', purchaseDate: '2027-01-08', u: '2027-01-08T01:00:00.000Z' }, 'shopping'],
      ['guide', { id: 'gd_golden1', title: '가짜 가이드', lines: ['가짜 줄'], u: '2027-01-08T01:00:00.000Z' }, 'guide'],
      ['coupon', { id: 'cp_golden1', name: '가짜 쿠폰', exp: '2027-02-28', amt: '', u: '2027-01-08T01:00:00.000Z' }, 'coupons']];
    for (const [kind, item, key] of inboxCases) {
      const srv = fakeServer(Object.assign(baseData(), { _rev: 'r0' }));
      const D = await device(browser, srv, 'D', baseData());
      await D.sync(); await D.sync();                                   // 정리 백업(처음 켤 때 생긴 변경을 올림)
      srv.inbox = [{ kind, item }];
      await D.sync(); await D.sync();
      const r = { name: `등록대기 ${kind} 줄이 앱에 들어온 뒤 시트 원본에도 올라감`, ok: srv.ids(key).includes(item.id),
        expected: '시트 원본에 ' + item.id + ' 있음', actual: { 시트원본: srv.ids(key).includes(item.id), 기기: (await D.page.evaluate(k => localStorage.getItem(k) || '', { shop: 'shopping_history_app_v1', guide: 'guide_v1', coupon: 'coupons_app_v1' }[kind])).includes(item.id) } };
      results.push(r); allErrs.push(...D.errs); await D.ctx.close();
    }
    { // ③ 바뀐 게 없으면 보내지 않음(고칠 때 "계속 보내기"가 생기지 않게 지키는 시험)
      const srv = fakeServer(Object.assign(baseData(), { _rev: 'r0' }));
      const D = await device(browser, srv, 'D', baseData());
      await D.sync(); await D.sync();
      const before = srv.posts.length;
      await D.sync(); await D.sync(); await D.sync();
      add('동기화: 바뀐 게 없으면 세 번 백업해도 보내지 않음', 0, srv.posts.length - before);
      // 위 시험이 "화면용 칸이 달라도 안 보냄"까지 지키는지: 처음 설치 쿠폰은 시트엔 calPending=true, 기기는 백업 뒤 false
      const cpSrv = ((JSON.parse(srv.raw).coupons || {}).items || []).filter(x => x.calPending === true).length;
      const cpDev = await D.page.evaluate(() => ((JSON.parse(localStorage.getItem('coupons_app_v1') || '{}')).items || []).filter(x => x.calPending === true).length);
      add('동기화: 쿠폰 캘린더 표시(calPending)가 기기·시트에서 달라도 보내지 않음(시험 조건 확인)', true, cpSrv > 0 && cpDev === 0);
      allErrs.push(...D.errs); await D.ctx.close();
    }
    add('동기화 시험 중 화면 오류 없음', [], allErrs);
  }, { waitMs: 300 });
} catch (e) {
  results.push({ name: '동기화 시험 실행', ok: false, expected: '실행됨', actual: String(e && e.message || e).slice(0, 300) });
}

report(results);
