// 실제 앱 진입점 (Phase 3, Phase 5에서 자격증명/Chrome 미설치 처리 추가). Phase 0 전용이었던
// 스파이크 부트스트랩을 대체한다 — scripts/spike/electron-chrome-launch.js 자체는 기록용으로 남겨둔다.
const { app, BrowserWindow } = require('electron');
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

async function runApp(win) {
  const { readSavedCredentials, saveCredentials } = require('./core/config');
  const { launchBrowser, ChromeNotFoundError } = require('./core/browser');
  const { login, LoginBlockedError, LoginFailedError } = require('./core/login');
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

  win.on('closed', () => {
    browser.close().catch(() => {});
  });

  // 저장된 자격증명이 없으면 렌더러에 다이얼로그를 띄워서 최초 1회만 입력받는다 (SPEC.md 7절).
  let creds = readSavedCredentials();
  if (!creds) {
    creds = await askCredentials(win);
    saveCredentials(creds);
  }

  try {
    await login(page, { id: creds.KORAIL_ID, pw: creds.KORAIL_PW });
    adapter.reportStatus('[login] 성공');
  } catch (err) {
    if (err instanceof LoginBlockedError) {
      adapter.reportError(`[login] 안티매크로 차단: ${err.message}`);
    } else if (err instanceof LoginFailedError) {
      adapter.reportError(`[login] 자격증명 오류: ${err.message}`);
    } else {
      adapter.reportError(`[login] 알 수 없는 오류: ${err.message}`);
    }
    await browser.close();
    return;
  }

  let selected = null;
  try {
    selected = await runInteractiveSearch(page, adapter);
  } catch (err) {
    adapter.reportError(`[search] 오류: ${err.message}`);
  }

  if (selected) {
    try {
      const result = await runPollFlow(page, selected, adapter);
      if (result && result.reservation) {
        adapter.reportStatus('[main] 결제 화면이 열려 있습니다. 브라우저에서 직접 결제를 완료하세요.');
      }
    } catch (err) {
      // runPollFlow가 이미 adapter.reportError로 내용을 출력함
    }
  }
}

app.whenReady().then(() => {
  const win = createWindow();
  win.webContents.once('did-finish-load', () => {
    runApp(win).catch((err) => {
      console.error('[main] 처리되지 않은 오류:', err);
    });
  });
});

app.on('window-all-closed', () => {
  app.quit();
});
