// probe/15~17 실측으로 확인한 셀렉터. 사이트 개편 시 여기만 고치면 되도록 한곳에 모은다.
module.exports = {
  popupCloseButton: 'button:has-text("창닫기")',
  dontShowTodayCheckbox: 'text=1일간 그만보기',
  loginIdInput: '#id',
  loginPasswordInput: '#password',
  // 로그인 탭: 탭마다 #id의 maxlength가 다르다 — 회원번호 10, 휴대폰 번호 11, 이메일 제한 없음 (2026-12-24 실측)
  loginTabMember: '.tab_bar button:has-text("회원번호")',
  loginTabPhone: '.tab_bar button:has-text("휴대폰 번호")',
  loginTabEmail: '.tab_bar button:has-text("이메일 주소")',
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
  // "통신 중 에러가 발생하였습니다. 잠시 후 다시 이용바랍니다." 안내 팝업 (2026-12-24 실측, 로그인 제출 직후)
  commErrorTextPattern: /통신 중 에러|잠시 후 다시 이용/,
  loginErrorTextPattern: /비밀번호|일치하지|확인해|잠금|오류/,
};
