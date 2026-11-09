// ui/electron/adapter.js + preload.js + renderer가 실제로 IPC 왕복하는지 확인.
// 로그인/core/flows는 거치지 않음 — 어댑터 자체만 검증 (일회성, 유지 안 해도 됨).
// 실제 사람이 클릭하는 대신 executeJavaScript로 window.korailAPI.submit*를 직접 호출해서
// "사용자가 폼을 채우고 제출했다"를 시뮬레이션한다 — preload가 노출한 진짜 브릿지를 타므로
// IPC 배선 자체는 실제로 검증된다.
const { app, BrowserWindow } = require('electron');
const path = require('node:path');

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

app.whenReady().then(async () => {
  const { createElectronAdapter } = require('../ui/electron/adapter');

  const win = new BrowserWindow({
    width: 920,
    height: 760,
    show: true,
    webPreferences: {
      preload: path.join(__dirname, '../ui/electron/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  await win.loadFile(path.join(__dirname, '../ui/electron/renderer/index.html'));

  const adapter = createElectronAdapter(win);
  let failed = false;

  function check(label, actual, expected) {
    const actualStr = JSON.stringify(actual);
    const expectedStr = JSON.stringify(expected);
    if (actualStr === expectedStr) {
      console.log(`[ok] ${label}: ${actualStr}`);
    } else {
      failed = true;
      console.log(`[fail] ${label}: got ${actualStr}, expected ${expectedStr}`);
    }
  }

  // 1) askRoute
  const routePromise = adapter.askRoute();
  await wait(300);
  await win.webContents.executeJavaScript(
    `window.korailAPI.submitRoute({ from: '서울', to: '부산', year: 2026, month: 11, day: 20, hour: 14 })`
  );
  const route = await routePromise;
  check('askRoute', route, { from: '서울', to: '부산', year: 2026, month: 11, day: 20, hour: 14 });

  // 2) presentResults (응답 없음, 렌더러 DOM에 반영됐는지만 확인)
  const fakeTrains = [
    { trainType: 'KTX', trainNumber: '145', from: '서울', to: '부산', timeRange: '(14:15~16:45)', duration: '2시간30분', seats: [{ label: '일반실', available: true, price: '54,000원' }] },
  ];
  adapter.presentResults(fakeTrains);
  await wait(300);
  const rowCount = await win.webContents.executeJavaScript(`document.querySelectorAll('.train-row').length`);
  check('presentResults -> DOM 행 개수', rowCount, 1);

  // 3) askTrainChoice — 렌더러의 실제 버튼 클릭으로 시뮬레이션 (더 실제에 가깝게)
  const choicePromise = adapter.askTrainChoice(fakeTrains);
  await wait(300);
  await win.webContents.executeJavaScript(`document.querySelector('.train-row button[data-index="0"]').click()`);
  const choice = await choicePromise;
  check('askTrainChoice (버튼 클릭)', choice, 0);

  // 4) askSeatPreference
  const seatPromise = adapter.askSeatPreference();
  await wait(300);
  await win.webContents.executeJavaScript(`
    document.querySelector('input[name="seat"][value="특실"]').checked = true;
    document.getElementById('seat-submit').click();
  `);
  const seat = await seatPromise;
  check('askSeatPreference (버튼 클릭)', seat, '특실');

  // 5) askJitterSeconds
  const jitterPromise = adapter.askJitterSeconds();
  await wait(300);
  await win.webContents.executeJavaScript(`
    document.getElementById('jitter-input').value = '3';
    document.getElementById('jitter-submit').click();
  `);
  const jitter = await jitterPromise;
  check('askJitterSeconds (버튼 클릭)', jitter, 3);

  // 6) reportStatus / reportError — 로그 영역에 반영되는지
  adapter.reportStatus('테스트 상태 메시지');
  adapter.reportError('테스트 에러 메시지');
  await wait(300);
  const logText = await win.webContents.executeJavaScript(`document.getElementById('log-output').textContent`);
  check('reportStatus/reportError -> 로그 반영', logText.includes('테스트 상태 메시지') && logText.includes('테스트 에러 메시지'), true);

  console.log(failed ? '\n=== electron adapter 스모크 테스트 실패 ===' : '\n=== electron adapter 스모크 테스트 통과 ===');
  process.exitCode = failed ? 1 : 0;
  win.destroy();
  app.quit();
}).catch((e) => {
  console.error('FAILED:', e);
  process.exitCode = 1;
  app.quit();
});
