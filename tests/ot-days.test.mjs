// กฎเบิก OT: ย้อนหลัง 1 เดือน, วันที่เบิกได้, วันที่มีปัญหา, กันเบิกซ้ำ
import { oneMonthBefore, isPeriodClosed, otClaimRange, claimedOtDates, editableOtRequest, classifyOtDay } from '../js/lib/ot-days.js';
import { makeChecker } from './extract.mjs';
const check = makeChecker();

check('ย้อน 1 เดือนข้ามปี', oneMonthBefore('2026-01-05'), '2025-12-05');
check('31 มี.ค. → 28 ก.พ.', oneMonthBefore('2026-03-31'), '2026-02-28');

const dec = { startDate: '2026-12-01', endDate: '2026-12-31' };
check('ต้นงวด: ย้อนเข้างวดก่อนได้ 1 เดือน', otClaimRange(dec, '2026-12-05'), { from: '2026-11-05', to: '2026-12-05' });
check('หลังสิ้นงวด: วันแรกของงวดยังเบิกได้', otClaimRange(dec, '2027-01-03'), { from: '2026-12-01', to: '2026-12-31' });
check('ไม่ย้อนก่อนวันเริ่มงาน', otClaimRange(dec, '2026-12-05', '2026-11-20').from, '2026-11-20');

check('งวด final/paid = ปิด, draft/ไม่มี status = เปิด',
      ['final', 'paid', 'draft', undefined].map(status => isPeriodClosed({ status })), [true, true, false, false]);

const reqs = [
    { id: 'a', periodId: 'p1', status: 'approved', rows: [{ date: '2026-11-10' }] },
    { id: 'b', periodId: 'p2', status: 'pending',  rows: [{ date: '2026-12-02' }] },
    { id: 'c', periodId: 'p2', status: 'draft',    rows: [{ date: '2026-12-03' }], updatedAt: '2026-12-04' },
    { id: 'd', periodId: 'p2', status: 'rejected', rows: [{ date: '2026-12-04' }], updatedAt: '2026-12-01' },
];
check('เบิกแล้ว = pending+approved ทุกงวด', [...claimedOtDates(reqs)], ['2026-11-10', '2026-12-02']);
check('แก้ได้ = draft/rejected ล่าสุดของงวด', editableOtRequest(reqs, 'p2').id, 'c');
check('งวดที่อนุมัติแล้ว → ยื่นใบใหม่', editableOtRequest(reqs, 'p1'), null);

const day = o => {
    const r = classifyOtDay({ inTime: null, outTime: null, isOff: false, onLeave: false, isToday: false, start: '08:00', end: '17:00', ...o });
    return [r.claimable && 'เบิกได้', r.incomplete && 'ไม่ครบ', r.late && 'สาย', r.overMins].filter(Boolean).join(',') + (r.show ? '' : '-ซ่อน');
};
check('วันปกติ เข้าออกตรงเวลา → ซ่อน', day({ inTime: '07:55', outTime: '17:10' }), '-ซ่อน');
check('อยู่เกิน 30 นาที → เบิกได้', day({ inTime: '08:00', outTime: '17:30' }), 'เบิกได้,30');
check('มาก่อนกะ 1 ชม. → เบิกได้', day({ inTime: '07:00', outTime: '17:00' }), 'เบิกได้,60');
check('สายแต่ทำ OT → เบิกได้+สาย', day({ inTime: '09:25', outTime: '20:30' }), 'เบิกได้,สาย,210');
check('สายอย่างเดียว → แสดงเป็นปัญหา', day({ inTime: '08:16', outTime: '17:00' }), 'สาย');
check('สาย 15 นาทีพอดี → ไม่นับสาย', day({ inTime: '08:15', outTime: '17:00' }), '-ซ่อน');
check('ลืมลงเวลาออก', day({ inTime: '08:00' }), 'ไม่ครบ');
check('ไม่มีบันทึกเลยในวันทำงาน', day({}), 'ไม่ครบ');
check('ลา → ไม่ใช่ปัญหา', day({ onLeave: true }), '-ซ่อน');
check('วันหยุดไม่มาทำงาน → ซ่อน', day({ isOff: true }), '-ซ่อน');
check('วันหยุดมาทำงาน → เบิกได้ ไม่นับสาย', day({ isOff: true, inTime: '10:00', outTime: '15:00' }), 'เบิกได้');
check('วันหยุดลืมลงเวลาออก', day({ isOff: true, inTime: '10:00' }), 'ไม่ครบ');
check('วันนี้ยังไม่ออกงาน → ซ่อน', day({ isToday: true, inTime: '08:00' }), '-ซ่อน');
check('ออกหลังเที่ยงคืน', day({ inTime: '08:00', outTime: '00:30' }), 'เบิกได้,450');
check('กะข้ามคืนออกตรงเวลา → ซ่อน', day({ start: '20:00', end: '05:00', inTime: '20:00', outTime: '05:00' }), '-ซ่อน');

check.done('กฎเบิก OT');
