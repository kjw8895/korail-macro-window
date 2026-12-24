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
  // 로그인된 헤더에만 렌더링되는 "로그아웃" 링크 (비로그인이면 a.btnGoLogin). 폭 1024px 이하에서는 CSS로
  // 숨겨질 뿐 DOM에는 그대로 있으므로, 보이는지가 아니라 존재 여부로 판정할 것 (2026-12-24 실측)
  loggedInMarker: 'a.btnGoLogout',
  searchButton: 'button:has-text("열차 조회하기")',
  stationStartTrigger: 'div.ticketWrap div.start',
  stationEndTrigger: 'div.ticketWrap div.end',
  stationSearchInput: 'input[placeholder*="검색"]',
  dateTrigger: 'div.day_start button.btn_pop', // 2026-12-05 사이트 개편으로 a → button (probe/59)
  calendarNextButton: '.slick-slider:has(div.datepicker) button.slick-next',
  hourItem: '.timeSelect li', // 고를 수 있는 시각은 안에 a, 지난 시각은 span.disabled (2026-12-24 실측)
  dateApplyButton: 'button:has-text("적용")',
  resultRow: 'li.tckList',
  reserveTrayButton: 'button.reservbtn',
  reservationDetailUrlFragment: '/ticket/reservation/detail',
  ktxFilterButtonText: 'KTX/KTX-산천',
  blockedTextPattern: /CODE\s*:\s*-?\d+|매크로, 개발자도구/,
  blockedDialogConfirmButton: 'button:has-text("확인")',
  soldOutTextPattern: /잔여석\s*없/, // "예매" 클릭 후 안내 모달 "잔여석없음" (2026-12-24 실측)
  // "통신 중 에러가 발생하였습니다. 잠시 후 다시 이용바랍니다." 안내 팝업 (2026-12-24 실측, 로그인 제출 직후)
  commErrorTextPattern: /통신 중 에러|잠시 후 다시 이용/,
  loginErrorTextPattern: /비밀번호|일치하지|확인해|잠금|오류/,
};
