# CLAUDE.md

이 저장소에서 작업할 때 참고하는 메모리 문서. 설계/의사결정 히스토리는 [SPEC.md](./SPEC.md)와 [PLAN.md](./PLAN.md)에 있다 — 여기는 "디버깅할 때 바로 알아야 할 것"만 압축했다. 원 프로젝트(macOS CLI)는 [`korail-macro`](../korail-macro) — 그쪽의 [CLAUDE.md](../korail-macro/CLAUDE.md)에 적힌 사이트 동작 관련 함정(셀렉터, 안티매크로 등)은 **여기서도 전부 유효**하다. 아래는 이 프로젝트(Windows exe/Electron)에서 새로 생긴 것만 적는다.

## 프로젝트 한줄 요약

`korail-macro`(macOS CLI)의 Windows exe 버전. Electron 앱, GitHub Actions(`windows-latest`)로 빌드해서 GitHub Release에 올린다. 저장소: https://github.com/kjw8895/korail-macro-window

## 실행

```bash
npm install
npm run spike      # Phase 0 스파이크 (scripts/spike/) — 지금은 main.js가 실제 앱이라 거의 안 씀
npm run smoke       # core/ 전체 import + 저장/로드 왕복 회귀 체크
npm run dev-cli      # core+flows+cli-adapter 묶은 터미널 디버깅 진입점 (readline)
npm start            # = electron . = main.js = 실제 앱(GUI)
npm run build:win   # electron-builder로 Windows 설치파일 로컬 빌드
```

자격증명은 `.env`도 아니고 **저장도 안 한다** (2026-11-10, 아래 함정 3번 참고) — 실행할 때마다(재시도 포함) GUI는 다이얼로그로, `dev-cli`는 readline으로 매번 새로 물어본다.

## 아키텍처

| 경로 | 역할 |
|---|---|
| `core/` | `korail-macro/src/`에서 포팅한 UI-무관 로직. `browser.js`만 Windows용으로 수정됨(아래 참고), 나머지(`selectors`/`login`/`search`/`poll`/`reserve`/`logger`/`notify`)는 로직 그대로. `config.js`(자격증명 저장/로드)는 2026-11-10에 통째로 제거함 |
| `flows/` | `searchFlow.js`/`pollFlow.js` — 오케스트레이션. `UIAdapter`(아래)에만 의존, `core/`나 특정 UI 기술을 모름 |
| `ui/adapter.js` | `UIAdapter` 계약(JSDoc typedef) — 구현 없음 |
| `ui/cli-adapter.js` + `ui/readline-prompt.js` | readline 기반 구현. **디버깅 폴백**, 실제 배포에 안 씀 |
| `ui/electron/` | 실제 쓰는 구현 — `adapter.js`(IPC 요청/응답), `preload.js`(contextBridge), `renderer/`(입력폼+목록+로그 단일 페이지) |
| `main.js` | 진입점. `BrowserWindow` 생성 → 자격증명 확인/수집 → `core/login` → `flows/searchFlow` → `flows/pollFlow` |
| `build/electron-builder.yml` | 패키징 설정. `asarUnpack`에 `patchright-core` 필수 |
| `.github/workflows/spike-validate.yml` | Phase 0 전용, `--dir` 빠른 패키징 검증 (수동 트리거) |
| `.github/workflows/build-windows.yml` | 실제 릴리스 — 태그(`v*.*.*`) push 시 NSIS 설치파일 빌드 + GitHub Release 첨부 |
| `scripts/*-smoke-test.js` | 전부 일회성 검증 스크립트지만 기록으로 남겨둠 (원 프로젝트의 `probe/`와 같은 역할) — 셀렉터/흐름이 또 깨지면 비슷한 걸 복사해서 수정하는 게 빠름 |

## 절대 하지 말 것 / 자주 헷갈리는 함정 (이 프로젝트에서 새로 생긴 것만 — 원 프로젝트 16개는 별개로 유효)

1. **`electron-builder` 빌드/패키징 명령엔 항상 `--publish never`를 붙일 것.** CI 환경을 감지하면 electron-builder가 암묵적으로 자체 퍼블리시를 켜는데, 릴리스 첨부는 `build-windows.yml`의 `gh release create` 스텝이 직접 하므로 충돌한다 — `GH_TOKEN` 없다고 빌드 자체가 실패한다 (실제로 겪음). `spike-validate.yml`에도 동일 적용돼 있음 — 새 워크플로/스크립트 만들 때 잊지 말 것.
2. **`webContents.executeJavaScript(...)`로 테스트 코드를 돌릴 땐 마지막 식이 직렬화 가능한 값(또는 `undefined`)으로 끝나야 한다.** `ipcRenderer.on(...)`의 반환값(네이티브 객체) 같은 걸 그대로 반환하면 "An object could not be cloned." 에러가 난다. 끝에 `;undefined;`를 붙이거나 명시적으로 값을 지정할 것. (프로덕션 `ui/electron/*` 코드 자체의 문제는 아님 — 테스트 하네스에서만 발생)
3. **자격증명은 저장하지 않는다 (`core/config.js` 자체를 2026-11-10에 삭제함, Phase 5 때 있던 걸 되돌린 것).** Phase 5 때는 최초 1회만 입력받고 `app.getPath('userData')/credentials.json`에 저장해서 이후 자동 재사용하는 방식이었는데, 사용자가 실사용 중 저장된 값이 남아있는 상태로 앱을 켜면 **아이디/비밀번호 확인 없이 그대로 로그인이 진행**되는 걸 지적함 — 이전에 테스트/사용했던 계정 정보가 그대로 쓰이는 게 위험하다고 판단해서 저장 기능 자체를 없앴다. `main.js`의 `runApp()`은 매 사이클(최초 실행 + 재시도 버튼 클릭 포함) `askCredentials(win)`을 무조건 호출한다. **이 결정을 저장+재사용 방식으로 되돌리지 말 것** — 사용자가 명시적으로 요청한 보안/확인 절차다.
4. **`core/browser.js`에 `ChromeNotFoundError`가 있다.** `channel:'chrome'`은 번들 브라우저가 없어서 최종 사용자 머신에 실제 Chrome이 없으면 Playwright가 원시 에러(`Chromium distribution 'chrome' is not found...`)를 던지는데, 이걸 친절한 메시지로 바꿔 재throw한다. 이건 **"core/는 포팅만, 재작성 아님"(원 프로젝트 CLAUDE.md 원칙)의 명시적 예외**다 — SPEC.md 7절이 Windows 포팅 때 고치라고 미리 정해둔 항목이라서 그렇다. 다른 core/ 파일을 함부로 로직 변경하지 말 것, `browser.js`(이 예외)와 `logger.js`(아래 7번, 경로만 다름)만 원 프로젝트와 다르다.
5. **`UIAdapter`(`ui/adapter.js`)는 7개 메서드(`askRoute`/`presentResults`/`askTrainChoice`/`askSeatPreference`/`askJitterSeconds`/`reportStatus`/`reportError`)만 계약한다.** `askCredentials`는 **의도적으로 여기 안 들어 있음** — 검색/폴링 흐름과 무관한 1회성 설정 단계라서 `ui/electron/adapter.js`에 별도 export로 뺐다(`main.js`가 로그인 전에 직접 호출). 새 "질문"을 추가할 때 이게 흐름 전체에서 매번 필요한 건지, 1회성 설정인지부터 판단할 것.
6. **main→renderer IPC는 `invoke`가 아니라 "send로 질문 + once로 응답 대기" 패턴이다** (`ui/electron/adapter.js`의 `request()` 헬퍼). `flows/`의 각 adapter 호출은 순차적으로 await되므로 채널당 `ipcMain.once` 하나로 충분 — 동시에 두 질문이 겹칠 일이 없다. 이 전제가 깨지는 방향으로(예: 병렬 호출) 바꾸려면 리스너 방식도 같이 바꿔야 한다(once → on + 상관관계 ID).
7. **`core/logger.js`는 `app.getPath('userData')` 기준 경로를 쓴다** — `__dirname`이나 `process.cwd()`를 다시 쓰면 안 됨. ASAR 패키지 안에서 그 경로들은 읽기 전용 가상 경로라 파일을 못 쓴다.
8. **headless 모드는 macOS에서만 차단 확인됐다 (`CODE:-4003`, 원 프로젝트).** Windows에서 재검증한 적 없음 — 그렇다고 임의로 `headless:true`로 바꾸지 말 것, 검증 전까진 원 프로젝트와 동일하게 `headless:false` 고정.
9. **Electron/electron-builder 버전은 정확히 고정돼 있다** (`package.json`에 `^` 없음 — `electron: "45.2.3"`, `electron-builder: "26.18.0"`, `patchright-core: "1.64.3"`). 임의로 올리지 말 것 — Phase 0에서 이 조합(단, 그때는 rebrowser-playwright-core 기준)으로 패키징 검증했고, 버전 올리면 재검증 필요.
10. **`core/browser.js`는 `rebrowser-playwright-core`가 아니라 `patchright-core`를 쓴다 (2026-11-10 교체).** `korail-macro`(CLI)를 실사용자가 실제 Windows 머신에서 돌려보니 `rebrowser-playwright-core`로는 조회 단계마다 `CODE:-8002`(사람이 수동으로 F12 눌러도 뜨는 것과 동일한 범용 탐지)에 막혔다 — mac에서는 재현 안 됨, Chrome 커맨드라인 41개 플래그 diff도 100% 동일, Chrome 정책도 무관함을 확인. `patchright-core` + `chromium.launchPersistentContext(userDataDir, {channel:'chrome', headless:false, viewport:null})` 패턴(Patchright 공식 권장, `chromium.launch()`+`newPage()` 아님)으로 바꾸니 해결됨 (`korail-macro/PLAN.md` 7절에 전체 디버깅 기록 있음). **이 프로젝트(Electron 패키징 상태)에서는 아직 Windows에서 재검증 안 함** — `korail-macro`(순수 Node CLI) 기준으로만 검증됐다. electron-builder로 패키징한 뒤에도 `patchright-core`의 `driver/` 폴더 참조가 정상 동작하는지(Phase 0가 `rebrowser-playwright-core` 기준으로만 확인했던 것과 같은 종류의 리스크)는 미확인 — Windows 빌드로 실제 돌려볼 때 우선순위로 확인할 것.

11. **`core/login.js`는 `korail-macro/src/login.js`와 동일하게 "이미 로그인됨" 조기 반환 + 판별 불가 시 메인 페이지 재확인 폴백을 가진다 (2026-11-10 추가).** 사용자가 이전 로그인 이력으로 인한 자동 로그인 상황에서 "로그인 결과를 판별할 수 없습니다" 에러를 겪은 것에 대응 — 두 프로젝트의 `login.js`는 지금도 거의 100% 동일한 코드이므로, 한쪽을 고치면 반드시 다른 쪽도 반영할 것.
12. **에러로 한 사이클이 끝나도 exe/앱을 재실행할 필요 없이 같은 창에서 재시도할 수 있다.** `main.js`가 `startCycle()`을 `did-finish-load`(최초 1회)와 `ipcMain.on('app:retry', ...)`(이후 반복) 양쪽에서 재사용한다. `runApp()`이 성공/실패/취소 어느 경로로 끝나든 `win.webContents.send('app:ended')`가 항상 나가고, 렌더러가 그걸 받아서 "처음부터 다시 시작" 버튼(`#retry-button`)을 보여준다. 이 흐름을 깨는 방향(예: 에러 시 `app.quit()` 호출)으로 되돌리지 말 것 — 사용자가 명시적으로 "에러 이후 다시 시작할 경로가 없다"고 지적해서 고친 것.
13. **`npx electron .`로 개발 모드 테스트할 때 `app.getPath('userData')`는 `~/Library/Application Support/<package.json의 name>/`다 — `~/Library/Application Support/Electron/`이 아니다.** (`package.json`의 `name`이 `korail-macro-window`라서 그 이름의 폴더를 쓴다.) 콘솔에 아무 로그도 안 찍히고 멈춰 보이면, 먼저 이게 코드 버그가 아니라 GUI가 사용자 입력(자격증명 다이얼로그, IPC `request()` 응답 대기)을 기다리는 정상 상태인지부터 확인할 것 — 실제로 한 번 "먹통(hang)"으로 오인한 적 있다(`PLAN.md` Phase 0.6).
14. **`core/login.js`는 로그인 폼 제출 직후(판정 전) `closePopupIfPresent(page)`를 한 번 더 호출한다 (2026-11-10 추가).** 로그인 성공 직후 팝업이 뜰 가능성에 대한 방어 코드로 남겨두지만, **"로그인 결과를 판별할 수 없습니다"의 실제 원인은 이게 아니었다** — 아래 15번 참고.
15. **`core/browser.js`에 `args: ['--window-size=...']` 같은 커스텀 Chrome launch 인자를 추가하지 말 것 — 실제로 안티매크로 차단(`CODE:-8002`)을 다시 유발한다 (2026-11-10 실측, PLAN.md Phase 0.10).** 한때 "창이 작으면 반응형 레이아웃 때문에 로그인 판정이 깨진다"는 문제(Phase 0.8) 때문에 `--window-size=1280,900`를 추가했었는데, 사용자가 CLI(`korail-macro`)에서도 조회 단계가 다시 `CODE:-8002`로 막히는 걸 확인 → 둘 다 되돌림. Patchright는 자기가 관리하는 launch 옵션(헤드리스/뷰포트/인자)에 손대지 말라고 명시적으로 권고하는데, 이번 건이 그 권고를 실제로 위반하면 무슨 일이 생기는지 실측으로 확인한 사례다. 작은 창에서 로그인 판정이 깨지던 문제는 창 크기가 아니라 판정 방식을 바꿔서 고쳤다 — 25번 참고.

16. **`build/electron-builder.yml`의 NSIS 설치파일은 `oneClick: false`다 (2026-11-10 추가).** 기본값(oneClick)은 설치 경로를 안 보여주고 `%LOCALAPPDATA%\Programs\<productName>\`에 조용히 설치한 뒤 바로 실행만 시켜서, 사용자가 실행파일을 어디서도 못 찾는 것처럼 보이는 문제가 있었다 — 설치 마법사(경로 확인/변경 가능)로 바꿔서 실행파일이 보이는 디렉토리에 설치되게 함. 되돌리지 말 것.

17. **`CODE:-NNNN` "안내 메시지" 팝업은 진짜 서버 차단이 아니라 닫을 수 있는 경고창이다 (2026-11-10 발견, PLAN.md Phase 0.11).** `korail-macro`(CLI)에서 먼저 확인됨: `browser.js`를 patchright-core 전환 시점으로 완전히 되돌린 뒤에도 조회 단계에서 `CODE:-8002`가 재현됐는데, 사용자가 그 팝업에서 "확인"을 직접 눌러보니 그 밑에 있던 **실제 조회 결과가 정상적으로 떴다.** 즉 `blockedTextPattern`이 감지돼도 바로 차단으로 단정하면 안 됨 — `core/browser.js`의 `closeBlockedDialogIfPresent()`로 "확인" 버튼을 눌러본 뒤 재확인하는 게 `core/search.js`/`core/login.js`/`core/poll.js`/`core/reserve.js` 네 군데 다 들어가 있다. **이 판정을 다시 "감지되면 즉시 throw"로 단순화하지 말 것.** (15번의 window-size 되돌림은 보수적으로 유지 중이지만, 이 발견으로 볼 때 애초에 -8002 재발의 진짜 원인이 아니었을 가능성이 있다 — 확실치 않아서 되돌린 채로 둠.)
18. **`core/poll.js`에 `PollController`가 있다 — Electron UI의 "중지"/"다시 시작"/"열차 조회로 돌아가기" 버튼용 (2026-11-10 사용자 요청).** `pollUntilAvailable(page, {...}, { controller })`에 넘기면: `controller.paused`가 true인 동안 루프가 `page.reload()`를 멈추고 대기만 하고(중지/다시 시작), `controller.cancel()`을 부르면(일시정지 중이든 아니든) 에러 없이 `{ cancelled: true }`로 즉시 반환한다(열차 조회로 돌아가기). `flows/pollFlow.js`가 `result.cancelled`를 받으면 예매 시도 없이 자기도 `{ cancelled: true }`를 그대로 올려보내고, `main.js`의 검색↔폴링 루프(`for (;;) { ... if (result.cancelled) continue; ... }`)가 이걸 보고 같은 로그인 세션으로 `runInteractiveSearch`를 다시 호출한다. `flows/pollFlow.js`가 매 폴링 시작 시 새 `PollController`를 만들어서 `adapter.bindPollController(controller)`(있으면만 — `typeof` 체크)로 UI에 넘긴다. `ui/electron/adapter.js`의 `bindPollController`는 `ipcMain.on('poll:pause'/'poll:resume'/'poll:back-to-search', ...)`로 IPC를 연결하는데, 사이클(재시도 포함)마다 새로 바인딩되므로 **매번 `ipcMain.removeAllListeners`로 이전 리스너를 먼저 지운다** — 안 지우면 재시도할 때마다 리스너가 쌓인다. `core/poll.js`는 원 프로젝트(`korail-macro`) core/ 중 `browser.js`/`logger.js` 외에 추가로 갈라진 파일이 됐다 — 단, 전부 옵션/기본값으로 처리돼서(`controller` 기본값이 항상 "일시정지 아님/취소 안 됨") CLI 쪽 동작에는 영향 없다.
19. **`core/browser.js`의 `isBrowserClosedError(err)`로 "사용자가 매크로용 Chrome 창을 직접 닫았을 때" 에러를 구분한다 (2026-11-10 사용자 요청).** `main.js`(login/search 단계)와 `flows/pollFlow.js`(poll/reserve 단계) 전부에서 catch 블록 맨 앞에 이 체크를 넣어서, Playwright의 원시 "Target closed"류 에러 대신 "브라우저 창이 닫혀서 중단되었습니다" 메시지를 보여준다. 새 에러 처리 분기를 추가할 때 이 체크를 빼먹지 말 것 — 사용자가 Chrome 창을 실수로 닫으면 거의 어떤 단계에서든 날 수 있는 에러다.
20. **렌더러 상단에 `#notice-section`(사용 전 주의사항: 브라우저 창 직접 조작 금지)이 항상 떠 있다 (2026-11-10 추가).** 원래 있던 "브라우저 창을 크게 키울 것" 안내는 작은 창 문제가 코드로 해결돼서(25번) 2026-12-24에 사용자 요청으로 지웠다.

21. **"앱 종료" 버튼(`#quit-button`, 제목 옆)이 있다 (2026-11-10 추가).** `ipcMain.on('app:quit', () => app.quit())`로 연결돼 있고, 이건 창 X 버튼으로 닫는 것과 완전히 동일하게 동작한다 — `win`의 'closed' 이벤트가 그대로 발생해서 기존 `closedByWindow` 로직(진행 중이던 브라우저 정리)이 똑같이 처리된다. `ipcMain.on('app:retry', ...)`와 달리 이건 앱 생애주기 동안 한 번만 등록하면 되는 전역 리스너라 `app.whenReady().then(...)` 안에 직접 둔다(사이클마다 다시 bind할 필요 없음, bindPollController와 다름).
22. **`waitForNetfunnelIfPresent()`는 `core/browser.js`에 있고, `core/login.js`/`core/search.js`/`core/poll.js` 세 군데 모두에서 호출된다 (2026-11-10, 원래는 core/login.js에만 있었음, korail-macro CLI에서 먼저 확정).** 혼잡할 때(명절 등) 로그인뿐 아니라 조회 제출 직후나 폴링 중 새로고침할 때도 NetFunnel 대기열로 튈 수 있다는 걸 사용자가 지적해서 확장함. 여전히 실제 대기열이 뜬 상황에서 테스트해본 적은 없음 — 혼잡 시간대에 처음 걸리면 로그/동작을 다시 확인할 것. 새 호출부를 추가할 때 이 함수를 빼먹지 말 것 — 페이지 상태가 크게 바뀌는 지점(goto/reload/폼 제출) 직후엔 항상 후보로 고려해라.

23. **로그인 제출 후 "통신 중 에러가 발생하였습니다. 잠시 후 다시 이용바랍니다." 팝업은 자격증명 오류가 아니다 (2026-12-24 실측).** 로그인 페이지 본문엔 "비밀번호" 문구가 항상 있어서 `loginErrorTextPattern`이 무조건 걸리고, 그래서 이 서버측 일시 오류가 "자격증명 오류: 아이디/비밀번호를 확인하세요"로 오판되고 있었다. `core/login.js`가 이제 `selectors.commErrorTextPattern`으로 이 팝업을 먼저 감지해서 "확인"으로 닫고 최대 3회 재제출, 그래도 계속되면 `LoginCommError`를 던진다(`main.js`가 "서버 통신 오류"로 표시). `korail-macro`의 `src/login.js`/`src/index.js`에도 동일하게 반영됨. 참고: `hasError` 판정 자체는 여전히 느슨하다(페이지 본문 전체 매칭) — 진짜 비밀번호 오류 팝업 문구를 실측하면 패턴을 좁힐 것.

24. **로그인 폼은 탭마다 `#id`의 maxlength가 다르다 — 회원번호 10 / 휴대폰 번호 11 / 이메일 제한 없음 (2026-12-24 실측).** 예전엔 기본 탭(회원번호)에 그대로 fill해서 휴대폰 번호로 로그인하면 마지막 자리가 조용히 잘려 "아이디/비밀번호 불일치"로 실패했다(실사용자 제보, `scripts/id-maxlength-repro.js`로 재현). 이제 `core/login.js`의 `classifyLoginId()`가 아이디 형식(@ 포함→이메일, 01로 시작 11자리 또는 하이픈 포함 휴대폰→휴대폰, 나머지→회원번호)으로 탭을 고르고, fill 후 `inputValue()`가 다르면 **제출하지 않고** `LoginFailedError`를 던진다(5회 실패 시 계정 잠김 방지). 실제 페이지 검증: `scripts/login-id-dryrun.js`(제출 버튼만 가로채는 드라이런). `korail-macro`에도 동일 반영.

25. **로그인 여부는 `a.btnGoLogout`이 DOM에 있는지로 판정한다 — `innerText`에서 "로그아웃"을 찾는 방식으로 되돌리지 말 것 (2026-12-24).** 사이트 CSS가 폭 1024px 이하에서 `.header_top`을 `display:none`으로 숨기는데, `innerText`는 숨겨진 글자를 빼고 돌려주므로 로그인에 성공해도 "로그인 결과를 판별할 수 없습니다"로 끝났다. 요소 자체는 폭과 무관하게 렌더링된다(로그인 시 `a.btnGoLogout`, 비로그인 시 `a.btnGoLogin`). 회귀 테스트: `npx electron scripts/login-narrow-window-test.js` (모의 페이지, 코레일 접속 없음). `korail-macro`에도 동일 반영.

26. **날짜 선택 창의 달력과 시간 목록은 둘 다 슬라이더다 (2026-12-24 실측).** (1) 화면 밖 달의 날짜에는 예매 가능 여부와 무관하게 전부 `aria-disabled="true"`가 붙는다. 그래서 `core/search.js`의 `showMonth()`로 그 달을 먼저 띄운 뒤에 날짜를 걸러야 한다(안 그러면 다음 달 날짜가 항상 "선택할 수 없음"이 됨). (2) 시간 링크도 화면 밖이면 `aria-disabled="true"`라서 이 값으로 거르면 안 된다. 지난 시각은 `a` 대신 `span.disabled`로 렌더링되므로 그걸로 구분한다. (3) 오늘 날짜에 지난 시각을 넣으면(화면 기본값 0시 포함) 고를 수 있는 가장 이른 시각으로 대신하고 안내를 남긴다. 회귀 테스트: `node scripts/date-time-picker-test.js` (모의 페이지). `korail-macro`에도 동일 반영.

27. **"예매" 클릭 후 "잔여석없음" 모달은 에러가 아니라 좌석을 놓친 것이다 (2026-12-24 실측).** 목록에는 좌석이 보여도 다른 사람이 먼저 잡으면 뜬다. 예전엔 모달을 닫기만 하고 내용을 안 읽어서 10초 뒤 "예상치 못한 페이지로 이동함"으로 끝나고 감시도 종료됐다. 이제 `core/reserve.js`가 `SeatSoldOutError`를 던지고 `flows/pollFlow.js`가 감시를 이어간다. 이 에러에서만 이어가고, 원인을 모르는 다른 에러는 반복 예매 시도를 막기 위해 지금처럼 멈춘다. 회귀 테스트: `npx electron scripts/reserve-soldout-test.js` (모의 페이지). `korail-macro`의 reserve/pollFlow는 이미 갈라져 있어 반영하지 않았다.

## 아직 안 된 것 / 의도적으로 스킵한 것

- **로그인 성공 이후 검색→폴링→선점까지 이어지는 end-to-end를 Electron GUI에서 실제로 돌려본 적 없음.** `npx electron .`로 (1) `launchBrowser()`→(2) 자격증명 로드/다이얼로그→(3) `login()` 실패 처리→(4) `app:ended`/재시도 버튼까지는 실측 확인함(2026-11-10, 일부러 틀린 비밀번호로 로그인 실패 경로 재현 + CDP로 재시도 버튼 클릭까지 검증). 하지만 **로그인 성공 이후**(검색 폼 입력→목록→폴링→선점)는 여전히 미검증 — 실사용 전에 실제 계정으로 한 번은 끝까지 돌려볼 것.
- **electron-builder로 패키징한 전체 앱을 Windows에서 실행해본 적 없음.** Phase 0 스파이크(최소 코드)만 패키징+실행 검증됨. Phase 1~5에서 추가된 `flows/`, `ui/electron/`, 자격증명 다이얼로그 등은 패키징된 상태로는 아직 안 돌려봄 — `.github/workflows/spike-validate.yml` 패턴을 참고해서 전체 앱용으로 한 번 더 만들어 돌려볼 가치 있음.
- **`ChromeNotFoundError` 실제 재현 안 됨.** 정규식은 Playwright 번들 소스의 실제 에러 템플릿으로 확인했지만, Chrome이 진짜 없는 머신에서 실제로 떠보진 않음.
- DPAPI 자격증명 암호화, 코드서명, 자동 업데이트(`electron-updater`) — SPEC.md 8절에서 명시적으로 범위 밖 결정.
- v0.1.0 태그/릴리스는 **파이프라인 검증용**이다 — 실사용 가능한 빌드가 아니다 (Phase 5 완료 후 만들어진 게 아니라 Phase 4 때 만듦).

## 원 프로젝트와 다른 점 요약

| | korail-macro (CLI) | korail-macro-window (exe) |
|---|---|---|
| UI | readline | Electron GUI |
| 자격증명 | `.env` | 저장 안 함 — 매 실행/재시도마다 다이얼로그로 직접 입력받음 |
| 로그/파일 경로 | `__dirname` 기준 | `app.getPath('userData')` 기준 |
| 코드 공유 | — | `core/`는 원 프로젝트에서 **복사**해서 독립 시작함(submodule 아님) — 원 프로젝트 셀렉터가 바뀌면 여기도 수동으로 반영해야 함 |
