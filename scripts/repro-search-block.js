// 사용자가 보고한 "조회 단계 -8003" 재현용. 패키지된 앱(--remote-debugging-port로 띄움)의
// 렌더러에 CDP로 직접 붙어서 실제 GUI 폼을 채우고 제출한다. 일회성 디버깅 스크립트.
const { chromium } = require('rebrowser-playwright-core');

async function main() {
  const browser = await chromium.connectOverCDP('http://localhost:9333');
  const contexts = browser.contexts();
  let page = null;
  for (const ctx of contexts) {
    for (const p of ctx.pages()) {
      if (p.url().includes('renderer/index.html')) page = p;
    }
  }
  if (!page) throw new Error('렌더러 페이지를 못 찾음');

  console.log('렌더러에 연결됨:', page.url());

  await page.waitForSelector('#route-form:not([hidden])', { timeout: 15000 });
  console.log('route-form 표시 확인');

  await page.fill('#route-date', '2026-11-20');
  await page.fill('#route-hour', '14');
  await page.click('#route-submit');
  console.log('조회 폼 제출함, 결과 대기...');

  // 조회 결과(목록) 또는 에러 로그가 뜨길 기다린다
  await page.waitForTimeout(8000);

  const logText = await page.evaluate(() => document.getElementById('log-output').textContent);
  const resultsHidden = await page.evaluate(() => document.getElementById('results-section').hidden);
  console.log('results-section hidden:', resultsHidden);
  console.log('log-output 전체:\n', logText);

  await browser.close();
}

main().catch((e) => {
  console.error('FAILED:', e.message);
  process.exit(1);
});
