// core/ 모듈들이 Electron 메인 프로세스 안에서 import-time 에러 없이 로드되는지 확인하는
// 회귀 체크. 프로덕션에서 쓰진 않지만 scripts/spike/와 달리 Phase 1 이후에도 유지한다 —
// core/에 뭔가 추가할 때마다 `npx electron scripts/core-smoke-test.js`로 돌려볼 것.
process.env.KORAIL_ID = process.env.KORAIL_ID || 'smoke-test-dummy-id';
process.env.KORAIL_PW = process.env.KORAIL_PW || 'smoke-test-dummy-pw';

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

  console.log(failed ? '\n=== 스모크 테스트 실패 ===' : '\n=== 스모크 테스트 전부 통과 ===');
  process.exitCode = failed ? 1 : 0;
  app.quit();
});
