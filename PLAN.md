# KTX 취소표 감시·선점 도구 (Windows exe) — 개발 계획

- 문서 버전: 0.1
- 작성일: 2026-11-09
- 기반 문서: [SPEC.md](./SPEC.md), [korail-macro/PLAN.md](../korail-macro/PLAN.md)(원 프로젝트 — 같은 패턴을 따라간다)

이 문서는 원 프로젝트(`korail-macro/PLAN.md`)와 같은 방식으로 쓴다: 각 Phase를 시작하기 전엔 계획만, 끝나면 **실측 결과**로 업데이트한다. 추측이나 "될 것이다"는 적지 않는다 — 돌려보고 확인한 것만 ✅로 표시한다.

---

## Phase 0 — 패키징 검증 스파이크 (go/no-go) ✅ 완료 (2026-11-09)

SPEC.md 5절 참고. `scripts/spike/electron-chrome-launch.js`를 Electron + electron-builder로 패키징해서 실제 `windows-latest` GitHub Actions 러너에서 돌려봤다.

체크리스트:
- [x] 최소 Electron 앱(메인 프로세스에서 스파이크 스크립트만 실행) 작성 — `main.js`
- [x] `build/electron-builder.yml` 작성, `asarUnpack`에 `rebrowser-playwright-core` 포함
- [x] `.github/workflows/spike-validate.yml` 작성 (체크아웃 → Chrome 보장 → `--dir` 패키징 → 실행)
- [x] CI에서 빌드된 exe를 같은 러너에서 1회 실행
- [x] `driver/` 경로 참조 에러 없음 확인
- [x] `channel:'chrome'`으로 실제 Chrome 구동 확인
- [x] `korail.com/ticket/main` 로드 시 `CODE:-8003`/`CODE:-4003` 없음 확인

**실측 결과** (저장소: [kjw8895/korail-macro-window](https://github.com/kjw8895/korail-macro-window), run [42630063515](https://github.com/kjw8895/korail-macro-window/actions/runs/42630063515)):

```
실행: D:\a\korail-macro-window\korail-macro-window\dist\win-unpacked\korail-macro-window.exe
[spike] 시작
[spike] 성공 — 차단 없이 페이지 로드됨
exit code: 0
```

약 19초 소요 (프로세스 시작 → Chrome 구동 → korail.com 로드 → 3초 대기 → 종료). `driver/` 경로 문제, 차단 없음 — **게이트 통과, core/ 포팅 시작 가능.**

**버그 발견/수정 기록:** 첫 실행(run [42629738062](https://github.com/kjw8895/korail-macro-window/actions/runs/42629738062))에서 워크플로 자체의 버그를 발견했다 — PowerShell `& $exe.FullName`은 Electron 같은 GUI 서브시스템 exe를 제대로 기다리지 않는다(콘솔 앱 기준으로 동작). 그 결과 Electron이 "[spike] 시작"도 찍기 전에 스크립트가 먼저 끝나버렸고, `$LASTEXITCODE`가 `$null`이라 `-ne 0` 비교가 참이 돼서 가짜 실패 어노테이션(exit code 값 없이)이 떴다 — 잡 자체는 초록불이었지만 실제로는 스파이크 결과를 확인하지 못한 상태였다. `Start-Process -Wait -PassThru`로 교체해서 해결 (`.github/workflows/spike-validate.yml`). **교훈: PowerShell에서 GUI(Win32) exe를 실행/대기할 땐 `&`가 아니라 항상 `Start-Process -Wait`를 쓸 것** — 나중에 실제 Electron 앱을 CI에서 구동할 때도 같은 함정이 반복될 수 있다.

**게이트 통과 — Phase 1로 진행 가능.**

---

## Phase 1 — core/ 포팅 ✅완료 (2026-11-09)

`korail-macro/src/`의 UI-무관 모듈을 `core/`로 포팅했다.

**그대로 복사 (로직 변경 없음):** `browser.js`, `selectors.js`, `login.js`, `search.js`, `poll.js`, `reserve.js`(— "결제하기" 미클릭 주석/불변식 그대로 유지됨, 확인함), `notify/desktop.js`(기존 `notify.js`).

**경로만 수정:**
- `config.js` — `.env` 조회 경로를 `process.cwd()` 암묵 의존 대신 `app.getPath('userData')/.env`로 명시. (검증값 요구 로직은 그대로, 여전히 없으면 throw — 다이얼로그 기반 수집은 Phase 5)
- `logger.js` — `LOG_DIR`을 `__dirname` 기준(ASAR 안에서 쓰기 불가) 대신 `app.getPath('userData')/logs`로 변경

**신규:** `notify/index.js` (desktop.js 재노출 — 나중 채널 추가용 자리), `scripts/core-smoke-test.js` (core/ 전체를 Electron 메인 프로세스에서 require해보는 회귀 체크 — Phase 0의 `scripts/spike/`와 달리 일회성 아니고 계속 유지).

**검증 결과** (`npx electron scripts/core-smoke-test.js`, 로컬 mac Electron 환경):
- 9개 모듈(`config`/`browser`/`selectors`/`login`/`search`/`poll`/`reserve`/`logger`/`notify`) 전부 import 에러 없이 로드됨
- `logger.js`가 실제로 `app.getPath('userData')/logs/*.log`에 파일을 씀 (경로 수정이 실제로 동작하는지까지 확인, 단순 구문 체크 아님)
- `config.js`가 `app.getPath('userData')/.env` 경로를 올바르게 구성함 (더미 env var로 테스트 — 실제 `.env` 파일 기반 로딩은 Phase 5에서 다이얼로그 흐름과 함께 검증)

아직 안 한 것: Windows CI에서의 재검증(지금은 mac에서만) — `app.getPath`는 OS 무관 API라 크게 걱정 안 하지만, Phase 3(Electron 앱 완성) 때 Windows CI로 한 번 더 돌려볼 것.

---

## Phase 2 — flows/ 리팩터링 (UIAdapter 도입) — 시작 전

`searchFlow.js`/`pollFlow.js`에서 `ask()`/`log()`/`console` 호출을 전부 제거하고 `UIAdapter` 파라미터로 받게 고친다 (SPEC.md 4절의 인터페이스). `ui/adapter.js`에 계약을 문서화하고, `ui/cli-adapter.js`(readline, 디버깅용)부터 구현해서 Electron 없이 `flows/`가 정상 동작하는지 먼저 확인한다.

---

## Phase 3 — Electron 어댑터 — 시작 전

`ui/electron/`에 main process + renderer(입력 폼) + IPC로 `UIAdapter`를 구현한다. `main.js`에서 `core/` + `flows/` + 이 어댑터를 조립.

---

## Phase 4 — GitHub Actions 릴리스 워크플로 — 시작 전

SPEC.md 6절의 워크플로를 완성형으로 작성: 태그 push 트리거, Release 첨부까지.

---

## Phase 5 — 최초 실행 UX — 시작 전

자격증명 입력 다이얼로그(최초 1회) + `%APPDATA%` 저장, Chrome 미설치 감지 및 안내.

---

## 남은 리스크 (SPEC.md에서 가져옴, 실측 전까지 유효)

- `rebrowser-playwright-core`의 Electron 패키징 호환성 — Phase 0에서 검증 전까지 미확인
- headless 차단(`CODE:-4003`)이 Windows에서도 동일한지 — macOS에서만 확인됨, 재검증 필요
- 코드서명/자동업데이트/백신 오탐 — 의도적으로 범위 밖 (SPEC.md 8절)
