/**
 * 마이라이프 계산 기준값 테스트(N1, 2026-12-03). 공개 저장소라 데이터는 전부 가짜 예시.
 * index.html의 "// <CALC> … // </CALC>" 구간(화면과 무관한 순수 계산: 가격 비교 Calc, 의료비 Med)을 떼어 Node에서 직접 부른다.
 * 공휴일 표(N3): 의료비 HOL·연차 LV_HOL = holidays.json 공휴일, 오늘 화면 AG_HOLIDAYS = holidays.json 휴장일(표가 시작하는 날 이후),
 * HOLIDAY_LAST_YEAR = 기준표 마지막 해. holidays.json은 머니트레일 저장소와 같은 파일.
 * 기댓값은 손계산(아래 주석). 계산 규칙을 일부러 바꾸면, 손계산을 다시 한 뒤 기댓값도 같이 고친다.
 */
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { same, report, loadHolidayRef, holidayListResult, holidayRefResults, holidayFlat } from './golden-lib.mjs';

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

report(results);
