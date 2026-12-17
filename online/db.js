/* ชั้นฐานข้อมูล: Firebase RTDB (เมื่อมี FIREBASE_CONFIG) หรือโหมดทดสอบในเครื่อง
   ทั้งสองแบบมี API ชุดเดียวกัน: ref(path).set/update/remove/on/off/once/transaction
   และ initDb() คืน { ref, uid, mock } */
(function () {
  const TS = { '.sv': 'timestamp' }; // ค่าเวลาจาก server (Firebase: ServerValue.TIMESTAMP)
  const clean = v => {
    // เลียนแบบ Firebase: ตัด null และ array/object ว่างทิ้ง
    if (v === null || v === undefined) return null;
    if (typeof v === 'object' && v['.sv'] === 'timestamp') return Date.now();
    if (Array.isArray(v)) {
      const a = v.map(clean);
      return a.every(x => x === null) ? null : a;
    }
    if (typeof v === 'object') {
      const o = {};
      for (const k in v) { const c = clean(v[k]); if (c !== null) o[k] = c; }
      return Object.keys(o).length ? o : null;
    }
    return v;
  };
  const parts = p => String(p).split('/').filter(Boolean);
  const getAt = (t, p) => parts(p).reduce((a, k) => (a == null ? a : a[k]), t);
  const setAt = (t, p, val) => {
    const ks = parts(p);
    if (!ks.length) return clean(val) || {};
    let o = t;
    ks.slice(0, -1).forEach(k => { if (typeof o[k] !== 'object' || o[k] === null || Array.isArray(o[k])) o[k] = {}; o = o[k]; });
    const last = ks[ks.length - 1];
    if (val === null || val === undefined) delete o[last]; else o[last] = val;
    return clean(t) || {};
  };

  function mockDb() {
    const KEY = 'dicegame-mock-db';
    const bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(KEY) : null;
    const listeners = new Set();
    const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
    const save = t => { try { localStorage.setItem(KEY, JSON.stringify(t)); } catch {} };
    const snap = (t, path) => { const v = clean(getAt(t, path)); return { val: () => (v === null ? null : JSON.parse(JSON.stringify(v))), exists: () => v !== null }; };
    const fire = () => { const t = load(); listeners.forEach(l => { try { l.cb(snap(t, l.path)); } catch (e) { console.error(e); } }); };
    if (bc) bc.onmessage = () => fire();
    const commit = t => { save(t); fire(); bc && bc.postMessage(1); };
    const ref = path => ({
      set: v => { commit(setAt(load(), path, clean(v))); return Promise.resolve(); },
      update: obj => {
        let t = load();
        for (const k in obj) t = setAt(t, path + '/' + k, clean(obj[k]));
        commit(t); return Promise.resolve();
      },
      remove: () => { commit(setAt(load(), path, null)); return Promise.resolve(); },
      once: () => Promise.resolve(snap(load(), path)),
      on: (_e, cb) => { listeners.add({ path, cb }); setTimeout(() => cb(snap(load(), path)), 0); return cb; },
      off: (_e, cb) => { listeners.forEach(l => { if (l.path === path && (!cb || l.cb === cb)) listeners.delete(l); }); },
      transaction: fn => {
        const t = load(), cur = clean(getAt(t, path));
        const nv = fn(cur === null ? null : JSON.parse(JSON.stringify(cur)));
        if (nv === undefined) return Promise.resolve({ committed: false, snapshot: snap(t, path) });
        commit(setAt(t, path, clean(nv)));
        return Promise.resolve({ committed: true, snapshot: snap(load(), path) });
      },
    });
    let uid = null;
    try { uid = sessionStorage.getItem('dicegame-mock-uid'); } catch {}
    if (!uid) { uid = 'u' + Math.random().toString(36).slice(2, 10); try { sessionStorage.setItem('dicegame-mock-uid', uid); } catch {} }
    return { ref, uid, mock: true, TS, now: () => Date.now() };
  }

  function loadScript(src) {
    return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('โหลด ' + src + ' ไม่ได้')); document.head.appendChild(s); });
  }

  async function firebaseDb(cfg) {
    const base = 'https://cdnjs.cloudflare.com/ajax/libs/firebase/9.22.2/';
    await loadScript(base + 'firebase-app-compat.min.js');
    await Promise.all([loadScript(base + 'firebase-auth-compat.min.js'), loadScript(base + 'firebase-database-compat.min.js')]);
    firebase.initializeApp(cfg);
    const cred = await firebase.auth().signInAnonymously();
    const db = firebase.database();
    const api = { ref: p => db.ref(p), uid: cred.user.uid, mock: false, TS: firebase.database.ServerValue.TIMESTAMP, skew: 0, now: () => Date.now() + api.skew };
    db.ref('.info/serverTimeOffset').on('value', s => { api.skew = s.val() || 0; });
    return api;
  }

  window.makeMockDb = mockDb; // ใช้กับโหมดทดลองเล่นคนเดียว
  window.initDb = async () => (window.FIREBASE_CONFIG ? firebaseDb(window.FIREBASE_CONFIG) : mockDb());
})();
