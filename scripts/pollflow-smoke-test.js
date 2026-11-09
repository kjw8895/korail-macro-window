// flows/pollFlow.js 배선 확인. 로그인 없이(알림 스팸 방지) — 매진 열차를 골라서
// 폴링 루프가 몇 번 도는지만 본다. reserveSeat()(로그인 필요)까지는 절대 안 간다 —
// 매진 열차라 실제로 거기까지 갈 일도 없음. 일회성 검증용.
process.env.KORAIL_ID = process.env.KORAIL_ID || 'smoke-test-dummy-id';
process.env.KORAIL_PW = process.env.KORAIL_PW || 'smoke-test-dummy-pw';

const { app } = require('electron');

app.whenReady().then(async () => {
  const { chromium } = require('rebrowser-playwright-core');
  const { closePopupIfPresent } = require('../core/browser');
  const { selectStation, setDateTime, submitSearch, parseResults } = require('../core/search');
  const { runPollFlow } = require('../flows/pollFlow');

  const browser = await chromium.launch({ headless: false, channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1568, height: 900 } });

  await page.goto('https://www.korail.com/ticket/main', { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(1500);
  await closePopupIfPresent(page);
  await selectStation(page, 'start', '서울');
  await page.waitForTimeout(300);
  await selectStation(page, 'end', '부산');
  await page.waitForTimeout(300);
  await setDateTime(page, { year: 2026, month: 11, day: 20, hour: 14 });
  await submitSearch(page);

  const trains = await parseResults(page);
  const soldOut = trains.find((t) => t.seats.every((s) => !s.available));
  if (!soldOut) {
    console.log('매진 열차를 못 찾음 — 테스트 스킵');
    await browser.close();
    app.quit();
    return;
  }
  console.log(`대상(매진): ${soldOut.trainType} ${soldOut.trainNumber}`);

  const mockAdapter = {
    askSeatPreference: async () => undefined,
    askJitterSeconds: async () => 1,
    reportStatus: (line) => console.log('[status]', line),
    reportError: (line) => console.log('[error]', line),
  };

  // pollUntilAvailable은 매진 상태가 계속되면 안 끝난다 — 몇 초만 관찰하고 강제 종료한다.
  runPollFlow(page, soldOut, mockAdapter).catch(() => {});
  await new Promise((resolve) => setTimeout(resolve, 10000));

  console.log('\n=== 10초간 관찰 완료 — 강제 종료 ===');
  await browser.close();
  app.quit();
}).catch((e) => {
  console.error('FAILED:', e);
  process.exitCode = 1;
  app.quit();
});
