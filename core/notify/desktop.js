// 크로스플랫폼 긴급 알림 — process.platform로 내부 분기하므로 exe(Windows) 포팅 때
// 이 모듈은 손댈 필요 없다 (CLI/exe 공용 핵심 로직으로 취급).
//
// "화려하고 눈에 띄게": 경고음 + 항상 위에 뜨는 모달 알림창(빨간/경고 아이콘).
// 창을 기다리지 않고 쏘기만 한다(fire-and-forget) — await하면 폴링 타이머가 멈춘다.
const { execFile } = require('node:child_process');

function escapeAppleScript(s) {
  return String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function escapePowerShellSingleQuoted(s) {
  return String(s).replace(/'/g, "''");
}

function notifyUrgent({ title, message }) {
  if (process.platform === 'darwin') {
    const t = escapeAppleScript(title);
    const m = escapeAppleScript(message);
    const script = [
      'beep 3',
      `display notification "${m}" with title "${t}" sound name "Sosumi"`,
      `display alert "${t}" message "${m}" as critical buttons {"확인"}`,
    ].join('\n');
    execFile('osascript', ['-e', script], (err) => {
      if (err) console.error('[notify] mac 알림 실패:', err.message);
    });
    return;
  }

  if (process.platform === 'win32') {
    const t = escapePowerShellSingleQuoted(title);
    const m = escapePowerShellSingleQuoted(message);
    const ps = [
      '[console]::beep(1000,300); [console]::beep(1000,300); [console]::beep(1000,300)',
      // Popup 마지막 인자 16 = Critical(빨간 X) 아이콘, 0 = 사용자가 닫을 때까지 안 사라짐
      `(New-Object -ComObject Wscript.Shell).Popup('${m}', 0, '${t}', 16)`,
    ].join('\n');
    execFile('powershell', ['-NoProfile', '-Command', ps], (err) => {
      if (err) console.error('[notify] windows 알림 실패:', err.message);
    });
    return;
  }

  // 그 외 플랫폼: 알림 메커니즘 없음, 콘솔로만 강조
  console.log(`\n!!! [${title}] ${message} !!!\n`);
}

module.exports = { notifyUrgent };
