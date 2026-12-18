/* ลูกเต๋าชี้ชะตา — ระบบห้องออนไลน์ (ขั้น 1–2: ห้อง, เข้าห้อง, เลือกเลข, หัวห้องทอย, ผล)
   ข้อมูลห้องที่ rooms/{code}:
   { hostUid, phase:'lobby'|'play', pun, n, players:{uid:{name,picks,joinedAt}}, rolls:[...] }
   หัวห้องเป็นคนเขียนทุกอย่างยกเว้นข้อมูลของตัวเอง (ชื่อ/เลขที่เลือก) ผู้เล่นเขียนได้แค่ players/{uid} ของตัวเอง */

// เวลา (มิลลิวินาที): ส่งสัญญาณทุก hb, ถือว่าหลุดเมื่อเงียบเกิน stale (ต้องมากกว่า 20 วินาทีที่กฎ Firebase กำหนด)
const T = Object.assign({ hb: 8000, stale: 30000, tick: 3000 }, window.DICE_TIMING || {});
const PRE = ['ดื่มหมด 1 แก้ว', 'ดื่มครึ่งแก้ว', 'ดื่ม 1 อึกใหญ่', 'ดื่ม 2 อึกใหญ่', 'ดื่ม 3 อึกใหญ่', 'ดื่ม 1 อึกเล็ก'];
// บทลงโทษ: 'fixed' = อันเดียวทั้งเกม (pun) | 'random' = สุ่มจากชุด pool ทุกครั้งที่มีคนแพ้ (หัวห้องสุ่มเก็บใน drawnPun)
const effPun = r => (!r ? '' : r.punMode === 'random' ? String(r.drawnPun || '').trim() : String(r.pun || '').trim());
const isRand = r => !!(r && r.punMode === 'random');
function pickOne(arr) { const n = arr.length, a = new Uint8Array(1); do crypto.getRandomValues(a); while (a[0] >= 256 - 256 % n); return arr[a[0] % n]; }
const punFields = d => (d.punMode === 'random' ? { pun: '🎲 สุ่มทุกครั้งที่แพ้', punMode: 'random', pool: PRE.filter(t => (d.pool || []).includes(t)) } : { pun: String(d.pun).trim(), punMode: 'fixed', pool: null });
const $ = id => document.getElementById(id);
// เลขที่เลือก/ที่ออก แสดงเป็นหน้าลูกเต๋า (แต้ม 3x3) แทนวงกลม — cls: lg=ใหญ่ sel=เลขที่เลือก hit=ตรง off=ยังไม่ตรง
const PIPS = { 1: [4], 2: [2, 6], 3: [2, 4, 6], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
function dieEl(v, cls) {
  const s = document.createElement('span'); s.className = 'dface' + (cls ? ' ' + cls : ''); s.setAttribute('role', 'img'); s.setAttribute('aria-label', 'เลข ' + v);
  for (let i = 0; i < 9; i++) { const d = document.createElement('i'); if (PIPS[v].includes(i)) d.className = v === 1 || v === 4 ? 'p o' : 'p'; s.append(d); }
  return s;
}
const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x !== undefined) e.textContent = x; return e; };

/* ---------- โหมดการ์ด ----------
   คนแพ้จั่วการ์ดป้องกัน 1 ใบ (สุ่มเท่ากันทุกใบ โดยหัวห้อง เขียนพร้อมผลทอยครั้งสุดท้าย)
   CARD_RULE = 'match'  : การ์ดป้องกันได้เฉพาะบทลงโทษที่ตรงกับการ์ด (เช่น "ป้องกัน 1 แก้ว" ↔ "ดื่มหมด 1 แก้ว") ตรง = รอดตัว ไม่ตรง = ดื่มตามปกติ
   CARD_RULE = 'reduce' : (เก็บไว้เผื่ออนาคต) การ์ดหักปริมาณออกจาก "ดื่มหมด 1 แก้ว" ตามค่า protect ป้องกันเกินถือว่ารอดตัว
   บทลงโทษที่พิมพ์เองไม่ใช้การ์ดทั้งสองแบบ */
let CARD_RULE = 'match'; // let: ให้เทสต์สลับเป็น 'reduce' ได้
const GLASS = 8; // (ใช้กับ 'reduce') 1 แก้ว = 8 อึกใหญ่
const CARDS = [
  { name: 'ป้องกัน 1 แก้ว', short: ['1', 'แก้ว'], protect: 8, pun: 'ดื่มหมด 1 แก้ว' },
  { name: 'ป้องกันครึ่งแก้ว', short: ['½', 'แก้ว'], protect: 4, pun: 'ดื่มครึ่งแก้ว' },
  { name: 'ป้องกัน 1 อึกใหญ่', short: ['1', 'อึกใหญ่'], protect: 1, pun: 'ดื่ม 1 อึกใหญ่' },
  { name: 'ป้องกัน 2 อึกใหญ่', short: ['2', 'อึกใหญ่'], protect: 2, pun: 'ดื่ม 2 อึกใหญ่' },
  { name: 'ป้องกัน 3 อึกใหญ่', short: ['3', 'อึกใหญ่'], protect: 3, pun: 'ดื่ม 3 อึกใหญ่' },
  { name: 'ป้องกัน 1 อึกเล็ก', short: ['1', 'อึกเล็ก'], protect: 0.5, pun: 'ดื่ม 1 อึกเล็ก' },
  // การ์ดชวนเพื่อน: ไม่ป้องกันตัวเอง (ยังดื่มตามปกติ) แต่เลือกเพื่อน N คนที่ไม่ได้แพ้มารับโทษเดียวกันด้วย
  // ใช้ได้เมื่อแพ้แล้วไม่มีการ์ดป้องกันที่ตรงกับบทลงโทษ (ต่อท้ายลิสต์เพื่อไม่ให้ลำดับการ์ดเดิมเปลี่ยน)
  { name: 'ชวนเพื่อนรับโทษด้วย 1 คน', short: ['+1', 'เพื่อน'], share: 1 },
  { name: 'ชวนเพื่อนรับโทษด้วย 2 คน', short: ['+2', 'เพื่อน'], share: 2 },
  // การ์ดส่งโทษ: เลือกเพื่อน 1 คนรับโทษแทน คนแพ้รอดตัว (swap)
  { name: 'ส่งโทษให้เพื่อน 1 คนรับแทน', short: ['→1', 'เพื่อน'], share: 1, swap: true },
];
// บทลงโทษนี้ใช้การ์ดได้ไหม (ต้องเปิดโหมด + เป็นบทลงโทษที่มีการ์ดคู่)
const punUsesCards = pun => { pun = String(pun).trim(); return CARD_RULE === 'match' ? CARDS.some(c => c.pun === pun) : pun === 'ดื่มหมด 1 แก้ว'; };
// โหมดการ์ดของห้อง: 'off' | 'instant' (จั่วแล้วใช้ทันที) | 'hand' (สะสมการ์ดไว้ใช้รอบถัดไป)
const MODES = { off: 'ปิด', instant: 'จั่วใช้ทันที', hand: 'สะสมการ์ด' };
const modeOf = r => { const m = r && r.cardMode; return m === true ? 'instant' : m === 'instant' || m === 'hand' ? m : 'off'; };
/* ---------- โหมดไฮโล (gameMode 'hilo') ----------
   ลูกเต๋า 2 ลูกอยู่ใต้ฝาครอบ ทุกคนเลือก 2 เลข (picks ใหม่ทุกรอบ) แล้วหัวห้องกดเปิดฝา
   นับต่อลูก: เลขที่เลือกตรงกับลูกเต๋ากี่ลูก (0 = รอด, 1 = ครึ่งแก้ว, 2 = หมดแก้ว; ออกคู่ 3,3 แล้วเลือก 3 = ตรง 2 ลูก)
   แต้มจะถูกสุ่มและเขียนลงห้อง (room.hl) ตอนกดเปิดฝาเท่านั้น พร้อมสำเนา picks ของทุกคน ระหว่างเขย่าจึงไม่มีแต้มอยู่ในฐานข้อมูล */
const isHilo = r => !!(r && r.gameMode === 'hilo');
const HL_PUN = 'ไฮโล';
const hlHits = (picks, dice) => dice.filter(d => (picks || []).includes(d)).length;
// ชุดบทลงโทษของไฮโล (room.hlSet): ตรง 1 ลูก = low, ตรง 2 ลูก = high
const HL_SETS = { glass: { low: 'ดื่มครึ่งแก้ว', high: 'ดื่มหมดแก้ว', name: 'ครึ่งแก้ว / หมดแก้ว' }, sip: { low: 'ดื่ม 1 อึกใหญ่', high: 'ดื่ม 2 อึกใหญ่', name: '1 อึก / 2 อึก' } };
const hlSetOf = r => HL_SETS[r && r.hlSet] || HL_SETS.glass;
const hlVerdict = (r, hits) => ['รอดตัว 🎉', hlSetOf(r).low + ' 🥃', hlSetOf(r).high + ' 🍺'][hits];
const DRAW_PUN = 'ดื่มหมด 1 แก้ว'; // โหมดสะสม: จั่วการ์ดได้เฉพาะตอนโดนบทลงโทษนี้
const cardEligible = r => modeOf(r) === 'instant' && punUsesCards(effPun(r));
function randCard() { const n = CARDS.length; const a = new Uint8Array(1); do crypto.getRandomValues(a); while (a[0] >= 256 - 256 % n); return a[0] % n; }
function cardOutcome(c, pun) {
  pun = String(pun).trim();
  if (c.share) return { share: true };
  if (CARD_RULE === 'match') return c.pun === pun ? { safe: true, text: 'รอดตัว! ไม่ต้องดื่ม' } : { miss: true, text: 'การ์ดไม่ตรงกับบทลงโทษ ดื่มตามปกติ' };
  const left = GLASS - c.protect;
  if (left <= 0) return { safe: true, text: 'รอดตัว! ไม่ต้องดื่ม' };
  if (c.protect === 4) return { text: 'ดื่มครึ่งแก้ว' };
  if (c.protect === 0.5) return { text: 'ดื่มหมดแก้ว เว้นไว้ 1 อึกเล็ก' };
  return { text: `ดื่มอีก ${left} อึกใหญ่` };
}
// หัวห้องคำนวณผลการ์ดของคนแพ้ (เขียนพร้อมผลทอยครั้งสุดท้าย ทุกเครื่องเห็นเหมือนกัน)
//  instant: คนแพ้ทุกคนจั่ว 1 ใบ → draws
//  hand: ถ้ามีการ์ดในมือที่ตรงกับบทลงโทษ ใช้อัตโนมัติ (รอดตัว) → used และเอาออกจากมือ
//        ถ้าไม่มี และบทลงโทษคือ "ดื่มหมด 1 แก้ว" จั่ว 1 ใบเก็บเข้ามือ (ใช้ได้ตั้งแต่รอบถัดไป) → draws + hands
function resolveCards(r, L) {
  const mode = modeOf(r), pun = effPun(r), out = {};
  if (!L.length || mode === 'off') return out;
  if (mode === 'instant') { if (punUsesCards(pun)) out.draws = Object.fromEntries(L.map(p => [p.uid, randCard()])); return out; }
  const draws = {}, used = {};
  L.forEach(p => {
    const hand = [...((r.hands || {})[p.uid] || [])];
    const k = hand.findIndex(i => CARDS[i] && CARDS[i].pun === pun);
    const s = k < 0 && punUsesCards(pun) && Object.keys(r.players || {}).length > L.length ? hand.findIndex(i => CARDS[i] && CARDS[i].share) : -1; // ไม่มีการ์ดป้องกัน → ใช้การ์ดชวนเพื่อน (ถ้ามีเพื่อนที่ไม่ได้แพ้)
    if (k >= 0) { used[p.uid] = hand[k]; hand.splice(k, 1); }
    else if (s >= 0) { used[p.uid] = hand[s]; hand.splice(s, 1); }
    else if (pun === DRAW_PUN) { const c = randCard(); draws[p.uid] = c; hand.push(c); }
    else return;
    out[`hands/${p.uid}`] = hand.length ? hand : null;
  });
  if (Object.keys(draws).length) out.draws = draws;
  if (Object.keys(used).length) out.used = used;
  return out;
}
// ผลการ์ดชวนเพื่อน: เพื่อนที่เลือกได้ = ผู้เล่นที่ไม่ได้แพ้
function shareOut(p, c, L) {
  const elig = Rules.list(vroom()).filter(x => !L.some(l => l.uid === x.uid)), need = Math.min(c.share, elig.length);
  const chosen = (p.shareWith || []).filter(u => elig.some(x => x.uid === u));
  if (!need) return { miss: true, text: 'ไม่มีเพื่อนให้เลือก ดื่มตามปกติ' };
  if (chosen.length) return { share: true, done: true, chosen, safe: !!c.swap, text: (c.swap ? 'รอดตัว! ส่งโทษให้เพื่อนรับแทน: ' : 'ดื่มตามปกติ + ชวนเพื่อนรับโทษด้วย: ') + chosen.map(u => u === uid ? 'คุณ 👈' : room.players[u].name).join(', ') };
  return { share: true, pending: true, need, elig, text: p.uid === uid ? (c.swap ? 'เลือกเพื่อน 1 คนมารับโทษแทนคุณ' : `เลือกเพื่อน ${need} คนมารับโทษด้วย`) : `${p.name} กำลังเลือกเพื่อน…` };
}
// แถวการ์ดที่จะแสดงในหน้าผลแพ้
function cardRows(L) {
  const mode = modeOf(room), ds = room.draws || {}, us = room.used || {};
  if (mode === 'instant') return punUsesCards(effPun(room)) ? L.filter(p => CARDS[ds[p.uid]]).map(p => ({ p, c: CARDS[ds[p.uid]], o: CARDS[ds[p.uid]].share ? shareOut(p, CARDS[ds[p.uid]], L) : cardOutcome(CARDS[ds[p.uid]], effPun(room)), label: '', wait: 'กำลังจั่วการ์ด…' })) : [];
  if (mode === 'hand') return L.flatMap(p => CARDS[us[p.uid]] ? [{ p, c: CARDS[us[p.uid]], o: CARDS[us[p.uid]].share ? shareOut(p, CARDS[us[p.uid]], L) : { safe: true, text: 'รอดตัว! ไม่ต้องดื่ม' }, label: 'ใช้การ์ด ', wait: 'กำลังใช้การ์ด…' }]
    : CARDS[ds[p.uid]] ? [{ p, c: CARDS[ds[p.uid]], o: { keep: true, text: 'เก็บไว้ใช้รอบหน้า (รอบนี้ดื่มตามปกติ)' }, label: 'ได้การ์ด ', wait: 'กำลังจั่วการ์ด…' }] : []);
  return [];
}
const handOf = u => ((room && room.hands) || {})[u] || [];
let hlLast = null, hlPrep = 0, hlShown = 0, hlDone = 0, hlFx = 0, shSel = [], cardsOpen = false, cardTimer = null, spinTimer = null, spinDone = false;

/* ---------- ฉากหลังโบเก้ ---------- */
function makeBokeh() {
  const box = $('bokeh'); if (!box || Fx.calm) return;
  const cols = ['var(--bk1)', 'var(--bk2)', 'var(--bk3)'];
  box.replaceChildren(...Array.from({ length: 11 }, (_, i) => {
    const e = document.createElement('i'), s = 90 + Math.random() * 170;
    e.style.cssText = `--bk:${cols[i % 3]};--d:${(9 + Math.random() * 8).toFixed(1)}s;--dl:${(-Math.random() * 12).toFixed(1)}s;left:${(Math.random() * 100).toFixed(0)}%;top:${(15 + Math.random() * 80).toFixed(0)}%;width:${s.toFixed(0)}px;height:${s.toFixed(0)}px`;
    return e;
  }));
}

/* ---------- ธีมสี ---------- */
const THEMES = [
  { id: 'party', name: 'ปาร์ตี้ม่วง', emoji: '🎉', sw: ['#4a1f7a', '#ff6b8f', '#ffd96b'] },
  { id: 'bar', name: 'บาร์เบียร์', emoji: '🍺', sw: ['#4a2a12', '#ff8a4c', '#ffe27a'] },
  { id: 'casino', name: 'คาสิโน', emoji: '🎰', sw: ['#0f5a3a', '#ff5a66', '#ffd45a'] },
  { id: 'neon', name: 'นีออน', emoji: '🌃', sw: ['#2a0a5e', '#ff5cb8', '#3df5ff'] },
  { id: 'beach', name: 'ชายหาด', emoji: '🌴', sw: ['#35b8d8', '#ff8a65', '#ffe66d'] },
];
const THEME_KEY = 'dice-theme';
function applyTheme(id, save) {
  if (!THEMES.some(t => t.id === id)) id = 'party';
  document.documentElement.setAttribute('data-theme', id);
  if (save) { try { localStorage.setItem(THEME_KEY, id); } catch {} }
  const cs = getComputedStyle(document.documentElement), v = n => cs.getPropertyValue(n).trim();
  Fx.setTheme({ surface: v('--t3-surface'), die: v('--t3-die'), glow: v('--t3-glow'), table: v('--t3-table'), rail: v('--t3-rail'), rim: v('--t3-rim'), ground: v('--t3-ground'), conf: v('--conf').split(',').map(x => x.trim()) });
}
function openThemes() {
  let cur = 'party'; try { cur = localStorage.getItem(THEME_KEY) || 'party'; } catch {}
  $('themeList').replaceChildren(...THEMES.map(t => {
    const b = el('button', 'th' + (t.id === cur ? ' on' : ''));
    const sw = el('span', 'sw'); t.sw.forEach(c => { const i = document.createElement('i'); i.style.background = c; sw.append(i); });
    b.append(el('span', 'em', t.emoji), el('span', 'nm2', t.name), sw);
    b.onclick = () => { applyTheme(t.id, true); $('themeSheet').hidden = true; };
    return b;
  }));
  $('themeSheet').hidden = false;
}

/* ---------- กติกา (ฟังก์ชันล้วน) ---------- */
const Rules = {
  list: room => Object.entries(room.players || {}).map(([uid, p]) => ({ uid, name: p.name, picks: p.picks || [], joinedAt: p.joinedAt || 0, seen: p.seen || 0, shareWith: p.shareWith || [] }))
    .sort((a, b) => a.joinedAt - b.joinedAt || a.uid.localeCompare(b.uid)),
  rolls: room => room.rolls || [],
  ready: (p, n) => p.picks.length === n,
  left: (p, rolls) => p.picks.filter(x => !rolls.includes(x)),
  losers(room) { const r = this.rolls(room); return this.list(room).filter(p => p.picks.length && !this.left(p, r).length); },
  danger(room) { const r = this.rolls(room); return [...new Set(this.list(room).filter(p => this.left(p, r).length === 1).map(p => this.left(p, r)[0]))].sort(); },
  d6() { const a = new Uint8Array(1); do crypto.getRandomValues(a); while (a[0] >= 252); return a[0] % 6 + 1; },
};
window.Rules = Rules;

/* ---------- สถานะฝั่งเครื่องนี้ ---------- */
let db, uid, code = null, room = null, roomRef = null, rolling = false;
// ลูกเต๋าที่ "แสดงแล้ว": ทุกเครื่องเล่นอนิเมชันตามผลที่หัวห้องเขียน กระดานและผลแพ้จะอัปเดตหลังอนิเมชันจบ
let shown = 0, animating = false, primed = false, flatInit = false, pendingLoss = false;
const LAST = 'dice-room', NAME = 'dice-name', SOLO_KEY = 'dice-solo';
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} },
};
const isBot = p => /^(bot|lp)_/.test(String(p.uid)); // บอท และเพื่อนที่เล่นเครื่องเดียว (ไม่มีสัญญาณหลุด)
const isLocal = () => localSetup || !!(room && room.local); // โหมดเล่นเครื่องเดียว
let localSetup = false, pickUid = null;
const isStale = p => !isBot(p) && (!p.seen || db.now() - p.seen > T.stale);
const isHost = () => room && room.hostUid === uid;
const me = () => (room && room.players && room.players[uid]) || null;
const say = m => { $('err').textContent = m || ''; };
const clean = t => (t || '').trim().slice(0, 20);
const VIEWS = ['home', 'setup', 'join', 'lobby', 'pick', 'wait', 'play'];
function show(view) { VIEWS.forEach(v => { $('v-' + v).hidden = v !== view; }); }
// หน้าที่ผู้ใช้เลือกเอง (null = ให้ระบบเลือกตามสถานะ): 'lobby' | 'pick' | 'setup'
let realDb = null, solo = false; // solo = โหมดทดลองคนเดียว: ใช้ฐานข้อมูลในเครื่อง + บอท ไม่แตะ Firebase
let customOpen = false; // เปิดช่องพิมพ์บทลงโทษเอง
const newDraft = (n, cardMode) => ({ pun: PRE[0], n, cardMode, punMode: 'fixed', pool: [...PRE], gameMode: 'classic', cover: true, hlSet: 'glass' });
let uiView = null, draft = newDraft(3, 'off'), editing = false;
const AV = ['#6fe7ff', '#8dff8a', '#ffb3d9', '#ffd96b', '#c9a8ff', '#ffa07a'];

/* ---------- โหมดทดลองคนเดียว ---------- */
function enterSolo(local) {
  solo = true; localSetup = !!local; db = makeMockDb(); uid = db.uid;
  $('mockBanner').textContent = 'โหมดทดลองคนเดียว: เล่นกับบอทในเครื่อง ไม่เชื่อมต่อเพื่อน'; $('mockBanner').hidden = !!local;
}
function exitSolo() {
  localSetup = false; pickUid = null;
  if (!solo) return; solo = false; db = realDb; uid = db.uid;
  $('mockBanner').hidden = !db.mock; $('mockBanner').textContent = 'โหมดทดสอบในเครื่อง (ยังไม่ได้ตั้งค่า Firebase)';
}

/* ---------- เข้า/ออกห้อง ---------- */
function watch(c) {
  unwatch();
  code = c; if (solo) store.set(SOLO_KEY, JSON.stringify({ code: c, uid })); else store.set(LAST, c); shown = 0; animating = false; primed = false; pendingLoss = false; cardsOpen = false; clearTimeout(cardTimer); cardTimer = null; clearInterval(spinTimer); spinTimer = null; spinDone = false;
  roomRef = db.ref('rooms/' + c);
  let seen = false;
  roomRef.on('value', s => {
    if (!s.exists()) {
      if (seen) { say('ห้องถูกปิดแล้ว'); }
      leaveLocal(); return;
    }
    seen = true; room = s.val();
    // Firebase ตัด array ว่างทิ้ง จึงเติมค่าเริ่มต้นกลับ
    room.rolls = room.rolls || []; room.draws = room.draws || {}; room.used = room.used || {}; room.cardMode = modeOf(room); room.hands = room.hands || {}; room.local = !!room.local; room.punMode = room.punMode === 'random' ? 'random' : 'fixed'; room.pool = room.pool || []; room.drawnPun = room.drawnPun || '';
    if (solo) $('mockBanner').hidden = room.local; // เล่นเครื่องเดียวไม่ใช่โหมดทดลอง ไม่ต้องมีแถบ
    Object.keys(room.hands).forEach(u => { room.hands[u] = (room.hands[u] || []).filter(i => CARDS[i]); });
    Object.values(room.players || {}).forEach(p => { p.picks = p.picks || []; });
    if (!me()) { say('คุณไม่ได้อยู่ในห้องนี้แล้ว'); leaveLocal(); return; }
    // หัวห้องล้างการ์ดของคนที่ออกจากห้องไปแล้ว (การ์ดอยู่ได้จนกว่าจะออก)
    if (isHost()) { const gone = Object.keys(room.hands).filter(u => !room.players[u]); if (gone.length) hostUpdate(Object.fromEntries(gone.map(u => ['hands/' + u, null]))); }
    if (!presenceTimer) startPresence();
    sync();
  });
}
function unwatch() { if (roomRef) roomRef.off('value'); roomRef = null; clearInterval(presenceTimer); presenceTimer = null; }

/* ---------- สัญญาณว่ายังอยู่ + รับช่วงหัวห้อง ---------- */
let presenceTimer = null, lastBeat = 0, staleKey = '';
function startPresence() {
  clearInterval(presenceTimer); beat();
  presenceTimer = setInterval(() => {
    beat(); checkTakeover();
    if (!room) return;
    const key = Rules.list(room).map(p => (isStale(p) ? 1 : 0)).join(''); // วาดใหม่เมื่อสถานะ "หลุด" เปลี่ยนเท่านั้น ไม่รบกวนการกดปุ่ม
    if (key !== staleKey) { staleKey = key; render(); }
  }, T.tick);
}
function beat(force) {
  if (!code || !me()) return;
  if (!force && Date.now() - lastBeat < T.hb) return;
  lastBeat = Date.now(); db.ref(`rooms/${code}/players/${uid}/seen`).set(db.TS);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) { beat(true); checkTakeover(); } });

// หัวห้องเงียบเกินกำหนด: ผู้เล่นที่ยังอยู่และเข้าห้องก่อนใครเป็นคนรับช่วง (transaction กันแย่งกัน)
async function checkTakeover() {
  if (!room || isHost()) return;
  const host = (room.players || {})[room.hostUid];
  if (host && !isStale(host)) return;
  const next = Rules.list(room).find(p => p.uid !== room.hostUid && !isStale(p));
  if (!next || next.uid !== uid) return;
  const old = room.hostUid;
  const r = await db.ref(`rooms/${code}/hostUid`).transaction(cur => (cur === old ? uid : undefined));
  if (r.committed) say('หัวห้องหลุด — คุณเป็นหัวห้องคนใหม่');
}
function leaveLocal() { $('hlSheet').hidden = true; hlLast = null; hlPrep = hlShown = hlDone = hlFx = 0; exitSolo(); uiView = null; editing = false; $('result').hidden = true; unwatch(); code = null; room = null; store.set(LAST, null); store.set(SOLO_KEY, null); show('home'); }

// บอทสำหรับทดลองเล่น: เลือกเลขไว้แล้วอย่างสุ่ม (อาจซ้ำกับบอทอีกตัว เพื่อดูกรณีแพ้พร้อมกัน)
function makeBots(n) {
  const bots = {};
  [1, 2].forEach(i => {
    const pool = [1, 2, 3, 4, 5, 6], picks = [];
    while (picks.length < n) picks.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
    bots['bot_' + i] = { name: 'บอท ' + i + ' 🤖', picks: picks.sort(), joinedAt: Date.now() + i, seen: db.TS };
  });
  return bots;
}

async function createRoom() {
  const name = clean($('nameC').value); if (!name) return say('ใส่ชื่อก่อน');
  const hi = draft.gameMode === 'hilo';
  if (!hi && (draft.punMode === 'random' ? draft.pool.length < 2 : !draft.pun.trim())) return say(draft.punMode === 'random' ? 'เลือกบทลงโทษที่จะสุ่มอย่างน้อย 2 อัน' : 'ใส่บทลงโทษก่อน');
  store.set(NAME, name); say('');
  for (let i = 0; i < 12; i++) {
    const c = String(1000 + Math.floor(Math.random() * 9000));
    const r = await db.ref('rooms/' + c).transaction(cur => cur ? undefined : {
      hostUid: uid, phase: 'lobby', ...(hi ? { pun: HL_PUN, punMode: 'fixed', pool: null, gameMode: 'hilo', hlSet: draft.hlSet === 'sip' ? 'sip' : 'glass', n: 2, cardMode: 'off' } : { ...punFields(draft), n: draft.n, cardMode: localSetup ? 'off' : modeOf(draft), cover: !!draft.cover }), ...(localSetup ? { local: true } : {}), createdAt: Date.now(),
      players: { [uid]: { name, picks: [], joinedAt: Date.now(), seen: db.TS }, ...(solo && !localSetup ? makeBots(hi ? 0 : draft.n) : {}) },
    });
    if (r.committed) { uiView = null; return watch(c); }
  }
  say('สร้างห้องไม่สำเร็จ ลองใหม่อีกครั้ง');
}

async function joinRoom() {
  const name = clean($('nameJ').value); if (!name) return say('ใส่ชื่อก่อน');
  const c = $('codeIn').value.trim(); if (!/^\d{4}$/.test(c)) return say('รหัสห้องต้องเป็นเลข 4 หลัก');
  store.set(NAME, name); say('');
  const s = await db.ref('rooms/' + c).once('value');
  if (!s.exists()) return say('ไม่พบห้องนี้');
  const r = s.val(), mine = r.players && r.players[uid];
  if (!mine) {
    if (r.phase !== 'lobby') return say('เกมในห้องนี้เริ่มไปแล้ว');
    const taken = Object.values(r.players || {}).some(p => p.name === name);
    await db.ref(`rooms/${c}/players/${uid}`).set({ name: taken ? name + ' 2' : name, picks: [], joinedAt: Date.now(), seen: db.TS });
  }
  uiView = null; watch(c);
}

async function leaveRoom() {
  if (!room) return;
  if (solo) { await roomRef.remove(); return leaveLocal(); }
  const others = Rules.list(room).filter(p => p.uid !== uid);
  if (!isHost()) await db.ref(`rooms/${code}/players/${uid}`).remove();
  else if (others.length) { // ส่งไม้ต่อให้คนที่ยังอยู่ ไม่ปิดห้อง
    const next = others.find(p => !isStale(p)) || others[0];
    await roomRef.update({ hostUid: next.uid, [`players/${uid}`]: null, [`hands/${uid}`]: null });
  } else await roomRef.remove();
  leaveLocal();
}

/* ---------- การกระทำ ---------- */
const hostUpdate = patch => roomRef.update(patch);
function saveEdit() { // หัวห้องแก้กติกาจากหน้าตั้งกติกา
  if (draft.gameMode === 'hilo') { hostUpdate({ pun: HL_PUN, punMode: 'fixed', pool: null, gameMode: 'hilo', hlSet: draft.hlSet === 'sip' ? 'sip' : 'glass', n: 2, cardMode: 'off', drawnPun: null, hl: null, ...Object.fromEntries(Rules.list(room).map(p => [`players/${p.uid}/picks`, isHilo(room) ? p.picks : null])) }); uiView = null; editing = false; render(); return; }
  if (draft.punMode === 'random' ? draft.pool.length < 2 : !draft.pun.trim()) return say(draft.punMode === 'random' ? 'เลือกบทลงโทษที่จะสุ่มอย่างน้อย 2 อัน' : 'ใส่บทลงโทษก่อน');
  const patch = { ...punFields(draft), drawnPun: null, n: draft.n, cardMode: room.local ? 'off' : modeOf(draft), gameMode: null, hl: null, cover: !!draft.cover };
  if (isHilo(room)) Rules.list(room).forEach(p => { patch[`players/${p.uid}/picks`] = null; });
  if (draft.n !== room.n) Rules.list(room).forEach(p => { patch[`players/${p.uid}/picks`] = p.picks.slice(0, draft.n); });
  hostUpdate(patch); uiView = null; editing = false; render();
}
// คนที่กำลังเลือกเลข: โหมดเครื่องเดียวเลือกแทนเพื่อนได้ (pickUid) ส่วนโหมดอื่นคือตัวเราเอง
const pickKey = () => (room.local && room.players[pickUid] ? pickUid : uid);
const pickTarget = () => room.players[pickKey()];
function togglePick(v) {
  const key = pickKey(), p = room.players[key], on = p.picks.includes(v);
  if (!on && p.picks.length >= room.n) return;
  const picks = on ? p.picks.filter(a => a !== v) : [...p.picks, v].sort();
  db.ref(`rooms/${code}/players/${key}/picks`).set(picks);
}
// โหมดเล่นเครื่องเดียว: เพิ่มเพื่อนด้วยชื่อ (uid ภายในขึ้นต้น lp_)
const MAX_LOCAL = 8;
function addFriend(e) {
  e.preventDefault();
  const n = clean($('friendName').value); if (!n || !room || !room.local) return;
  if (Rules.list(room).length >= MAX_LOCAL) return say(`เพิ่มได้สูงสุด ${MAX_LOCAL} คน`);
  const names = Rules.list(room).map(p => p.name); let m = n, i = 2; while (names.includes(m)) m = n + ' ' + i++;
  say(''); $('friendName').value = '';
  const id = 'lp_' + Math.random().toString(36).slice(2, 8);
  db.ref(`rooms/${code}/players/${id}`).set({ name: m, picks: [], joinedAt: Date.now(), seen: db.TS });
}
const shareClear = () => { shSel = []; return Object.fromEntries(Object.entries(room.players || {}).filter(([, p]) => (p.shareWith || []).length).map(([u]) => [`players/${u}/shareWith`, null])); };
const randPair = () => { const a = []; while (a.length < 2) { const v = Rules.d6(); if (!a.includes(v)) a.push(v); } return a.sort(); };
// เริ่มรอบไฮโลใหม่: ผู้เล่นใช้เลขเดิมต่อจนกว่าจะกดเปลี่ยนเอง (มีแต่บอทที่สุ่มเลขใหม่ทุกรอบ) แต้มไม่อยู่ในฐานข้อมูลจนกว่าจะเปิดฝา
const hlRoundPatch = r => ({ hl: { st: 'pick', r }, ...Object.fromEntries(Rules.list(room).filter(p => /^bot_/.test(p.uid)).map(p => [`players/${p.uid}/picks`, randPair()])) });
function startGame() { hostUpdate({ phase: 'play', rolls: null, draws: null, used: null, drawnPun: null, ...(isHilo(room) ? hlRoundPatch(1) : {}), ...shareClear() }); }
async function hiloOpen() {
  if (!isHost() || animating || !room || room.phase !== 'play') return; const hl = hlOf(); if (hl.st !== 'pick') return;
  const picks = {}; Rules.list(room).forEach(p => { if (p.picks.length === 2) picks[p.uid] = p.picks; });
  await hostUpdate({ hl: { st: 'open', r: hl.r, dice: [Rules.d6(), Rules.d6()], picks: Object.keys(picks).length ? picks : null } });
}
// เล่นเครื่องเดียว: เลือกเลขลับของแต่ละคน (แผ่นเลือกเลขเด้งขึ้น ยืนยันแล้วซ่อนเลข)
let hsUid = null, hsSel = [];
function openSecret(u) {
  if (!room || !room.players[u] || animating || hlOf().st !== 'pick') return;
  hsUid = u; hsSel = []; renderSecret(); $('hlSheet').hidden = false;
}
function renderSecret() {
  $('hsT').textContent = `${room.players[hsUid].name} เลือกเลข 2 ตัว`;
  $('hsNums').replaceChildren(...[1, 2, 3, 4, 5, 6].map(v => { const on = hsSel.includes(v), b = el('button', on ? 'on' : '', v); b.type = 'button'; b.setAttribute('aria-pressed', on);
    b.onclick = () => { hsSel = (on ? hsSel.filter(x => x !== v) : [...hsSel, v]).slice(-2).sort(); Fx.tone(500 + v * 60, .08); renderSecret(); }; return b; }));
  $('hsOk').disabled = hsSel.length !== 2; $('hsOk').textContent = hsSel.length === 2 ? 'ยืนยัน (ซ่อนเลข)' : `เลือกอีก ${2 - hsSel.length} ตัว`;
}
function hlToggle(v) {
  if (!room || room.phase !== 'play' || animating || hlOf().st !== 'pick' || !me()) return;
  const cur = me().picks, picks = (cur.includes(v) ? cur.filter(x => x !== v) : [...cur, v].slice(-2)).sort();
  Fx.tone(500 + v * 60, .08); db.ref(`rooms/${code}/players/${uid}/picks`).set(picks);
}
async function roll() {
  if (isHilo(room)) return hiloOpen();
  if (rolling || animating || !isHost() || Rules.losers(vroom()).length) return;
  rolling = true; $('roll').disabled = true;
  const v = Rules.d6();
  const rolls = [...Rules.rolls(room), v], patch = { rolls };
  const L = Rules.losers({ ...room, rolls });
  let rr = { ...room, rolls };
  if (L.length && isRand(room) && room.pool.length) { patch.drawnPun = pickOne(room.pool); rr = { ...rr, drawnPun: patch.drawnPun }; } // สุ่มบทลงโทษให้คนแพ้ (ผู้เล่นอื่นเขียนไม่ได้)
  Object.assign(patch, resolveCards(rr, L)); // หัวห้องสุ่ม/ใช้การ์ดพร้อมผลทอย ทุกเครื่องเห็นเหมือนกัน
  await hostUpdate(patch); // ทุกเครื่อง (รวมหัวห้อง) เล่นอนิเมชันตามผลนี้เอง
}
// แถบสถานะใต้โต๊ะ: ข้อความ + เลขเป็นเม็ดกลม (hot = ช่วงลุ้น ขอบแดง)
const orList = nums => nums.flatMap((n, i) => (i ? ['หรือ', n] : [n]));
function setStatus(parts, hot) {
  const box = $('last'); box.classList.toggle('hot', !!hot);
  box.replaceChildren(...parts.map(p => (typeof p === 'number' ? el('b', 'nchip', p) : el('span', '', p))));
}
let lastRollEnd = 0, hintTimer = null;
// แตะที่ใดก็ได้บนโต๊ะเพื่อทอย (เฉพาะหัวห้อง) — ไม่รับแตะระหว่างอนิเมชัน และช่วงสั้นๆ หลังลูกเต๋าหยุด กันทอยพลาด
function stageTap() {
  if (room && isHilo(room) && room.phase === 'play') { // ไฮโล: หัวห้องแตะฝาเพื่อเปิดได้ (ไม่รับแตะช่วงอนิเมชัน/หลังเปิดใหม่ๆ)
    if (animating || hlOf().st !== 'pick' || Date.now() - lastRollEnd < 700) return;
    if (isHost()) return hiloOpen();
    setStatus(['รอหัวห้องเขย่า…']); clearTimeout(hintTimer); hintTimer = setTimeout(() => { if (!animating && room) renderHilo(); }, 1500); return;
  }
  if (!room || isHilo(room) || room.phase !== 'play' || animating || rolling || Rules.losers(vroom()).length) return;
  if (Date.now() - lastRollEnd < 700) return;
  if (!isHost()) {
    setStatus(['รอหัวห้องทอยลูกเต๋า…']); clearTimeout(hintTimer); hintTimer = setTimeout(() => { if (!animating) renderPlay(); }, 1500); return;
  }
  roll();
}
const again = () => hostUpdate(isHilo(room) ? hlRoundPatch((hlOf().r || 1) + 1) : { rolls: null, draws: null, used: null, drawnPun: null, ...shareClear() }); // การ์ดในมือ (hands) เก็บไว้ต่อ
const editSetup = () => hostUpdate({ phase: 'lobby', rolls: null, draws: null, used: null, drawnPun: null, ...(isHilo(room) ? { hl: null } : {}), ...shareClear() });

/* ---------- วาดหน้าจอ ---------- */
function render() {
  if (!room) return;
  if (room.phase === 'play') renderPlay(); else renderLobby();
}

function renderLobby() {
  $('result').hidden = true; document.body.classList.remove('tense');
  const host = isHost(), mine = me(), ready = Rules.ready(mine, room.n);
  let v = uiView;
  if (!v) v = host || room.local || isHilo(room) ? 'lobby' : ready ? 'wait' : 'pick';
  if (isHilo(room) && (v === 'pick' || v === 'wait')) v = 'lobby';
  if (v === 'pick' && !uiView) uiView = 'pick'; // เข้าหน้าเลือกเลขแล้วอยู่จนกดยืนยัน ไม่ถูกสลับไปหน้ารอตอนเลือกครบ
  if (v === 'setup' && !host) v = 'lobby';
  try { sessionStorage.setItem('dice-view', uiView === 'pick' || uiView === 'lobby' ? uiView : ''); sessionStorage.setItem('dice-pickuid', pickUid || ''); } catch {} // จำหน้าที่เปิดอยู่ไว้ใช้ตอนรีเฟรช
  if (v === 'setup') return renderSetup();
  if (v === 'pick') return renderPick();
  if (v === 'wait') return renderWait();
  renderLobbyList();
}

// ตัวอักษรย่อ: ข้ามสระหน้า (เ แ โ ใ ไ) เพื่อให้ได้พยัญชนะตัวแรก
const initial = name => { const c = [...name]; return c.find(ch => !'เแโใไ'.includes(ch)) || c[0] || '?'; };
function avatar(p, list) { const a = el('div', 'av', initial(p.name)); a.style.background = AV[list.indexOf(p) % AV.length]; return a; }
function tilesOf(c) { return [...c].map(d => el('span', 'tile', d)); }

function renderLobbyList() {
  show('lobby');
  const host = isHost(), list = Rules.list(room), n = room.n, mine = me(), ready = Rules.ready(mine, n);
  const loc = !!room.local;
  const hi = isHilo(room); $('toPick').hidden = loc || hi;
  $('codeTiles').hidden = loc; $('codeHint').textContent = loc ? 'เล่นเครื่องเดียว: เพิ่มชื่อเพื่อน แล้วแตะชื่อเพื่อเลือกเลข' : 'บอกรหัสนี้ให้เพื่อน'; $('addFriend').hidden = !loc; $('toPick').hidden = loc || hi;
  $('codeTiles').replaceChildren(...tilesOf(code));
  $('lpun').textContent = hi ? '🥣 ไฮโล 2 ลูกเต๋า' : isRand(room) ? '🎲 สุ่มทุกครั้งที่แพ้' : room.pun; $('lpool').hidden = !isRand(room); $('lpool').textContent = 'จาก: ' + room.pool.join(' · '); $('lcard').hidden = modeOf(room) === 'off' || loc; $('lcard').textContent = '🃏 โหมดการ์ด: ' + MODES[modeOf(room)]; $('ln').textContent = hi ? `เลือก 2 เลขทุกรอบ · ตรง 1 ลูก ${hlSetOf(room).low} · ตรง 2 ลูก ${hlSetOf(room).high}` : `คนละ ${n} ตัวเลข`; $('editSet').hidden = !host;
  $('lcount').textContent = `ผู้เล่น ${list.length} คน`;
  $('plist').replaceChildren(...list.map(p => {
    const me_ = p.uid === uid, off = isStale(p) && !me_, ok = hi || Rules.ready(p, n);
    const w = el('div', 'who' + (me_ && !loc ? ' me' : '') + (loc && !hi ? ' tap' : ''));
    if (loc && !hi) w.onclick = () => { pickUid = p.uid; uiView = 'pick'; render(); };
    w.append(avatar(p, list), el('div', 'nm', p.name + (p.uid === room.hostUid ? ' 👑' : '') + (me_ && !room.local ? ' (คุณ)' : '') + (off ? ' 📴 หลุด' : '') + (handOf(p.uid).length ? ` 🃏${handOf(p.uid).length}` : '')));
    if (host && off) { const k = el('button', 'x', 'เอาออก'); k.onclick = () => hostUpdate({ [`players/${p.uid}`]: null, [`hands/${p.uid}`]: null }); w.append(k); }
    if (loc && p.uid !== uid) { const k = el('button', 'x', 'ลบ'); k.onclick = e => { e.stopPropagation(); hostUpdate({ [`players/${p.uid}`]: null }); }; w.append(k); }
    w.append(el('div', 'st' + (ok ? ' ok' : ''), hi ? '' : ok ? 'เลือกครบแล้ว' : p.picks.length ? `เลือกอีก ${n - p.picks.length} ตัว` : 'ยังไม่เลือก'));
    return w;
  }));
  const why = hi ? (list.length < 2 ? 'ต้องมีผู้เล่นอย่างน้อย 2 คน' : '') : (isRand(room) ? room.pool.length < 2 : !room.pun.trim()) ? 'ใส่บทลงโทษก่อน' : list.length < 2 ? 'ต้องมีผู้เล่นอย่างน้อย 2 คน' : !list.every(p => Rules.ready(p, n)) ? 'ยังมีคนเลือกเลขไม่ครบ' : '';
  $('start').hidden = !host; $('start').disabled = !!why;
  $('why').textContent = loc ? (why === 'ยังมีคนเลือกเลขไม่ครบ' ? 'แตะชื่อของแต่ละคนเพื่อเลือกเลข' : why) : host ? why : (why && !hi ? 'รอทุกคนเลือกเลขให้ครบ…' : 'รอหัวห้องเริ่มเกม…');
  $('toPick').textContent = ready ? 'แก้เลขของคุณ' : 'เลือกเลขของคุณ';
  if (hi && !host) $('why').textContent = list.length < 2 ? 'รอเพื่อนเข้าห้อง…' : 'รอหัวห้องเริ่มเกม…';
  renderHand();
}

function renderPick() {
  show('pick');
  const p = pickTarget(), n = room.n, loc = !!room.local;
  $('pickTitle').textContent = loc ? `เลือกเลขของ ${p.name}` : 'เลือกเลขของคุณ'; $('ppre').textContent = loc ? `ถ้าเลขของ ${p.name} ออกครบ ต้อง` : 'ถ้าเลขออกครบ คุณต้อง'; $('pchipsL').textContent = loc ? 'เลขที่เลือก' : 'เลขของคุณ';
  $('ppun').textContent = isRand(room) ? '🎲 บทลงโทษสุ่มตอนแพ้' : room.pun; $('pnum').textContent = `เลือก ${n} ตัวเลข`;
  $('nums').replaceChildren(...[1, 2, 3, 4, 5, 6].map(v => {
    const on = p.picks.includes(v), b = el('button', on ? 'on' : '', v);
    b.setAttribute('aria-pressed', on); b.disabled = !on && Rules.ready(p, n); b.onclick = () => { Fx.tone(500 + v * 60, .08); togglePick(v); };
    return b;
  }));
  $('chips').replaceChildren(...p.picks.map(v => dieEl(v, 'lg sel')));
  const ok = Rules.ready(p, n);
  $('confirmPick').disabled = !ok; $('confirmPick').textContent = ok ? (loc ? 'ยืนยัน ให้คนต่อไป' : 'ยืนยันเลข') : `เลือกอีก ${n - p.picks.length} ตัว`;
}

function renderWait() {
  show('wait');
  const list = Rules.list(room), allReady = list.every(p => Rules.ready(p, room.n));
  $('wtitle').textContent = 'ห้อง ' + code;
  $('wmsg').textContent = allReady ? 'รอหัวห้องเริ่มเกม' : 'รอเพื่อนเลือกเลข';
  $('wchips').replaceChildren(...me().picks.map(v => dieEl(v, 'lg sel')));
  $('wavs').replaceChildren(...list.map(p => { const d = el('div'); d.append(avatar(p, list), el('span', '', p.name)); return d; }));
  renderHand();
}

// ปุ่ม "🎲 สุ่มให้": ไฟกะพริบวนปุ่มบทลงโทษแล้วหยุดที่อันที่สุ่มได้
let punRolling = null;
function rollPunChip() {
  clearInterval(punRolling); customOpen = false;
  const final = pickOne(PRE.filter(t => t !== draft.pun));
  if (Fx.calm) { draft.pun = final; return renderSetup(); }
  let k = 0; punRolling = setInterval(() => {
    draft.pun = ++k >= 8 ? final : pickOne(PRE); renderSetup(); Fx.tone(500 + k * 40, .04, 'square', .05);
    if (k >= 8) { clearInterval(punRolling); punRolling = null; const on = document.querySelector('#presets button.on'); if (on) on.classList.add('flick'); }
  }, 70);
}
function renderSetup() {
  show('setup');
  const hiS = draft.gameMode === 'hilo';
  $('modePanel').hidden = false; $('gmClassic').className = hiS ? '' : 'on'; $('gmHilo').className = hiS ? 'on' : '';
  $('punPanel').hidden = hiS; $('cntPanel').hidden = hiS; $('coverPanel').hidden = hiS; $('hlSetPanel').hidden = !hiS; $('hsGlass').className = draft.hlSet === 'sip' ? '' : 'on'; $('hsSip').className = draft.hlSet === 'sip' ? 'on' : ''; $('cvOn').className = draft.cover ? 'on' : ''; $('cvOff').className = draft.cover ? '' : 'on';
  $('gmHint').textContent = hiS ? 'ทุกคนเลือก 2 เลขก่อน แล้วหัวห้องเขย่าลูกเต๋า 2 ลูกใต้ฝา เลขตรงลูกเต๋า 1 ลูก = ' + HL_SETS[draft.hlSet === 'sip' ? 'sip' : 'glass'].low + ' ตรง 2 ลูก = ' + HL_SETS[draft.hlSet === 'sip' ? 'sip' : 'glass'].high + ' ไม่ตรง = รอด (เล่นต่อได้เรื่อยๆ)' : 'เลือกเลขไว้ก่อน เลขของใครออกครบก่อน คนนั้นโดน';
  $('setName').hidden = editing; $('saveSetup').textContent = editing ? 'บันทึก' : localSetup ? 'ต่อไป: เพิ่มเพื่อน' : solo ? 'เริ่มทดลองเล่น' : 'สร้างห้อง';
  const loc = isLocal(); $('cardPanel').hidden = loc || hiS; $('setName').querySelector('h3').textContent = localSetup ? 'ชื่อผู้เล่นคนแรก' : 'ชื่อของคุณ';
  $('setupTitle').textContent = loc ? 'เล่นเครื่องเดียว' : solo && !editing ? 'ทดลองเล่นคนเดียว' : 'ตั้งกติกา';
  const rnd = draft.punMode === 'random';
  $('rollPun').hidden = rnd; $('rollPun').onclick = rollPunChip;
  $('pmFixed').className = rnd ? '' : 'on'; $('pmRand').className = rnd ? 'on' : '';
  const custom = !rnd && (customOpen || !PRE.includes(draft.pun)); // "เพิ่มเอง" ถูกเลือกอยู่ (เฉพาะโหมดอันเดียว)
  let chips;
  if (rnd) { // โหมดสุ่ม: ติ๊กเลือกชุดที่จะสุ่มจากปุ่มสำเร็จรูป
    chips = PRE.map(t => { const on = draft.pool.includes(t), b = el('button', 'pool' + (on ? ' on' : ''), t); b.setAttribute('aria-pressed', on); b.onclick = () => { draft.pool = on ? draft.pool.filter(x => x !== t) : [...draft.pool, t]; renderSetup(); }; return b; });
    const all = draft.pool.length === PRE.length, tog = el('button', 'dice', all ? 'ล้างทั้งหมด' : 'เลือกทั้งหมด'); tog.onclick = () => { draft.pool = all ? [] : [...PRE]; renderSetup(); };
    $('presets').replaceChildren(...chips, tog);
  } else {
    chips = PRE.map(t => { const b = el('button', !custom && draft.pun === t ? 'on' : '', t); b.onclick = () => { customOpen = false; draft.pun = t; renderSetup(); }; return b; });
    const add = el('button', custom ? 'on' : '', '✏️ เพิ่มเอง');
    add.onclick = () => { if (!custom) { customOpen = true; draft.pun = ''; } renderSetup(); $('pun').focus(); };
    $('presets').replaceChildren(...chips, add);
  }
  $('poolHint').hidden = !rnd; if (rnd) { const k = draft.pool.length; $('poolHint').textContent = k < 2 ? `⚠️ เลือกอย่างน้อย 2 อัน (ตอนนี้ ${k})` : `ทุกครั้งที่มีคนแพ้ จะสุ่มจาก ${k} บทลงโทษนี้`; $('poolHint').style.color = k < 2 ? 'var(--hot)' : ''; }
  $('punWrap').hidden = !custom;
  if (document.activeElement !== $('pun')) $('pun').value = PRE.includes(draft.pun) ? '' : draft.pun;
  const cm = modeOf(draft); $('cardOff').className = cm === 'off' ? 'on' : ''; $('cardOn').className = cm === 'instant' ? 'on' : ''; $('cardHand').className = cm === 'hand' ? 'on' : '';
  const okPun = rnd || punUsesCards(draft.pun);
  const HINT = { off: 'ไม่ใช้การ์ด', instant: 'คนแพ้จั่วการ์ด 1 ใบทันที ตรงกับบทลงโทษ = รอดตัว ไม่ตรง = ดื่มตามปกติ หรือได้การ์ดชวนเพื่อนรับโทษด้วย', hand: 'โดน "ดื่มหมด 1 แก้ว" ได้จั่วการ์ดเก็บไว้ ใช้อัตโนมัติตั้งแต่รอบถัดไปเมื่อแพ้ (การ์ดป้องกันที่ตรงกับบทลงโทษก่อน ถ้าไม่มีใช้การ์ดชวนเพื่อน) การ์ดอยู่จนออกจากห้อง' };
  $('cardHint').textContent = cm !== 'off' && !okPun ? '⚠️ บทลงโทษที่พิมพ์เองไม่ใช้การ์ด (ใช้ได้เฉพาะปุ่มสำเร็จรูป)' : HINT[cm];
  $('cardHint').style.color = cm !== 'off' && !okPun ? 'var(--hot)' : '';
  $('counts').replaceChildren(...[1, 2, 3].map(k => { const b = el('button', draft.n === k ? 'on' : '', k); b.append(el('small', '', 'ตัวเลข')); b.onclick = () => { draft.n = k; renderSetup(); }; return b; }));
}

// ห้องในมุมมองของหน้าจอ: นับเฉพาะลูกเต๋าที่แสดงอนิเมชันจบแล้ว
const vroom = () => ({ ...room, rolls: Rules.rolls(room).slice(0, shown) });

function sync() {
  if (!room) return;
  const total = Rules.rolls(room).length;
  if (room.phase === 'play') uiView = null;
  if (room.phase !== 'play') { shown = 0; primed = true; hlPrep = hlShown = hlDone = hlFx = 0; hlLast = null; return render(); }
  if (isHilo(room)) { primed = true; return render(); }
  if (!primed) { shown = total; primed = true; return render(); } // เข้าห้องกลางเกม: ไม่ต้องเล่นย้อน
  if (total < shown) shown = total;                                // เริ่มรอบใหม่
  if (total > shown && !animating) return animateNext();
  render();
}

function animateNext() {
  animating = true;
  const before = vroom(), idx = shown, v = Rules.rolls(room)[idx];
  const d = Rules.danger(before), tense = d.length > 0;
  show('play'); initStage();
  document.body.classList.toggle('tense', tense);
  tense ? setStatus(['ระวัง…', ...orList(d)], true) : setStatus(['กำลังทอย…']);
  $('roll').disabled = true;
  if (tense) Fx.heartbeat();
  (room.cover ? Fx.throwCup : Fx.throwDie)(v, tense, () => {
    shown = idx + 1; animating = false; rolling = false; lastRollEnd = Date.now();
    document.body.classList.remove('tense');
    const lost = Rules.losers(vroom()).length;
    pendingLoss = lost > 0;
    renderPlay();
    if (lost) setTimeout(celebrateLoss, 700);
    sync(); // ถ้ามีลูกเต๋าที่ตามมาอีก
  });
}

// การ์ดของคนแพ้: เริ่มคว่ำ แล้วพลิกเปิดพร้อมกันทุกเครื่องหลังผลแพ้ขึ้นจอสักครู่
function renderCards(L) {
  const box = $('cardBox'), rows = cardRows(L), lead = $('result').querySelector('.lead');
  if (!rows.length) { box.hidden = true; box.replaceChildren(); lead.textContent = 'โดนแล้ว!'; return; }
  box.hidden = false; $('result').querySelector('.card').classList.toggle('multi', rows.length > 1); // หลายคน: ย่อให้พอดีจอ
  box.replaceChildren(...rows.map(({ p, c, o, label, wait }) => {
    const row = el('div', 'crow' + (cardsOpen ? ' open' : '') + (o.safe ? ' safe' : '') + (o.miss ? ' miss' : '') + (o.keep ? ' keep' : '') + (o.share ? ' share' : ''));
    const fc = el('div', 'fc'), fci = el('div', 'fci'), back = el('div', 'face back', '🃏'), front = el('div', 'face front'); front.append(el('b', '', c.short[0]), el('small', '', c.short[1]));
    fci.append(back, front); fc.append(fci);
    const ci = el('div', 'ci'); ci.append(el('b', '', p.name), el('span', 'cn', cardsOpen ? label + c.name : wait), el('span', 'co', o.text));
    if (o.pending && p.uid === uid) { // คนแพ้เลือกเพื่อนที่จะมารับโทษด้วย
      const pk = el('div', 'shpick'), ok = el('button', 'shok', 'ยืนยัน');
      o.elig.forEach(x => { const on = shSel.includes(x.uid), b = el('button', 'shb' + (on ? ' on' : ''), x.name); b.type = 'button';
        b.onclick = () => { shSel = on ? shSel.filter(u => u !== x.uid) : [...shSel, x.uid].slice(-o.need); renderCards(L); }; pk.append(b); });
      ok.type = 'button'; ok.disabled = shSel.length !== o.need;
      ok.onclick = () => { ok.disabled = true; db.ref(`rooms/${code}/players/${uid}/shareWith`).set(shSel); };
      pk.append(ok); ci.append(pk);
    }
    row.append(fc, ci); return row;
  }));
  const allSafe = rows.filter(r => r.o.safe).length === L.length;
  lead.textContent = cardsOpen && allSafe ? 'รอดตัวไปก่อน! 🛡️' : 'โดนแล้ว!';
}
// สุ่มบทลงโทษ: ชื่อบทลงโทษวิ่งวนในกล่องแล้วหยุดที่อันที่หัวห้องสุ่มได้ (ทุกเครื่องหยุดที่อันเดียวกัน) จากนั้นค่อยเปิดการ์ด
function resultExtras() {
  if (isRand(room) && room.drawnPun && !spinDone) return spinPun();
  scheduleReveal();
}
function spinPun() {
  if (spinTimer) return;
  const pool = room.pool.length ? room.pool : [room.drawnPun], t0 = Date.now(); let i = Math.floor(Math.random() * pool.length);
  const finish = () => { clearInterval(spinTimer); spinTimer = null; spinDone = true; $('what').classList.remove('spin'); $('what').textContent = room.drawnPun; Fx.tone(740, .18, 'triangle', .2); renderCards(Rules.losers(vroom())); scheduleReveal(); };
  if (Fx.calm) return finish();
  $('what').classList.add('spin');
  spinTimer = setInterval(() => {
    if (Date.now() - t0 > 1400 || !room) return finish();
    $('what').textContent = pool[i++ % pool.length]; Fx.tone(500 + (i % 5) * 60, .04, 'square', .05);
  }, 90);
}
// หัวห้องเลือกเพื่อนแทนให้อัตโนมัติ: บอท / เหลือเพื่อนพอดีจำนวนที่ต้องเลือก / คนแพ้ไม่เลือกภายใน 15 วินาที
function hostShares(force) {
  if (!isHost() || !room) return;
  const L = Rules.losers(vroom()), patch = {};
  cardRows(L).forEach(({ p, o }) => {
    if (!o.pending || !(force || isBot(p) || o.elig.length === o.need)) return;
    const pool = o.elig.map(x => x.uid), pick = [];
    while (pick.length < o.need) pick.push(...pool.splice(Math.floor(Math.random() * pool.length), 1));
    patch[`players/${p.uid}/shareWith`] = pick;
  });
  if (Object.keys(patch).length) hostUpdate(patch);
}
function scheduleReveal() {
  if (cardsOpen || cardTimer || $('cardBox').hidden) return;
  if (isRand(room) && !spinDone) return; // รอให้บทลงโทษหยุดสุ่มก่อน
  cardTimer = setTimeout(() => {
    cardTimer = null; cardsOpen = true; if (!room) return;
    const L = Rules.losers(vroom()); renderCards(L); hostShares(false); setTimeout(() => hostShares(true), 15000);
    cardRows(L).some(r => r.o.safe) ? [660, 880, 1175].forEach((f, i) => Fx.tone(f, .25, 'sine', .18, i * .1)) : Fx.tone(520, .2, 'triangle', .15);
  }, 1100);
}
// การ์ดในมือของเรา (โหมดสะสม): แสดงในล็อบบี้ หน้ารอ และหน้าเล่น แตะป้ายดูรายละเอียด
function renderHand() {
  const hand = modeOf(room) === 'hand' ? handOf(uid) : [], boxes = document.querySelectorAll('.handbox');
  boxes.forEach(box => {
    box.hidden = !hand.length; if (!hand.length) return box.replaceChildren();
    const count = {}; hand.forEach(i => { count[i] = (count[i] || 0) + 1; });
    const rnd = isRand(room), fitNow = i => !rnd && (CARDS[i].share ? punUsesCards(effPun(room)) : CARDS[i].pun === effPun(room));
    box.replaceChildren(el('span', 'hl', 'การ์ดของคุณ · แตะดู'), ...Object.keys(count).map(Number).map(i => {
      const b = el('button', 'hchip ' + (rnd ? '' : fitNow(i) ? 'fit' : 'dim'), (CARDS[i].share ? '👥 ' : '🛡️ ') + CARDS[i].short.join(' ') + (count[i] > 1 ? ` ×${count[i]}` : ''));
      b.type = 'button'; b.onclick = () => openCardInfo(i); return b;
    }));
  });
}
function openCardInfo(i) {
  const c = CARDS[i], n = handOf(uid).filter(x => x === i).length, fit = !isRand(room) && c.pun === effPun(room);
  $('csBadge').replaceChildren(el('b', '', c.short[0]), el('small', '', c.short[1]));
  $('csName').textContent = c.name; $('csCount').textContent = `คุณมี ${n} ใบ`;
  $('csUse').textContent = c.swap ? 'ใช้ตอนแพ้แล้วไม่มีการ์ดป้องกันที่ตรงกับบทลงโทษ — เลือกเพื่อน 1 คนที่ไม่ได้แพ้ ให้รับโทษแทนคุณ (คุณรอดตัว)' : c.share ? `ใช้ตอนแพ้แล้วไม่มีการ์ดป้องกันที่ตรงกับบทลงโทษ — เลือกเพื่อน ${c.share} คนที่ไม่ได้แพ้ มารับโทษเดียวกันกับคุณด้วย (คุณยังดื่มตามปกติ)` : `ใช้ป้องกันเมื่อโดนบทลงโทษ “${c.pun}”`;
  const st = $('csState'); st.classList.toggle('ok', fit);
  if (c.share) { const okNow = isRand(room) || punUsesCards(room.pun); st.classList.toggle('ok', okNow && !isRand(room)); st.textContent = okNow ? '✅ ใช้ได้อัตโนมัติเมื่อแพ้โดยไม่มีการ์ดป้องกันที่ตรง (และมีเพื่อนที่ไม่ได้แพ้)' : '⏳ บทลงโทษที่พิมพ์เองไม่ใช้การ์ด'; $('cardSheet').hidden = false; return; }
  st.textContent = isRand(room) ? `🎲 ห้องนี้สุ่มบทลงโทษทุกครั้งที่แพ้ — ถ้าสุ่มได้ “${c.pun}” การ์ดจะป้องกันให้อัตโนมัติ` : fit ? '✅ ใช้ได้กับบทลงโทษของห้องตอนนี้ — ถ้าแพ้รอบหน้า จะรอดตัว' : `⏳ ยังใช้ไม่ได้ บทลงโทษของห้องตอนนี้คือ “${room.pun}” (เก็บไว้จนกว่าจะโดน “${c.pun}”)`;
  $('cardSheet').hidden = false;
}

function celebrateLoss() {
  pendingLoss = false; if (!Rules.losers(vroom()).length) return;
  $('result').hidden = false; Fx.confetti($('fx')); Fx.loseSting(); resultExtras();
  document.body.classList.add('quake'); setTimeout(() => document.body.classList.remove('quake'), 600);
  const b = isHost() ? $('again') : null; if (b) b.focus();
}

let threeWait = null;
function initStage() {
  if (flatInit) return;
  if (!window.THREE) { // three.js โหลดแบบ async ถ้ายังมาไม่ถึง: รอแล้วลองใหม่ (ระหว่างนั้นโชว์แบบแบน)
    $('flat').hidden = false;
    if (!threeWait) threeWait = setInterval(() => { if (window.THREE) { clearInterval(threeWait); threeWait = null; if (room) render(); } }, 250);
    return;
  }
  flatInit = true; Fx.init3d($('stage'), $('flat'));
}

const hlOf = () => (room.hl && room.hl.st ? room.hl : { st: 'pick', r: 1 });
// ผลของทุกคน เรียงคนที่โดนหนักสุดก่อน (ใช้สำเนา picks ที่หัวห้องเก็บไว้ตอนเปิดฝา)
function hlRows(hl) {
  return Rules.list(room).map(p => { const pk = (hl.picks || {})[p.uid], ok = !!pk && pk.length === 2; return { p, pk: ok ? pk : [], hits: ok ? hlHits(pk, hl.dice) : -1 }; }).sort((x, y) => y.hits - x.hits);
}
function renderHilo() {
  show('play'); initStage();
  const host = isHost(), hl = hlOf(), list = Rules.list(room), open = hl.st === 'open' && Array.isArray(hl.dice);
  $('roomchip').hidden = !!room.local; $('pcode').replaceChildren(...tilesOf(code)); $('mute').textContent = Fx.muted ? '🔇' : '🔊';
  $('punBanner').classList.remove('drawn'); $('punBanner').classList.add('hlb'); document.querySelector('#punBanner .pbl').textContent = 'กติกาไฮโล'; $('rule').textContent = `ตรง 1 ลูก = ${hlSetOf(room).low} · ตรง 2 ลูก = ${hlSetOf(room).high}`;
  const res = $('result'); res.classList.add('hl'); res.querySelector('.card').classList.remove('multi'); $('again').textContent = 'รอบต่อไป ▶'; $('edit').textContent = 'แก้กติกา';
  $('roll').textContent = '🥣 เขย่า'; $('waitroll').textContent = 'รอหัวห้องเขย่า…'; $('myHand').hidden = true;
  const myPk = me() ? me().picks : [], readyN = list.filter(p => p.picks.length === 2).length;
  $('hlPick').hidden = open;
  if (!open) {
    if (hlPrep !== hl.r) { hlPrep = hl.r; animating = false; Fx.hiloReady(...(hlLast || [])); }
    res.hidden = true; document.body.classList.remove('tense');
    const ready = myPk.length === 2;
    $('hlT').textContent = ready ? (hl.r > 1 ? 'ล็อกเลขแล้ว ✅ ใช้เลขเดิม · แตะเลขอื่นเพื่อเปลี่ยน' : 'ล็อกเลขแล้ว ✅ แตะเลขอื่นเพื่อเปลี่ยน') : 'เลือกเลข 2 ตัว แล้วรอหัวห้องเขย่า';
    $('hlNums').replaceChildren(...[1, 2, 3, 4, 5, 6].map(v => { const on = myPk.includes(v), b = el('button', on ? 'on' : '', v); b.type = 'button'; b.setAttribute('aria-pressed', on); b.onclick = () => hlToggle(v); return b; }));
    if (!room.local) setStatus([`พร้อม ${readyN}/${list.length} คน` + (host ? ' · แตะลูกเต๋าเพื่อเขย่าได้' : '')]);
    if (room.local) { $('hlPick').hidden = true; setStatus([`พร้อม ${readyN}/${list.length} คน · แตะชื่อเพื่อเลือกเลขลับ`]); }
    $('board').replaceChildren(...list.map(p => { const w = el('div', 'pl' + (p.uid === uid && !room.local ? ' me' : '')), ok = p.picks.length === 2;
      if (room.local) { w.classList.add('hltap'); w.onclick = () => openSecret(p.uid); w.append(el('b', '', p.name), el('div', 'hlst' + (ok ? ' ok' : ''), ok ? '✅ ล็อกแล้ว (แตะเพื่อเปลี่ยน)' : '👆 แตะเพื่อเลือกเลข')); return w; }
      w.append(el('b', '', p.name + (p.uid === uid && !room.local ? ' (คุณ)' : '') + (isStale(p) && p.uid !== uid ? ' 📴' : '') + (p.uid === room.hostUid ? ' 👑' : '')));
      if (p.uid === uid) { const g = el('div', 'balls'); p.picks.forEach(v => g.append(dieEl(v, 'sel'))); if (!p.picks.length) g.append(el('span', 'dim', 'ยังไม่เลือก')); w.append(g); } else w.append(el('div', 'hlst' + (ok ? ' ok' : ''), ok ? '✅ ล็อกเลขแล้ว' : '⏳ กำลังเลือก'));
      return w; }));
    $('roll').hidden = !host; $('roll').disabled = animating; $('roll').textContent = `🥣 เขย่า (พร้อม ${readyN}/${list.length})`;
    $('waitroll').hidden = host; $('playfoot').hidden = false;
    return;
  }
  // เปิดฝาแล้ว
  $('hlSheet').hidden = true; $('roll').hidden = true; $('waitroll').hidden = true; $('playfoot').hidden = true;
  if (hlShown !== hl.r) {
    hlShown = hl.r; hlLast = [hl.dice[0], hl.dice[1]];
    if (hlPrep === hl.r) { // เห็นรอบนี้ตั้งแต่ต้น: เขย่าแล้วเปิดฝาพร้อมกันทุกเครื่อง
      animating = true; res.hidden = true; setStatus(['กำลังเขย่า…']);
      Fx.hiloReveal(hl.dice[0], hl.dice[1], () => { animating = false; hlDone = hl.r; lastRollEnd = Date.now(); if (room && room.phase === 'play' && isHilo(room)) renderHilo(); });
    } else { hlPrep = hl.r; Fx.hiloShow(hl.dice[0], hl.dice[1]); hlDone = hl.r; }
  }
  const rows = hlRows(hl), worst = Math.max(...rows.map(r => r.hits));
  $('board').replaceChildren(...rows.map(({ p, pk, hits }) => { const w = el('div', 'pl' + (p.uid === uid ? ' me' : ''));
    w.append(el('b', '', p.name)); const g = el('div', 'balls'); pk.forEach(v => g.append(dieEl(v, hl.dice.includes(v) && hlDone === hl.r ? 'hit' : 'off'))); w.append(g); return w; }));
  if (animating || hlDone !== hl.r) return;
  setStatus(['ออก', hl.dice[0], 'และ', hl.dice[1]], worst > 0);
  res.querySelector('.boom').textContent = worst === 2 ? '🍺' : worst === 1 ? '🥃' : '🎉';
  res.querySelector('.lead').textContent = 'เขย่าเสร็จ! ลูกเต๋าออก'; $('who').textContent = hl.dice.join('  ·  ');
  res.querySelector('.card').classList.toggle('multi', rows.length > 3);
  const S = hlSetOf(room), TITLE = { 2: S.high + ' 🍺', 1: S.low + ' 🥃', 0: 'รอดตัว 🎉', '-1': 'ไม่ได้เลือก (ข้ามรอบนี้)' };
  $('hlRes').replaceChildren(...[2, 1, 0, -1].map(h => {
    const g = rows.filter(r => r.hits === h); if (!g.length) return null;
    const box = el('div', 'hgrp h' + Math.max(h, 0) + (h < 0 ? ' skip' : '')); box.append(el('div', 'hgh', TITLE[h]));
    g.forEach(({ p, pk }) => { const r = el('div', 'hrow' + (p.uid === uid && !room.local ? ' me' : '')), b = el('div', 'balls');
      pk.forEach(v => b.append(dieEl(v, hl.dice.includes(v) ? 'hit' : 'off')));
      r.append(el('b', '', p.name + (p.uid === uid && !room.local ? ' (คุณ)' : '')), b); box.append(r); });
    return box;
  }).filter(Boolean));
  const mine = room.local ? null : rows.find(r => r.p.uid === uid);
  $('hlMine').hidden = !mine; if (mine) { $('hlMine').className = 'h' + Math.max(mine.hits, 0); $('hlMine').textContent = mine.hits < 0 ? 'คุณไม่ได้เลือกเลข รอบนี้ข้ามไป' : mine.hits === 0 ? 'คุณรอดตัว 🎉' : 'คุณโดน: ' + hlVerdict(room, mine.hits); }
  const dbl = hl.dice[0] === hl.dice[1]; $('hlNote').hidden = !dbl; if (dbl) $('hlNote').textContent = `ออกคู่ ${hl.dice[0]}·${hl.dice[0]} — ใครเลือก ${hl.dice[0]} ถือว่าตรง 2 ลูก`;
  $('hostbtns').hidden = !host; $('guestwait').hidden = host; $('guestwait').textContent = 'รอหัวห้องเริ่มรอบใหม่…';
  if (res.hidden || hlFx !== hl.r) { hlFx = hl.r; res.hidden = false; Fx.confetti($('fx')); worst > 0 ? Fx.loseSting() : [660, 880, 1175].forEach((f, i) => Fx.tone(f, .25, 'sine', .18, i * .1)); }
  res.hidden = false;
}

function renderPlay() {
  if (isHilo(room)) return renderHilo();
  $('result').classList.remove('hl'); $('punBanner').classList.remove('hlb'); $('hlPick').hidden = true; document.querySelector('#punBanner .pbl').textContent = 'บทลงโทษ';
  $('again').textContent = 'เล่นอีกรอบ'; $('edit').textContent = 'แก้บทลงโทษ / เลข'; $('roll').textContent = '🎲 ทอยลูกเต๋า'; $('waitroll').textContent = 'รอหัวห้องทอยลูกเต๋า…'; $('guestwait').textContent = 'รอหัวห้องเริ่มรอบใหม่…';
  { const bx = $('result').querySelector('.boom'); bx.textContent = '💥'; $('result').querySelector('.card').classList.remove('multi'); }
  show('play'); initStage();
  const host = isHost(), vr = vroom(), rolls = Rules.rolls(vr), L = Rules.losers(vr), d = Rules.danger(vr);
  const rr = isRand(room), rtxt = rr ? (room.drawnPun || '🎲 สุ่มเมื่อมีคนแพ้') : room.pun;
  $('roomchip').hidden = !!room.local; $('pcode').replaceChildren(...tilesOf(code)); // เล่นเครื่องเดียวไม่มีรหัสห้อง
  $('punBanner').classList.toggle('drawn', rr && !!room.drawnPun && $('rule').textContent !== rtxt); $('rule').textContent = rtxt;
  $('mute').textContent = Fx.muted ? '🔇' : '🔊';
  if (!animating) {
    const lastV = rolls[rolls.length - 1];
    L.length ? setStatus(['ออก', lastV, '!'], true)
      : d.length ? setStatus(['ลุ้น! ออก', ...orList(d), 'มีคนโดน'], true)
      : rolls.length ? setStatus([`ทอยไป ${rolls.length} ครั้ง · ล่าสุดออก`, lastV])
      : setStatus([host ? 'แตะโต๊ะหรือกดปุ่มเพื่อทอย' : 'รอหัวห้องทอยลูกเต๋า']);
    Fx.show(rolls[rolls.length - 1]);
  }
  $('board').replaceChildren(...Rules.list(vr).map(p => {
    const left = Rules.left(p, rolls).length, w = el('div', 'pl' + (left === 1 ? ' near' : '') + (p.uid === uid ? ' me' : ''));
    w.append(el('b', '', p.name + (p.uid === uid && !room.local ? ' (คุณ)' : '') + (isStale(p) && p.uid !== uid ? ' 📴' : '') + (handOf(p.uid).length ? ` 🃏${handOf(p.uid).length}` : '') + (left === 1 ? ' 😱' : '')));
    const g = el('div', 'balls'); p.picks.forEach(v => g.append(dieEl(v, rolls.includes(v) ? 'hit' : 'off')));
    w.append(g); return w;
  }));
  renderHand();
  $('roll').hidden = !host || !!L.length; $('roll').disabled = rolling || animating; $('playfoot').hidden = $('roll').hidden && $('waitroll').hidden;
  $('waitroll').hidden = host || !!L.length; $('playfoot').hidden = $('roll').hidden && $('waitroll').hidden;
  if (L.length) {
    $('who').textContent = L.map(p => p.name).join(' + ');
    if (isRand(room)) { if (spinDone) $('what').textContent = room.drawnPun; else if (!spinTimer) $('what').textContent = '🎲'; } else $('what').textContent = room.pun;
    $('hostbtns').hidden = !host; $('guestwait').hidden = host;
    renderCards(L);
    if (!animating && !pendingLoss) { $('result').hidden = false; resultExtras(); }
  } else { $('result').hidden = true; cardsOpen = false; clearTimeout(cardTimer); cardTimer = null; clearInterval(spinTimer); spinTimer = null; spinDone = false; $('what').classList.remove('spin'); $('cardBox').hidden = true; }
}

/* ---------- เริ่มต้น ---------- */
const HOME_BTNS = ['goCreate', 'goJoin', 'goLocal', 'goSolo'];
async function boot() {
  { let t = 'party'; try { t = localStorage.getItem(THEME_KEY) || 'party'; } catch {} applyTheme(t); }
  // โชว์หน้าแรกทันที (ไม่รอเชื่อมต่อ Firebase ซึ่งครั้งแรกใช้หลายวินาที) แล้วเปิดปุ่มเมื่อพร้อม
  show('home'); HOME_BTNS.forEach(id => { $(id).disabled = true; }); say('กำลังเชื่อมต่อ…');
  try { db = await initDb(); } catch (e) { say('เชื่อมต่อฐานข้อมูลไม่ได้: ' + e.message); return; }
  realDb = db; uid = db.uid; window.__uid = uid;
  document.querySelectorAll('.themeBtn').forEach(b => { b.onclick = openThemes; });
  $('themeClose').onclick = () => { $('themeSheet').hidden = true; };
  $('themeSheet').onclick = e => { if (e.target === $('themeSheet')) $('themeSheet').hidden = true; };
  $('csClose').onclick = () => { $('cardSheet').hidden = true; };
  $('cardSheet').onclick = e => { if (e.target === $('cardSheet')) $('cardSheet').hidden = true; };
  $('mockBanner').hidden = !db.mock;
  const nameVal = () => store.get(NAME) || '';
  $('goCreate').onclick = () => { say(''); exitSolo(); customOpen = false; editing = false; uiView = null; draft = newDraft(3, 'off'); $('nameC').value = nameVal(); renderSetup(); };
  $('goLocal').onclick = () => { say(''); enterSolo(true); customOpen = false; editing = false; uiView = null; draft = newDraft(2, 'off'); $('nameC').value = nameVal() || 'ฉัน'; renderSetup(); };
  $('addFriend').onsubmit = addFriend;
  $('goSolo').onclick = () => { say(''); enterSolo(); customOpen = false; editing = false; uiView = null; draft = newDraft(2, 'hand'); $('nameC').value = nameVal() || 'ฉัน'; renderSetup(); };
  $('goJoin').onclick = () => { say(''); $('nameJ').value = nameVal(); $('codeIn').value = ''; codeTiles(); show('join'); $('codeIn').focus(); };
  $('saveSetup').onclick = () => (editing ? saveEdit() : createRoom());
  $('doJoin').onclick = joinRoom;
  $('b-setup').onclick = () => { say(''); if (editing) { editing = false; uiView = null; render(); } else { exitSolo(); show('home'); } };
  $('b-join').onclick = () => { say(''); show('home'); };
  $('b-lobby').onclick = $('b-wait').onclick = leaveRoom;
  $('exitBtn').onclick = () => { if (confirm(solo ? 'ออกจากเกมนี้และกลับหน้าแรก?' : isHost() ? 'ออกจากเกม? (ถ้ามีคนอื่นอยู่ จะส่งหัวห้องให้คนต่อไป)' : 'ออกจากเกมและกลับหน้าแรก?')) leaveRoom(); };
  $('b-pick').onclick = () => { uiView = 'lobby'; render(); };
  $('confirmPick').onclick = () => { uiView = room && room.local ? 'lobby' : null; render(); };
  $('toPick').onclick = $('wEdit').onclick = () => { uiView = 'pick'; render(); };
  $('editSet').onclick = () => { customOpen = false; editing = true; draft = { hlSet: room.hlSet === 'sip' ? 'sip' : 'glass', cover: !!room.cover, gameMode: isHilo(room) ? 'hilo' : 'classic', pun: isRand(room) || isHilo(room) ? PRE[0] : room.pun, n: room.n, cardMode: modeOf(room), punMode: isRand(room) ? 'random' : 'fixed', pool: isRand(room) && room.pool.length ? [...room.pool] : [...PRE] }; uiView = 'setup'; render(); };
  $('pun').oninput = () => { draft.pun = $('pun').value; renderSetup(); };
  $('pmFixed').onclick = () => { draft.punMode = 'fixed'; renderSetup(); };
  $('pmRand').onclick = () => { draft.punMode = 'random'; customOpen = false; if (!draft.pool.length) draft.pool = [...PRE]; renderSetup(); };
  $('hsOk').onclick = () => { if (hsSel.length !== 2 || !room || !room.players[hsUid]) return; db.ref(`rooms/${code}/players/${hsUid}/picks`).set(hsSel); $('hlSheet').hidden = true; hsUid = null; hsSel = []; };
  $('hsCancel').onclick = () => { $('hlSheet').hidden = true; hsUid = null; };
  $('hsGlass').onclick = () => { draft.hlSet = 'glass'; renderSetup(); }; $('hsSip').onclick = () => { draft.hlSet = 'sip'; renderSetup(); };
  $('cvOn').onclick = () => { draft.cover = true; renderSetup(); }; $('cvOff').onclick = () => { draft.cover = false; renderSetup(); };
  $('gmClassic').onclick = () => { draft.gameMode = 'classic'; renderSetup(); }; $('gmHilo').onclick = () => { draft.gameMode = 'hilo'; renderSetup(); };
  $('cardOff').onclick = () => { draft.cardMode = 'off'; renderSetup(); }; $('cardOn').onclick = () => { draft.cardMode = 'instant'; renderSetup(); }; $('cardHand').onclick = () => { draft.cardMode = 'hand'; renderSetup(); };
  const codeTiles = () => { const v = $('codeIn').value.replace(/\D/g, '').slice(0, 4); $('codeIn').value = v; [...$('joinTiles').querySelectorAll('.tile')].forEach((t, i) => { t.textContent = v[i] || ''; t.classList.toggle('cur', i === Math.min(v.length, 3)); }); };
  $('codeIn').oninput = codeTiles; $('codeIn').onkeydown = e => { if (e.key === 'Enter') joinRoom(); };
  $('stage').onclick = stageTap; makeBokeh();
  $('roomchip').onclick = async () => { // แตะรหัสห้องเพื่อคัดลอก
    const l = $('rcl'); let done = false;
    try { await navigator.clipboard.writeText(code); done = true; } catch {}
    l.textContent = done ? 'คัดลอกแล้ว ✓' : 'รหัสห้อง'; setTimeout(() => { l.textContent = 'ห้อง'; }, 1300);
  };
  $('start').onclick = startGame; $('roll').onclick = roll; $('again').onclick = again; $('edit').onclick = editSetup;
  $('mute').onclick = () => { Fx.setMuted(!Fx.muted); $('mute').textContent = Fx.muted ? '🔇' : '🔊'; };
  show('home');
  // กลับเข้าห้องเดิมหลังรีเฟรช (ห้องจริง หรือห้องทดลองคนเดียว) และกลับไปหน้าเดิม (เลือกเลข/ล็อบบี้)
  try { const v = sessionStorage.getItem('dice-view'); if (v === 'pick' || v === 'lobby') uiView = v; pickUid = sessionStorage.getItem('dice-pickuid') || null; } catch {}
  let soloSaved = null; try { soloSaved = JSON.parse(store.get(SOLO_KEY) || 'null'); } catch {}
  const last = store.get(LAST);
  if (soloSaved && soloSaved.code) {
    enterSolo(); uid = db.uid = soloSaved.uid || db.uid;
    const s = await db.ref('rooms/' + soloSaved.code).once('value');
    if (s.exists() && s.val().players && s.val().players[uid]) watch(soloSaved.code); else { store.set(SOLO_KEY, null); exitSolo(); }
  } else if (last) {
    const s = await db.ref('rooms/' + last).once('value');
    if (s.exists() && s.val().players && s.val().players[uid]) watch(last); else store.set(LAST, null);
  }
  HOME_BTNS.forEach(id => { $(id).disabled = false; }); say('');
  window.__ready = true;
}
boot();
