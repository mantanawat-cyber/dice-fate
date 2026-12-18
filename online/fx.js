/* เอฟเฟกต์ของเกม (ย้ายมาจาก prototype): เสียง, ลูกเต๋า 3D, พลุ
   ใช้ผ่านตัวแปร Fx เท่านั้น — Fx.init3d(stageEl), Fx.show(v), Fx.throwDie(v,tense,done), Fx.confetti(), Fx.tone(...) */
const Fx = (() => {
  const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const MUTE = 'dice-mute';
  let muted = false;
  try { muted = localStorage.getItem(MUTE) === '1'; } catch {}
  const d6 = () => { const a = new Uint8Array(1); do crypto.getRandomValues(a); while (a[0] >= 252); return a[0] % 6 + 1; };
  const mk = (t, c) => { const e = document.createElement(t); if (c) e.className = c; return e; };

  /* ---------- เสียง ---------- */
  let ac;
  function tone(f, dur, type = 'sine', vol = .15, when = 0, to) {
    if (muted) return;
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)(); ac.resume();
      const t = ac.currentTime + when, o = ac.createOscillator(), g = ac.createGain();
      o.type = type; o.frequency.setValueAtTime(f, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + dur);
      o.connect(g).connect(ac.destination); o.start(t); o.stop(t + dur);
    } catch {}
  }
  const buzz = p => { try { navigator.vibrate && navigator.vibrate(p); } catch {} };
  function setMuted(m) { muted = m; try { localStorage.setItem(MUTE, m ? '1' : '0'); } catch {} }

  /* ---------- ลูกเต๋า 3D ---------- */
  let R, scene, cam, die, shadow, ring, stage, flatEl, zoom = 0, tableMesh, railMesh, lipMesh, rimLight, hemi, shakeAmp = 0, shX = 0, shY = 0, sparkTex, appliedTable = '', appliedDie = '';
  // สีตามธีม (อ่านจากตัวแปร CSS --t3-* โดย app.js)
  let T3 = { table: '#14705a', rail: '#ffb938', rim: '#ff4d8d', ground: '#5a2a80', surface: 'felt', die: 'ivory', glow: 0, conf: ['#ffc94a', '#ff3d6e', '#6fe7ff', '#8dff8a', '#ffffff'] };
  // ลายพื้นผิวโต๊ะ (วาดด้วย canvas ไม่ใช้ไฟล์ภาพ): felt=สักหลาด wood=ไม้ grid=ตารางเรืองแสง water=ริ้วน้ำ
  function surfaceTex(kind, base, line) {
    const S = 512, c = mk('canvas'); c.width = c.height = S; const x = c.getContext('2d'), rnd = (a, b) => a + Math.random() * (b - a);
    x.fillStyle = base; x.fillRect(0, 0, S, S);
    if (kind === 'felt') { for (let i = 0; i < 14000; i++) { x.fillStyle = Math.random() < .5 ? 'rgba(255,255,255,.07)' : 'rgba(0,0,0,.09)'; x.fillRect(rnd(0, S), rnd(0, S), 1.6, 1.6); } }
    else if (kind === 'wood') { for (let i = 0; i < 70; i++) { const y = rnd(0, S); x.strokeStyle = `rgba(${Math.random() < .5 ? '0,0,0' : '255,220,170'},${rnd(.05, .16)})`; x.lineWidth = rnd(1, 4); x.beginPath(); x.moveTo(0, y); for (let px = 0; px <= S; px += 32) x.lineTo(px, y + Math.sin(px / 60 + i) * rnd(2, 6)); x.stroke(); } }
    else if (kind === 'grid') { x.strokeStyle = line; x.globalAlpha = .55; x.lineWidth = 2; for (let i = 0; i <= S; i += 32) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, S); x.stroke(); x.beginPath(); x.moveTo(0, i); x.lineTo(S, i); x.stroke(); } x.globalAlpha = 1; }
    else if (kind === 'water') { for (let i = 0; i < 22; i++) { const y = i * S / 22; x.strokeStyle = `rgba(255,255,255,${rnd(.08, .2)})`; x.lineWidth = rnd(2, 5); x.beginPath(); for (let px = 0; px <= S; px += 8) { const yy = y + Math.sin(px / 38 + i * 1.3) * 6; px ? x.lineTo(px, yy) : x.moveTo(px, yy); } x.stroke(); } }
    const g = x.createRadialGradient(S / 2, S / 2, S * .1, S / 2, S / 2, S * .72); g.addColorStop(0, 'rgba(255,255,255,.14)'); g.addColorStop(1, 'rgba(0,0,0,.35)'); x.fillStyle = g; x.fillRect(0, 0, S, S); // แสงกลางโต๊ะ ขอบมืด
    const t = new THREE.CanvasTexture(c); t.anisotropy = 4; return t;
  }
  function applyT3() {
    if (!R) return;
    const tk = [T3.table, T3.surface, T3.rim].join('|');
    if (tk !== appliedTable) { appliedTable = tk; const old = tableMesh.material.map; tableMesh.material.map = surfaceTex(T3.surface, T3.table, T3.rim); tableMesh.material.color.set('#ffffff'); tableMesh.material.needsUpdate = true; if (old) old.dispose(); }
    railMesh.material.color.set(T3.rail); lipMesh.material.color.set(T3.rail).multiplyScalar(.4);
    railMesh.material.emissive.set(+T3.glow ? T3.rail : '#000000'); railMesh.material.emissiveIntensity = +T3.glow ? .9 : 0;
    rimLight.color.set(T3.rim); hemi.groundColor.set(T3.ground);
    if (T3.die !== appliedDie) { appliedDie = T3.die; const olds = die.material; die.material = dieMaterials(); olds.forEach(m => { m.map && m.map.dispose(); m.dispose(); }); }
    if (cup) cup.material.color.set(T3.rail);
    if (die2) die2.material = die.material;
    draw();
  }
  function setTheme(o) { T3 = { ...T3, ...o }; applyT3(); }
  const FACE = [3, 4, 5, 2, 1, 6];           // ลำดับหน้า +x -x +y -y +z -z
  const NORM = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  // ชุดสีลูกเต๋าตามธีม
  const DIE = {
    ivory: { a: '#fffdf6', b: '#f1dfc0', pip: '#2a1244', one: '#e01d55' },
    bar: { a: '#fff3d6', b: '#e8c98a', pip: '#4a2a12', one: '#d9480f' },
    casino: { a: '#ee4552', b: '#a4101c', pip: '#ffffff', one: '#ffffff' },
    neon: { a: '#1b1158', b: '#0a0630', pip: '#3df5ff', one: '#ff2e97', glow: true },
    beach: { a: '#ffffff', b: '#bfeff5', pip: '#0a4a6a', one: '#ff6b3d' },
  };
  function tex(v) {
    const S = DIE[T3.die] || DIE.ivory;
    const c = mk('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
    const g = x.createRadialGradient(100, 90, 20, 128, 128, 200); g.addColorStop(0, S.a); g.addColorStop(1, S.b); x.fillStyle = g; x.fillRect(0, 0, 256, 256);
    const m = { 1: [4], 2: [2, 6], 3: [2, 4, 6], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] }[v];
    m.forEach(i => {
      const px = 68 + i % 3 * 60, py = 68 + (i / 3 | 0) * 60, r = v === 1 ? 38 : 24, col = v === 1 || v === 4 ? S.one : S.pip;
      if (!S.glow) { x.beginPath(); x.arc(px, py + 3, r, 0, 7); x.fillStyle = 'rgba(0,0,0,.18)'; x.fill(); }
      x.save(); if (S.glow) { x.shadowColor = col; x.shadowBlur = 16; }
      x.beginPath(); x.arc(px, py, r, 0, 7); x.fillStyle = col; x.fill(); x.restore();
    });
    const t = new THREE.CanvasTexture(c); t.anisotropy = 4; return t;
  }
  function dieMaterials() {
    const S = DIE[T3.die] || DIE.ivory;
    return FACE.map(n => { const map = tex(n); return new THREE.MeshStandardMaterial({ map, roughness: S.glow ? .4 : .28, metalness: .05, ...(S.glow ? { emissive: new THREE.Color('#ffffff'), emissiveMap: map, emissiveIntensity: .55 } : {}) }); });
  }
  function blob(inner) {
    const c = mk('canvas'); c.width = c.height = 128; const x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, inner); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c);
  }
  function init3d(stageEl, flat) {
    stage = stageEl; flatEl = flat;
    if (R) return true;
    if (!window.THREE) { flat.hidden = false; return false; }
    try {
      R = new THREE.WebGLRenderer({ antialias: true, alpha: true }); R.setPixelRatio(Math.min(devicePixelRatio, 2)); stage.prepend(R.domElement);
      scene = new THREE.Scene(); cam = new THREE.PerspectiveCamera(36, 1, .1, 100);
      hemi = new THREE.HemisphereLight(0xfff4e0, 0x5a2a80, .85); scene.add(hemi);
      const sun = new THREE.DirectionalLight(0xffffff, .55); sun.position.set(-3, 6, 4); scene.add(sun);
      const rim = new THREE.PointLight(0xff4d8d, .7, 20); rim.position.set(3, 2, -3); scene.add(rim); rimLight = rim;
      const table = new THREE.Mesh(new THREE.CircleGeometry(3.3, 64), new THREE.MeshStandardMaterial({ color: 0x14705a, roughness: 1 })); table.rotation.x = -Math.PI / 2; table.position.y = -.02; scene.add(table); tableMesh = table;
      const rail = new THREE.Mesh(new THREE.TorusGeometry(3.35, .17, 20, 90), new THREE.MeshStandardMaterial({ color: 0xffb938, metalness: .6, roughness: .3 })); rail.rotation.x = -Math.PI / 2; scene.add(rail); railMesh = rail;
      const lip = new THREE.Mesh(new THREE.TorusGeometry(3.22, .07, 12, 90), new THREE.MeshStandardMaterial({ color: 0x331a00, roughness: .7 })); lip.rotation.x = -Math.PI / 2; lip.position.y = .03; scene.add(lip); lipMesh = lip;
      const fl = (map, s, y) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(s, s), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.position.y = y; scene.add(m); return m; };
      fl(blob('rgba(255,255,210,.22)'), 6.4, 0); shadow = fl(blob('rgba(0,0,0,.7)'), 2.6, .01); ring = fl(blob('rgba(255,210,90,.9)'), 4, .005); ring.material.opacity = 0;
      const geo = new THREE.BoxGeometry(1.4, 1.4, 1.4, 16, 16, 16), pos = geo.attributes.position, nor = geo.attributes.normal, v = new THREE.Vector3(), c = new THREE.Vector3(), r = .2, h = .7 - r, cl = a => Math.max(-h, Math.min(h, a));
      for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i); c.set(cl(v.x), cl(v.y), cl(v.z)); v.sub(c).normalize(); nor.setXYZ(i, v.x, v.y, v.z); v.multiplyScalar(r).add(c); pos.setXYZ(i, v.x, v.y, v.z); }
      die = new THREE.Mesh(geo, dieMaterials()); die.position.y = .7; scene.add(die); appliedDie = T3.die;
      new ResizeObserver(size).observe(stage); size(); applyT3(); return true;
    } catch (e) { R = null; die = null; flat.hidden = false; return false; }
  }
  function size() { const w = stage.clientWidth, h = stage.clientHeight; if (!R || !w || !h) return; R.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); draw(); }
  function view(z) { const a = cam.aspect, d = Math.max(11.6, 10.8 / a) * (1 - z * .3); cam.position.set(shX, d * .87 + shY, d * .5); cam.lookAt(0, z * .5, 0); }
  function draw() { if (!R) return; if (shakeAmp > .003) { shX = (Math.random() - .5) * shakeAmp; shY = (Math.random() - .5) * shakeAmp; shakeAmp *= .86; } else { shX = shY = 0; } view(zoom); R.render(scene, cam); }
  function rest(v) { const i = FACE.indexOf(v || 1); return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(...NORM[i]), new THREE.Vector3(0, 1, 0)); }
  function show(v) {
    if (die) { if (die2) { cancelAnimationFrame(hlRaf); die2.visible = cup.visible = false; shadow.visible = true; } die.visible = true; die.quaternion.copy(rest(v)); die.position.set(0, .7, 0); shadow.position.set(0, .01, 0); shadow.scale.setScalar(1); ring.material.opacity = 0; zoom = 0; draw(); }
    else if (flatEl) { flatEl.hidden = false; flatEl.textContent = v || '🎲'; }
  }
  function throwDie(v, tense, done) {
    const dur = calm ? 300 : tense ? 3800 : 2100;
    if (!die) { flatEl.hidden = false; flatEl.textContent = '…'; setTimeout(() => { flatEl.textContent = v; done(); }, dur); return; }
    const end = rest(v).premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (d6() - 3.5) * .12));
    const axis = new THREE.Vector3(1, (d6() - 3.5) / 4, (d6() - 3.5) / 3).normalize(), spin = Math.PI * 2 * (tense ? 8 : 5), sx = (d6() - 3.5) * .5, q = new THREE.Quaternion();
    let t0, hops = 0, tick = 0;
    function step(now) {
      t0 = t0 || now; const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, tense ? 4 : 3);
      q.setFromAxisAngle(axis, -spin * (1 - e)); die.quaternion.copy(q).multiply(end);
      const b = Math.min(1, k / .85), seg = b < .45 ? 0 : b < .72 ? 1 : b < .9 ? 2 : 3, edge = [0, .45, .72, .9, 1], u = (b - edge[seg]) / (edge[seg + 1] - edge[seg]), up = b < 1 ? Math.sin(Math.PI * u) * [2.6, 1.1, .45, .12][seg] : 0;
      if (seg > hops) { hops = seg; tone(180 - seg * 25, .12, 'triangle', .35, 0, 60); buzz(20); }
      die.position.set(sx * (1 - e) * 2, .7 + up + (calm ? 0 : Math.sin(k * 40) * (1 - e) * .05), (1 - e) * 1.6);
      shadow.position.set(die.position.x, .01, die.position.z); shadow.scale.setScalar(1 / (1 + up * .35));
      zoom = calm ? 0 : Math.pow(Math.max(0, (k - .45) / .55), 2) * (tense ? 1 : .45);
      const beat = Math.floor(e * spin / 1.6); if (beat > tick) { tick = beat; tone(700 + e * 500, .04, 'square', .04); }
      draw();
      if (k < 1) requestAnimationFrame(step); else { tone(880, .25, 'sine', .2); tone(1320, .35, 'sine', .15, .08); flash(); burst(tense ? 1.6 : 1); shakeAmp = calm ? 0 : tense ? .32 : .13; done(); }
    }
    requestAnimationFrame(step);
  }

  /* ---------- โหมดไฮโล: ลูกเต๋า 2 ลูกอยู่ใต้ฝาครอบ เปิดฝาพร้อมกัน ---------- */
  let die2, cup, hlRaf = 0;
  const HX = 1.05, spot = i => (i ? HX : -HX);
  function ensureHilo() {
    if (die2) return true; if (!die) return false;
    die2 = new THREE.Mesh(die.geometry, die.material); scene.add(die2);
    const prof = []; for (let i = 0; i <= 18; i++) { const t = i / 18 * Math.PI / 2; prof.push(new THREE.Vector2(Math.cos(t) * 2.45, Math.sin(t) * 2.7)); }
    cup = new THREE.Mesh(new THREE.LatheGeometry(prof, 48), new THREE.MeshStandardMaterial({ color: T3.rail, metalness: .55, roughness: .3, side: THREE.DoubleSide }));
    const knob = new THREE.Mesh(new THREE.SphereGeometry(.3, 16, 12), cup.material); knob.position.y = 2.85; cup.add(knob);
    const edge = new THREE.Mesh(new THREE.TorusGeometry(2.45, .09, 10, 48), cup.material); edge.rotation.x = Math.PI / 2; cup.add(edge);
    scene.add(cup); die2.visible = cup.visible = false; return true;
  }
  function placeDice() { [die, die2].forEach((d, i) => { d.visible = true; d.position.set(spot(i), .7, 0); }); shadow.visible = false; ring.material.opacity = 0; zoom = 0; }
  const faceUp = (d, v) => d.quaternion.copy(rest(v).premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (d6() - 3.5) * .12)));
  function settle() { let n = 0; (function f() { draw(); if (++n < 16 && shakeAmp > .003) hlRaf = requestAnimationFrame(f); })(); }
  // วางฝาครอบลูกเต๋า (ซ่อนแต้ม) drop = ให้ฝาหล่นลงมา
  function hiloReady(drop) {
    if (!ensureHilo()) { if (flatEl) { flatEl.hidden = false; flatEl.textContent = '🥣'; } return; }
    cancelAnimationFrame(hlRaf); placeDice(); faceUp(die, d6()); faceUp(die2, d6());
    cup.visible = true; cup.scale.setScalar(1); cup.rotation.set(0, 0, 0); cup.position.set(0, 0, 0);
    if (!drop || calm) return draw();
    let t0; const step = now => { t0 = t0 || now; const k = Math.min(1, (now - t0) / 380); cup.position.y = 3.2 * (1 - k * k); draw();
      if (k < 1) hlRaf = requestAnimationFrame(step); else { tone(150, .14, 'triangle', .4, 0, 70); buzz(25); shakeAmp = .1; settle(); } };
    hlRaf = requestAnimationFrame(step);
  }
  // เขย่าฝา แล้วเปิดฝา เผยแต้ม a, b
  function hiloReveal(a, b, done) {
    if (!ensureHilo()) { if (flatEl) { flatEl.hidden = false; flatEl.textContent = '…'; } return setTimeout(() => { if (flatEl) flatEl.textContent = a + ' · ' + b; done(); }, 900); }
    cancelAnimationFrame(hlRaf); placeDice(); faceUp(die, a); faceUp(die2, b);
    cup.visible = true; cup.scale.setScalar(1); cup.rotation.set(0, 0, 0); cup.position.set(0, 0, 0);
    const T1 = calm ? 200 : 1300, T2 = calm ? 150 : 650; let t0, tick = 0, lifted = false;
    const step = now => {
      t0 = t0 || now; const el = now - t0;
      if (el < T1) {
        const amp = .32 * (1 - el / T1 * .3);
        cup.position.set(Math.sin(el / 38) * amp, Math.abs(Math.sin(el / 55)) * .22, Math.cos(el / 44) * amp * .8); cup.rotation.z = Math.sin(el / 31) * .06;
        const beat = Math.floor(el / 90); if (beat > tick) { tick = beat; tone(300 + (beat % 3) * 90, .05, 'square', .06); buzz(8); }
      } else {
        if (!lifted) { lifted = true; tone(300, .25, 'sawtooth', .08, 0, 900); }
        const k = Math.min(1, (el - T1) / T2), e = 1 - Math.pow(1 - k, 3);
        cup.position.set(e * 1.2, e * 3.4, -e * .6); cup.rotation.set(0, 0, -e * .9); cup.scale.setScalar(1 - e * .25);
        if (k >= 1) { cup.visible = false; tone(880, .25, 'sine', .2); tone(1320, .35, 'sine', .15, .08); flash(); burst(1.3, spot(0), 0); burst(1.3, spot(1), 0); shakeAmp = calm ? 0 : .12; settle(); return done(); }
      }
      draw(); hlRaf = requestAnimationFrame(step);
    };
    hlRaf = requestAnimationFrame(step);
  }
  // โหมดปกติ: ลูกเต๋าลูกเดียวทอยใต้ฝาครอบ — ฝาหล่นปิด เขย่า (ลุ้นนานขึ้นถ้ามีคนใกล้แพ้) แล้วยกฝาเผยแต้ม v
  function throwCup(v, tense, done) {
    if (!ensureHilo()) return throwDie(v, tense, done);
    cancelAnimationFrame(hlRaf); die2.visible = false; die.visible = true; shadow.visible = false; ring.material.opacity = 0;
    die.position.set(0, .7, 0); faceUp(die, d6()); zoom = 0;
    cup.visible = true; cup.scale.setScalar(1); cup.rotation.set(0, 0, 0); cup.position.set(0, 3.2, 0);
    const D = calm ? 1 : 380, S = calm ? 150 : tense ? 2600 : 1300, L = calm ? 120 : 650; let t0, tick = 0, landed = false, lifted = false;
    const step = now => {
      t0 = t0 || now; const el = now - t0;
      if (el < D) { const k = el / D; cup.position.y = 3.2 * (1 - k * k); }
      else if (el < D + S) {
        if (!landed) { landed = true; tone(150, .14, 'triangle', .4, 0, 70); buzz(25); }
        const e = el - D, k = e / S, amp = .3 * (1 - k * .3) * (tense ? 1 + k * .5 : 1);
        cup.position.set(Math.sin(e / 38) * amp, Math.abs(Math.sin(e / 55)) * .22, Math.cos(e / 44) * amp * .8); cup.rotation.z = Math.sin(e / 31) * .06;
        const beat = Math.floor(e / (tense ? 70 : 90)); if (beat > tick) { tick = beat; tone((tense ? 260 : 300) + (beat % 3) * 90 + (tense ? k * 300 : 0), .05, 'square', .06); buzz(8); }
        zoom = calm ? 0 : tense ? Math.pow(k, 2) * .8 : 0;
      } else {
        if (!lifted) { lifted = true; cup.position.set(0, 0, 0); faceUp(die, v); tone(300, .25, 'sawtooth', .08, 0, 900); }
        const k = Math.min(1, (el - D - S) / L), e = 1 - Math.pow(1 - k, 3);
        cup.position.set(e * 1.2, e * 3.4, -e * .6); cup.rotation.set(0, 0, -e * .9); cup.scale.setScalar(1 - e * .25);
        if (k >= 1) { cup.visible = false; shadow.visible = true; shadow.position.set(0, .01, 0); tone(880, .25, 'sine', .2); tone(1320, .35, 'sine', .15, .08); flash(); burst(tense ? 1.6 : 1, 0, 0); shakeAmp = calm ? 0 : tense ? .32 : .13; settle(); return done(); }
      }
      draw(); hlRaf = requestAnimationFrame(step);
    };
    hlRaf = requestAnimationFrame(step);
  }
  // แสดงผลที่เปิดฝาแล้วทันที (เข้าห้องกลางรอบ / รีเฟรช)
  function hiloShow(a, b) {
    if (!ensureHilo()) { if (flatEl) { flatEl.hidden = false; flatEl.textContent = a + ' · ' + b; } return; }
    cancelAnimationFrame(hlRaf); placeDice(); faceUp(die, a); faceUp(die2, b); cup.visible = false; draw();
  }
  // ประกายกระจายตอนลูกเต๋าลงโต๊ะ
  function burst(power, ox, oz) {
    if (calm || !scene) return;
    if (!sparkTex) sparkTex = blob('rgba(255,255,255,1)');
    const N = Math.round(26 * power), p = new Float32Array(N * 3), vel = [];
    for (let i = 0; i < N; i++) { p[i * 3] = ox === undefined ? die.position.x : ox; p[i * 3 + 1] = .25; p[i * 3 + 2] = oz === undefined ? die.position.z : oz; const a = Math.random() * 6.283, s = (.8 + Math.random() * 1.6) * power; vel.push([Math.cos(a) * s, 1.2 + Math.random() * 2 * power, Math.sin(a) * s]); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    const m = new THREE.PointsMaterial({ size: .22, map: sparkTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: new THREE.Color(T3.rim) });
    const pts = new THREE.Points(g, m); pts.frustumCulled = false; scene.add(pts);
    let t0;
    (function f(now) {
      t0 = t0 || now || performance.now(); const k = Math.min(1, ((now || t0) - t0) / 700);
      for (let i = 0; i < N; i++) { p[i * 3] += vel[i][0] * .016; p[i * 3 + 1] += vel[i][1] * .016; p[i * 3 + 2] += vel[i][2] * .016; vel[i][1] -= .07; }
      g.attributes.position.needsUpdate = true; m.opacity = 1 - k; draw();
      if (k < 1) requestAnimationFrame(f); else { scene.remove(pts); g.dispose(); m.dispose(); }
    })(performance.now());
  }
  function flash() {
    if (calm || !ring) return; let t0;
    (function f(now) { t0 = t0 || now || performance.now(); const k = Math.min(1, ((now || t0) - t0) / 600); ring.material.opacity = (1 - k) * .9; ring.scale.setScalar(.6 + k); draw(); if (k < 1) requestAnimationFrame(f); })(performance.now());
  }

  /* ---------- พลุ + จังหวะลุ้น + จอสั่น ---------- */
  function confetti(canvas) {
    if (calm) return; const c = canvas, x = c.getContext('2d'); c.width = innerWidth; c.height = innerHeight;
    const P = Array.from({ length: 150 }, (_, i) => ({ x: c.width / 2, y: c.height * .4, vx: (Math.random() - .5) * 16, vy: -Math.random() * 15 - 2, c: T3.conf[i % T3.conf.length], a: Math.random() * 6 })); let n = 0;
    (function f() { x.clearRect(0, 0, c.width, c.height); P.forEach(p => { p.x += p.vx; p.y += p.vy; p.vy += .4; p.vx *= .98; p.a += .2; x.fillStyle = p.c; x.fillRect(p.x, p.y, 9, 5 + Math.sin(p.a) * 5); }); if (++n < 140) requestAnimationFrame(f); else x.clearRect(0, 0, c.width, c.height); })();
  }
  function heartbeat() { for (let i = 0; i < 5; i++) { tone(70, .15, 'sine', .5, i * .75); tone(60, .15, 'sine', .4, i * .75 + .18); } }
  function loseSting() { buzz([200, 80, 300]); [523, 415, 330, 262].forEach((f, i) => tone(f, .35, 'sawtooth', .12, i * .17)); }

  return { tone, buzz, setTheme, init3d, show, throwDie, throwCup, hiloReady, hiloReveal, hiloShow, confetti, heartbeat, loseSting, setMuted, get muted() { return muted; }, get calm() { return calm; }, redraw: draw };
})();
