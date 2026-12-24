// 창이 좁을 때(폭 1024px 이하) 로그인 판정이 깨지던 문제의 회귀 테스트.
// 모든 요청을 가로채 모의 페이지로 응답하므로 코레일 서버에는 전혀 접속하지 않는다(실계정 불필요).
// 모의 페이지의 헤더 구조/CSS는 2026-12-24 실측 — 로그인 여부에 따라 a.btnGoLogin/a.btnGoLogout 중
// 하나만 렌더링되고, 1024px 이하에서는 .header_top이 display:none이 된다.
// 실행: npx electron scripts/login-narrow-window-test.js
const { app } = require('electron');
const { chromium } = require('patchright-core');
const { login, LoginFailedError } = require('../core/login');

const html = (loggedIn) => `<!doctype html><meta charset="utf-8">
<style>@media (max-width:1024px){.header_top{display:none}}</style>
<header id="header"><div class="header_top"><ul class="h_top_right"><li>
${loggedIn ? '<a href="#none" class="btnGoLogout">로그아웃</a>' : '<a href="/ticket/login" class="btnGoLogin">로그인</a>'}
</li></ul></div></header>
${loggedIn ? '<p>승차권예매</p>' : `<div class="tab_bar"><button>회원번호</button></div>
<fieldset><input id="id" maxlength="10"><input id="password" type="password" placeholder="비밀번호">
<p>비밀번호 찾기</p><button class="btn_bn-depblue" onclick="location.href='/ticket/submit'">로그인</button></fieldset>`}`;

async function runCase(browser, { width, accept }) {
  const context = await browser.newContext({ viewport: { width, height: 700 } });
  try {
    let loggedIn = false;
    await context.route('**/*', (route) => {
      if (route.request().url().includes('/ticket/submit') && accept) loggedIn = true;
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: html(loggedIn) });
    });
    const page = await context.newPage();
    try {
      await login(page, { id: '1234567890', pw: 'dummy' });
      return 'success';
    } catch (err) {
      return err instanceof LoginFailedError ? 'failed' : `error: ${err.message}`;
    }
  } finally {
    await context.close();
  }
}

app.whenReady().then(async () => {
  let bad = 0;
  let browser;
  try {
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    const jobs = [1400, 1025, 1024, 900, 500].flatMap((width) => [true, false].map((accept) => ({ width, accept })));
    const worker = async () => {
      while (jobs.length) {
        const { width, accept } = jobs.shift();
        const expected = accept ? 'success' : 'failed';
        const actual = await runCase(browser, { width, accept });
        if (actual !== expected) bad += 1;
        console.log(`[${actual === expected ? 'ok' : 'fail'}] 폭 ${width}, 서버 ${accept ? '로그인 성공' : '로그인 거부'} → ${actual}`);
      }
    };
    await Promise.all(Array.from({ length: 5 }, worker));
  } catch (err) {
    bad += 1;
    console.error(err);
  } finally {
    if (browser) await browser.close();
  }
  console.log(bad ? `=== 실패 ${bad}건 ===` : '=== 전부 통과 ===');
  app.exit(bad ? 1 : 0);
});
