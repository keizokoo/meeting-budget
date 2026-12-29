/* 홈·구독·피부 화면 시험에 넣는 가짜 기록(기준일 2027-03-10). 공개 저장소라 실제 기록을 넣지 않는다. */
const U = '2027-03-01T00:00:00.000Z';
const tx = (id, date, amt, merch) => ({ id, card: '', iss: '', key: '', date, time: '', amt, merch, pay: '', raw: '', src: '', st: 'ok', why: '', cancel: false, link: '', inPerf: null, area: '', mt: '', sub: '', foreign: false, recv: U, u: U });
export const seed = {
  meeting_budget_app_v1: { budgets: { '2027-03': 300000 }, expenses: [{ id: 'e1', date: '2027-03-04', item: '가짜 커피', amount: 48000, cardType: 'MG', u: U }], settings: {} },
  medical_exp_v1: { items: [{ id: 'm1', date: '2027-03-01', who: '본인', place: '가짜의원', total: 30000, extra: 0, u: U }], claims: [], cfg: {}, del: {} },
  subscriptions_v1: { items: [
    { id: 'sa', name: '가짜통신', day: 5, amount: 16500, cat: '통신', card: '가짜카드', u: U }, { id: 'sb', name: '가짜플릭스', day: 6, amount: 9900, cat: '구독', card: '가짜카드', u: U }, { id: 'sc', name: '가짜예정', day: 12, amount: 5000, cat: '구독', card: '가짜카드', u: U }],
    pays: [{ id: 'sa|2027-02', itemId: 'sa', month: '2027-02', amount: 16500, done: true, u: U }, { id: 'sb|2027-02', itemId: 'sb', month: '2027-02', amount: 9900, done: true, u: U }, { id: 'sc|2027-02', itemId: 'sc', month: '2027-02', amount: 5000, done: true, u: U }], cfg: {}, del: {} },
  card_perf_v1: { cards: [], txs: [tx('t1', '2027-03-05', 16500, '가짜통신'), tx('t2', '2027-03-03', 12000, '주식회사닥터나우')], refs: [], del: {} },
  skin_care_v1: { items: [{ id: 'k1', name: '가짜토닝', clinic: '가짜피부과', func: '', total: 5, cost: 100000, date: '2027-02-01', cyc: 'd14', u: U }], sessions: [{ id: 'ks1', itemId: 'k1', date: '2027-02-26', u: U }], mems: [], uses: [], del: {} },
  skin_resv_v1: { items: [{ clinic: '가짜의원', kind: '상담', start: '2027-03-18 14:00', status: '예약', at: '2027-03-02 10:00:00' }], check: 0, at: U },
  car_mgmt_v1: { ins: [{ id: 'i1', car: 'k1', start: '2026-04-20', join: true, ins: '가짜보험', prem: 500000, u: U }], wash: [], maint: [], cfg: {}, del: {} },
  shopping_history_app_v1: { records: [], del: {} },
  gift_ledger_v1: { items: [{ id: 'g1', name: '가짜이름', kind: '결혼', dir: 'give', amount: 100000, date: '2027-02-14', memo: '', u: U }], del: {} },
  guide_v1: { items: [{ id: 'gd1', kind: 'skin', title: '저녁 루틴', ordered: true, lines: ['세안', '레티날 소량', '보습'], u: U }, { id: 'gd2', kind: 'skin', title: '아침 루틴', ordered: true, lines: ['세안', '선크림'], u: U }], del: {} },
  people_v1: { people: [{ id: 'p1', name: '가짜이름', u: U }], meets: [], del: {} },
  leave_v1: { items: [{ id: 'l1', date: '2027-03-02', days: 1, u: U }], cfg: {}, del: {} },
  coupons_app_v1: { items: [{ id: 'c1', name: '가짜쿠폰', exp: '2027-03-11', u: U }], del: {} },
  ag_cfg_v1: { calOn: true },
  ag_cache_v1: { cal: { events: [{ id: 'ev1', title: '차량 정비', date: '2027-03-11', time: '10:00', cal: '개인' }, { id: 'ev2', title: '팀 회의', date: '2027-03-12', time: '09:00', cal: '업무' }] } }
};
