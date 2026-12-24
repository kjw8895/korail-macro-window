// 실제 앱 진입점 (Phase 3, Phase 5에서 자격증명/Chrome 미설치 처리 추가). Phase 0 전용이었던
// 스파이크 부트스트랩을 대체한다 — scripts/spike/electron-chrome-launch.js 자체는 기록용으로 남겨둔다.
const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('node:path');

function createWindow() {
  const win = new BrowserWindow({
    width: 920,
    height: 760,
    webPreferences: {
      preload: path.join(__dirname, 'ui/electron/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.loadFile(path.join(__dirname, 'ui/electron/renderer/index.html'));
  return win;
}

// 반환값: 결제 대기 상태로 브라우저를 열어둔 채 끝났으면 true, 그 외(에러/취소/완주 실패)엔
// false — false면 여기서 브라우저를 닫는다. 성공이든 실패든 함수가 끝나면 항상 호출부가
// "다시 시작" 버튼을 띄운다 (아래 startCycle).
async function runApp(win) {
  const { launchBrowser, ChromeNotFoundError, isBrowserClosedError } = require('./core/browser');
  const { login, LoginBlockedError, LoginFailedError, LoginCommError } = require('./core/login');
  const { runInteractiveSearch } = require('./flows/searchFlow');
  const { runPollFlow } = require('./flows/pollFlow');
  const { createElectronAdapter, askCredentials } = require('./ui/electron/adapter');

  const adapter = createElectronAdapter(win);

  let browser, page;
  try {
    ({ browser, page } = await launchBrowser());
  } catch (err) {
    if (err instanceof ChromeNotFoundError) {
      adapter.reportError(`[browser] ${err.message}`);
    } else {
      adapter.reportError(`[browser] 알 수 없는 오류: ${err.message}`);
    }
    return;
  }

  const closedByWindow = () => browser.close().catch(() => {});
  win.on('closed', closedByWindow);

  let keepBrowserOpen = false;
  try {
    // 자격증명은 저장하지 않고 매 사이클(최초 실행 + 재시도) 렌더러 다이얼로그로 직접 받는다
    // — 이전엔 최초 1회만 받고 저장해서 재사용했는데, 저장된 값이 남아있으면 사용자 확인 없이
    // 그대로 로그인이 진행돼버려서(사용자 지적, 2026-11-10) 저장 자체를 없앴다.
    const creds = await askCredentials(win);

    try {
      await login(page, { id: creds.KORAIL_ID, pw: creds.KORAIL_PW });
      adapter.reportStatus('[login] 성공');
    } catch (err) {
      if (isBrowserClosedError(err)) {
        adapter.reportError('[login] 브라우저 창이 닫혀서 중단되었습니다.');
      } else if (err instanceof LoginBlockedError) {
        adapter.reportError(`[login] 안티매크로 차단: ${err.message}`);
      } else if (err instanceof LoginCommError) {
        adapter.reportError(`[login] 서버 통신 오류: ${err.message}`);
      } else if (err instanceof LoginFailedError) {
        adapter.reportError(`[login] 자격증명 오류: ${err.message}`);
      } else {
        adapter.reportError(`[login] 알 수 없는 오류: ${err.message}`);
      }
      return;
    }

    // 검색↔폴링을 루프로 돈다 — 폴링 중 "열차 조회로 돌아가기"를 누르면(result.cancelled)
    // 예매 시도 없이 다시 검색부터 반복한다 (같은 로그인 세션 재사용, 2026-11-10 사용자 요청).
    for (;;) {
      let selected = null;
      try {
        selected = await runInteractiveSearch(page, adapter);
      } catch (err) {
        if (isBrowserClosedError(err)) {
          adapter.reportError('[search] 브라우저 창이 닫혀서 중단되었습니다.');
        } else {
          adapter.reportError(`[search] 오류: ${err.message}`);
        }
        break;
      }

      if (!selected) break;

      let result;
      try {
        result = await runPollFlow(page, selected, adapter);
      } catch (err) {
        // runPollFlow가 이미 adapter.reportError로 내용을 출력함
        break;
      }

      if (result && result.cancelled) continue;

      if (result && result.reservation) {
        adapter.reportStatus('[main] 결제 화면이 열려 있습니다. 브라우저에서 직접 결제를 완료하세요.');
        keepBrowserOpen = true;
      }
      break;
    }
  } finally {
    win.removeListener('closed', closedByWindow);
    if (!keepBrowserOpen) {
      await browser.close().catch(() => {});
    } else {
      // 결제 대기 중엔 창을 닫으면 브라우저도 같이 닫는다 (사용자가 결제를 포기하고 끈 것으로 간주).
      win.once('closed', closedByWindow);
    }
  }
}

app.whenReady().then(() => {
  const win = createWindow();

  // runApp이 성공/실패/취소 어느 경로로 끝나든 한 사이클이 끝나면 렌더러에 "다시 시작" 버튼을
  // 띄운다 — 에러 후 멈춰서 재실행(exe 재시작)밖에 방법이 없던 문제 수정 (사용자 지적).
  async function startCycle() {
    try {
      await runApp(win);
    } catch (err) {
      console.error('[main] 처리되지 않은 오류:', err);
    }
    if (!win.isDestroyed()) {
      win.webContents.send('app:ended');
    }
  }

  win.webContents.once('did-finish-load', startCycle);
  ipcMain.on('app:retry', startCycle);

  // "앱 종료" 버튼 (2026-11-10) — 창의 X 버튼으로 닫는 것과 동일하게 app.quit()을 부른다.
  // win.close()가 'closed' 이벤트를 발생시켜 진행 중이던 browser.close()도 기존 로직
  // (closedByWindow)으로 그대로 처리된다.
  ipcMain.on('app:quit', () => app.quit());

  // "로그 폴더 열기" 버튼 (2026-12-07). 비개발자 테스터가 에러 후 로그 파일과 차단 진단
  // 스크린샷(core/browser.js의 dumpBlockedState)을 직접 찾지 않고 탐색기로 바로 열 수 있게 한다.
  ipcMain.on('app:open-logs', () => {
    const { logFile } = require('./core/logger');
    shell.openPath(path.dirname(logFile));
  });
});

app.on('window-all-closed', () => {
  app.quit();
});
