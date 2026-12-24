// 좌석을 찾았지만 "예매"를 누른 순간 "잔여석없음"이 뜨는 경우(2026-12-24 실사용 로그), 감시가 끝나지
// 않고 이어지는지 확인한다. 모의 페이지만 쓰므로 코레일 서버에는 접속하지 않고 실제 예매도 하지 않는다.
// 실행: npx electron scripts/reserve-soldout-test.js
const { app } = require('electron');
// 테스트 중 실제 알림이 뜨지 않게 막는다 (pollFlow가 불러오기 전에 바꿔둬야 함).
require('../core/notify').notifyUrgent = () => {};
const { chromium } = require('patchright-core');
const { runPollFlow } = require('../flows/pollFlow');

// kind: 'full' 매진 / 'lost' 좌석은 보이지만 예매하면 잔여석없음 / 'ok' 예매 성공 / 'odd' 뜻을 모르는 안내
const list = (kind) => `<!doctype html><meta charset="utf-8"><ul><li class="tckList">
<div class="train_ktx_ticket"><span class="blind">KTX</span></div><span class="num">043</span>
<h3 class="txt_bk"><span>서울</span><span>부산</span><span>(14:19~16:50)</span></h3>
<div class="price_box" onclick="document.querySelector('.reservbtn').hidden=false">${
  kind === 'full' ? '<div class="inner">매진</div>' : '<span class="txt_ch">일반실(매진임박)</span><span class="txt_price">54,000원</span>'}</div>
</li></ul><button class="reservbtn" hidden onclick="${kind === 'ok' ? "location.href='/ticket/reservation/detail'" : "document.querySelector('#m').hidden=false"}">예매</button>
<div id="m" hidden><p>${kind === 'odd' ? '처리할 수 없습니다' : '잔여석없음'}</p><button onclick="document.querySelector('#m').hidden=true">확인</button></div>`;
const detail = '<!doctype html><meta charset="utf-8"><p>결제기한 : 2026.12.24 14:10</p><p>일반실 5호차 3A</p>';
const seat = { label: '일반실(매진임박)', available: true, price: '54,000원' };
const soldOut = { label: '일반실', available: false, status: '매진' };

const cases = [
  { name: '감시 중 놓침 → 다시 감시 → 예매 성공', first: soldOut, loads: ['full', 'lost', 'full', 'ok'], reloads: 3, reserved: true },
  { name: '처음부터 빈 좌석을 놓침 → 감시로 전환 → 예매 성공', first: seat, loads: ['lost', 'full', 'ok'], reloads: 2, reserved: true },
  { name: '뜻을 모르는 안내는 반복하지 않고 멈춤', first: soldOut, loads: ['full', 'odd', 'ok'], reloads: 1, reserved: false },
];

async function runCase(browser, c) {
  const context = await browser.newContext();
  try {
    let loads = 0;
    await context.route('**/*', (route) => {
      const isDetail = route.request().url().includes('/ticket/reservation/detail');
      if (!isDetail && !route.request().url().includes('/ticket/search/list')) return route.fulfill({ status: 404, body: '' });
      const body = isDetail ? detail : list(c.loads[Math.min(loads++, c.loads.length - 1)]);
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body });
    });
    const page = await context.newPage();
    await page.goto('http://mock.test/ticket/search/list');
    const lines = [];
    const adapter = {
      askSeatPreference: async () => '일반실',
      askJitterSeconds: async () => 0,
      reportStatus: (l) => lines.push(l),
      reportError: (l) => lines.push(`ERROR ${l}`),
    };
    const result = await runPollFlow(page, { trainNumber: '043', seats: [c.first] }, adapter);
    const ok = !!result.reservation === c.reserved && loads - 1 === c.reloads;
    return { ok, text: `[${ok ? 'ok' : 'fail'}] ${c.name} — 예매 ${!!result.reservation}, 새로고침 ${loads - 1}회\n${lines.map((l) => `      ${l}`).join('\n')}` };
  } catch (err) {
    return { ok: false, text: `[fail] ${c.name} — ${err.message}` };
  } finally {
    await context.close();
  }
}

app.whenReady().then(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const results = await Promise.all(cases.map((c) => runCase(browser, c)));
  await browser.close();
  results.forEach((r) => console.log(r.text));
  const bad = results.filter((r) => !r.ok).length;
  console.log(bad ? `=== 실패 ${bad}건 ===` : '=== 전부 통과 ===');
  app.exit(bad ? 1 : 0);
}).catch((err) => { console.error(err); app.exit(1); });
