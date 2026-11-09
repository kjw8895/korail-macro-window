// Phase 0 전용 Electron 부트스트랩. Phase 3에서 실제 앱(core/+flows/+ui/electron)으로
// 교체된다 — 지금은 scripts/spike/electron-chrome-launch.js 하나만 돌리고 종료한다.
const { app } = require('electron');
const { runSpike } = require('./scripts/spike/electron-chrome-launch');

app.whenReady().then(async () => {
  console.log('[spike] 시작');
  try {
    await runSpike();
    console.log('[spike] 성공 — 차단 없이 페이지 로드됨');
    process.exitCode = 0;
  } catch (err) {
    console.error('[spike] 실패:', err.message);
    process.exitCode = 1;
  } finally {
    app.quit();
  }
});
