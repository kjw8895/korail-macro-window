// 지금은 desktop.js(기존 notify.js, OS별 분기 긴급 알림) 하나만 재노출한다.
// 나중에 알림 채널을 추가하면(예: 웹훅) 여기서 분기한다 — desktop.js 자체는 안 건드린다.
const { notifyUrgent } = require('./desktop');

module.exports = { notifyUrgent };
