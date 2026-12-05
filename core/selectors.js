// probe/15~17 실측으로 확인한 셀렉터. 사이트 개편 시 여기만 고치면 되도록 한곳에 모은다.
module.exports = {
  popupCloseButton: 'button:has-text("창닫기")',
  dontShowTodayCheckbox: 'text=1일간 그만보기',
  loginIdInput: '#id',
  loginPasswordInput: '#password',
  loginSubmitButton: 'fieldset button.btn_bn-depblue:has-text("로그인")',
  loggedInMarkerText: '로그아웃',
  searchButton: 'button:has-text("열차 조회하기")',
  stationStartTrigger: 'div.ticketWrap div.start',
  stationEndTrigger: 'div.ticketWrap div.end',
  stationSearchInput: 'input[placeholder*="검색"]',
  dateTrigger: 'div.day_start button.btn_pop', // 2026-12-05 사이트 개편으로 a → button (probe/59)
  dateApplyButton: 'button:has-text("적용")',
  resultRow: 'li.tckList',
  reserveTrayButton: 'button.reservbtn',
  reservationDetailUrlFragment: '/ticket/reservation/detail',
  ktxFilterButtonText: 'KTX/KTX-산천',
  blockedTextPattern: /CODE\s*:\s*-?\d+|매크로, 개발자도구/,
  blockedDialogConfirmButton: 'button:has-text("확인")',
  loginErrorTextPattern: /비밀번호|일치하지|확인해|잠금|오류/,
};
