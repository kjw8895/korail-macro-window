// flows/searchFlow.js가 UIAdapter 리팩터링 후에도 실제 사이트에서 정상 동작하는지 확인.
// readline/로그인 없이(알림 스팸 방지) — 모의 어댑터로 고정 응답을 흘려넣는다.
// (CLAUDE.md 패턴: 자동화 테스트는 readline을 거치지 않는다.) 일회성 검증용, 유지 안 해도 됨.
process.env.KORAIL_ID = process.env.KORAIL_ID || 'smoke-test-dummy-id';
process.env.KORAIL_PW = process.env.KORAIL_PW || 'smoke-test-dummy-pw';

const { app } = require('electron');

app.whenReady().then(async () => {
  const { chromium } = require('rebrowser-playwright-core');
  const { runInteractiveSearch } = require('../flows/searchFlow');

  const responses = { from: '서울', to: '부산', year: 2026, month: 11, day: 20, hour: 14 };
  const statusLines = [];
  const errorLines = [];

  // UIAdapter 모의 구현 — 고정값만 반환, 화면 출력 없음
  const mockAdapter = {
    askRoute: async () => responses,
    presentResults: (trains) => {
      console.log(`[presentResults] ${trains.length}건 수신`);
      trains.slice(0, 3).forEach((t, i) => console.log(`  [${i}] ${t.trainType} ${t.trainNumber} ${t.timeRange}`));
    },
    askTrainChoice: async (trains) => (trains.length > 0 ? 0 : null), // 첫 번째 열차 선택
    askSeatPreference: async () => undefined,
    askJitterSeconds: async () => 0,
    reportStatus: (line) => statusLines.push(line),
    reportError: (line) => errorLines.push(line),
  };

  const browser = await chromium.launch({ headless: false, channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1568, height: 900 } });

  let failed = false;
  try {
    const selected = await runInteractiveSearch(page, mockAdapter);
    if (!selected) {
      failed = true;
      console.error('[fail] runInteractiveSearch가 null을 반환함 (열차를 못 찾았거나 흐름 오류)');
    } else {
      console.log(`[ok] 선택됨: ${selected.trainType} ${selected.trainNumber} ${selected.timeRange}`);
    }
  } catch (err) {
    failed = true;
    console.error('[fail] runInteractiveSearch 예외:', err.message);
  }

  console.log('\n--- adapter.reportStatus 호출 기록 ---');
  statusLines.forEach((l) => console.log('  ' + l));
  console.log('--- adapter.reportError 호출 기록 ---');
  errorLines.forEach((l) => console.log('  ' + l));

  await browser.close();
  console.log(failed ? '\n=== flow 스모크 테스트 실패 ===' : '\n=== flow 스모크 테스트 통과 ===');
  process.exitCode = failed ? 1 : 0;
  app.quit();
}).catch((e) => {
  console.error('FAILED:', e);
  process.exitCode = 1;
  app.quit();
});
