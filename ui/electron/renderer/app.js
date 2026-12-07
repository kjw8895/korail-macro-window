// 렌더러 측 로직. window.korailAPI는 preload.js가 contextBridge로 노출한 것만 쓴다
// (node/electron 직접 접근 없음).

function appendLog(line, isError) {
  const out = document.getElementById('log-output');
  const span = document.createElement('div');
  if (isError) span.className = 'err';
  span.textContent = line;
  out.appendChild(span);
  out.scrollTop = out.scrollHeight;
}

function formatTrain(t) {
  const seatText = t.seats.map((s) => `${s.label} ${s.available ? s.price : s.status}`).join(' | ');
  return `${t.trainType} ${t.trainNumber}  ${t.from}→${t.to} ${t.timeRange}  (${t.duration})  ${seatText}`;
}

// --- 코레일 계정 (최초 1회) ---
window.korailAPI.onCredentialsAsk(() => {
  document.getElementById('credentials-section').hidden = false;
});

document.getElementById('cred-submit').addEventListener('click', () => {
  const id = document.getElementById('cred-id').value.trim();
  const pw = document.getElementById('cred-pw').value;
  document.getElementById('credentials-section').hidden = true;
  window.korailAPI.submitCredentials({ KORAIL_ID: id, KORAIL_PW: pw });
});

// --- 출발/도착/날짜/기준시각 입력 ---
window.korailAPI.onRouteAsk(() => {
  document.getElementById('route-form').hidden = false;
});

document.getElementById('route-submit').addEventListener('click', () => {
  const from = document.getElementById('route-from').value.trim();
  const to = document.getElementById('route-to').value.trim();
  const dateStr = document.getElementById('route-date').value; // YYYY-MM-DD (input type=date)
  const hour = parseInt(document.getElementById('route-hour').value, 10);
  const [year, month, day] = dateStr.split('-').map((v) => parseInt(v, 10));

  document.getElementById('route-form').hidden = true;
  window.korailAPI.submitRoute({ from, to, year, month, day, hour });
});

// --- 조회 결과 표시 + 선택 ---
let currentTrains = [];

window.korailAPI.onResultsPresent((trains) => {
  currentTrains = trains;
  const list = document.getElementById('results-list');
  list.innerHTML = '';
  trains.forEach((t, i) => {
    const row = document.createElement('div');
    row.className = 'train-row';
    const label = document.createElement('span');
    label.textContent = formatTrain(t);
    const btn = document.createElement('button');
    btn.textContent = '선택';
    btn.dataset.index = String(i);
    row.appendChild(label);
    row.appendChild(btn);
    list.appendChild(row);
  });
});

window.korailAPI.onTrainChoiceAsk(() => {
  document.getElementById('results-section').hidden = false;
});

document.getElementById('results-list').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-index]');
  if (!btn) return;
  document.getElementById('results-section').hidden = true;
  window.korailAPI.submitTrainChoice(parseInt(btn.dataset.index, 10));
});

// --- 좌석 종류 ---
window.korailAPI.onSeatPreferenceAsk(() => {
  document.getElementById('seat-pref-section').hidden = false;
});

document.getElementById('seat-submit').addEventListener('click', () => {
  const checked = document.querySelector('input[name="seat"]:checked');
  document.getElementById('seat-pref-section').hidden = true;
  window.korailAPI.submitSeatPreference(checked ? checked.value : '');
});

// --- 지터 ---
window.korailAPI.onJitterAsk(() => {
  document.getElementById('jitter-section').hidden = false;
});

document.getElementById('jitter-submit').addEventListener('click', () => {
  const val = parseInt(document.getElementById('jitter-input').value, 10) || 0;
  document.getElementById('jitter-section').hidden = true;
  // 폴링이 곧 시작된다 — "중지"/"다시 시작" 버튼을 보여준다 (2026-11-10).
  document.getElementById('poll-control-section').hidden = false;
  document.getElementById('poll-pause-button').hidden = false;
  document.getElementById('poll-resume-button').hidden = true;
  window.korailAPI.submitJitter(val);
});

// --- 폴링 중지/다시 시작 ---
document.getElementById('poll-pause-button').addEventListener('click', () => {
  document.getElementById('poll-pause-button').hidden = true;
  document.getElementById('poll-resume-button').hidden = false;
  window.korailAPI.pausePoll();
});

document.getElementById('poll-resume-button').addEventListener('click', () => {
  document.getElementById('poll-resume-button').hidden = true;
  document.getElementById('poll-pause-button').hidden = false;
  window.korailAPI.resumePoll();
});

document.getElementById('poll-back-button').addEventListener('click', () => {
  document.getElementById('poll-control-section').hidden = true;
  appendLog('--- 열차 조회로 돌아갑니다 ---', false);
  window.korailAPI.backToSearch();
});

// --- 상태/에러 로그 ---
window.korailAPI.onStatus((line) => appendLog(line, false));
window.korailAPI.onError((line) => appendLog(line, true));

// --- 다시 시작 --- 한 사이클이 끝나면(성공/실패/취소 무관) "다시 시작" 버튼을 띄운다.
// 에러 후 멈춰서 exe 재실행밖에 방법이 없던 문제 수정 (사용자 지적, 2026-11-10).
const sectionIds = ['credentials-section', 'route-form', 'results-section', 'seat-pref-section', 'jitter-section', 'poll-control-section'];

window.korailAPI.onAppEnded(() => {
  document.getElementById('retry-button').hidden = false;
  document.getElementById('open-logs-button').hidden = false;
  // 사이클이 끝나면(성공/실패/중단 무관) 폴링도 끝난 것 — 제어 버튼은 더 이상 의미 없으니 치운다.
  document.getElementById('poll-control-section').hidden = true;
});

document.getElementById('retry-button').addEventListener('click', () => {
  document.getElementById('retry-button').hidden = true;
  document.getElementById('open-logs-button').hidden = true;
  sectionIds.forEach((id) => { document.getElementById(id).hidden = true; });
  appendLog('--- 다시 시작 ---', false);
  window.korailAPI.retryApp();
});

// --- 로그 폴더 열기 --- 에러 후 테스터가 로그 파일/차단 스크린샷을 찾아 보낼 수 있게 (2026-12-07).
document.getElementById('open-logs-button').addEventListener('click', () => {
  window.korailAPI.openLogs();
});

// --- 앱 종료 --- 창의 X 버튼으로 닫는 것과 동일하게 동작한다 (2026-11-10).
document.getElementById('quit-button').addEventListener('click', () => {
  window.korailAPI.quitApp();
});
