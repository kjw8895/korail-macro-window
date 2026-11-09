# KTX 취소표 감시·선점 도구 (Windows exe) — 개발 계획

- 문서 버전: 0.1
- 작성일: 2026-11-09
- 기반 문서: [SPEC.md](./SPEC.md), [korail-macro/PLAN.md](../korail-macro/PLAN.md)(원 프로젝트 — 같은 패턴을 따라간다)

이 문서는 원 프로젝트(`korail-macro/PLAN.md`)와 같은 방식으로 쓴다: 각 Phase를 시작하기 전엔 계획만, 끝나면 **실측 결과**로 업데이트한다. 추측이나 "될 것이다"는 적지 않는다 — 돌려보고 확인한 것만 ✅로 표시한다.

---

## Phase 0 — 패키징 검증 스파이크 (go/no-go) — 시작 전

SPEC.md 5절 참고. `scripts/spike/electron-chrome-launch.js`를 Electron + electron-builder로 패키징해서 실제 `windows-latest` GitHub Actions 러너에서 돌려본다.

체크리스트:
- [ ] 최소 Electron 앱(메인 프로세스에서 스파이크 스크립트만 실행) 작성
- [ ] `build/electron-builder.yml` 작성, `asarUnpack`에 `rebrowser-playwright-core` 포함
- [ ] `.github/workflows/build-windows.yml` 최소 버전(체크아웃→빌드→아티팩트 업로드만) 작성
- [ ] CI에서 빌드된 exe를 같은 러너에서 1회 실행
- [ ] `driver/` 경로 참조 에러 없음 확인
- [ ] `channel:'chrome'`으로 실제 Chrome 구동 확인
- [ ] `korail.com/ticket/main` 로드 시 `CODE:-8003`/`CODE:-4003` 없음 확인

**게이트: 이 체크리스트가 전부 통과하기 전까지 Phase 1로 넘어가지 않는다.**

---

## Phase 1 — core/ 포팅 — 시작 전

`korail-macro/src/`의 UI-무관 모듈을 `core/`로 포팅한다: `config.js`, `browser.js`, `selectors.js`, `login.js`, `search.js`, `poll.js`, `reserve.js`, `logger.js`(경로를 `app.getPath('userData')` 기준으로 재작성), `notify/desktop.js`(기존 `notify.js` 그대로).

포팅이지 재작성이 아니다 — 로직을 바꾸지 않는다. 바뀌는 건 로그/자격증명 저장 경로뿐 (SPEC.md 7절).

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
