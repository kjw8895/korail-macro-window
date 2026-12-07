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

// headless/고정 userAgent/고정 viewport/커스텀 args 절대 추가하지 말 것 — Patchright 공식
// 권장사항이고, 실제로도 위반하면 탐지에 걸린다. 한때 작은 창에서 로그인 판정이 깨지는 문제
// 때문에 args: ['--window-size=1280,900']를 추가했었는데(PLAN.md Phase 0.8), 이게
// CODE:-8002 안티매크로 차단을 다시 일으키는 걸 사용자가 실측으로 확인해서 되돌렸다
// (2026-11-10, PLAN.md Phase 0.10). Patchright가 관리하는 launch 옵션 세트에 손대면
// 안 된다는 교훈 — 작은 창 문제는 window-size가 아닌 다른 방법으로 풀어야 한다(아직 미해결).
// launchPersistentContext는 매번 새 임시 프로필을 쓰고(userDataDir), close() 후 지운다.
async function launchBrowser() {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'korail-macro-window-'));
  let context;
  try {
    context = await chromium.launchPersistentContext(userDataDir, {
      channel: 'chrome',
      headless: false,
      viewport: null,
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

// "안내 메시지"(CODE:-NNNN, "매크로, 개발자도구..." 문구) 팝업은 겉보기와 달리 진짜 서버
// 차단이 아니라 닫을 수 있는 경고창이다 — 사용자 실측(2026-11-10, korail-macro CLI에서
// 먼저 확인): 떠 있을 때 "확인"을 빠르게 누르면 그 밑에 있던 실제 조회 결과가 정상적으로
// 보인다. 그래서 blockedTextPattern이 감지돼도 바로 포기하지 말고 이 함수로 한 번 닫아본 뒤
// 재확인해야 한다 (core/search.js/core/login.js 양쪽에서 사용). 버튼이 없으면 조용히 false를
// 반환 — 진짜 차단일 수도 있다는 뜻.
//
// 2026-12-07 보강: 12/5 사이트 개편 이후 Windows에서 팝업 문구가 "자동화된 요청으로 감지되어
// 차단되었습니다"로 바뀌었고, 예전 방식(DOM 전체의 첫 번째 "확인" 버튼 + isVisible)으로는 닫지
// 못하고 바로 차단 에러로 끝나는 사례가 생겼다. 원인 후보: (1) .first()가 다른 곳의 숨은 "확인"
// 버튼을 고름, (2) isVisible()은 timeout 옵션을 무시하고 즉시 판정함, (3) 한 번만 시도함.
// 그래서 보이는 "확인" 버튼만 대상으로, 그중 CODE 문구를 포함한 팝업 안의 버튼을 우선 고르고,
// 버튼이 보일 때까지 잠깐 기다리며, 닫은 뒤에도 문구가 남아 있으면 몇 번 더 시도한다.
async function closeBlockedDialogIfPresent(page, { attempts = 3, waitMs = 2000 } = {}) {
  const { blockedDialogConfirmButton, blockedTextPattern } = require('./selectors');
  const { logEvent } = require('./logger');
  const isBlocked = () =>
    page.evaluate((pattern) => new RegExp(pattern).test(document.body.innerText), blockedTextPattern.source).catch(() => false);

  let clicked = false;
  for (let i = 1; i <= attempts; i += 1) {
    const btn = await findBlockedDialogButton(page, blockedDialogConfirmButton, blockedTextPattern.source, waitMs);
    if (!btn) break; // 보이는 "확인" 버튼이 없다. 진짜 차단일 가능성
    try {
      await btn.click({ timeout: 2000 });
      clicked = true;
    } catch (e) {
      logEvent(`[blocked] "확인" 클릭 실패(${i}/${attempts}): ${e.message.split('\n')[0]}`);
      continue;
    }
    // 팝업이 닫히고 문구가 사라질 때까지 잠깐 기다린다. 다시 뜨면 다음 시도에서 또 닫는다.
    const start = Date.now();
    while (Date.now() - start < 1500 && (await isBlocked())) {
      await page.waitForTimeout(200);
    }
    if (!(await isBlocked())) {
      logEvent(`[blocked] 안내 메시지 팝업 닫음 (${i}번째 시도, url=${page.url()})`);
      return true;
    }
  }
  return clicked;
}

// 화면에 보이는 "확인" 버튼 중 CODE 문구가 들어 있는 팝업 안의 것을 고른다. 그런 버튼이 없으면
// 보이는 "확인" 버튼 중 첫 번째로 폴백한다. waitMs 동안 버튼이 나타나길 기다린다.
async function findBlockedDialogButton(page, buttonSelector, patternSrc, waitMs) {
  const visible = page.locator(`${buttonSelector}:visible`);
  const start = Date.now();
  do {
    const count = await visible.count().catch(() => 0);
    for (let i = 0; i < count; i += 1) {
      const candidate = visible.nth(i);
      const inDialog = await candidate
        .evaluate((el, src) => {
          const re = new RegExp(src);
          for (let node = el.parentElement, depth = 0; node && depth < 8; node = node.parentElement, depth += 1) {
            if (re.test(node.innerText || '')) return true;
          }
          return false;
        }, patternSrc)
        .catch(() => false);
      if (inDialog) return candidate;
    }
    if (count > 0) return visible.first();
    await page.waitForTimeout(200);
  } while (Date.now() - start < waitMs);
  return null;
}

// 차단으로 최종 판정됐을 때 원인 분석용으로 화면 상태를 로그 폴더에 남긴다: 화면 텍스트 앞부분,
// 보이는 버튼 목록, 스크린샷. Windows에서만 재현되는 문제라 다음 실패 때 바로 원인을 보기 위함.
async function dumpBlockedState(page, stage) {
  try {
    const { logError, logFile } = require('./logger');
    const info = await page
      .evaluate(() => ({
        text: document.body.innerText.slice(0, 500),
        buttons: [...document.querySelectorAll('button')]
          .filter((b) => b.offsetParent !== null)
          .map((b) => b.innerText.trim())
          .filter(Boolean)
          .slice(0, 40),
      }))
      .catch((e) => ({ text: `ERR ${e.message}`, buttons: [] }));
    logError(
      `[blocked] ${stage} 단계 차단 진단 url=${page.url()} 보이는버튼=${JSON.stringify(info.buttons)} 본문앞부분=${JSON.stringify(info.text)}`
    );
    const png = path.join(path.dirname(logFile), `blocked-${stage}-${new Date().toISOString().replace(/[:.]/g, '-')}.png`);
    await page.screenshot({ path: png }).catch(() => {});
    logError(`[blocked] 스크린샷 저장: ${png}`);
  } catch (e) {
    // 진단 실패가 본 에러를 가리면 안 된다
  }
}

// 사용자가 매크로가 띄운 Chrome 창을 직접(X 버튼 등으로) 닫으면, 그 다음 page.reload()/
// page.evaluate() 등 모든 page 조작이 Playwright 특유의 "Target closed"류 에러를 던진다.
// 우리 코드가 의도적으로 context.close()를 부를 때와 똑같은 종류의 에러라 구분이 안 되므로,
// 호출부(main.js/pollFlow.js)가 이 메시지 패턴으로 판별해서 "브라우저가 닫혔다"는 친절한
// 메시지로 바꿔 보여준다 (2026-11-10, 사용자 요청).
function isBrowserClosedError(err) {
  return /has been closed|Target closed|Target page, context or browser has been closed/i.test(err?.message || '');
}

// NetFunnel 대기열 처리. 원래 core/login.js에만 있었는데(2026-11-10까지), 혼잡할 때 조회/폴링
// 도중에도 대기열에 걸릴 수 있다는 걸 사용자가 지적해서 공용으로 뺐다 — core/search.js의
// submitSearch(), core/poll.js의 폴링 루프 양쪽에서도 쓴다. page.goto/reload 직후 아무 데서나
// 불러도 된다. probe 단계에서 실제 대기열이 뜬 적이 없어 미검증 상태다 — 혼잡 시간대에
// 처음 걸리면 로그/동작을 다시 확인할 것 (PLAN.md 리스크 참고).
async function waitForNetfunnelIfPresent(page, timeoutMs = 5 * 60 * 1000) {
  const { logEvent } = require('./logger');
  const start = Date.now();
  let detected = false;
  while (Date.now() - start < timeoutMs) {
    const waiting = await page
      // "서비스 연결대기 중입니다 / 현재 사용자가 많아 대기 중이며..." 모달 (2026-11-20 실측 —
      // 기존 패턴 "대기열|접속 대기"로는 이 화면이 안 잡혀서 폴링이 TrainNotFoundError로 종료됨)
      .evaluate(() => /대기열|접속 대기|waiting room|연결\s*대기|사용자가 많아 대기/i.test(document.body.innerText))
      .catch(() => false);
    if (!waiting) {
      if (detected) logEvent(`[netfunnel] 대기열 통과 — ${Math.round((Date.now() - start) / 100) / 10}초 대기 후 풀림 (url=${page.url()})`);
      return;
    }
    if (!detected) {
      detected = true;
      logEvent(`[netfunnel] 대기열 감지됨 — 풀릴 때까지 대기 (url=${page.url()})`);
    }
    // 이 모달은 보통 1초 안팎에 자동으로 풀린다(실측) — 짧은 간격으로 확인해서 풀리자마자 이어간다.
    await page.waitForTimeout(1000);
  }
  logEvent(`[netfunnel] 대기열이 ${Math.round(timeoutMs / 1000)}초 안에 풀리지 않아 포기`);
  throw new Error('NetFunnel 대기열이 제한 시간 내에 풀리지 않았습니다.');
}

module.exports = {
  launchBrowser,
  closePopupIfPresent,
  closeBlockedDialogIfPresent,
  dumpBlockedState,
  isBrowserClosedError,
  waitForNetfunnelIfPresent,
  ChromeNotFoundError,
};
