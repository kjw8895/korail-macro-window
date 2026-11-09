// flows/searchFlow.js + 실제 ui/electron/adapter.js + renderer를 전부 묶어서 실사이트까지
// 검증. 로그인은 안 함(알림 스팸 방지, 검색 로직엔 로그인 불필요). 일회성 검증용.
const { app, BrowserWindow } = require('electron');
const path = require('node:path');

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

app.whenReady().then(async () => {
  const { chromium } = require('rebrowser-playwright-core');
  const { createElectronAdapter } = require('../ui/electron/adapter');
  const { runInteractiveSearch } = require('../flows/searchFlow');

  const uiWin = new BrowserWindow({
    width: 920,
    height: 760,
    webPreferences: {
      preload: path.join(__dirname, '../ui/electron/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  await uiWin.loadFile(path.join(__dirname, '../ui/electron/renderer/index.html'));
  const adapter = createElectronAdapter(uiWin);

  // route-form 응답은 route:ask 수신 즉시 자동 제출하도록 렌더러에 훅을 심는다
  // (사람이 직접 입력 폼을 채우는 대신 — 자동화 테스트이므로).
  // executeJavaScript는 마지막 식의 값을 메인 프로세스로 직렬화해서 돌려주려 하는데,
  // ipcRenderer.on()의 반환값(네이티브 객체)은 직렬화가 안 된다 — 끝에 ";undefined"를
  // 붙여서 반환값을 명시적으로 비운다.
  await uiWin.webContents.executeJavaScript(`
    window.korailAPI.onRouteAsk(() => {
      setTimeout(() => window.korailAPI.submitRoute({ from: '서울', to: '부산', year: 2026, month: 11, day: 20, hour: 14 }), 200);
    });
    undefined;
  `);
  // 열차 선택은 목록이 뜨면 자동으로 첫 번째 클릭
  await uiWin.webContents.executeJavaScript(`
    window.korailAPI.onTrainChoiceAsk(() => {
      setTimeout(() => {
        const btn = document.querySelector('.train-row button[data-index="0"]');
        if (btn) btn.click();
      }, 300);
    });
    undefined;
  `);

  const browser = await chromium.launch({ headless: false, channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1568, height: 900 } });

  let failed = false;
  try {
    const selected = await runInteractiveSearch(page, adapter);
    if (!selected) {
      failed = true;
      console.error('[fail] runInteractiveSearch가 null 반환');
    } else {
      console.log(`[ok] 선택됨: ${selected.trainType} ${selected.trainNumber} ${selected.timeRange}`);
    }
  } catch (err) {
    failed = true;
    console.error('[fail] 예외:', err.message);
  }

  await wait(500);
  const logText = await uiWin.webContents.executeJavaScript(`document.getElementById('log-output').textContent`);
  console.log('렌더러 로그 영역 내용:', JSON.stringify(logText));

  await browser.close();
  console.log(failed ? '\n=== electron 통합 스모크 테스트 실패 ===' : '\n=== electron 통합 스모크 테스트 통과 ===');
  process.exitCode = failed ? 1 : 0;
  uiWin.destroy();
  app.quit();
}).catch((e) => {
  console.error('FAILED:', e);
  process.exitCode = 1;
  app.quit();
});
