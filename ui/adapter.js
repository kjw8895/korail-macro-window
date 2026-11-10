// UIAdapter 계약 문서. 구현은 없음 — ui/cli-adapter.js, ui/electron/adapter.js가 각각 구현한다.
// flows/는 이 타입에만 의존한다 (core/의 어떤 모듈도 이걸 모른다).
//
// 왜 이게 필요한가 (SPEC.md 4절): korail-macro의 searchFlow.js/pollFlow.js는 입력 수집(ask())과
// 오케스트레이션 로직(좌석 찾기, 예매 시도, 에러 분기)이 한 함수에 섞여 있었다. 그대로 복사해서
// ask() 호출부만 GUI로 바꾸면 "core vs UI" 경계가 다시 흐려진다. 이 인터페이스가 그 경계다.

/**
 * @typedef {Object} UIAdapter
 * @property {() => Promise<{from: string, to: string, year: number, month: number, day: number, hour: number}>} askRoute
 *   출발역/도착역/날짜/기준시각을 입력받는다. 형식이 잘못되면 throw한다.
 * @property {(trains: Array<Object>) => void} presentResults
 *   조회 결과(parseResults() 반환값 그대로)를 사용자에게 보여준다. 렌더링 방식은 어댑터 마음대로.
 * @property {(trains: Array<Object>) => Promise<number|null>} askTrainChoice
 *   presentResults로 보여준 목록 중 하나를 고르게 한다. 선택한 인덱스(0부터), 취소 시 null.
 * @property {() => Promise<'일반실'|'특실'|undefined>} askSeatPreference
 *   undefined = 상관없음(ANY) — poll.js/search.js가 이미 이 규약으로 동작한다.
 * @property {() => Promise<number>} askJitterSeconds
 *   poll.js의 고정 바닥값(1초) 위에 더할 지터(초). 0 이상.
 * @property {(line: string) => void} reportStatus
 *   진행 상황 로그 (폴링 대기 중, 좌석 발견 등) — 기존 log() 호출을 대체한다.
 * @property {(line: string) => void} reportError
 *   사람이 봐야 하는 에러/중단 사유 — 기존 logError() 호출을 대체한다.
 * @property {(controller: import('../core/poll').PollController) => void} [bindPollController]
 *   선택적. 폴링이 시작되는 시점에 flows/pollFlow.js가 살아있는 PollController 참조를 넘긴다 —
 *   구현(주로 GUI)은 "중지"/"다시 시작" 버튼 클릭 시 controller.pause()/resume()을 호출해서
 *   폴링 루프를 바깥에서 제어할 수 있다. readline 등 실시간 제어가 불가능한 어댑터는 이 메서드
 *   자체를 생략해도 된다 (호출부가 typeof 체크 후 있을 때만 호출함, 2026-11-10).
 */

module.exports = {};
