// รันหน้า "เบิก OT" จริงจาก app.html ใน jsdom + Firestore จำลอง: ย้อนหลัง, ยื่นเพิ่ม, กันเบิกซ้ำ, งวดปิด
import { writeFileSync, mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join, dirname } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { JSDOM } from 'jsdom';
import { slice, makeChecker } from './extract.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const lib = n => pathToFileURL(join(HERE, '..', 'js', 'lib', n)).href;
const check = makeChecker();
const dom = new JSDOM('<!doctype html><body><div id="root"></div></body>');
globalThis.window = globalThis;
globalThis.document = dom.window.document;
globalThis._publicHolidays = [];
const toasts = [];
new Function(slice('const TH_TZ', 'const firebaseConfig'))();
Object.assign(globalThis, {
    todayTH: () => '2026-12-07',
    showToast: (m, t) => toasts.push(`${t}:${m}`),
    lsgConfirm: async () => true,
});
const pageSrc = slice("PAGES['ot-claim'] = {", "PAGES['ot-approve'] = {")
    .replaceAll('https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js',
                pathToFileURL(join(HERE, 'mock-firestore.mjs')).href);
const tmp = join(mkdtempSync(join(tmpdir(), 'ot-page-')), 'page.mjs');
writeFileSync(tmp, `
import { getDayWorkHours, calcAutoOTHours } from '${lib('leave-hours.js')}';
import { workDaySetOn } from '${lib('work-days.js')}';
import { isPeriodClosed, otClaimRange, claimedOtDates, editableOtRequest, classifyOtDay } from '${lib('ot-days.js')}';
const PAGES = {};
${pageSrc}
export default PAGES['ot-claim'];
`);
const page = (await import(pathToFileURL(tmp).href)).default;

const uid = 'u1';
const logs = {};
const clock = (d, i, o, who = uid) => {
    if (i) logs[`${who}${d}i`] = { uid: who, type: 'clock_in',  localDate: d, timestamp: new Date(`${d}T${i}:00+07:00`).toISOString() };
    if (o) logs[`${who}${d}o`] = { uid: who, type: 'clock_out', localDate: d, timestamp: new Date(`${d}T${o}:00+07:00`).toISOString() };
};
// จ.–ศ. ทุกวันตั้งแต่ 2 พ.ย. เข้าออกตรงเวลา แล้วทับวันที่ต้องการทดสอบ
for (let t = Date.parse('2026-11-02T05:00:00Z'); t < Date.parse('2026-12-07T05:00:00Z'); t += 864e5) {
    const d = new Date(t); if (d.getUTCDay() % 6) clock(d.toISOString().slice(0, 10), '08:00', '17:00');
}
clock('2026-11-05', '08:00', '20:00');                      // เกิน 1 เดือน (วันนี้ 7 ธ.ค.)
clock('2026-11-10', '08:00', '19:00');                      // ย้อนหลัง เบิกไปแล้วในงวด พ.ย.
clock('2026-11-12', '08:00', '20:00');                      // ย้อนหลัง ลืมเบิก
clock('2026-11-13', '08:40', '17:00');                      // สาย
delete logs['u12026-11-16o'];                               // ลืมออก
clock('2026-11-21', '09:00', '15:00');                      // เสาร์มาทำงาน
delete logs['u12026-11-24i']; delete logs['u12026-11-24o']; // ลา
clock('2026-12-02', '08:00', '19:00');                      // ในงวด ยื่นไปแล้ว
clock('2026-12-03', '08:00', '19:00');                      // ในงวด ลืมเบิก
clock('2026-12-07', '08:00', null);                         // วันนี้ยังไม่เลิกงาน

globalThis.__DB = {
    work_schedules: { [uid]: { workDays: [1,2,3,4,5], workStart: '08:00', workEnd: '17:00', breakMinutes: 60 } },
    payroll_periods: {
        dec: { periodNo: 12, year: 2026, startDate: '2026-12-01', endDate: '2026-12-31', status: 'draft' },
        nov: { periodNo: 11, year: 2026, startDate: '2026-11-01', endDate: '2026-11-30', status: 'paid' },
    },
    time_logs: logs,
    leave_requests: { l: { uid, status: 'approved', startDate: '2026-11-24', endDate: '2026-11-24' } },
    time_requests: { t: { uid, status: 'pending', date: '2026-11-13' } },
    ot_requests: {
        n: { uid, periodId: 'nov', status: 'approved', rows: [{ date: '2026-11-10', rawHours: 2 }], commItems: [], createdAt: '2026-11-28' },
        d: { uid, periodId: 'dec', status: 'pending',  rows: [{ date: '2026-12-02', rawHours: 2 }], commItems: [{ sales: 9000, pct: 3 }], commTotal: 270, createdAt: '2026-12-04' },
    },
};
const tick = () => new Promise(r => setTimeout(r, 30));
const $ = id => document.getElementById(id);
const cards = () => [...document.querySelectorAll('.ot-card')].map(c =>
    c.dataset.day.slice(5) + (c.querySelector('.ot-chk') ? ' ☑' : ' 🔒') + (/ย้อนหลัง/.test(c.textContent) ? ' ย้อน' : '')
    + (/มาสาย/.test(c.textContent) ? ' สาย' : '') + (/ไม่ได้ลงเวลาออก/.test(c.textContent) ? ' ไม่ครบ' : '')
    + (/ชี้แจงเวลา/.test(c.textContent) ? ' ชี้แจง' : ''));
const pick = d => otToggleDay([...document.querySelectorAll('.ot-card')].findIndex(c => c.dataset.day === d));

$('root').innerHTML = page.html;
await page.init({ uid }, { name: 'ทดสอบ', commRate: 3 }, {}, 'app');
await tick();

check('เลือกงวดที่เปิดอยู่ให้เอง', $('ot-period-sel').value, 'dec');
check('แสดงเฉพาะวันที่เบิกได้/มีปัญหา และย้อนหลังไม่เกิน 1 เดือน', cards(), [
    '11-12 ☑ ย้อน', '11-13 🔒 ย้อน สาย', '11-16 🔒 ย้อน ไม่ครบ ชี้แจง', '11-21 ☑ ย้อน', '12-03 ☑']);
check('ยื่น Commission ไปแล้ว ไม่ให้กรอกซ้ำ', $('ot-comm-section').classList.contains('hidden'), true);

pick('2026-11-13');
check('วันที่มีปัญหาติ๊กไม่ได้', $('ot-selected-count').textContent, 'เลือก OT: 0 วัน');
for (const d of ['2026-11-12', '2026-12-03']) { pick(d); otUpdateHours(d, 2); otUpdateNote(d, 'ปิดงาน'); }
await otSubmit(); await tick();
const added = Object.values(__DB.ot_requests).filter(r => r.periodId === 'dec' && r !== __DB.ot_requests.d);
check('ยื่นเพิ่มเป็นใบใหม่ในงวดที่เปิด ใบเดิมไม่ถูกแตะ',
      [added.length, added[0]?.status, added[0]?.otConverted, added[0]?.rows.map(r => [r.date, r.retro]), added[0]?.commTotal, __DB.ot_requests.d.rows.length],
      [1, 'pending', 4, [['2026-11-12', true], ['2026-12-03', false]], 0, 1]);
check('วันที่ยื่นแล้วหายจากรายการ', cards().map(c => c.slice(0, 5)), ['11-13', '11-16', '11-21']);
check('ปุ่มยื่นกลับมากดได้', $('ot-submit-btn').disabled, false);

// ชั่วโมงวันหยุด (09:00–15:00 = อัตโนมัติ 5 ชม.) ที่แก้เองต้องไม่หายหลังบันทึก Draft
const satHours = () => document.querySelector('.ot-card[data-day="2026-11-21"] input[type=number]')?.value;
pick('2026-11-21');
check('วันหยุดคำนวณชั่วโมงให้', satHours(), '5');
otUpdateAutoHours('2026-11-21', 3.5, 5);
await otSaveDraft(); await tick();
check('บันทึก Draft แล้วชั่วโมงที่แก้เองยังอยู่', [satHours(), $('ot-conv-total').textContent], ['3.5', '5.25 ชม.']);
otResetAutoHours('2026-11-21');
await otSaveDraft(); await tick();
clock('2026-11-21', '09:00', '17:00');
await otLoadPeriod();
check('ไม่ได้แก้เอง → เวลาเปลี่ยนแล้วคำนวณใหม่', satHours(), '7');

// อีกเครื่องยื่นวันเดียวกันไปก่อน
__DB.ot_requests.other = { uid, periodId: 'dec', status: 'pending', rows: [{ date: '2026-11-21' }] };
const before = Object.keys(__DB.ot_requests).length;
await otSubmit(); await tick();
check('กันเบิกซ้ำตอนส่ง', [Object.keys(__DB.ot_requests).length === before, toasts.at(-1)], [true, 'error:⚠️ วันที่ 21/11 เบิกไปแล้ว']);

$('ot-period-sel').value = 'nov';
await otLoadPeriod();
check('งวดปิดแล้วยื่นไม่ได้', [$('ot-table-wrap').classList.contains('hidden'), $('ot-sticky-bar').style.display, /งวดนี้ปิดแล้ว/.test($('ot-claim-status-bar').textContent)], [true, 'none', true]);

check.done('หน้าเบิก OT (app.html)');
