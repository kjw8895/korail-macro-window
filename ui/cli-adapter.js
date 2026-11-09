// UIAdapter(ui/adapter.js)의 readline 기반 구현. korail-macro의 prompt.js/searchFlow.js/
// pollFlow.js에 있던 ask() 호출부와 포맷팅 로직을 그대로 옮겼다 — 로직 변경 없음, 위치만 이동.
//
// 디버깅/개발용 폴백으로 유지한다 (Electron 없이 flows/를 터미널에서 돌려볼 수 있음).
const { ask, closePrompt } = require('./readline-prompt');
const { log, logError } = require('../core/logger');

function formatTrain(t, i) {
  const seatText = t.seats.map((s) => `${s.label} ${s.available ? s.price : s.status}`).join(' | ');
  return `[${i + 1}] ${t.trainType} ${t.trainNumber}  ${t.from}→${t.to} ${t.timeRange}  (${t.duration})  ${seatText}`;
}

async function askRoute() {
  const from = await ask('출발역: ');
  const to = await ask('도착역: ');

  const dateStr = await ask('출발일 (YYYY-MM-DD): ');
  const [year, month, day] = dateStr.split('-').map((v) => parseInt(v, 10));
  if (!year || !month || !day) throw new Error(`날짜 형식이 올바르지 않습니다: "${dateStr}"`);

  const hourStr = await ask('몇 시 이후 출발을 찾을까요? (0-23): ');
  const hour = parseInt(hourStr, 10);
  if (Number.isNaN(hour) || hour < 0 || hour > 23) throw new Error(`시각 형식이 올바르지 않습니다: "${hourStr}"`);

  return { from, to, year, month, day, hour };
}

function presentResults(trains) {
  trains.forEach((t, i) => log(formatTrain(t, i)));
}

async function askTrainChoice(trains) {
  const choice = await ask(`\n선택할 번호를 입력하세요 (취소: q): `);
  if (choice.toLowerCase() === 'q') return null;
  const idx = parseInt(choice, 10) - 1;
  return idx; // NaN/범위밖 검증은 flows/에서 trains.length 기준으로 한다
}

async function askSeatPreference() {
  const choice = await ask('좌석 종류 (1: 일반실, 2: 특실, 3: 상관없음): ');
  return { '1': '일반실', '2': '특실' }[choice.trim()]; // 그 외(3 포함) -> undefined = ANY
}

async function askJitterSeconds() {
  const jitterStr = await ask('지터(초, 0 가능): ');
  return parseInt(jitterStr, 10) || 0;
}

function reportStatus(line) {
  log(line);
}

function reportError(line) {
  logError(line);
}

/** @type {import('./adapter').UIAdapter} */
module.exports = {
  askRoute,
  presentResults,
  askTrainChoice,
  askSeatPreference,
  askJitterSeconds,
  reportStatus,
  reportError,
  closePrompt, // UIAdapter 계약엔 없음 — index/dev-cli가 종료 시 readline을 정리하는 용도
};
