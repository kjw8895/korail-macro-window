// contextIsolation:true 환경에서 renderer가 쓸 수 있는 최소 API만 노출한다.
// renderer는 node/electron을 직접 require할 수 없고, 이 브릿지를 통해서만 IPC를 쓴다.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('korailAPI', {
  // Phase 5: 저장된 자격증명이 없을 때만 최초 1회 뜸 (UIAdapter 계약엔 없음 — main.js가 로그인 전에 직접 처리).
  onCredentialsAsk: (cb) => ipcRenderer.on('credentials:ask', () => cb()),
  submitCredentials: (data) => ipcRenderer.send('credentials:submit', data),

  onRouteAsk: (cb) => ipcRenderer.on('route:ask', () => cb()),
  submitRoute: (data) => ipcRenderer.send('route:submit', data),

  onResultsPresent: (cb) => ipcRenderer.on('results:present', (_e, trains) => cb(trains)),
  onTrainChoiceAsk: (cb) => ipcRenderer.on('train-choice:ask', (_e, trains) => cb(trains)),
  submitTrainChoice: (idx) => ipcRenderer.send('train-choice:submit', idx),

  onSeatPreferenceAsk: (cb) => ipcRenderer.on('seat-preference:ask', () => cb()),
  submitSeatPreference: (value) => ipcRenderer.send('seat-preference:submit', value),

  onJitterAsk: (cb) => ipcRenderer.on('jitter:ask', () => cb()),
  submitJitter: (value) => ipcRenderer.send('jitter:submit', value),

  // 폴링 중 "중지"/"다시 시작"/"열차 조회로 돌아가기" 버튼 (2026-11-10).
  pausePoll: () => ipcRenderer.send('poll:pause'),
  resumePoll: () => ipcRenderer.send('poll:resume'),
  backToSearch: () => ipcRenderer.send('poll:back-to-search'),

  onStatus: (cb) => ipcRenderer.on('status:report', (_e, line) => cb(line)),
  onError: (cb) => ipcRenderer.on('error:report', (_e, line) => cb(line)),

  // 한 사이클(로그인~검색~폴링)이 끝나면(성공/실패/취소 무관) main이 이걸 보낸다 —
  // "다시 시작" 버튼을 보여줄 시점이다.
  onAppEnded: (cb) => ipcRenderer.on('app:ended', () => cb()),
  retryApp: () => ipcRenderer.send('app:retry'),

  // "앱 종료" 버튼 (2026-11-10) — 창의 X 버튼으로 닫는 것과 동일하게 app.quit()을 부른다.
  quitApp: () => ipcRenderer.send('app:quit'),

  // "로그 폴더 열기" 버튼 (2026-12-07). 로그 폴더를 Windows 탐색기로 연다.
  openLogs: () => ipcRenderer.send('app:open-logs'),
});
