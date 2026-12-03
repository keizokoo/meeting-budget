// 마이라이프 백업 끊김 감시(2026-12-03, B7) — 매일 저녁 GitHub Actions가 마이라이프 서버(?action=health)를 읽어
// ① 폰에 시트로 못 올린 변경이 하루 넘게 쌓였거나 ② 앱이 3일째 서버와 연결되지 않았거나 ③ 서버가 응답하지 않으면 텔레그램으로 알린다.
// 공개 저장소라 서버 주소(MYLIFE_GAS_URL)·텔레그램 열쇠는 Secrets로만 받고, 로그에는 주소·데이터를 절대 찍지 않는다(시간·건수만).
// 필요한 Secrets: MYLIFE_GAS_URL(앱 설정의 Apps Script 주소), TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID
const env = process.env;
const H = 3600000;
const DIRTY_ALERT_H = 24;      // 못 올린 변경이 이 시간 넘게 쌓이면 알림
const SEEN_ALERT_H = 72;       // 어느 기기도 이 시간 넘게 연결 안 되면 알림(하루 한 번 점검이라 72~96시간 사이 한 번만)
const ACTIVE_DAYS = 7;         // 최근 7일 안에 연결된 기기만 "못 올린 변경" 점검

async function telegram(text) {
  const t = env.TELEGRAM_BOT_TOKEN, c = env.TELEGRAM_CHAT_ID;
  if (!t || !c) { console.log('⚠ 텔레그램 열쇠가 없어 알림을 못 보냄'); return false; }
  const res = await fetch(`https://api.telegram.org/bot${t}/sendMessage`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: c, text, parse_mode: 'HTML', disable_web_page_preview: true }) });
  return res.ok;
}
const hrs = ms => Math.floor(ms / H);
const kst = iso => new Date(new Date(iso).getTime() + 9 * H).toISOString().slice(5, 16).replace('T', ' ');

export function evaluate(h, nowMs) {
  const alerts = [];
  const devs = Array.isArray(h.devices) ? h.devices : [];
  devs.forEach(d => {
    const seen = Date.parse(d.seenAt || ''), dirty = Date.parse(d.dirtySince || '');
    if (!seen || nowMs - seen > ACTIVE_DAYS * 24 * H || !dirty) return;
    const age = nowMs - dirty;
    if (age >= DIRTY_ALERT_H * H) alerts.push(`• ${d.dev}: 시트로 못 올린 변경이 <b>${hrs(age)}시간째</b> 있어요(마지막 연결 ${kst(d.seenAt)}).`);
  });
  const lastSeen = Math.max(0, ...devs.map(d => Date.parse(d.seenAt || '') || 0));
  let quiet = '';
  if (lastSeen) { const q = nowMs - lastSeen; if (q >= SEEN_ALERT_H * H && q < (SEEN_ALERT_H + 24) * H) quiet = `앱이 <b>${hrs(q)}시간째</b> 서버와 연결되지 않았어요(마지막 ${kst(new Date(lastSeen).toISOString())}). 앱을 안 열었으면 정상이에요.`; }
  return { alerts, quiet, devices: devs.length };
}

async function main() {
  const url = env.MYLIFE_GAS_URL;
  if (!url) { console.log('ℹ MYLIFE_GAS_URL Secret이 아직 없어 점검을 건너뜀(설정하면 다음 실행부터 점검)'); return; }
  let h = null, why = '';
  for (let k = 0; k < 3 && !h; k++) {
    try {
      const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 60000);
      const res = await fetch(url + (url.includes('?') ? '&' : '?') + 'action=health&t=' + Date.now(), { redirect: 'follow', signal: ctl.signal });
      clearTimeout(tm);
      const j = JSON.parse(await res.text());
      if (j && j.ok && j.health) h = j; else why = j && j.codeVersion ? '옛 서버(v30 전) — 서버 반영 대기' : '응답 형식이 달라요';
    } catch (e) { why = e.name === 'AbortError' ? '60초 안에 응답 없음' : '연결 실패'; }
    if (!h && k < 2) await new Promise(r => setTimeout(r, 20000));
  }
  if (!h) {
    console.log('서버 점검 실패: ' + why);
    if (/옛 서버/.test(why)) return;   // 서버 코드가 아직 반영 전이면 조용히
    await telegram(`⚠️ <b>마이라이프 백업 점검</b>\n서버가 응답하지 않아요(${why}).\n하실 일: 앱을 열어 ⚙ 설정 → "서버 연결 점검"을 눌러 주세요. 계속되면 Claude에게 알려 주세요.`);
    process.exitCode = 1; return;
  }
  const r = evaluate(h, Date.now());
  console.log(`서버 ${h.codeVersion} · 기기 ${r.devices}대 · 못 올린 변경 알림 ${r.alerts.length}건 · 연결 끊김 ${r.quiet ? '있음' : '없음'}`);
  if (r.alerts.length && !(await telegram(`⚠️ <b>마이라이프 백업이 밀려 있어요</b>\n${r.alerts.join('\n')}\n\n하실 일: 그 기기에서 앱을 열고 ⚙ 설정 → 문제 해결 → 동기화 기록의 맨 위 빨간 줄을 캡처해 Claude에게 보내 주세요(데이터는 그 기기에 안전하게 남아 있어요).`))) process.exitCode = 1;   // 알림을 못 보냈으면 실패로 표시 → GitHub가 메일로 알림
  if (r.quiet) await telegram(`ℹ️ <b>마이라이프</b>\n${r.quiet}`);
  if (!r.alerts.length && !r.quiet && env.MANUAL === 'true') await telegram(`✅ 마이라이프 백업 점검 이상 없음 (기기 ${r.devices}대, 마지막 저장 ${h.savedAt ? kst(h.savedAt) : '없음'})`);
}
if (import.meta.url === `file://${process.argv[1]}`) main();
