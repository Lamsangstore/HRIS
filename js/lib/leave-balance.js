// โควตาการลา: สิทธิ์ / ใช้ไป / คงเหลือ — ทุกหน้าที่แสดงโควตาต้องคิดผ่านไฟล์นี้
//
// เคยพัง 2 เรื่อง (หน้า "ประวัติการลา (ทีม)" การ์ดโควตาไม่ตรงกับรายการใบลาข้างล่าง):
//
// 1) "ใช้ไป" อ่านจาก leave_balances.usedHours ซึ่งเป็นตัวนับที่ +/- เอาตอนอนุมัติ/ยกเลิก
//    แต่รายการอ่านจาก leave_requests ตัวนับพลาดครั้งเดียว (อนุมัติแล้วอัปเดตตัวนับ
//    ไม่สำเร็จ, ยกเลิกลาคลอดแล้วไม่คืนสิทธิ์, สองคนกดอนุมัติพร้อมกัน ฯลฯ) ก็เพี้ยนตลอดไป
//    — ใบลากิจที่อนุมัติแล้ว 1 วัน แต่การ์ดบอก "ใช้ 0 วัน"
//    → "ใช้ไป" คิดจากใบลาที่อนุมัติแล้วเสมอ ตัวนับใน Firestore เป็นแค่สำเนา
//      (เขียนทับด้วย usedHoursDoc ทุกครั้งที่อนุมัติ/ยกเลิก)
//
// 2) ชม./วัน ของพนักงานเปลี่ยนกลางปี (เช่น 7 → 8 เพราะ admin เอาเวลาพักออก)
//    ใบลาเต็มวันที่ลาตอน 7 ชม./วัน เก็บไว้ 7 ชม. พอหารด้วย 8 เลยขึ้น "7 ชม." แทน "1 วัน"
//    ลาเต็มวัน 2 ครั้งกลายเป็น "ใช้ 1 วัน 7 ชม."
//    → นับใบลาเป็น "วัน" ด้วย ชม./วัน ของตอนที่ลา (leaveDays) แล้วค่อยแปลงกลับเป็น
//      ชั่วโมงตามตารางปัจจุบัน ส่วนโควตา (totalHours) ต้องปรับตามเมื่อ ชม./วัน เปลี่ยน
//      (rescaleQuotaDoc) เพื่อให้จำนวน "วัน" เท่าเดิม
//
// สิทธิ์ลาเป็นรายปีปฏิทิน (ม.ค.–ธ.ค.) — "ใช้ไป" นับเฉพาะวันลาที่ตกอยู่ในปีที่ถาม
// ทุกฟังก์ชันที่คิดยอดใช้ไปจึงต้องส่ง year มาเสมอ (เทสต์ guards ตรวจทุกจุดที่เรียก)
// ใบลาที่คร่อมปี (เช่น 30 ธ.ค.–2 ม.ค.) แบ่งตามชั่วโมงทำงานที่ตกในแต่ละปี
//
// โควตาแยกปี: leave_balances/{uid}.quotaYears['2027'].<type>.totalHours
// ปีที่ไม่ได้ตั้งไว้ใช้ค่าของปีล่าสุดก่อนหน้า ถ้าไม่มีเลยใช้ <type>.totalHours (ค่าเดิมก่อนแยกปี)
// แล้วค่อยเป็นค่าเริ่มต้นของบริษัท — อ่านผ่าน quotaHoursOf เท่านั้น
//
// ฟังก์ชันในไฟล์นี้บริสุทธิ์ทั้งหมด (ยกเว้นอ่านวันหยุดผ่าน countLeaveWorkDays)
// ไม่แตะ Firestore ไม่แตะ DOM — ดู tests/leave-balance.test.mjs

import { getLeaveTypeInfo } from './leave-types.js?v=20261226a';
import { getDayWorkHours, countLeaveWorkDays, calcLeaveHours } from './leave-hours.js?v=20261226a';

/** ประเภทลาที่มีโควตา (อื่นๆ ไม่นับ) */
export const QUOTA_TYPES = ['sick', 'personal', 'vacation', 'maternity', 'ordain', 'military'];

const round2 = x => Math.round(x * 100) / 100;

// ตัวนับ usedHours ที่เขียนก่อนเริ่มนับรายปี ไม่มี usedYear กำกับ — ทั้งหมดเป็นของปี 2026
// (ระบบเริ่มใช้ มิ.ย. 2026) ปีอื่นถือว่าตัวนับนั้นหมดอายุแล้ว
const LEGACY_USED_YEAR = 2026;

/** ปี ค.ศ. ของวันที่ 'YYYY-MM-DD' */
export function leaveYearOf(ds) {
    return Number(String(ds || '').slice(0, 4));
}

/**
 * สัดส่วนของใบลาที่ตกอยู่ในปี year (0..1)
 * ใบในปีเดียว = 1 / ไม่เกี่ยวกับปีนั้น = 0 / ใบคร่อมปี = ชม.ทำงานที่ตกในปีนั้น ÷ ทั้งใบ
 */
export function yearShare(req, schedule, year) {
    const s = req?.startDate, e = req?.endDate || s;
    if (!s) return 0;
    const ys = `${year}-01-01`, ye = `${year}-12-31`;
    if (e < ys || s > ye) return 0;
    if (s >= ys && e <= ye) return 1;
    const sched = schedule || {};
    const fullDay = req.isHourly === false;
    const st = fullDay ? null : req.startTime, et = fullDay ? null : req.endTime;
    const cs = s < ys ? ys : s, ce = e > ye ? ye : e;
    const whole = calcLeaveHours(s, st, e, et, sched);
    if (whole > 0) {
        return calcLeaveHours(cs, cs === s ? st : null, ce, ce === e ? et : null, sched) / whole;
    }
    // ทั้งช่วงไม่มีชั่วโมงทำงานตามตารางปัจจุบัน → แบ่งตามจำนวนวันในปฏิทิน
    const day = d => Date.parse(d + 'T00:00:00Z') / 864e5;
    return (day(ce) - day(cs) + 1) / (day(e) - day(s) + 1);
}

/** ชม./วัน ของตาราง — ไม่มีตาราง = 8 (ตรงกับ splitDaysHours) */
export function hoursPerDayOf(schedule) {
    return schedule ? getDayWorkHours(schedule) : 8;
}

/**
 * ใบลานี้คิดเป็นกี่ "วัน"
 *  - ใบที่บันทึก hoursPerDay ไว้ (ยื่น/อนุมัติหลังแก้บั๊กนี้) → ชม. ÷ ชม./วัน ของตอนนั้น
 *  - ใบเต็มวันรุ่นเก่า → นับวันทำงานในช่วงที่ลา (ไม่ต้องรู้ว่าตอนนั้นวันละกี่ ชม.)
 *  - ใบรายชั่วโมงรุ่นเก่า → ชม. ÷ ชม./วัน ปัจจุบัน (ไม่มีข้อมูลตอนนั้นให้ใช้)
 */
export function leaveDays(req, schedule) {
    const h = Number(req?.totalHours) || 0;
    if (!(h > 0)) return 0;
    if (req.hoursPerDay > 0) return h / req.hoursPerDay;
    if (req.isHourly === false && req.startDate && req.endDate && schedule) {
        const n = countLeaveWorkDays(req.startDate, req.endDate, schedule);
        if (n > 0) return n;
    }
    return h / hoursPerDayOf(schedule);
}

/** ระยะเวลาของใบลา เป็นชั่วโมงตามตารางปัจจุบัน — ใช้แสดงผลคู่กับ hoursToDisplay */
export function leaveHoursNow(req, schedule) {
    return round2(leaveDays(req, schedule) * hoursPerDayOf(schedule));
}

/**
 * ชั่วโมงที่ใช้ไปในปี year แยกตามประเภท (ตามตารางปัจจุบัน) จากใบลาที่ "อนุมัติแล้ว" เท่านั้น
 * requests ต้องเป็นของพนักงานคนเดียวกับ schedule
 */
export function usedHoursByType(requests, schedule, year) {
    const days = {};
    for (const r of requests || []) {
        if (r.status !== 'approved' || !r.type) continue;
        const share = yearShare(r, schedule, year);
        if (!(share > 0)) continue;
        days[r.type] = (days[r.type] || 0) + leaveDays(r, schedule) * share;
    }
    const hpd = hoursPerDayOf(schedule);
    const out = {};
    for (const [t, d] of Object.entries(days)) out[t] = round2(d * hpd);
    return out;
}

/**
 * สิทธิ์ (ชั่วโมง) ที่ admin ตั้งไว้สำหรับปี year — null ถ้าไม่เคยตั้ง
 * ใช้ค่าของปีล่าสุดที่ตั้งไว้ซึ่งไม่เกินปี year (ตั้งปี 2027 ครั้งเดียว มีผลถึงปีต่อๆ ไป)
 */
export function quotaHoursOf(tid, balance, year) {
    const years = (balance || {}).quotaYears || {};
    const from = Object.keys(years).map(Number)
        .filter(y => y <= year && years[y]?.[tid]?.totalHours != null)
        .sort((a, b) => b - a)[0];
    return (from != null ? years[from][tid].totalHours : balance?.[tid]?.totalHours) ?? null;
}

/**
 * เอกสารตั้งโควตาของปี year — เขียนด้วย setDoc(..., { merge: true }) เท่านั้น
 * daysByType = { sick: 30, ... } ประเภทที่ไม่ใส่มาไม่ถูกแตะ
 * (ห้ามใช้ key แบบ 'sick.totalHours' กับ setDoc — Firestore จะสร้าง field ชื่อมีจุดจริงๆ
 *  เคยพัง: พนักงานใหม่ที่ยังไม่มีเอกสาร กดบันทึกแล้วขึ้นสำเร็จแต่สิทธิ์ไม่มีผล)
 */
export function yearQuotaDoc(daysByType, schedule, year) {
    const hpd = hoursPerDayOf(schedule);
    return { quotaYears: { [year]: Object.fromEntries(
        Object.entries(daysByType).map(([t, d]) => [t, { totalHours: round2(d * hpd) }])) } };
}

/**
 * สิทธิ์ / ใช้ไป / คงเหลือ (ชั่วโมง) ของประเภทลาหนึ่ง ในปี year
 * balance = เอกสาร leave_balances/{uid} (สิทธิ์ของแต่ละปีดู quotaHoursOf)
 * usedMap = ผลของ usedHoursByType ปีเดียวกัน — ส่ง null ถ้าโหลดใบลาไม่สำเร็จ จะใช้
 *           ตัวนับใน Firestore แทน (ดีกว่าโชว์ว่ายังไม่ได้ใช้เลย แล้วพนักงานยื่นลาเกินสิทธิ์)
 *           แต่เฉพาะเมื่อตัวนับเป็นของปีเดียวกัน — ข้ามปีแล้วตัวนับเก่าไม่เกี่ยว
 */
export function quotaFor(tid, balance, usedMap, schedule, year) {
    const b = (balance || {})[tid] || {};
    const totalHours = quotaHoursOf(tid, balance, year);
    const max  = totalHours != null ? totalHours : round2(getLeaveTypeInfo(tid).maxDays * hoursPerDayOf(schedule));
    const storedYear = (balance || {}).usedYear ?? LEGACY_USED_YEAR;
    const used = usedMap ? (usedMap[tid] || 0) : (storedYear === year ? (b.usedHours || 0) : 0);
    return { max, used, rem: Math.max(0, round2(max - used)) };
}

/**
 * ตัวนับ usedHours ของปี year สำหรับเขียนลง leave_balances ด้วย setDoc(..., { merge: true })
 * เขียนทับทุกประเภท (รวมที่ใช้ 0) จะได้ไม่มีค่าค้างจากของเดิม และกำกับ usedYear ไว้
 */
export function usedHoursDoc(requests, schedule, year) {
    const used = usedHoursByType(requests, schedule, year);
    return { usedYear: year, ...Object.fromEntries(QUOTA_TYPES.map(t => [t, { usedHours: used[t] || 0 }])) };
}

/**
 * ชม./วัน เปลี่ยน → ปรับ totalHours ให้จำนวน "วัน" เท่าเดิม
 * (สิทธิ์ลากิจ 3 วัน ตอน 7 ชม./วัน = 21 ชม. → พอเป็น 8 ชม./วัน ต้องเป็น 24 ชม.
 *  ถ้าไม่ปรับจะเหลือ "2 วัน 5 ชม.")
 * คืน null ถ้าไม่ต้องปรับ ไม่งั้นคืนเอกสารสำหรับ setDoc(..., { merge: true })
 */
export function rescaleQuotaDoc(balance, oldHpd, newHpd) {
    if (!(oldHpd > 0) || !(newHpd > 0) || Math.abs(oldHpd - newHpd) < 0.001) return null;
    const out = {};
    for (const t of QUOTA_TYPES) {
        const total = balance?.[t]?.totalHours;
        if (total == null) continue;
        out[t] = { totalHours: round2(total / oldHpd * newHpd) };
    }
    // โควตาที่ตั้งแยกปีไว้ก็ต้องปรับด้วยทุกปี
    for (const [y, types] of Object.entries(balance?.quotaYears || {})) {
        for (const [t, q] of Object.entries(types || {})) {
            if (q?.totalHours == null) continue;
            ((out.quotaYears ||= {})[y] ||= {})[t] = { totalHours: round2(q.totalHours / oldHpd * newHpd) };
        }
    }
    return Object.keys(out).length ? out : null;
}
