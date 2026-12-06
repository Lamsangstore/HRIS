// รันหน้า "การลา & วันหยุด" (PAGES['leave'] ใน app.html) จริงใน jsdom + Firestore จำลอง
//
// เคยพัง: เพิ่ม `const thisYear = ...` ไว้กลาง init แต่ renderQuota() ถูกเรียกตอนโหลดหน้า
// ก่อนถึงบรรทัดนั้น → "Cannot access 'thisYear' before initialization" หน้าการลาเปิดไม่ได้
// ทั้งระบบ — syntax test ผ่าน เทสต์ lib ผ่าน เพราะไม่มีเทสต์ไหนรันหน้านี้จริง
// เทสต์นี้รัน init ของหน้าด้วยโค้ดจริงจาก app.html แล้วเช็คตัวเลขที่ขึ้นบนการ์ด
import { writeFileSync, mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join, dirname } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { JSDOM } from 'jsdom';
import { slice, makeChecker } from './extract.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const lib = n => pathToFileURL(join(HERE, '..', 'js', 'lib', n)).href;
const check = makeChecker();

// ── สภาพแวดล้อมแบบเบราว์เซอร์ ────────────────────────────────────────────────
const dom = new JSDOM('<!doctype html><body><div id="root"></div></body>');
globalThis.window = globalThis;
globalThis.document = dom.window.document;
globalThis._publicHolidays = [];
const TODAY = '2026-12-06';
const toasts = [];
// ตัวช่วยเวลาไทยของจริงจาก app.html (parseDateTH ฯลฯ) แล้วตรึง "วันนี้" ให้ผลไม่ขึ้นกับวันที่รันเทสต์
new Function(slice('const TH_TZ', 'const firebaseConfig'))();
Object.assign(globalThis, {
    todayTH: () => TODAY,
    newDateTH: () => new Date(Date.parse(TODAY + 'T10:00:00Z')),
    showToast: (m, t) => toasts.push(`${t || ''}:${m}`),
    lsgConfirm: async () => true,
    notifyManagersNewLeave: async () => {},
    navigateTo: () => {},
});

// ── ดึงโค้ดหน้าจริงจาก app.html แล้วต่อ import/ตัวแปรที่ app.html มีให้ ────────────
const pageSrc = slice("PAGES['leave'] = {", "PAGES['ot-claim'] = {")
    .replaceAll('https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js',
                pathToFileURL(join(HERE, 'mock-firestore.mjs')).href);
const moduleSrc = `
import { LEAVE_TYPES, getLeaveTypeInfo, colorVariants } from '${lib('leave-types.js')}';
import { isPublicHoliday, getHolidayName } from '${lib('holidays.js')}';
import { hhmmToMins, calcLeaveHours, getDayWorkHours, hoursToDisplay, balanceToDisplay } from '${lib('leave-hours.js')}';
import { quotaFor, usedHoursByType, usedHoursDoc, leaveHoursNow, leaveYearOf, yearShare } from '${lib('leave-balance.js')}';
import { workDaySetOn } from '${lib('work-days.js')}';
import { STATUS_MAP } from '${lib('status-map.js')}';
const PAGES = {};
${pageSrc}
export default PAGES['leave'];
`;
const tmp = join(mkdtempSync(join(tmpdir(), 'leave-page-')), 'page.mjs');
writeFileSync(tmp, moduleSrc);
const page = (await import(pathToFileURL(tmp).href)).default;

// ── ข้อมูล: วันละ 8 ชม. สิทธิ์ลากิจ 6 วัน ตัวนับใน Firestore เพี้ยน (0) ─────────────────
const uid = 'u1';
const req = (type, sd, h, extra = {}) => ({ uid, type, status: 'approved', startDate: sd, endDate: sd,
    isHourly: false, startTime: '08:00', endTime: '17:00', totalHours: h, reason: '-', createdAt: sd, ...extra });
globalThis.__DB = {
    work_schedules: { [uid]: { workDays: [1,2,3,4,5], workStart: '08:00', workEnd: '17:00', breakStart: '12:00', breakMinutes: 60 } },
    leave_balances: { [uid]: { personal: { totalHours: 48, usedHours: 0 }, vacation: { totalHours: 128, usedHours: 0 }, sick: { totalHours: 240, usedHours: 0 } } },
    leave_requests: {
        a: req('personal', '2026-11-19', 8),
        b: req('vacation', '2026-07-17', 4, { isHourly: true, endTime: '12:00' }),
        c: req('vacation', '2025-12-15', 8),      // ปีก่อน — ต้องไม่ถูกนับ
    },
};

document.getElementById('root').innerHTML = page.html;
let initError = null;
try {
    await page.init({ uid }, { name: 'ทดสอบ', role: 'staff' }, {}, 'app');
    await new Promise(r => setTimeout(r, 30));
} catch (e) { initError = e.message; }
check('เปิดหน้าการลาได้ ไม่ error ตอนโหลด', initError, null);

const text = el => (el?.textContent || '').replace(/\s+/g, ' ').trim();
const card = label => text([...document.querySelectorAll('#quota-row .leave-card')].find(c => text(c).startsWith(label)));
check('การ์ดลากิจ: นับจากใบที่อนุมัติ ไม่ใช่ตัวนับที่เพี้ยน', card('ลากิจ'),
      'ลากิจ ปี 2569 คงเหลือ 5 วัน 0 ชม. ใช้ 1 วัน 0 ชม. สิทธิ์ 6 วัน 0 ชม.');
check('การ์ดลาพักร้อน: ไม่นับใบลาปีก่อน', card('ลาพักร้อน'),
      'ลาพักร้อน ปี 2569 คงเหลือ 15 วัน 4 ชม. ใช้ 0 วัน 4 ชม. สิทธิ์ 16 วัน 0 ชม.');
check('ไม่มี toast error ตอนโหลด', toasts.filter(t => t.startsWith('error')), []);

check.done('หน้าการลา (app.html)');
