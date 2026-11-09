# KTX 취소표 감시·선점 도구 — Windows exe 버전 기술 명세서

- 문서 버전: 0.1
- 작성일: 2026-11-09
- 대상: 개인 1인, 본인 탑승 목적 (원 프로젝트와 동일)
- 상태: 구조 설계 완료 / 구현 대기
- 원 프로젝트: [`korail-macro`](../korail-macro) (macOS CLI, Phase 0~5 완료, 실사용 가능 상태)

---

## 0. 안전 불변식 (가장 먼저 읽을 것)

원 프로젝트(`korail-macro`)의 `CLAUDE.md`에 있는 제약 중, **어떤 UI/패키징으로 바뀌어도 절대 깨지면 안 되는 것들**:

- **"결제하기" 버튼은 코드에서 절대 클릭하지 않는다.** 좌석 자동 배정 + 결제기한이 뜨는 지점에서 자동화를 멈추고 사람이 직접 결제한다. 이건 SPEC 원안의 확정 조건이고, 이 프로젝트의 어떤 리팩터링·포팅 과정에서도 타협 대상이 아니다.
- 브라우저 자동화는 반드시 `rebrowser-playwright-core`를 쓴다 (`playwright`/`playwright-core` 직접 사용 금지 — CDP `Runtime.enable` leak으로 즉시 차단됨, `CODE:-8003`).
- `headless: false`, `channel: 'chrome'` 고정. headless는 별도 이유(`CODE:-4003`)로 차단된다고 실측 확인됨 — Windows에서도 같은 제약이 유지된다고 가정하고, 포팅 중 재검증한다.
- KTX/KTX-산천/KTX-청룡만 다룬다. "좌석"(가격이 직접 보이는 상태)만 예약 가능으로 친다 — 입석/예약대기는 제외.
- Playwright `:text-is()` 셀렉터는 이 사이트에서 신뢰할 수 없다고 두 번 확인됨 — `.filter({ hasText })` 패턴을 쓴다.
- 자세한 배경은 `korail-macro/CLAUDE.md`(16개 함정 전체)와 `korail-macro/PLAN.md`(Phase별 실측 기록)를 참고한다.

---

## 1. 목표

`korail-macro`(macOS, 터미널에서 `npm start`로 실행하는 CLI)와 동일한 기능을 Windows용 더블클릭 실행 파일(.exe)로 제공한다. 로직은 동일하다:

```
로그인 → 출발/도착지·시간 선택 → 매진이면 폴링
       → 좌석 발생 시 결제 직전까지 진행(선점) → 사람이 결제
```

차이는 **입력을 터미널 대신 GUI로 받고, 배포를 GitHub Actions로 자동화**한다는 것뿐이다.

---

## 2. 확정된 결정 사항 (2026-11-09, 사용자 승인)

| 항목 | 결정 | 이유 |
|---|---|---|
| UI/패키징 | **Electron + electron-builder** | GUI 입력 폼을 자연스럽게 구현 가능. `playwright`류 패키징(driver 폴더 런타임 참조) 이슈가 업계에 비교적 잘 알려져 있고 `asarUnpack`으로 해결 사례가 있음. 실제 자동화 대상 Chrome은 Electron 자체 크로미움과 무관하게 `channel:'chrome'`으로 별도 구동되므로, Electron을 쓴다고 탐지 리스크가 달라지지 않음. |
| 코드 공유 전략 | **`korail-macro/src/`의 core 모듈을 복사해서 독립 시작** (git submodule 아님) | 1인 개인 프로젝트 2개에 submodule 운영 비용을 들일 필요 없음. 대신 한쪽 셀렉터가 깨져서 고치면 다른 쪽도 수동으로 반영해야 한다 — 이 트레이드오프를 인지하고 간다. |
| CI 빌드 트리거 | **git 태그(`v*.*.*`) push → GitHub Release에 exe 첨부**, `workflow_dispatch`로 수동 빌드도 지원 | 버전 관리가 명확하고, 아무 커밋마다 러너를 돌리지 않음 (Windows 러너는 Linux 대비 분당 과금 배수가 높음). |

---

## 3. 프로젝트 구조

패키징 도구가 바뀌어도(이론상) 재구성이 필요 없도록, 핵심 로직과 UI/패키징 관심사를 분리한다.

```
korail-macro-window/
├── core/                  # UI-무관 핵심 로직. page(Playwright)와 순수 데이터만 주고받는다.
│   ├── config.js          # korail-macro/src/config.js 포팅
│   ├── browser.js         #   〃  browser.js
│   ├── selectors.js       #   〃  selectors.js
│   ├── login.js           #   〃  login.js
│   ├── search.js          #   〃  search.js
│   ├── poll.js             #   〃  poll.js
│   ├── reserve.js         #   〃  reserve.js   ← "결제하기" 미클릭 불변식이 사는 곳
│   ├── logger.js          #   〃  logger.js (단, 로그 경로는 Electron 유저데이터 경로로 재작성 — 7절 참고)
│   └── notify/
│       ├── index.js       # notifyUrgent() 재노출. 나중에 알림 채널 추가 시 여기서 분기
│       └── desktop.js     # korail-macro/src/notify.js 본문 그대로 (process.platform 분기, 이미 크로스플랫폼)
│
├── flows/                 # searchFlow.js/pollFlow.js를 "복사"가 아니라 "리팩터링"해서 포팅한다.
│   ├── searchFlow.js      #   ask()/log()/console 호출을 전부 제거하고 UIAdapter를 인자로 받는다.
│   └── pollFlow.js        #   (아래 4절 — 이게 이 구조의 핵심 포인트)
│
├── ui/
│   ├── adapter.js         # UIAdapter 계약을 JSDoc typedef로 문서화 (구현 없음, 인터페이스 정의서)
│   ├── cli-adapter.js     # readline 기반 — 기존 prompt.js와 동일 패턴. 개발/디버깅용 폴백으로 유지.
│   └── electron/          # 실제 쓰는 어댑터 — main process + renderer(입력 폼) + IPC
│
├── scripts/spike/
│   └── electron-chrome-launch.js   # Phase 0 검증 전용 스파이크. 프로덕션 코드 아님.
│
├── build/
│   └── electron-builder.yml        # asarUnpack에 rebrowser-playwright-core 포함 필수 (6절)
│
├── .github/workflows/
│   └── build-windows.yml
│
├── main.js                # core + flows + ui(electron)를 조립하는 진입점
├── package.json           # 의존성 버전 ^range 아니라 정확히 고정 (원 프로젝트 CLAUDE.md의 동일 리스크 참고)
├── .env.example            # KORAIL_ID/KORAIL_PW 형식만 문서화, 실값 커밋 금지
├── .gitignore
├── CLAUDE.md               # 원 프로젝트와 같은 컨벤션 — 다음 세션 디버깅용 함정/제약 기록
└── PLAN.md                 # 같은 컨벤션 — Phase별 실측 기록 (이 문서와 별도 작성됨)
```

왜 이 레이아웃이 안정적인가: `core/`와 `flows/`는 패키징 도구나 UI 프레임워크를 전혀 모른다. `main.js`만 어떤 `ui/` 어댑터가 꽂혀 있는지 안다. 패키징 방식을 나중에 바꿔도(예: Electron → Tauri) `build/`, `ui/`, `main.js`만 건드리면 되고 `core/`·`flows/`는 그대로다.

---

## 4. UIAdapter 인터페이스 — 확장성의 실질적인 핵심

**중요한 발견 (설계 단계에서 원 프로젝트 코드를 다시 읽고 확인함):** `CLAUDE.md`에 적힌 "입력 레이어만 교체하면 된다"는 전제는 완전히 정확하지는 않다. `searchFlow.js`/`pollFlow.js`는 `ask()` 호출과 실제 오케스트레이션 로직(`findAvailableSeat`, `tryReserve`, 결과 포맷팅, 에러 종류별 분기, 알림 호출)이 한 함수 안에 섞여 있다. 이 두 파일을 그대로 복사해서 `ask()` 호출부만 GUI 다이얼로그로 바꾸면, "core vs UI" 경계가 다시 흐려지고 나중에 뭘 확장하든(알림 채널 추가, 2번째 노선 지원, 설정 화면 등) 로직과 UI가 또 얽힌다.

그래서 포팅 시점에 다음 인터페이스를 도입한다:

```js
/**
 * @typedef {Object} UIAdapter
 * @property {() => Promise<{from: string, to: string, year: number, month: number, day: number, hour: number}>} askRoute
 * @property {(trains: Array) => void} presentResults
 * @property {(trains: Array) => Promise<number|null>} askTrainChoice   // 선택한 인덱스, 취소 시 null
 * @property {() => Promise<'일반실'|'특실'|undefined>} askSeatPreference  // undefined = 상관없음
 * @property {() => Promise<number>} askJitterSeconds
 * @property {(line: string) => void} reportStatus   // 기존 log() 호출 대체
 * @property {(line: string) => void} reportError    // 기존 logError() 호출 대체
 */
```

`flows/searchFlow.js`, `flows/pollFlow.js`는 이 인터페이스에만 의존하도록 다시 짠다 (함수 시그니처에 `adapter: UIAdapter` 파라미터 추가). `ui/cli-adapter.js`는 `readline`으로, `ui/electron/adapter.js`는 Electron IPC로 각각 구현한다. 이렇게 하면:

- 나중에 GUI에 설정 화면이나 2번째 노선을 추가해도 `flows/`를 다시 건드릴 필요가 없다.
- `cli-adapter.js`를 유지해두면 Electron 없이도 로직을 터미널에서 빠르게 디버깅할 수 있다 (원 프로젝트 probe 스크립트들과 같은 역할).

이게 사용자가 요청한 "확장성"의 실제 메커니즘이다 — 폴더를 어떻게 나누느냐보다, 이 인터페이스 경계가 핵심이다.

---

## 5. Phase 0 — 패키징 검증 스파이크 (가장 먼저, go/no-go)

`rebrowser-playwright-core`는 런타임에 자신의 `driver/` 서브폴더를 상대경로로 참조한다. Electron + `electron-builder`로 패키징했을 때 이게 깨지지 않는다는 보장은 업계에 알려진 패턴(`asarUnpack` 설정)일 뿐 **이 조합으로 직접 검증된 적은 없다.** 원 프로젝트의 Phase 0(실측으로 go/no-go를 가린 것)와 동일한 방식으로 먼저 확인한다.

**스파이크 내용** (`scripts/spike/electron-chrome-launch.js`, ~10줄):

```
rebrowser-playwright-core의 chromium.launch({ headless: false, channel: 'chrome' })
  → newPage() → goto('https://www.korail.com/ticket/main') → 몇 초 대기 → close()
```

**검증 조건:**

1. Electron 메인 프로세스 안에서(`core/` 전체가 아니라 이 스파이크 하나만) 위 코드를 실행하는 최소 Electron 앱을 만든다.
2. `electron-builder`로 패키징한다. `build/electron-builder.yml`에서 `asarUnpack`에 `node_modules/rebrowser-playwright-core/**`를 반드시 포함한다 (ASAR 안에 있으면 `driver/` 상대경로 참조가 깨질 가능성이 높음).
3. **로컬이 아니라 실제 GitHub Actions `windows-latest` 러너에서** 빌드하고, 생성된 exe를 그 러너 위에서 한 번 실행해본다 (`actions/runner-images`에 따르면 Windows/macOS 러너는 Linux와 달리 실제 대화형 데스크톱 세션으로 로그인돼 있고, Chrome이 사전 설치돼 있다 — 최신 러너 이미지 문서로 재확인할 것, 바뀔 수 있는 정보다).
4. 확인할 것:
   - `rebrowser-playwright-core`의 `driver/` 경로 참조 관련 `ENOENT`/모듈 로드 에러가 없는가
   - 패키징된 exe 안에서도 `channel:'chrome'`으로 실제 Chrome이 뜨는가
   - 페이지가 `CODE:-8003`/`CODE:-4003` 없이 로드되는가 (패키징이 CDP leak이나 headless 유사 지문을 재도입하지 않았는지 확인)

**게이트:** 이 스파이크가 CI에서 초록불이 되기 전까지 `login.js` 이하 나머지 `core/` 모듈을 포팅하지 않는다.

---

## 6. GitHub Actions 워크플로 개요

`windows-latest` 단일 잡:

1. `actions/checkout`
2. `actions/setup-node` — 버전을 정확히 고정 (`latest` 금지, 원 프로젝트 `CLAUDE.md`에 적힌 "의존성 버전 임의로 올리면 패치 깨질 수 있음"과 같은 이유)
3. `npm ci` (lockfile 기준, `npm install` 금지)
4. `electron-builder --win`
5. 모든 실행에 `actions/upload-artifact` — 태그 없이 `workflow_dispatch`로 돌려도 결과물을 받아볼 수 있게
6. **태그 push(`v*.*.*`)일 때만** 빌드 산출물을 GitHub Release에 첨부

**트리거:**
- `workflow_dispatch` (수동, 반복 테스트용)
- `push` on tags `v*.*.*` (릴리스)

**보류 항목 (지금 결정 안 함, 8절 참고):** auto-update(`electron-updater`)를 붙이면 Release에 `latest.yml`/`.blockmap`도 같이 올려야 한다 — 지금은 안 붙이므로 해당 없음.

---

## 7. 포팅 시 반드시 고칠 것 (그대로 복사하면 깨지는 부분)

- **`logger.js`의 `logs/*.log` 상대경로.** `process.cwd()`는 더블클릭 실행 시 신뢰할 수 없다(바로가기의 "시작 위치" 설정에 따라 달라짐). Electron의 `app.getPath('userData')` 기준으로 재작성한다.
- **자격증명 저장.** 개발자의 `.env`와 "사용자가 더블클릭하는 exe 옆의 `.env`"는 완전히 다른 UX다. 최초 실행 시 Electron 다이얼로그로 KORAIL_ID/PW를 입력받아 `%APPDATA%/korail-macro-window/`에 저장하는 방식을 기본으로 한다. 평문 저장이 싫으면 DPAPI 암호화(PowerShell 한 줄로 `notify.js`와 같은 "쉘아웃" 패턴 재사용 가능)는 나중 과제로 남긴다.
- **Chrome 미설치 사용자 대응.** `channel:'chrome'`은 번들 브라우저가 없으므로 최종 사용자 머신에도 Chrome이 설치돼 있어야 한다. 첫 실행 시 Chrome 유무를 확인해서 친절한 안내를 띄운다 (Playwright의 날것 그대로의 "executable doesn't exist" 에러를 사용자에게 보여주지 않는다).

---

## 8. 범위 밖 / 나중 과제로만 명시

- **코드서명.** 서명 안 된 exe는 첫 실행 시 "Windows에서 PC를 보호했습니다" SmartScreen 경고가 뜬다. 개인 용도라 감수 — "더 보기 → 실행" 한 번으로 넘어간다. README에 한 줄로 안내만 한다. 나중에 배포 범위가 넓어지면 Microsoft의 Trusted Signing(Azure, 기존 EV 인증서보다 저렴) 검토.
- **자동 업데이트.** `electron-updater`는 거의 공짜로 붙일 수 있지만, "같은 exe를 여러 기기에 반복 배포하나" 질문에 달렸다 — 지금은 단일 기기/1회 설치 가정이라 보류.
- **백신 오탐.** Electron 선택 덕분에 pkg/nexe류 단일 바이너리 대비 상대적으로 낮은 리스크. 문제 생기면 Defender 예외 등록으로 해결 가능한 수준.

---

## 9. 참고 문서

- [`korail-macro/SPEC.md`](../korail-macro/SPEC.md) — 원래 요구사항과 경로 A/B 타당성 분석
- [`korail-macro/PLAN.md`](../korail-macro/PLAN.md) — Phase 0~5 실측 기록 전체
- [`korail-macro/CLAUDE.md`](../korail-macro/CLAUDE.md) — 16개 함정/제약, 포팅 전 반드시 읽을 것
