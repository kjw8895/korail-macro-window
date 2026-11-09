// Phase 5: 자격증명 다이얼로그(askCredentials) + config.js 저장/로드가 실제 IPC+DOM으로
// 왕복하는지 확인. 브라우저/로그인은 안 거침 — 어댑터 레벨만 검증. 일회성, 유지 안 해도 됨.
const { app, BrowserWindow } = require('electron');
const path = require('node:path');

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

app.whenReady().then(async () => {
  const { askCredentials } = require('../ui/electron/adapter');
  const { readSavedCredentials, saveCredentials, credentialsFilePath } = require('../core/config');
  const fs = require('node:fs');

  // 테스트 전 상태 백업
  const before = readSavedCredentials();

  const win = new BrowserWindow({
    width: 920,
    height: 760,
    webPreferences: {
      preload: path.join(__dirname, '../ui/electron/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  await win.loadFile(path.join(__dirname, '../ui/electron/renderer/index.html'));

  let failed = false;

  // 1) 다이얼로그 IPC 왕복 (실제 버튼 클릭으로)
  const credPromise = askCredentials(win);
  await wait(300);
  const sectionVisible = await win.webContents.executeJavaScript(
    `document.getElementById('credentials-section').hidden`
  );
  if (sectionVisible) {
    failed = true;
    console.log('[fail] credentials-section이 askCredentials 호출 후에도 안 보임');
  } else {
    console.log('[ok] credentials-section 표시됨');
  }
  await win.webContents.executeJavaScript(`
    document.getElementById('cred-id').value = 'test-user';
    document.getElementById('cred-pw').value = 'test-pass';
    document.getElementById('cred-submit').click();
    undefined;
  `);
  const creds = await credPromise;
  if (creds.KORAIL_ID === 'test-user' && creds.KORAIL_PW === 'test-pass') {
    console.log('[ok] askCredentials 왕복:', JSON.stringify(creds));
  } else {
    failed = true;
    console.log('[fail] askCredentials 왕복:', JSON.stringify(creds));
  }

  // 2) 실제로 저장되는지
  saveCredentials(creds);
  const reloaded = readSavedCredentials();
  if (reloaded && reloaded.KORAIL_ID === 'test-user') {
    console.log(`[ok] 저장/재로드 확인: ${credentialsFilePath()}`);
  } else {
    failed = true;
    console.log('[fail] 저장/재로드:', JSON.stringify(reloaded));
  }

  // 원복
  if (before) saveCredentials(before);
  else fs.rmSync(credentialsFilePath(), { force: true });

  console.log(failed ? '\n=== credentials 흐름 테스트 실패 ===' : '\n=== credentials 흐름 테스트 통과 ===');
  process.exitCode = failed ? 1 : 0;
  win.destroy();
  app.quit();
}).catch((e) => {
  console.error('FAILED:', e);
  process.exitCode = 1;
  app.quit();
});
