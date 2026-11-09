// korail-macro/src/config.js 포팅. 로직(필수 env 검증)은 그대로 — 바뀐 건 .env 위치뿐.
//
// 원본은 process.cwd()/.env를 암묵적으로 읽는 dotenv 기본 동작에 의존했는데, 더블클릭으로
// 실행하는 패키징된 exe는 cwd가 "시작 위치" 설정에 따라 달라져서 신뢰할 수 없다
// (SPEC.md 7절). app.getPath('userData') 기준 고정 경로로 바꾼다.
//
// TODO(Phase 5): 지금은 여전히 .env 파일이 있어야 하고 없으면 그냥 throw한다 — 최초 실행
// 다이얼로그로 입력받아 저장하는 방식으로 교체 예정 (SPEC.md 7절). 지금은 포팅만, 재작성 아님.
const path = require('node:path');
const { app } = require('electron');
require('dotenv').config({ path: path.join(app.getPath('userData'), '.env') });

function required(name) {
  const v = process.env[name];
  if (!v) throw new Error(`.env에 ${name}이 없습니다. (${app.getPath('userData')}/.env)`);
  return v;
}

module.exports = {
  KORAIL_ID: required('KORAIL_ID'),
  KORAIL_PW: required('KORAIL_PW'),
};
