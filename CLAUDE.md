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

자격증명은 `.env` 아님 — `app.getPath('userData')/credentials.json`에 저장된다. 처음 실행하면(또는 그 파일이 없으면) GUI는 다이얼로그로, `dev-cli`는 readline으로 물어보고 저장한다.

## 아키텍처

| 경로 | 역할 |
|---|---|
| `core/` | `korail-macro/src/`에서 포팅한 UI-무관 로직. `config.js`/`browser.js`만 Windows용으로 수정됨(아래 참고), 나머지(`selectors`/`login`/`search`/`poll`/`reserve`/`logger`/`notify`)는 로직 그대로 |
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
3. **`core/config.js`는 Phase 5부터 `.env`를 안 쓴다.** `readSavedCredentials()`/`saveCredentials()`로 `app.getPath('userData')/credentials.json`을 읽고 쓴다. 저장된 값 없으면 `null` 반환(throw 안 함) — Phase 1 때(구 버전)는 없으면 throw했는데 그 동작 되돌리지 말 것. 평문 JSON이다 — DPAPI 암호화는 의도적으로 안 함(SPEC.md 7절, 나중 과제).
4. **`core/browser.js`에 `ChromeNotFoundError`가 있다.** `channel:'chrome'`은 번들 브라우저가 없어서 최종 사용자 머신에 실제 Chrome이 없으면 Playwright가 원시 에러(`Chromium distribution 'chrome' is not found...`)를 던지는데, 이걸 친절한 메시지로 바꿔 재throw한다. 이건 **"core/는 포팅만, 재작성 아님"(원 프로젝트 CLAUDE.md 원칙)의 명시적 예외**다 — SPEC.md 7절이 Windows 포팅 때 고치라고 미리 정해둔 항목이라서 그렇다. 다른 core/ 파일을 함부로 로직 변경하지 말 것, 이 두 개(`config.js`, `browser.js`)만 예외.
5. **`UIAdapter`(`ui/adapter.js`)는 7개 메서드(`askRoute`/`presentResults`/`askTrainChoice`/`askSeatPreference`/`askJitterSeconds`/`reportStatus`/`reportError`)만 계약한다.** `askCredentials`는 **의도적으로 여기 안 들어 있음** — 검색/폴링 흐름과 무관한 1회성 설정 단계라서 `ui/electron/adapter.js`에 별도 export로 뺐다(`main.js`가 로그인 전에 직접 호출). 새 "질문"을 추가할 때 이게 흐름 전체에서 매번 필요한 건지, 1회성 설정인지부터 판단할 것.
6. **main→renderer IPC는 `invoke`가 아니라 "send로 질문 + once로 응답 대기" 패턴이다** (`ui/electron/adapter.js`의 `request()` 헬퍼). `flows/`의 각 adapter 호출은 순차적으로 await되므로 채널당 `ipcMain.once` 하나로 충분 — 동시에 두 질문이 겹칠 일이 없다. 이 전제가 깨지는 방향으로(예: 병렬 호출) 바꾸려면 리스너 방식도 같이 바꿔야 한다(once → on + 상관관계 ID).
7. **`core/logger.js`/`core/config.js` 둘 다 `app.getPath('userData')` 기준 경로를 쓴다** — `__dirname`이나 `process.cwd()`를 다시 쓰면 안 됨. ASAR 패키지 안에서 그 경로들은 읽기 전용 가상 경로라 파일을 못 쓴다.
8. **headless 모드는 macOS에서만 차단 확인됐다 (`CODE:-4003`, 원 프로젝트).** Windows에서 재검증한 적 없음 — 그렇다고 임의로 `headless:true`로 바꾸지 말 것, 검증 전까진 원 프로젝트와 동일하게 `headless:false` 고정.
9. **Electron/electron-builder 버전은 정확히 고정돼 있다** (`package.json`에 `^` 없음 — `electron: "45.2.3"`, `electron-builder: "26.18.0"`, `patchright-core: "1.64.3"`). 임의로 올리지 말 것 — Phase 0에서 이 조합(단, 그때는 rebrowser-playwright-core 기준)으로 패키징 검증했고, 버전 올리면 재검증 필요.
10. **`core/browser.js`는 `rebrowser-playwright-core`가 아니라 `patchright-core`를 쓴다 (2026-11-10 교체).** `korail-macro`(CLI)를 실사용자가 실제 Windows 머신에서 돌려보니 `rebrowser-playwright-core`로는 조회 단계마다 `CODE:-8002`(사람이 수동으로 F12 눌러도 뜨는 것과 동일한 범용 탐지)에 막혔다 — mac에서는 재현 안 됨, Chrome 커맨드라인 41개 플래그 diff도 100% 동일, Chrome 정책도 무관함을 확인. `patchright-core` + `chromium.launchPersistentContext(userDataDir, {channel:'chrome', headless:false, viewport:null})` 패턴(Patchright 공식 권장, `chromium.launch()`+`newPage()` 아님)으로 바꾸니 해결됨 (`korail-macro/PLAN.md` 7절에 전체 디버깅 기록 있음). **이 프로젝트(Electron 패키징 상태)에서는 아직 Windows에서 재검증 안 함** — `korail-macro`(순수 Node CLI) 기준으로만 검증됐다. electron-builder로 패키징한 뒤에도 `patchright-core`의 `driver/` 폴더 참조가 정상 동작하는지(Phase 0가 `rebrowser-playwright-core` 기준으로만 확인했던 것과 같은 종류의 리스크)는 미확인 — Windows 빌드로 실제 돌려볼 때 우선순위로 확인할 것.

## 아직 안 된 것 / 의도적으로 스킵한 것

- **로그인 포함 전체 end-to-end(검색→폴링→선점)를 Electron GUI에서 실제로 돌려본 적 없음.** Phase 2(flows 로직)와 Phase 3(어댑터 배선)는 각각 따로 검증했고 둘 다 통과했지만, 합쳐서 로그인까지 간 적은 없음 — 실사용 전에 한 번은 직접 끝까지 돌려볼 것 (`npm start`로, 실제 계정으로).
- **electron-builder로 패키징한 전체 앱을 Windows에서 실행해본 적 없음.** Phase 0 스파이크(최소 코드)만 패키징+실행 검증됨. Phase 1~5에서 추가된 `flows/`, `ui/electron/`, 자격증명 다이얼로그 등은 패키징된 상태로는 아직 안 돌려봄 — `.github/workflows/spike-validate.yml` 패턴을 참고해서 전체 앱용으로 한 번 더 만들어 돌려볼 가치 있음.
- **`ChromeNotFoundError` 실제 재현 안 됨.** 정규식은 Playwright 번들 소스의 실제 에러 템플릿으로 확인했지만, Chrome이 진짜 없는 머신에서 실제로 떠보진 않음.
- DPAPI 자격증명 암호화, 코드서명, 자동 업데이트(`electron-updater`) — SPEC.md 8절에서 명시적으로 범위 밖 결정.
- v0.1.0 태그/릴리스는 **파이프라인 검증용**이다 — 실사용 가능한 빌드가 아니다 (Phase 5 완료 후 만들어진 게 아니라 Phase 4 때 만듦).

## 원 프로젝트와 다른 점 요약

| | korail-macro (CLI) | korail-macro-window (exe) |
|---|---|---|
| UI | readline | Electron GUI |
| 자격증명 | `.env` | `userData/credentials.json`, 다이얼로그로 수집 |
| 로그/파일 경로 | `__dirname` 기준 | `app.getPath('userData')` 기준 |
| 코드 공유 | — | `core/`는 원 프로젝트에서 **복사**해서 독립 시작함(submodule 아님) — 원 프로젝트 셀렉터가 바뀌면 여기도 수동으로 반영해야 함 |
