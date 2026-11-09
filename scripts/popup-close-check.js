// 팝업 닫기가 selectStation 진입 시점에 실제로 끝나 있는지 확인. 로그인 불필요.
const { app } = require('electron');

app.whenReady().then(async () => {
  const { chromium } = require('rebrowser-playwright-core');
  const { closePopupIfPresent } = require('../core/browser');

  const browser = await chromium.launch({ headless: false, channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1568, height: 900 } });

  await page.goto('https://www.korail.com/ticket/main', { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(1500);

  const before = await page.evaluate(() => !!document.querySelector('[role="dialog"]'));
  console.log('closePopupIfPresent 호출 전 dialog 존재:', before);

  const t0 = Date.now();
  await closePopupIfPresent(page);
  const elapsed = Date.now() - t0;
  console.log(`closePopupIfPresent 소요시간: ${elapsed}ms`);

  // searchFlow.js 실제 코드와 동일하게 — closePopupIfPresent 직후 바로 체크 (추가 대기 없음)
  const rightAfter = await page.evaluate(() => !!document.querySelector('[role="dialog"]'));
  console.log('closePopupIfPresent 반환 직후 dialog 존재:', rightAfter);
  await page.screenshot({ path: 'popup-check-immediate.png' });

  // 역 선택 트리거가 바로 클릭 가능한 상태인지 (searchFlow.js가 하는 바로 그 동작)
  try {
    await page.locator('div.ticketWrap div.start').first().click({ timeout: 5000 });
    console.log('[ok] div.ticketWrap div.start 클릭 성공 (팝업에 안 막힘)');
    await page.waitForTimeout(500);
    await page.screenshot({ path: 'popup-check-after-start-click.png' });
    const stationDialogText = await page.evaluate(() => document.querySelector('[role="dialog"]')?.innerText.slice(0, 50));
    console.log('클릭 후 뜬 dialog 텍스트 앞부분:', JSON.stringify(stationDialogText));
  } catch (e) {
    console.log('[fail] 역 선택 트리거 클릭 실패:', e.message.slice(0, 200));
  }

  await browser.close();
  app.quit();
}).catch((e) => {
  console.error('FAILED:', e);
  app.quit();
});
