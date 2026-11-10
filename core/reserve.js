const selectors = require('./selectors');
const { closeBlockedDialogIfPresent } = require('./browser');

class SeatNoLongerAvailableError extends Error {}
class ReservationFlowError extends Error {}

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
    await page.waitForTimeout(800);

    const reserveBtn = page.locator(selectors.reserveTrayButton);
    if ((await reserveBtn.count()) === 0) {
      throw new SeatNoLongerAvailableError(
        `${trainNumber}열차 ${seatLabel} 예매 버튼이 안 떴습니다 — 그 사이 매진됐을 수 있습니다.`
      );
    }
    await reserveBtn.first().click();
    await page.waitForTimeout(3000);

    if (dialogMessage) {
      throw new SeatNoLongerAvailableError(`예매 중 안내창: ${dialogMessage}`);
    }

    // "안내 메시지"(CODE:-NNNN) 팝업은 실제 차단이 아니라 닫을 수 있는 경고창일 수 있다 —
    // 이 단계는 찾은 좌석을 실제로 홀드하는 가장 중요한 지점이라, URL 판정 전에 한 번
    // 닫아보고 재확인한다 (2026-11-10, browser.js의 closeBlockedDialogIfPresent 참고).
    if (!page.url().includes(selectors.reservationDetailUrlFragment)) {
      const dismissed = await closeBlockedDialogIfPresent(page);
      if (dismissed) {
        await page.waitForTimeout(1500);
      }
    }

    if (!page.url().includes(selectors.reservationDetailUrlFragment)) {
      throw new ReservationFlowError(`예상치 못한 페이지로 이동함: ${page.url()}`);
    }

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

module.exports = { reserveSeat, SeatNoLongerAvailableError, ReservationFlowError };
