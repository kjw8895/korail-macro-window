const { parseResults } = require('./search');
const { closeBlockedDialogIfPresent, dumpBlockedState, waitForNetfunnelIfPresent } = require('./browser');
const selectors = require('./selectors');

class PollBlockedError extends Error {}
class SessionExpiredError extends Error {}
class TrainNotFoundError extends Error {}

// 폴링 중 "중지"/"다시 시작"/"열차 조회로 돌아가기" 버튼(Electron UI, 2026-11-10 사용자 요청)
// 으로 바깥에서 루프를 제어하기 위한 작은 핸들. UI가 없는 호출부(CLI)는 그냥 안 넘기면 된다 —
// 기본값은 항상 "일시정지 아님/취소 안 됨" 상태라 동작이 바뀌지 않는다.
// pause/resume은 루프를 잠깐 멈췄다가 그대로 이어가는 것이고, cancel은 루프 자체를 끝내고
// (좌석을 못 찾은 것도 에러도 아닌) 정상 종료로 pollUntilAvailable을 반환시킨다 — 호출부가
// 다른 열차를 다시 고르러 돌아갈 수 있게.
class PollController {
  constructor() {
    this._paused = false;
    this._cancelled = false;
  }
  pause() {
    this._paused = true;
  }
  resume() {
    this._paused = false;
  }
  cancel() {
    this._cancelled = true;
  }
  get paused() {
    return this._paused;
  }
  get cancelled() {
    return this._cancelled;
  }
}

// 렌더링(reload~파싱)이 보통 몇 초씩 걸려서 그 자체가 자연스러운 간격이 되지만, 어쩌다
// 렌더링이 비정상적으로 빨리 끝나는 경우(캐시 히트 등)에 간격이 1초 미만으로 떨어지는 걸
// 막기 위한 최소 바닥값. 사람이 새로고침해도 이보다 빠르게는 못 낸다. 사용자 입력 아님 — 고정값.
const MIN_INTERVAL_SEC = 1;

// 렌더링 후 추가로 기다릴 시간 = max(0, 바닥값 - 렌더링시간) + 지터.
// 지터는 렌더링/바닥값 비교와 분리해서 항상 그대로 더한다 — 렌더링이 바닥값보다 오래 걸려도
// 지터가 줄어들지 않는다 (렌더링 2초 고정 + 지터 2초 입력 시 총 소요시간은 2~4초가 된다).
function extraWaitMs(renderMs, jitterSec) {
  const floorMs = MIN_INTERVAL_SEC * 1000;
  const jitterMs = jitterSec > 0 ? Math.random() * jitterSec * 1000 : 0;
  return Math.max(0, floorMs - renderMs) + jitterMs;
}

async function evaluateBlockedOrExpired(page) {
  return page
    .evaluate((pattern) => {
      const text = document.body.innerText;
      return {
        blocked: new RegExp(pattern).test(text),
        loginRequired: /로그인이 필요|다시 로그인/.test(text),
      };
    }, selectors.blockedTextPattern.source)
    .catch(() => ({ blocked: false, loginRequired: false }));
}

async function checkBlockedOrExpired(page) {
  // 혼잡할 때(명절 등) 새로고침마다 NetFunnel 대기열로 튈 수 있다 — 바로 "차단"이나
  // "열차 없음"으로 판단하지 않고 먼저 대기열이 풀릴 때까지 기다린다 (2026-11-10 사용자 지적).
  await waitForNetfunnelIfPresent(page);

  let state = await evaluateBlockedOrExpired(page);

  if (state.blocked) {
    // "안내 메시지"(CODE:-NNNN) 팝업은 실제 차단이 아니라 닫을 수 있는 경고창일 수 있다 —
    // 사용자 실측: "확인"을 누르면 그 밑의 실제 결과가 정상적으로 뜸 (2026-11-10,
    // korail-macro CLI에서 먼저 확인 — browser.js의 closeBlockedDialogIfPresent 참고).
    // 폴링은 자주 반복되므로 매 사이클마다 바로 포기하지 말고 한 번 닫아본다.
    const dismissed = await closeBlockedDialogIfPresent(page);
    if (dismissed) {
      await page.waitForTimeout(1500);
      state = await evaluateBlockedOrExpired(page);
    }
  }

  if (state.blocked) {
    await dumpBlockedState(page, 'poll');
    throw new PollBlockedError('폴링 중 안티매크로 차단(CODE:-8003류)에 걸렸습니다.');
  }
  if (state.loginRequired || page.url().includes('/ticket/login')) {
    throw new SessionExpiredError('세션이 만료되어 재로그인이 필요합니다.');
  }
}

// 새로고침 직후 결과 목록이 아직 안 그려졌거나(networkidle이 렌더링보다 먼저 끝나는 경우),
// 대기열/오류 같은 중간 화면이 잠깐 뜬 경우에도 "열차 없음"으로 단정해 폴링 전체를 끝내지 않도록
// 목록을 기다리고 몇 번 재시도한 뒤에야 TrainNotFoundError를 던진다 (2026-11-20, 새로고침 반복
// 중 한 번의 빈 응답으로 폴링이 종료된 사례). 끝내 못 찾으면 원인 분석용으로 화면 상태를 남긴다.
const FIND_RETRIES = 4;

async function dumpNotFound(page, trainNumber, trains) {
  try {
    const { logError, logFile } = require('./logger');
    const path = require('node:path');
    const text = await page.evaluate(() => document.body.innerText).catch((e) => `ERR ${e.message}`);
    logError(
      `[poll] 열차 ${trainNumber} 미발견 진단 url=${page.url()} 파싱된 열차=${JSON.stringify(trains.map((t) => t.trainNumber))} 본문앞부분=${JSON.stringify(text.slice(0, 300))}`
    );
    const png = path.join(path.dirname(logFile), `poll-notfound-${new Date().toISOString().replace(/[:.]/g, '-')}.png`);
    await page.screenshot({ path: png }).catch(() => {});
    logError(`[poll] 스크린샷 저장: ${png}`);
  } catch (e) {
    // 진단 실패가 본 에러를 가리면 안 된다
  }
}

async function findTrainWithRetry(page, trainNumber) {
  let trains = [];
  for (let i = 1; i <= FIND_RETRIES; i += 1) {
    await page.waitForSelector(selectors.resultRow, { timeout: 10000 }).catch(() => {});
    trains = await parseResults(page);
    const target = trains.find((t) => (t.trainNumber || '').trim() === trainNumber.trim());
    if (target) return target;
    if (i < FIND_RETRIES) {
      await page.waitForTimeout(2000);
      await checkBlockedOrExpired(page); // 대기열/차단/세션만료 재확인
    }
  }
  await dumpNotFound(page, trainNumber, trains);
  throw new TrainNotFoundError(`열차 ${trainNumber}을(를) 결과에서 찾을 수 없습니다 (스케줄 변경/운행 종료 가능).`);
}

// page.reload()가 직전 조회 조건(역/날짜/KTX 필터)을 그대로 유지한다는 걸 실측으로 확인함
// (probe/48) — 매번 폼을 다시 채우지 않고 새로고침만으로 재조회한다.
//
// 안전장치: maxAttempts/maxDurationMs 기본값은 SPEC.md에 명시되지 않아 폭주 방지용으로
// 보수적인 값을 하드코딩했다 (PLAN.md 리스크 항목 참고). 필요하면 호출 시 넉넉하게 올릴 것.
async function pollUntilAvailable(page, { trainNumber, seatLabel }, options = {}) {
  const {
    jitterSec = 0,
    maxAttempts = 100000,
    maxDurationMs = 6 * 60 * 60 * 1000, // 6시간
    onAttempt = () => {},
    controller = new PollController(),
  } = options;

  const startedAt = Date.now();
  let attempt = 0;

  for (;;) {
    if (controller.cancelled) return { cancelled: true };

    // "중지" 버튼이 눌려 있으면 reload를 멈추고 대기만 한다 — "다시 시작"을 누르면
    // controller.paused가 false로 바뀌면서 바로 다음 사이클로 이어진다. 일시정지 중에도
    // "열차 조회로 돌아가기"(cancel)는 반응해야 하므로 같이 확인한다.
    while (controller.paused && !controller.cancelled) {
      await page.waitForTimeout(500);
    }
    if (controller.cancelled) return { cancelled: true };

    attempt += 1;
    if (attempt > maxAttempts) throw new Error(`최대 시도 횟수(${maxAttempts})를 초과했습니다.`);
    if (Date.now() - startedAt > maxDurationMs) throw new Error('최대 실행 시간(6시간)을 초과했습니다.');

    const cycleStartedAt = Date.now();
    await page.reload({ waitUntil: 'networkidle', timeout: 60000 });
    await checkBlockedOrExpired(page);

    const target = await findTrainWithRetry(page, trainNumber);
    const renderMs = Date.now() - cycleStartedAt;

    const seat = target.seats.find((s) => (!seatLabel || s.label.startsWith(seatLabel)) && s.available);
    if (seat) {
      onAttempt({ attempt, status: 'found', at: new Date(), seat, renderMs });
      return { train: target, seat };
    }

    onAttempt({ attempt, status: 'waiting', at: new Date(), seats: target.seats, renderMs });

    const wait = extraWaitMs(renderMs, jitterSec);
    if (wait > 0) {
      await page.waitForTimeout(wait);
    }
  }
}

module.exports = { pollUntilAvailable, PollController, PollBlockedError, SessionExpiredError, TrainNotFoundError };
