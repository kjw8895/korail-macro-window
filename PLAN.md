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

## Phase 2 — flows/ 리팩터링 (UIAdapter 도입) ✅ 완료 (2026-11-09)

`searchFlow.js`/`pollFlow.js`에서 `ask()`/`log()`/`console` 호출을 전부 제거하고 `UIAdapter` 파라미터로 받게 고쳤다 (SPEC.md 4절의 인터페이스). 오케스트레이션 로직 자체(좌석 매칭, 에러 분기, 배너 포맷)는 원본과 동일 — 입력/출력 호출부만 `adapter.*`로 치환.

**신규/변경:**
- `ui/adapter.js` — `UIAdapter` 계약을 JSDoc typedef로 문서화 (구현 없음)
- `ui/readline-prompt.js` — `korail-macro/src/prompt.js` 그대로 포팅 (readline 공유 인터페이스)
- `ui/cli-adapter.js` — `UIAdapter`의 readline 구현. `formatTrain`, 날짜/시간 파싱·검증 로직을 원본 `searchFlow.js`/`pollFlow.js`에서 그대로 옮겨옴
- `flows/searchFlow.js`, `flows/pollFlow.js` — `adapter` 파라미터를 받도록 리팩터링. `notifyUrgent`는 UIAdapter에 안 넣음(UI별로 달라질 게 없는 OS 레벨 알림이라 SPEC.md 설계 그대로 core/notify 직접 사용)
- `scripts/dev-cli.js` — core/+flows/+ui/cli-adapter를 묶은 터미널 디버깅용 진입점 (`npm run dev-cli`). Phase 3에서 `main.js`가 Electron 어댑터로 교체된 뒤에도 유지.

**검증 결과** (로그인 없이, 모의 adapter로 readline을 거치지 않고 직접 테스트 — CLAUDE.md의 "자동화 테스트는 readline 안 거치고 함수 직접 호출" 패턴 그대로):
- `scripts/flow-smoke-test.js`: `runInteractiveSearch`가 실제 사이트에서 10건 조회 → 선택 → `adapter.reportStatus` 호출까지 전부 정상 (`npm run`에 등록 안 함, 일회성이었지만 재사용 가능하게 남겨둠)
- `scripts/pollflow-smoke-test.js`: 매진 열차로 `runPollFlow` 실행 — 폴링이 렌더링시간+지터 간격(약 2초)으로 4회 정상 반복, `adapter.reportStatus`/`reportError` 둘 다 올바른 시점에 호출됨 (브라우저 강제 종료 시 에러도 adapter로 제대로 전달됨 — 에러 경로까지 확인)
- `reserveSeat()`(로그인 필요)까지는 의도적으로 안 감 — core/reserve.js 자체는 Phase 1에서 import만 확인했고 Phase 4(원본 프로젝트 기준)에서 이미 실좌석으로 검증됐던 로직을 그대로 옮긴 것이라 재검증 범위에서 제외

아직 안 한 것: 실제 로그인 + 예매까지 가는 end-to-end는 Phase 3(Electron 어댑터 완성) 이후, 실사용 UI가 준비됐을 때 한 번에 검증.

---

## Phase 3 — Electron 어댑터 ✅ 완료 (2026-11-09)

`ui/electron/`에 main process + renderer(입력 폼) + IPC로 `UIAdapter`를 구현했다. `main.js`를 Phase 0 전용 스파이크 부트스트랩에서 실제 앱(core/+flows/+이 어댑터 조립)으로 교체.

**신규 파일:**
- `ui/electron/adapter.js` — `UIAdapter` 구현. flows/가 호출하면(예: `askRoute()`) `win.webContents.send`로 renderer에 "질문"을 보내고 `ipcMain.once`로 응답을 기다린다. flows/의 각 adapter 호출은 순차적으로 await되므로 채널당 `once` 리스너 하나로 충분함 (동시에 두 질문이 겹치지 않음).
- `ui/electron/preload.js` — `contextIsolation:true` 환경에서 renderer가 쓸 최소 API(`window.korailAPI`)를 `contextBridge`로 노출. renderer는 electron/node를 직접 못 건드림.
- `ui/electron/renderer/index.html`, `renderer/app.js` — 입력 폼(출발/도착/날짜/기준시각), 열차 목록+선택, 좌석종류, 지터, 진행상황 로그를 보여주는 단일 페이지.
- `main.js` 전면 교체 — `BrowserWindow` 생성 → renderer 로드 → `core/login` → `flows/searchFlow` → `flows/pollFlow` 순서로 실행 (korail-macro/src/index.js, 포팅 당시의 scripts/dev-cli.js와 동일한 순서, UI만 Electron adapter로 교체).

**검증 (로그인 없이, mac 로컬 Electron 환경 — 실제 버튼 클릭/실제 IPC 사용, 일회성 스크립트지만 재사용 가능하게 남겨둠):**
- `scripts/electron-adapter-smoke-test.js`: `askRoute`/`presentResults`/`askTrainChoice`/`askSeatPreference`/`askJitterSeconds`/`reportStatus`/`reportError` 7개 전부 IPC 왕복 확인. 렌더러의 실제 버튼을 `executeJavaScript`로 클릭해서 검증(모의 응답이 아니라 진짜 DOM 이벤트 → preload 브릿지 → ipcRenderer.send 경로).
- `scripts/electron-full-flow-smoke-test.js`: `flows/searchFlow.js` + 실제 Electron adapter + 실제 renderer를 전부 묶어서 **실사이트**(`korail.com`)까지 검증 — 렌더러 로그 영역에 "선택됨: KTX 145 ..."가 정상 표시됨.
- **버그 발견/수정**: 테스트 스크립트에서 `executeJavaScript`로 `ipcRenderer.on(...)`의 반환값(직렬화 불가능한 네이티브 객체)을 그대로 리턴하면 "An object could not be cloned." 에러가 남 — `executeJavaScript`로 실행하는 스크립트는 항상 직렬화 가능한 값(또는 `undefined`)으로 끝나야 함. **프로덕션 코드(`ui/electron/*`) 버그 아님**, 테스트 하네스에서만 발생하는 함정이라 기록만 해둠.

아직 안 한 것: 로그인 포함 전체 end-to-end(검색→폴링→선점)는 Electron 환경에서 아직 재검증 안 함 — Phase 2에서 이미 flows/pollFlow.js 로직 자체는 검증됐고 Phase 3는 어댑터 배선만 새로 확인했으므로 낮은 리스크로 판단. electron-builder로 패키징한 뒤 Windows CI에서의 재검증도 아직 안 함 (Phase 0에서 최소 스파이크로만 패키징 자체는 확인됨) — 실사용 전에 한 번은 묶어서 돌려볼 것.

---

## Phase 4 — GitHub Actions 릴리스 워크플로 ✅ 완료 (2026-11-09)

SPEC.md 6절의 워크플로를 완성형으로 작성했다: `.github/workflows/build-windows.yml` — `workflow_dispatch` + `v*.*.*` 태그 push 트리거, NSIS 설치파일 빌드 → 산출물 검증 → 모든 실행에 아티팩트 업로드 → 태그 push일 때만 `gh release create`로 GitHub Release에 첨부.

**버그 발견/수정 (실제 CI에서 겪음):** 첫 실행이 빌드 마지막 단계에서 실패했다 — electron-builder가 CI 환경을 감지하면 **자체 퍼블리시 기능을 암묵적으로 켜는데**(v27에서 사라질 예정인 레거시 동작), 릴리스 첨부는 별도 `gh release create` 스텝에서 직접 하고 있어서 electron-builder 쪽엔 `GH_TOKEN`을 안 줬더니 "GitHub Personal Access Token is not set"으로 빌드 자체가 실패했다. `--publish never`를 추가해서 electron-builder의 자체 퍼블리시를 끄는 것으로 해결 — `spike-validate.yml`에도 동일하게 예방 적용. **교훈: electron-builder를 CI에서 쓸 때 퍼블리시를 직접 관리할 거면 `--publish never`를 명시할 것, 아니면 CI 감지만으로 조용히 퍼블리시를 시도한다.**

**실측 검증 (저장소: [kjw8895/korail-macro-window](https://github.com/kjw8895/korail-macro-window)):**
- `workflow_dispatch` 1차 실행(run [42635001577](https://github.com/kjw8895/korail-macro-window/actions/runs/42635001577)) — 위 버그로 실패
- 수정 후 `workflow_dispatch` 재실행(run [42635582981](https://github.com/kjw8895/korail-macro-window/actions/runs/42635582981)) — 성공, NSIS 설치파일 117MB 생성, 아티팩트 업로드 확인, "Attach to GitHub Release" 스텝은 태그가 아니라서 조건대로 정상 스킵
- 실제 태그 `v0.1.0` push(run [42636038068](https://github.com/kjw8895/korail-macro-window/actions/runs/42636038068)) — 전체 그린, **Release 생성 및 exe 첨부까지 실제로 확인**: https://github.com/kjw8895/korail-macro-window/releases/tag/v0.1.0

아직 안 한 것: 이 v0.1.0은 파이프라인 검증용 — 앱 자체는 Phase 5(자격증명 UX) 전이라 실사용 가능한 빌드는 아님. 코드서명 없음(SPEC.md 8절에서 이미 범위 밖으로 결정) — 실행 시 SmartScreen 경고 뜨는 게 정상.

---

## Phase 5 — 최초 실행 UX ✅ 완료 (2026-11-09)

자격증명 입력 다이얼로그(최초 1회) + 저장, Chrome 미설치 감지 및 안내.

**`core/config.js` 전면 교체** (Phase 1의 `.env` 기반 포팅을 대체 — 더블클릭 실행하는 exe 사용자한테 ".env 파일 만드세요"는 말이 안 됨):
- `readSavedCredentials()` / `saveCredentials()` — `app.getPath('userData')/credentials.json`에 평문 JSON으로 저장 (SPEC.md 7절 — DPAPI 암호화는 나중 과제로 명시적으로 미룸). 파일 없거나 깨졌으면 `null` 반환 (throw 안 함 — Phase 1 때와 반대).
- dotenv 의존성 완전히 제거함 (더 이상 아무도 안 씀).

**자격증명 다이얼로그 (UIAdapter 계약 밖에 별도로 구현):**
- `ui/electron/adapter.js`에 `askCredentials(win)` 추가 — 검색/폴링과 무관한 1회성 설정 단계라 `UIAdapter` 인터페이스엔 일부러 안 넣음. 기존 `request()` 헬퍼를 모듈 스코프로 끌어올려 재사용.
- `ui/electron/preload.js`/`renderer/`에 `credentials-section`(아이디/비밀번호 입력) 추가.
- `main.js`: `readSavedCredentials()`로 먼저 확인 → 없으면 `askCredentials()`로 다이얼로그 띄움 → `saveCredentials()`로 저장 → 로그인 진행.
- `scripts/dev-cli.js`도 동일 패턴으로 맞춤 (readline으로 1회 물어봄 — cli-adapter는 디버깅용이라 비밀번호가 터미널에 그대로 보이는 건 감수).

**Chrome 미설치 감지** (`core/browser.js`):
- `launchBrowser()`를 try/catch로 감싸서 Playwright의 원시 에러(`Chromium distribution 'chrome' is not found...` — 번들 소스에서 정확한 포맷 확인함)를 잡아 `ChromeNotFoundError`로 변환, 설치 링크 포함한 친절한 메시지로 재throw. `main.js`/`scripts/dev-cli.js` 둘 다 이 에러를 구분해서 처리.
- 이 로직 자체는 Phase 1 규칙("core/는 포팅만, 재작성 아님")의 예외 — SPEC.md 7절이 애초에 "포팅 시 반드시 고칠 것"으로 명시한 항목이라 core/browser.js를 직접 수정함.

**검증 (실제 IPC+DOM, 로그인/실제 Chrome 미설치 상황 재현 없이):**
- `scripts/core-smoke-test.js`에 `config.js` 저장→로드 왕복 체크 추가, 통과 (파일 경로까지 실제로 씀)
- `scripts/credentials-flow-smoke-test.js`: `askCredentials()` 호출 → 렌더러에 `credentials-section` 표시 확인 → 실제 입력란 채우고 버튼 클릭 → 반환값 검증 → `saveCredentials`/`readSavedCredentials` 왕복까지 전부 통과
- `ChromeNotFoundError` 정규식(`/Chromium distribution '.*' is not found/i`)을 실제 Playwright 번들 소스(`node_modules/rebrowser-playwright-core/lib/coreBundle.js`)에서 찾은 정확한 에러 템플릿으로 매치 확인 — 실제로 Chrome을 지우고 재현하진 않음(이 개발 머신에 Chrome이 꼭 필요해서)

아직 안 한 것: 실제로 Chrome이 없는 Windows 머신에서 `ChromeNotFoundError` 경로 자체를 재현 검증한 적은 없음 — 정규식과 에러 템플릿 소스 확인으로 대체. DPAPI 암호화, 코드서명, 자동업데이트는 SPEC.md 8절에 따라 계속 범위 밖.

---

## 남은 리스크 (SPEC.md에서 가져옴, 실측 전까지 유효)

- `rebrowser-playwright-core`의 Electron 패키징 호환성 — Phase 0에서 검증 전까지 미확인
- headless 차단(`CODE:-4003`)이 Windows에서도 동일한지 — macOS에서만 확인됨, 재검증 필요
- 코드서명/자동업데이트/백신 오탐 — 의도적으로 범위 밖 (SPEC.md 8절)

---

## Phase 0.5 — rebrowser-playwright-core → patchright-core 교체 (2026-11-10)

`korail-macro`(CLI)를 실사용자가 실제 Windows 머신에서 돌려보니 조회 단계마다 `CODE:-8002`에 막힘 (전체 디버깅 기록은 `korail-macro/PLAN.md` 7절). `patchright-core` + `launchPersistentContext(viewport:null)`로 교체해서 해결됨 — 그 수정을 이 프로젝트의 `core/browser.js`에도 동일하게 반영했다.

**반영한 것:**
- `core/browser.js`: `patchright-core` + `launchPersistentContext` 패턴 (`ChromeNotFoundError` 로직은 유지)
- `package.json`: `rebrowser-playwright-core` → `patchright-core@1.64.3`
- `build/electron-builder.yml`: `asarUnpack` 대상을 `patchright-core`로 변경
- `scripts/core-smoke-test.js`로 모듈 로딩 회귀 없음 확인 (mac)

**아직 검증 안 됨 (중요):** Phase 0의 "Electron 패키징 + asarUnpack이 driver/ 폴더 참조를 깨지 않는지" 검증은 `rebrowser-playwright-core` 기준이었다. `patchright-core`로 바뀐 뒤 **Windows에서 패키징된 상태로 재검증한 적 없음**. `korail-macro`에서 통한 건 패키징 안 된 순수 Node CLI 기준이다 — Electron+ASAR 조합에서도 똑같이 통하는지는 별개로 확인해야 한다. 다음에 Windows 빌드를 테스트할 때 우선순위로 볼 것.

---

## Phase 0.6 — 로그인 폴백 + 재시작 메커니즘 (2026-11-10)

사용자가 실제 Windows 패키징 빌드로 테스트하다가 두 가지를 발견/요청함:
1. 이전 로그인 이력으로 인한 자동 로그인 상황에서 `login.js`의 세 판정 패턴(차단/성공/실패) 어디에도 안 걸려 "로그인 결과를 판별할 수 없습니다" 에러.
2. 에러가 나면 exe를 완전히 재실행하는 것 외에 재시도할 방법이 없음.

**반영한 것 (`korail-macro/src/login.js`와 동일한 수정을 `core/login.js`에도 적용):**
- `core/login.js`: 폼 제출 전 "이미 로그인됨" 조기 반환, 제출 후 세 패턴 모두 불일치 시 `/ticket/main` 재방문으로 재확인하는 폴백.
- `main.js`: `startCycle()`을 도입해 `did-finish-load`(최초)와 `ipcMain.on('app:retry', ...)`(이후) 양쪽에서 재사용. `runApp()`이 어떤 경로로 끝나든 `app:ended` IPC를 보내 렌더러가 재시도 버튼을 띄울 수 있게 함.
- `ui/electron/preload.js` / `ui/electron/renderer/{app.js,index.html}`: "처음부터 다시 시작" 버튼과 `onAppEnded`/`retryApp` 브릿지 추가.

**검증 방법과 결과:** `npx electron .`로 일부러 틀린 자격증명을 `app.getPath('userData')/credentials.json`에 심어서 로그인 실패 경로를 재현. `main.js`/`core/login.js`에 임시 `console.log` 계측을 넣어 각 단계가 실제로 실행되는지 추적한 뒤 제거함.
- 로그인 실패 → `adapter.reportError` → `app:ended` → 재시도 버튼 노출까지 로그로 확인.
- Electron을 `--remote-debugging-port`로 띄우고 `patchright-core`의 `chromium.connectOverCDP()`로 렌더러에 직접 붙어서 `#retry-button`을 클릭 → `startCycle()`이 재호출되어 새 브라우저로 두 번째 로그인 사이클이 정상적으로 다시 도는 것까지 확인함.

**중간에 "먹통(hang)"으로 오인했던 삽질:** 처음엔 `~/Library/Application Support/Electron/credentials.json`에 테스트 자격증명을 심었는데, 실제 `app.getPath('userData')`는 `package.json`의 `name`(`korail-macro-window`) 기준 폴더였다. 그래서 `readSavedCredentials()`가 `null`을 반환 → 앱이 정상적으로 자격증명 다이얼로그를 띄우고 렌더러 응답을 기다리는 중이었을 뿐인데, 콘솔 로그가 하나도 안 찍혀서 코드 버그처럼 보였다. 코드 문제가 아니었음 — `CLAUDE.md` 13번에 기록.

**아직 검증 안 된 것:** 로그인 **성공** 이후(검색/폴링/선점)까지 포함한 전체 end-to-end는 여전히 미검증. 사용자의 원래 "이미 로그인된 세션" 재현 테스트도 아직 못 해봄(간헐적 상황이라 의도적 재현이 어려움) — 다음에 같은 상황을 실사용 중 만나면 통과하는지 지켜봐야 함.

---

## Phase 0.7 — 실제 Windows 패키징 빌드 1차 테스트: 로그인 알림 팝업 + 자격증명 저장 제거 (2026-11-10)

Phase 0.6에서 만든 빌드(패키징+patchright-core+로그인 폴백+재시도 버튼)를 사용자가 실제 Windows에서 다운로드/압축해제/실행해서 처음 테스트함. 두 가지가 나왔다:

**1) "아이디 비번 입력 받지도 않고 로그인을 해버림" → 이전 테스트에서 저장된 `credentials.json`이 남아있어서 확인 없이 자동 로그인된 것.** 사용자가 이 동작 자체를 위험하다고 판단해서 **자격증명 저장 기능을 완전히 제거**하기로 결정 (SPEC.md 7절의 "최초 1회 입력 후 저장" 결정을 뒤집음):
- `core/config.js` 파일 자체를 삭제 (`readSavedCredentials`/`saveCredentials`/`credentialsFilePath`).
- `main.js`: `runApp()`이 매 사이클(최초 실행 + `app:retry` 재시도 포함) 무조건 `askCredentials(win)`을 호출 — 저장/재사용 없음.
- `scripts/dev-cli.js`: readline으로 매번 직접 입력받음 (저장 로직 제거).
- `scripts/core-smoke-test.js`에서 `config` 모듈 로드/저장 왕복 체크 제거, `scripts/credentials-flow-smoke-test.js`(저장 기능 전용 테스트)는 삭제.
- CDP로 직접 붙어서 `credentials-section.hidden === false`(다이얼로그가 항상 뜨는지) 확인함.

**2) 로그인 자체는 된 것으로 보이는데(사용자: "로그인 알림 푸시"가 왔음, 2FA 승인 대기가 아니라 단순 알림), 조회 전에 "로그인 결과를 판별할 수 없습니다" 에러가 또 뜸.** 사용자에게 에러 당시 브라우저 화면을 물어보니 **"팝업창"**이 떠 있었다고 함 — Phase 0.6에서 추가한 "메인 페이지 재확인" 폴백이 있어도, 로그인 직후 뜨는 별도 팝업(아마 "로그인 알림"류 공지/안내 팝업, `popupCloseButton`/`dontShowTodayCheckbox`와 같은 사이트 공용 팝업 컴포넌트로 추정)이 `document.body.innerText` 기반 판정을 방해했을 가능성이 높다고 결론. **수정:** `core/login.js`/`korail-macro/src/login.js` 둘 다 로그인 제출 후 `waitForTimeout(3000)` 다음, 판정 `page.evaluate` 전에 `closePopupIfPresent(page)`를 한 번 더 호출하도록 추가.

**검증 상태 (중요 — 아직 실사용 재검증 전):** 두 수정 모두 문법 확인 + `core-smoke-test.js` 통과 + CDP로 "자격증명 다이얼로그가 항상 뜨는지"까지만 직접 확인함. **실제 계정으로 로그인해서 그 팝업이 진짜로 저 지점에서 뜨는지, `closePopupIfPresent` 추가로 "판별 불가" 에러가 실제로 해결되는지는 아직 재현/검증 못 함** — `korail-macro`(원 프로젝트) CLAUDE.md 7번 규칙("로그인은 실제 계정에 푸시를 보낸다, 불필요한 반복 로그인 금지")때문에 임의로 반복 로그인 테스트를 하지 않음. 사용자가 다음 Windows 빌드로 재테스트해서 확인해줘야 한다.

**→ 이 절의 "팝업이 원인" 결론은 틀렸음. 실제 원인은 아래 Phase 0.8 참고.**

---

## Phase 0.8 — 진짜 원인 발견: 브라우저 창 크기 (2026-11-10)

Phase 0.7의 팝업 이론도 틀렸다. 사용자가 구글 비밀번호 저장 알림(Chrome 네이티브 UI)이 뜬 상태에서도 같은 에러가 난다고 해서 그것도 아니라고 확인했고, 직접 재현 조건을 좁혀서 찾아냄: **브라우저 창을 작게 하면 에러가 나고, 크게 하면 안 난다.**

**원인:** `core/browser.js`가 `viewport: null`로만 띄우고 창 크기를 전혀 지정 안 해서, Chrome이 그 머신에서 기본으로 잡는 창 크기가 작으면 코레일 사이트가 반응형(모바일형) 레이아웃으로 전환됨. 이때 헤더의 "로그아웃" 마커가 접힌 메뉴 안으로 숨어서 `document.body.innerText`에 안 걸림 — `core/login.js`의 성공/실패/차단 판정과 Phase 0.6에서 추가한 재확인 폴백까지 전부 같은 마커에 의존하므로 다 같이 실패해서 "판별 불가" 에러로 빠진 것. 지난 두 번의 "팝업" 보고(사이트 팝업, Chrome 비밀번호 저장 알림)는 모두 창 크기와 무관한 우연의 일치였던 것으로 보임.

**수정:** `launchPersistentContext` 옵션에 `args: ['--window-size=1280,900']` 추가. `viewport: null`(Patchright 권장, 유지)과는 별개 — `viewport` 옵션은 CDP로 뷰포트만 따로 지정해서 실제 창 크기와 어긋나게 만드는 것(탐지 신호 가능성 있어 금지), `--window-size`는 네이티브 창 크기 자체를 키우는 것이라 Patchright 권고와 충돌하지 않는다. `korail-macro/src/browser.js`에도 동일하게 반영.

**검증:** mac에서 `launchBrowser()` 호출 후 `window.innerWidth/innerHeight`가 1280x757(900에서 Chrome 자체 UI 높이 제외)로 뜨는 것 확인, 로그인 페이지(`#id` 입력창)도 정상 렌더링되는 것까지 확인. 실제 로그인 성공 후 "로그아웃" 마커가 이 크기에서 보이는지는 (규칙 7번 때문에) 직접 로그인해서 확인 안 함 — 사용자가 다음 Windows 빌드로 최종 확인해줘야 한다.

---

## Phase 0.9 — NSIS 설치파일이 oneClick이라 실행파일을 못 찾는 문제 (2026-11-10)

사용자가 setup.exe로 설치했는데 "설치 끝나니깐 실행이 됐다" — 설치 과정에서 경로를 묻는 화면 없이 바로 끝나고 앱이 자동 실행됨. 이건 electron-builder NSIS 타겟의 기본값(`oneClick: true`) 동작이다 — 설치 경로를 안 보여주고 `%LOCALAPPDATA%\Programs\korail-macro-window\`에 조용히 설치한 뒤 바로 실행만 시킨다. 사용자는 실행파일을 직접 볼 수 있는 디렉토리를 원함.

**수정:** `build/electron-builder.yml`에 `nsis: { oneClick: false, allowToChangeInstallationDirectory: true }` 추가 — 이제 설치 마법사가 뜨고, 설치 경로를 확인/변경할 수 있고, 그 경로에 실행파일이 보인다.

**검증 상태:** YAML 파싱만 확인함 (`js-yaml`로 구조 확인). 실제 Windows에서 이 설정으로 빌드한 설치파일이 마법사 화면을 제대로 띄우는지는 다음 CI 빌드 + 사용자 재테스트로 확인해야 함.

---

## Phase 0.10 — Phase 0.8의 --window-size가 CODE:-8002를 재유발 (2026-11-10)

이 빌드로 사용자가 조회했는데 다시 `CODE:-8002`("개발자도구 켠 것처럼" 차단)에 막힘. CLI(`korail-macro`)도 재테스트했는데 **동일하게 재현됨** — Electron 패키징 문제가 아니라 양쪽이 공유하는 `browser.js`/`core/browser.js` 코드 자체의 문제라는 뜻.

patchright-core로 교체한 뒤(이 문서 Phase 0.5) -8002가 해결됐다고 확인했었고, 그 뒤 바뀐 건 Phase 0.8의 `args: ['--window-size=1280,900']` 추가뿐이었다. 이게 범인으로 결론.

**결론/교훈:** Patchright는 "headless/고정 viewport/커스텀 args를 건드리지 말라"고 명시적으로 권고하는데, 단순히 창 크기만 지정하는 것처럼 보이는 플래그 하나를 추가한 것만으로도 "사람처럼 보이는" launch 지문이 깨져서 탐지에 다시 걸렸다. **"이 정도는 괜찮겠지"로 Patchright의 권고를 부분적으로 어기지 말 것** — 전부 아니면 전무로 취급해야 한다.

**수정:** `core/browser.js`에서 `args: ['--window-size=1280,900']` 제거, `launchPersistentContext` 옵션을 Phase 0.5 상태(`channel:'chrome', headless:false, viewport:null`만)로 완전히 되돌림. `korail-macro/src/browser.js`도 동일하게 되돌림.

**검증:** 문법 확인 + mac에서 로그인 페이지 정상 렌더링까지 확인. 실제 Windows에서 되돌린 뒤 -8002가 다시 안 뜨는지는 사용자가 확인해줘야 함.

**아직 미해결로 남은 것:** Phase 0.8이 풀려던 원래 문제(작은 창 → 반응형 레이아웃 → 로그인 "로그아웃" 마커가 숨어서 판별 불가)는 되돌림으로 인해 다시 살아있다. window-size로 풀면 안 되니, 다른 방법이 필요하다 — 예를 들어 `document.body.innerText`(렌더링/가시성에 의존) 대신 CSS 가시성과 무관한 다른 신호(쿠키, URL, `textContent` 등)로 로그인 여부를 판별하는 방향을 다음에 검토할 것. 사용자에게는 일단 "창을 너무 작게 줄이지 말아달라"는 수동 가이드로 임시 대응 중.

**→ 이 절의 "window-size가 -8002 범인" 결론은 Phase 0.11 발견으로 볼 때 틀렸을 수 있다 — 아래 참고.**

---

## Phase 0.11 — 진짜 발견: CODE:-NNNN "안내 메시지" 팝업은 닫을 수 있는 경고창이다 (2026-11-10)

`korail-macro`(CLI)에서 `browser.js`를 patchright-core 전환 시점으로 완전히 되돌렸는데도(10절) `CODE:-8002`가 똑같이 재현됨. 남은 유일한 차이(`login.js`의 추가 로직)까지 포함해서 전체를 되돌려 재테스트해도 여전히 재현 — "코드 쪽엔 더 손볼 게 없다"는 결론까지 갔었다.

그런데 사용자가 직접 화면에서 "안내 메시지" 팝업(CODE:-8002, "확인" 버튼 하나)이 뜬 순간 **직접 "확인"을 빠르게 눌러보니 — 그 밑에 있던 실제 조회 결과가 정상적으로 떴다.**

**이게 뜻하는 바:** 이 팝업은 서버가 요청을 거부한 "진짜 차단"이 아니라, 클라이언트 쪽에서 띄우는 경고/인터럽트성 모달이었다. `core/search.js`/`core/login.js`는 지금까지 이 텍스트(`blockedTextPattern`)가 보이면 **바로 포기하고 에러를 던졌다** — 팝업을 닫아볼 생각을 한 번도 안 했다. patchright-core 전환도, window-size 되돌림도 실제로는 이 문제의 직접적인 해결책이 아니었을 수 있다.

**수정 (korail-macro CLI에서 먼저 확정, 이 프로젝트에 동일 반영):**
- `core/browser.js`에 `closeBlockedDialogIfPresent(page)` 추가 — `selectors.blockedDialogConfirmButton`(`button:has-text("확인")`)이 보이면 클릭.
- `core/search.js`의 `submitSearch()`: `blocked` 감지 시 바로 throw하지 않고, 먼저 닫아본 뒤 1.5초 기다리고 재확인. 그래도 blocked면 그제서야 에러.
- `core/login.js`의 `state.blocked` 분기도 동일한 패턴 적용(아직 로그인 단계에서 이 팝업이 실제로 뜨는 걸 확인한 적은 없지만, 일관성 있게 방어 — `checkLoginState()` 헬퍼로 state 평가 로직을 묶어서 재사용).

**검증:** 문법 확인 + `core-smoke-test.js` 통과(모든 core/ 모듈 정상 로드, `closeBlockedDialogIfPresent` export 확인). `korail-macro` CLI에서는 실제 Windows에서 -8002가 뜨고 자동으로 닫힌 뒤 결과가 정상적으로 나오는 것까지 사용자가 확인함. **이 프로젝트(Electron 패키징 상태)에서는 아직 Windows 재검증 전** — 다음 빌드로 확인 필요.

**window-size에 대한 재평가:** Phase 0.10에서 `--window-size`를 범인으로 지목하고 되돌렸는데, 이번 발견으로 보면 그게 틀린 결론이었을 가능성이 있다. 그렇다고 바로 재도입하지는 않는다 — Patchright 공식 권고를 어기는 변경이라는 사실은 변함없고, 확실한 증거 없이 다시 넣을 이유가 없다. 작은 창 문제는 여전히 별도로 미해결 상태다.

---

## Phase 0.12 — 폴링 중지/재시작, 브라우저 종료 예외처리, 사용 안내문 추가 (2026-11-10)

사용자가 Phase 0.11 빌드 테스트 중 추가로 요청한 세 가지:

1. **폴링 "중지"/"다시 시작" 버튼.** `core/poll.js`에 `PollController`(`pause()`/`resume()`/`paused` getter) 추가 — `pollUntilAvailable`이 매 사이클 시작 전에 `controller.paused`를 폴링(500ms 간격)해서, true면 `page.reload()`를 멈추고 대기만 한다. `flows/pollFlow.js`가 폴링 시작 시 새 컨트롤러를 만들어 `adapter.bindPollController`(있으면)로 넘긴다. `ui/electron/adapter.js`는 `ipcMain.on('poll:pause'/'poll:resume', ...)`로 연결하되, 사이클(재시도)마다 새로 바인딩되니 `removeAllListeners`로 이전 리스너를 먼저 지운다. 렌더러에 `#poll-control-section`(중지/다시 시작 버튼) 추가, 지터 제출 시 보이고 `app:ended` 시 숨김.
   - 검증: 실제 로그인 없이 `core/search.js`를 모킹한 mock page로 `pollUntilAvailable`을 직접 돌려서 — pause 중엔 `page.reload()`가 전혀 안 불리고, resume 후 정상적으로 이어서 좌석을 찾는 것까지 확인. CDP로 렌더러의 `#poll-control-section`/`#poll-pause-button`/`#poll-resume-button` DOM이 올바른 초기 상태로 존재하는 것도 확인.
2. **브라우저 종료 예외처리.** `core/browser.js`에 `isBrowserClosedError(err)` 추가(Playwright의 "Target closed"류 메시지 패턴 매칭). 사용자가 매크로용 Chrome 창을 직접 닫으면 어느 단계(로그인/조회/폴링/예매)에서든 이 패턴의 에러가 날 수 있어서, `main.js`(login/search 단계)와 `flows/pollFlow.js`(poll/reserve 단계) catch 블록 맨 앞에 이 체크를 넣어 "브라우저 창이 닫혀서 중단되었습니다"라는 친절한 메시지로 바꿈.
   - 검증: 문법 확인 + `core-smoke-test.js` 통과만. 실제로 폴링 도중 Chrome 창을 직접 닫아서 이 메시지가 뜨는지는 아직 실사용 검증 전.
3. **사용 안내문.** 렌더러 상단에 항상 보이는 `#notice-section` 추가 — "① 브라우저 창을 충분히 키울 것(창이 작으면 로그인 판정 실패 가능, Phase 0.10 이후 코드로 못 고치는 상태라 수동 안내로 대응), ② 브라우저 창을 직접 조작하지 말 것". CDP로 렌더링된 텍스트까지 확인.

**아직 검증 안 된 것:** 세 기능 다 실제 Windows 패키징 빌드 + 실제 로그인/폴링 상황에서는 아직 안 돌려봄 — 다음 빌드로 사용자가 직접 확인해야 함.

---

## Phase 0.13 — "열차 조회로 돌아가기" 버튼 (2026-11-10)

Phase 0.12의 중지/다시 시작에 이어서, 폴링 중인 열차를 포기하고 **같은 로그인 세션으로** 다시 검색부터 하고 싶다는 요청.

**구현:**
- `core/poll.js`의 `PollController`에 `cancel()`/`cancelled` 추가. 루프는 사이클 시작 시 + 일시정지 대기 중에도 `controller.cancelled`를 확인해서, 켜지면 에러 없이 `{ cancelled: true }`를 즉시 반환한다(일시정지 중에 눌러도 바로 반응해야 해서 pause 대기 루프 안에서도 체크).
- `flows/pollFlow.js`: `result.cancelled`를 받으면 예매 시도 없이 그대로 `{ cancelled: true }`를 올려보냄.
- `main.js`: 기존엔 "검색 한 번 → 폴링 한 번"으로 끝나는 선형 흐름이었는데, 이제 `for (;;) { selected = await runInteractiveSearch(...); result = await runPollFlow(...); if (result.cancelled) continue; ...; break; }` 루프로 바꿔서, cancel되면 **같은 `page`(로그인 유지)로 `runInteractiveSearch`를 다시 호출**한다.
- `ui/electron/adapter.js`의 `bindPollController`에 `poll:back-to-search` 리스너 추가(다른 두 개와 함께 매 사이클 `removeAllListeners`로 정리).
- 렌더러에 "열차 조회로 돌아가기" 버튼(`#poll-back-button`) 추가 — 중지/다시 시작과 달리 일시정지 여부와 무관하게 항상 눌림 가능.

**검증:** mock page로 `pollUntilAvailable`을 직접 돌려서 (1) `cancel()` 호출 시 `{cancelled:true}`로 바로 반환되는지, (2) **일시정지된 상태에서 `cancel()`을 호출해도 데드락 없이 즉시 반환되는지** 둘 다 확인함. CDP로 렌더러에 `#poll-back-button`이 올바른 텍스트로 존재하는 것도 확인.

**아직 검증 안 된 것:** 실제 로그인 세션에서 폴링 중 이 버튼을 눌렀을 때 정말 검색 화면(`route-form`)으로 돌아가서 재검색이 되는지는 실사용 전. 특히 `runInteractiveSearch`가 내부적으로 `page.goto('.../ticket/main')`부터 다시 하므로, 폴링 중이던 page 상태(폴링 대상 열차 조회 결과 화면)에서 벗어나는 전환 자체는 기존 코드 경로 그대로라 위험은 낮다고 보지만, 실측 전까진 가정이다.

---

## Phase 0.14 — "앱 종료" 버튼 (2026-11-10)

제목 옆에 "앱 종료" 버튼 추가 — `ipcMain.on('app:quit', () => app.quit())`. 창 X 버튼으로 닫는 것과 동작이 완전히 같다(별도 정리 로직 안 만들고 기존 'closed' 이벤트 경로를 그대로 탄다).

**검증:** `npx electron --remote-debugging-port=...`로 띄운 뒤 CDP로 `#quit-button` 존재 확인 + 실제 클릭 → Electron 프로세스가 완전히 종료되는 것까지 확인함(`ps aux`에 더 이상 안 뜸).

---

## Phase 0.15 — NetFunnel 대기열 처리를 core/login.js뿐 아니라 core/search.js/core/poll.js에도 확장 (2026-11-10)

`korail-macro`(CLI)에서 먼저 확정된 수정(이 문서와 짝인 `korail-macro/PLAN.md` 12절 참고)을 그대로 반영. 사용자 질문: "코레일 열차 조회 시 동시접속자가 많으면 대기상태에 걸리는데 이 부분 고려가 됐어?" — 확인해보니 `waitForNetfunnelIfPresent()`가 `core/login.js`에만 있었다. `networkidle`은 대기열 페이지 자체의 초기 로드만 기다리는 것이라 실제 대기 시간(몇 분~몇십 분)은 전혀 커버하지 못함.

**수정:**
- `waitForNetfunnelIfPresent()`를 `core/login.js`에서 `core/browser.js`로 옮겨서 공용 함수로 만듦.
- `core/search.js`의 `submitSearch()`: 조회 버튼 클릭 후, 차단 판정 전에 호출.
- `core/poll.js`의 `checkBlockedOrExpired()`: 매 `page.reload()` 직후 호출.
- `core/reserve.js`: "예매" 버튼 클릭 후 URL 판정 전에 `closeBlockedDialogIfPresent()` 추가 — Phase 0.11에서 login.js/search.js에만 들어가고 poll.js/reserve.js엔 빠져 있던 걸 이번에 같이 발견해서 메움(찾은 좌석을 홀드하는 가장 중요한 단계라 특히 중요).

**검증:** 문법 확인 + `core-smoke-test.js` 통과(모든 core/ 모듈 정상 로드, `waitForNetfunnelIfPresent` export 확인). 실제 대기열이 뜬 상황 자체는 여전히 미검증 — 다음 혼잡 시간대(명절 등)에 실사용하면서 확인해야 함.

---

## Phase 0.16 — 작은 창에서 로그인 판정이 깨지는 문제 수정 (2026-12-24)

Phase 0.8/0.10에서 미해결로 남겨둔 문제.

**원인:** 코레일 CSS의 `@media (max-width: 1024px) { .header_top { display: none } }`. 로그인 판정이 `document.body.innerText`에서 "로그아웃"을 찾았는데 `innerText`는 숨겨진 글자를 제외한다. 폭 1400/900/500에서 헤더를 비교해 요소는 항상 DOM에 있고 보이지만 않는다는 것을 확인했다(비로그인 상태의 `a.btnGoLogin` 기준). 로그인 상태의 `a.btnGoLogout`은 같은 자리에 렌더링된다는 것을 사이트 번들 코드에서 확인했다.

**수정:** `core/login.js`의 판정 세 곳을 모두 `a.btnGoLogout` 존재 여부로 변경. 브라우저 실행 옵션은 건드리지 않았다. `korail-macro`에도 동일 반영.

**검증:** `scripts/login-narrow-window-test.js`(모의 페이지). 폭 900에서 역/날짜 선택 창이 정상인 것도 확인.

**아직 검증 안 된 것:** (작은 창 실계정 로그인은 같은 날 사용자가 성공 확인) 작은 창에서의 조회 결과 목록과 예매 단계(테스트 조회가 CODE:-8003 안내창에 걸려 중단함).

---

## Phase 0.17 — 날짜 선택 단계에서 멈추는 문제 수정 (2026-12-24)

사용자가 Phase 0.16을 작은 창에서 테스트하던 중 발견. 창 크기와는 무관하다.

**원인 1:** 오늘 13시대에 "11시 이후"를 입력함. 사이트는 지난 시각을 비활성화하고 슬라이더 왼쪽 밖에 두므로 클릭이 30초 뒤 시간 초과로 끝났다. 화면 기본값이 0시라 오늘 날짜로는 쉽게 걸린다.
**원인 2 (조사 중 발견):** 화면 밖 달의 날짜는 전부 `aria-disabled="true"`인데, 코드가 이걸 "예매 오픈 전"으로 보고 걸러서 다음 달 날짜를 고를 수 없었다.

**수정:** `core/search.js`의 `setDateTime()` — 해당 달로 달력을 넘긴 뒤 날짜를 고르고, 지난 시각이면 고를 수 있는 가장 이른 시각을 골라 반환한다. `flows/searchFlow.js`가 시각이 바뀌면 화면에 알린다.

**검증:** `scripts/date-time-picker-test.js` (모의 페이지, 폭 500/900/1400 × 9가지). 실제 사이트에서 끝까지 조회하는 것은 사용자 확인 필요.
