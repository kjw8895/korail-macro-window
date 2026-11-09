// Phase 0 전용 스파이크 — rebrowser-playwright-core가 Electron 메인 프로세스 안에서,
// 그리고 electron-builder로 패키징된 exe 안에서도 정상 동작하는지 확인한다.
// 프로덕션 코드 아님 (SPEC.md 5절, PLAN.md Phase 0 참고). Phase 3에서 삭제되거나
// 별도 디버깅용으로만 남는다.
const { chromium } = require('rebrowser-playwright-core');

const SPIKE_TIMEOUT_MS = 90_000;

async function runSpikeInner() {
  const browser = await chromium.launch({ headless: false, channel: 'chrome' });
  try {
    const page = await browser.newPage();
    await page.goto('https://www.korail.com/ticket/main', { waitUntil: 'networkidle', timeout: 60_000 });
    await page.waitForTimeout(3000);

    const bodyText = await page.evaluate(() => document.body.innerText);
    const blockedMatch = bodyText.match(/CODE\s*:\s*-?\d+/);
    if (blockedMatch || /매크로, 개발자도구/.test(bodyText)) {
      throw new Error(`차단됨: ${blockedMatch ? blockedMatch[0] : '(코드 불명, 매크로 안내 텍스트 발견)'}`);
    }
    return { ok: true };
  } finally {
    await browser.close();
  }
}

// chromium.launch()가 (예: 러너에 Chrome이 없어서) 영영 안 끝나는 경우를 대비해
// 타임아웃으로 확실히 fail-fast 시킨다 — CI 잡이 기본 타임아웃까지 멈춰 있는 걸 방지.
async function runSpike() {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`스파이크가 ${SPIKE_TIMEOUT_MS}ms 안에 끝나지 않음 (타임아웃)`)), SPIKE_TIMEOUT_MS);
  });
  try {
    return await Promise.race([runSpikeInner(), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { runSpike };
