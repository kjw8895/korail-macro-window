// korail-macro/src/logger.js 포팅. log()/logError() 분리 로직은 그대로 — 바뀐 건 로그 경로뿐.
//
// 원본은 __dirname 기준(path.join(__dirname, '..', 'logs'))이었는데, electron-builder가
// 만드는 ASAR 패키지 안에서 __dirname은 읽기 전용 가상 경로라 거기에 파일을 못 쓴다.
// app.getPath('userData')로 바꾼다 (SPEC.md 7절).
const fs = require('node:fs');
const path = require('node:path');
const { app } = require('electron');

const LOG_DIR = path.join(app.getPath('userData'), 'logs');
fs.mkdirSync(LOG_DIR, { recursive: true });

const logFile = path.join(LOG_DIR, `${new Date().toISOString().slice(0, 10)}.log`);

function timestamp() {
  return new Date().toISOString();
}

function log(line) {
  console.log(`[${timestamp()}] ${line}`);
}

function logError(line) {
  const full = `[${timestamp()}] ${line}`;
  console.error(full);
  fs.appendFile(logFile, full + '\n', (err) => {
    if (err) console.error('[logger] 파일 기록 실패:', err.message);
  });
}

// 에러는 아니지만 사후 확인이 필요한 이벤트(예: 대기열 감지/통과)용 — 콘솔 + 로그 파일 둘 다 기록한다.
function logEvent(line) {
  const full = `[${timestamp()}] ${line}`;
  console.log(full);
  fs.appendFile(logFile, full + '\n', () => {});
}

module.exports = { log, logError, logEvent, logFile };
