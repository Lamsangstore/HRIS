// รันหน้า "ตั้งค่าการลา" (js/pages/leave-admin.js) จริงใน jsdom + Firestore จำลอง
//
// เคยพัง: พนักงานใหม่ที่ยังไม่มี leave_balances กดบันทึกโควตาแล้วขึ้นสำเร็จ แต่ setDoc ได้
// key แบบ 'sick.totalHours' → เป็น field ชื่อมีจุดจริงๆ สิทธิ์ที่ตั้งเลยไม่มีผล
import { writeFileSync, mkdtempSync, readFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, dirname } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { JSDOM } from 'jsdom';
import { makeChecker } from './extract.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const url = (...p) => pathToFileURL(join(HERE, ...p)).href;
const check = makeChecker();
const dom = new JSDOM('<!doctype html><body><div id="root"></div></body>');
globalThis.window = globalThis;
globalThis.document = dom.window.document;
globalThis._publicHolidays = [];
let toasts = [], confirms = [];
Object.assign(globalThis, {
    todayTH: () => '2026-12-26',
    showToast: (m, t) => toasts.push(`${t}:${m}`),
    lsgConfirm: async m => { confirms.push(m); return true; },
    navigateTo: () => {},
});

const src = readFileSync(join(HERE, '..', 'js', 'pages', 'leave-admin.js'), 'utf8')
    .replaceAll('https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js', url('mock-firestore.mjs'))
    .replace(/'\.\.\/lib\/([\w-]+\.js)\?v=[^']+'/g, (_, f) => `'${url('..', 'js', 'lib', f)}'`);
const tmp = join(mkdtempSync(join(tmpdir(), 'leave-admin-')), 'page.mjs');
writeFileSync(tmp, src);
const page = (await import(pathToFileURL(tmp).href)).default;

const S8 = { workDays: [1,2,3,4,5], workStart: '08:00', workEnd: '17:00', breakStart: '12:00', breakMinutes: 60 };
globalThis.__DB = {
    users: {
        old: { uid: 'old', name: 'คนเก่า', role: 'employee' },
        neo: { uid: 'neo', name: 'คนใหม่', role: 'employee' },
        bye: { uid: 'bye', name: 'ลาออก', role: 'employee', status: 'resigned' },
    },
    work_schedules: { old: S8, neo: { ...S8, workEnd: '16:00' } },   // neo = 7 ชม./วัน
    leave_balances: { old: { vacation: { totalHours: 80, usedHours: 8 } } },
    leave_requests: {},
};
const B = () => globalThis.__DB.leave_balances;
const $ = id => document.getElementById(id);

$('root').innerHTML = page.html;
const cleanup = await page.init({ uid: 'admin' }, { role: 'admin' }, {}, 'app');
await new Promise(r => setTimeout(r, 20));
check('ปลายปี: ตั้งทุกคนเลือกปีหน้าไว้ให้', $('bulk-quota-year').value, '2027');

// พนักงานใหม่ไม่มีเอกสารโควตา
await selectAdminEmp('neo');
$('quota-vacation').value = '6';
await saveQuota();
check('พนักงานใหม่: บันทึกครั้งแรกมีผล (6 วัน × 7 ชม.)', B().neo.quotaYears['2026'].vacation.totalHours, 42);
check('พนักงานใหม่: ไม่มี field ชื่อมีจุด', Object.keys(B().neo).filter(k => k.includes('.')), []);
check('โหลดจอใหม่แล้วยังเป็น 6 วัน', $('quota-vacation').value, '6');

// แยกปี
await selectAdminEmp('old');
await setQuotaYear('2027');
check('ปีหน้ายังไม่ตั้ง → แสดงค่าเดิม', $('quota-vacation').value, '10');
$('quota-vacation').value = '12';
await saveQuota();
check('ปีหน้าเป็น 12 วัน', $('quota-vacation').value, '12');
await setQuotaYear('2026');
check('ปีนี้ยังเป็น 10 วัน', $('quota-vacation').value, '10');
check('ไม่แตะค่าเดิมและยอดใช้ไป', B().old.vacation, { totalHours: 80, usedHours: 8 });

const before = structuredClone(B());
$('quota-sick').value = '';
await saveQuota();
check('ช่องว่าง → ไม่บันทึก', [B(), toasts.at(-1).startsWith('error')], [before, true]);

// ตั้งทุกคน
await saveQuotaAll();
check('ตั้งทุกคนโดยไม่กรอกอะไร → ไม่เขียน', [B(), confirms.length], [before, 0]);
$('bulk-quota-personal').value = '5';
await saveQuotaAll();
check('ตั้งทุกคน: คิดตาม ชม./วัน ของแต่ละคน',
      [B().old.quotaYears['2027'].personal.totalHours, B().neo.quotaYears['2027'].personal.totalHours], [40, 35]);
check('ตั้งทุกคน: ประเภทที่เว้นว่างไม่เปลี่ยน', B().old.quotaYears['2027'].vacation.totalHours, 96);
check('ตั้งทุกคน: ไม่รวมคนลาออก', B().bye, undefined);
check('ถามยืนยันพร้อมปี พ.ศ. และจำนวนคน', /ปี 2570 ให้พนักงาน 2 คน/.test(confirms[0]), true);

cleanup();
check.done('หน้าตั้งค่าการลา');
