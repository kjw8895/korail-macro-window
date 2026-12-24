const selectors = require('./selectors');
const { closeBlockedDialogIfPresent, dumpBlockedState, waitForNetfunnelIfPresent } = require('./browser');

async function selectStation(page, which, name) {
  const trigger = which === 'start' ? selectors.stationStartTrigger : selectors.stationEndTrigger;
  await page.locator(trigger).first().click();
  await page.waitForTimeout(500);

  const dialog = page.locator('[role="dialog"]');
  const quick = dialog.locator('button, a').filter({ hasText: name });
  if ((await quick.count()) > 0) {
    await quick.first().click();
    return;
  }

  // 주요역 목록에 없으면 검색으로 폴백
  const searchInput = dialog.locator(selectors.stationSearchInput);
  await searchInput.fill(name);
  await page.waitForTimeout(600);
  const result = dialog.locator('li, button').filter({ hasText: name }).first();
  await result.click();
}

// 달력은 한 달씩 넘기는 슬라이더다. DOM에는 3개월이 다 있지만, 화면 밖 달의 날짜에는 예매 가능
// 여부와 무관하게 전부 aria-disabled="true"가 붙는다 (2026-12-24 실측). 그래서 aria-disabled로
// 날짜를 거르기 전에 먼저 그 달을 화면에 띄워야 한다.
async function showMonth(page, monthBlock, monthStr) {
  const isShown = () => monthBlock.first().evaluate((el) => !!el.closest('.slick-slide.slick-active'));
  for (let i = 0; i < 4; i += 1) {
    if (await isShown()) return;
    await page.locator(selectors.calendarNextButton).first().click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(800); // 넘어가는 애니메이션
  }
  if (!(await isShown())) throw new Error(`날짜 선택 실패: 달력을 "${monthStr}"로 넘기지 못했습니다.`);
}

// 실제로 선택된 시각을 반환한다. 오늘 날짜에서 이미 지난 시각은 사이트가 막아두므로, 고를 수 있는
// 가장 이른 시각으로 대신한다 ("11시 이후"를 13시에 찾으면 "13시 이후"와 결과가 같다).
async function setDateTime(page, { year, month, day, hour }) {
  await page.locator(selectors.dateTrigger).click();
  await page.waitForTimeout(500);

  const monthStr = `${year}. ${String(month).padStart(2, '0')}.`;
  const monthBlock = page.locator('div.datepicker', { has: page.locator('p.date', { hasText: monthStr }) });
  if ((await monthBlock.count()) === 0) {
    throw new Error(`날짜 선택 실패: "${monthStr}" 달력 블록이 화면에 없습니다 (최대 약 3개월 앞까지만 지원).`);
  }
  await showMonth(page, monthBlock, monthStr);

  // 예매 오픈 전 날짜는 aria-disabled="true"라 눌리지 않는다 (probe/60, 2026-12-05). 걸러내지 않으면
  // 아래 click()이 30초 시간 초과로 끝나므로, 미리 빼서 count() === 0 안내로 보낸다.
  const dayLoc = monthBlock
    .locator('a:not([aria-disabled="true"])')
    .filter({ has: page.locator(`span.day:text-is("${day}")`) });
  if ((await dayLoc.count()) === 0) {
    throw new Error(`날짜 선택 실패: ${monthStr} ${day}일을 선택할 수 없습니다 (지난 날짜이거나 예매 오픈 전일 수 있음).`);
  }
  await dayLoc.first().click();
  await page.waitForTimeout(300);

  const selectableHours = await page.locator(selectors.hourItem).evaluateAll((items) =>
    items.filter((li) => li.querySelector('a')).map((li) => parseInt(li.textContent, 10))
  );
  const selectedHour = selectableHours.find((h) => h >= hour);
  if (selectedHour === undefined) {
    throw new Error(`날짜 선택 실패: ${monthStr} ${day}일 ${hour}시 이후로 선택할 수 있는 시각이 없습니다.`);
  }
  const hourStr = `${String(selectedHour).padStart(2, '0')}시`;
  await page.locator(selectors.hourItem).filter({ hasText: hourStr }).first().click();
  await page.waitForTimeout(300);

  await page.locator(selectors.dateApplyButton).click();
  await page.waitForTimeout(500);
  return selectedHour;
}

async function submitSearch(page) {
  await page.locator(selectors.searchButton).first().click();
  await page.waitForTimeout(3000);

  // 혼잡할 때(명절 등) 조회 버튼을 누른 직후 NetFunnel 대기열로 넘어갈 수 있다 — 바로 결과가
  // 없다고 단정하지 않고 먼저 대기열이 풀릴 때까지 기다린다 (2026-11-10 사용자 지적, 기존엔
  // core/login.js에만 있었음).
  await waitForNetfunnelIfPresent(page);

  let blocked = await page
    .evaluate((pattern) => new RegExp(pattern).test(document.body.innerText), selectors.blockedTextPattern.source)
    .catch(() => false);

  if (blocked) {
    // "안내 메시지"(CODE:-NNNN) 팝업은 실제 차단이 아니라 닫을 수 있는 경고창일 수 있다 —
    // 사용자 실측: "확인"을 누르면 그 밑의 실제 조회 결과가 정상적으로 뜸 (2026-11-10,
    // korail-macro CLI에서 먼저 확인 — core/browser.js의 closeBlockedDialogIfPresent 참고).
    // 바로 포기하지 말고 한 번 닫아본다.
    const dismissed = await closeBlockedDialogIfPresent(page);
    if (dismissed) {
      await page.waitForTimeout(1500);
      blocked = await page
        .evaluate((pattern) => new RegExp(pattern).test(document.body.innerText), selectors.blockedTextPattern.source)
        .catch(() => false);
    }
  }

  if (blocked) {
    await dumpBlockedState(page, 'search');
    throw new Error('조회 단계에서 안티매크로 차단(CODE:-8003류)에 걸렸습니다.');
  }

  // 범위를 KTX 계열(KTX/KTX-산천/KTX-청룡)로 좁힌다 — 무궁화/새마을/ITX-청춘은 좌석 구성이
  // 달라 파싱 규칙이 복잡해진다. :text-is()는 "/" 포함 텍스트에서 안 맞아서 hasText를 쓴다.
  const ktxFilter = page.locator('button').filter({ hasText: selectors.ktxFilterButtonText });
  if ((await ktxFilter.count()) > 0) {
    await ktxFilter.first().click();
    await page.waitForTimeout(800);
  }
}

// DOM 구조는 probe/38~45 실측 기준 (2026-11-09). seats는 항상 [일반실, 특실] 순서라고 가정 —
// 가격이 없는 price_box는 좌석 종류 라벨(txt_ch)이 없어서 위치로 구분해야 한다.
// 가격이 없을 때 상태 텍스트(매진/예약대기/입석+좌석 등)를 그대로 읽어서 보여준다 — 클래스별로
// 분기하지 않고 "가격이 있으면 available, 없으면 상태 텍스트" 한 가지 규칙으로 KTX-산천의
// 예약대기/입석 같은 변종 상태까지 같이 처리한다.
async function parseResults(page) {
  return page.evaluate(
    ({ rowSelector, seatLabels }) => {
      const rows = [...document.querySelectorAll(rowSelector)];
      return rows.map((row) => {
        const trainTypeEl = row.querySelector('[class*="train_"][class*="_ticket"] .blind');
        const trainType = trainTypeEl ? trainTypeEl.textContent.trim() : null;
        const trainNumber = row.querySelector('.num')?.textContent.trim() || null;
        const routeSpans = [...row.querySelectorAll('h3.txt_bk span')].map((s) => s.textContent.trim());
        let [from, to, timeRange] = routeSpans;
        // 시각이 따로 없고 "서울(13:49)", "부산(16:25)"처럼 역 이름에 붙어 나오는 화면도 있다
        // (2026-12-24, 창이 작을 때 사용자 제보). 이 경우 "(13:49~16:25)" 형식으로 맞춘다.
        if (!timeRange) {
          const [dep, arr] = [from, to].map((v) => (v || '').match(/^(.*?)\s*\((\d{1,2}:\d{2})\)$/));
          if (dep && arr) [from, to, timeRange] = [dep[1], arr[1], `(${dep[2]}~${arr[2]})`];
          else timeRange = '';
        }
        const duration = row.querySelector('.s_txt')?.textContent.replace('소요시간:', '').trim() || null;
        const seats = [...row.querySelectorAll('.price_box')].map((box, i) => {
          const label = box.querySelector('.txt_ch')?.textContent.trim() || seatLabels[i] || `좌석${i + 1}`;
          const priceEl = box.querySelector('.txt_price');
          if (priceEl) {
            return { label, available: true, price: priceEl.textContent.trim(), status: null };
          }
          const statusParts = [...box.querySelectorAll('.tck_etc_use')].map((e) => e.textContent.trim());
          const status = statusParts.length ? statusParts.join(' ') : box.querySelector('.inner')?.textContent.trim() || '정보없음';
          return { label, available: false, price: null, status };
        });
        return { trainType, trainNumber, from, to, timeRange, duration, seats };
      });
    },
    { rowSelector: selectors.resultRow, seatLabels: ['일반실', '특실'] }
  );
}

module.exports = { selectStation, setDateTime, submitSearch, parseResults };
