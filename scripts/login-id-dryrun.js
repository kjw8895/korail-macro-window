// 실제 코레일 로그인 페이지에서 login()을 돌리되 로그인 버튼 클릭만 가로채서(제출 안 함),
// 아이디 형식별로 탭이 맞게 바뀌고 #id에 값이 온전히 들어가는지 확인한다.
// 실행: node scripts/login-id-dryrun.js   (CLI 쪽 login.js 사용 — electron app 의존 없이 돌리려고)
const path = require('node:path');
const os = require('node:os'); const fs = require('node:fs');
const { chromium } = require('patchright-core');
const loginPath = process.argv[2] || path.resolve(__dirname, '../../korail-macro/src/login.js');
const { login, LoginFailedError } = require(loginPath);
const selectors = require(path.join(path.dirname(loginPath), 'selectors.js'));
class Stop extends Error {}
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'korail-dry-'));
  const ctx = await chromium.launchPersistentContext(dir, { channel: 'chrome', headless: false, viewport: null });
  try {
    const page = ctx.pages()[0] || (await ctx.newPage());
    const origLocator = page.locator.bind(page);
    page.locator = (sel, ...rest) => {
      const loc = origLocator(sel, ...rest);
      if (sel !== selectors.loginSubmitButton) return loc;
      return { first: () => ({ click: async () => {
        const v = await origLocator(selectors.loginIdInput).inputValue();
        const ph = await origLocator(selectors.loginIdInput).getAttribute('placeholder');
        throw new Stop(`제출 직전 #id="${v}" (placeholder="${ph}")`);
      } }) };
    };
    for (const id of ['01012345678', '010-1234-5678', '1234567890', 'test@example.com', '0101234567890']) {
      try { await login(page, { id, pw: 'dummy-not-submitted' }); console.log(`${id}: ?? 로그인 반환됨`); }
      catch (e) { console.log(`${JSON.stringify(id)} → ${e instanceof Stop ? e.message : (e instanceof LoginFailedError ? '[제출 차단] ' : '[기타] ') + e.message}`); }
    }
  } finally { await ctx.close(); fs.rmSync(dir, { recursive: true, force: true }); }
})();
