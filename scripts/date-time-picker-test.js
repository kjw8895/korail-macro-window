// core/search.js의 setDateTime() 회귀 테스트. 2026-12-24에 실측한 날짜 선택 창 구조를 흉내 낸 모의
// 페이지만 쓰므로 코레일 서버에는 접속하지 않는다. "지금"은 2026-12-24 13시로 고정돼 있다.
// 실행: node scripts/date-time-picker-test.js [검사할 search.js 경로]
const path = require('node:path');
const { chromium } = require('patchright-core');
const { setDateTime } = require(path.resolve(process.argv[2] || path.join(__dirname, '../core/search.js')));

const html = `<!doctype html><meta charset="utf-8"><style>
body{margin:0} li{list-style:none} .slick-list{overflow:hidden;width:100%} .slick-track{display:flex}
.slick-slide{flex:none} .cal .slick-slide{width:100vw} .datepicker a{display:inline-block;width:40px;height:30px}
.timeSelect .slick-slide{width:84px} .timeSelect li{width:72px;height:37px} .timeSelect li>*{display:block;height:100%}
</style>
<div class="day_start"><button class="btn_pop">출발일 선택</button></div>
<div role="dialog" id="dlg" hidden><ul><li class="active" id="sum"></li></ul>
<div class="cal slick-slider"><button class="slick-arrow slick-prev">Previous</button><div class="slick-list"><div class="slick-track"></div></div><button class="slick-arrow slick-next">Next</button></div>
<div class="timeSelect"><div class="slide_list"><div class="slick-slider"><div class="slick-list"><div class="slick-track"></div></div></div></div></div>
<button id="apply">적용</button></div>
<script>
const months=[[2026,12,31],[2027,1,31],[2027,2,28]], p=n=>String(n).padStart(2,'0');
let cur=0, sel={y:2026,m:12,d:24,h:13};
const cal=document.querySelector('.cal .slick-track'), time=document.querySelector('.timeSelect .slick-track');
function draw(){
  document.querySelector('#sum').textContent=sel.y+'년 '+p(sel.m)+'월 '+p(sel.d)+'일'+p(sel.h)+'시 이후 출발';
  cal.style.transform='translate3d('+(-cur*innerWidth)+'px,0,0)';
  cal.innerHTML=months.map(([y,m,n],i)=>'<div class="slick-slide '+(i===cur?'slick-active slick-current':'')+'"><div><div class="datepicker"><p class="date">'+y+'. '+p(m)+'.</p>'+
    Array.from({length:n},(_,k)=>k+1).map(d=>'<a href="#none" data-k="'+[y,m,d]+'" aria-disabled="'+(i!==cur||(i===0&&d<24)||(i===2&&d>20))+'"><span class="day">'+d+'</span></a>').join('')+'</div></div></div>').join('');
  const today=sel.m===12&&sel.d===24, first=today?13:0;
  time.style.transform='translate3d('+(-first*84)+'px,0,0)';
  time.innerHTML=Array.from({length:24},(_,h)=>'<div class="slick-slide"><div><li>'+(h<first?'<span class="disabled" aria-disabled="true">':'<a href="#none" data-h="'+h+'" aria-disabled="'+(h!==first)+'">')+p(h)+'시'+(h<first?'</span>':'</a>')+'</li></div></div>').join('');
}
document.querySelector('.btn_pop').onclick=()=>{document.querySelector('#dlg').hidden=false;draw()};
document.querySelector('.slick-next').onclick=()=>{if(cur<2){cur++;setTimeout(draw,300)}};
cal.onclick=e=>{const a=e.target.closest('a');if(!a||a.getAttribute('aria-disabled')==='true')return;const[y,m,d]=a.dataset.k.split(',').map(Number);sel={y,m,d,h:m===12&&d===24?13:0};draw()};
time.onclick=e=>{const a=e.target.closest('a');if(a){sel.h=+a.dataset.h;document.querySelector('#sum').textContent='';}};
document.querySelector('#apply').onclick=()=>{document.body.dataset.applied=[sel.y,sel.m,sel.d,sel.h].join('-');document.querySelector('#dlg').hidden=true};
</script>`;

const cases = [
  ['오늘, 지난 시간(11시) → 13시로', [2026, 12, 24, 11], '2026-12-24-13'],
  ['오늘, 화면 기본값(0시) → 13시로', [2026, 12, 24, 0], '2026-12-24-13'],
  ['오늘, 화면 밖 시간(23시)', [2026, 12, 24, 23], '2026-12-24-23'],
  ['내일 11시', [2026, 12, 25, 11], '2026-12-25-11'],
  ['다음 달 2일 9시', [2027, 1, 2, 9], '2027-1-2-9'],
  ['다다음 달 3일 0시', [2027, 2, 3, 0], '2027-2-3-0'],
  ['지난 날짜는 에러', [2026, 12, 20, 9], '에러'],
  ['예매 오픈 전 날짜는 에러', [2027, 2, 25, 9], '에러'],
  ['달력에 없는 달은 에러', [2027, 5, 1, 9], '에러'],
];

(async () => {
  let bad = 0;
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const jobs = [500, 900, 1400].flatMap((width) => cases.map((c) => [width, ...c]));
    const worker = async () => {
      while (jobs.length) {
        const [width, name, [year, month, day, hour], expected] = jobs.shift();
        const page = await browser.newPage({ viewport: { width, height: 860 } });
        page.setDefaultTimeout(3000);
        await page.route('**/*', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: html }));
        await page.goto('http://mock.test/');
        let actual;
        let note = '';
        try {
          const used = await setDateTime(page, { year, month, day, hour });
          actual = await page.evaluate(() => document.body.dataset.applied) // patchright는 격리된 환경이라 window 변수는 안 보인다;
          if (expected !== '에러' && used !== Number(expected.split('-').pop())) note = ` (반환값 ${used})`;
        } catch (err) {
          actual = /^날짜 선택 실패/.test(err.message) ? '에러' : `예상 밖 에러: ${err.message.split('\n')[0]}`;
        }
        const ok = actual === expected && !note;
        if (!ok) bad += 1;
        console.log(`[${ok ? 'ok' : 'fail'}] 폭 ${width}, ${name} → ${actual}${note}`);
        await page.close();
      }
    };
    await Promise.all(Array.from({ length: 5 }, worker));
  } finally {
    await browser.close();
  }
  console.log(bad ? `=== 실패 ${bad}건 ===` : '=== 전부 통과 ===');
  process.exitCode = bad ? 1 : 0;
})();
