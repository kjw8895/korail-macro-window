// core/search.js의 parseResults()가 출발/도착 시각의 두 가지 표시 형식을 모두 읽는지 확인한다.
// 모의 페이지만 쓰므로 코레일 서버에는 접속하지 않는다.
// 실행: node scripts/parse-results-test.js [검사할 search.js 경로]
const path = require('node:path');
const { chromium } = require('patchright-core');
const { parseResults } = require(path.resolve(process.argv[2] || path.join(__dirname, '../core/search.js')));

const row = (spans) => `<li class="tckList"><div class="train_ktx_ticket"><span class="blind">KTX</span></div><span class="num">039</span>
<h3 class="txt_bk">${spans.map((s) => `<span>${s}</span>`).join('')}</h3><span class="s_txt">소요시간: 2시간 36분</span>
<div class="price_box"><div class="inner">매진</div></div></li>`;
const cases = [
  ['시각이 따로 있는 형식', ['서울', '부산', '(13:49~16:25)'], ['서울', '부산', '(13:49~16:25)']],
  ['시각이 역 이름에 붙은 형식', ['서울(13:49)', '부산(16:25)'], ['서울', '부산', '(13:49~16:25)']],
  ['시각이 아예 없는 경우', ['서울', '부산'], ['서울', '부산', '']],
];

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  let bad = 0;
  try {
    const page = await browser.newPage();
    await page.setContent(`<ul>${cases.map(([, spans]) => row(spans)).join('')}</ul>`);
    const trains = await parseResults(page);
    cases.forEach(([name, , expected], i) => {
      const actual = [trains[i].from, trains[i].to, trains[i].timeRange];
      const ok = JSON.stringify(actual) === JSON.stringify(expected);
      if (!ok) bad += 1;
      console.log(`[${ok ? 'ok' : 'fail'}] ${name} → ${JSON.stringify(actual)}`);
    });
  } finally {
    await browser.close();
  }
  console.log(bad ? `=== 실패 ${bad}건 ===` : '=== 전부 통과 ===');
  process.exitCode = bad ? 1 : 0;
})();
