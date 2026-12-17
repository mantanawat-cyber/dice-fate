/* ลูกเต๋าชี้ชะตา — ระบบห้องออนไลน์ (ขั้น 1–2: ห้อง, เข้าห้อง, เลือกเลข, หัวห้องทอย, ผล)
   ข้อมูลห้องที่ rooms/{code}:
   { hostUid, phase:'lobby'|'play', pun, n, players:{uid:{name,picks,joinedAt}}, rolls:[...] }
   หัวห้องเป็นคนเขียนทุกอย่างยกเว้นข้อมูลของตัวเอง (ชื่อ/เลขที่เลือก) ผู้เล่นเขียนได้แค่ players/{uid} ของตัวเอง */

// เวลา (มิลลิวินาที): ส่งสัญญาณทุก hb, ถือว่าหลุดเมื่อเงียบเกิน stale (ต้องมากกว่า 20 วินาทีที่กฎ Firebase กำหนด)
const T = Object.assign({ hb: 8000, stale: 30000, tick: 3000 }, window.DICE_TIMING || {});
const PRE = ['ดื่มหมด 1 แก้ว', 'ดื่มครึ่งแก้ว', 'ดื่ม 1 อึกโตๆ', 'ดื่ม 2 อึกโตๆ', 'ดื่ม 1 อึกเล็ก'];
const $ = id => document.getElementById(id);
const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x !== undefined) e.textContent = x; return e; };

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
  list: room => Object.entries(room.players || {}).map(([uid, p]) => ({ uid, name: p.name, picks: p.picks || [], joinedAt: p.joinedAt || 0, seen: p.seen || 0 }))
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
const LAST = 'dice-room', NAME = 'dice-name';
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} },
};
const isBot = p => String(p.uid).startsWith('bot_');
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
let uiView = null, draft = { pun: PRE[0], n: 3 }, editing = false;
const AV = ['#6fe7ff', '#8dff8a', '#ffb3d9', '#ffd96b', '#c9a8ff', '#ffa07a'];

/* ---------- โหมดทดลองคนเดียว ---------- */
function enterSolo() {
  solo = true; db = makeMockDb(); uid = db.uid;
  $('mockBanner').textContent = 'โหมดทดลองคนเดียว: เล่นกับบอทในเครื่อง ไม่เชื่อมต่อเพื่อน'; $('mockBanner').hidden = false;
}
function exitSolo() {
  if (!solo) return; solo = false; db = realDb; uid = db.uid;
  $('mockBanner').hidden = !db.mock; $('mockBanner').textContent = 'โหมดทดสอบในเครื่อง (ยังไม่ได้ตั้งค่า Firebase)';
}

/* ---------- เข้า/ออกห้อง ---------- */
function watch(c) {
  unwatch();
  code = c; if (!solo) store.set(LAST, c); shown = 0; animating = false; primed = false; pendingLoss = false;
  roomRef = db.ref('rooms/' + c);
  let seen = false;
  roomRef.on('value', s => {
    if (!s.exists()) {
      if (seen) { say('ห้องถูกปิดแล้ว'); }
      leaveLocal(); return;
    }
    seen = true; room = s.val();
    // Firebase ตัด array ว่างทิ้ง จึงเติมค่าเริ่มต้นกลับ
    room.rolls = room.rolls || [];
    Object.values(room.players || {}).forEach(p => { p.picks = p.picks || []; });
    if (!me()) { say('คุณไม่ได้อยู่ในห้องนี้แล้ว'); leaveLocal(); return; }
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
function leaveLocal() { exitSolo(); uiView = null; editing = false; $('result').hidden = true; unwatch(); code = null; room = null; store.set(LAST, null); show('home'); }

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
  if (!draft.pun.trim()) return say('ใส่บทลงโทษก่อน');
  store.set(NAME, name); say('');
  for (let i = 0; i < 12; i++) {
    const c = String(1000 + Math.floor(Math.random() * 9000));
    const r = await db.ref('rooms/' + c).transaction(cur => cur ? undefined : {
      hostUid: uid, phase: 'lobby', pun: draft.pun.trim(), n: draft.n, createdAt: Date.now(),
      players: { [uid]: { name, picks: [], joinedAt: Date.now(), seen: db.TS }, ...(solo ? makeBots(draft.n) : {}) },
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
    await roomRef.update({ hostUid: next.uid, [`players/${uid}`]: null });
  } else await roomRef.remove();
  leaveLocal();
}

/* ---------- การกระทำ ---------- */
const hostUpdate = patch => roomRef.update(patch);
function saveEdit() { // หัวห้องแก้กติกาจากหน้าตั้งกติกา
  const patch = { pun: draft.pun.trim(), n: draft.n };
  if (draft.n !== room.n) Rules.list(room).forEach(p => { patch[`players/${p.uid}/picks`] = p.picks.slice(0, draft.n); });
  hostUpdate(patch); uiView = null; editing = false; render();
}
function togglePick(v) {
  const p = me(), on = p.picks.includes(v);
  if (!on && p.picks.length >= room.n) return;
  const picks = on ? p.picks.filter(a => a !== v) : [...p.picks, v].sort();
  db.ref(`rooms/${code}/players/${uid}/picks`).set(picks);
}
function startGame() { hostUpdate({ phase: 'play', rolls: null }); }
async function roll() {
  if (rolling || animating || !isHost() || Rules.losers(vroom()).length) return;
  rolling = true; $('roll').disabled = true;
  const v = Rules.d6();
  await hostUpdate({ rolls: [...Rules.rolls(room), v] }); // ทุกเครื่อง (รวมหัวห้อง) เล่นอนิเมชันตามผลนี้เอง
}
let lastRollEnd = 0, hintTimer = null;
// แตะที่ใดก็ได้บนโต๊ะเพื่อทอย (เฉพาะหัวห้อง) — ไม่รับแตะระหว่างอนิเมชัน และช่วงสั้นๆ หลังลูกเต๋าหยุด กันทอยพลาด
function stageTap() {
  if (!room || room.phase !== 'play' || animating || rolling || Rules.losers(vroom()).length) return;
  if (Date.now() - lastRollEnd < 700) return;
  if (!isHost()) {
    $('last').textContent = 'รอหัวห้องทอยลูกเต๋า…'; clearTimeout(hintTimer); hintTimer = setTimeout(() => { if (!animating) renderPlay(); }, 1500); return;
  }
  roll();
}
const again = () => hostUpdate({ rolls: null });
const editSetup = () => hostUpdate({ phase: 'lobby', rolls: null });

/* ---------- วาดหน้าจอ ---------- */
function render() {
  if (!room) return;
  if (room.phase === 'play') renderPlay(); else renderLobby();
}

function renderLobby() {
  $('result').hidden = true; document.body.classList.remove('tense');
  const host = isHost(), mine = me(), ready = Rules.ready(mine, room.n);
  let v = uiView;
  if (!v) v = host ? 'lobby' : ready ? 'wait' : 'pick';
  if (v === 'pick' && !uiView) uiView = 'pick'; // เข้าหน้าเลือกเลขแล้วอยู่จนกดยืนยัน ไม่ถูกสลับไปหน้ารอตอนเลือกครบ
  if (v === 'setup' && !host) v = 'lobby';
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
  $('codeTiles').replaceChildren(...tilesOf(code));
  $('lpun').textContent = room.pun; $('ln').textContent = `คนละ ${n} ตัวเลข`; $('editSet').hidden = !host;
  $('lcount').textContent = `ผู้เล่น ${list.length} คน`;
  $('plist').replaceChildren(...list.map(p => {
    const me_ = p.uid === uid, off = isStale(p) && !me_, ok = Rules.ready(p, n);
    const w = el('div', 'who' + (me_ ? ' me' : ''));
    w.append(avatar(p, list), el('div', 'nm', p.name + (p.uid === room.hostUid ? ' 👑' : '') + (me_ ? ' (คุณ)' : '') + (off ? ' 📴 หลุด' : '')));
    if (host && off) { const k = el('button', 'x', 'เอาออก'); k.onclick = () => db.ref(`rooms/${code}/players/${p.uid}`).remove(); w.append(k); }
    w.append(el('div', 'st' + (ok ? ' ok' : ''), ok ? 'เลือกครบแล้ว' : p.picks.length ? `เลือกอีก ${n - p.picks.length} ตัว` : 'ยังไม่เลือก'));
    return w;
  }));
  const why = !room.pun.trim() ? 'ใส่บทลงโทษก่อน' : list.length < 2 ? 'ต้องมีผู้เล่นอย่างน้อย 2 คน' : !list.every(p => Rules.ready(p, n)) ? 'ยังมีคนเลือกเลขไม่ครบ' : '';
  $('start').hidden = !host; $('start').disabled = !!why;
  $('why').textContent = host ? why : (why ? 'รอทุกคนเลือกเลขให้ครบ…' : 'รอหัวห้องเริ่มเกม…');
  $('toPick').textContent = ready ? 'แก้เลขของคุณ' : 'เลือกเลขของคุณ';
}

function renderPick() {
  show('pick');
  const p = me(), n = room.n;
  $('ppun').textContent = room.pun; $('pnum').textContent = `เลือก ${n} ตัวเลข`;
  $('nums').replaceChildren(...[1, 2, 3, 4, 5, 6].map(v => {
    const on = p.picks.includes(v), b = el('button', on ? 'on' : '', v);
    b.setAttribute('aria-pressed', on); b.disabled = !on && Rules.ready(p, n); b.onclick = () => { Fx.tone(500 + v * 60, .08); togglePick(v); };
    return b;
  }));
  $('chips').replaceChildren(...p.picks.map(v => el('span', 'chip', v)));
  const ok = Rules.ready(p, n);
  $('confirmPick').disabled = !ok; $('confirmPick').textContent = ok ? 'ยืนยันเลข' : `เลือกอีก ${n - p.picks.length} ตัว`;
}

function renderWait() {
  show('wait');
  const list = Rules.list(room), allReady = list.every(p => Rules.ready(p, room.n));
  $('wtitle').textContent = 'ห้อง ' + code;
  $('wmsg').textContent = allReady ? 'รอหัวห้องเริ่มเกม' : 'รอเพื่อนเลือกเลข';
  $('wchips').replaceChildren(...me().picks.map(v => el('span', 'chip', v)));
  $('wavs').replaceChildren(...list.map(p => { const d = el('div'); d.append(avatar(p, list), el('span', '', p.name)); return d; }));
}

function renderSetup() {
  show('setup');
  $('setName').hidden = editing; $('saveSetup').textContent = editing ? 'บันทึก' : solo ? 'เริ่มทดลองเล่น' : 'สร้างห้อง';
  $('setupTitle').textContent = solo && !editing ? 'ทดลองเล่นคนเดียว' : 'ตั้งกติกา';
  const custom = customOpen || !PRE.includes(draft.pun); // "เพิ่มเอง" ถูกเลือกอยู่
  const chips = PRE.map(t => { const b = el('button', !custom && draft.pun === t ? 'on' : '', t); b.onclick = () => { customOpen = false; draft.pun = t; renderSetup(); }; return b; });
  const add = el('button', custom ? 'on' : '', '✏️ เพิ่มเอง');
  add.onclick = () => { if (!custom) { customOpen = true; draft.pun = ''; } renderSetup(); $('pun').focus(); };
  $('presets').replaceChildren(...chips, add);
  $('punWrap').hidden = !custom;
  if (document.activeElement !== $('pun')) $('pun').value = PRE.includes(draft.pun) ? '' : draft.pun;
  $('counts').replaceChildren(...[1, 2, 3].map(k => { const b = el('button', draft.n === k ? 'on' : '', k); b.append(el('small', '', 'ตัวเลข')); b.onclick = () => { draft.n = k; renderSetup(); }; return b; }));
}

// ห้องในมุมมองของหน้าจอ: นับเฉพาะลูกเต๋าที่แสดงอนิเมชันจบแล้ว
const vroom = () => ({ ...room, rolls: Rules.rolls(room).slice(0, shown) });

function sync() {
  if (!room) return;
  const total = Rules.rolls(room).length;
  if (room.phase === 'play') uiView = null;
  if (room.phase !== 'play') { shown = 0; primed = true; return render(); }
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
  $('last').textContent = tense ? `ระวัง… ${d.join(' หรือ ')}!` : 'กำลังทอย…';
  $('roll').disabled = true;
  if (tense) Fx.heartbeat();
  Fx.throwDie(v, tense, () => {
    shown = idx + 1; animating = false; rolling = false; lastRollEnd = Date.now();
    document.body.classList.remove('tense');
    const lost = Rules.losers(vroom()).length;
    pendingLoss = lost > 0;
    renderPlay();
    if (lost) setTimeout(celebrateLoss, 700);
    sync(); // ถ้ามีลูกเต๋าที่ตามมาอีก
  });
}

function celebrateLoss() {
  pendingLoss = false; if (!Rules.losers(vroom()).length) return;
  $('result').hidden = false; Fx.confetti($('fx')); Fx.loseSting();
  document.body.classList.add('quake'); setTimeout(() => document.body.classList.remove('quake'), 600);
  const b = isHost() ? $('again') : null; if (b) b.focus();
}

function initStage() {
  if (flatInit) return; flatInit = true;
  Fx.init3d($('stage'), $('flat'));
}

function renderPlay() {
  show('play'); initStage();
  const host = isHost(), vr = vroom(), rolls = Rules.rolls(vr), L = Rules.losers(vr), d = Rules.danger(vr);
  $('pcode').textContent = code; $('rule').textContent = 'โทษ: ' + room.pun;
  $('mute').textContent = Fx.muted ? '🔇' : '🔊';
  if (!animating) {
    $('last').textContent = L.length ? `ออก ${rolls[rolls.length - 1]}!` : d.length ? `ลุ้น! ออก ${d.join(' หรือ ')} มีคนโดน` : rolls.length ? `ทอยไป ${rolls.length} ครั้ง · ล่าสุดออก ${rolls[rolls.length - 1]}` : (host ? 'แตะโต๊ะหรือกดปุ่มเพื่อทอย' : 'รอหัวห้องทอยลูกเต๋า');
    Fx.show(rolls[rolls.length - 1]);
  }
  $('board').replaceChildren(...Rules.list(vr).map(p => {
    const left = Rules.left(p, rolls).length, w = el('div', 'pl' + (left === 1 ? ' near' : '') + (p.uid === uid ? ' me' : ''));
    w.append(el('b', '', p.name + (p.uid === uid ? ' (คุณ)' : '') + (isStale(p) && p.uid !== uid ? ' 📴' : '') + (left === 1 ? ' 😱' : '')));
    const g = el('div', 'balls'); p.picks.forEach(v => g.append(el('span', 'ball' + (rolls.includes(v) ? ' hit' : ''), v)));
    w.append(g); return w;
  }));
  $('roll').hidden = !host || !!L.length; $('roll').disabled = rolling || animating;
  $('waitroll').hidden = host || !!L.length;
  if (L.length) {
    $('who').textContent = L.map(p => p.name).join(' + '); $('what').textContent = room.pun;
    $('hostbtns').hidden = !host; $('guestwait').hidden = host;
    if (!animating && !pendingLoss) $('result').hidden = false;
  } else $('result').hidden = true;
}

/* ---------- เริ่มต้น ---------- */
async function boot() {
  try { db = await initDb(); } catch (e) { say('เชื่อมต่อฐานข้อมูลไม่ได้: ' + e.message); return; }
  realDb = db; uid = db.uid; window.__uid = uid;
  { let t = 'party'; try { t = localStorage.getItem(THEME_KEY) || 'party'; } catch {} applyTheme(t); }
  document.querySelectorAll('.themeBtn').forEach(b => { b.onclick = openThemes; });
  $('themeClose').onclick = () => { $('themeSheet').hidden = true; };
  $('themeSheet').onclick = e => { if (e.target === $('themeSheet')) $('themeSheet').hidden = true; };
  $('mockBanner').hidden = !db.mock;
  const nameVal = () => store.get(NAME) || '';
  $('goCreate').onclick = () => { say(''); exitSolo(); customOpen = false; editing = false; uiView = null; draft = { pun: PRE[0], n: 3 }; $('nameC').value = nameVal(); renderSetup(); };
  $('goSolo').onclick = () => { say(''); enterSolo(); customOpen = false; editing = false; uiView = null; draft = { pun: PRE[0], n: 2 }; $('nameC').value = nameVal() || 'ฉัน'; renderSetup(); };
  $('goJoin').onclick = () => { say(''); $('nameJ').value = nameVal(); $('codeIn').value = ''; codeTiles(); show('join'); $('codeIn').focus(); };
  $('saveSetup').onclick = () => (editing ? saveEdit() : createRoom());
  $('doJoin').onclick = joinRoom;
  $('b-setup').onclick = () => { say(''); if (editing) { editing = false; uiView = null; render(); } else { exitSolo(); show('home'); } };
  $('b-join').onclick = () => { say(''); show('home'); };
  $('b-lobby').onclick = $('b-wait').onclick = leaveRoom;
  $('b-pick').onclick = () => { uiView = 'lobby'; render(); };
  $('confirmPick').onclick = () => { uiView = null; render(); };
  $('toPick').onclick = $('wEdit').onclick = () => { uiView = 'pick'; render(); };
  $('editSet').onclick = () => { customOpen = false; editing = true; draft = { pun: room.pun, n: room.n }; uiView = 'setup'; render(); };
  $('pun').oninput = () => { draft.pun = $('pun').value; renderSetup(); };
  const codeTiles = () => { const v = $('codeIn').value.replace(/\D/g, '').slice(0, 4); $('codeIn').value = v; [...$('joinTiles').querySelectorAll('.tile')].forEach((t, i) => { t.textContent = v[i] || ''; t.classList.toggle('cur', i === Math.min(v.length, 3)); }); };
  $('codeIn').oninput = codeTiles; $('codeIn').onkeydown = e => { if (e.key === 'Enter') joinRoom(); };
  $('stage').onclick = stageTap; makeBokeh();
  $('start').onclick = startGame; $('roll').onclick = roll; $('again').onclick = again; $('edit').onclick = editSetup;
  $('mute').onclick = () => { Fx.setMuted(!Fx.muted); $('mute').textContent = Fx.muted ? '🔇' : '🔊'; };
  show('home');
  const last = store.get(LAST);
  if (last) { // กลับเข้าห้องเดิมหลังรีเฟรช ถ้ายังอยู่ในห้อง
    const s = await db.ref('rooms/' + last).once('value');
    if (s.exists() && s.val().players && s.val().players[uid]) watch(last); else store.set(LAST, null);
  }
  window.__ready = true;
}
boot();
