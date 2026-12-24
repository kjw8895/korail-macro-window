const { closePopupIfPresent, closeBlockedDialogIfPresent, dumpBlockedState, waitForNetfunnelIfPresent } = require('./browser');
const selectors = require('./selectors');

class LoginBlockedError extends Error {}
class LoginFailedError extends Error {}
class LoginCommError extends Error {}

// 아이디 형식으로 로그인 탭을 고른다. 코레일 로그인 폼은 기본이 "회원번호" 탭이고 그 탭의
// #id는 maxlength=10이라, 휴대폰 번호(11자리)를 그대로 fill하면 마지막 자리가 조용히 잘린다
// (2026-12-24 실사용자 제보 + scripts/id-maxlength-repro.js로 재현). 그 상태로 제출하면
// "아이디/비밀번호 불일치"로 실패하고, 5회 실패 시 계정이 잠긴다.
// 10자리 숫자는 회원번호로 본다(옛 010 이전 10자리 휴대폰 번호와 구분 불가 — 그런 경우 하이픈을 넣으면 휴대폰으로 인식).
function classifyLoginId(rawId) {
  const trimmed = String(rawId).trim();
  if (trimmed.includes('@')) return { kind: 'email', value: trimmed };
  const digits = trimmed.replace(/[-\s]/g, '');
  if (/^\d+$/.test(digits) && (/^01\d{9}$/.test(digits) || (/[-\s]/.test(trimmed) && /^01\d{8,9}$/.test(digits)))) {
    return { kind: 'phone', value: digits };
  }
  return { kind: 'member', value: trimmed };
}

async function selectLoginTab(page, kind) {
  const tabSelector = { member: selectors.loginTabMember, phone: selectors.loginTabPhone, email: selectors.loginTabEmail }[kind];
  const tab = page.locator(tabSelector).first();
  if ((await tab.count()) === 0) {
    if (kind === 'member') return; // 기본 탭이라 못 찾아도 그대로 진행
    throw new LoginFailedError(`로그인 폼에서 "${kind === 'phone' ? '휴대폰 번호' : '이메일 주소'}" 탭을 찾을 수 없습니다 — 페이지 구조가 바뀌었을 수 있습니다.`);
  }
  await tab.click();
  await page.waitForTimeout(500);
}

// 화면에 보이는 글자(innerText)가 아니라 DOM 존재 여부로 본다. 창 폭이 1024px 이하면 사이트가 헤더를
// display:none으로 숨겨서 "로그아웃" 글자가 innerText에 안 잡히고, 로그인에 성공해도 판별에 실패했다.
async function isLoggedIn(page) {
  return page
    .evaluate((marker) => document.querySelector(marker) !== null, selectors.loggedInMarker)
    .catch(() => false);
}

async function checkLoginState(page) {
  return page.evaluate(
    ({ blockedSrc, errorSrc, commSrc, loggedInMarker }) => {
      const text = document.body.innerText;
      return {
        blocked: new RegExp(blockedSrc).test(text),
        commError: new RegExp(commSrc).test(text),
        hasError: new RegExp(errorSrc).test(text.slice(0, 2000)),
        loggedIn: document.querySelector(loggedInMarker) !== null,
      };
    },
    {
      blockedSrc: selectors.blockedTextPattern.source,
      errorSrc: selectors.loginErrorTextPattern.source,
      commSrc: selectors.commErrorTextPattern.source,
      loggedInMarker: selectors.loggedInMarker,
    }
  );
}

async function login(page, { id, pw }) {
  await page.goto('https://www.korail.com/ticket/login', { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(1500);
  await closePopupIfPresent(page);
  await waitForNetfunnelIfPresent(page);

  // 이미 로그인된 세션으로 /ticket/login에 들어오면 로그인 폼 자체가 없거나(다른 페이지로
  // 리다이렉트) "동시 로그인" 안내처럼 세 가지 판정 패턴 어디에도 안 걸리는 화면이 뜰 수
  // 있다 — 폼을 채우기 전에 먼저 "이미 로그인됨" 마커부터 확인해서 그 경우 바로 성공 처리한다.
  if (await isLoggedIn(page)) return;

  const loginId = classifyLoginId(id);
  await selectLoginTab(page, loginId.kind);

  const idInput = page.locator(selectors.loginIdInput);
  if ((await idInput.count()) === 0) {
    throw new Error('로그인 폼을 찾을 수 없습니다 — 이미 로그인된 상태이거나 페이지 구조가 바뀌었을 수 있습니다.');
  }

  // "통신 중 에러가 발생하였습니다. 잠시 후 다시 이용바랍니다." 팝업(2026-12-24 실측)은 서버 쪽
  // 일시 오류라 아이디/비밀번호와 무관하다 — 그런데 로그인 페이지 본문엔 "비밀번호" 문구가 항상
  // 있어서 loginErrorTextPattern이 걸려 "자격증명 오류"로 오판되고 있었다. 이 팝업이 뜨면 "확인"을
  // 눌러 닫고 잠깐 쉰 뒤 다시 제출한다(최대 3회). 그래도 계속 뜨면 LoginCommError로 구분해서 던진다.
  const MAX_SUBMIT_ATTEMPTS = 3;
  let state;
  for (let attempt = 1; attempt <= MAX_SUBMIT_ATTEMPTS; attempt++) {
    await idInput.fill(loginId.value);
    // 입력값이 maxlength 등으로 잘렸으면 제출하지 않는다 — 틀린 아이디로 제출하면 실패 횟수만 쌓인다.
    const actualId = await idInput.inputValue();
    if (actualId !== loginId.value) {
      throw new LoginFailedError(
        `아이디가 입력칸에 온전히 들어가지 않았습니다(입력 ${loginId.value.length}자 → 실제 ${actualId.length}자). 회원번호(10자리)·휴대폰 번호(11자리, '-' 없이)·이메일 중 하나인지 확인하세요. 제출하지 않았습니다.`
      );
    }
    await page.locator(selectors.loginPasswordInput).fill(pw);
    await page.locator(selectors.loginSubmitButton).first().click();
    await page.waitForTimeout(3000);

    // 로그인 직후 "로그인 알림" 류 팝업이 뜰 수 있다 (사용자 실측, 2026-11-10) — 이게 떠 있으면
    // 로그인 자체는 성공했어도 아래 판정이 의도대로 안 될 수 있어서, 판정 전에 한 번 닫아본다.
    await closePopupIfPresent(page);

    state = await checkLoginState(page);
    if (!state.commError || state.loggedIn) break;

    await closeBlockedDialogIfPresent(page);
    if (attempt === MAX_SUBMIT_ATTEMPTS) {
      throw new LoginCommError(
        `코레일 서버가 "통신 중 에러가 발생하였습니다"를 ${MAX_SUBMIT_ATTEMPTS}회 연속 반환했습니다 — 아이디/비밀번호 문제는 아닙니다. 잠시 후 다시 시도하세요.`
      );
    }
    await page.waitForTimeout(3000 * attempt);
  }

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

  if (state.blocked) {
    await dumpBlockedState(page, 'login');
    throw new LoginBlockedError('로그인 단계에서 안티매크로 차단(CODE:-8003류)에 걸렸습니다.');
  }
  if (state.loggedIn) return;
  if (state.hasError) throw new LoginFailedError('로그인 실패 — 아이디/비밀번호를 확인하세요.');

  // 셋 중 아무것도 안 걸리는 중간 화면("동시 로그인", 다른 세션 안내 등)일 수 있다 —
  // 메인 페이지로 한 번 더 이동해서 실제로 로그인됐는지 재확인한다 (사용자 실측으로 발견된
  // 케이스: 로그인 폼 제출은 정상 처리됐는데 그 직후 화면이 세 패턴 중 어디에도 안 걸림).
  await page.goto('https://www.korail.com/ticket/main', { waitUntil: 'networkidle', timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(1000);
  if (await isLoggedIn(page)) return;

  throw new Error('로그인 결과를 판별할 수 없습니다 — 페이지 구조가 바뀌었을 수 있습니다.');
}

module.exports = { login, LoginBlockedError, LoginFailedError, LoginCommError, classifyLoginId };
