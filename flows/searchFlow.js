// korail-macro/src/searchFlow.js를 UIAdapter(ui/adapter.js) 기반으로 리팩터링.
// ask()/console 호출을 전부 제거하고 adapter 파라미터로 받는다 — 오케스트레이션 로직 자체는
// 원본과 동일하다 (SPEC.md 4절).
const { closePopupIfPresent } = require('../core/browser');
const { selectStation, setDateTime, submitSearch, parseResults } = require('../core/search');

// 로그인된 page와 UIAdapter를 받아 메인 페이지에서 조회 폼을 채우고, 결과를 보여준 뒤
// 사용자가 선택한 열차를 반환한다. 취소/오류 시 null을 반환한다.
async function runInteractiveSearch(page, adapter) {
  const { from, to, year, month, day, hour } = await adapter.askRoute();

  await page.goto('https://www.korail.com/ticket/main', { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(1500);
  await closePopupIfPresent(page);

  await selectStation(page, 'start', from);
  await page.waitForTimeout(300);
  await selectStation(page, 'end', to);
  await page.waitForTimeout(300);
  const selectedHour = await setDateTime(page, { year, month, day, hour });
  if (selectedHour !== hour) {
    adapter.reportStatus(`${hour}시는 이미 지나서 ${selectedHour}시 이후 열차를 조회합니다.`);
  }

  await submitSearch(page);
  const trains = await parseResults(page);

  if (trains.length === 0) {
    adapter.reportStatus('조회 결과가 없습니다 (해당 스케줄에 운행하는 열차가 없음).');
    return null;
  }

  adapter.presentResults(trains);

  const idx = await adapter.askTrainChoice(trains);
  if (idx === null || idx === undefined) return null;
  if (Number.isNaN(idx) || idx < 0 || idx >= trains.length) {
    adapter.reportError(`잘못된 번호입니다: ${idx}`);
    return null;
  }

  const selected = trains[idx];
  adapter.reportStatus(`선택됨: ${selected.trainType} ${selected.trainNumber} (${selected.timeRange})`);
  return selected;
}

module.exports = { runInteractiveSearch };
