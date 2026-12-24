// korail-macro/src/pollFlow.js를 UIAdapter(ui/adapter.js) 기반으로 리팩터링.
// ask()/log()/logError() 직접 호출을 전부 제거하고 adapter.reportStatus/reportError로 바꿨다.
// notifyUrgent는 UI별로 달라질 게 없는 OS 레벨 알림이라 UIAdapter에 넣지 않고 core/notify를
// 그대로 쓴다 (SPEC.md 4절 — 어댑터가 추상화해야 하는 건 "입력 수집과 진행상황 보고"뿐).
const { pollUntilAvailable, PollController, PollBlockedError, SessionExpiredError, TrainNotFoundError } = require('../core/poll');
const { reserveSeat, SeatSoldOutError, SeatNoLongerAvailableError, ReservationFlowError } = require('../core/reserve');
const { notifyUrgent } = require('../core/notify');
const { isBrowserClosedError } = require('../core/browser');

const MAX_POLL_MS = 6 * 60 * 60 * 1000; // 6시간 (core/poll.js 기본값과 동일)

// seatLabel이 undefined면 "상관없음"(ANY) — 일반실/특실 중 먼저 뚫리는 쪽을 잡는다.
function findAvailableSeat(train, seatLabel) {
  return train.seats.find((s) => (!seatLabel || s.label.startsWith(seatLabel)) && s.available);
}

function reservationBannerLines(reservation) {
  return [
    '==================================================',
    '  좌석 선점 완료 — 직접 결제하세요',
    `  열차: ${reservation.trainNumber}  좌석: ${reservation.seatAssignment || '(배정 정보 확인 필요)'}`,
    `  결제기한: ${reservation.paymentDeadline || '(화면에서 직접 확인)'}`,
    '  이 도구는 결제를 절대 자동으로 진행하지 않습니다.',
    '==================================================',
  ];
}

// 좌석이 확보되면(즉시든 폴링 후든) 바로 예매 흐름(core/reserve.js)을 태워 결제 직전
// (결제기한 부여) 단계까지 진행한다. "결제하기"는 절대 누르지 않는다 (SPEC.md 0절 확정 조건).
async function tryReserve(page, train, seat, adapter) {
  try {
    const reservation = await reserveSeat(page, { trainNumber: train.trainNumber, seatLabel: seat.label });
    reservationBannerLines(reservation).forEach((line) => adapter.reportStatus(line));
    notifyUrgent({
      title: 'KTX 좌석 확보됨 — 결제하세요',
      message: `${reservation.trainNumber}열차 ${reservation.seatAssignment || ''} / 결제기한 ${reservation.paymentDeadline || '화면 확인'}`,
    });
    return { train, seat, reservation };
  } catch (err) {
    if (err instanceof SeatSoldOutError) {
      adapter.reportStatus(`[reserve] ${err.message} 감시를 계속합니다.`);
      return { train, seat, reservation: null, soldOut: true };
    }
    let msg;
    if (isBrowserClosedError(err)) {
      msg = '브라우저 창이 닫혀서 중단되었습니다.';
    } else if (err instanceof SeatNoLongerAvailableError) {
      msg = `그 사이 좌석이 사라졌습니다: ${err.message}`;
    } else if (err instanceof ReservationFlowError) {
      msg = `예상치 못한 흐름: ${err.message}`;
    } else {
      msg = `오류: ${err.message}`;
    }
    adapter.reportError(`[reserve] ${msg}`);
    return { train, seat, reservation: null, error: err };
  }
}

// Phase 2(flows/searchFlow.js)에서 고른 열차를 받아 좌석 종류를 묻고, 이미 가능하면 바로
// 예매 시도, 아니면 지터(초)만 입력받아 폴링한 뒤 찾는 즉시 예매 시도한다. 기본 간격은
// core/poll.js의 고정 바닥값(1초) + 렌더링 시간이 자연스럽게 채워준다.
async function runPollFlow(page, selectedTrain, adapter) {
  const seatLabel = await adapter.askSeatPreference();
  const seatLabelDisplay = seatLabel || '상관없음';

  const current = findAvailableSeat(selectedTrain, seatLabel);
  if (current) {
    adapter.reportStatus(`이미 예약 가능합니다: ${current.label} ${current.price}`);
    const outcome = await tryReserve(page, selectedTrain, current, adapter);
    if (!outcome.soldOut) return outcome;
  }

  const jitterSec = await adapter.askJitterSeconds();

  adapter.reportStatus(`[poll] ${selectedTrain.trainNumber}열차 ${seatLabelDisplay} 대기 시작 (지터 ${jitterSec}초)`);

  // "중지"/"다시 시작" 버튼(Electron UI, 2026-11-10 사용자 요청) — adapter가 지원하면
  // (electron adapter만 해당, cli-adapter는 버튼이 없어서 생략) 살아있는 controller 참조를
  // 넘겨서 폴링 중에도 UI가 pause()/resume()을 호출할 수 있게 한다.
  const controller = new PollController();
  if (typeof adapter.bindPollController === 'function') {
    adapter.bindPollController(controller);
  }

  try {
    // 좌석을 찾았는데 예매 직전에 다른 사람이 먼저 잡으면("잔여석없음") 끝내지 않고 감시로
    // 돌아간다 (2026-12-24). 최대 실행 시간은 다시 돌아가도 처음 시작한 때부터 센다.
    const deadline = Date.now() + MAX_POLL_MS;
    let attemptCount = 0;
    for (;;) {
      const result = await pollUntilAvailable(
        page,
        { trainNumber: selectedTrain.trainNumber, seatLabel },
        {
          jitterSec,
          controller,
          maxDurationMs: deadline - Date.now(),
          onAttempt: ({ status, seat, renderMs }) => {
            attemptCount += 1;
            if (status === 'found') {
              adapter.reportStatus(`[poll] #${attemptCount} (렌더링 ${renderMs}ms) 좌석 발견: ${seat.label} ${seat.price}`);
            } else {
              adapter.reportStatus(`[poll] #${attemptCount} (렌더링 ${renderMs}ms) 대기 중 (아직 매진)`);
            }
          },
        }
      );
      if (result.cancelled) {
        adapter.reportStatus('[poll] 열차 조회 화면으로 돌아갑니다.');
        return { cancelled: true };
      }
      const outcome = await tryReserve(page, result.train, result.seat, adapter);
      if (!outcome.soldOut) return outcome;
      // pollUntilAvailable은 좌석을 찾으면 간격 대기 없이 반환하므로, 바로 새로고침하지 않게 여기서 쉰다.
      await page.waitForTimeout(1000 + Math.random() * jitterSec * 1000);
    }
  } catch (err) {
    let msg;
    if (isBrowserClosedError(err)) {
      msg = '브라우저 창이 닫혀서 중단되었습니다.';
    } else if (err instanceof PollBlockedError) {
      msg = `안티매크로 차단: ${err.message}`;
    } else if (err instanceof SessionExpiredError) {
      msg = `세션 만료: ${err.message} — 재로그인이 필요합니다.`;
    } else if (err instanceof TrainNotFoundError) {
      msg = `열차를 찾을 수 없음: ${err.message}`;
    } else {
      msg = `오류: ${err.message}`;
    }
    adapter.reportError(`[poll] ${msg}`);
    notifyUrgent({ title: 'KTX 매크로 중단됨', message: msg });
    throw err;
  }
}

module.exports = { runPollFlow };
