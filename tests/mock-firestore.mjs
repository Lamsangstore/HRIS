// Firestore จำลองในหน่วยความจำ — ใช้รันโค้ดหน้าจริงในเทสต์โดยไม่ต่อ Firebase
//
// ข้อมูลอยู่ที่ globalThis.__DB = { ชื่อ collection: { docId: data } }
// รองรับเฉพาะที่หน้าในแอปใช้: where แบบ ==, setDoc merge, updateDoc แบบ 'a.b' (field path)
// onSnapshot ยิงซ้ำทุกครั้งที่มีการเขียน collection นั้น (เหมือน latency compensation ของจริง)
const segs = s => s.filter(x => typeof x === 'string');
export const collection = (db, ...s) => ({ kind: 'col', name: segs(s).at(-1) });
export const doc = (db, ...s) => { const p = segs(s); return { kind: 'doc', name: p.at(-2), id: p.at(-1) }; };
export const query = (col, ...cs) => ({ ...col, cs: cs.filter(Boolean) });
export const where = (f, op, v) => ({ f, op, v });
export const orderBy = () => null;
export const limit = () => null;

const db = () => (globalThis.__DB ||= {});
const snapOf = (id, data) => ({ id, exists: () => data !== undefined, data: () => data && structuredClone(data) });

export async function getDoc(ref) { return snapOf(ref.id, db()[ref.name]?.[ref.id]); }
export async function getDocs(q) {
    const docs = Object.entries(db()[q.name] || {})
        .filter(([, d]) => (q.cs || []).every(c => d[c.f] === c.v))
        .map(([id, d]) => snapOf(id, d));
    return { docs, size: docs.length, empty: !docs.length, forEach: fn => docs.forEach(fn), docChanges: () => [] };
}

const listeners = [];
const fire = l => (l.ref.kind === 'doc' ? getDoc(l.ref) : getDocs(l.ref)).then(l.cb);
export function onSnapshot(ref, cb) {
    const l = { ref, cb };
    listeners.push(l);
    fire(l);
    return () => { const i = listeners.indexOf(l); if (i >= 0) listeners.splice(i, 1); };
}

const deepMerge = (a, b) => {
    for (const [k, v] of Object.entries(b)) {
        a[k] = v && typeof v === 'object' && !Array.isArray(v) ? deepMerge(a[k] || {}, v) : v;
    }
    return a;
};
let autoId = 0;
export async function setDoc(ref, data, opt) {
    const col = (db()[ref.name] ||= {});
    col[ref.id] = opt?.merge ? deepMerge(col[ref.id] || {}, structuredClone(data)) : structuredClone(data);
    await Promise.all(listeners.filter(l => l.ref.name === ref.name).map(fire));
}
export async function updateDoc(ref, data) {
    const nested = {};
    for (const [k, v] of Object.entries(data)) {
        const ks = k.split('.');
        let o = nested;
        ks.slice(0, -1).forEach(x => { o = (o[x] ||= {}); });
        o[ks.at(-1)] = v;
    }
    return setDoc(ref, nested, { merge: true });
}
export async function addDoc(col, data) {
    const ref = { kind: 'doc', name: col.name, id: `auto${++autoId}` };
    await setDoc(ref, data);
    return ref;
}
export function writeBatch() {
    const ops = [];
    return {
        set: (r, d, o) => ops.push(() => setDoc(r, d, o)),
        update: (r, d) => ops.push(() => updateDoc(r, d)),
        commit: async () => { for (const op of ops) await op(); },
    };
}
