// core/ 모듈들이 Electron 메인 프로세스 안에서 import-time 에러 없이 로드되는지 확인하는
// 회귀 체크. 프로덕션에서 쓰진 않지만 scripts/spike/와 달리 Phase 1 이후에도 유지한다 —
// core/에 뭔가 추가할 때마다 `npx electron scripts/core-smoke-test.js`로 돌려볼 것.
// (Phase 5부터 config.js는 .env가 아니라 저장된 credentials.json을 읽으므로 더미 env var 불필요.)
const { app } = require('electron');

app.whenReady().then(() => {
  const modules = [
    'config',
    'browser',
    'selectors',
    'login',
    'search',
    'poll',
    'reserve',
    'logger',
    'notify',
  ];

  let failed = false;
  for (const name of modules) {
    try {
      const mod = require(`../core/${name}`);
      console.log(`[ok] core/${name}.js — exports: ${Object.keys(mod).join(', ')}`);
    } catch (err) {
      failed = true;
      console.error(`[fail] core/${name}.js —`, err.message);
    }
  }

  // logger.js가 실제로 userData 경로에 쓸 수 있는지까지 확인
  try {
    const { log, logError, logFile } = require('../core/logger');
    log('스모크 테스트 — 콘솔 전용 로그');
    logError('스모크 테스트 — 파일에도 남아야 하는 로그');
    console.log(`[ok] logger 파일 경로: ${logFile}`);
  } catch (err) {
    failed = true;
    console.error('[fail] logger 파일 쓰기 —', err.message);
  }

  // config.js가 실제로 credentials.json을 저장/로드하는지 확인 (더미 값, 끝나면 정리)
  try {
    const fs = require('node:fs');
    const { readSavedCredentials, saveCredentials, credentialsFilePath } = require('../core/config');
    const before = readSavedCredentials();
    saveCredentials({ KORAIL_ID: 'smoke-test-id', KORAIL_PW: 'smoke-test-pw' });
    const after = readSavedCredentials();
    if (after && after.KORAIL_ID === 'smoke-test-id' && after.KORAIL_PW === 'smoke-test-pw') {
      console.log(`[ok] config.js 저장/로드 왕복 성공: ${credentialsFilePath()}`);
    } else {
      failed = true;
      console.error('[fail] config.js 저장/로드 왕복 실패:', JSON.stringify(after));
    }
    // 테스트 전 상태로 복구 (원래 없었으면 삭제, 있었으면 복원)
    if (before) saveCredentials(before);
    else fs.rmSync(credentialsFilePath(), { force: true });
  } catch (err) {
    failed = true;
    console.error('[fail] config.js 저장/로드 —', err.message);
  }

  console.log(failed ? '\n=== 스모크 테스트 실패 ===' : '\n=== 스모크 테스트 전부 통과 ===');
  process.exitCode = failed ? 1 : 0;
  app.quit();
});
