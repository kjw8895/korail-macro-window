// 실제 앱 진입점 (Phase 3). Phase 0 전용이었던 스파이크 부트스트랩을 대체한다 —
// scripts/spike/electron-chrome-launch.js 자체는 기록용으로 남겨둔다.
//
// 자격증명: 지금은 core/config.js가 하던 대로 app.getPath('userData')/.env 를 요구한다.
// 최초 실행 다이얼로그로 입력받는 흐름은 아직 없음 (Phase 5 예정, SPEC.md 7절).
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
  const config = require('./core/config');
  const { launchBrowser } = require('./core/browser');
  const { login, LoginBlockedError, LoginFailedError } = require('./core/login');
  const { runInteractiveSearch } = require('./flows/searchFlow');
  const { runPollFlow } = require('./flows/pollFlow');
  const { createElectronAdapter } = require('./ui/electron/adapter');

  const adapter = createElectronAdapter(win);
  const { browser, page } = await launchBrowser();

  win.on('closed', () => {
    browser.close().catch(() => {});
  });

  try {
    await login(page, { id: config.KORAIL_ID, pw: config.KORAIL_PW });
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
