const { closePopupIfPresent, closeBlockedDialogIfPresent } = require('./browser');
const selectors = require('./selectors');

class LoginBlockedError extends Error {}
class LoginFailedError extends Error {}

async function checkLoginState(page) {
  return page.evaluate(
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
}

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

  // 이미 로그인된 세션으로 /ticket/login에 들어오면 로그인 폼 자체가 없거나(다른 페이지로
  // 리다이렉트) "동시 로그인" 안내처럼 세 가지 판정 패턴 어디에도 안 걸리는 화면이 뜰 수
  // 있다 — 폼을 채우기 전에 먼저 "이미 로그인됨" 마커부터 확인해서 그 경우 바로 성공 처리한다.
  const alreadyLoggedIn = await page
    .evaluate((markerText) => document.body.innerText.includes(markerText), selectors.loggedInMarkerText)
    .catch(() => false);
  if (alreadyLoggedIn) return;

  const idInput = page.locator(selectors.loginIdInput);
  if ((await idInput.count()) === 0) {
    throw new Error('로그인 폼을 찾을 수 없습니다 — 이미 로그인된 상태이거나 페이지 구조가 바뀌었을 수 있습니다.');
  }

  await idInput.fill(id);
  await page.locator(selectors.loginPasswordInput).fill(pw);
  await page.locator(selectors.loginSubmitButton).first().click();
  await page.waitForTimeout(3000);

  // 로그인 직후 "로그인 알림" 류 팝업이 뜰 수 있다 (사용자 실측, 2026-11-10) — 이게 떠 있으면
  // 로그인 자체는 성공했어도 아래 판정이 의도대로 안 될 수 있어서, 판정 전에 한 번 닫아본다.
  await closePopupIfPresent(page);

  let state = await checkLoginState(page);

  if (state.blocked) {
    // "안내 메시지"(CODE:-NNNN) 팝업은 실제 차단이 아니라 닫을 수 있는 경고창일 수 있다 —
    // 사용자 실측: "확인"을 누르면 그 밑의 실제 화면이 정상적으로 뜸 (2026-11-10,
    // korail-macro CLI에서 먼저 확인 — browser.js의 closeBlockedDialogIfPresent 참고).
    // 바로 포기하지 말고 한 번 닫아본다.
    const dismissed = await closeBlockedDialogIfPresent(page);
    if (dismissed) {
      await page.waitForTimeout(1500);
      state = await checkLoginState(page);
    }
  }

  if (state.blocked) throw new LoginBlockedError('로그인 단계에서 안티매크로 차단(CODE:-8003류)에 걸렸습니다.');
  if (state.loggedIn) return;
  if (state.hasError) throw new LoginFailedError('로그인 실패 — 아이디/비밀번호를 확인하세요.');

  // 셋 중 아무것도 안 걸리는 중간 화면("동시 로그인", 다른 세션 안내 등)일 수 있다 —
  // 메인 페이지로 한 번 더 이동해서 실제로 로그인됐는지 재확인한다 (사용자 실측으로 발견된
  // 케이스: 로그인 폼 제출은 정상 처리됐는데 그 직후 화면이 세 패턴 중 어디에도 안 걸림).
  await page.goto('https://www.korail.com/ticket/main', { waitUntil: 'networkidle', timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(1000);
  const loggedInAfterRecheck = await page
    .evaluate((markerText) => document.body.innerText.includes(markerText), selectors.loggedInMarkerText)
    .catch(() => false);
  if (loggedInAfterRecheck) return;

  throw new Error('로그인 결과를 판별할 수 없습니다 — 페이지 구조가 바뀌었을 수 있습니다.');
}

module.exports = { login, waitForNetfunnelIfPresent, LoginBlockedError, LoginFailedError };
