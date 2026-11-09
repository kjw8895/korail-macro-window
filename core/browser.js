// rebrowser-playwright-core 전용. 일반 playwright/playwright-core로 바꾸지 말 것 —
// CDP Runtime.enable leak 탐지로 즉시 차단된다 (PLAN.md Phase 0 실측 기록 참고).
const { chromium } = require('rebrowser-playwright-core');

async function launchBrowser() {
  const browser = await chromium.launch({ headless: false, channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1568, height: 900 } });
  return { browser, page };
}

// "1일간 그만보기"를 체크하고 닫으면 이후 리로드/재방문에서 팝업이 다시 뜨지 않는다 (probe/49 실측).
// 폴링이 page.reload()를 반복하므로 이걸 안 하면 매 폴링마다 팝업을 또 닫아야 한다.
async function closePopupIfPresent(page) {
  const { dontShowTodayCheckbox, popupCloseButton } = require('./selectors');
  try {
    const checkbox = page.locator(dontShowTodayCheckbox).first();
    if (await checkbox.isVisible({ timeout: 4000 })) {
      await checkbox.click();
    }
  } catch (e) {
    // 체크박스가 없으면 그냥 넘어간다
  }
  try {
    const btn = page.locator(popupCloseButton).first();
    await btn.waitFor({ state: 'visible', timeout: 4000 });
    await btn.click();
  } catch (e) {
    // 팝업이 없으면 그냥 넘어간다
  }
}

module.exports = { launchBrowser, closePopupIfPresent };
