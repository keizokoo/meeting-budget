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

/* ===== [2026-12-10-d] 연차 연도 = 3월 1일 ~ 다음 해 2월 말일(index.html // <LVCALC>) — 가짜 연차 =====
   손계산: 2027-02-28 → 2026년도 · 2027-03-01 → 2027년도 · 2026-01-15 → 2025년도. 2027년도 끝 = 2028-02-29(윤년), 2026년도 끝 = 2027-02-28.
   2026년도, 오늘 2026-12-31: 03-02 종일 1 + 12-31 반차 0.5(오늘 = 사용) = 사용 1.5 · 2027-02-26 종일 = 예정 1
   (2027-03-02는 2027년도, 2026-02-27은 2025년도라 빠짐) */
{
  const lb = [...html.matchAll(/\/\/ <LVCALC>([\s\S]*?)\/\/ <\/LVCALC>/g)].map(m => m[1]);
  add('연차 계산 구간(<LVCALC>)을 찾음', 1, lb.length);
  const lc = { console: { log() {}, warn() {}, error() {} } }; vm.createContext(lc);
  vm.runInContext('//' + (lb[0] || '') + '\n;globalThis.__lv = typeof LvCalc !== "undefined" ? LvCalc : null;', lc);
  const L = lc.__lv;
  add('연차 연도 판정(2월 말·3월 1일·1월)', [2026, 2027, 2025], L && ['2027-02-28', '2027-03-01', '2026-01-15'].map(L.yearOf));
  add('연차 연도 기간(윤년 2월 포함)', ['2027-03-01', '2028-02-29', '2027-02-28'], L && [L.range(2027).from, L.range(2027).to, L.range(2026).to]);
  const it = [{ date: '2026-03-02', days: 1 }, { date: '2026-12-31', days: 0.5 }, { date: '2027-02-26', days: 1 }, { date: '2027-03-02', days: 1 }, { date: '2026-02-27', days: 1 }];
  add('연차 연도 합계(사용·예정)', { used: 1.5, sched: 1 }, L && JSON.parse(JSON.stringify(L.sum(it, 2026, '2026-12-31'))));
}

/* ===== [2026-12-10] 연차 예정 알림(서버 leaveAlertPlans_) — 가짜 연차 =====
   손계산: 오늘 2027-01-08. 2027-01-01이 금요일 → 2027-03-15 월요일, 2027-01-09 토요일.
   기본 N=1: 03-15 연차 → 알림 03-14 · 01-09 반차 → 알림 01-08(오늘, 포함) · 01-08(오늘=사용)·삭제 기록·날짜 형식 틀림은 제외
   N=3: 03-15 → 03-12 · 01-09 → 01-06(오늘 전이라 제외) / N=0 → 알림 없음 */
{
  const G = loadGas('gas/Code.gs');
  const lv = al => ({ cfg: al == null ? { u: '' } : { u: '', al }, del: { lv_d: '2027-01-01T00:00:00Z' }, items: [
    { id: 'lv_a', date: '2027-03-15', days: 1, memo: '가짜 여행' }, { id: 'lv_b', date: '2027-01-08', days: 1, memo: '' },
    { id: 'lv_c', date: '2027-01-09', days: 0.5, memo: '' }, { id: 'lv_d', date: '2027-02-01', days: 1, memo: '' }, { id: 'lv_e', date: '2027-2-3', days: 1 }] });
  const sh = ps => ps.map(p => [p.k, p.date, p.title]);
  add('연차 알림: 기본 1일 전(오늘·삭제·형식 틀림 제외)', [['lv:lv_a', '2027-03-14', '🏖 [내일 연차] 3/15(월) 가짜 여행'], ['lv:lv_c', '2027-01-08', '🏖 [내일 반차] 1/9(토)']], sh(G.leaveAlertPlans_(lv(), '2027-01-08')));
  add('연차 알림: 3일 전(알림일이 지난 건 제외)', [['lv:lv_a', '2027-03-12', '🏖 [3일 뒤 연차] 3/15(월) 가짜 여행']], sh(G.leaveAlertPlans_(lv(3), '2027-01-08')));
  add('연차 알림: 끄기(0)', [], sh(G.leaveAlertPlans_(lv(0), '2027-01-08')));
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

/* ===== [2026-12-10] 카드 실적 — 공통 알림 파서 사본(NP_parseCard) + CARDCALC(실적·혜택 제외 판정). 가짜 카드·가짜 문자만 =====
   카드 설정 값(구간·제외 단어·혜택 규칙)은 실제 앱에선 데이터로 들어옴 — 여기 값은 시험용 가짜 예시. */
{
  const cc = { console: { log() {}, warn() {}, error() {} } };
  vm.createContext(cc);
  const npb = (() => { const a = html.indexOf('/* <NOTIF-PARSER>'), b = html.indexOf('/* </NOTIF-PARSER> */'); return a >= 0 && b > a ? html.slice(a, b) : ''; })();
  vm.runInContext(npb + '\n;\n' + blk('CARDCALC') + '\n;globalThis.__c = { P: typeof NP_parseCard !== "undefined" ? NP_parseCard : null, C: typeof CardCalc !== "undefined" ? CardCalc : null };', cc);
  const { P, C } = cc.__c;
  add('카드 구간(NOTIF-PARSER 사본·CARDCALC)을 찾음', [true, true], [!!P, !!C]);
  const R = '2026-12-10T03:00:00.000Z';   // 받은 시각(가짜)
  /* 손계산 — 승인 문자: 하나 + 가린 번호 1*1* / 일시불 앞 12,000원(누적 금액은 무시) / 12/10 12:30 / 시각 다음 줄 = 가맹점 */
  const ap = P('[Web발신]\n하나(1*1*)승인\n홍*동\n12,000원 일시불\n12/10 12:30\n가짜국밥\n누적***원', R);
  add('카드 문자: 승인 읽기(카드·금액·날짜·시각·가맹점 모두 확실)', ['하나|1*1*', 12000, '2026-12-10', '12:30', '가짜국밥', false, true],
    [ap.key, ap.amt, ap.date, ap.time, ap.merch, ap.cancel, ap.sure.card && ap.sure.amt && ap.sure.date && ap.sure.merch]);
  const cp1 = P('[Web발신]\nKB국민카드2*2*취소\n홍*동님\n86,000원\n12/10 21:03\n가짜한우', R);
  add('카드 문자: 취소 읽기', ['KB국민|2*2*', 86000, true, '가짜한우'], [cp1.key, cp1.amt, cp1.cancel, cp1.merch]);
  const sh = P('신한카드(4*4*)승인 홍*동 38,000원(일시불)12/10 12:31 가짜약국 누적***원', R);
  add('카드 문자: 한 줄 문자(괄호 일시불)', ['신한|4*4*', 38000, '12:31', '가짜약국'], [sh.key, sh.amt, sh.time, sh.merch]);
  add('카드 문자: 1월 1일에 받은 12/31 문자 = 작년', '2026-12-31', P('[Web발신]\n하나(1*1*)승인\n9,900원 일시불\n12/31 23:50\n가짜몰', '2027-01-01T00:30:00.000Z').date);
  add('카드 문자: 승인 거절은 결제 아님', true, P('[Web발신]\n하나(1*1*)승인거절 한도초과 12,000원 12/10 12:30 가짜', R).reject);
  /* 가짜 카드 3장(값은 시험용) */
  const MG = { id: 'mg', tiers: [300000, 600000, 1000000], basis: 'month', excl: ['관리비', '국세', '상품권', '충전'], pats: ['하나|1*1*'] };
  const BIZ = { id: 'bz', tiers: [300000, 400000, 800000], basis: 'month', excl: ['관리비'], pats: ['KB국민|2*2*'],
    rule: { label: 'Biz Favorite', minPrev: 400000, minTx: 10000, tiers: [400000, 800000], areas: [
      { name: '주유', cats: ['gas_skgs'], cap: 'spend', caps: [200000, 300000] },
      { name: '할인점', cats: ['mart'], rate: 15, cap: 'won', caps: [15000, 20000] },
      { name: '인터넷쇼핑몰', cats: ['online6'], rate: 15, cap: 'won', caps: [15000, 20000] }] } };
  const WD = { id: 'wd', tiers: [400000, 800000, 1200000], basis: 'month', excl: ['관리비'], pats: ['하나|3*3*'],
    rule: { label: '원더 할인', minPrev: 400000, tiers: [400000, 800000, 1200000], areas: [
      { name: '음식점 DAY', cats: ['food_day'], rate: 5, caps: [4000, 6000, 10000] }, { name: '음식점 NIGHT', cats: ['food_night'], rate: 5, caps: [4000, 6000, 10000] },
      { name: '딜리버리', cats: ['deliv'], rate: 5, caps: [4000, 6000, 10000] }, { name: '편의점', cats: ['cvs'], rate: 5, caps: [4000, 8000, 12000] },
      { name: '네이버쇼핑', cats: ['naver'], rate: 5, caps: [4000, 6000, 10000] }, { name: '병원/약국', cats: ['hosp'], rate: 10, caps: [4000, 6000, 10000] },
      { name: '간편결제', cats: ['easy'], rate: 5, caps: [4000, 6000, 10000] }] } };
  /* [2026-12-11] 가맹점 분류 보강(카드사 거래내역은 이름이 잘려 옴) — 가짜 가맹점만 */
  add('분류: 잘린 병원 이름(…정형외·한의·한방)은 병원', [true, true, true], ['가짜H정형외', '가짜한의', '가짜한방'].map(m => C.cats({ merch: m }).indexOf('hosp') >= 0));
  add('분류: 쿠페이·쿠팡페이는 간편결제', [true, true], ['가짜쿠페이몰', '가짜쿠팡페이'].map(m => C.cats({ merch: m }).indexOf('easy') >= 0));
  add('분류: 시각 있는 음식점(문자) 판정은 그대로', [['food', 'food_day'], ['food', 'food_night'], ['food']], [C.cats({ merch: '가짜국밥', time: '12:30' }), C.cats({ merch: '가짜국밥', time: '19:00' }), C.cats({ merch: '가짜국밥' })]);
  add('시각 모름 칩: 시각·영역 없는 음식점만, DAY/NIGHT 영역이 있는 카드만', [['음식점 DAY', '음식점 NIGHT'], null, null, null, null],
    [C.needTime(WD, { st: 'ok', merch: '가짜국밥' }), C.needTime(WD, { st: 'ok', merch: '가짜국밥', time: '12:00' }), C.needTime(WD, { st: 'ok', merch: '가짜국밥', area: '음식점 DAY' }), C.needTime(MG, { st: 'ok', merch: '가짜국밥' }), C.needTime(WD, { st: 'ok', merch: '가짜편의점 CU' })]);
  let n = 0; const tx = (card, date, time, amt, merch, o) => Object.assign({ id: 't' + (++n), card, st: 'ok', date, time, amt, merch }, o || {});
  const rows = p => p.rows.map(r => [r.inc, r.area, r.ben]);
  add('카드 찾기: 처음 보는 끝번호는 못 찾음(→ 대기함)', ['mg', ''], [C.resolve([MG, BIZ, WD], '하나|1*1*'), C.resolve([MG, BIZ, WD], '하나|9*9*')]);
  /* 손계산 — 관리비 제외: 가짜아파트관리비 200,000(제외) + 가짜식당 100,000 ⇒ 실적 100,000 */
  const pm = C.perf(MG, [tx('mg', '2027-02-03', '09:00', 200000, '가짜아파트관리비'), tx('mg', '2027-02-04', '12:00', 100000, '가짜식당')], [], '2027-02');
  add('실적: 관리비는 자동 제외', [100000, '실적 제외 항목: 관리비'], [pm.sum, pm.rows[0].why]);
  /* 손계산 — 취소: 50,000 승인 + 같은 금액 취소 ⇒ 원 결제를 찾아 둘 다 실적에서 빠짐 ⇒ 30,000만 남음 */
  { const a1 = tx('mg', '2027-02-05', '19:00', 50000, '가짜한우'), a2 = tx('mg', '2027-02-06', '12:00', 30000, '가짜분식'), c1 = tx('mg', '2027-02-05', '21:00', 50000, '가짜한우', { cancel: true });
    const oid = C.findCancel([a1, a2, c1], c1); a1.link = c1.id; c1.link = a1.id;
    add('취소: 같은 결제를 찾아 실적에서 뺌', [a1.id, 30000], [oid, C.perf(MG, [a1, a2, c1], [], '2027-02').sum]); }
  add('구독: 가맹점이 구독 이름과 맞으면 그 구독', 's1', C.subMatch([{ id: 's0', name: '가짜뮤직', active: true }, { id: 's1', name: '가짜플릭스', active: true }], { merch: '가짜플릭스' }));
  /* [2026-12-12] 구독·보험 카드 자동 매칭 — 가짜 항목·가짜 결제만. 예정일 ±3일 · 금액(표시/실부담) · 키워드 · 한 결제는 한 항목에만 */
  { const E = (key, due, kws, amts) => ({ key, due, kws, amts, cardId: '' }), T = (id, date, amt, merch, o) => Object.assign({ id, st: 'ok', date, amt, merch, card: 'mg' }, o || {});
    const sa = (es, ts) => { const r = C.subAuto(es, ts); return { auto: r.auto.map(x => x.key + '=' + x.txId), ask: r.ask.map(x => x.key + ':' + x.why + ':' + x.txIds.join('+')) }; };
    add('구독 매칭: 이름·예정일 ±3일·금액이 맞으면 자동', { auto: ['a|2027-03=t1'], ask: [] }, sa([E('a|2027-03', '2027-03-11', ['가짜통신'], [16500])], [T('t1', '2027-03-12', 16500, '가짜통신-자동납부')]));
    add('구독 매칭: 4일 벗어나면 후보 아님', { auto: [], ask: [] }, sa([E('a|2027-03', '2027-03-11', ['가짜통신'], [16500])], [T('t1', '2027-03-15', 16500, '가짜통신-자동납부')]));
    add('구독 매칭: 실부담 금액(할인 뒤)도 일치로 봄', { auto: ['a|2027-03=t1'], ask: [] }, sa([E('a|2027-03', '2027-03-13', ['가짜플릭스'], [6500, 3250])], [T('t1', '2027-03-13', 3250, '가짜플릭스')]));
    add('구독 매칭: 금액이 다르면 자동 체크 않고 확인 필요', { auto: [], ask: ['a|2027-03:amt:t1'] }, sa([E('a|2027-03', '2027-03-11', ['가짜통신'], [16500])], [T('t1', '2027-03-11', 17000, '가짜통신-자동납부')]));
    add('구독 매칭: 같은 금액 후보가 2개면 확인 필요', { auto: [], ask: ['a|2027-03:multi:t1+t2'] }, sa([E('a|2027-03', '2027-03-11', ['가짜통신'], [16500])], [T('t1', '2027-03-10', 16500, '가짜통신'), T('t2', '2027-03-12', 16500, '가짜통신')]));
    add('구독 매칭: 한 결제는 한 항목에만(같은 금액 두 항목 → 둘 다 확인 필요)', { auto: [], ask: ['a|2027-03:multi:t1', 'b|2027-03:multi:t1'] },
      sa([E('a|2027-03', '2027-03-11', ['가짜통신'], [16500]), E('b|2027-03', '2027-03-11', ['가짜통신'], [16500])], [T('t1', '2027-03-11', 16500, '가짜통신')]));
    add('구독 매칭: 같은 가맹점이라도 금액이 다른 두 항목은 각자 자동', { auto: ['a|2027-03=t1', 'b|2027-03=t2'], ask: [] },
      sa([E('a|2027-03', '2027-03-05', ['가짜화재'], [61200]), E('b|2027-03', '2027-03-05', ['가짜화재'], [13420])], [T('t1', '2027-03-07', 61200, '가짜화재해상'), T('t2', '2027-03-07', 13420, '가짜화재해상'), T('t3', '2027-03-07', 99999, '가짜화재해상')]));
    add('구독 매칭: 취소된 결제는 후보가 아님', { auto: [], ask: [] }, sa([E('a|2027-03', '2027-03-11', ['가짜통신'], [16500])], [T('t1', '2027-03-11', 16500, '가짜통신', { link: 't9' })]));
    add('구독 매칭: 가맹점이 다르면 후보 아님', { auto: [], ask: [] }, sa([E('a|2027-03', '2027-03-11', ['가짜통신'], [16500])], [T('t1', '2027-03-11', 16500, '전혀다른가게')]));
    add('키워드: 이름에서 자동 + 별칭(SKT↔SK텔레콤, 넷플릭스↔NETFLIX)', [true, true, true], [C.subKw({ name: 'SKT가짜폰' }).indexOf('sk텔레콤') >= 0, C.subKw({ name: '넷플릭스(가짜)' }).indexOf('netflix') >= 0, C.subKw({ name: '가짜뮤직' }).indexOf('가짜뮤직') >= 0]);
    add('키워드: 직접 적으면 그것만', ['가짜상호', '가짜b'], C.subKw({ name: 'SKT', kw: '가짜상호, 가짜B' }));
    add('카드 아닌 결제수단은 제외(계좌·현금·빈칸)', [true, true, true, false], ['계좌이체', '현금', '', 'MG'].map(c => C.subNonCard(c))); }
  add('회의비 강조: 평일 식당·카페만(주말·주유는 아님)', [true, true, false, false], [C.mtHint({ date: '2027-02-04', merch: '가짜국밥' }), C.mtHint({ date: '2027-02-04', merch: '가짜커피' }), C.mtHint({ date: '2027-02-06', merch: '가짜국밥' }), C.mtHint({ date: '2027-02-04', merch: 'SK가짜주유소' })]);
  /* 손계산 — Biz: 1월 일반 결제 39만/41만 → 2월 이마트 가짜점 50,000
     39만 = 전월 40만 미만 → 적립 없음 → 실적 포함(50,000) / 41만 → 15% 적립 7,500(한도 1.5만 안) → 실적 제외(0) */
  const bizPrev = a => tx('bz', '2027-01-10', '12:00', a, '가짜백화점');
  add('Biz: 전월 39만 → 적립 없음(실적 포함) / 41만 → 적립 받은 결제 제외', [50000, 0],
    [C.perf(BIZ, [bizPrev(390000), tx('bz', '2027-02-02', '12:00', 50000, '이마트 가짜점')], [], '2027-02').sum, C.perf(BIZ, [bizPrev(410000), tx('bz', '2027-02-02', '12:00', 50000, '이마트 가짜점')], [], '2027-02').sum]);
  /* 손계산 — 건당 1만원 이상만 적립: 9,000 → 포함 / 10,000 → 1,500 적립 → 제외 ⇒ 실적 9,000 */
  const pb2 = C.perf(BIZ, [bizPrev(410000), tx('bz', '2027-02-02', '12:00', 9000, '홈플러스 가짜점'), tx('bz', '2027-02-03', '12:00', 10000, '홈플러스 가짜점')], [], '2027-02');
  add('Biz: 건당 9천원은 포함·1만원은 적립(제외)', [9000, [true, false]], [pb2.sum, pb2.rows.map(r => r.inc)]);
  /* 손계산 — 한도 1.5만점: 80,000×15% = 12,000(제외) → 30,000×15% = 4,500 중 남은 3,000(제외, 한도 다 씀) → 20,000 포함 ⇒ 실적 20,000 */
  const pb3 = C.perf(BIZ, [bizPrev(410000), tx('bz', '2027-02-02', '10:00', 80000, '롯데마트 가짜점'), tx('bz', '2027-02-03', '10:00', 30000, '롯데마트 가짜점'), tx('bz', '2027-02-04', '10:00', 20000, '롯데마트 가짜점')], [], '2027-02');
  add('Biz: 할인점 한도 소진 전 제외·소진 후 포함', [20000, [[false, '할인점', 12000], [false, '할인점', 3000], [true, '할인점', 0]]], [pb3.sum, rows(pb3)]);
  /* 손계산 — 전월 81만(80만 이상 구간) → 한도 2만점: 120,000×15% = 18,000 → 20,000×15% = 3,000 중 남은 2,000 → 10,000 포함 ⇒ 실적 10,000 */
  const pb4 = C.perf(BIZ, [bizPrev(810000), tx('bz', '2027-02-02', '10:00', 120000, '이마트 가짜점'), tx('bz', '2027-02-03', '10:00', 20000, '이마트 가짜점'), tx('bz', '2027-02-04', '10:00', 10000, '이마트 가짜점')], [], '2027-02');
  add('Biz: 80만 이상 구간은 한도 2만점', [10000, [12000 + 6000, 2000, 0]], [pb4.sum, pb4.rows.map(r => r.ben)]);
  /* 손계산 — 할인점 온라인몰(이마트몰)은 적립 제외 → 실적 포함 50,000 / SK 주유 월 20만원까지: 150,000(제외) + 100,000(남은 50,000 → 제외) + 30,000(포함) ⇒ 50,000 + 30,000 = 80,000 */
  const pb5 = C.perf(BIZ, [bizPrev(410000), tx('bz', '2027-02-02', '10:00', 50000, '이마트몰'), tx('bz', '2027-02-03', '10:00', 150000, 'SK에너지 가짜주유소'), tx('bz', '2027-02-04', '10:00', 100000, 'SK에너지 가짜주유소'), tx('bz', '2027-02-05', '10:00', 30000, 'SK에너지 가짜주유소')], [], '2027-02');
  add('Biz: 할인점 온라인몰은 실적 포함 · 주유는 월 20만원 결제분까지 제외', [80000, [true, false, false, true]], [pb5.sum, pb5.rows.map(r => r.inc)]);
  /* 손계산 — 원더(전월 41만 → 구간 40만): 편의점 한도 4,000
     CU 50,000 → 2,500(제외) · GS25 40,000 → 2,000 중 남은 1,500(제외, 한도 다 씀) · 세븐일레븐 10,000 → 포함
     국밥 16:59 = 음식점 DAY 1,000(제외) · 17:00 = 음식점 NIGHT 1,000(제외)
     네이버페이로 CU 30,000 = 편의점 영역(개별 영역 우선, 간편결제 아님) → 편의점 한도 다 씀 → 포함 ⇒ 실적 10,000 + 30,000 = 40,000 */
  const wPrev = a => tx('wd', '2027-01-10', '12:00', a, '가짜백화점');
  const pw = C.perf(WD, [wPrev(410000), tx('wd', '2027-02-01', '10:00', 50000, 'CU 가짜점'), tx('wd', '2027-02-02', '10:00', 40000, 'GS25 가짜점'), tx('wd', '2027-02-03', '10:00', 10000, '세븐일레븐 가짜점'),
    tx('wd', '2027-02-04', '16:59', 20000, '가짜국밥'), tx('wd', '2027-02-04', '17:00', 20000, '가짜국밥'), tx('wd', '2027-02-05', '12:00', 30000, 'CU 가짜역점', { pay: '네이버페이' })], [], '2027-02');
  add('원더: 편의점 한도 소진 전·후', [[false, '편의점', 2500], [false, '편의점', 1500], [true, '편의점', 0]], rows(pw).slice(0, 3));
  add('원더: 17:00 경계(16:59 = DAY, 17:00 = NIGHT)', ['음식점 DAY', '음식점 NIGHT'], [pw.rows[3].area, pw.rows[4].area]);
  add('원더: 네이버페이로 편의점 결제 = 편의점 영역(개별 영역 우선)', ['편의점', true], [pw.rows[5].area, pw.rows[5].inc]);
  add('원더: 실적 합계·편의점 한도 표시', [40000, 4000, 4000], [pw.sum, pw.areas.find(a => a.name === '편의점').used, pw.areas.find(a => a.name === '편의점').cap]);
  /* 손계산 — 원더 전월 39만 → 혜택 없음 → CU 50,000·국밥 20,000 모두 포함 ⇒ 70,000 */
  add('원더: 전월 39만이면 혜택 없음(전부 실적 포함)', 70000, C.perf(WD, [wPrev(390000), tx('wd', '2027-02-01', '10:00', 50000, 'CU 가짜점'), tx('wd', '2027-02-04', '12:00', 20000, '가짜국밥')], [], '2027-02').sum);
  /* 손계산 — 카드사 확인값(전월 말일 기준 39만)이 앱 추정(41만)보다 우선 → 혜택 없음 → 50,000 포함 */
  add('원더: 카드사 확인값이 전월 실적 추정보다 우선', 50000, C.perf(WD, [wPrev(410000), tx('wd', '2027-02-01', '10:00', 50000, 'CU 가짜점')], [{ card: 'wd', month: '2027-01', amt: 390000, asOf: '2027-01-31' }], '2027-02').sum);
  /* 손계산 — 칩으로 직접 정함: 자동 제외(관리비)를 '포함'으로 ⇒ 200,000 */
  add('칩으로 직접 정한 값이 자동 판정보다 우선', 200000, C.perf(MG, [tx('mg', '2027-02-03', '09:00', 200000, '가짜아파트관리비', { inPerf: true })], [], '2027-02').sum);
  /* 손계산 — 3개월 평균: 12월 30만·1월 0·2월 60만 ⇒ (30+0+60)/3 = 30만 */
  add('3개월 평균 기준 카드', 300000, C.cardState({ id: 'cj', tiers: [300000], basis: 'avg3', excl: [] }, [tx('cj', '2026-12-10', '', 300000, '가짜'), tx('cj', '2027-02-10', '', 600000, '가짜')], [], '2027-02').base);
}
/* ===== [2026-12-12] 구독·보험 카드 자동 체크 — 실제 앱에서(가짜 항목·가짜 결제): 자동 체크 → 직접 해제는 같은 달 다시 안 켬 → 승인 → 취소된 결제는 체크 풀림 ===== */
try {
  await withApp('index.html', async (page, errs) => {
    await page.clock.setFixedTime(new Date('2026-12-12T03:00:00Z'));
    const U = '2026-12-01T00:00:00.000Z';
    const subs = { items: [
      { id: 'sa', name: '가짜통신', day: 11, amount: 16500, cat: '통신', card: '가짜카드', u: U }, { id: 'sb', name: '가짜플릭스', day: 13, amount: 9900, cat: '구독', card: '가짜카드', u: U },
      { id: 'sc', name: '가짜계좌납부', day: 11, amount: 16500, cat: '통신', card: '계좌이체', u: U }, { id: 'sd', name: '가짜뮤직', day: 12, amount: 5000, cat: '구독', card: '가짜카드', u: U }, { id: 'se', name: '가짜클라우드', day: 8, amount: 2900, cat: '구독', card: '가짜카드', u: U }],
      pays: [{ id: 'se|2026-12', itemId: 'se', month: '2026-12', amount: '', done: true, u: U }], cfg: {}, del: {} };   /* se: 예전 방식으로 이미 체크된 달 */
    const tx = (id, date, amt, merch) => ({ id, card: 'cd_x', iss: '', key: '', date, time: '', amt, merch, pay: '', raw: '', src: '', st: 'ok', why: '', cancel: false, link: '', inPerf: null, area: '', mt: '', sub: '', foreign: false, recv: U, u: U });
    const cards = { cards: [{ id: 'cd_x', iss: '', name: '가짜카드', pats: [], tiers: [], basis: 'month', excl: [], mt: '', u: U }], txs: [tx('t5', '2026-12-08', 2900, '가짜클라우드'), tx('t1', '2026-12-11', 16500, '가짜통신-자동납부'), tx('t2', '2026-12-12', 9000, '가짜플릭스'), tx('t3', '2026-12-12', 5000, '가짜뮤직'), tx('t4', '2026-12-11', 5000, '가짜뮤직')], refs: [], del: {} };
    await page.evaluate(({ subs, cards }) => { localStorage.setItem('subscriptions_v1', JSON.stringify(subs)); localStorage.setItem('card_perf_v1', JSON.stringify(cards)); }, { subs, cards });
    await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(800);
    const r = await page.evaluate(async () => {
      const A = window.AppCardPerf, out = {}, SB = () => A.subState(), P = id => SB().pays.find(p => p.id === id + '|2026-12');
      const wait = () => new Promise(res => setTimeout(res, 150));
      A.subSync(); await wait();
      out.auto = [P('sa') && P('sa').done, P('sa') && P('sa').auto && P('sa').auto.tx, !!P('sc')];   /* 가짜통신 자동 · 계좌이체 항목은 제외 */
      out.ask = Object.keys(A.subAsk()).sort().map(k => k + ':' + A.subAsk()[k].why);                    /* 금액 다른 플릭스(amt) · 같은 금액 뮤직 2건(multi) */
      out.legacy = [P('se').done, P('se').auto && P('se').auto.tx];                                       /* 이미 체크된 달: 체크 그대로 + 근거 결제 표시만 붙음 */
      A.subToggle('sa'); await wait(); A.subSync(); await wait();                                        /* 직접 해제 → 다시 안 켜짐 */
      out.off = [P('sa').done, P('sa').off, P('sa').auto];
      A.subApprove('sb', 't2'); await wait();
      out.appr = [P('sb').done, P('sb').auto && P('sb').auto.by, Object.keys(A.subAsk()).indexOf('sb|2026-12') < 0];
      A.subApprove('sd', 't3'); await wait(); A.subSync(); await wait();
      out.dup = [P('sd').auto.tx, A.state().txs.find(t => t.id === 't3').sub];                            /* 한 번 쓴 결제는 다른 항목에 안 씀 */
      const t = A.state().txs.find(x => x.id === 't3'); t.link = 'tc'; A.subSync(); await wait();         /* 근거 결제가 취소되면 체크 풀림 */
      out.cancel = [P('sd').done, P('sd').off, P('sd').auto && P('sd').auto.tx];   /* 풀린 뒤 남은 같은 금액 결제(t4)가 하나뿐이라 그쪽으로 다시 자동 */
      return out;
    });
    add('구독 자동 체크 앱 시험: 자동 체크·카드 아닌 결제수단 제외', [true, 't1', false], r.auto);
    add('구독 자동 체크 앱 시험: 예전에 체크된 달은 체크 그대로 두고 카드 근거만 표시', [true, 't5'], r.legacy);
    add('구독 자동 체크 앱 시험: 금액 다름·후보 여럿은 확인 필요', ['sb|2026-12:amt', 'sd|2026-12:multi'], r.ask);
    add('구독 자동 체크 앱 시험: 직접 해제하면 같은 달 다시 안 켬', [false, true, null], r.off);
    add('구독 자동 체크 앱 시험: 승인하면 체크', [true, 'ok', true], r.appr);
    add('구독 자동 체크 앱 시험: 쓴 결제는 한 항목에만', ['t3', 'sd|2026-12'], r.dup);
    add('구독 자동 체크 앱 시험: 결제가 취소되면 체크가 풀리고(직접 해제 아님) 남은 결제로 다시 맞춤', [true, false, 't4'], r.cancel);
    if (errs.length) add('구독 자동 체크 앱 시험: 화면 오류 없음', [], errs);
  });
} catch (e) { add('구독 자동 체크 앱 시험 실행', 'ok', String(e && e.message || e).slice(0, 160)); }
/* ===== [2026-12-10] 카드 실적 — 실제 앱에서 등록대기(카드 설정) → 문자 넣기 → 처음 보는 번호 고르기 → 회의비로 → 취소 → 구독 결제됨 ===== */
try {
  await withApp('index.html', async (page, errs) => {
    await page.clock.setFixedTime(new Date('2026-12-12T03:00:00Z'));   /* 구독 자동 체크는 오늘 기준 이번·지난달만 보므로 시험 날짜를 고정 */
    const r = await page.evaluate(async () => {
      const U = '2027-01-01T00:00:00.000Z', X = window.AppExtras, A = window.AppCardPerf, out = {};
      X.importSync({ inbox: [
        { kind: 'cardcfg', item: { id: 'cd_g_mg', iss: '하나', name: '가짜 MG', pats: ['하나|1*1*'], tiers: [300000, 600000], excl: ['관리비'], u: U } },
        { kind: 'cardcfg', item: { id: 'cd_g_kb', iss: 'KB국민', name: '가짜 KB', pats: [], tiers: [300000], excl: [], u: U } },
        { kind: 'cardref', item: { card: '가짜 MG', month: '2026-12', amt: 123000, asOf: '2026-12-15', u: U } }],
        subs: { items: [{ id: 'sb_g1', name: '가짜플릭스', day: 10, amount: 9900, cat: '구독', card: '가짜 MG', u: U }], pays: [], cfg: {}, del: {} } });
      const R = '2026-12-10T03:00:00.000Z';
      out.r1 = A.ingest([
        { id: 'g1', recv: R, text: '[Web발신]\n하나(1*1*)승인\n홍*동\n86,000원 일시불\n12/10 12:30\n가짜국밥\n누적***원' },
        { id: 'g2', recv: R, text: '[Web발신]\n하나(1*1*)승인\n홍*동\n9,900원 일시불\n12/10 08:05\n가짜플릭스' },
        { id: 'g3', recv: R, text: '[Web발신]\n하나(1*1*)승인\n홍*동\n200,000원 일시불\n12/10 09:10\n가짜아파트관리비' },
        { id: 'g4', recv: R, text: '[Web발신]\nKB국민카드2*2*승인\n홍*동님\n38,000원 일시불\n12/10 13:05\n가짜초밥' },
        { id: 'g1', recv: R, text: '(같은 id 다시)' }]);
      const S = () => A.state(), T = id => S().txs.find(t => t.id === 'ct_' + id);
      out.st = ['g1', 'g2', 'g3', 'g4'].map(i => T(i).st);
      A.pick('ct_g4', 'cd_g_kb');
      out.picked = [T('g4').st, S().cards.find(c => c.id === 'cd_g_kb').pats];
      A.toMeeting('ct_g1');
      const mtId = T('g1').mt; out.mtIn = window.AppMeeting.list().some(e => e.id === mtId && e.amount === 86000);
      out.r2 = A.ingest([{ id: 'g5', recv: R, text: '[Web발신]\n하나(1*1*)취소\n홍*동\n86,000원\n12/10 21:03\n가짜국밥' }]);
      out.mtGone = !window.AppMeeting.list().some(e => e.id === mtId);
      out.link = [T('g1').link, T('g5').link];
      out.sum = A.perf('cd_g_mg', '2026-12').sum;
      await new Promise(res => setTimeout(res, 400));   /* 자동 체크는 문자 처리 직후 한 번 따로 돌아요 */
      out.sub = ((X.exportSync().subs || {}).pays || []).filter(p => p.itemId === 'sb_g1' && p.month === '2026-12' && p.done).length;
      out.ref = S().refs.map(x => [x.card, x.month, x.amt]);
      out.sync = Object.keys(X.exportSync().cards || {}).sort();
      return out;
    });
    /* 손계산 — g1 국밥 86,000·g2 구독 9,900·g3 관리비(제외)는 자동 등록, g4는 처음 보는 KB 번호 → 대기 → 고르면 등록·번호 기억.
       g1을 회의비로 → 취소 문자 g5 → g1과 연결되고 회의비에서도 빠짐. MG 12월 실적 = 9,900(구독)만 */
    add('카드 실적 앱 시험: 자동 등록·대기함', [{ ok: 3, wait: 1, cancel: 0, dup: 1, skip: 0 }, ['ok', 'ok', 'ok', 'wait']], [r.r1, r.st]);
    add('카드 실적 앱 시험: 처음 보는 번호를 고르면 등록·기억', ['ok', ['KB국민|2*2*']], r.picked);
    add('카드 실적 앱 시험: 회의비로 → 취소 문자면 실적·회의비 모두에서 빠짐', [true, { ok: 0, wait: 0, cancel: 1, dup: 0, skip: 0 }, true, ['ct_g5', 'ct_g1'], 9900], [r.mtIn, r.r2, r.mtGone, r.link, r.sum]);
    add('카드 실적 앱 시험: 구독 결제됨·카드사 확인값·동기화 묶음', [1, [['cd_g_mg', '2026-12', 123000]], ['cards', 'del', 'refs', 'txs']], [r.sub, r.ref, r.sync]);
    add('카드 실적 앱 시험 중 화면 오류 없음', [], errs);
  }, { waitMs: 800 });
} catch (e) {
  results.push({ name: '카드 실적 앱 시험 실행', ok: false, expected: '실행됨', actual: String(e && e.message || e).slice(0, 300) });
}

/* ===== [2026-12-11] 카드 거래내역 등록대기(cardtx) — 가짜 카드·가짜 가맹점·가짜 금액만 ===== */
try {
  await withApp('index.html', async (page, errs) => {
    const r = await page.evaluate(async () => {
      const U1 = '2027-03-01T00:00:00.000Z', U2 = '2027-03-02T00:00:00.000Z', X = window.AppExtras, A = window.AppCardPerf, out = {};
      const rule = { label: '가짜혜택', minPrev: 400000, tiers: [400000], areas: [
        { name: '음식점 DAY', cats: ['food_day'], rate: 5, caps: [10000] }, { name: '음식점 NIGHT', cats: ['food_night'], rate: 5, caps: [10000] },
        { name: '병원/약국', cats: ['hosp'], rate: 10, caps: [10000] }, { name: '간편결제', cats: ['easy'], rate: 5, caps: [10000] }] };
      const cfg = { kind: 'cardcfg', item: { id: 'cd_x1', iss: '하나', name: '가짜 원더', pats: ['하나|7*7*'], tiers: [400000], basis: 'month', excl: [], rule, u: U1 } };
      const ref = { kind: 'cardref', item: { card: '가짜 원더', month: '2027-01', amt: 500000, asOf: '2027-01-31', u: U1 } };
      const R = '2027-02-12T03:00:00.000Z';
      X.importSync({ inbox: [cfg, ref] });
      A.ingest([{ id: 'sx1', recv: R, text: '[Web발신]\n하나(7*7*)승인\n홍*동\n31,000원 일시불\n02/08 12:30\n가짜식당\n누적***원' }]);   // 문자로 먼저 들어온 결제(카드 설정 뒤)
      const tx = (id, o) => ({ kind: 'cardtx', item: Object.assign({ id, card: 'cd_x1', date: '2027-02-10', src: '가짜 거래내역', u: U1 }, o) });
      X.importSync({ inbox: [
        tx('t1', { merch: '가짜H정형외', amt: 50000 }),
        tx('t2', { merch: '쿠페이-가짜몰', amt: 30000 }),
        tx('t3', { merch: '가짜식당 국밥', amt: 40000 }),
        tx('t4', { merch: '가짜식당 갈비', amt: 60000, area: '음식점 DAY' }),
        tx('t5', { merch: '가짜카페일', amt: 20000 }),
        tx('t6', { merch: '가짜카페일', amt: -20000 }),
        tx('t7', { merch: '가짜없는곳', amt: -7000 }),
        tx('t8', { merch: '가짜모르는카드', amt: 9000, card: '9*9*' }),
        tx('t9', { merch: '가짜식당', amt: 31000, date: '2027-02-08' }),
        tx('t10', { merch: '가짜식당', amt: 31000, date: '2027-02-08' }),
        tx('t11', { merch: '가짜카페이', amt: 5000, card: '7*7*' })] });
      const S = () => A.state(), T = id => S().txs.find(t => t.id === 'cx_' + id);
      out.st = ['t1', 't2', 't3', 't4', 't5', 't6', 't7', 't8', 't11'].map(i => T(i) && T(i).st);
      out.cancel = [T('t6').cancel, T('t6').amt, T('t6').link === 'cx_t5', T('t5').link === 'cx_t6'];
      out.t7 = [T('t7').st, /원 결제 없음/.test(T('t7').why)];
      out.t8 = [T('t8').st, T('t8').card];
      const P = A.perf('cd_x1', '2027-02'), row = id => P.rows.find(x => x.id === 'cx_' + id);
      out.areas = [row('t1').area, row('t2').area, row('t3').area, row('t4').area];
      out.sum = P.sum;
      out.chip = [/시각 모름 — DAY\/NIGHT 확인/.test(A.chipHtml('cx_t3')), /시각 모름/.test(A.chipHtml('cx_t4')), /시각 모름/.test(A.chipHtml('cx_t1'))];
      out.sms = [S().txs.filter(t => t.date === '2027-02-08').length, S().txs.find(t => t.id === 'ct_sx1').st, [T('t9'), T('t10')].filter(Boolean).length];
      out.mt = S().txs.filter(t => t.mt).length;
      const n0 = S().txs.length;
      out.again = [A.importTx([tx('t1', { merch: '가짜H정형외', amt: 50000 }).item]), A.importTx([tx('t99', { merch: '가짜H정형외', amt: 50000 }).item])];
      out.n = S().txs.length - n0;
      S().del['cx_t2'] = U2; S().txs.splice(S().txs.findIndex(t => t.id === 'cx_t2'), 1);
      out.del = [A.importTx([tx('t2', { merch: '쿠페이-가짜몰', amt: 30000, u: '2027-03-09T00:00:00.000Z' }).item]).dup, !T('t2')];
      out.upd = [A.importTx([tx('t3', { merch: '가짜식당 국밥', amt: 41000, u: U2 }).item]).upd, T('t3').amt, A.importTx([tx('t3', { merch: '가짜식당 국밥', amt: 99000, u: U1 }).item]).dup, T('t3').amt];
      out.bad = A.importTx([{ id: 'z', card: 'cd_x1', date: '2027-02-10', amt: 1000, merch: '가짜' }, { id: 'z2', card: 'cd_x1', date: '02/10', amt: 1000, merch: '가짜', u: U1 }]).skip;
      return out;
    });
    /* 같은 날 같은 금액·가맹점 줄이 두 번 오면(t9 = 문자와 같은 결제, t10 = 같은 날 또 한 번 결제한 것) 기존 결제 한 건당 한 줄만 "같은 결제"로 보므로 둘 중 한 줄만 건너뛰고 한 줄은 들어옴.
       손계산 — 전월 확인값 50만(≥40만)이라 혜택 켜짐. t1 병원 5만→혜택 5,000(추정)·t2 쿠페이 3만→간편결제 1,500 → 둘 다 실적 제외, t3 시각 없는 음식점 4만 → 음식점 일반이라 영역 없음 → 실적 포함,
       t4 area 지정 음식점 DAY 6만 → 혜택 3,000 → 제외, t5·t6 승인·취소 쌍 → 둘 다 빠짐, t7 원 결제 없는 취소·t8 모르는 카드 → 대기함(실적 영향 없음). t10 시각 없는 음식점 3.1만 → 음식점 일반이라 포함, t9는 문자(12:30 DAY, 혜택 제외 추정)와 같은 결제라 건너뜀. 합계 = t3 40,000 + t10 31,000 + t11(끝번호 7*7*로 찾은 카페) 5,000 = 76,000 */
    add('cardtx: 자동 등록·대기함(알 수 없는 카드 → 대기함, 끝번호로 카드 찾기)', ['ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'wait', 'wait', 'ok'], r.st);
    add('cardtx: 승인 후 취소 쌍은 서로 연결', [true, 20000, true, true], r.cancel);
    add('cardtx: 원 결제 없는 취소는 "원 결제 없음"으로 대기함', ['wait', true], r.t7);
    add('cardtx: 알 수 없는 카드는 카드 없이 대기함', ['wait', ''], r.t8);
    add('cardtx: 잘린 병원·쿠페이 분류, 음식점은 시각 없으면 일반, area 지정은 그대로', ['병원/약국', '간편결제', '', '음식점 DAY'], r.areas);
    add('cardtx: 실적 합계(혜택·취소 쌍 제외)', 76000, r.sum);
    add('cardtx: 시각 모름 칩은 시각·영역 없는 음식점에만', [true, false, false], r.chip);
    add('cardtx: 문자로 먼저 들어온 같은 결제와 겹치지 않음(가맹점 앞부분만 와도), 같은 날 또 한 번 결제한 줄은 들어옴', [2, 'ok', 1], r.sms);
    add('cardtx: 회의비로 자동 전송 안 함', 0, r.mt);
    add('cardtx: 다시 넣어도·id만 달라도 중복', [[1, 1], 0], [r.again.map(x => x.dup), r.n]);
    add('cardtx: 앱에서 지운 거래는 되살리지 않음', [1, true], r.del);
    add('cardtx: 같은 id는 u가 더 최근일 때만 갱신', [1, 41000, 1, 41000], r.upd);
    add('cardtx: u·날짜 형식이 틀린 줄은 읽지 않음', 2, r.bad);
    add('cardtx 앱 시험 중 화면 오류 없음', [], errs);
  }, { waitMs: 800 });
} catch (e) {
  results.push({ name: 'cardtx 앱 시험 실행', ok: false, expected: '실행됨', actual: String(e && e.message || e).slice(0, 300) });
}

/* ===== [2026-12-11-d] 카드 설정보다 먼저 들어와 대기함에 있던 거래내역 → 카드 설정이 들어오면 카드를 찾아 등록 (가짜 카드·가짜 가맹점) ===== */
try {
  await withApp('index.html', async (page, errs) => {
    const r = await page.evaluate(async () => {
      const U1 = '2027-03-01T00:00:00.000Z', X = window.AppExtras, A = window.AppCardPerf, out = {};
      const row = (id, o) => ({ kind: 'cardtx', item: Object.assign({ id, card: '가짜 신규', key: '하나|5*5*', date: '2027-02-10', src: '가짜', u: U1 }, o) });
      const rows = [row('w1', { merch: '가짜식당', amt: 12000 }), row('w2', { merch: '가짜카페', amt: 5000 }), row('w3', { merch: '가짜식당', amt: 12000, date: '2027-02-11' })];
      X.importSync({ inbox: rows });
      const S = () => A.state(), T = id => S().txs.find(t => t.id === 'cx_' + id);
      out.before = ['w1', 'w2', 'w3'].map(i => T(i).st);
      out.key = T('w1').key;
      X.importSync({ inbox: [{ kind: 'cardcfg', item: { id: 'cd_x9', iss: '하나', name: '가짜 신규', pats: [], tiers: [100000], basis: 'month', excl: [], u: U1 } }].concat(rows) });
      out.after = ['w1', 'w2', 'w3'].map(i => [T(i).st, T(i).card]);
      out.sum = A.perf('cd_x9', '2027-02').sum;
      return out;
    });
    add('cardtx: 카드 설정보다 먼저 온 거래내역은 대기함(끝번호는 기억)', [['wait', 'wait', 'wait'], '하나|5*5*'], [r.before, r.key]);
    /* 손계산 — 12,000 + 5,000 + 12,000 = 29,000(혜택 규칙 없는 카드라 전부 포함) */
    add('cardtx: 카드 설정이 들어오면 대기함 거래내역이 카드를 찾아 등록(실적 합계도 반영)', [[['ok', 'cd_x9'], ['ok', 'cd_x9'], ['ok', 'cd_x9']], 29000], [r.after, r.sum]);
    add('cardtx 대기함 풀기 시험 중 화면 오류 없음', [], errs);
  }, { waitMs: 800 });
} catch (e) {
  results.push({ name: 'cardtx 대기함 풀기 시험 실행', ok: false, expected: '실행됨', actual: String(e && e.message || e).slice(0, 300) });
}

report(results);
