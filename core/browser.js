// patchright-core 전용. playwright/playwright-core/rebrowser-playwright-core로 바꾸지 말 것.
//
// 히스토리: 원래 rebrowser-playwright-core를 썼다 — mac에서는 끝까지 문제 없었다
// (korail-macro PLAN.md Phase 0). 그런데 korail-macro(CLI)를 실사용자의 실제 Windows
// 머신에서 돌려보니 조회 단계마다 CODE:-8002("매크로, 개발자도구" — 사람이 수동으로 F12를
// 눌러도 뜨는 것과 동일한 범용 탐지)에 걸렸다. mac에서는 재현 안 됐고, Chrome 실행
// 커맨드라인을 통째로 diff해도 100% 동일했다(Playwright 설정 문제 아님), Chrome 정책도
// 범인이 아니었다. patchright-core + launchPersistentContext(viewport:null, Patchright
// 공식 권장 패턴)로 교체하니 그 Windows 머신에서 해결됐다 (2026-11-10, korail-macro에서
// 먼저 검증 — korail-macro/CLAUDE.md, PLAN.md 7절 참고). 이 프로젝트도 동일하게 교체한다.
const { chromium } = require('patchright-core');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

// channel:'chrome'은 번들 브라우저가 없다 — 최종 사용자 머신에 실제 Chrome이 설치돼
// 있어야 한다 (SPEC.md 7절). 미설치면 원시 에러를 던지는데, 사람이 이해할 수 있는
// 메시지로 바꿔서 다시 던진다. (core/ 모듈이지만 CLI 버전엔 없던 로직 — Windows 포팅 때
// 추가된, SPEC.md가 명시적으로 허용한 변경.)
class ChromeNotFoundError extends Error {}

// headless/고정 userAgent/고정 viewport(Playwright의 viewport 옵션) 설정하지 말 것 —
// Patchright 공식 권장사항. 단, 창이 작으면(사용자 실측: 작게 하면 재현, 크게 하면 안 됨)
// 코레일 사이트가 반응형 레이아웃으로 전환되면서 헤더의 "로그아웃" 마커가 접힌 메뉴 안으로
// 숨어서 core/login.js의 판정이 전부 실패한다 (2026-11-10) — 그래서 네이티브 --window-size
// 플래그로 창 자체를 충분히 크게 띄운다. 이건 viewport 옵션(CDP로 뷰포트만 따로 지정 —
// 실제 창 크기와 어긋나서 탐지 신호가 될 수 있음)과 달리 실제 창 크기 자체를 키우는
// 것이라 Patchright 권고와 충돌하지 않는다.
// launchPersistentContext는 매번 새 임시 프로필을 쓰고(userDataDir), close() 후 지운다.
async function launchBrowser() {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'korail-macro-window-'));
  let context;
  try {
    context = await chromium.launchPersistentContext(userDataDir, {
      channel: 'chrome',
      headless: false,
      viewport: null,
      args: ['--window-size=1280,900'],
    });
  } catch (err) {
    if (/Chromium distribution '.*' is not found/i.test(err.message)) {
      throw new ChromeNotFoundError(
        'Google Chrome이 설치되어 있지 않은 것 같습니다. https://www.google.com/chrome/ 에서 설치한 뒤 다시 실행해 주세요.'
      );
    }
    throw err;
  }
  const page = context.pages()[0] || (await context.newPage());

  // context.close() 뒤에 임시 프로필 폴더를 정리한다. 호출부는 지금까지처럼
  // browser.close()만 부르면 된다 — context도 동일한 close() 메서드를 가진다.
  const originalClose = context.close.bind(context);
  context.close = async (...args) => {
    const result = await originalClose(...args);
    fs.rmSync(userDataDir, { recursive: true, force: true });
    return result;
  };

  return { browser: context, page };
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
