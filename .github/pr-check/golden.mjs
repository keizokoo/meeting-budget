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

/* 손계산 — 피부관리 멤버십 적립금(가짜 예시): 결제 1,000,000 → 적립 1,100,000(추가 적립 100,000), 사용 250,000 + 100,000 = 350,000
   잔액 = 1,100,000 − 350,000 = 750,000 / 다른 멤버십(m2)의 사용 999,000은 섞이지 않음 / 마지막 사용일은 가장 늦은 날짜 */
const skinBlock = (html.match(/\/\/ <SKINCALC>([\s\S]*?)\/\/ <\/SKINCALC>/) || [])[1] || '';
vm.runInContext(skinBlock + '\n;globalThis.__skin = typeof Skin !== "undefined" ? Skin : null;', ctx);
const SkinC = ctx.__skin;
add('피부관리 계산 구간(<SKINCALC>)을 찾음', true, !!SkinC && typeof SkinC.memStats === 'function');
if (SkinC && SkinC.memStats) {
  const uses = [{ memId: 'm1', amt: 250000, date: '2027-01-05' }, { memId: 'm1', amt: 100000, date: '2027-02-01' }, { memId: 'm2', amt: 999000, date: '2027-03-01' }];
  const ms = SkinC.memStats({ id: 'm1', paid: 1000000, credit: 1100000 }, uses);
  add('멤버십 적립금(사용 합계·잔액·추가 적립·마지막 사용일)', [350000, 750000, 100000, 2, '2027-02-01'], [ms.used, ms.balance, ms.bonus, ms.count, ms.last]);
  const sum = SkinC.memSummarize([{ id: 'm1', paid: 1000000, credit: 1100000 }, { id: 'm2', paid: 500000, credit: 500000 }], uses);
  add('멤버십 합계 잔액(750,000 + (500,000 − 999,000) = 251,000)', 251000, sum.balance);
}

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

/* ===== [2026-12-21] 연차 알림 캘린더 정리(서버 leaveCalReconcile_) — 가짜 일정 번호.
   손계산: 계획 A(3/14 알림) · 캘린더에 같은 제목·날짜가 2개(e1 e2, 맵은 e2) → e2만 쓰고 e1 삭제 / 계획 B는 캘린더에 없음 → 새로 만듦 /
   계획에 없는 일정 e9(삭제된 연차의 고아)는 삭제 / 맵이 가리키던 옛 번호 eX가 이미 없어졌어도 있는 e1을 이어받음 */
{
  const G = loadGas('gas/Code.gs');
  const J = x => JSON.parse(JSON.stringify(x));
  const pl = [{ k: 'lv:a', title: 'T-A', date: '2027-03-14' }, { k: 'lv:b', title: 'T-B', date: '2027-03-20' }];
  const f = [{ ev: 'e1', title: 'T-A', date: '2027-03-14' }, { ev: 'e2', title: 'T-A', date: '2027-03-14' }, { ev: 'e9', title: 'T-Z', date: '2027-03-01' }];
  add('연차 캘린더: 중복은 맵에 있던 것만 남기고·없는 계획은 새로 만들고·고아는 지움', { keep: { 'lv:a': 'e2' }, create: ['lv:b'], del: ['e1', 'e9'] }, J(G.leaveCalReconcile_(pl, { 'lv:a': { ev: 'e2' } }, f)));
  add('연차 캘린더: 맵이 가리키는 일정이 이미 없어졌으면 있는 일정을 이어받음', { keep: { 'lv:a': 'e1' }, create: ['lv:b'], del: ['e2', 'e9'] }, J(G.leaveCalReconcile_(pl, { 'lv:a': { ev: 'eX' } }, f)));
  add('연차 캘린더: 연차를 모두 지우면 남은 알림 일정은 전부 지움', { keep: {}, create: [], del: ['e1', 'e2', 'e9'] }, J(G.leaveCalReconcile_([], {}, f)));
  add('연차 캘린더: 일정이 이미 맞게 하나씩이면 아무것도 안 함', { keep: { 'lv:a': 'e1' }, create: [], del: [] }, J(G.leaveCalReconcile_([pl[0]], { 'lv:a': { ev: 'e1' } }, [f[0]])));
}

/* ===== [2026-12-21] 인맥 예약 캘린더 시간(서버 meetTime_·meetMins_·calMapCell_) — 가짜 예약 =====
   손계산(2026-12-20 정희님 결정): 시간 없음 → 점심 11:30(60분) · 저녁 18:00(180분) · 커피 11:00(60분) · 골프·그 밖은 종일('' · 90 자리표시)
   시간을 직접 적으면 그 시간부터 90분. 시트가 날짜 값으로 바꾼 칸은 글자로 되돌림(시간 18:00 → '18:00', 날짜 → '2026-12-21'). */
{
  const G = loadGas('gas/Code.gs', { Utilities: { formatDate: (d, tz, f) => f === 'HH:mm' ? '18:00' : '2026-12-21' }, SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSpreadsheetTimeZone: () => 'Asia/Seoul' }) } });
  const m = (type, time) => ({ type, time });
  add('예약 시간: 방식별 기본 시작 시각', ['11:30', '18:00', '11:00', '', ''], [m('점심식사'), m('저녁식사'), m('커피'), m('골프'), m('직접추가')].map(G.meetTime_));
  add('예약 시간: 방식별 길이(분)', [60, 180, 60, 90], [m('점심식사'), m('저녁식사'), m('커피'), m('골프')].map(G.meetMins_));
  add('예약 시간: 직접 적은 시간이 우선(90분)', ['19:30', 90], [G.meetTime_(m('저녁식사', '19:30')), G.meetMins_(m('저녁식사', '19:30'))]);
  add('예약 캘린더맵: 이미 글자로 굳은 \'Thu Jan 07 2027 …\'·\'Sat Dec 30 1899 18:00:00 …\' 칸도 되돌림', ['2027-01-07', '18:00', '2026-12-31'], [G.calMapCell_('Thu Jan 07 2027 00:00:00 GMT+0900 (한국 표준시)', 'yyyy-MM-dd'), G.calMapCell_('Sat Dec 30 1899 18:00:00 GMT+0827 (한국 표준시)', 'HH:mm'), G.calMapCell_('Thu Dec 31 2026 00:00:00 GMT+0900', 'yyyy-MM-dd')]);
  add('예약 캘린더맵: 날짜 값으로 바뀐 칸을 글자로(글자는 그대로)', ['18:00', '2026-12-21', '18:00'], [vm.runInContext('calMapCell_(new Date(0), "HH:mm")', G), vm.runInContext('calMapCell_(new Date(0), "yyyy-MM-dd")', G), G.calMapCell_('18:00', 'HH:mm')]);
}

/* ===== [2026-12-23] 캘린더 → 앱(서버 calBack_, v45) — 가짜 기록·가짜 일정 번호. 오늘 = 2027-03-01 =====
   연차 3/10의 알림은 3/9(1일 전). 알림을 3/11로 2일 뒤로 옮기면 연차도 3/12. 알림을 지우면 연차 삭제. */
{
  const G = loadGas('gas/Code.gs', {}), J = v => JSON.parse(JSON.stringify(v)), today = '2027-03-01', now = '2027-03-01T00:00:00.000Z';
  const make = () => {
    const payload = { leave: { items: [{ id: 'a', date: '2027-03-10', days: 1, memo: '', u: '' }], cfg: { al: 1 }, del: {} },
      people: { cfg: { cal: true }, people: [{ id: 'p', name: '가짜' }], clubs: [], meets: [{ id: 'm', date: '2027-03-15', time: '', place: '', type: '저녁식사', pids: ['p'], st: 'plan', u: '' }], del: {} },
      reminders: { items: [{ id: 'rm1', title: '가짜 알림', date: '2027-03-05', memo: '', done: false, rep: 0, u: '' }], del: {} } };
    const pl = G.leaveAlertPlans_(payload.leave, today)[0];
    const maps = { leave: { 'lv:a': { ev: 'L', sig: [pl.title, pl.date, pl.desc].join('|'), lid: 'a' } }, meet: { m: { ev: 'M', sig: 'x', date: '2027-03-15', time: '18:00', place: '' } },
      agenda: { 'rm|가짜 알림|2027-03-05': { ev: 'R', sig: '2027-03-05|📌 가짜 알림|', date: '' } } };
    return { payload, maps };
  };
  const same3 = { L: { date: '2027-03-09', time: '09:00', place: '' }, M: { date: '2027-03-15', time: '18:00', place: '' }, R: { date: '2027-03-05', time: '08:00', place: '' } };
  let x = make(), r = G.calBack_(x.payload, x.maps, same3, today, now);
  add('캘린더→앱: 그대로면 아무것도 안 바꿈', [false, 0], [r.changed, r.ops.length]);
  x = make(); G.calBack_(x.payload, x.maps, Object.assign({}, same3, { L: { date: '2027-03-11', time: '09:00', place: '' } }), today, now);
  add('캘린더→앱: 연차 알림을 2일 뒤로 옮기면 연차도 2일 뒤(3/12), 기록 남김', ['2027-03-12', 'move', '2027-03-10'], J([x.payload.leave.items[0].date, x.payload.calLog.items[0].act, x.payload.calLog.items[0].before.date]));
  x = make(); G.calBack_(x.payload, x.maps, {}, today, now);
  add('캘린더→앱: 세 일정을 지우면 앱 기록 3건 삭제 + 되돌릴 원본 보관', [0, 0, 0, 3, true], J([x.payload.leave.items.length, x.payload.people.meets.length, x.payload.reminders.items.length, x.payload.calLog.items.filter(e => e.act === 'del' && e.before).length, !!x.payload.leave.del.a]));
  x = make(); x.payload.leave.items[0].date = '2027-03-20'; G.calBack_(x.payload, x.maps, { M: same3.M, R: same3.R }, today, now);
  add('캘린더→앱: 앱에서도 바꾼 연차는 앱 우선(지우지 않음)', 1, x.payload.leave.items.length);
  x = make(); x.payload.reminders.items[0].rep = 1; G.calBack_(x.payload, x.maps, { L: same3.L, M: same3.M }, today, now); G.calBack_(x.payload, x.maps, { L: same3.L, M: same3.M }, today, now);
  add('캘린더→앱: 반복 알림 일정은 지워도 앱 알림 유지, 안내는 한 번만', [1, 1, 'keep'], J([x.payload.reminders.items.length, x.payload.calLog.items.length, x.payload.calLog.items[0].act]));
  x = make(); for (let i = 0; i < 6; i++) x.maps.meet['z' + i] = { ev: 'Z' + i, date: '2027-04-01', time: '', place: '', sig: '' };
  G.calBack_(x.payload, x.maps, {}, today, now);
  add('캘린더→앱: 5건 넘게 한꺼번에 사라지면 아무것도 안 지움', [1, 1, 1, 'hold'], J([x.payload.leave.items.length, x.payload.people.meets.length, x.payload.reminders.items.length, x.payload.calLog.items[0].act]));
  x = make(); r = G.calBack_(x.payload, x.maps, Object.assign({}, same3, { L: { date: '2027-02-28', time: '09:00', place: '' } }), today, now);
  add('캘린더→앱: 연차일이 오늘 이전이 되는 옮기기는 반영 안 하고 일정을 되돌림', ['2027-03-10', '2027-03-09', 'revert'], J([x.payload.leave.items[0].date, r.ops[0].date, x.payload.calLog.items[0].act]));
  x = make(); G.calBack_(x.payload, x.maps, Object.assign({}, same3, { R: { date: '2027-04-20', time: '08:00', place: '' } }), today, now);
  const k = 'rm|가짜 알림|2027-04-20';
  add('캘린더→앱: 알림을 14일 뒤로 옮기면 날짜 반영 + 그 일정은 정리에서 남김', ['2027-04-20', true, false], J([x.payload.reminders.items[0].date, G.agendaFarKeep_(k, x.maps.agenda[k], x.payload.reminders, today), G.agendaFarKeep_(k, x.maps.agenda[k], { items: [], del: {} }, today)]));
}

/* ===== [2026-12-22] 서버 안전장치(Code.gs v43) — 가짜 시트·가짜 캘린더 ===== */
{
  const sheet = () => { const g = [], log = []; const at = (r, c) => (g[r - 1] || [])[c - 1] ?? '';
    return { g, log, getLastRow: () => { let n = g.length; while (n && !(g[n - 1] || []).some(x => x !== '' && x != null)) n--; return n; },
      getRange: (r, c, h = 1, w = 1) => ({ getValues: () => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, k) => at(r + i, c + k))),
        setValues: v => { log.push('set'); v.forEach((row, i) => row.forEach((x, k) => { (g[r - 1 + i] = g[r - 1 + i] || [])[c - 1 + k] = x; })); }, clearContent: () => { log.push('clear'); } }) }; };
  const sh = sheet(), ss = { getSheetByName: () => sh, insertSheet: () => sh };
  const G = loadGas('gas/Code.gs', { SpreadsheetApp: { flush() {}, getActiveSpreadsheet: () => ss }, CalendarApp: { getCalendarsByName: () => [] } });
  const long = '{"a":"' + 'ㄱ'.repeat(100000) + '"}', short = '{"b":1}';
  const i1 = G.saveRaw_(ss, long), r1 = G.readRaw_(sh) === long, i2 = G.saveRaw_(ss, short);
  add('원본 저장: 긴 것·짧은 것 모두 그대로 읽히고 옛 조각이 안 남음', [3, true, 1, short, ''], [i1.chunks, r1, i2.chunks, G.readRaw_(sh), sh.g[1][0]]);
  add('원본 저장: 지우기 없이 저장마다 쓰기 한 번', ['set', 'set'], sh.log);
  add('원본 저장: 조각 수·저장 번호·글자 수·저장 시각 짝(C2~C5·B1)', [1, i2.ver, short.length, true], [sh.g[1][2], sh.g[2][2], sh.g[3][2], sh.g[0][1].getTime() === sh.g[4][2]]);
  // 이전 버전: 하루 2개(오전 9시·오후 9시, 서울)씩 40일 = 80개 → 최근 12개(6일) + 최근 30일 중 나머지 24일의 오후 것 = 36개 남음
  const H = 3600000, now = Date.parse('2027-03-10T12:30:00Z'), ats = [];
  for (let d = 39; d >= 0; d--) { ats.push(now - d * 24 * H - 12.5 * H, now - d * 24 * H - 0.5 * H); }
  const dr = G.histDropRows_(ats, now), kept = ats.filter((_, i) => dr.indexOf(i) < 0);
  add('이전 버전: 최근 12개 + 30일 동안 하루 마지막 1개(80개 → 36개), 가장 오래된 것 = 29일 전', [44, 36, 29, true], [dr.length, kept.length, Math.round((now - kept[0]) / (24 * H)), kept.slice(-12).join() === ats.slice(-12).join()]);
  add('이전 버전: 12개 이하면 안 지움', [], [...G.histDropRows_(ats.slice(-12), now)]);
  // 캘린더: 이미 없는 일정 = 성공, 구글 일시 오류 = 실패로 알림
  const cal = f => ({ getEventById: f }), tr = f => { try { return [f() ?? null]; } catch (e) { return String(e.message); } };
  add('캘린더 지우기: 없는 일정·이미 지운 일정은 성공, 일시 오류는 실패로 알림', [[null], [null], '서비스 오류'], [
    tr(() => G.delEvent_(cal(() => null), 'x')),
    tr(() => G.delEvent_(cal(() => ({ deleteEvent() { throw new Error('The calendar event does not exist, or it has already been deleted.'); } })), 'x')),
    tr(() => G.delEvent_(cal(() => { throw new Error('서비스 오류'); }), 'x'))]);
  add('캘린더 찾기: 일시 오류를 "없음"으로 보지 않음(중복 생성 방지)', [[null], '서비스 오류'], [tr(() => G.findEvent_(cal(() => null), 'x')), tr(() => G.findEvent_(cal(() => { throw new Error('서비스 오류'); }), 'x'))]);
  add('시험용 testSetup이 서버 코드에 없음', false, /function testSetup/.test(readFileSync('gas/Code.gs', 'utf8')));
}
/* ===== [2026-12-23] 백업 밀림 감시(Code.gs v44) — 저장에 성공한 기기는 "못 올린 변경"이 남지 않아야 함 ===== */
{
  const { evaluate } = await import('../backup-watch/watch.mjs');
  const props = {}, sh = { getRange: () => ({ getValue: () => '' }) }, ss = { getSheetByName: () => sh };
  let saveFails = false;
  const G = loadGas('gas/Code.gs', {
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) }, SpreadsheetApp: { getActiveSpreadsheet: () => ss },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] ?? null, setProperty: (k, v) => { props[k] = v; } }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ setMimeType: () => t }) } });
  Object.assign(G, { archivePrev_() {}, writeReadable_() {}, saveRaw_() { if (saveFails) throw new Error('가짜 저장 실패'); return { chunks: 1, ver: 's1' }; },
    syncCalendar_() {}, syncMedCalendar_() {}, syncAgendaCalendar_() {}, syncCouponCalendar_() {}, syncLeaveCalendar_() {} });
  const H = 3600000, now = Date.now(), old = new Date(now - 7 * H).toISOString();
  const late = () => evaluate(JSON.parse(JSON.stringify(G.healthInfo_())), now + 30 * H).alerts.length;   // 30시간 뒤 저녁 점검
  const save = dev => JSON.parse(G.doPost({ postData: { contents: JSON.stringify({ _dev: dev, _rev: 'r1' }) } })).ok;
  G.seenRecord_('가짜폰', old); G.seenRecord_('가짜PC', old);
  saveFails = true; const bad = [save('가짜폰'), late()];
  saveFails = false; const one = [save('가짜폰'), late()], two = [save('가짜PC'), late()];
  add('백업 밀림: 저장에 실패하면 두 기기 모두 계속 알림', [false, 2], bad);
  add('백업 밀림: 저장에 성공한 기기만 알림에서 빠짐', [[true, 1], [true, 0]], [one, two]);
}
/* ===== [2026-12-09] 동기화 시험 — 실제 앱(index.html)을 기기 여러 대로 열고, 시트 대신 가짜 서버(Code.gs v32처럼 답함)에 붙여
   받기·합치기·보내기를 끝까지 돌린다. 외부 주소는 모두 막아 실제 시트·서버에 닿지 않는다. 데이터는 가짜 예시. */
const GAS = 'https://script.google.com/macros/s/GOLDEN_FAKE/exec';
function fakeServer(init) {
  const s = { raw: JSON.stringify(init), ver: 's0', n: 0, posts: [], inbox: [], hold: null, photos: {}, phFail: 0, phCalls: 0 };   // photos = '사진' 탭, phFail = 앞으로 실패시킬 phhas 횟수
  s.handle = async (route, who) => {
    const req = route.request(), u = new URL(req.url()), act = u.searchParams.get('action');
    const H = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
    const send = o => route.fulfill({ status: 200, headers: H, body: typeof o === 'string' ? o : JSON.stringify(o) });
    if (req.method() === 'POST') {
      const body = req.postData() || '', p = JSON.parse(body);
      if (Array.isArray(p._photoPut)) { const saved = []; p._photoPut.forEach(x => { if (x && x.fp && x.data) { s.photos[x.fp] = x.data; saved.push(x.fp); } }); return send({ ok: true, ph: true, saved, bad: 0, codeVersion: 'v32 (golden)' }); }
      s.raw = body; s.ver = 's' + (++s.n); s.posts.push(who);
      return send({ ok: true, rev: String(p._rev || ''), length: body.length, ver: s.ver, codeVersion: 'v32 (golden)' });
    }
    if (act === 'meta') return send({ ok: true, meta: true, ver: s.ver, len: s.raw.length, inbox: s.inbox.length ? s.inbox.length + ':' + JSON.stringify(s.inbox).length : '', codeVersion: 'v32 (golden)' });
    if (act === 'phhas') { s.phCalls++; if (s.phFail > 0) { s.phFail--; return route.fulfill({ status: 500, headers: H, body: 'fail' }); } return send({ ok: true, ph: true, fps: Object.keys(s.photos), codeVersion: 'v32 (golden)' }); }
    if (act === 'photos') { const o = {}; String(u.searchParams.get('fps') || '').split(',').forEach(f => { if (s.photos[f]) o[f] = s.photos[f]; }); return send({ ok: true, ph: true, photos: o, codeVersion: 'v32 (golden)' }); }
    if (act) return send({ ok: true });
    s.gets = (s.gets || 0) + 1;   // 전체 받기 횟수
    const snap = s.raw, inbox = s.inbox.slice();
    if (s.hold && s.hold.who === who) { const h = s.hold; s.hold = null; h.arrived(); await h.wait; }   // 이 기기의 받기 응답만 잠시 붙잡아 "동시 저장"을 만든다
    const o = JSON.parse(snap); if (inbox.length) o.inbox = inbox;
    return send(o);
  };
  s.ids = (k, f = 'items') => { const o = JSON.parse(s.raw); return k === 'expenses' ? (o.expenses || []).map(x => x.id) : ((o[k] || {})[f] || []).map(x => x.id); };
  return s;
}
async function device(browser, srv, who, seed, opt = {}) {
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
  await page.addInitScript(([d, o]) => {
    if (sessionStorage.getItem('golden_seeded')) return; sessionStorage.setItem('golden_seeded', '1');
    localStorage.setItem('meeting_budget_app_v1', JSON.stringify(d));
    if (!o.noVer) localStorage.setItem('srv_info_v1', JSON.stringify({ v: 'v32 (golden)', at: Date.now(), ms: 0 }));   // noVer = 서버 버전 기록이 없는 기기(새 기기·저장공간 정리)
    Object.keys(o.ls || {}).forEach(k => localStorage.setItem(k, JSON.stringify(o.ls[k])));
  }, [seed, opt]);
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
      await A.page.waitForTimeout(800); await A.page.evaluate(() => localStorage.removeItem('srv_ver_v1'));   // [2026-12-22] 앱 켤 때 받기가 저장 번호를 기억해 전체 받기를 건너뛰므로, 이 시험에선 지워서 받기부터 하게 함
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
    { // ④ [2026-12-13] 사진 따로 보관: phhas 확인이 실패해도 한 번 더 묻고, 버전 기록 없는 기기도 서버 응답으로 판단, 끝내 못 하면 이유를 남김(가짜 사진)
      const photo = 'data:image/png;base64,' + 'R0xGOLDEN'.repeat(300);
      const shop = { items: [{ id: 'sh_ph1', cat: 'fashion', item: '가짜 사진 셔츠', purchaseDate: '2027-01-08', photo, u: T(1) }], del: {} };
      const run = async (label, phFail, o) => {
        const srv = fakeServer(Object.assign(baseData(), { _rev: 'r0' })); srv.phFail = phFail;
        const D = await device(browser, srv, 'P', baseData(), Object.assign({ ls: { shopping_history_app_v1: shop } }, o || {}));
        await D.sync();
        const st = await D.page.evaluate(() => ({ log: (window.AppSync.log ? window.AppSync.log() : [])[0] || {}, warn: localStorage.getItem('ph_inline_v1'), note: (document.getElementById('phWarnNote') || {}).textContent || '', ver: localStorage.getItem('srv_info_v1') }));
        const raw = srv.raw, r = { inline: raw.indexOf('R0xGOLDEN') >= 0, mark: /"ph:[0-9a-z]+x/.test(raw), calls: srv.phCalls, posted: srv.posts.length > 0, st };
        allErrs.push(...D.errs); await D.ctx.close(); return r;
      };
      const a = await run('1회 실패', 1);
      add('사진: phhas 1회 실패 후 성공 → 다시 물어 원본엔 표시만(사진 안 넣음)', [true, false, true, 2, null, ''], [a.posted, a.inline, a.mark, a.calls, a.st.warn, a.st.note]);
      const b = await run('계속 실패', 99);
      add('사진: phhas 계속 실패 → 사진을 원본에 넣되 동기화 기록·설정 화면에 이유', [true, true, 2, true, true, true],
        [b.posted, b.inline, b.calls, /사진 1장 원본에 포함: 사진 확인 실패/.test(String(b.st.log.why || '')), JSON.parse(b.st.warn || '{}').n === 1, /사진 1장을 시트 '사진' 탭 대신 원본에/.test(b.st.note)]);
      const c = await run('버전 기록 없음', 0, { noVer: true });
      add('사진: 서버 버전 기록 없는 기기도 phhas 응답으로 판단해 표시만 보냄', [true, false, true, true], [c.posted, c.inline, c.mark, /v32/.test(String(c.st.ver || ''))]);
    }
    { // ⑤ [2026-12-22] 앱을 켤 때 받기: 다른 기기에서 넣은 사진이 비지 않고, 그 뒤 저장해도 시트의 사진 표시가 남음 · 이미 빠진 사진은 양쪽에서 되살림(가짜 사진)
      const PH = 'data:image/png;base64,' + 'R0xSTART'.repeat(300), CPH = 'data:image/png;base64,' + 'R0xCOUPN'.repeat(300);
      const on = () => { const d = baseData(); d.settings.autoBackup = true; return d; };
      const shop = photo => ({ items: [{ id: 'sh_st1', cat: 'fashion', item: '가짜 사진 자켓', purchaseDate: '2027-01-08', photo, u: T(5) }], del: {} });
      const cps = img => ({ items: [{ id: 'cp_st1', name: '가짜 캡처 쿠폰', exp: '2027-02-28', img, u: T(5) }], del: {} });
      const pics = d => d.page.evaluate(() => { const f = (k, id, c) => ((((JSON.parse(localStorage.getItem(k) || '{}')).items || []).find(x => x.id === id) || {})[c] || '').slice(0, 22); return [f('shopping_history_app_v1', 'sh_st1', 'photo'), f('coupons_app_v1', 'cp_st1', 'img')]; });
      const sheet = srv => { const o = JSON.parse(srv.raw), f = (k, id, c) => String((((o[k] || {}).items || []).find(x => x.id === id) || {})[c] || '').slice(0, 3); return [f('shopping', 'sh_st1', 'photo'), f('coupons', 'cp_st1', 'img')]; };
      const reopen = async d => { await d.page.reload({ waitUntil: 'load' }); await d.page.waitForTimeout(3200); };
      const full = ['data:image/png;base64,', 'data:image/png;base64,'];
      const srv = fakeServer(Object.assign(baseData(), { _rev: 'r0' }));
      const B = await device(browser, srv, 'B', on()); await B.sync(); await B.sync();
      const A = await device(browser, srv, 'A', on(), { ls: { shopping_history_app_v1: shop(PH), coupons_app_v1: cps(CPH) } }); await A.sync(); await A.sync();
      await reopen(B);
      add('사진: 다른 기기에서 넣은 사진·쿠폰 캡처가 앱을 켤 때 받기에서도 채워짐', full, await pics(B));
      await B.page.evaluate(() => window.AppMeeting.addMany([{ date: '2027-01-09', item: '가짜 커피', amount: 5000, cardType: 'MG' }])); await B.sync(); await B.sync();
      add('사진: 그 뒤 저장해도 시트에 사진 표시(ph:)가 남음', ['ph:', 'ph:', true], [...sheet(srv), srv.raw.includes('가짜 커피')]);
      // 바뀐 게 없으면 켤 때 전체 받기를 건너뜀 · 시트가 바뀌면 받음
      await reopen(B); const g0 = srv.gets, n0 = srv.posts.length; await reopen(B);
      add('앱 켤 때: 바뀐 게 없으면 전체 받기·보내기 없음', [0, 0], [srv.gets - g0, srv.posts.length - n0]);
      await A.sync(); await A.page.evaluate(() => window.AppMeeting.addMany([{ date: '2027-01-10', item: '가짜 점심', amount: 9000, cardType: 'MG' }])); await A.sync(); await reopen(B);
      add('앱 켤 때: 시트가 바뀌었으면 받아서 합침', true, await B.page.evaluate(() => (localStorage.getItem('meeting_budget_app_v1') || '').includes('가짜 점심')));
      // 사진을 못 받으면 합치지 않음(빈 칸으로 들어오지 않게)
      const keep = srv.photos; srv.photos = {};
      const C = await device(browser, srv, 'C', on()); await C.sync(); await reopen(C);
      add('사진: 시트에서 사진을 못 받으면 켤 때도 합치지 않음', ['', ''], await pics(C));
      srv.photos = keep; await reopen(C);
      add('사진: 다음에 받을 수 있게 되면 사진까지 들어옴', full, await pics(C));
      // 되살리기 ① 이 기기만 빈 칸(시트엔 표시 있음) ② 시트만 빈 칸(이 기기엔 사진 있음). 둘 다 수정 시각은 같음
      const D = await device(browser, srv, 'D', on(), { ls: { shopping_history_app_v1: shop(''), coupons_app_v1: cps('ph:없는표시') } }); await D.sync(); await reopen(D);
      add('사진 되살리기: 이 기기에서만 빠진 사진은 시트에서 채움', full, await pics(D));
      const s2 = fakeServer(Object.assign(baseData(), { _rev: 'r0', shopping: shop(''), coupons: cps('') }));
      const E = await device(browser, s2, 'E', on(), { ls: { shopping_history_app_v1: shop(PH), coupons_app_v1: cps(CPH) } }); await E.sync(); await E.sync();
      add('사진 되살리기: 시트에서만 빠진 사진은 사진이 있는 기기가 다시 올림', [...full, 'ph:', 'ph:'], [...await pics(E), ...sheet(s2)]);
      // 직접 지운 사진(수정 시각이 더 최근)은 되살리지 않음
      const s3 = fakeServer(Object.assign(baseData(), { _rev: 'r0', shopping: Object.assign(shop(''), { items: [Object.assign(shop('').items[0], { u: T(6) })] }) }));
      const F = await device(browser, s3, 'F', on(), { ls: { shopping_history_app_v1: shop(PH) } }); await F.sync(); await F.sync();
      add('사진 되살리기: 다른 기기에서 직접 지운 사진은 안 되살림', ['', ''], [(await pics(F))[0], sheet(s3)[0]]);
      for (const x of [A, B, C, D, E, F]) { allErrs.push(...x.errs); await x.ctx.close(); }
    }
    { // ⑤-2 [2026-12-22] 고친 직후 다른 앱으로 넘어가면 1.5초를 기다리지 않고 바로 백업
      const d = baseData(); d.settings.autoBackup = true; const srv = fakeServer(Object.assign(baseData(), { _rev: 'r0' }));
      const A = await device(browser, srv, 'A', d); await A.page.waitForTimeout(800); await A.sync();
      const n0 = srv.posts.length;
      await A.page.evaluate(() => { window.AppMeeting.addMany([{ date: '2027-01-09', item: '가짜 마지막 입력', amount: 3000, cardType: 'MG' }]); Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
      await A.page.waitForTimeout(900);
      add('화면을 벗어날 때: 방금 고친 내용이 1.5초 안에 시트에 올라감', [true, true], [srv.posts.length > n0, srv.raw.includes('가짜 마지막 입력')]);
      allErrs.push(...A.errs); await A.ctx.close();
    }
    { // ⑥ [2026-12-22] 회의비 화면: 예산 고친 뒤 달을 바꿔도 다른 달을 덮어쓰지 않음 · 지출 고치는 중 동기화가 와도 쓰던 내용 유지
      const srv = fakeServer(baseData()); const d = baseData(); d.budgets = { '2026-12': 400000, '2027-01': 300000 };
      const A = await device(browser, srv, 'A', d), p = A.page;
      await p.evaluate(() => { [...document.querySelectorAll('#modeBar button')].find(b => Object.values(b.dataset).includes('meeting')).click(); });
      const bud = () => p.evaluate(() => { const b = JSON.parse(localStorage.getItem('meeting_budget_app_v1')).budgets; return [b['2026-12'], b['2027-01']]; });
      await p.selectOption('#monthPick', '2027-01'); await p.click('#budgetCard'); await p.fill('#budgetView', '600000'); await p.keyboard.press('Enter');
      await p.selectOption('#monthPick', '2026-12');
      add('예산: 고친 뒤 달을 바꾸면 그 달 예산이 보임', ['DIV', '400,000원'], await p.evaluate(() => { const e = document.getElementById('budgetView'); return [e.tagName, e.textContent]; }));
      await p.click('#budgetCard'); await p.evaluate(() => document.getElementById('budgetView').blur());
      add('예산: 칸을 눌렀다 벗어나도 다른 달 예산이 안 바뀜(12월 40만 · 1월 60만)', [400000, 600000], await bud());
      await p.click('#budgetCard'); await p.fill('#budgetView', '1'); await p.keyboard.press('Escape');
      add('예산: Esc는 저장하지 않음', [400000, 600000], await bud());
      await p.click('#budgetCard'); await p.fill('#budgetView', '450000'); await p.keyboard.press('Enter');
      add('예산: 같은 칸을 두 번째로 고쳐도 보고 있는 달에 저장', [450000, 600000], await bud());
      await A.sync(); await p.selectOption('#monthPick', '2027-01');
      await p.evaluate(() => document.querySelector('[data-edit="e1"]').click()); await p.fill('.erow.editmode [data-f="memo"]', '쓰던 메모');
      const B = await device(browser, srv, 'B', baseData()); await B.sync();
      await B.page.evaluate(() => window.AppMeeting.addMany([{ date: '2027-01-09', item: '다른 기기 지출', amount: 7000, cardType: 'MG' }])); await B.sync();
      await A.sync();
      add('지출 고치는 중 동기화가 와도 쓰던 내용 유지(새 지출은 데이터에 들어옴)', ['쓰던 메모', true], await p.evaluate(() => [(document.querySelector('.erow.editmode [data-f="memo"]') || {}).value, localStorage.getItem('meeting_budget_app_v1').includes('다른 기기 지출')]));
      await p.evaluate(() => document.querySelector('[data-save="e1"]').click());
      add('그 뒤 저장하면 메모가 남고 목록에 새 지출도 보임', ['쓰던 메모', true, false], await p.evaluate(() => [JSON.parse(localStorage.getItem('meeting_budget_app_v1')).expenses.find(x => x.id === 'e1').memo, document.getElementById('expenseList').textContent.includes('다른 기기 지출'), !!document.querySelector('.erow.editmode')]));
      for (const x of [A, B]) { allErrs.push(...x.errs); await x.ctx.close(); }
    }
    add('동기화 시험 중 화면 오류 없음', [], allErrs);
  }, { waitMs: 300 });
} catch (e) {
  results.push({ name: '동기화 시험 실행', ok: false, expected: '실행됨', actual: String(e && e.message || e).slice(0, 300) });
}

/* ===== [2026-12-10] 카드 결제 — 공통 알림 파서 사본(NP_parseCard) + CARDCALC(카드 찾기·취소 연결·구독 자동 매칭, 2026-12-13 실적 계산 삭제). 가짜 카드·가짜 문자만 =====
   카드 설정 값(끝번호)은 실제 앱에선 데이터로 들어옴 — 여기 값은 시험용 가짜 예시. */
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
  /* [2026-12-20] 해외 승인: 원화 금액은 없고 외화 금액만 — 손계산: JPY 2,280 / 12/20 21:35 / 가맹점 = 시각 뒤 글자 */
  { const fx = P('[Web발신]\n하나1*1*해외승인 홍*동 JPY2,280 12/20 21:35 FAKE*VIDEOPREMIU', '2026-12-20T12:40:00.000Z');
    add('카드 문자: 해외 승인(외화 금액·날짜·가맹점, 원화 금액 없음)', ['하나|1*1*', true, 'JPY', 2280, null, '2026-12-20', '21:35', 'FAKE*VIDEOPREMIU'], [fx.key, fx.foreign, fx.fcur, fx.famt, fx.amt, fx.date, fx.time, fx.merch]);
    { const k = P('[Web발신]\n하나1*1*해외승인 홍*동 LKR4,500.00 01/12 14:10 FAKE CAFE', '2027-01-12T05:10:00.000Z'), q = P('[Web발신]\nKB국민카드1*1*승인\n10.36(EUR)\n01/12 14:10\nFAKE CAFE', '2027-01-12T05:10:00.000Z');
      add('카드 문자: 루피(LKR)·괄호 표기 외화 금액', ['LKR', 4500, 'EUR', 10.36], [k.fcur, k.famt, q.fcur, q.famt]); }
    const f2 = P('하나1*1* 해외승인 45.50 EUR 12/04 09:10 FAKE', R), f3 = P('하나1*1* 해외승인 USD 9.99 12/04 09:10 FAKE', R);
    add('카드 문자: 해외 승인 금액 앞뒤 표기(45.50 EUR · USD 9.99)', ['EUR', 45.5, 'USD', 9.99], [f2.fcur, f2.famt, f3.fcur, f3.famt]); }
  /* 가짜 카드(값은 시험용). 2026-12-13 카드 탭·실적 계산(구간·혜택 제외) 삭제 → 실적 시험은 뺐고, 카드 찾기·취소 연결·구독 자동 매칭만 남김 */
  const MG = { id: 'mg', pats: ['하나|1*1*'] }, BIZ = { id: 'bz', pats: ['KB국민|2*2*'] };
  let n = 0; const tx = (card, date, time, amt, merch, o) => Object.assign({ id: 't' + (++n), card, st: 'ok', date, time, amt, merch }, o || {});
  add('카드 찾기: 처음 보는 끝번호는 못 찾음(→ 카드 없이 기록)', ['mg', ''], [C.resolve([MG, BIZ], '하나|1*1*'), C.resolve([MG, BIZ], '하나|9*9*')]);
  /* 취소: 50,000 승인 + 같은 금액 취소 ⇒ 같은 카드·같은 금액·비슷한 가맹점의 원 결제(a1)를 찾음 */
  { const a1 = tx('mg', '2027-02-05', '19:00', 50000, '가짜한우'), a2 = tx('mg', '2027-02-06', '12:00', 30000, '가짜분식'), c1 = tx('mg', '2027-02-05', '21:00', 50000, '가짜한우', { cancel: true });
    add('취소: 같은 결제를 찾음', a1.id, C.findCancel([a1, a2, c1], c1));
    /* 카드를 못 찾은 결제끼리(card '')도 취소 연결 */
    const u1 = tx('', '2027-02-07', '10:00', 12000, '가짜가게'), u2 = tx('', '2027-02-07', '11:00', 12000, '가짜가게', { cancel: true });
    add('취소: 카드를 못 찾은 결제끼리도 연결', u1.id, C.findCancel([u1, u2], u2)); }
  /* [2026-12-12] 구독·보험 카드 자동 매칭 — 가짜 항목·가짜 결제만. 예정일 ±2일(2026-12-18부터, 전엔 ±3) · 금액(표시/실부담) · 키워드 · 한 결제는 한 항목에만 */
  { const E = (key, due, kws, amts) => ({ key, due, kws, amts, cardId: '' }), T = (id, date, amt, merch, o) => Object.assign({ id, st: 'ok', date, amt, merch, card: 'mg' }, o || {});
    const sa = (es, ts) => { const r = C.subAuto(es, ts); return { auto: r.auto.map(x => x.key + '=' + x.txId), ask: r.ask.map(x => x.key + ':' + x.why + ':' + x.txIds.join('+')) }; };
    add('구독 매칭: 이름·예정일 ±3일·금액이 맞으면 자동', { auto: ['a|2027-03=t1'], ask: [] }, sa([E('a|2027-03', '2027-03-11', ['가짜통신'], [16500])], [T('t1', '2027-03-12', 16500, '가짜통신-자동납부')]));
    add('구독 매칭: 3일 벗어나도 후보 아님(±2일)', { auto: [], ask: [] }, sa([E('a|2027-03', '2027-03-11', ['가짜통신'], [16500])], [T('t1', '2027-03-15', 16500, '가짜통신-자동납부')]));
    add('구독 매칭: 실부담 금액(할인 뒤)도 일치로 봄', { auto: ['a|2027-03=t1'], ask: [] }, sa([E('a|2027-03', '2027-03-13', ['가짜플릭스'], [6500, 3250])], [T('t1', '2027-03-13', 3250, '가짜플릭스')]));
    add('구독 매칭: 금액이 다르면 후보로도 안 올림(2026-12-18)', { auto: [], ask: [] }, sa([E('a|2027-03', '2027-03-11', ['가짜통신'], [16500])], [T('t1', '2027-03-11', 17000, '가짜통신-자동납부')]));
    add('구독 매칭: 같은 금액 후보가 2개면 확인 필요', { auto: [], ask: ['a|2027-03:multi:t1+t2'] }, sa([E('a|2027-03', '2027-03-11', ['가짜통신'], [16500])], [T('t1', '2027-03-10', 16500, '가짜통신'), T('t2', '2027-03-12', 16500, '가짜통신')]));
    add('구독 매칭: 한 결제는 한 항목에만(같은 금액 두 항목 → 둘 다 확인 필요)', { auto: [], ask: ['a|2027-03:multi:t1', 'b|2027-03:multi:t1'] },
      sa([E('a|2027-03', '2027-03-11', ['가짜통신'], [16500]), E('b|2027-03', '2027-03-11', ['가짜통신'], [16500])], [T('t1', '2027-03-11', 16500, '가짜통신')]));
    add('구독 매칭: 같은 가맹점이라도 금액이 다른 두 항목은 각자 자동', { auto: ['a|2027-03=t1', 'b|2027-03=t2'], ask: [] },
      sa([E('a|2027-03', '2027-03-05', ['가짜화재'], [61200]), E('b|2027-03', '2027-03-05', ['가짜화재'], [13420])], [T('t1', '2027-03-07', 61200, '가짜화재해상'), T('t2', '2027-03-07', 13420, '가짜화재해상'), T('t3', '2027-03-07', 99999, '가짜화재해상')]));
    /* [2026-12-20] 해외 결제(원화 금액 0, 외화만): 키워드·예정일·카드만 맞으면 자동(원화 금액은 비교 못 함) — 유튜브 JPY 2,280 문자가 안 잡히던 일 */
    { const fxT = (id, date, merch, o) => T(id, date, 0, merch, Object.assign({ foreign: true, fcur: 'JPY', famt: 2280 }, o || {}));
      add('구독 매칭: 해외 결제 1건이 키워드·예정일에 맞으면 자동', { auto: ['y|2027-03=f1'], ask: [] }, sa([E('y|2027-03', '2027-03-20', ['가짜튜브'], [21603])], [fxT('f1', '2027-03-20', 'FAKE*가짜튜브PREMIU')]));
      add('구독 매칭: 해외 결제라도 키워드가 안 맞으면 후보 아님', { auto: [], ask: [] }, sa([E('y|2027-03', '2027-03-20', ['가짜튜브'], [21603])], [fxT('f1', '2027-03-20', 'OTHER STORE')]));
      add('구독 매칭: 해외 결제라도 예정일 3일 벗어나면 후보 아님', { auto: [], ask: [] }, sa([E('y|2027-03', '2027-03-20', ['가짜튜브'], [21603])], [fxT('f1', '2027-03-23', '가짜튜브')]));
      add('구독 매칭: 해외 결제 후보가 2건이면 확인 필요(fx)', { auto: [], ask: ['y|2027-03:fx:f1+f2'] }, sa([E('y|2027-03', '2027-03-20', ['가짜튜브'], [21603])], [fxT('f1', '2027-03-19', '가짜튜브'), fxT('f2', '2027-03-21', '가짜튜브')]));
      add('구독 매칭: 원화 금액이 맞는 결제가 있으면 그게 우선', { auto: ['y|2027-03=k1'], ask: [] }, sa([E('y|2027-03', '2027-03-20', ['가짜튜브'], [21603])], [fxT('f1', '2027-03-20', '가짜튜브'), T('k1', '2027-03-21', 21603, '가짜튜브')]));
      add('구독 매칭: 다른 카드의 해외 결제는 후보 아님', { auto: [], ask: [] }, sa([{ key: 'y|2027-03', due: '2027-03-20', kws: ['가짜튜브'], amts: [21603], cardId: 'mg' }], [fxT('f1', '2027-03-20', '가짜튜브', { card: 'bz' })]));
      add('구독 매칭: 외화 금액이 없는 해외 결제(원화 0)는 후보 아님', { auto: [], ask: [] }, sa([E('y|2027-03', '2027-03-20', ['가짜튜브'], [21603])], [T('f1', '2027-03-20', 0, '가짜튜브', { foreign: true })])); }
    add('구독 매칭: 취소된 결제는 후보가 아님', { auto: [], ask: [] }, sa([E('a|2027-03', '2027-03-11', ['가짜통신'], [16500])], [T('t1', '2027-03-11', 16500, '가짜통신', { link: 't9' })]));
    add('구독 매칭: 가맹점이 달라도 금액·날짜·카드가 같으면 자동 체크 않고 확인 필요(name)', { auto: [], ask: ['a|2027-03:name:t1'] }, sa([E('a|2027-03', '2027-03-11', ['가짜통신'], [16500])], [T('t1', '2027-03-11', 16500, '전혀다른가게')]));
    add('구독 매칭: 가맹점도 다르고 금액도 다르면 후보 아님', { auto: [], ask: [] }, sa([E('a|2027-03', '2027-03-11', ['가짜통신'], [16500])], [T('t1', '2027-03-11', 17000, '전혀다른가게')]));
    add('구독 매칭: 이름만 다른 결제도 4일 벗어나면 후보 아님', { auto: [], ask: [] }, sa([E('a|2027-03', '2027-03-11', ['가짜통신'], [16500])], [T('t1', '2027-03-15', 16500, '전혀다른가게')]));
    add('구독 매칭: 다른 항목의 키워드에 맞는 결제는 이름만 다른 후보에서 뺌', { auto: ['b|2027-03=t1'], ask: [] }, sa([E('a|2027-03', '2027-03-11', ['가짜통신'], [16500]), E('b|2027-03', '2027-03-11', ['가짜플릭스'], [16500])], [T('t1', '2027-03-11', 16500, '가짜플릭스결제')]));
    add('구독 매칭: 이름만 다른 후보가 4건 이상이면 묻지 않음', { auto: [], ask: [] }, sa([E('a|2027-03', '2027-03-11', ['가짜통신'], [16500])], [1, 2, 3, 4].map(n => T('t' + n, '2027-03-11', 16500, '다른가게' + n))));
    add('구독 매칭: 이름만 다른 후보는 항목 카드와 다른 카드면 제외', { auto: [], ask: [] }, sa([{ key: 'a|2027-03', due: '2027-03-11', kws: ['가짜통신'], amts: [16500], cardId: 'mg' }], [T('t1', '2027-03-11', 16500, '전혀다른가게', { card: 'bz' })]));
    /* [2026-12-18] 카드 문자 오인식: T우주패스(4,900원, 매월 18일) 항목이 12/16 스타벅스 8,480원을 붙잡고 12/18 에스케이텔레콤 4,900원을 못 잡던 일 — 가짜 시나리오로 재현 */
    { const NM = 'T우주패스 올리브영&스타벅스&이마트24', sk = T('s1', '2026-12-18', 4900, '에스케이텔레콤(주)'), sb = T('s2', '2026-12-16', 8480, '(주)스타벅스커피코리아');
      add('키워드: 별칭이 있으면 이름 속 매장 이름은 키워드로 안 씀', ['에스케이텔레콤', 'skt'], C.subKw({ name: NM, al: '에스케이텔레콤, SKT' }));
      add('키워드: 별칭이 없어도 우주패스는 에스케이텔레콤 별칭 포함', true, C.subKw({ name: NM }).indexOf('에스케이텔레콤') >= 0);
      add('구독 매칭: 에스케이텔레콤 4,900원이 T우주패스 항목에 자동·스타벅스 8,480원은 안 붙음(별칭 있음)', { auto: ['u|2026-12=s1'], ask: [] }, sa([E('u|2026-12', '2026-12-18', C.subKw({ name: NM, al: '에스케이텔레콤, SKT' }), [4900])], [sb, sk]));
      add('구독 매칭: 별칭이 없어도(이름 키워드뿐) 스타벅스 8,480원은 안 붙고 SKT 4,900원이 자동', { auto: ['u|2026-12=s1'], ask: [] }, sa([E('u|2026-12', '2026-12-18', C.subKw({ name: NM }), [4900])], [sb, sk]));
      add('구독 매칭: 스타벅스 8,480원만 있으면 아무것도 안 붙음', { auto: [], ask: [] }, sa([E('u|2026-12', '2026-12-18', C.subKw({ name: NM }), [4900])], [sb]));
      add('구독 매칭: 별칭도 키워드도 못 맞춰도 금액·날짜가 같으면 이름만 다름(확인 필요)', { auto: [], ask: ['u|2026-12:name:s1'] }, sa([E('u|2026-12', '2026-12-18', ['전혀다른'], [4900])], [sb, sk]));
      add('구독 매칭: 같은 금액 후보가 둘이면 예정일에 더 가까운 한 건만 자동', { auto: ['u|2026-12=s1'], ask: [] }, sa([E('u|2026-12', '2026-12-18', ['에스케이텔레콤'], [4900])], [sk, T('s3', '2026-12-17', 4900, '에스케이텔레콤')]));
      { const others = ['비데', '유튜브프리미엄', 'T우주패스 쇼핑 11번가', 'BTV'].map((n, i) => E('o' + i + '|2026-12', '2026-12-18', C.subKw({ name: n }), [[11900, 14900, 3900, 13200][i]]));
        add('구독 매칭: 같은 SKT 문자가 비데·유튜브·11번가 쇼핑·BTV(금액 다름)에는 안 붙음(가짜 금액)', { auto: [], ask: [] }, sa(others, [sk, sb])); }
      add('구독 매칭: 금액을 모르는 항목은 키워드·예정일만으로 확인 필요(unk)', { auto: [], ask: ['v|2026-12:unk:s1'] }, sa([E('v|2026-12', '2026-12-18', ['에스케이텔레콤'], [])], [sk])); }
    add('키워드: 넷플릭스 항목에 네이버플러스멤버십 별칭', true, C.subKw({ name: '넷플릭스(가짜)' }).indexOf('네이버플러스멤버십') >= 0);
    add('구독 매칭: 네이버플러스멤버십 6,500원이 넷플릭스 항목에 자동(가짜 예시)', { auto: ['n|2027-03=t1'], ask: [] }, sa([E('n|2027-03', '2027-03-13', C.subKw({ name: '넷플릭스(가짜)' }), [6500])], [T('t1', '2027-03-13', 6500, '네이버플러스멤버십')]));
    add('키워드: 이름에서 자동 + 별칭(SKT↔SK텔레콤, 넷플릭스↔NETFLIX)', [true, true, true], [C.subKw({ name: 'SKT가짜폰' }).indexOf('sk텔레콤') >= 0, C.subKw({ name: '넷플릭스(가짜)' }).indexOf('netflix') >= 0, C.subKw({ name: '가짜뮤직' }).indexOf('가짜뮤직') >= 0]);
    add('키워드: 직접 적으면 그것만', ['가짜상호', '가짜b'], C.subKw({ name: 'SKT', kw: '가짜상호, 가짜B' }));
    add('카드 아닌 결제수단은 제외(계좌·현금·빈칸)', [true, true, true, false], ['계좌이체', '현금', '', 'MG'].map(c => C.subNonCard(c)));
    /* 2026-12-13: 카드를 못 찾은 결제(card '')도 항목의 카드와 상관없이 후보 — 처음 보는 끝번호로 온 문자도 구독 자동 체크에 씀 */
    add('구독 매칭: 카드를 못 찾은 결제도 자동(항목 카드가 정해져 있어도)', { auto: ['a|2027-03=t1'], ask: [] }, sa([{ key: 'a|2027-03', due: '2027-03-11', kws: ['가짜통신'], amts: [16500], cardId: 'mg' }], [T('t1', '2027-03-11', 16500, '가짜통신', { card: '' })]));
    add('구독 매칭: 다른 카드로 찾은 결제는 후보 아님', { auto: [], ask: [] }, sa([{ key: 'a|2027-03', due: '2027-03-11', kws: ['가짜통신'], amts: [16500], cardId: 'mg' }], [T('t1', '2027-03-11', 16500, '가짜통신', { card: 'bz' })])); }
}
/* ===== [2026-12-12] 구독·보험 카드 자동 체크 — 실제 앱에서(가짜 항목·가짜 결제): 자동 체크 → 직접 해제는 같은 달 다시 안 켬 → 승인 → 취소된 결제는 체크 풀림 ===== */
try {
  await withApp('index.html', async (page, errs) => {
    await page.clock.setFixedTime(new Date('2026-12-12T03:00:00Z'));
    const U = '2026-12-01T00:00:00.000Z';
    const subs = { items: [
      { id: 'sa', name: '가짜통신', day: 11, amount: 16500, cat: '통신', card: '가짜카드', u: U }, { id: 'sb', name: '가짜플릭스', day: 13, amount: 9900, cat: '구독', card: '가짜카드', u: U },
      { id: 'sc', name: '가짜계좌납부', day: 11, amount: 16500, cat: '통신', card: '계좌이체', u: U }, { id: 'sd', name: '가짜뮤직', day: 12, amount: 5000, cat: '구독', card: '가짜카드', u: U }, { id: 'se', name: '가짜클라우드', day: 8, amount: 2900, cat: '구독', card: '가짜카드', u: U },
      { id: 'sf', name: '가짜OTT', day: 12, amount: 4400, cat: '구독', card: '가짜카드', u: U }],
      pays: [{ id: 'se|2026-12', itemId: 'se', month: '2026-12', amount: '', done: true, u: U }], cfg: {}, del: {} };   /* se: 예전 방식으로 이미 체크된 달 */
    const tx = (id, date, amt, merch) => ({ id, card: 'cd_x', iss: '', key: '', date, time: '', amt, merch, pay: '', raw: '', src: '', st: 'ok', why: '', cancel: false, link: '', inPerf: null, area: '', mt: '', sub: '', foreign: false, recv: U, u: U });
    const cards = { cards: [{ id: 'cd_x', iss: '', name: '가짜카드', pats: [], tiers: [], basis: 'month', excl: [], mt: '', u: U }], txs: [tx('t6', '2026-12-12', 4400, '전혀다른이름가게'), tx('t5', '2026-12-08', 2900, '가짜클라우드'), tx('t1', '2026-12-11', 16500, '가짜통신-자동납부'), tx('t2', '2026-12-12', 9000, '가짜플릭스'), tx('t3', '2026-12-12', 5000, '가짜뮤직'), tx('t4', '2026-12-11', 5000, '가짜뮤직')], refs: [], del: {} };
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
    add('구독 자동 체크 앱 시험: 금액 다른 결제는 후보 아님·이름만 다름은 확인 필요', ['sf|2026-12:name'], r.ask);
    add('구독 자동 체크 앱 시험: 직접 해제하면 같은 달 다시 안 켬', [false, true, null], r.off);
    add('구독 자동 체크 앱 시험: 승인하면 체크', [true, 'ok', true], r.appr);
    add('구독 자동 체크 앱 시험: 쓴 결제는 한 항목에만', ['t3', 'sd|2026-12'], r.dup);
    add('구독 자동 체크 앱 시험: 결제가 취소되면 체크가 풀리고(직접 해제 아님) 남은 결제로 다시 맞춤', [true, false, 't4'], r.cancel);
    if (errs.length) add('구독 자동 체크 앱 시험: 화면 오류 없음', [], errs);
  });
} catch (e) { add('구독 자동 체크 앱 시험 실행', 'ok', String(e && e.message || e).slice(0, 160)); }
/* ===== [2026-12-10 → 2026-12-13] 카드 결제 기록 — 실제 앱에서 등록대기(카드 설정) → 문자 넣기 → 처음 보는 번호(카드 없이 기록) → 취소 연결 → 구독 자동 체크 =====
   2026-12-13 카드 탭·실적·[회의비로]·카드사 확인 실적(cardref) 삭제 → 화면 없이 구독·보험 자동 체크용 기록만 남음. */
try {
  await withApp('index.html', async (page, errs) => {
    await page.clock.setFixedTime(new Date('2026-12-12T03:00:00Z'));   /* 구독 자동 체크는 오늘 기준 이번·지난달만 보므로 시험 날짜를 고정 */
    const r = await page.evaluate(async () => {
      const U = '2027-01-01T00:00:00.000Z', X = window.AppExtras, A = window.AppCardPerf, out = {};
      X.importSync({ inbox: [
        { kind: 'cardcfg', item: { id: 'cd_g_mg', iss: '하나', name: '가짜 MG', pats: ['하나|1*1*'], tiers: [300000, 600000], excl: ['관리비'], u: U } },
        { kind: 'cardref', item: { card: '가짜 MG', month: '2026-12', amt: 123000, asOf: '2026-12-15', u: U } }],
        subs: { items: [{ id: 'sb_g1', name: '가짜플릭스', day: 10, amount: 9900, cat: '구독', card: '가짜 MG', u: U },
          { id: 'sb_g2', name: '가짜통신', day: 10, amount: 38000, cat: '통신', card: '가짜 MG', u: U }], pays: [], cfg: {}, del: {} } });
      const R = '2026-12-10T03:00:00.000Z';
      out.r1 = A.ingest([
        { id: 'g1', recv: R, text: '[Web발신]\n하나(1*1*)승인\n홍*동\n86,000원 일시불\n12/10 12:30\n가짜국밥\n누적***원' },
        { id: 'g2', recv: R, text: '[Web발신]\n하나(1*1*)승인\n홍*동\n9,900원 일시불\n12/10 08:05\n가짜플릭스' },
        { id: 'g4', recv: R, text: '[Web발신]\nKB국민카드2*2*승인\n홍*동님\n38,000원 일시불\n12/10 13:05\n가짜통신' },
        { id: 'g1', recv: R, text: '(같은 id 다시)' }]);
      const S = () => A.state(), T = id => S().txs.find(t => t.id === 'ct_' + id);
      out.st = ['g1', 'g2', 'g4'].map(i => [T(i).st, T(i).card]);
      out.r2 = A.ingest([{ id: 'g5', recv: R, text: '[Web발신]\n하나(1*1*)취소\n홍*동\n86,000원\n12/10 21:03\n가짜국밥' }]);
      out.link = [T('g1').link, T('g5').link];
      await new Promise(res => setTimeout(res, 400));   /* 자동 체크는 문자 처리 직후 한 번 따로 돌아요 */
      const pays = (X.exportSync().subs || {}).pays || [], P = id => pays.find(p => p.itemId === id && p.month === '2026-12');
      out.sub = [P('sb_g1') && P('sb_g1').done, P('sb_g1') && P('sb_g1').auto && P('sb_g1').auto.tx, P('sb_g2') && P('sb_g2').done, P('sb_g2') && P('sb_g2').auto && P('sb_g2').auto.tx];
      out.ref = S().refs.length;
      out.sync = Object.keys(X.exportSync().cards || {}).sort();
      out.ui = [!!document.getElementById('cardView'), !!document.querySelector('[data-mode="card"]'), typeof window.renderCard];
      return out;
    });
    /* 손계산 — g1 국밥·g2 플릭스는 MG로 기록, g4는 처음 보는 KB 번호 → 카드 없이 기록(대기함 아님). g5 취소 → g1과 서로 연결.
       구독: 가짜플릭스 9,900(12/10) ← g2 / 가짜통신 38,000(12/10, 항목 카드 = MG) ← g4(카드 없음이라 후보) → 둘 다 자동 체크 */
    add('카드 결제 앱 시험: 문자 기록(처음 보는 카드도 카드 없이 기록)', [{ ok: 3, wait: 0, cancel: 0, dup: 1, skip: 0 }, [['ok', 'cd_g_mg'], ['ok', 'cd_g_mg'], ['ok', '']]], [r.r1, r.st]);
    add('카드 결제 앱 시험: 취소 문자는 원 결제와 서로 연결', [{ ok: 0, wait: 0, cancel: 1, dup: 0, skip: 0 }, ['ct_g5', 'ct_g1']], [r.r2, r.link]);
    add('카드 결제 앱 시험: 구독 자동 체크(카드를 못 찾은 결제 포함)', [true, 'ct_g2', true, 'ct_g4'], r.sub);
    add('카드 결제 앱 시험: 카드사 실적(cardref)은 더 받지 않음 · 동기화 묶음은 그대로', [0, ['cards', 'del', 'refs', 'txs']], [r.ref, r.sync]);
    add('카드 결제 앱 시험: 카드 탭 화면·메뉴 없음', [false, false, 'undefined'], r.ui);
    add('카드 결제 앱 시험 중 화면 오류 없음', [], errs);
  }, { waitMs: 800 });
} catch (e) {
  results.push({ name: '카드 결제 앱 시험 실행', ok: false, expected: '실행됨', actual: String(e && e.message || e).slice(0, 300) });
}

/* ===== [2026-12-13] 예전 대기함(카드만 못 찾은 결제)은 카드 없이 기록으로 풀려 구독 자동 체크에 쓰임 (가짜 결제) ===== */
try {
  await withApp('index.html', async (page, errs) => {
    await page.clock.setFixedTime(new Date('2026-12-12T03:00:00Z'));
    const U = '2027-01-01T00:00:00.000Z';
    const cards = { cards: [], refs: [], del: {}, txs: [
      { id: 'ct_old1', card: '', key: '하나|8*8*', date: '2026-12-05', time: '09:00', amt: 16500, merch: '가짜통신', st: 'wait', why: '처음 보는 카드 번호(하나 8*8*) 확인 필요', u: U },
      { id: 'ct_old2', card: '', key: '하나|8*8*', date: '2026-12-05', time: '', amt: 7000, merch: '가짜가게', st: 'wait', why: '처음 보는 카드 번호(하나 8*8*) · 날짜·시각 확인 필요', u: U }] };
    const subs = { items: [{ id: 'sa', name: '가짜통신', day: 5, amount: 16500, cat: '통신', card: '가짜카드', u: U }], pays: [], cfg: {}, del: {} };
    await page.evaluate(({ subs, cards }) => { localStorage.setItem('subscriptions_v1', JSON.stringify(subs)); localStorage.setItem('card_perf_v1', JSON.stringify(cards)); }, { subs, cards });
    await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(800);
    const r = await page.evaluate(async () => {
      const A = window.AppCardPerf; A.subSync(); await new Promise(res => setTimeout(res, 300));
      const T = id => A.state().txs.find(t => t.id === id), p = A.subState().pays.find(x => x.id === 'sa|2026-12');
      return { st: [T('ct_old1').st, T('ct_old2').st], sub: [p && p.done, p && p.auto && p.auto.tx] };
    });
    add('예전 대기함: 카드만 못 찾은 결제는 풀리고, 날짜도 불확실한 결제는 그대로', ['ok', 'wait'], r.st);
    add('예전 대기함: 풀린 결제로 구독 자동 체크', [true, 'ct_old1'], r.sub);
    add('예전 대기함 풀기 시험 중 화면 오류 없음', [], errs);
  });
} catch (e) { add('예전 대기함 풀기 시험 실행', 'ok', String(e && e.message || e).slice(0, 160)); }

/* ===== [2026-12-21] 오늘 화면 「결제 확인 필요」(Life.overdue) — 가짜 구독. 오늘 2026-12-21, 유예 3일.
   손계산: 10일 항목 → 12/10 결제일, 11일 지남 → 포함 · 28일 항목 → 이번 달 28일은 아직 → 11/28, 23일 지남(31일 이내) → 포함 ·
   20일 항목 1일 지남(유예 3일 이하) 제외 · 5일 항목 체크됨 제외 · 1일 항목은 12/15에 만들어 결제일(12/1) 뒤라 제외 → 오래된 순 [28일, 10일] */
try {
  await withApp('index.html', async (page, errs) => {
    const r = await page.evaluate(() => {
      const it = (id, day, u) => ({ id, name: id, day, amount: 1000, u: u || '2026-01-01T00:00:00.000Z' });
      const items = [it('a10', 10), it('a28', 28), it('a20', 20), it('a05', 5), it('a01', 1, '2026-12-15T00:00:00.000Z')];
      const pm = Life.payMap([{ itemId: 'a05', month: '2026-12', done: true }]);
      return Life.overdue(items, pm, '2026-12-21', 3).map(x => [x.id, x.month, x.late]);
    });
    add('결제 확인 필요: 유예 3일 지난 미체크만(체크·유예 안·새 항목 제외)', [['a28', '2026-11', 23], ['a10', '2026-12', 11]], r);
    add('결제 확인 필요 시험 중 화면 오류 없음', [], errs);
  });
} catch (e) { add('결제 확인 필요 시험 실행', 'ok', String(e && e.message || e).slice(0, 160)); }

/* ===== [2026-12-11] 카드 거래내역 등록대기(cardtx) — 가짜 카드·가짜 가맹점·가짜 금액만. 2026-12-13 실적 시험은 뺐고 기록·중복·취소 연결만 ===== */
try {
  await withApp('index.html', async (page, errs) => {
    const r = await page.evaluate(async () => {
      const U1 = '2027-03-01T00:00:00.000Z', U2 = '2027-03-02T00:00:00.000Z', X = window.AppExtras, A = window.AppCardPerf, out = {};
      const cfg = { kind: 'cardcfg', item: { id: 'cd_x1', iss: '하나', name: '가짜 원더', pats: ['하나|7*7*'], tiers: [400000], basis: 'month', excl: [], u: U1 } };
      const R = '2027-02-12T03:00:00.000Z';
      X.importSync({ inbox: [cfg] });
      A.ingest([{ id: 'sx1', recv: R, text: '[Web발신]\n하나(7*7*)승인\n홍*동\n31,000원 일시불\n02/08 12:30\n가짜식당\n누적***원' }]);   // 문자로 먼저 들어온 결제(카드 설정 뒤)
      const tx = (id, o) => ({ kind: 'cardtx', item: Object.assign({ id, card: 'cd_x1', date: '2027-02-10', src: '가짜 거래내역', u: U1 }, o) });
      X.importSync({ inbox: [
        tx('t1', { merch: '가짜H정형외', amt: 50000 }),
        tx('t5', { merch: '가짜카페일', amt: 20000 }),
        tx('t6', { merch: '가짜카페일', amt: -20000 }),
        tx('t7', { merch: '가짜없는곳', amt: -7000 }),
        tx('t8', { merch: '가짜모르는카드', amt: 9000, card: '9*9*' }),
        tx('t9', { merch: '가짜식당', amt: 31000, date: '2027-02-08' }),
        tx('t10', { merch: '가짜식당', amt: 31000, date: '2027-02-08' }),
        tx('t11', { merch: '가짜카페이', amt: 5000, card: '7*7*' })] });
      const S = () => A.state(), T = id => S().txs.find(t => t.id === 'cx_' + id);
      out.st = ['t1', 't5', 't6', 't7', 't8', 't11'].map(i => T(i) && T(i).st);
      out.cancel = [T('t6').cancel, T('t6').amt, T('t6').link === 'cx_t5', T('t5').link === 'cx_t6'];
      out.t7 = [T('t7').st, /원 결제 없음/.test(T('t7').why)];
      out.t8 = [T('t8').st, T('t8').card];
      out.t11 = T('t11').card;
      out.sms = [S().txs.filter(t => t.date === '2027-02-08').length, S().txs.find(t => t.id === 'ct_sx1').st, [T('t9'), T('t10')].filter(Boolean).length];
      out.mt = S().txs.filter(t => t.mt).length;
      const n0 = S().txs.length;
      out.again = [A.importTx([tx('t1', { merch: '가짜H정형외', amt: 50000 }).item]), A.importTx([tx('t99', { merch: '가짜H정형외', amt: 50000 }).item])];
      out.n = S().txs.length - n0;
      S().del['cx_t1'] = U2; S().txs.splice(S().txs.findIndex(t => t.id === 'cx_t1'), 1);
      out.del = [A.importTx([tx('t1', { merch: '가짜H정형외', amt: 50000, u: '2027-03-09T00:00:00.000Z' }).item]).dup, !T('t1')];
      out.upd = [A.importTx([tx('t11', { merch: '가짜카페이', amt: 5500, card: '7*7*', u: U2 }).item]).upd, T('t11').amt, A.importTx([tx('t11', { merch: '가짜카페이', amt: 99000, card: '7*7*', u: U1 }).item]).dup, T('t11').amt];
      out.bad = A.importTx([{ id: 'z', card: 'cd_x1', date: '2027-02-10', amt: 1000, merch: '가짜' }, { id: 'z2', card: 'cd_x1', date: '02/10', amt: 1000, merch: '가짜', u: U1 }]).skip;
      return out;
    });
    /* 같은 날 같은 금액·가맹점 줄이 두 번 오면(t9 = 문자와 같은 결제, t10 = 같은 날 또 한 번 결제한 것) 기존 결제 한 건당 한 줄만 "같은 결제"로 보므로 한 줄만 건너뛰고 한 줄은 들어옴.
       t7 원 결제 없는 취소 → 'wait'(쓰지 않음). t8 모르는 카드 → 카드 없이 'ok'(구독 매칭용). t11 끝번호 7*7* → cd_x1 */
    add('cardtx: 기록(모르는 카드도 카드 없이 기록, 원 결제 없는 취소만 대기)', ['ok', 'ok', 'ok', 'wait', 'ok', 'ok'], r.st);
    add('cardtx: 승인 후 취소 쌍은 서로 연결', [true, 20000, true, true], r.cancel);
    add('cardtx: 원 결제 없는 취소는 "원 결제 없음"으로 대기', ['wait', true], r.t7);
    add('cardtx: 알 수 없는 카드는 카드 없이 기록', ['ok', ''], r.t8);
    add('cardtx: 끝번호로 카드 찾기', 'cd_x1', r.t11);
    add('cardtx: 문자로 먼저 들어온 같은 결제와 겹치지 않음(가맹점 앞부분만 와도), 같은 날 또 한 번 결제한 줄은 들어옴', [2, 'ok', 1], r.sms);
    add('cardtx: 회의비로 자동 전송 안 함', 0, r.mt);
    add('cardtx: 다시 넣어도·id만 달라도 중복', [[1, 1], 0], [r.again.map(x => x.dup), r.n]);
    add('cardtx: 앱에서 지운 거래는 되살리지 않음', [1, true], r.del);
    add('cardtx: 같은 id는 u가 더 최근일 때만 갱신', [1, 5500, 1, 5500], r.upd);
    add('cardtx: u·날짜 형식이 틀린 줄은 읽지 않음', 2, r.bad);
    add('cardtx 앱 시험 중 화면 오류 없음', [], errs);
  }, { waitMs: 800 });
} catch (e) {
  results.push({ name: 'cardtx 앱 시험 실행', ok: false, expected: '실행됨', actual: String(e && e.message || e).slice(0, 300) });
}

/* ===== [2026-12-22-c] 시술 다음 예정일·반복 알림 날짜(index.html // <CYCCALC>) — 가짜 예시 =====
   손계산: 08-20 + 4개월 = 12-20 · 12-01 + 28일 = 12-29(12월은 31일까지라 같은 달) · 2027-11-30 + 3개월 = 2028-02-29(윤년 말일)
   매월 31일: 1/31 → 2/28 → 3/31(원래 정한 31일로 돌아옴) · 매년 2/29: 2028-02-29 → 2029-02-28, 2031-02-28 → 2032-02-29
   늦은 완료: 1/15 매월을 4/20에 완료 → 2/15·3/15·4/15는 지났으므로 5/15 · 당일 완료 → 다음 달 · 일찍 완료(1/15를 1/12에) → 2/15 */
{
  const cb = [...html.matchAll(/\/\/ <CYCCALC>([\s\S]*?)\/\/ <\/CYCCALC>/g)].map(m => m[1]);
  add('시술 주기·반복 계산 구간(<CYCCALC>)을 찾음', 1, cb.length);
  const cc = {}; vm.createContext(cc);
  vm.runInContext('//' + (cb[0] || '') + '\n;globalThis.__c = typeof Cyc !== "undefined" ? Cyc : null;', cc);
  const C = cc.__c, st = (last, o) => Object.assign({ last, done: false }, o);
  if (C) {
    add('시술 예정일: 4개월·4주·윤년 말일', ['2026-12-20', '2026-12-29', '2028-02-29'], [C.skinNext('m4', st('2026-08-20')), C.skinNext('d28', st('2026-12-01')), C.skinNext('m3', st('2027-11-30'))]);
    add('시술 예정일 없음: 주기 없음·받은 적 없음·횟수 소진·이상한 주기', ['', '', '', ''], [C.skinNext('', st('2026-12-01')), C.skinNext('m4', st('')), C.skinNext('m4', st('2026-12-01', { done: true })), C.skinNext('x9', st('2026-12-01'))]);
    add('반복: 매월 31일(말일 → 다시 31일)', ['2027-02-28', '2027-03-31'], [C.repNext('2027-01-31', 1, 31, '2027-01-31'), C.repNext('2027-02-28', 1, 31, '2027-02-28')]);
    add('반복: 매년 2월 29일(평년 28일 → 윤년 29일)', ['2029-02-28', '2032-02-29'], [C.repNext('2028-02-29', 12, 29, '2028-02-29'), C.repNext('2031-02-28', 12, 29, '2031-02-28')]);
    add('반복: 늦은 완료·당일·일찍 완료·6개월(해 넘김)', ['2027-05-15', '2027-02-15', '2027-02-15', '2027-06-20'], [C.repNext('2027-01-15', 1, 15, '2027-04-20'), C.repNext('2027-01-15', 1, 15, '2027-01-15'), C.repNext('2027-01-15', 1, 15, '2027-01-12'), C.repNext('2026-12-20', 6, 20, '2026-12-22')]);
    const a = [{ id: '1', u: 'A', cyc: 'm4' }, { id: '2', u: 'A' }, { id: '3', u: 'B', cyc: '' }], b = [{ id: '1', u: 'A' }, { id: '2', u: 'A', cyc: 'd7' }, { id: '3', u: 'A', cyc: 'm3' }];
    C.fill(a, b, ['cyc']);
    add('같은 수정 시각에서 빠진 새 칸만 서로 채움(수정 시각이 다르면 그대로)', ['m4', 'd7', '', 'm4'], [a[0].cyc, a[1].cyc, a[2].cyc, b[0].cyc]);
  }
}
/* 실제 화면: 알림 저장 → 완료 → 되돌리기, 피부관리 주기 저장 → 오늘 화면 할 일. 날짜는 여는 날 기준으로 만든 가짜 값 */
try {
  await withApp('index.html', async (page, errs) => {
    await page.clock.setFixedTime(new Date('2026-12-22T03:00:00Z'));
    const r = await page.evaluate(() => {
      const out = {}, E = window.AppExtras, $ = i => document.getElementById(i), q = s => document.querySelector(s), t = '2026-12-22', U = '2027-01-01T00:00:00.000Z';   // U: 이 시험이 고친 것(2026-12-22)보다 늦은 시각 = 상황 바꿔 넣기용
      const put = (i, v) => { $(i).value = v; $(i).dispatchEvent(new Event('input', { bubbles: true })); };
      const seed = o => E.importSync(o), sk = id => E.exportSync().skin.items.find(x => x.id === id), rows = () => [...document.querySelectorAll('#td-body .td-row[data-k^="skin:"]')].map(x => [x.querySelector('b').textContent, x.querySelector('i').textContent.replace(/^.*피부 시술 · /, ''), false]).concat([...document.querySelectorAll('#td-body .td-row[data-act="skin"]')].map(x => [x.querySelector('b').textContent, x.querySelector('.dd').textContent, x.classList.contains('soon')]));   // 지금 할 일(3일 앞까지) + 전체 일정 보기
      const openNow = () => { q('#td-body .td-row[data-k^="skin:"]').click(); [...document.querySelectorAll('[data-ux="do"]')].find(x => x.textContent === '날짜 고르기' && x.offsetParent).click(); };
      const today = () => { q('[data-mode="today"], [data-nav="today"], [data-m="today"]').click(); };
      const ses = a => a.map(x => ({ id: 'ss_' + x[0], itemId: 'sk_' + x[0], date: x[1], u: x[2] || '2026-01-01' }));
      seed({ skin: { items: ['a', 'b', 'c', 'd'].map(k => ({ id: 'sk_' + k, name: '가짜시술' + k, total: 5, cost: 1000, date: '2026-01-01', cyc: k === 'a' ? '' : 'd14', u: '2026-01-01' })), sessions: ses([['a', '2026-12-13'], ['b', '2026-12-08'], ['c', '2026-12-19'], ['d', '2026-12-21']]), mems: [], uses: [], del: {} } });
      today(); out.first = rows();
      openNow(); out.opened = $('sk-dlg').open && $('sk-f-name').value; q('[data-sk="d-cancel"]').click();
      const open = id => q('.sk-card[data-id="' + id + '"]').click(), save = () => q('[data-sk="d-save"]').click();
      open('sk_a'); q('#sk-f-cyc [data-v="d7"]').click(); out.preview = $('sk-f-next').textContent.indexOf('2일 지남') >= 0; save(); out.cyc = sk('sk_a').cyc;
      open('sk_a'); $('sk-f-memo').value = '메모만'; save(); out.keep = sk('sk_a').cyc;
      today(); out.rows = rows(); openNow(); q('[data-sk="d-cancel"]').click();
      q('[data-sk="today"][data-id="sk_b"]').click(); today(); out.after = rows();
      seed({ skin: { items: ['a', 'b', 'c'].map(k => ({ id: 'sk_' + k, name: '가짜시술' + k, total: 5, cost: 1000, date: '2026-01-01', cyc: 'd14', u: U })), sessions: ses([['a', '2026-12-12', U], ['c', '2026-12-12', U]]).concat([{ id: 'ss_b', itemId: 'sk_b', date: '2026-12-08', u: U }]), mems: [], uses: [], del: Object.fromEntries(E.exportSync().skin.sessions.filter(x => x.itemId === 'sk_b' && x.id !== 'ss_b').map(x => [x.id, U])) } });
      seed({ skin: { items: [], sessions: ses([['b', '2026-12-12', '2027-01-02']]), mems: [], uses: [], del: {} } }); today(); out.group = rows();
      seed({ reminders: { items: [{ id: 'rm_one', title: '가짜 한 번', date: t, lead: 0, u: '2026-01-01' }, { id: 'rm_e', title: '말일', date: '2027-02-28', rep: 1, day: 31, u: '2026-01-01' }], del: {} } });
      const rm = f => E.exportSync().reminders.items.find(f), it = () => rm(x => x.title === '가짜 반복'), btn = () => q('#rm-list button[data-id="' + it().id + '"]'), edit = id => q('#rm-list .rm-main[data-id="' + id + '"]').click(), rsave = () => q('[data-rm="f-save"]').click();
      const one = rm(x => x.id === 'rm_one'); out.old = [one.rep, one.day];
      $('set-rm-open').click(); q('[data-rm="add"]').click(); put('rm-f-title', '가짜 반복'); put('rm-f-date', t); $('rm-f-lead').value = '1'; q('#rm-f-rep [data-v="12"]').click(); rsave();
      btn().click(); out.done = [it().done, it().date, it().prev, btn().textContent];
      edit(it().id); $('rm-f-memo').value = '메모만'; rsave(); out.memo = [it().prev, it().rep];
      btn().click(); out.undo = [it().date, it().prev, btn().textContent];
      edit(it().id); q('#rm-f-rep [data-v="0"]').click(); rsave(); btn().click(); out.off = [it().rep, it().done];
      edit('rm_e'); out.note = $('rm-f-repnote').textContent.indexOf('2027.02.28 → 2027.03.31 → 2027.04.30') >= 0; $('rm-f-memo').value = 'x'; rsave(); out.day = rm(x => x.id === 'rm_e').day;
      return out;
    });
    add('지금 할 것의 시술에서 날짜 고르기를 누르면 그 관리가 열림', [[['가짜시술b', '오늘', false]], '가짜시술b'], [r.first, r.opened]);
    add('피부관리: 주기 고르면 바로 예정일 표시·저장, 다른 칸만 고쳐도 유지', [true, 'd7', 'd7'], [r.preview, r.cyc, r.keep]);
    add('오늘 할 일: 7일 안·지난 시술만', [['가짜시술a', '2일 지남', false], ['가짜시술b', '오늘', false]], r.rows);
    add('오늘 받았어요를 누르면 할 일에서 빠짐', [['가짜시술a', '2일 지남', false]], r.after);
    add('같은 날 시술 3건 이상은 한 줄', [['피부 시술 3건', 'D-4', true]], r.group);
    add('예전 알림은 반복 없음 그대로', [0, 0], r.old);
    add('반복 알림 완료 → 다음 해로 넘어가고 완료 목록에 안 감', [false, '2027-12-22', '2026-12-22', '되돌리기'], r.done);
    add('반복 알림 메모만 고쳐도 되돌리기 유지', ['2026-12-22', 12], r.memo);
    add('반복 알림 되돌리기', ['2026-12-22', '', '완료'], r.undo);
    add('반복 없음으로 바꾸면 완료로 끝남', [0, true], r.off);
    add('말일로 당겨진 알림을 고쳐도 원래 정한 31일 유지', [true, 31], [r.note, r.day]);
    add('시술 예정일·반복 알림 화면 오류 없음', [], errs);
  }, { waitMs: 800 });
} catch (e) {
  results.push({ name: '시술 예정일·반복 알림 앱 시험 실행', ok: false, expected: '실행됨', actual: String(e && e.message || e).slice(0, 300) });
}

/* ===== [2026-12-24] 등록대기 'medpay'(의료비 입금 캡처) — 실제 앱에서 신청 매칭 → 입금 확인, 가짜 기록만 =====
   손계산 — 회사 예상 = 본인부담 − 세금 6.6%: 50,000 → 3,300 뺀 46,700 / 실비 = 50,000 − 5,000 = 45,000
   m1·m3는 예상액이 똑같음(46,700) → 진료일로 m1만 골라야 함. m2(10,000 → 9,340)는 입금 12,000이라 안 맞음 → 확인함 */
try {
  await withApp('index.html', async (page, errs) => {
    await page.clock.setFixedTime(new Date('2027-01-25T03:00:00Z'));
    const r = await page.evaluate(() => {
      const X = window.AppExtras, U0 = '2027-01-10T00:00:00.000Z', U = '2027-01-25T01:00:00.000Z', out = {};
      const it = (id, date, total) => ({ id, date, who: '본인', place: '가짜의원', total, extra: 0, u: U0 }), cl = (id, t, iid, exp) => ({ id, t, ids: [iid], cdate: '2027-01-05', exp, st: 'claimed', u: U0 });
      const pay = (id, t, amt, date, o) => ({ kind: 'medpay', item: Object.assign({ id, t, amt, date: '2027-01-25', items: [{ date, place: '가짜 의원' }], u: U }, o) });
      const inbox = [pay('mp1', 'co', 46710, '2027-01-02'), pay('mp2', 'in', 45000, '2027-01-02'), pay('mp3', 'co', 12000, '2027-01-03'), pay('mp4', 'co', 30000, '2026-12-01'), pay('mp5', 'co', 30000, '2026-12-01', { u: '2027-01-11T00:00:00.000Z' })];
      X.importSync({ medical: { items: [it('m1', '2027-01-02', 50000), it('m2', '2027-01-03', 10000), it('m3', '2027-01-04', 50000)], claims: [cl('c1', 'co', 'm1', 46700), cl('i1', 'in', 'm1', 45000), cl('c2', 'co', 'm2', 9340), cl('c3', 'co', 'm3', 46700)], cfg: {}, del: {} }, inbox });
      const M = () => X.exportSync().medical, C = id => { const c = M().claims.find(x => x.id === id); return [c.st, c.paid, c.pdate]; }, F = () => X.exportSync().confirm.items.filter(x => /^cf_mp/.test(x.id)).map(x => x.id);
      out.c = ['c1', 'i1', 'c2', 'c3'].map(C); out.f = F();
      const b = JSON.stringify([M().claims, F()]); X.importSync({ inbox }); out.same = b === JSON.stringify([M().claims, F()]);
      X.importSync({ inbox: [pay('mp6', 'co', 12000, '2027-01-03', { diff: true })] }); out.diff = C('c2');
      X.importSync({ medical: { items: [], claims: [Object.assign(cl('c1', 'co', 'm1', 46700), { u: '2027-01-25T02:00:00.000Z' })], cfg: {}, del: {} }, inbox: inbox.slice(0, 1) }); out.undo = C('c1');
      return out;
    });
    add('의료비 입금 등록대기: 금액이 같은 신청 중 진료일이 맞는 것만 입금 확인', [['paid', 46710, '2027-01-25'], ['paid', 45000, '2027-01-25'], ['claimed', null, ''], ['claimed', null, '']], r.c);
    add('의료비 입금 등록대기: 금액이 다르거나 신청이 없으면 확인함에만(오래된 줄은 조용히)', ['cf_mp3', 'cf_mp4'], r.f);
    add('의료비 입금 등록대기: 같은 줄을 다시 읽어도 그대로', true, r.same);
    add('의료비 입금 등록대기: diff 표시가 있으면 예상액과 달라도 등록', ['paid', 12000, '2027-01-25'], r.diff);
    add('의료비 입금 등록대기: 앱에서 입금 확인을 되돌리면 다시 안 들어감', ['claimed', null, ''], r.undo);
    add('의료비 입금 등록대기 화면 오류 없음', [], errs);
  }, { waitMs: 800 });
} catch (e) {
  results.push({ name: '의료비 입금 등록대기 앱 시험 실행', ok: false, expected: '실행됨', actual: String(e && e.message || e).slice(0, 300) });
}

/* ===== [2026-12-29] 홈·구독·피부 화면 계산(index.html // <UXCALC>)과 실제 화면 — 가짜 예시만 ===== */
{
  const cb = [...html.matchAll(/\/\/ <UXCALC>([\s\S]*?)\/\/ <\/UXCALC>/g)].map(m => m[1]), cc = {}; vm.createContext(cc);
  vm.runInContext('//' + (cb[0] || '') + '\n;globalThis.__c = typeof UxC !== "undefined" ? UxC : null;', cc);
  const C = cc.__c; add('홈 화면 계산 구간(<UXCALC>)을 찾음', true, !!C);
  if (C) {
    add('지금 할 일: 기준 날짜가 이른 것부터(날짜 없으면 오늘, 같은 날은 넣은 순서)', ['c', 'b', 'x', 'a', 'd'], C.byDate([{ k: 'a', dt: '2027-03-11' }, { k: 'b', dt: '2027-03-10' }, { k: 'x' }, { k: 'c', dt: '2027-03-01' }, { k: 'd', dt: '2027-04-01' }], '2027-03-10').map(x => x.k));
    add('의료비로 볼 결제: 닥터나우·병원·약국 / 동물병원·일반 가게 제외', [true, true, true, true, false, false], ['주식회사닥터나우', '닥터 나우', '가짜내과의원', '가짜 약국', '가짜동물병원', '가짜커피'].map(C.medMerch));
    add('구독 상태: 확인·지남·오늘·예정', ['ok', 'late', 'today', 'soon'], [['2027-03-05', true], ['2027-03-09', false], ['2027-03-10', false], ['2027-03-11', false]].map(x => C.subState(x[0], x[1], '2027-03-10')));
    /* 손으로 센 요일: 2028-12-31 일요일 → 2029-01-01 공휴일 → 01-02(화). 2029-06-30 토요일 → 07-02(월) */
    add('자동차세 기한: 평일·주말·공휴일 밀림·기한 지난 뒤', ['2026-12-31', '2027-06-30', '2029-01-02', '2029-07-02'], [C.carTax('2026-12-29', []), C.carTax('2027-01-01', []), C.carTax('2029-01-01', ['2029-01-01']), C.carTax('2029-01-03', ['2029-01-01'])]);
    add('캘린더 일정 구분: 피부·차량·그 밖·앱이 복사한 것', ['skin', 'skin', 'car', '', ''], ['레티날 쉬는 날', '가짜피부 상담', '차량 정비', '팀 회의', '📌 차량 점검'].map(x => C.calKind(x, ['가짜피부'])));
    const R = (start, status, at) => ({ clinic: '가짜의원', start, status, at });
    add('다음 예약: 같은 날은 마지막 알림이 최종, 취소·확인 필요·지난 것 제외', ['2027-03-12 15:00'], C.nextResv([R('2027-03-12 14:00', '예약', '2027-03-01 09:00'), R('2027-03-12 15:00', '변경', '2027-03-02 09:00'), R('2027-03-13 10:00', '예약', '2027-03-01 09:00'), R('2027-03-13 10:00', '취소', '2027-03-03 09:00'), R('2027-03-14 10:00', '확인 필요', '2027-03-03 09:00'), R('2027-03-01 10:00', '예약', '2027-02-03 09:00')], '2027-03-10').map(x => x.start));
    const tx = C.calText([{ date: '2027-03-12', time: '15:00', t: '가짜의원 예약', src: 'resv' }, { date: '2027-03-20', time: '', t: '가짜시술', src: 'cyc' }], '2027-03-10');
    add('캘린더 반영 요청 글: 중복 금지 안내·예약과 예정일 구분', [true, true, true], [/이미 있으면 새로 만들지 말고/.test(tx), tx.includes('- 2027-03-12 (금) 15:00 · 가짜의원 예약 [병원 예약]'), tx.includes('- 2027-03-20 (토) 종일 · 가짜시술 [주기로 계산한 예정일, 병원 예약 아님]')]);
  }
}
/* ===== [2026-12-30] 옷 사이즈 — 의류군 · 바지 밴딩 분리 · 단면↔둘레 · 신호등 · 붙여넣기 · 성공 사이즈(FITCALC, 가짜 치수) ===== */
{
  const fc = {}; vm.createContext(fc);
  vm.runInContext(blk('FITCALC') + '\n;globalThis.__f = typeof Fit !== "undefined" ? Fit : null;', fc);
  const F = fc.__f, J = x => JSON.parse(JSON.stringify(x));
  add('옷 사이즈 계산 구간(<FITCALC>)을 찾음', true, !!F);
  if (F) {
    const p = (o) => Object.assign({ kind: '바지', name: '', note: '', size: '', m: {} }, o);
    add('바지 분리: 낱말·글자 사이즈·직접 고름·숫자 사이즈', ['pants_b', 'pants_b', 'pants_b', 'pants', 'pants', 'pants', 'pants_b'],
      [p({ name: '가짜 밴딩 팬츠' }), p({ note: '조거' }), p({ size: 'M', m: { 허리: 76 } }), p({ size: 'M', m: { 허리: 84 } }), p({ size: '32', m: { 허리: 76 } }), p({ name: '가짜 밴딩 팬츠', fitType: 'standard' }), p({ fitType: 'banding', size: '34' })].map(F.group));
    const t = (o) => Object.assign({ kind: '티셔츠', name: '', note: '', m: {} }, o);
    add('티셔츠 반팔·긴팔: 소매길이 → 이름, 직접 고름 우선', ['tee_s', 'tee_l', 'tee_l', 'tee_s'], [t({ m: { 소매: 23 } }), t({ m: { 소매: 61 } }), t({ name: '가짜 긴소매 티' }), t({ m: { 소매: 61 }, sleeve: 'short' })].map(F.group));
    add('단면 58 → 둘레 116(상의 가슴·바지 허리), 둘레 그대로', [116, 84, 116], [F.convert('티셔츠', '가슴', 58, 'flat'), F.convert('바지', '허리', 42, 'flat'), F.convert('티셔츠', '가슴', 116, 'round')]);
    add('바지 밑단·허벅지는 단면 저장: 단면 그대로, 둘레는 ÷2', [23, 23, 31], [F.convert('바지', '밑단', 23, 'flat'), F.convert('바지', '밑단', 46, 'round'), F.convert('바지', '허벅지', 31, 'flat')]);
    add('어깨·기장·소매·총장은 환산 없음', [50, 70, 60, 104], [F.convert('셔츠', '어깨', 50, 'flat'), F.convert('셔츠', '기장', 70, 'flat'), F.convert('셔츠', '소매', 60, 'flat'), F.convert('바지', '총장', 104, 'flat')]);
    add('신호등 경계: ±2 추천 · ±4 주의 · 초과 비추천', ['ok', 'ok', 'warn', 'warn', 'bad', 'bad'], [2, -2, 2.1, -4, 4.1, -6].map(F.grade));
    const c = F.compare(['어깨', '가슴', '소매'], { 어깨: 52, 가슴: 113, 소매: 23 }, { 어깨: 50, 가슴: 116, 소매: 61 });
    add('비교: 반팔↔긴팔이면 소매 제외, 가장 나쁜 항목이 판정', [true, 'warn', 5, [2, -3]], [c.skipSleeve, c.worst, c.sum, J(c.rows.map(r => r.d))]);
    const rows = F.parse('사이즈 총장 어깨너비 가슴단면 소매길이\nM 70 50 58 22\n95 72 52 60 23', '티셔츠', ['어깨', '가슴', '기장', '소매']);
    add('붙여넣기(표): 열 이름·단면 표기 읽음', [['M', '95'], { 기장: 70, 어깨: 50, 가슴: 58, 소매: 22 }, { 가슴: 'flat' }], J([rows.map(r => r.label), rows[0] && rows[0].m, rows[0] && rows[0].b]));
    const line = F.parse('32 허리둘레 84 밑위 30 총기장: 104cm', '바지', ['허리', '밑위', '총장']);
    add('붙여넣기(한 줄): 둘레 표기·총장', [['32'], { 허리: 84, 밑위: 30, 총장: 104 }, { 허리: 'round' }], J([line.map(r => r.label), line[0] && line[0].m, line[0] && line[0].b]));
    add('붙여넣기: 읽을 게 없으면 빈 목록', 0, F.parse('가짜 문장', '바지', ['허리']).length);
    add('성공 사이즈: 딱맞음만 브랜드·의류군·사이즈별 건수', [{ brand: '가', g: 'tee_s', size: 'S', n: 2 }],
      J(F.success([{ brand: '가', g: 'tee_s', size: 'S', fit: 'ok' }, { brand: '가', g: 'tee_s', size: 's', fit: 'ok' }, { brand: '가', g: 'tee_s', size: 'M', fit: 'big' }, { brand: '가', g: null, size: 'S', fit: 'ok' }])));
  }
}
try {
  const { seed } = await import('./ux-seed.mjs');
  await withApp('index.html', async (page, errs) => {
    await page.clock.setFixedTime(new Date('2027-03-10T03:00:00Z'));
    await page.evaluate(o => { localStorage.clear(); Object.keys(o).forEach(k => localStorage.setItem(k, JSON.stringify(o[k]))); localStorage.setItem('app_mode_v1', 'shop'); localStorage.setItem('start_mode_v1', 'last'); localStorage.setItem('sk_tab_v1', 'manual'); }, seed);
    await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(700);
    const snap = () => page.evaluate(() => ({ top: window.scrollY, home: !document.getElementById('todayView').hidden && getComputedStyle(document.getElementById('todayView')).display !== 'none' }));
    add('새로 열면(예전 기억이 쇼핑이어도) 홈 맨 위', { top: 0, home: true }, await snap());
    const ks = Object.keys(seed), keep = () => page.evaluate(k => k.map(x => { const d = JSON.parse(localStorage.getItem(x)); return [x].concat(Object.keys(d).filter(y => Array.isArray(d[y])).map(y => y + d[y].length)).join(' '); }), ks);
    await page.evaluate(() => window.AppCardPerf.subSync()); await page.waitForTimeout(150);   // 카드 결제 ↔ 구독 자동 대조를 바로 한 번(결제 확인 1건이 생김)
    const k0 = await keep();
    const r = await page.evaluate(async () => {
      const q = s => document.querySelector(s), qa = s => [...document.querySelectorAll(s)], wait = ms => new Promise(f => setTimeout(f, ms)), out = {};
      q('#modeSub').click(); q('#modeToday').click(); await wait(50);
      if (q('[data-ux="more"]')) q('[data-ux="more"]').click();
      out.dts = qa('#td-body .td-row[data-dt]').map(x => x.dataset.dt); out.kinds = qa('#td-body .td-row[data-dt]').map(x => x.dataset.k.split(':')[0]).filter(k => k !== 'sys');   // 백업 연결 안내는 뺌
      out.tiles = qa('.ux-t4 button').map(b => b.querySelector('span').textContent);
      out.home = q('#td-body').textContent;
      q('#modeSub').click(); await wait(50); out.sub = qa('.sb-st').map(x => x.textContent + (x.classList.contains('ok') ? '/ok' : x.classList.contains('warn') ? '/warn' : ''));
      q('#modeSkin').click(); await wait(50); const vis = () => ['today', 'plan', 'pkg'].filter(k => !q('#sk-p-' + k).hidden);
      out.seg = [vis()]; q('#sk-seg [data-t="plan"]').click(); out.seg.push(vis()); out.req = !!q('[data-sk="calreq"]'); q('#sk-seg [data-t="pkg"]').click(); out.seg.push(vis()); out.resv = !!q('#sk-p-pkg #sk-resv');
      return out;
    });
    add('지금 할 일이 실제 화면에서 날짜순', [...r.dts].sort(), r.dts);
    add('지금 할 일: 미청구 의료비 → 닥터나우 확인 → 미결제 → 오늘(레티날) → 내일 차량 → 시술', ['mednone', 'mdc', 'sub', 'ret', 'cal', 'skin'], r.kinds);
    add('홈 요약 4칸 순서', ['다음 피부 시술', '자동차보험·세금', '회의비 잔액', '미청구 의료비'], r.tiles);
    add('홈에 일반 구독 예정 줄 없음', false, r.home.includes('가짜예정'));
    add('구독 배지: 확인·미확인·예정', ['결제 예정', '결제 확인/ok', '미결제 확인 필요/warn'], [...r.sub].sort());
    add('피부관리 3탭과 예약 이력 위치', [['today'], ['plan'], ['pkg'], true, true], [...r.seg, r.req, r.resv]);
    add('화면을 돌아다녀도 저장된 기록·항목 수 그대로', k0, await keep());
    await page.evaluate(() => window.scrollTo(0, 400)); await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(600);
    add('다시 열어도 홈 맨 위', { top: 0, home: true }, await snap());
    add('홈·구독·피부 화면 오류 없음', [], errs);
  }, { waitMs: 500 });
} catch (e) { results.push({ name: '홈·구독·피부 화면 시험 실행', ok: false, expected: '실행됨', actual: String(e && e.message || e).slice(0, 300) }); }

/* ===== [2026-12-31] 버그 총점검 — 조용히 바뀌거나 사라지던 기록(앱 2026-12-31-c / Code.gs v47). 고치기 전 코드에서 모두 ❌였던 시험 ===== */
{
  const J = x => JSON.parse(JSON.stringify(x));
  // 서버: 4만 자 경계의 이모지 — UTF-8로 저장되는 가짜 시트(반쪽 글자는 깨짐)
  const g = [], utf8 = x => typeof x === 'string' ? Buffer.from(x, 'utf8').toString('utf8') : x;
  const sh = { getLastRow: () => g.length, getRange: (r, c, h = 1, w = 1) => ({ getValue: () => (g[r - 1] || [])[c - 1] ?? '', getValues: () => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, k) => (g[r - 1 + i] || [])[c - 1 + k] ?? '')), setValues: v => v.forEach((row, i) => { g[r - 1 + i] = row.map(utf8); }) }) };
  const day = d => new Date(d + 'T00:00:00+09:00'), ymd = d => new Date(d.getTime() + 9 * 3600000).toISOString();
  const today = ymd(new Date()).slice(0, 10), D = n => new Date(day(today).getTime() + n * 86400000);
  const ev = (id, a, b, all) => ({ getId: () => id, getTitle: () => id, isAllDayEvent: () => all, getAllDayStartDate: () => a, getStartTime: () => a, getEndTime: () => b, getLocation: () => '' });
  const evs = [ev('여행', D(-1), D(2), true), ev('어제끝', D(-1), D(0), true), ev('밤샘', new Date(D(0).getTime() - 3600000), new Date(D(0).getTime() + 3600000), false), ev('내일', D(1), D(2), true)];
  const made = [], cal = { getName: () => '가짜', getEvents: () => evs, createEvent: (t, a, b, o) => { made.push(o.description.split('\n')[0]); return { getId: () => 'n' + made.length, removeAllReminders() {}, addPopupReminder() {} }; }, getEventById: () => ({ deleteEvent() {} }) };
  const G = loadGas('gas/Code.gs', { SpreadsheetApp: { flush() {}, getActiveSpreadsheet: () => ({}) }, Session: { getScriptTimeZone: () => 'Asia/Seoul' }, CalendarApp: { getCalendarById: () => cal },
    Utilities: { formatDate: (d, tz, f) => f === 'HH:mm' ? ymd(d).slice(11, 16) : ymd(d).slice(0, 10), parseDate: s => new Date(s.replace(' ', 'T') + ':00+09:00') } });
  const txt = '{"a":"' + '가'.repeat(39993) + '😀끝"}'; G.saveRaw_({ getSheetByName: () => sh }, txt);
  add('원본 저장: 조각 경계의 이모지가 깨지지 않음', [2, true], [g.filter(r => r[0]).length, G.readRaw_(sh) === txt]);
  let map = {}; Object.assign(G, { readCalMap_: () => ({}), readAgendaMap_: () => ({}), readCouponCalMap_: () => ({}), readLeaveCalMap_: () => ({}), readMedCalMap_: () => map, writeMedCalMap_: (s, m) => { map = m; }, getCal_: () => cal });
  add('오늘 일정: 어제 시작해 이어지는 일정은 오늘로, 끝난 일정은 뺌', [['여행', today], ['밤샘', today], ['내일', ymd(D(1)).slice(0, 10)]], J(G.agendaList_('x', 7).events.map(e => [e.id, e.date])));
  const md = p => ({ cfg: { cal: true }, items: [{ id: 'm', date: today, place: p }], claims: [{ id: 'c', t: 'co', ids: ['m'], cdate: today, due: ymd(D(20)).slice(0, 10), exp: 1000, st: 'claimed' }] });
  G.syncMedCalendar_({}, md('가의원')); G.syncMedCalendar_({}, md('가의원')); G.syncMedCalendar_({}, md('나의원'));
  add('의료비 입금 일정: 그대로면 안 만들고 병원이 바뀌면 설명을 새로 씀', [today + ' 가의원', today + ' 나의원'], made);
}
try {
  const { seed } = await import('./ux-seed.mjs');
  const U = '2027-03-01T00:00:00.000Z', U2 = '2027-03-09T00:00:00.000Z';
  await withApp('index.html', async (page, errs) => {
    page.on('dialog', d => d.accept());
    const load = async (over = {}) => { await page.clock.setFixedTime(new Date('2027-03-10T03:00:00Z')); await page.evaluate(o => { localStorage.clear(); Object.keys(o).forEach(k => localStorage.setItem(k, JSON.stringify(o[k]))); }, Object.assign({}, seed, over)); await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(250); };
    const get = k => page.evaluate(k => JSON.parse(localStorage.getItem(k)), k), run = (f, a) => page.evaluate(f, a), wait = ms => page.waitForTimeout(ms);
    add('카드 문자: 누적 금액이 어디 있어도 결제액만 읽음', [[81800, '가짜치킨'], [5000, '가짜커피'], [5000, '가짜커피'], [null, '가짜커피']], await run(() => ['가짜카드 1*2* 승인 홍*동 81,800원 일시불 03/02 21:27 가짜치킨 누적1,234,567원', '가짜카드 승인 누적 1,234,567원 5,000원 03/02 21:27 가짜커피', '가짜카드 승인 03/02 21:27 5,000원 가짜커피 누적 1,234,567원', '가짜카드 03/02 21:27 가짜커피 누적1,234,567원'].map(t => { const r = window.AppMeeting.parseSms(t); return [r.amount, r.item]; })));
    // 회의비: 목록에 없는 카드 구분
    await load({ meeting_budget_app_v1: { cardTypes: ['MG', '원더'], budgets: { '2027-03': 300000 }, expenses: [{ id: 'e1', date: '2027-03-04', item: '가짜 커피', amount: 48000, cardType: '옛카드', u: U }], settings: {} } });
    await run(() => { document.querySelector('[data-edit="e1"]').click(); document.querySelector('[data-save="e1"]').click(); });
    add('회의비 수정: 목록에서 지운 카드 구분이 첫 카드로 바뀌지 않음', '옛카드', (await get('meeting_budget_app_v1')).expenses[0].cardType);
    // 쇼핑: 다른 기기가 지운 분류를 쓰는 품목
    const sh = (id, cat) => ({ id, cat, item: '가짜' + id, qty: 1, purchasePrice: 1000, purchaseDate: '2027-03-01', u: U });
    await load({ opts_v1: { shopCats: [{ k: 'c_x', label: '가짜분류', u: U, del: true }] }, shopping_history_app_v1: { items: [sh('s1', 'c_x'), sh('s2', 'c_none')], del: {} } });
    add('쇼핑: 지운 분류를 쓰는 품목이 사라지지 않고 분류가 되살아남', [[['s1', 'c_x'], ['s2', 'electronics']], false], [await run(() => window.AppExtras.exportSync().shopping.items.map(i => [i.id, i.cat])), (await get('opts_v1')).shopCats[0].del]);
    // 구독: 금액 이력 · 갱신일 알림 · 소수 금액
    const sub = o => ({ subscriptions_v1: { items: [Object.assign({ id: 'sx', name: '가짜약정', day: 20, amount: 12000, cat: '구독', card: '가짜카드', endKind: '갱신일', endDate: '2027-03-20', hist: [{ from: '0000-01', amount: 10000 }, { from: '2027-01', amount: 12000 }], u: U }, o)], pays: [], cfg: {}, del: {} } });
    const edit = v => run(v => { const $ = x => document.getElementById(x); $('modeSub').click(); document.querySelector('.sb-row[data-id="sx"]').click(); Object.keys(v).forEach(k => { $(k).value = v[k]; }); const was = $('sb-f-amount').value; document.querySelector('#sb-dlg [data-sb="d-save"]').click(); return was; }, v);
    const it = async () => { const i = (await get('subscriptions_v1')).items[0]; return [i.amount, i.hist.map(h => h.from + ':' + h.amount).join()]; };
    await load(sub()); await edit({ 'sb-f-amount': '11000', 'sb-f-hfrom': '2026-06' });
    add('구독 금액: 지난 달부터의 금액을 넣어도 현재 금액은 그대로', [12000, '0000-01:10000,2026-06:11000,2027-01:12000'], await it());
    await edit({ 'sb-f-amount': '' }); const v1 = await it(); await edit({ 'sb-f-amount': '13000' });
    add('구독 금액: 변동으로 비우면 이번 달부터 변동, 다시 넣으면 그 금액', [[null, '0000-01:10000,2026-06:11000,2027-01:12000,2027-03:null'], [13000, '0000-01:10000,2026-06:11000,2027-01:12000,2027-03:13000']], [v1, await it()]);
    const rm = async p => (await get('reminders_v1')).items.filter(r => r.id.indexOf(p) === 0).map(r => r.id.slice(-10) + ':' + r.done);
    await load(sub()); await edit({ 'sb-f-enddate': '2027-04-20' }); await edit({ 'sb-f-enddate': '2027-03-20' }); const r1 = await rm('rm_sbe_');
    await run(() => { document.getElementById('modeToday').click(); if (document.querySelector('[data-ux="more"]')) document.querySelector('[data-ux="more"]').click(); document.querySelector('[data-ux="quick"][data-k^="rm:rm_sbe_"]').click(); }); await edit({ 'sb-f-memo': '가짜' });
    add('갱신일 알림: 날짜를 바꿨다 되돌리면 다시 뜨고, 직접 완료한 것은 안 살아남', [['2027-03-20:false', '2027-04-20:true'], ['2027-03-20:true', '2027-04-20:true']], [r1, await rm('rm_sbe_')]);
    await load(sub({ amount: 9900.5, hist: [] })); add('금액 칸: 소수가 섞인 금액이 10배로 보이지 않음', '9901', await edit({}));
    // 도수치료 한도 알림: 완료하면 다음 날 다시 안 뜸(30회 중 26회 = 잔여 4회)
    await load({ manual_care_v1: { items: Array.from({ length: 26 }, (_, i) => ({ id: 'p' + i, date: '2027-02-' + String(1 + i).padStart(2, '0'), cnt: 1, part: '허리', cost: 0, paid: 0, claimed: true, dz: '가짜질환', u: U })), del: {} } });
    const r5 = async () => (await get('reminders_v1')).items.filter(r => /^rm_mpl_.*_r5$/.test(r.id)).map(r => [r.date, r.done]); const d1 = await r5();
    await run(() => { const o = JSON.parse(localStorage.getItem('reminders_v1')); o.items.forEach(r => { r.done = true; }); localStorage.setItem('reminders_v1', JSON.stringify(o)); }); await page.clock.setFixedTime(new Date('2027-03-11T03:00:00Z')); await page.reload({ waitUntil: 'load' }); await wait(250);
    add('도수 한도 알림: 완료하면 다음 날 다시 뜨지 않음', [[['2027-03-10', false]], [['2027-03-10', true]]], [d1, await r5()]);
    // 피부관리: 수정 창을 연 사이 다른 기기에서 들어온 회차·사용 내역
    const sk = Object.assign({}, seed.skin_care_v1, { mems: [{ id: 'mm', clinic: '가짜피부과', name: '', paid: 100000, credit: 120000, date: '2027-02-01', memo: '', u: U }], uses: [{ id: 'mu1', memId: 'mm', date: '2027-02-10', memo: '', amt: 10000, u: U }, { id: 'mu0', memId: 'mm', date: '2027-02-11', memo: '', amt: 5000, u: U }] });
    const sk2 = Object.assign({}, sk, { sessions: sk.sessions.concat({ id: 'ks2', itemId: 'k1', date: '2027-03-09', u: U2 }), uses: sk.uses.concat({ id: 'mu2', memId: 'mm', date: '2027-03-09', memo: '', amt: 20000, u: U2 }) });
    await load({ skin_care_v1: sk });
    await run(o => { const q = s => document.querySelector(s); q('#modeSkin').click(); q('.sk-card[data-id="k1"], [data-sk="edit"][data-id="k1"]').click(); window.AppExtras.importSync({ skin: o }); q('#sk-dlg [data-sk="d-save"]').click(); }, sk2);
    const s1 = (await get('skin_care_v1')).sessions.map(x => x.id); await load({ skin_care_v1: sk });
    await run(o => { const q = s => document.querySelector(s); q('#modeSkin').click(); q('[data-sk="mem-edit"][data-id="mm"]').click(); q('#skm-dlg [data-skm="delUse"][data-i="1"]').click(); window.AppExtras.importSync({ skin: o }); q('#skm-dlg [data-skm="save"]').click(); }, sk2);
    const s2 = await get('skin_care_v1');
    add('피부관리: 수정 창을 연 사이 들어온 회차·사용 내역은 남고, 창에서 지운 것만 지워짐', [['ks1', 'ks2'], ['mu1', 'mu2'], ['mu0']], [s1, s2.uses.map(x => x.id), Object.keys(s2.del)]);
    // 의료비: 묶음 신청에서 진료 1건 삭제. 회사 30,000 − 1,980 = 28,020 / 10,000 − 660 = 9,340, 합 37,360
    const med = exp => ({ medical_exp_v1: { items: [{ id: 'm1', date: '2027-03-01', who: '본인', place: '가짜의원', total: 30000, extra: 0, u: U }, { id: 'm2', date: '2027-03-01', who: '본인', place: '가짜약국', total: 10000, extra: 0, u: U }], claims: [{ id: 'c1', t: 'co', ids: ['m1', 'm2'], cdate: '2027-03-02', due: '2027-03-25', exp, pdate: '', paid: null, st: 'claimed', u: U }], cfg: {}, del: {} } });
    const delM2 = async exp => { await load(med(exp)); await run(() => { document.getElementById('modeMed').click(); document.querySelector('.md-row[data-id="m2"]').click(); }); await wait(80); await run(() => { if (!document.getElementById('md-dlg').open) document.querySelector('[data-md="edit"][data-id="m2"]').click(); document.querySelector('#md-dlg [data-md="d-delete"]').click(); }); const c = (await get('medical_exp_v1')).claims[0]; return [c.ids.join(), c.exp]; };
    add('의료비: 묶음에서 1건을 지우면 예상액도 줄고, 직접 고친 예상액은 그대로', [['m1', 28020], ['m1', 35000]], [await delM2(37360), await delM2(35000)]);
    // 삭제 되돌리기: 지운 기록만 돌아오고 같은 주소의 다른 앱 기록은 그대로
    await load({ other_app: '옛값', srv_ver_v1: { v: 'x' } }); await run(() => { const q = s => document.querySelector(s); q('#modeSkin').click(); q('.sk-card[data-id="k1"], [data-sk="edit"][data-id="k1"]').click(); q('#sk-dlg [data-sk="d-delete"]').click(); }); await wait(250);
    const gone = (await get('skin_care_v1')).items.length; await run(() => { localStorage.setItem('other_app', '"새값"'); document.getElementById('undo-do').click(); }); await wait(700);
    add('삭제 되돌리기: 지운 기록은 돌아오고 다른 앱 기록은 안 건드리며 다음 동기화는 전체 받기', [0, 1, '새값', null], [gone, (await get('skin_care_v1')).items.length, await get('other_app'), await get('srv_ver_v1')]);
    add('버그 총점검 시험 중 화면 오류 없음', [], errs);
  }, { waitMs: 300 });
} catch (e) { results.push({ name: '버그 총점검 시험 실행', ok: false, expected: '실행됨', actual: String(e && e.message || e).slice(0, 300) }); }

/* ===== [2026-12-31] 홈 아이콘 메뉴 · 움직임 3개(앱 2026-12-31-d): ✓는 실제로 저장·백업됐을 때만 ===== */
try {
  const { readFileSync } = await import('node:fs'), { seed } = await import('./ux-seed.mjs');
  const cuts = JSON.parse(readFileSync('mylife.webmanifest', 'utf8')).shortcuts.map(x => x.url);
  await withApp('index.html', async (page0) => {
    const browser = page0.context().browser(), errs = [];
    const srv = fakeServer(Object.assign(baseData(), { _rev: 'r0' })), D = await device(browser, srv, 'D', baseData(), { ls: Object.assign({}, seed, { meeting_budget_app_v1: baseData() }) }), pg = D.page;
    const opened = [];
    for (const u of [...cuts, './?go=price']) { await pg.goto(new URL(u, 'http://golden.local/index.html').href, { waitUntil: 'load' }); await pg.waitForTimeout(500);
      opened.push(await pg.evaluate(() => [(document.querySelector('dialog[open]') || {}).id || '', ['todayView', 'medView', 'shopView', 'priceView'].find(v => !document.getElementById(v).hidden), location.search])); }
    add('홈 아이콘 메뉴: 의료비 입력 · 회의비 입력 · 구매 기록이 바로 열림(옛 메뉴의 가격 체크도 열림)', [['md-sms-dlg', 'medView', ''], ['qk-dlg', 'todayView', ''], ['sh-dlg', 'shopView', ''], ['', 'priceView', '']], opened);
    // 설정 단추 표시를 처음부터 끝까지 기록
    await pg.goto('http://golden.local/index.html', { waitUntil: 'load' }); await pg.waitForTimeout(800); await D.sync(); await D.sync(); await pg.waitForTimeout(2300);
    await pg.evaluate(() => { const b = document.getElementById('gSettings'); window.__bk = []; new MutationObserver(() => { const c = ['bk-run', 'bk-ok'].filter(x => b.classList.contains(x)).join(); if (c !== window.__bk[window.__bk.length - 1]) window.__bk.push(c); }).observe(b, { attributes: true, attributeFilter: ['class'] }); });
    const marks = async f => { await pg.evaluate(() => { window.__bk = []; }); await f(); await pg.waitForTimeout(2300); return pg.evaluate(() => window.__bk.filter(Boolean)); };
    const touch = () => pg.evaluate(() => window.AppSync.touch());
    add('백업 ✓: 바뀐 게 없어 보내지 않으면 아무 표시 없음', [], await marks(() => D.sync()));
    add('백업 ✓: 보내는 동안 고리 → 서버 저장 확인 뒤 ✓', ['bk-run', 'bk-ok'], await marks(async () => { await touch(); await D.sync(); }));
    add('백업 ✓: 보내는 사이 또 바뀌어 못 올린 변경이 남으면 ✓ 없음', ['bk-run'], await marks(async () => { await touch(); await pg.evaluate(() => { const o = window.AppSync.onState; window.AppSync.onState = () => { o(); if (window.AppSync.state().stage === 'verify') window.AppSync.touch(); }; const p = window.AppSync.up(true); return p.then(() => { window.AppSync.onState = o; }); }); }));
    await pg.route('https://script.google.com/**', r => r.request().method() === 'POST' ? r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' }, body: '{"ok":false,"error":"가짜 오류"}' }) : r.fallback());
    add('백업 ✓: 서버가 저장에 실패하면 ✓ 없음', ['bk-run'], await marks(async () => { await touch(); await D.sync(); }));
    await pg.unroute('https://script.google.com/**');
    // 저장 알림 ✓: 성공 / 저장공간이 가득 차 실패
    const add1 = full => pg.evaluate(async full => { const $ = x => document.getElementById(x), raw = Storage.prototype.setItem; if (full) Storage.prototype.setItem = function (k) { if (k === 'guide_v1') { try { raw.call(this, k, 'x'.repeat(6e6)); } catch (e) { throw e; } } return raw.apply(this, arguments); };
      $('modeToday').click(); document.querySelector('[data-ux="gdedit"]').click(); document.querySelector('#guideView [data-gd="edit"]').click(); document.querySelector('#gd-dlg [data-gd="d-save"]').click(); Storage.prototype.setItem = raw; const t = $('pc-toast'); return [t.classList.contains('ok'), t.textContent.slice(0, 8)]; }, full);
    const okT = await add1(false), badT = await add1(true);
    add('저장 알림: 저장되면 ✓, 저장공간이 가득 차 실패하면 ✓ 없이 실패로 알림', [[true, '저장했어요.'], [false, '저장하지 못했어']], [okT, badT]);
    // 창·펼치기 움직임과 동작 줄이기
    const move = async rm => { await pg.emulateMedia({ reducedMotion: rm }); return pg.evaluate(async () => { const wait = ms => new Promise(f => setTimeout(f, ms)), $ = x => document.getElementById(x); $('modeToday').click(); await wait(300);
      $('uxAdd').click(); const dlg = $('ux-add-dlg').getAnimations().length > 0; $('ux-add-dlg').close();
      const d = document.querySelector('#td-body details.ux-fold'); d.open = false; await wait(400); const h0 = d.offsetHeight; d.open = true; const h1 = d.offsetHeight; await wait(500); const h2 = d.offsetHeight;
      return [dlg, h2 > h0, h1 < h2, !('interpolateSize' in document.documentElement.style)]; }); };
    const m1 = await move('no-preference'), m2 = await move('reduce');
    add('창·펼치기: 움직이며 열리고, 동작 줄이기면 바로 열림', [[true, true, m1[3] ? false : true], [false, true, false]], [m1.slice(0, 3), m2.slice(0, 3)]);
    errs.push(...D.errs.filter(x => !/저장 실패/.test(x))); add('홈 아이콘 메뉴·움직임 시험 중 화면 오류 없음', [], errs); await D.ctx.close();
  }, { waitMs: 300 });
} catch (e) { results.push({ name: '홈 아이콘 메뉴·움직임 시험 실행', ok: false, expected: '실행됨', actual: String(e && e.message || e).slice(0, 300) }); }

/* ===== [2027-01-02] 앱·시트 숫자 맞추기(앱 2027-01-02-a / Code.gs v48): 같은 가짜 기록을 앱과 서버 표에 함께 넣어 대조 =====
   손계산 — 멤버십 1: 적립 120,000 − (30,000 + 20,000(날짜 없음) + 15,000('7/16')) = 55,000 / 멤버십 2: 50,000 − 60,000 = −10,000
   총연봉 — 2026: 50,000,000 + 3,000,000 + 2,000,000 + (1,000,000 + 500,000 + 700,000 + 300,000 + 250,000 = 2,750,000) = 57,750,000 / 2025: 40,000,000 그대로 / 2024: 연봉 없음 = 빈칸 */
try {
  const U = '2027-01-01T00:00:00.000Z';
  const skin = { items: [], sessions: [], del: {}, mems: [{ id: 'm1', clinic: '가짜피부과', paid: 100000, credit: 120000, date: '2027-02-01', u: U }, { id: 'm2', clinic: '가짜의원', paid: 50000, credit: 50000, date: '2027-01-01', u: U }],
    uses: [{ id: 'u1', memId: 'm1', date: '2027-02-10', memo: '', amt: 30000, u: U }, { id: 'u2', memId: 'm1', date: '', memo: '', amt: 20000, u: U }, { id: 'u3', memId: 'm1', date: '7/16', memo: '', amt: 15000, u: U }, { id: 'u4', memId: 'm2', date: '', memo: '', amt: 60000, u: U }] };
  const pay = { items: [{ id: 'y1', year: 2026, salary: 5000, bonus: 3000000, opi: 2000000, tai1: 1000000, tai2: 500000, scap: 700000, scap2: 300000, xb: 250000, u: U }, { id: 'y2', year: 2025, salary: 4000, u: U }, { id: 'y3', year: 2024, salary: 0, bonus: 1000000, u: U }], del: {} };
  const people = { people: [{ id: 'p1', name: '가짜1', group: '' }, { id: 'p2', name: '가짜2', group: '' }], clubs: [], meets: [{ id: 'a', date: '2027-01-10', pids: ['p1'], st: 'done' }, { id: 'b', date: '2027-01-20', pids: ['p1', 'p2'], st: 'cancel' }, { id: 'c', date: '2099-01-01', pids: ['p1'], st: 'cancel' }, { id: 'd', date: '2099-02-01', pids: ['p2'], st: 'plan' }] };
  const out = {}, sheet = n => ({ clearContents() {}, getRange: () => ({ setValues(v) { out[n] = v; } }) });
  const G = loadGas('gas/Code.gs', { Utilities: { formatDate: () => '2027-03-10' } });
  G.writeReadable_({ getSheetByName: sheet, insertSheet: sheet }, { skin, pay, people });
  const T = (n, cols) => out[n].slice(1).map(r => cols.map(c => r[c]));
  add('서버 표: 멤버십 잔액은 날짜 없는 사용까지, 마지막 사용은 온전한 날짜만', [[65000, 55000, 3, '2027-02-10'], [60000, -10000, 1, '']], T('피부관리_멤버십', [5, 6, 7, 8]));
  add("서버 표: 연도 없는 사용일은 글자 그대로('7/16이 올해 날짜로 바뀌지 않게)", ['', "'7/16", '2027-02-10', ''], T('피부관리_멤버십_사용내역', [0]).flat());
  add('서버 표: 취소한 약속은 취소로, 마지막 만남·다음 예약에서 빠짐', [[['가짜1', '2027-01-10', ''], ['가짜2', '', '2099-02-01']], ['예약', '취소', '취소', '완료']], [T('인맥_사람', [0, 3, 4]), T('인맥_이력', [2]).flat()]);
  add('서버 표: 총연봉 = 연봉+성과급+OPI+목표인센티브·샐러리캡·추가상여(손계산)', [[2026, 57750000, 2750000], [2025, 40000000, ''], [2024, '', '']], T('연봉이력', [0, 10, 12]));
  const Pay = vm.runInNewContext(readFileSync('index.html', 'utf8').match(/\/\/ <PAYCALC>([\s\S]*?)\/\/ <\/PAYCALC>/)[1] + ';Pay');
  add('총연봉: 앱과 서버 표가 같음', T('연봉이력', [0, 10]), Pay.rows(pay.items).map(x => [x.year, x.total ?? '']).reverse());
  await withApp('index.html', async (page, errs) => {
    const shop = (id, fit, u = U) => ({ id, cat: 'fashion', brand: '가짜', item: '가짜 옷 ' + id, size: 'M', purchaseDate: '2027-01-01', fit, u });
    await page.evaluate(x => { localStorage.setItem('shopping_history_app_v1', JSON.stringify({ items: x, del: {} })); }, [shop('s1', ''), shop('s7', '', '2027-02-01T00:00:00.000Z')]);   // s1 = 예전 앱이 빈칸으로 받아 둔 옷, s7 = 이 기기에서 나중에 착용감을 지운 옷
    await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(500);
    const r = await page.evaluate(async ({ skin, items }) => {
      const E = window.AppExtras; E.importSync({ skin, shopping: { items, del: {} } }); const ex = E.exportSync();
      document.getElementById('modeSkin').click(); await new Promise(f => setTimeout(f, 300));
      const box = document.getElementById('sk-mem-list'); box.querySelector('[data-sk="mem-edit"][data-id="m1"]').click(); const q = x => document.querySelector(x);
      const calc = document.getElementById('skm-calc').textContent; q('#skm-dlg [data-skm="save"]').click();
      return { uses: ex.skin.uses.map(x => [x.id, x.date, x.amt]), bal: [...box.querySelectorAll('.skm-bal')].map(x => x.textContent), d: [...box.querySelector('.skm-hist').querySelectorAll('.d')].map(x => x.textContent), last: box.querySelector('.sk-meta').textContent, calc, after: E.exportSync().skin.uses.map(x => x.date),
        fit: ex.shopping.items.map(x => x.id + ':' + x.fit).sort() };
    }, { skin, items: [shop('s1', '여유'), shop('s2', '작음'), shop('s3', '딱 맞음'), shop('s4', '큼'), shop('s5', '오버'), shop('s6', 'loose'), shop('s7', '여유'), shop('s8', '모르는말')] });
    add('앱 멤버십: 날짜 없거나 연도 없는 사용 내역도 적힌 그대로 남음(저장 창을 거쳐도)', [[['u1', '2027-02-10', 30000], ['u2', '', 20000], ['u3', '7/16', 15000], ['u4', '', 60000]], ['2027-02-10', '', '7/16', '']], [r.uses, r.after]);
    add('앱 멤버십 화면: 잔액 55,000원·−10,000원(손계산), 날짜 없으면 "날짜 모름"', [[55000, 10000], ['2027-02-10', '날짜 모름', '7/16'], true, true], [r.bal.map(x => Number(x.replace(/[^0-9]/g, ''))), r.d, /마지막 사용 2027-02-10$/.test(r.last), r.calc.includes('55,000')]);
    add('앱 착용감: 한글 값도 읽고, 빈칸으로 받아 둔 옷은 다시 채우고, 나중에 직접 지운 것은 그대로', ['s1:loose', 's2:small', 's3:ok', 's4:big', 's5:big', 's6:loose', 's7:', 's8:'], r.fit);
    add('앱·시트 숫자 맞추기 시험 중 화면 오류 없음', [], errs);
  });
} catch (e) { results.push({ name: '앱·시트 숫자 맞추기 시험 실행', ok: false, expected: '실행됨', actual: String(e && e.message || e).slice(0, 300) }); }

/* ===== [2027-01-02] 내 정보 — 가짜 값만. 가림·복사, 홈에는 "내 정보 만료 D-n"만, 서버 표·캘린더·검색에 값 없음, 두 기기 병합, 옛 앱이 기억한 저장 번호 =====
   손계산: 기준일 2027-01-02 → 2027-02-01은 30일(표시), 2027-02-02는 31일(숨김), 2027-01-02는 D-day, 2026-12-31은 D+2 */
try {
  const I = vm.runInNewContext(readFileSync('index.html', 'utf8').match(/\/\/ <INFOCALC>([\s\S]*?)\/\/ <\/INFOCALC>/)[1] + ';InfoCalc');
  add('내 정보 만료: 30일 전부터(지난 것 포함), 같은 날은 한 줄', [['2026-12-31', 'D+2'], ['2027-01-02', 'D-day'], ['2027-02-01', 'D-30']],
    I.due([{ exp: '2027-02-02' }, { exp: '2027-02-01' }, { exp: '2027-02-01' }, { exp: '2027-01-02' }, { exp: '2026-12-31' }, { exp: '' }], '2027-01-02').map(x => [x.exp, I.label(x.n)]));
  const VAL = 'FAKE-VALUE-7788', NAME = '가짜여권', out = {}, sheet = n => ({ clearContents() {}, getRange: () => ({ setValues(v) { out[n] = v; } }) });
  loadGas('gas/Code.gs', { Utilities: { formatDate: () => '2027-01-02' } }).writeReadable_({ getSheetByName: sheet, insertSheet: sheet }, { myinfo: { items: [{ id: 'i1', name: NAME, value: VAL, exp: '2027-01-10', memo: '', u: '' }], del: {} } });
  add('내 정보: 서버 읽기용 표에 이름·값이 안 들어감', [false, false], [JSON.stringify(out).includes(VAL), JSON.stringify(out).includes(NAME)]);
  await withApp('index.html', async (page0) => {
    const browser = page0.context().browser(), srv = fakeServer(Object.assign(baseData(), { _rev: 'r0' }));
    const A = await device(browser, srv, 'A', baseData()), B = await device(browser, srv, 'B', baseData());
    await A.page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: v => { window.__clip = v; return Promise.resolve(); } }, configurable: true }));   // 시험 주소(http)에는 복사 기능이 없어 대역을 씀
    const d = await A.page.evaluate(() => { const x = new Date(Date.now() + 10 * 86400000); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); });
    await A.page.click('.grpbtn[data-grp="health"]'); await A.page.click('#modeInfo'); await A.page.click('[data-in="add"]');
    await A.page.fill('#in-f-name', NAME); await A.page.fill('#in-f-value', VAL); await A.page.fill('#in-f-exp', d); await A.page.click('#in-dlg [data-in="d-save"]');
    const list = () => A.page.locator('#in-list').innerText();
    const masked = await list(); await A.page.click('[data-in="show"]'); const shown = await list();
    await A.page.click('[data-in="copy"]'); const clip = await A.page.evaluate(() => window.__clip);
    await A.page.click('.grpbtn[data-grp="home"]'); const home = await A.page.locator('#td-body').innerText();
    await A.page.click('.grpbtn[data-grp="health"]'); await A.page.click('#modeInfo'); const again = await list();
    add('내 정보 화면: 기본 가림 → 보기 → 복사, 화면을 옮기면 다시 가림', [false, true, true, VAL, false], [masked.includes(VAL), masked.includes('••••'), shown.includes(VAL), clip, again.includes(VAL)]);
    add('홈: "내 정보 만료 D-10"만 보이고 이름·값·날짜 없음', [true, false, false, false], [home.includes('내 정보 만료 D-10'), home.includes(NAME), home.includes(VAL), home.includes(d.slice(5).replace('-', '/'))]);
    await A.sync(); await B.sync();
    const got = () => B.page.evaluate(() => JSON.parse(localStorage.getItem('my_info_v1') || '{}').items.map(x => x.name + '=' + x.value));
    add('내 정보: 다른 기기에 병합, 캘린더로 보내는 목록(_agenda)에는 없음', [[NAME + '=' + VAL], false], [await got(), JSON.stringify(JSON.parse(srv.raw)._agenda || null).includes(NAME)]);
    // 옛 앱이 이 저장 번호를 "최신"으로 기억해 둔 기기(표시 set 없음) → 업데이트 뒤 전체를 다시 받아야 지우지 않음
    await B.page.evaluate(() => { const v = JSON.parse(localStorage.getItem('srv_ver_v1')); delete v.set; localStorage.setItem('srv_ver_v1', JSON.stringify(v)); localStorage.removeItem('my_info_v1'); });
    await B.page.reload({ waitUntil: 'load' }); await B.page.waitForTimeout(2500); await B.sync();
    add('내 정보: 옛 앱 때 기억한 저장 번호는 버리고 다시 받음(시트 값 유지)', [['i'], [NAME + '=' + VAL]], [srv.ids('myinfo').map(() => 'i'), await got()]);
    await A.page.click('[data-in="edit"]'); A.page.once('dialog', x => x.accept()); await A.page.click('#in-d-delete'); await A.sync(); await B.sync();
    add('내 정보: 삭제가 다른 기기에도 반영되고 되살아나지 않음', [[], []], [srv.ids('myinfo'), await got()]);
    const off = await A.page.evaluate(() => { const c = document.getElementById('nav-info'); c.checked = false; c.dispatchEvent(new Event('change')); const r = [!!document.getElementById('modeInfo'), document.getElementById('infoView').hidden]; c.checked = true; c.dispatchEvent(new Event('change')); return r.concat(!!document.getElementById('modeInfo')); });
    add('내 정보: 설정에서 끄면 메뉴·화면이 빠지고 켜면 돌아옴', [false, true, true], off);
    add('내 정보 시험 중 화면 오류 없음', [], [...A.errs, ...B.errs]);
    await A.ctx.close(); await B.ctx.close();
  });
} catch (e) { results.push({ name: '내 정보 시험 실행', ok: false, expected: '실행됨', actual: String(e && e.message || e).slice(0, 300) }); }

report(results);
