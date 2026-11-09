// Phase 1에선 korail-macro의 .env 기반 config.js를 경로만 바꿔서 포팅했는데, Phase 5에서
// 전면 교체했다 — 더블클릭 실행하는 exe 사용자에게 ".env 파일을 만드세요"는 말이 안 된다.
// 대신: 저장된 값이 있으면 그걸 쓰고, 없으면 null을 반환한다 — 최초 1회 수집은
// ui/electron/adapter.js의 askCredentials()가 다이얼로그로 받아서 saveCredentials()로 저장한다.
//
// 평문 JSON 저장이다 (SPEC.md 7절 — DPAPI 암호화는 나중 과제로 명시적으로 미룸).
const fs = require('node:fs');
const path = require('node:path');
const { app } = require('electron');

function credentialsFilePath() {
  return path.join(app.getPath('userData'), 'credentials.json');
}

function readSavedCredentials() {
  try {
    const raw = fs.readFileSync(credentialsFilePath(), 'utf8');
    const data = JSON.parse(raw);
    if (data && data.KORAIL_ID && data.KORAIL_PW) return data;
  } catch (err) {
    // 파일이 없거나(ENOENT) 깨졌으면 "저장된 값 없음"으로 취급 — 다이얼로그로 다시 받는다.
  }
  return null;
}

function saveCredentials({ KORAIL_ID, KORAIL_PW }) {
  const dir = app.getPath('userData');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(credentialsFilePath(), JSON.stringify({ KORAIL_ID, KORAIL_PW }), {
    encoding: 'utf8',
    mode: 0o600,
  });
}

module.exports = { readSavedCredentials, saveCredentials, credentialsFilePath };
