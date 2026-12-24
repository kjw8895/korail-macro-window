const selectors = require('./selectors');
const { logEvent } = require('./logger');

class SeatNoLongerAvailableError extends Error {}
// 사이트가 "잔여석없음"이라고 답한 경우. 다른 사람이 먼저 잡은 것뿐이라 호출부가 감시를 이어가도 된다.
class SeatSoldOutError extends SeatNoLongerAvailableError {}
class ReservationFlowError extends Error {}

// 열차에 따라 좌석 클릭/"예매" 클릭 시 사이트 자체 "이용안내" 모달이 뜬다 — 예: "서대구정차하는
// 열차입니다. 도착시간을 확인하시기 바랍니다." (2026-11-25 사용자 제보). 네이티브 alert가 아니라
// DOM 모달이라 page.on('dialog')로 안 잡히고, 안 닫으면 오버레이가 "예매" 버튼 클릭을 가로채거나
// 예매 진행이 멈춰서 예외로 종료됐다. 단순 안내라 "확인"을 눌러 닫고 그대로 진행한다.
// 리스트 화면의 "OO 확인" 같은 다른 버튼을 누르지 않도록 텍스트가 정확히 "확인"인 보이는 버튼만 본다.
// 보이는 "확인" 버튼이 없으면 null, 닫았으면 모달 본문(로그용)을 반환한다. 본문이 "잔여석없음"이면
// 더 기다리거나 다시 눌러도 소용없으므로 닫은 뒤 바로 SeatSoldOutError를 던진다.
// 반드시 본문을 다 읽은 뒤에 클릭한다. 예전처럼 동시에 보내면 모달이 먼저 닫혀 "잔여석없음"을 놓칠 수
// 있다 (2026-12-24 모의 테스트에서 확인). 읽는 데는 수 ms라 선점 경쟁에 영향이 없다.
async function confirmInfoModalIfPresent(page) {
  const btn = page.locator('button:text-is("확인"):visible').first();
  if ((await btn.count()) === 0) return null;
  const text = await btn
    .evaluate((el) => {
      let node = el;
      for (let i = 0; i < 6 && node.parentElement; i += 1) {
        node = node.parentElement;
        if ((node.innerText || '').trim().length > 10) break;
      }
      return (node.innerText || '').replace(/\s+/g, ' ').trim();
    }, null, { timeout: 1000 })
    .catch(() => '');
  await btn.click({ timeout: 3000 }).catch(() => {});
  logEvent(`[reserve] 안내 모달 확인 클릭: ${text.slice(0, 200)}`);
  if (selectors.soldOutTextPattern.test(text)) {
    throw new SeatSoldOutError('다른 사람이 먼저 예매했습니다 (사이트 안내: 잔여석없음).');
  }
  return text || '(내용 없음)';
}

// "예매" 클릭 후 예약 상세 페이지로 넘어갈 때까지 기다리면서, 중간에 뜨는 안내 모달
// (위 "이용안내" 또는 CODE:-NNNN "안내 메시지" — browser.js의 closeBlockedDialogIfPresent 참고)은
// 닫아준다. 상세 페이지 도달 시 true, 네이티브 alert가 떴거나 시간 초과면 false.
// 고정 대기 없이 POLL_MS 간격으로만 확인한다 — 그 사이에 다른 사람이 좌석을 선점할 수 있어서
// 팝업이 보이는 즉시 닫고, 넘어가는 즉시 반환한다 (2026-11-25 사용자 지적).
const POLL_MS = 100;

// stallAfterModalMs: 모달을 닫은 뒤 이 시간 안에 안 넘어가면 시간 초과까지 기다리지 않고 false를
// 반환한다 — "확인"이 창만 닫고 예매를 진행하지 않는 경우 호출부가 바로 "예매"를 다시 누를 수
// 있게. 너무 짧으면 진행 중인 요청 위에 중복 클릭이 될 수 있어 1.5초로 둔다.
async function waitForReservationDetail(page, getDialogMessage, { timeoutMs = 10000, stallAfterModalMs = null } = {}) {
  const start = Date.now();
  let modalClosedAt = null;
  while (Date.now() - start < timeoutMs) {
    if (page.url().includes(selectors.reservationDetailUrlFragment)) return true;
    if (getDialogMessage()) return false;
    if (await confirmInfoModalIfPresent(page)) {
      modalClosedAt = Date.now();
      continue;
    }
    if (stallAfterModalMs !== null && modalClosedAt !== null && Date.now() - modalClosedAt > stallAfterModalMs) {
      return false;
    }
    await page.waitForTimeout(POLL_MS);
  }
  return page.url().includes(selectors.reservationDetailUrlFragment);
}

// 좌석 클릭 후 트레이의 "예매" 버튼이 보일 때까지 기다린다 (원래는 고정 800ms 대기였음).
// 그 사이 안내 모달이 뜨면 바로 닫는다.
async function waitForReserveButton(page, getDialogMessage, timeoutMs = 5000) {
  const visibleBtn = page.locator(`${selectors.reserveTrayButton}:visible`);
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (getDialogMessage()) return false;
    if (await confirmInfoModalIfPresent(page)) continue;
    if ((await visibleBtn.count()) > 0) return true;
    await page.waitForTimeout(POLL_MS);
  }
  return (await visibleBtn.count()) > 0;
}

// 버튼이 보인 직후에 안내 모달이 늦게 떠서 오버레이가 클릭을 가로채면 Playwright는 기본 30초까지
// 재시도하며 멈춘다 — 짧은 타임아웃으로 누르고, 실패하면 모달을 닫고 다시 누른다.
async function clickReserveButton(page) {
  const btn = page.locator(`${selectors.reserveTrayButton}:visible`).first();
  for (let i = 1; i <= 3; i += 1) {
    try {
      await btn.click({ timeout: 1500 });
      return;
    } catch (err) {
      if (i === 3 || !(await confirmInfoModalIfPresent(page))) throw err;
    }
  }
}

// probe/52~56 실측 흐름 (2026-11-09):
//   1. 좌석 price_box 클릭 -> 트레이가 펼쳐짐 (열차시각/운임요금/좌석선택 탭 + "예매" 버튼)
//   2. "예매" 버튼(button.reservbtn)은 페이지 전체에 "예매" 텍스트가 여러 곳에 있어서
//      텍스트로 찾으면 안 됨 (실제로 상단 메뉴를 잘못 클릭해서 홈으로 튕긴 적 있음) — 반드시
//      이 클래스로 스코핑할 것.
//   3. 성공하면 /ticket/reservation/detail 로 이동, 좌석이 자동 배정되고 결제기한이 뜸.
//      "결제하기" 버튼이 보이는 지점 = SPEC.md가 정한 자동화 중단 지점. 여기서 멈춘다 —
//      이 함수는 "결제하기"를 절대 클릭하지 않는다.
//
// 좌석선택(수동 좌석 지정)은 쓰지 않는다 — 사용자 결정으로 "예매" 버튼 자동배정만 쓴다.
async function reserveSeat(page, { trainNumber, seatLabel }) {
  let dialogMessage = null;
  const onDialog = async (dialog) => {
    dialogMessage = dialog.message();
    await dialog.dismiss().catch(() => {});
  };
  page.on('dialog', onDialog);

  try {
    const rowLoc = page.locator(selectors.resultRow).filter({ hasText: trainNumber });
    const seatBoxLoc = rowLoc.locator('.price_box').filter({ hasText: seatLabel.replace(/\(.*\)/, '') });

    if ((await seatBoxLoc.count()) === 0) {
      throw new SeatNoLongerAvailableError(`${trainNumber}열차 ${seatLabel} 좌석 박스를 찾을 수 없습니다.`);
    }
    await seatBoxLoc.first().click();
    // 좌석 클릭 시점에 안내 모달이 뜨는 열차도 있다 — 닫지 않으면 아래 "예매" 클릭이 오버레이에 막힌다.
    if (!(await waitForReserveButton(page, () => dialogMessage))) {
      if (dialogMessage) {
        throw new SeatNoLongerAvailableError(`예매 중 안내창: ${dialogMessage}`);
      }
      throw new SeatNoLongerAvailableError(
        `${trainNumber}열차 ${seatLabel} 예매 버튼이 안 떴습니다 — 그 사이 매진됐을 수 있습니다.`
      );
    }
    await clickReserveButton(page);

    let reached = await waitForReservationDetail(page, () => dialogMessage, { stallAfterModalMs: 1500 });

    // 안내 모달의 "확인"이 단순히 창만 닫고 예매를 진행하지 않는 경우 대비 — 트레이의 "예매"
    // 버튼이 아직 보이면 한 번만 다시 누른다 (같은 모달이 또 뜨면 waitForReservationDetail이 닫는다).
    if (!reached && !dialogMessage) {
      if ((await page.locator(`${selectors.reserveTrayButton}:visible`).count()) > 0) {
        logEvent('[reserve] 상세 페이지로 안 넘어가서 "예매" 버튼을 한 번 더 누릅니다.');
        await clickReserveButton(page).catch((err) => {
          if (err instanceof SeatSoldOutError) throw err;
        });
        reached = await waitForReservationDetail(page, () => dialogMessage);
      }
    }

    if (dialogMessage) {
      throw new SeatNoLongerAvailableError(`예매 중 안내창: ${dialogMessage}`);
    }

    if (!reached) {
      throw new ReservationFlowError(`예상치 못한 페이지로 이동함: ${page.url()}`);
    }
    await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});

    const detail = await page.evaluate(() => {
      const text = document.body.innerText;
      const deadlineMatch = text.match(/결제기한\s*:\s*([0-9.\s:]+)/);
      const seatMatch = text.match(/(일반실|특실)\s*(\d+호차\s*\S+)/);
      return {
        paymentDeadline: deadlineMatch ? deadlineMatch[1].trim() : null,
        seatAssignment: seatMatch ? `${seatMatch[1]} ${seatMatch[2]}` : null,
        rawHead: text.slice(0, 300),
      };
    });

    return {
      trainNumber,
      seatLabel,
      seatAssignment: detail.seatAssignment,
      paymentDeadline: detail.paymentDeadline,
      url: page.url(),
    };
  } finally {
    page.off('dialog', onDialog);
  }
}

module.exports = { reserveSeat, SeatSoldOutError, SeatNoLongerAvailableError, ReservationFlowError };
