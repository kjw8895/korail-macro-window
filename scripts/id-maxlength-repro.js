// 재현: 회원번호 탭(#id maxlength=10)에 휴대폰 번호(11자리)를 fill하면 마지막 자리가 잘리는지 확인.
// 실제 코레일 로그인 페이지에서 폼 입력만 하고 제출은 하지 않는다. 실행: node scripts/id-maxlength-repro.js
const { chromium } = require('patchright-core');
const os = require('node:os'); const path = require('node:path'); const fs = require('node:fs');
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'korail-repro-'));
  const ctx = await chromium.launchPersistentContext(dir, { channel: 'chrome', headless: false, viewport: null });
  try {
    const page = ctx.pages()[0] || (await ctx.newPage());
    await page.goto('https://www.korail.com/ticket/login', { waitUntil: 'networkidle', timeout: 60000 });
    const sample = '01012345678';
    await page.locator('#id').fill(sample);
    const v = await page.locator('#id').inputValue();
    console.log(`회원번호 탭: 입력="${sample}" → 실제값="${v}" (${v === sample ? '정상' : '잘림'})`);
    await page.locator('.tab_bar button:has-text("휴대폰 번호")').click();
    await page.waitForTimeout(500);
    await page.locator('#id').fill(sample);
    const v2 = await page.locator('#id').inputValue();
    console.log(`휴대폰 번호 탭: 입력="${sample}" → 실제값="${v2}" (${v2 === sample ? '정상' : '잘림'})`);
  } finally { await ctx.close(); fs.rmSync(dir, { recursive: true, force: true }); }
})();
