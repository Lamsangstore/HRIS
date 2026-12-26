// หน้า "ตั้งค่าการลา" (admin)
//
// ย้ายออกมาจาก app.html — โค้ดเหมือนเดิมทุกบรรทัด
// โหลดแบบ dynamic import ตอนผู้ใช้เปิดหน้านี้เท่านั้น (ดู PAGE_MODULES ใน app.html)
//
// ประเภทลา + ตัวคำนวณชั่วโมง import จาก module / ที่เหลือเป็น global บน window

import { LEAVE_TYPES, colorVariants } from '../lib/leave-types.js?v=20261226b';
import { requestHours, getDayWorkHours, balanceToDisplay, hhmmToMins } from '../lib/leave-hours.js?v=20261226b';
import { QUOTA_TYPES, usedHoursByType, usedHoursDoc, rescaleQuotaDoc, quotaHoursOf, yearQuotaDoc } from '../lib/leave-balance.js?v=20261226b';
import { workDaysOn, workDaysHistoryOf, normalizeWorkDaysHistory } from '../lib/work-days.js?v=20261226b';

export default {
    title: 'ตั้งค่าการลา',
    html: `
<style>
.day-toggle { transition: all .15s; }
.day-toggle.selected { background:var(--ls-panel-900); color:var(--ls-brand-500); border-color:var(--ls-panel-900); }
/* ปุ่มวันทำงาน 7 ปุ่ม: จอใหญ่ขนาดคงที่ / มือถือแบ่งเท่ากันให้อยู่แถวเดียว (เดิม ส. ตกบรรทัด)
   เขียนเองแทน w-full sm:w-10 เพราะ Tailwind CDN เรียงกฎไม่แน่นอน sm: อาจแพ้ */
.wd-chips { display:flex; flex-wrap:wrap; gap:.5rem; }
.wd-chips .day-toggle { width:2.5rem; }
@media (max-width:639px) {
  .wd-chips { display:grid; grid-template-columns:repeat(7,minmax(0,1fr)); gap:.25rem; }
  .wd-chips .day-toggle { width:100%; }
}
</style>
<div class="p-6 lg:p-8 max-w-7xl mx-auto">

  <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
    <div>
      <h2 class="text-xl sm:text-2xl font-black text-slate-800 uppercase tracking-tight">ตั้งค่าการลา</h2>
      <p class="text-sm text-slate-400 font-medium mt-0.5">จัดการตารางงาน โควต้าวันลา และวันหยุดของพนักงานแต่ละคน</p>
    </div>
    <!-- Search -->
    <div class="relative w-full sm:w-72">
      <i class="fa-solid fa-search absolute left-3 top-3 text-slate-400 text-sm"></i>
      <input id="admin-emp-search" oninput="filterAdminEmpList()" type="text" placeholder="ค้นหาพนักงาน..."
        class="w-full border-2 border-slate-200 rounded-xl pl-9 pr-4 py-2.5 text-sm font-medium focus:border-brand-500 focus:outline-none">
    </div>
  </div>

  <!-- Backfill: ซ่อมชั่วโมงลาที่คำนวณด้วยสูตรเก่า (หักพักตามสัดส่วน) -->
  <div class="bg-white rounded-2xl border border-slate-200 p-5 mb-6">
    <div class="flex flex-col sm:flex-row sm:items-center gap-4">
      <div class="flex-1">
        <h3 class="font-black text-slate-800 text-sm uppercase tracking-widest flex items-center gap-2">
          <i class="fa-solid fa-wrench text-brand-500"></i> ซ่อมชั่วโมงลาย้อนหลัง
        </h3>
        <p class="text-[11px] text-slate-400 font-medium mt-1">
          ใบลาที่บันทึกก่อนหน้านี้ถูกหักเวลาพักตามสัดส่วน (เช่น ลาเช้า 08:00–12:00 ได้ 3.56 แทน 4)
          กด "ดูผล" เพื่อตรวจก่อน แล้วค่อยกด "เขียนจริง" — ทำครั้งเดียวพอ
        </p>
      </div>
      <div class="flex gap-2 shrink-0">
        <button onclick="backfillLeaveHours(false)" id="backfill-dry-btn"
          class="bg-slate-100 hover:bg-slate-200 text-slate-700 font-black py-2.5 px-4 rounded-xl transition-all text-sm border-2 border-slate-200">
          <i class="fa-solid fa-magnifying-glass mr-2 text-slate-500"></i> ดูผล (ไม่เขียน)
        </button>
        <button onclick="backfillLeaveHours(true)" id="backfill-apply-btn"
          class="bg-panel-900 hover:bg-panel-800 text-brand-400 font-black py-2.5 px-4 rounded-xl transition-all text-sm">
          <i class="fa-solid fa-database mr-2"></i> เขียนจริง
        </button>
      </div>
    </div>
    <div id="backfill-result" class="hidden mt-4 pt-4 border-t border-slate-100"></div>
  </div>

  <!-- ตั้งโควตาทุกคนพร้อมกัน แยกปี -->
  <div class="bg-white rounded-2xl border border-slate-200 p-5 mb-6">
    <div class="flex items-center justify-between gap-3">
      <h3 class="font-black text-slate-800 text-sm uppercase tracking-widest flex items-center gap-2">
        <i class="fa-solid fa-users text-brand-500"></i> ตั้งโควต้าทุกคน
      </h3>
      <select id="bulk-quota-year" aria-label="ปีของโควต้าที่จะตั้งให้ทุกคน"
        class="border-2 border-slate-200 rounded-xl px-3 py-2 text-sm font-bold focus:border-brand-500 focus:outline-none"></select>
    </div>
    <p class="text-[11px] text-slate-400 font-medium mt-1 mb-4">
      กรอกเป็นวัน ช่องที่เว้นว่างไม่เปลี่ยน · มีผลตั้งแต่ปีที่เลือกไปจนถึงปีที่ตั้งค่าใหม่ · ไม่รวมพนักงานที่ลาออก
    </p>
    <div id="bulk-quota-form" class="grid grid-cols-2 md:grid-cols-3 gap-3"></div>
    <button onclick="saveQuotaAll()" id="bulk-quota-btn"
      class="mt-4 w-full bg-brand-600 hover:bg-brand-700 text-white font-black py-3 rounded-xl transition-all text-sm shadow-md">
      <i class="fa-solid fa-save mr-2"></i> บันทึกให้ทุกคน
    </button>
  </div>

  <div class="grid grid-cols-1 lg:grid-cols-5 gap-6">

    <!-- Employee List (left) -->
    <div class="lg:col-span-2">
      <div class="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div class="px-5 py-4 border-b border-slate-100">
          <h3 class="font-black text-slate-800 text-sm uppercase tracking-widest">รายชื่อพนักงาน</h3>
        </div>
        <div id="admin-emp-list" class="divide-y divide-slate-100 max-h-[65vh] overflow-y-auto">
          <div class="p-6 text-center text-slate-400 text-sm">กำลังโหลด...</div>
        </div>
      </div>
    </div>

    <!-- Settings Panel (right) -->
    <div class="lg:col-span-3" id="admin-right-panel">
      <div class="bg-white rounded-2xl border border-slate-200 p-8 flex flex-col items-center justify-center h-48 text-slate-400">
        <i class="fa-solid fa-arrow-left text-3xl mb-3 opacity-40"></i>
        <p class="font-bold text-sm">เลือกพนักงานจากรายการ</p>
        <p class="text-xs mt-1">เพื่อตั้งค่าตารางงานและโควต้า</p>
      </div>
    </div>
  </div>
</div>`,

    init: async (user, profile, db, APP_ID) => {
        if (profile.role !== 'admin') { navigateTo('home'); return; }
        const { collection, doc, getDoc, setDoc, updateDoc, onSnapshot, getDocs, query, where, writeBatch }
            = await import("https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js");

        let allEmps   = [];
        let selectedEmpUid = null;
        // ประวัติวันทำงานที่กำลังแก้ [{ from:'' | 'YYYY-MM-DD', workDays:[...] }]
        let wdHist = [];
        // สิทธิ์ลาเป็นรายปีปฏิทิน — ตัวนับ usedHours ที่บันทึกเป็นของปีปัจจุบันเสมอ
        const thisYear = () => Number(todayTH().slice(0, 4));
        const DEFAULT_SCHED = { workStart: '08:00', workEnd: '17:00', breakMinutes: 60 };
        const quotaTypes = LEAVE_TYPES.filter(t => t.maxDays > 0);
        // ปีของโควตาที่กำลังดู/แก้รายคน — ตั้งล่วงหน้าได้ 2 ปี
        let quotaYear = thisYear();
        const yearOptions = sel => [0, 1, 2].map(n => thisYear() + n)
            .map(y => `<option value="${y}" ${y === sel ? 'selected' : ''}>ปี ${y + 543}</option>`).join('');

        // ปลายปี (ต.ค. เป็นต้นไป) มักเข้ามาตั้งของปีหน้า
        document.getElementById('bulk-quota-year').innerHTML =
            yearOptions(thisYear() + (Number(todayTH().slice(5, 7)) >= 10 ? 1 : 0));
        document.getElementById('bulk-quota-form').innerHTML = quotaTypes.map(t => `
            <label class="block text-xs font-bold text-slate-500">${t.label}
              <input type="number" id="bulk-quota-${t.id}" min="0" step="0.5" placeholder="ไม่เปลี่ยน"
                class="mt-1 w-full border-2 border-slate-200 rounded-lg px-3 py-2 text-sm font-bold focus:border-brand-500 focus:outline-none">
            </label>`).join('');

        const unsub = onSnapshot(collection(db, 'artifacts', APP_ID, 'public', 'data', 'users'), snap => {
            allEmps = snap.docs.map(d => d.data()).filter(e => e.uid);
            renderEmpList(allEmps);
        });

        function renderEmpList(list) {
            const el = document.getElementById('admin-emp-list');
            if (!el) return;
            if (!list.length) { el.innerHTML = `<div class="p-6 text-center text-slate-400 text-sm">ไม่พบพนักงาน</div>`; return; }
            el.innerHTML = list.map(e => {
                const av = e.photoURL || `https://ui-avatars.com/api/?name=${encodeURIComponent(e.name)}&background=f4f4f5&color=27272a&bold=true`;
                const isActive = e.uid === selectedEmpUid;
                return `
                <button onclick="selectAdminEmp('${e.uid}')" class="w-full flex items-center gap-3 px-5 py-3.5 text-left transition-all hover:bg-slate-50 ${isActive ? 'bg-brand-50 border-l-4 border-brand-500' : ''}">
                  <img src="${av}" onerror="handleImgError(this)" class="w-10 h-10 rounded-xl object-cover border border-slate-200 shrink-0">
                  <div class="min-w-0">
                    <p class="font-bold text-slate-800 text-sm truncate">${e.name}</p>
                    <p class="text-[10px] text-slate-400 font-bold uppercase">${e.employeeCode || e.role}</p>
                    <p class="text-[10px] text-slate-400 truncate">${e.branch || ''}</p>
                  </div>
                  <i class="fa-solid fa-chevron-right text-slate-300 ml-auto shrink-0 text-xs"></i>
                </button>`;
            }).join('');
        }

        window.filterAdminEmpList = () => {
            const q = document.getElementById('admin-emp-search')?.value.toLowerCase();
            renderEmpList(allEmps.filter(e => e.name?.toLowerCase().includes(q) || e.employeeCode?.toLowerCase().includes(q)));
        };

        window.selectAdminEmp = async (uid) => {
            const isNewPick = selectedEmpUid !== uid;   // โหลดซ้ำหลังบันทึก ไม่ต้องเลื่อนจอ
            selectedEmpUid = uid;
            renderEmpList(allEmps.filter(e => {
                const q = document.getElementById('admin-emp-search')?.value.toLowerCase() || '';
                return !q || e.name?.toLowerCase().includes(q) || e.employeeCode?.toLowerCase().includes(q);
            }));
            const emp = allEmps.find(e => e.uid === uid);
            if (!emp) return;
            const year = quotaYear;

            // โหลด schedule, balance และ approved requests พร้อมกัน
            const [schedSnap, balSnap, reqSnap] = await Promise.all([
                getDoc(doc(db, 'artifacts', APP_ID, 'public', 'data', 'work_schedules', uid)),
                getDoc(doc(db, 'artifacts', APP_ID, 'public', 'data', 'leave_balances',  uid)),
                getDocs(query(
                    collection(db, 'artifacts', APP_ID, 'public', 'data', 'leave_requests'),
                    where('uid', '==', uid),
                    where('status', '==', 'approved')
                )),
            ]);

            if (selectedEmpUid !== uid || quotaYear !== year) return;   // ระหว่างโหลดเลือกคน/ปีอื่นไปแล้ว

            const sched = schedSnap.exists() ? schedSnap.data() : { workDays:[1,2,3,4,5], workStart:'08:00', workEnd:'17:00', breakMinutes:60, holidays:[] };
            const balRaw = balSnap.exists() ? balSnap.data() : {};

            // "ใช้ไป" คิดจากใบลาที่อนุมัติแล้วเท่านั้น (source of truth) — ตัวนับ usedHours
            // ใน Firestore เป็นแค่สำเนา เดิมเอาค่าที่มากกว่า ตัวนับที่เพี้ยนสูงเลยไม่เคยหาย
            const usedMap = usedHoursByType(reqSnap.docs.map(d => d.data()), sched, quotaYear);
            const bal = { ...balRaw };
            QUOTA_TYPES.forEach(tid => {
                bal[tid] = { ...(bal[tid] || {}), usedHours: usedMap[tid] || 0 };
            });

            wdHist = workDaysHistoryOf(sched);
            renderAdminPanel(emp, sched, bal);
            if (isNewPick) window.revealOnMobile?.(document.getElementById('admin-right-panel'));   // จอแคบ รายละเอียดอยู่ใต้รายชื่อ
        };

        
        function renderAdminPanel(emp, sched, bal) {
            const panel = document.getElementById('admin-right-panel');
            if (!panel) return;
            const av = emp.photoURL || `https://ui-avatars.com/api/?name=${encodeURIComponent(emp.name)}&background=27272a&color=eab308&bold=true`;
            // คำนวณ hpd จาก schedule จริง
            const hpd = getDayWorkHours(sched);

            panel.innerHTML = `
            <!-- Employee card -->
            <div class="bg-panel-900 text-white rounded-2xl p-5 flex items-center gap-4 mb-5">
              <img src="${av}" onerror="handleImgError(this)" class="w-14 h-14 rounded-2xl object-cover border-2 border-panel-700">
              <div>
                <p class="font-black text-lg">${emp.name}</p>
                <p class="text-brand-400 text-xs font-bold uppercase">${emp.employeeCode || ''} · ${emp.position || emp.role}</p>
                <p class="text-slate-400 text-xs">${emp.branch || ''}</p>
              </div>
            </div>

            <!-- Work Schedule -->
            <div class="bg-white rounded-2xl border border-slate-200 p-6 mb-5">
              <h4 class="font-black text-slate-800 mb-5 flex items-center gap-2 uppercase text-sm tracking-widest">
                <i class="fa-solid fa-calendar-days text-brand-500"></i> ตารางการทำงาน
              </h4>
              <div class="space-y-5">
                <div>
                  <p class="text-xs font-bold text-slate-500 mb-1 uppercase tracking-widest">วันทำงาน</p>
                  <p class="text-[11px] text-slate-400 mb-3 font-medium">
                    เปลี่ยนวันหยุด (เช่น พฤ. → อ.) ให้กด "เปลี่ยนวันทำงานตั้งแต่วันที่" แล้วใส่วันที่มีผล —
                    วันก่อนหน้านั้นยังคิดขาดงาน/โอที/ชั่วโมงลาตามวันทำงานชุดเดิม
                  </p>
                  <div id="wd-hist" class="space-y-3"></div>
                  <button onclick="addWorkDayChange()" type="button"
                    class="mt-3 text-xs font-black text-brand-700 bg-brand-50 hover:bg-brand-100 border-2 border-brand-200 rounded-xl px-3 py-2">
                    <i class="fa-solid fa-plus mr-1"></i> เปลี่ยนวันทำงานตั้งแต่วันที่
                  </button>
                </div>
                <div class="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <div>
                    <label class="block text-xs font-bold text-slate-500 mb-1 uppercase">เวลาเข้างาน</label>
                    <input type="time" id="sched-start" value="${sched.workStart || '08:00'}"
                      class="w-full border-2 border-slate-200 rounded-xl px-3 py-2 text-sm font-bold focus:border-brand-500 focus:outline-none">
                  </div>
                  <div>
                    <label class="block text-xs font-bold text-slate-500 mb-1 uppercase">เวลาออกงาน</label>
                    <input type="time" id="sched-end" value="${sched.workEnd || '17:00'}"
                      class="w-full border-2 border-slate-200 rounded-xl px-3 py-2 text-sm font-bold focus:border-brand-500 focus:outline-none">
                  </div>
                  <div>
                    <label class="block text-xs font-bold text-slate-500 mb-1 uppercase">เริ่มพัก</label>
                    <input type="time" id="sched-break-start" value="${sched.breakStart || '12:00'}"
                      class="w-full border-2 border-slate-200 rounded-xl px-3 py-2 text-sm font-bold focus:border-brand-500 focus:outline-none">
                  </div>
                  <div>
                    <label class="block text-xs font-bold text-slate-500 mb-1 uppercase">พัก (นาที)</label>
                    <input type="number" id="sched-break" value="${sched.breakMinutes ?? 60}" min="0" max="240"
                      class="w-full border-2 border-slate-200 rounded-xl px-3 py-2 text-sm font-bold focus:border-brand-500 focus:outline-none">
                  </div>
                </div>
                <!-- Daily work hours preview -->
                <div class="bg-slate-50 rounded-xl p-3 flex items-center gap-3 border border-slate-200">
                  <i class="fa-solid fa-clock text-brand-500"></i>
                  <p class="text-sm font-bold text-slate-600">
                    ชั่วโมงงาน/วัน: <span id="daily-hrs-preview" class="text-brand-600">${hpd.toFixed(1)} ชม.</span>
                  </p>
                </div>
                <div>
                  <label class="block text-xs font-bold text-slate-500 mb-1 uppercase">วันหยุดพิเศษ (กรอก YYYY-MM-DD คั่นด้วย ,)</label>
                  <textarea id="sched-holidays" rows="2" placeholder="2026-04-06, 2026-04-07, ..."
                    class="w-full border-2 border-slate-200 rounded-xl px-3 py-2 text-sm font-medium focus:border-brand-500 focus:outline-none resize-none">${(sched.holidays||[]).join(', ')}</textarea>
                </div>
                <button onclick="saveSchedule()" class="w-full bg-panel-900 hover:bg-panel-800 text-brand-400 font-black py-3 rounded-xl transition-all text-sm uppercase tracking-widest">
                  <i class="fa-solid fa-save mr-2"></i> บันทึกตารางงาน
                </button>
              </div>
            </div>

            <!-- Leave Quota -->
            <div class="bg-white rounded-2xl border border-slate-200 p-6">
              <div class="flex items-center justify-between gap-3 mb-1">
                <h4 class="font-black text-slate-800 flex items-center gap-2 uppercase text-sm tracking-widest">
                  <i class="fa-solid fa-sliders text-brand-500"></i> โควต้าวันลาประจำปี
                </h4>
                <select id="quota-year" onchange="setQuotaYear(this.value)" aria-label="ปีของโควต้า"
                  class="border-2 border-slate-200 rounded-xl px-3 py-2 text-sm font-bold focus:border-brand-500 focus:outline-none">${yearOptions(quotaYear)}</select>
              </div>
              <p class="text-[11px] text-slate-400 mb-5 font-medium">
                คำนวณจาก <span class="font-black text-brand-600">${hpd.toFixed(1)} ชม./วัน</span>
                (${sched.workStart||'08:00'} – ${sched.workEnd||'17:00'} พัก ${sched.breakStart||'12:00'} ${sched.breakMinutes??60} นาที)
              </p>
              <div class="space-y-4" id="quota-form">
                ${LEAVE_TYPES.filter(t => t.maxDays > 0).map(t => {
                    const b        = bal[t.id] || {};
                    const cv       = colorVariants(t.color);
                    const usedHrs  = b.usedHours  || 0;
                    const totalHours = quotaHoursOf(t.id, bal, quotaYear);   // null = ยังไม่เคยตั้ง
                    const totalHrs = totalHours != null ? totalHours : (t.maxDays * hpd);
                    // แปลง ชม. → วัน เพื่อแสดงใน input (ช่องนี้ต้องเป็นตัวเลขวันล้วน เพราะอ่านค่ากลับไปคำนวณ)
                    const totalDays = Math.round(totalHrs / hpd * 10) / 10;
                    const remHrs    = Math.max(0, totalHrs - usedHrs);
                    // สิทธิ์ที่ตั้งเป็นวันต้องหารลงตัวทีละครึ่งวัน ถ้าไม่ลงตัว = ตั้งไว้ตอน ชม./วัน
                    // ยังเป็นค่าอื่น แล้วตารางงานถูกแก้ทีหลังโดยไม่ได้ปรับโควต้าตาม
                    const oddDays = totalHours != null && totalHrs > 0
                        && Math.abs(totalHrs / hpd * 2 - Math.round(totalHrs / hpd * 2)) > 0.02;
                    return `
                    <div class="p-3 bg-slate-50 rounded-xl border border-slate-200">
                      <div class="flex items-center gap-3 mb-2">
                        <div class="w-9 h-9 rounded-xl ${cv.bg} flex items-center justify-center shrink-0">
                          <i class="fa-solid ${t.icon} ${cv.text} text-sm"></i>
                        </div>
                        <div class="flex-1 min-w-0">
                          <p class="font-bold text-slate-800 text-sm">${t.label}</p>
                          <div class="flex gap-3 text-[10px] text-slate-400 mt-0.5 flex-wrap">
                            <span>ใช้ <span class="font-black text-slate-600">${balanceToDisplay(usedHrs, sched)}</span></span>
                            <span>คงเหลือ <span class="font-black ${remHrs <= 0 ? 'text-red-500' : 'text-green-600'}">${balanceToDisplay(remHrs, sched)}</span></span>
                            <span>จาก <span class="font-black">${balanceToDisplay(totalHrs, sched)}</span></span>
                          </div>
                        </div>
                        <div class="flex items-center gap-2 shrink-0">
                          <label class="text-xs text-slate-500 font-bold whitespace-nowrap">สิทธิ์ (วัน)</label>
                          <input type="number" id="quota-${t.id}"
                            value="${totalDays}"
                            min="0" step="0.5"
                            class="w-20 border-2 border-slate-200 rounded-lg px-2 py-1.5 text-sm font-black text-center focus:border-brand-500 focus:outline-none">
                        </div>
                      </div>
                      ${oddDays ? `<p class="text-[10px] text-orange-600 font-bold mb-2">
                        <i class="fa-solid fa-triangle-exclamation mr-1"></i>สิทธิ์ไม่ลงตัวเป็นวัน (${balanceToDisplay(totalHrs, sched)})
                        — น่าจะตั้งไว้ตอนที่ ชม./วัน ยังไม่ใช่ ${hpd.toFixed(1)} ให้กรอกจำนวนวันที่ถูกต้องแล้วกด "บันทึกโควต้าวันลา"
                      </p>` : ''}
                      ${totalHrs > 0 ? (() => {
                        const pct2 = Math.min(100, Math.round(usedHrs/totalHrs*100));
                        const barC = pct2 >= 100 ? 'bg-red-400' : pct2 >= 80 ? 'bg-orange-400' : 'bg-green-400';
                        return `<div class="w-full bg-slate-200 rounded-full h-1.5"><div class="h-1.5 rounded-full ${barC}" style="width:${pct2}%"></div></div>
                                <p class="text-right text-[9px] text-slate-400 font-bold mt-0.5">${pct2}% ใช้แล้ว</p>`;
                      })() : ''}
                    </div>`;
                }).join('')}
              </div>
              <p class="text-[10px] text-slate-400 mt-3 text-center font-medium">
                กรอกเป็น "วัน" — ระบบแปลงเป็นชั่วโมงอัตโนมัติตาม schedule<br>
                มีผลตั้งแต่ปี ${quotaYear + 543} ไปจนถึงปีที่ตั้งค่าใหม่ ไม่กระทบปีก่อนหน้า
              </p>
              <div class="mt-4 flex gap-3">
                <button onclick="recalcUsedHours()" class="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-black py-3 rounded-xl transition-all text-sm border-2 border-slate-200">
                  <i class="fa-solid fa-rotate mr-2 text-slate-500"></i> คำนวณจากประวัติการลา
                </button>
                <button onclick="saveQuota()" class="flex-1 bg-brand-600 hover:bg-brand-700 text-white font-black py-3 rounded-xl transition-all text-sm shadow-md">
                  <i class="fa-solid fa-save mr-2"></i> บันทึกโควต้าวันลา
                </button>
              </div>
            </div>`;

            // Bind daily hours preview (อัปเดตทันทีเมื่อเปลี่ยนเวลา/พัก)
            function updateDailyPreview() {
                const s = document.getElementById('sched-start')?.value || '08:00';
                const e = document.getElementById('sched-end')?.value   || '17:00';
                const b = Number(document.getElementById('sched-break')?.value) || 0;
                const [sh, sm] = s.split(':').map(Number);
                const [eh, em] = e.split(':').map(Number);
                const mins = (eh * 60 + em) - (sh * 60 + sm) - b;
                const el = document.getElementById('daily-hrs-preview');
                if (el) el.textContent = mins > 0 ? `${(mins/60).toFixed(1)} ชม.` : '-';
            }
            ['sched-start','sched-end','sched-break'].forEach(id =>
                document.getElementById(id)?.addEventListener('input', updateDailyPreview)
            );
            renderWorkDayHistory();
        }

        function renderWorkDayHistory() {
            const el = document.getElementById('wd-hist');
            if (!el) return;
            const DAY_NAMES = ['อา','จ','อ','พ','พฤ','ศ','ส'];
            const today = todayTH();
            // แถวที่มีผลวันนี้ = แถวที่วันที่มีผลล่าสุดแต่ไม่เกินวันนี้ (แถวแรกคือตั้งแต่เริ่มงาน)
            let currentIdx = 0;
            wdHist.forEach((h, i) => {
                if (i > 0 && h.from && h.from <= today && h.from >= (wdHist[currentIdx].from || '')) currentIdx = i;
            });
            el.innerHTML = wdHist.map((h, i) => {
                const chips = [0,1,2,3,4,5,6].map(d => `<button type="button" onclick="toggleWorkDay(${i},${d})"
                    class="day-toggle h-10 rounded-xl border-2 border-slate-200 font-black text-xs text-slate-500 ${h.workDays.includes(d) ? 'selected' : ''}">
                    ${DAY_NAMES[d]}</button>`).join('');
                const isCurrent = i === currentIdx;
                const label = i === 0
                    ? `<span class="text-xs font-black text-slate-600">ตั้งแต่เริ่มงาน</span>`
                    : `<span class="text-xs font-black text-slate-600">ตั้งแต่</span>
                       <input type="date" value="${h.from}" onchange="setWorkDayFrom(${i}, this.value)"
                         class="border-2 border-slate-200 rounded-lg px-2 py-1 text-xs font-bold focus:border-brand-500 focus:outline-none">
                       <button type="button" onclick="removeWorkDayChange(${i})" title="ลบช่วงนี้"
                         class="ml-auto text-slate-400 hover:text-red-500 text-sm"><i class="fa-solid fa-trash-can"></i></button>`;
                return `<div class="p-3 rounded-xl border-2 ${isCurrent ? 'border-brand-300 bg-brand-50/40' : 'border-slate-200'}">
                    <div class="flex items-center gap-2 mb-2 flex-wrap">${label}
                      ${isCurrent ? '<span class="text-[9px] font-black bg-brand-500 text-slate-900 px-1.5 py-0.5 rounded">ใช้อยู่ตอนนี้</span>' : ''}
                    </div>
                    <div class="wd-chips">${chips}</div>
                </div>`;
            }).join('');
        }

        window.toggleWorkDay = (i, d) => {
            const h = wdHist[i];
            if (!h) return;
            h.workDays = h.workDays.includes(d) ? h.workDays.filter(x => x !== d) : [...h.workDays, d].sort();
            renderWorkDayHistory();
        };
        window.addWorkDayChange = () => {
            const last = wdHist[wdHist.length - 1];
            wdHist.push({ from: todayTH(), workDays: [...(last ? last.workDays : [1,2,3,4,5])] });
            renderWorkDayHistory();
        };
        window.removeWorkDayChange = (i) => {
            if (i <= 0) return;
            wdHist.splice(i, 1);
            renderWorkDayHistory();
        };
        window.setWorkDayFrom = (i, v) => {
            if (wdHist[i]) wdHist[i].from = v;
            renderWorkDayHistory();
        };

        window.saveSchedule = async () => {
            if (!selectedEmpUid) return;
            const history = normalizeWorkDaysHistory(wdHist);
            if (!history) {
                showToast('❌ ช่วงเปลี่ยนวันทำงานต้องใส่วันที่มีผล และห้ามซ้ำกัน', 'error');
                return;
            }
            const payload = {
                // workDays = ชุดที่ใช้วันนี้ (ของเดิมที่ยังอ่าน field นี้ตรงๆ จะได้ค่าถูก)
                // workDaysHistory = ทุกช่วง ใช้ตัดสินวันในอดีต
                workDays: workDaysOn({ workDaysHistory: history }, todayTH()),
                workDaysHistory: history,
                workStart: document.getElementById('sched-start')?.value || '08:00',
                workEnd:   document.getElementById('sched-end')?.value   || '17:00',
                breakStart:   document.getElementById('sched-break-start')?.value || '12:00',
                // ห้ามใช้ `|| 60` เพราะ 0 เป็น falsy → พัก 0 นาที (ไม่พัก) จะกลายเป็น 60
                // ช่องว่างจริงๆ ค่อยใช้ค่าตั้งต้น 60 กันเผลอลบทิ้ง
                breakMinutes: (() => {
                    const raw = (document.getElementById('sched-break')?.value ?? '').trim();
                    if (raw === '') return 60;
                    return Math.max(0, Math.floor(Number(raw) || 0));
                })(),
                holidays: (document.getElementById('sched-holidays')?.value || '')
                    .split(',').map(s => s.trim()).filter(Boolean),
                updatedAt: new Date().toISOString(),
            };
            // เวลาพักต้องอยู่ในช่วงเวลาทำงาน ไม่งั้นชั่วโมงลาเต็มวันจะไม่ตรงกับ ชม./วัน
            if (payload.breakMinutes > 0) {
                const bs = hhmmToMins(payload.breakStart);
                if (bs < hhmmToMins(payload.workStart) || bs + payload.breakMinutes > hhmmToMins(payload.workEnd)) {
                    showToast('❌ ช่วงเวลาพักต้องอยู่ภายในเวลาเข้า–ออกงาน', 'error');
                    return;
                }
            }
            try {
                const uid      = selectedEmpUid;
                const schedRef = doc(db, 'artifacts', APP_ID, 'public', 'data', 'work_schedules', uid);
                const balRef   = doc(db, 'artifacts', APP_ID, 'public', 'data', 'leave_balances', uid);
                const [oldSnap, balSnap] = await Promise.all([getDoc(schedRef), getDoc(balRef)]);
                const oldSched = oldSnap.exists() ? oldSnap.data() : { workStart:'08:00', workEnd:'17:00', breakMinutes:60 };
                const newSched = { ...oldSched, ...payload };
                const oldHpd = getDayWorkHours(oldSched);
                const newHpd = getDayWorkHours(newSched);

                // ชม./วัน เปลี่ยน → โควตาที่เก็บเป็นชั่วโมงต้องปรับตาม ให้จำนวน "วัน" เท่าเดิม
                // (เคยพัง: เอาเวลาพักออก 7 → 8 ชม./วัน สิทธิ์ลากิจ 3 วันกลายเป็น "2 วัน 5 ชม.")
                // ตัวนับ usedHours ก็คิดใหม่ตามตารางใหม่ไปพร้อมกัน — เขียนใน batch เดียวกับตาราง
                const rescaled = balSnap.exists() ? rescaleQuotaDoc(balSnap.data(), oldHpd, newHpd) : null;
                const b = writeBatch(db);
                b.set(schedRef, payload, { merge: true });
                if (rescaled) {
                    const apprSnap = await getDocs(query(
                        collection(db, 'artifacts', APP_ID, 'public', 'data', 'leave_requests'),
                        where('uid', '==', uid), where('status', '==', 'approved')));
                    const used = usedHoursDoc(apprSnap.docs.map(d => d.data()), newSched, thisYear());
                    const balDoc = { usedYear: used.usedYear };
                    QUOTA_TYPES.forEach(t => { balDoc[t] = { ...used[t], ...(rescaled[t] || {}) }; });
                    if (rescaled.quotaYears) balDoc.quotaYears = rescaled.quotaYears;
                    b.set(balRef, balDoc, { merge: true });
                }
                await b.commit();
                wdHist = workDaysHistoryOf(payload);
                renderWorkDayHistory();
                if (rescaled) {
                    showToast(`✅ บันทึกตารางงานแล้ว · ชม./วัน ${oldHpd.toFixed(1)} → ${newHpd.toFixed(1)} ปรับโควต้าให้จำนวนวันเท่าเดิม`, 'success');
                    if (selectedEmpUid === uid) await selectAdminEmp(uid);   // ตัวเลขโควต้าบนจอเป็นของเก่า
                } else {
                    showToast('✅ บันทึกตารางงานแล้ว', 'success');
                }
            } catch (e) { showToast('❌ ' + e.message, 'error'); }
        };

       
        window.recalcUsedHours = async () => {
            if (!selectedEmpUid) return;
            const btn = document.querySelector('button[onclick="recalcUsedHours()"]');
            if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-2"></i> กำลังคำนวณ...'; }
            try {
                // ดึง approved requests ทั้งหมดของพนักงานคนนี้
                const reqSnap = await getDocs(query(
                    collection(db, 'artifacts', APP_ID, 'public', 'data', 'leave_requests'),
                    where('uid', '==', selectedEmpUid),
                    where('status', '==', 'approved')
                ));
                // รวมแยกตามประเภท — สูตรเดียวกับทุกหน้า (leave-balance.js)
                const schedSnap2 = await getDoc(doc(db, 'artifacts', APP_ID, 'public', 'data', 'work_schedules', selectedEmpUid));
                const empSched2 = schedSnap2.exists() ? schedSnap2.data() : { workStart:'08:00', workEnd:'17:00', breakMinutes:60 };
                const usedDoc = usedHoursDoc(reqSnap.docs.map(d => d.data()), empSched2, thisYear());
                // อ่าน balance ปัจจุบัน
                const balRef = doc(db, 'artifacts', APP_ID, 'public', 'data', 'leave_balances', selectedEmpUid);
                const balSnap = await getDoc(balRef);
                if (balSnap.exists()) {
                    await setDoc(balRef, usedDoc, { merge: true });   // merge = แตะแค่ usedHours
                } else {
                    // doc ไม่มีเลย — สร้างใหม่
                    const hpd2 = getDayWorkHours(empSched2);
                    const initDoc = { usedYear: usedDoc.usedYear };
                    LEAVE_TYPES.filter(t => t.maxDays > 0).forEach(t => {
                        initDoc[t.id] = { totalHours: Math.round(t.maxDays * hpd2 * 100)/100, usedHours: usedDoc[t.id]?.usedHours || 0 };
                    });
                    await setDoc(balRef, initDoc);
                }
                // reload panel
                const emp = allEmps.find(e => e.uid === selectedEmpUid);
                if (emp) await selectAdminEmp(selectedEmpUid);
                const total = QUOTA_TYPES.reduce((a, t) => a + usedDoc[t].usedHours, 0);
                showToast(`✅ ปี ${thisYear() + 543}: ใช้ไปรวม ${total.toFixed(1)} ชม. (จากใบที่อนุมัติทั้งหมด ${reqSnap.size} ใบ)`, 'success');
            } catch(e) {
                showToast('❌ ' + e.message, 'error');
            } finally {
                if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-rotate mr-2 text-slate-500"></i> คำนวณจากประวัติการลา'; }
            }
        };

        // คำนวณ totalHours ของใบลาทุกใบใหม่ด้วยสูตรปัจจุบัน (หักพักเฉพาะส่วนที่คาบเกี่ยวจริง)
        // apply=false → แค่แสดงผลว่าจะเปลี่ยนอะไรบ้าง, apply=true → เขียนลง Firestore แล้วปรับ usedHours
        window.backfillLeaveHours = async (apply) => {
            const btnId = apply ? 'backfill-apply-btn' : 'backfill-dry-btn';
            const btn = document.getElementById(btnId);
            const orig = btn ? btn.innerHTML : '';
            const out = document.getElementById('backfill-result');
            if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-2"></i> กำลังคำนวณ...'; }
            try {
                const reqCol = collection(db, 'artifacts', APP_ID, 'public', 'data', 'leave_requests');
                const reqSnap = await getDocs(reqCol);

                // โหลด schedule ของแต่ละ uid ครั้งเดียว
                const uids = [...new Set(reqSnap.docs.map(d => d.data().uid).filter(Boolean))];
                const schedOf = {};
                await Promise.all(uids.map(async uid => {
                    const s = await getDoc(doc(db, 'artifacts', APP_ID, 'public', 'data', 'work_schedules', uid));
                    schedOf[uid] = s.exists() ? s.data()
                        : { workDays:[1,2,3,4,5], workStart:'08:00', workEnd:'17:00', breakStart:'12:00', breakMinutes:60, holidays:[] };
                }));

                // หาใบที่ค่าเปลี่ยน
                //
                // ⚠️ คำนวณด้วย schedule ปัจจุบันของพนักงาน ซึ่งอาจไม่ใช่ตารางที่เขาใช้
                // ตอนลาจริง (ระบบไม่ได้เก็บตารางย้อนหลัง) ถ้า admin เคยแก้เวลาทำงาน
                // ใบลาที่ยื่นก่อนหน้านั้นจะถูกคำนวณด้วยเวลาใหม่ = ผิดจากของจริง
                // จึงข้ามใบที่ตารางถูกแก้ทีหลัง แล้วรายงานแยกให้ admin ตัดสินใจเอง
                const diffs = [], skipped = [];
                reqSnap.docs.forEach(d => {
                    const r = d.data();
                    if (!r.uid || !r.startDate || !r.endDate) return;
                    const sched = schedOf[r.uid];
                    const fresh = requestHours(r, sched);
                    const old = r.totalHours ?? 0;
                    if (Math.abs(fresh - old) <= 0.005) return;

                    const row = { id: d.id, uid: r.uid, name: r.employeeName || r.uid,
                                  date: r.startDate, time: `${r.startTime || '-'}–${r.endTime || '-'}`,
                                  status: r.status, old, fresh };

                    // ตารางถูกแก้หลังวันที่ลา → เชื่อค่าที่คำนวณใหม่ไม่ได้
                    const schedChanged = (sched?.updatedAt || '').slice(0, 10);
                    if (schedChanged && schedChanged > r.endDate) { skipped.push(row); return; }
                    diffs.push(row);
                });

                if (!diffs.length) {
                    if (out) {
                        out.classList.remove('hidden');
                        out.innerHTML = `<p class="text-sm font-bold text-emerald-600"><i class="fa-solid fa-circle-check mr-2"></i>
                            ตรวจ ${reqSnap.size} ใบ — ถูกต้องทั้งหมดแล้ว ไม่มีอะไรต้องแก้</p>`;
                    }
                    showToast(`✅ ตรวจ ${reqSnap.size} ใบ ไม่พบที่ต้องแก้`, 'success');
                    return;
                }

                // ตารางสรุป
                const rows = diffs.map(x => `
                    <tr class="border-b border-slate-100">
                      <td class="py-2 pr-3 font-bold text-slate-700">${x.name}</td>
                      <td class="py-2 pr-3 text-slate-500">${x.date} ${x.time}</td>
                      <td class="py-2 pr-3 text-slate-400">${x.status}</td>
                      <td class="py-2 pr-3 text-right text-red-500 font-bold">${x.old.toFixed(2)}</td>
                      <td class="py-2 pr-3 text-right text-emerald-600 font-black">${x.fresh.toFixed(2)}</td>
                    </tr>`).join('');
                if (out) {
                    out.classList.remove('hidden');
                    out.innerHTML = `
                      <p class="text-sm font-black text-slate-700 mb-2">
                        ${apply ? 'เขียนแล้ว' : 'จะแก้'} ${diffs.length} ใบ (จากทั้งหมด ${reqSnap.size} ใบ)
                        ${apply ? '' : '<span class="text-slate-400 font-medium">— ยังไม่ได้เขียนลงฐานข้อมูล</span>'}
                      </p>
                      <div class="overflow-x-auto max-h-64 overflow-y-auto">
                        <table class="w-full text-xs">
                          <thead class="text-[10px] uppercase text-slate-400 font-black">
                            <tr class="border-b-2 border-slate-200">
                              <th class="text-left py-2 pr-3">พนักงาน</th>
                              <th class="text-left py-2 pr-3">วันที่/เวลา</th>
                              <th class="text-left py-2 pr-3">สถานะ</th>
                              <th class="text-right py-2 pr-3">เดิม</th>
                              <th class="text-right py-2 pr-3">ใหม่</th>
                            </tr>
                          </thead>
                          <tbody>${rows}</tbody>
                        </table>
                      </div>`;
                }

                if (skipped.length && out) {
                    out.innerHTML += `
                      <div class="mt-4 pt-3 border-t border-slate-100">
                        <p class="text-xs font-black text-orange-600 mb-1">
                          <i class="fa-solid fa-triangle-exclamation mr-1"></i>
                          ข้าม ${skipped.length} ใบ — ตารางงานถูกแก้หลังวันที่ลา
                        </p>
                        <p class="text-[11px] text-slate-400 font-medium mb-2">
                          ระบบไม่ได้เก็บตารางงานย้อนหลัง จึงคำนวณใบพวกนี้ใหม่ไม่ได้อย่างถูกต้อง
                          ถ้าตัวเลขเดิมผิดจริง ให้แก้มือในหน้าอนุมัติการลา
                        </p>
                        <div class="text-[11px] text-slate-500 space-y-0.5">
                          ${skipped.map(x => `<div>${x.name} · ${x.date} ${x.time} · เดิม ${x.old.toFixed(2)} → คำนวณใหม่ได้ ${x.fresh.toFixed(2)}</div>`).join('')}
                        </div>
                      </div>`;
                }

                if (!apply) {
                    showToast(`🔍 พบ ${diffs.length} ใบที่ต้องแก้${skipped.length ? ` (ข้าม ${skipped.length})` : ''} — ตรวจแล้วกด "เขียนจริง"`, 'success');
                    return;
                }

                // เขียนทีเดียวด้วย batch — ถ้าเขียนทีละใบแล้วหลุดกลางทาง
                // totalHours จะอัปเดตบางส่วนแต่ usedHours ยังไม่ถูกปรับ = โควตาเพี้ยน
                // (batch จำกัด 500 ops จึงแบ่งเป็นชุด)
                const stamp = new Date().toISOString();
                for (let i = 0; i < diffs.length; i += 450) {
                    const b = writeBatch(db);
                    diffs.slice(i, i + 450).forEach(x => {
                        b.update(doc(db, 'artifacts', APP_ID, 'public', 'data', 'leave_requests', x.id),
                                 { totalHours: x.fresh, hoursPerDay: getDayWorkHours(schedOf[x.uid]), backfilledAt: stamp });
                    });
                    await b.commit();
                }

                // ปรับ usedHours ของคนที่ได้รับผลกระทบ — รวมใหม่จากใบที่อนุมัติแล้วทั้งหมด
                const affected = [...new Set(diffs.map(x => x.uid))];
                for (const uid of affected) {
                    const fixed = reqSnap.docs.filter(d => d.data().uid === uid).map(d => {
                        const x = diffs.find(y => y.id === d.id);
                        return x ? { ...d.data(), totalHours: x.fresh, hoursPerDay: getDayWorkHours(schedOf[uid]) } : d.data();
                    });
                    const balRef = doc(db, 'artifacts', APP_ID, 'public', 'data', 'leave_balances', uid);
                    const balSnap = await getDoc(balRef);
                    if (!balSnap.exists()) continue; // ไม่มี balance ก็ข้าม ให้ไปกด "คำนวณจากประวัติการลา" ทีหลัง
                    await setDoc(balRef, usedHoursDoc(fixed, schedOf[uid], thisYear()), { merge: true });
                }

                showToast(`✅ แก้ ${diffs.length} ใบ · ปรับโควต้า ${affected.length} คน`, 'success');
                if (selectedEmpUid) await selectAdminEmp(selectedEmpUid);
            } catch (e) {
                showToast('❌ ' + e.message, 'error');
            } finally {
                if (btn) { btn.disabled = false; btn.innerHTML = orig; }
            }
        };

        // อ่านช่องกรอก "วัน" — คืน null ถ้ามีช่องที่ไม่ใช่ตัวเลข 0 ขึ้นไป / ช่องว่างไม่ใส่ในผลลัพธ์
        function readQuotaDays(prefix) {
            const days = {};
            for (const t of quotaTypes) {
                const el = document.getElementById(prefix + t.id);
                if (!el || el.validity?.badInput) return null;
                if (el.value.trim() === '') continue;
                const d = Number(el.value);
                if (!Number.isFinite(d) || d < 0) return null;
                days[t.id] = d;
            }
            return days;
        }

        window.setQuotaYear = async (y) => {
            quotaYear = Number(y);
            if (selectedEmpUid) await selectAdminEmp(selectedEmpUid);
        };

        window.saveQuota = async () => {
            if (!selectedEmpUid) return;
            // จำคน/ปี/ตัวเลขไว้ก่อน await — ระหว่างรอ admin อาจกดเลือกคนอื่น
            const uid = selectedEmpUid, year = quotaYear;
            const days = readQuotaDays('quota-');
            if (!days || Object.keys(days).length < quotaTypes.length) {
                showToast('❌ กรอกสิทธิ์เป็นจำนวนวันให้ครบทุกประเภท (0 = ไม่มีสิทธิ์)', 'error');
                return;
            }
            try {
                const schedSnap = await getDoc(doc(db, 'artifacts', APP_ID, 'public', 'data', 'work_schedules', uid));
                const sched = schedSnap.exists() ? schedSnap.data() : DEFAULT_SCHED;
                // merge = ใช้ได้ทั้งคนที่มีเอกสารแล้วและพนักงานใหม่ ไม่แตะ usedHours และปีอื่น
                await setDoc(doc(db, 'artifacts', APP_ID, 'public', 'data', 'leave_balances', uid),
                             yearQuotaDoc(days, sched, year), { merge: true });
                showToast(`✅ บันทึกโควต้าปี ${year + 543} แล้ว (คำนวณจาก ${getDayWorkHours(sched).toFixed(1)} ชม./วัน)`, 'success');
                if (selectedEmpUid === uid && quotaYear === year) await selectAdminEmp(uid);
            } catch(e) {
                showToast('❌ ' + e.message, 'error');
            }
        };

        // ตั้งโควตาให้พนักงานทุกคน (ไม่รวมคนลาออก) ในครั้งเดียว
        window.saveQuotaAll = async () => {
            const year = Number(document.getElementById('bulk-quota-year').value);
            const days = readQuotaDays('bulk-quota-');
            if (!days) { showToast('❌ จำนวนวันต้องเป็นตัวเลข 0 ขึ้นไป', 'error'); return; }
            const picked = quotaTypes.filter(t => days[t.id] != null);
            if (!picked.length) { showToast('กรอกจำนวนวันอย่างน้อย 1 ประเภท', 'error'); return; }
            const emps = allEmps.filter(e => e.status !== 'resigned');
            if (!emps.length) { showToast('ไม่พบพนักงาน', 'error'); return; }
            if (!await lsgConfirm(`ตั้งโควต้าปี ${year + 543} ให้พนักงาน ${emps.length} คน?\n`
                + picked.map(t => `${t.label} ${days[t.id]} วัน`).join(' · ')
                + `\nทับค่าที่เคยตั้งรายคนของปีนี้ในประเภทเหล่านี้`)) return;

            const btn = document.getElementById('bulk-quota-btn');
            if (btn) btn.disabled = true;
            let done = 0;
            try {
                const schedSnap = await getDocs(collection(db, 'artifacts', APP_ID, 'public', 'data', 'work_schedules'));
                const schedOf = Object.fromEntries(schedSnap.docs.map(d => [d.id, d.data()]));
                for (let i = 0; i < emps.length; i += 450) {   // batch จำกัด 500 ops
                    const chunk = emps.slice(i, i + 450);
                    const b = writeBatch(db);
                    chunk.forEach(e => b.set(doc(db, 'artifacts', APP_ID, 'public', 'data', 'leave_balances', e.uid),
                                             yearQuotaDoc(days, schedOf[e.uid] || DEFAULT_SCHED, year), { merge: true }));
                    await b.commit();
                    done += chunk.length;
                }
                showToast(`✅ ตั้งโควต้าปี ${year + 543} ให้ ${done} คนแล้ว`, 'success');
                if (selectedEmpUid) await selectAdminEmp(selectedEmpUid);
            } catch (e) {
                showToast(`❌ บันทึกได้ ${done}/${emps.length} คน: ${e.message}`, 'error');
            } finally {
                if (btn) btn.disabled = false;
            }
        };

        return () => {
            unsub();
            ['filterAdminEmpList','selectAdminEmp','toggleWorkDay','addWorkDayChange','removeWorkDayChange','setWorkDayFrom','saveSchedule','saveQuota','saveQuotaAll','setQuotaYear','recalcUsedHours','backfillLeaveHours'].forEach(k => delete window[k]);
        };
    }
};
