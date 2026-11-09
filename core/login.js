const { closePopupIfPresent } = require('./browser');
const selectors = require('./selectors');

class LoginBlockedError extends Error {}
class LoginFailedError extends Error {}

// NetFunnel 대기열 처리. probe 단계에서 실제 대기열이 뜬 적이 없어 미검증 상태다.
// 혼잡 시간대에 처음 걸리면 로그/동작을 다시 확인할 것 (PLAN.md 리스크 참고).
async function waitForNetfunnelIfPresent(page, timeoutMs = 5 * 60 * 1000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const waiting = await page
      .evaluate(() => /대기열|접속 대기|waiting room/i.test(document.body.innerText))
      .catch(() => false);
    if (!waiting) return;
    console.log('[netfunnel] 대기열 감지됨, 10초 후 재확인');
    await page.waitForTimeout(10000);
  }
  throw new Error('NetFunnel 대기열이 제한 시간 내에 풀리지 않았습니다.');
}

async function login(page, { id, pw }) {
  await page.goto('https://www.korail.com/ticket/login', { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(1500);
  await closePopupIfPresent(page);
  await waitForNetfunnelIfPresent(page);

  await page.locator(selectors.loginIdInput).fill(id);
  await page.locator(selectors.loginPasswordInput).fill(pw);
  await page.locator(selectors.loginSubmitButton).first().click();
  await page.waitForTimeout(3000);

  const state = await page.evaluate(
    ({ blockedSrc, errorSrc, markerText }) => {
      const text = document.body.innerText;
      return {
        blocked: new RegExp(blockedSrc).test(text),
        hasError: new RegExp(errorSrc).test(text.slice(0, 2000)),
        loggedIn: text.includes(markerText),
      };
    },
    {
      blockedSrc: selectors.blockedTextPattern.source,
      errorSrc: selectors.loginErrorTextPattern.source,
      markerText: selectors.loggedInMarkerText,
    }
  );

  if (state.blocked) throw new LoginBlockedError('로그인 단계에서 안티매크로 차단(CODE:-8003류)에 걸렸습니다.');
  if (state.loggedIn) return;
  if (state.hasError) throw new LoginFailedError('로그인 실패 — 아이디/비밀번호를 확인하세요.');
  throw new Error('로그인 결과를 판별할 수 없습니다 — 페이지 구조가 바뀌었을 수 있습니다.');
}

module.exports = { login, waitForNetfunnelIfPresent, LoginBlockedError, LoginFailedError };
