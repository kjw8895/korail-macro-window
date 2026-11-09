// rebrowser-playwright-core 전용. 일반 playwright/playwright-core로 바꾸지 말 것 —
// CDP Runtime.enable leak 탐지로 즉시 차단된다 (PLAN.md Phase 0 실측 기록 참고).
const { chromium } = require('rebrowser-playwright-core');

// channel:'chrome'은 번들 브라우저가 없다 — 최종 사용자 머신에 실제 Chrome이 설치돼
// 있어야 한다 (SPEC.md 7절). 미설치면 Playwright가
// "Chromium distribution 'chrome' is not found at ..." 같은 원시 에러를 던지는데,
// 이걸 사람이 이해할 수 있는 메시지로 바꿔서 다시 던진다. (core/ 모듈이지만 CLI 버전엔
// 없던 로직 — Windows 포팅 때 추가된, SPEC.md가 명시적으로 허용한 변경.)
class ChromeNotFoundError extends Error {}

async function launchBrowser() {
  let browser;
  try {
    browser = await chromium.launch({ headless: false, channel: 'chrome' });
  } catch (err) {
    if (/Chromium distribution '.*' is not found/i.test(err.message)) {
      throw new ChromeNotFoundError(
        'Google Chrome이 설치되어 있지 않은 것 같습니다. https://www.google.com/chrome/ 에서 설치한 뒤 다시 실행해 주세요.'
      );
    }
    throw err;
  }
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

module.exports = { launchBrowser, closePopupIfPresent, ChromeNotFoundError };
