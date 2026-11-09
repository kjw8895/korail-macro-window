// core/ + flows/ + ui/cli-adapter를 묶은 개발/디버깅용 진입점. korail-macro/src/index.js와
// 같은 역할이지만 UIAdapter를 통해서 간다. Electron 없이는(= app.getPath 때문에) 못 돌리므로
// `npx electron scripts/dev-cli.js`로 실행한다 (package.json의 "dev-cli" 스크립트 참고).
//
// Phase 3에서 ui/electron/adapter.js가 생기면 main.js는 이 파일이 아니라 그걸 쓴다 —
// 이 파일은 그 이후에도 터미널 디버깅용으로 남는다.
const { app } = require('electron');

app.whenReady().then(async () => {
  const { readSavedCredentials, saveCredentials } = require('../core/config');
  const { launchBrowser, ChromeNotFoundError } = require('../core/browser');
  const { login, LoginBlockedError, LoginFailedError } = require('../core/login');
  const { runInteractiveSearch } = require('../flows/searchFlow');
  const { runPollFlow } = require('../flows/pollFlow');
  const adapter = require('../ui/cli-adapter');
  const { ask } = require('../ui/readline-prompt');
  const { log, logError } = require('../core/logger');

  let browser, page;
  try {
    ({ browser, page } = await launchBrowser());
  } catch (err) {
    if (err instanceof ChromeNotFoundError) {
      logError(`[browser] ${err.message}`);
    } else {
      logError(`[browser] 알 수 없는 오류: ${err.message}`);
    }
    app.exit(1);
    return;
  }

  // 저장된 자격증명이 없으면 최초 1회 readline으로 물어보고 저장한다 (Electron adapter는
  // 다이얼로그로 똑같은 걸 함 — 여긴 디버깅용이라 비밀번호가 터미널에 그대로 보임).
  let creds = readSavedCredentials();
  if (!creds) {
    log('[dev-cli] 저장된 코레일 계정이 없습니다. 최초 1회만 입력하면 저장됩니다.');
    const id = await ask('KORAIL_ID: ');
    const pw = await ask('KORAIL_PW: ');
    creds = { KORAIL_ID: id, KORAIL_PW: pw };
    saveCredentials(creds);
  }

  try {
    await login(page, { id: creds.KORAIL_ID, pw: creds.KORAIL_PW });
    log('[login] 성공');
  } catch (err) {
    if (err instanceof LoginBlockedError) {
      logError(`[login] 안티매크로 차단: ${err.message}`);
    } else if (err instanceof LoginFailedError) {
      logError(`[login] 자격증명 오류: ${err.message}`);
    } else {
      logError(`[login] 알 수 없는 오류: ${err.message}`);
    }
    await browser.close();
    app.exit(1);
    return;
  }

  process.on('SIGINT', async () => {
    log('\n[dev-cli] 종료 신호 수신, 브라우저를 닫습니다.');
    adapter.closePrompt();
    await browser.close();
    app.exit(0);
  });

  let selected = null;
  try {
    selected = await runInteractiveSearch(page, adapter);
  } catch (err) {
    logError(`[search] 오류: ${err.message}`);
  }

  if (selected) {
    try {
      const result = await runPollFlow(page, selected, adapter);
      if (result && result.reservation) {
        log('[dev-cli] 결제 화면이 열려 있습니다. 브라우저에서 직접 결제를 완료하세요.');
      }
    } catch (err) {
      // runPollFlow가 이미 adapter.reportError로 내용을 출력함
    }
  }

  log('[dev-cli] 브라우저를 유지합니다. Ctrl+C로 종료하세요.');
  await new Promise(() => {}); // Ctrl+C 전까지 대기
});
