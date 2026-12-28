// วันไหนเบิก OT ได้ / วันไหนมีปัญหา และเบิกย้อนหลังได้ถึงวันไหน
//
// กฎ:
// - เลือกงวดที่ยังไม่ปิด แล้วเบิกได้ทุกวันในงวดนั้น + ย้อนหลัง 1 เดือนนับจากวันนี้
//   (วันย้อนหลังจ่ายในงวดที่ยื่น เพราะงวดเก่าปิดแล้ว ยื่นเข้าไปก็ไม่ถูกคำนวณเงิน)
// - วันที่อยู่ในคำขอที่รออนุมัติ/อนุมัติแล้ว ไม่ว่างวดไหน เบิกซ้ำไม่ได้
//
// ฟังก์ชันในไฟล์นี้บริสุทธิ์ทั้งหมด — ดู tests/ot-days.test.mjs

export const OT_LATE_GRACE_MIN = 15;  // เกณฑ์ "สาย" เดียวกับหน้าลงเวลา
export const OT_MIN_OVER_MIN   = 30;  // อยู่นอกเวลางานถึงเท่านี้จึงถือว่ามี OT (ช่องกรอกขั้นต่ำ 0.5 ชม.)

const toMin = hhmm => {
    const [h, m] = String(hhmm || '').split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
};

/** วันเดียวกันของเดือนก่อน — ถ้าเดือนก่อนไม่มีวันนั้นใช้วันสุดท้าย (31 มี.ค. → 28 ก.พ.) */
export function oneMonthBefore(ds) {
    const [y, m, d] = ds.split('-').map(Number);
    const last = new Date(Date.UTC(y, m - 1, 0)).getUTCDate();
    return new Date(Date.UTC(y, m - 2, Math.min(d, last))).toISOString().slice(0, 10);
}

/** งวดที่สรุป/จ่ายแล้ว — ยื่น OT เพิ่มไม่ได้ (งวดเก่าที่ไม่มี status ถือเป็นร่าง) */
export function isPeriodClosed(period) {
    return !!period?.status && period.status !== 'draft';
}

/** ช่วงวันที่ให้เลือกในงวดนี้ ไม่รวมวันอนาคต และไม่ก่อนวันเริ่มงาน */
export function otClaimRange(period, today, hiredOn = '') {
    const back = oneMonthBefore(today);
    let from = period.startDate < back ? period.startDate : back;
    if (hiredOn && hiredOn > from) from = hiredOn;
    return { from, to: period.endDate < today ? period.endDate : today };
}

/** วันที่ถูกเบิกไปแล้ว (รออนุมัติ/อนุมัติแล้ว) จากทุกงวด */
export function claimedOtDates(requests, exceptId = null) {
    const out = new Set();
    for (const r of requests) {
        if (r.id === exceptId || (r.status !== 'pending' && r.status !== 'approved')) continue;
        (r.rows || []).forEach(row => out.add(row.date));
    }
    return out;
}

/** คำขอของงวดนี้ที่ยังแก้ได้ (draft/ไม่อนุมัติ) — ไม่มี = ยื่นเป็นคำขอใหม่ */
export function editableOtRequest(requests, periodId) {
    return requests
        .filter(r => r.periodId === periodId && r.status !== 'pending' && r.status !== 'approved')
        .sort((a, b) => (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || ''))[0] || null;
}

/**
 * จัดประเภทวันหนึ่งวัน
 * @param {object} d inTime/outTime 'HH:MM'|null, isOff = วันหยุดทุกแบบ,
 *                   onLeave = มีใบลาอนุมัติ, isToday = ยังไม่จบวัน, start/end = เวลางานของวันนั้น
 * @returns {{claimable, incomplete, late, overMins, show}}
 */
export function classifyOtDay({ inTime, outTime, isOff, onLeave, isToday, start, end }) {
    const hasAny   = !!(inTime || outTime);
    const complete = !!(inTime && outTime);
    // วันนี้ยังไม่ออกงาน = ปกติ ไม่ใช่ลืมลงเวลา / วันหยุดหรือวันลาที่ไม่มาก็ไม่ใช่ปัญหา
    const incomplete = !complete && !isToday && (hasAny || (!isOff && !onLeave));
    const late = !isOff && !onLeave && !!inTime && toMin(inTime) - toMin(start) > OT_LATE_GRACE_MIN;

    let overMins = 0;
    if (complete && !isOff) {
        const inM = toMin(inTime), startM = toMin(start);
        let outM = toMin(outTime), endM = toMin(end);
        if (outM < inM)     outM += 1440;   // ออกงานหลังเที่ยงคืน
        if (endM <= startM) endM += 1440;   // กะข้ามคืน
        const before = startM - inM, after = outM - endM;
        overMins = (before >= OT_MIN_OVER_MIN ? before : 0) + (after >= OT_MIN_OVER_MIN ? after : 0);
    }
    const claimable = complete && (isOff || overMins > 0);
    return { claimable, incomplete, late, overMins, show: claimable || incomplete || late };
}
