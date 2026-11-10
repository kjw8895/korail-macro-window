// UIAdapter(ui/adapter.js)의 Electron 구현. main 프로세스에서 flows/가 이 어댑터를 호출하면,
// renderer(ui/electron/renderer/)에 IPC로 "물어보고" 응답을 기다린다.
//
// 패턴: flows/는 보통 main → renderer 요청(ipcRenderer.invoke)이 아니라 반대 방향(main이
// renderer한테 물어봄)이 필요하다 — win.webContents.send로 질문을 보내고, renderer가
// ipcRenderer.send로 답을 보내면 ipcMain.once로 받는다. flows/의 각 adapter 호출은 순차적으로
// await되므로(동시에 두 질문이 겹치지 않음) 채널당 once 리스너 하나로 충분하다.
const { ipcMain } = require('electron');
const { log, logError } = require('../../core/logger');

function request(win, askChannel, responseChannel, payload) {
  return new Promise((resolve) => {
    ipcMain.once(responseChannel, (_event, data) => resolve(data));
    win.webContents.send(askChannel, payload);
  });
}

// Phase 5: 저장된 자격증명이 없을 때만 main.js가 로그인 전에 직접 호출한다.
// UIAdapter 계약(ui/adapter.js)엔 없음 — 검색/폴링 흐름과 무관한 1회성 설정 단계라서
// 일부러 그 인터페이스에 안 넣었다.
function askCredentials(win) {
  return request(win, 'credentials:ask', 'credentials:submit');
}

function createElectronAdapter(win) {
  return {
    askRoute: () => request(win, 'route:ask', 'route:submit'),

    presentResults: (trains) => {
      win.webContents.send('results:present', trains);
    },

    askTrainChoice: (trains) => request(win, 'train-choice:ask', 'train-choice:submit', trains),

    askSeatPreference: () => request(win, 'seat-preference:ask', 'seat-preference:submit'),

    askJitterSeconds: () => request(win, 'jitter:ask', 'jitter:submit'),

    // cli-adapter.js와 동일하게 logger로도 남긴다 — 화면 표시 + 파일 기록 둘 다.
    reportStatus: (line) => {
      log(line);
      win.webContents.send('status:report', line);
    },

    reportError: (line) => {
      logError(line);
      win.webContents.send('error:report', line);
    },

    // "중지"/"다시 시작" 버튼(2026-11-10 사용자 요청). 다른 ask*는 질문당 한 번만 응답을
    // 기다리는 request()/ipcMain.once 패턴이지만, 이건 폴링이 도는 동안 몇 번이든 눌릴 수
    // 있는 토글이라 ipcMain.on을 쓴다 — 사이클(재시도 포함)마다 새로 bind되므로, 이전 사이클
    // 리스너가 쌓이지 않게 매번 먼저 지운다.
    bindPollController: (controller) => {
      ipcMain.removeAllListeners('poll:pause');
      ipcMain.removeAllListeners('poll:resume');
      ipcMain.removeAllListeners('poll:back-to-search');
      ipcMain.on('poll:pause', () => {
        controller.pause();
        log('[poll] 일시정지됨');
        win.webContents.send('status:report', '[poll] 일시정지됨');
      });
      ipcMain.on('poll:resume', () => {
        controller.resume();
        log('[poll] 다시 시작됨');
        win.webContents.send('status:report', '[poll] 다시 시작됨');
      });
      ipcMain.on('poll:back-to-search', () => {
        controller.cancel();
      });
    },
  };
}

module.exports = { createElectronAdapter, askCredentials };
