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
  let R, scene, cam, die, shadow, ring, stage, flatEl, zoom = 0, tableMesh, railMesh, rimLight, hemi;
  // สีตามธีม (อ่านจากตัวแปร CSS --t3-* โดย app.js)
  let T3 = { table: '#14705a', rail: '#ffb938', rim: '#ff4d8d', ground: '#5a2a80', conf: ['#ffc94a', '#ff3d6e', '#6fe7ff', '#8dff8a', '#ffffff'] };
  function applyT3() {
    if (!R) return;
    tableMesh.material.color.set(T3.table); railMesh.material.color.set(T3.rail); rimLight.color.set(T3.rim); hemi.groundColor.set(T3.ground); draw();
  }
  function setTheme(o) { T3 = { ...T3, ...o }; applyT3(); }
  const FACE = [3, 4, 5, 2, 1, 6];           // ลำดับหน้า +x -x +y -y +z -z
  const NORM = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  function tex(v) {
    const c = mk('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
    const g = x.createRadialGradient(100, 90, 20, 128, 128, 200); g.addColorStop(0, '#fffdf6'); g.addColorStop(1, '#f1dfc0'); x.fillStyle = g; x.fillRect(0, 0, 256, 256);
    const m = { 1: [4], 2: [2, 6], 3: [2, 4, 6], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] }[v];
    m.forEach(i => {
      const px = 68 + i % 3 * 60, py = 68 + (i / 3 | 0) * 60, r = v === 1 ? 38 : 24;
      x.beginPath(); x.arc(px, py, r, 0, 7); x.fillStyle = v === 1 || v === 4 ? '#e01d55' : '#2a1244'; x.fill();
      x.beginPath(); x.arc(px, py + 3, r * .7, 0, 7); x.fillStyle = 'rgba(0,0,0,.22)'; x.fill();
    });
    const t = new THREE.CanvasTexture(c); t.anisotropy = 4; return t;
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
      const fl = (map, s, y) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(s, s), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.position.y = y; scene.add(m); return m; };
      fl(blob('rgba(255,255,210,.22)'), 6.4, 0); shadow = fl(blob('rgba(0,0,0,.7)'), 2.6, .01); ring = fl(blob('rgba(255,210,90,.9)'), 4, .005); ring.material.opacity = 0;
      const geo = new THREE.BoxGeometry(1.4, 1.4, 1.4, 16, 16, 16), pos = geo.attributes.position, nor = geo.attributes.normal, v = new THREE.Vector3(), c = new THREE.Vector3(), r = .2, h = .7 - r, cl = a => Math.max(-h, Math.min(h, a));
      for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i); c.set(cl(v.x), cl(v.y), cl(v.z)); v.sub(c).normalize(); nor.setXYZ(i, v.x, v.y, v.z); v.multiplyScalar(r).add(c); pos.setXYZ(i, v.x, v.y, v.z); }
      die = new THREE.Mesh(geo, FACE.map(n => new THREE.MeshStandardMaterial({ map: tex(n), roughness: .28, metalness: .05 }))); die.position.y = .7; scene.add(die);
      new ResizeObserver(size).observe(stage); size(); applyT3(); return true;
    } catch (e) { R = null; die = null; flat.hidden = false; return false; }
  }
  function size() { const w = stage.clientWidth, h = stage.clientHeight; if (!R || !w || !h) return; R.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); draw(); }
  function view(z) { const a = cam.aspect, d = Math.max(9.6, 8.4 / a) * (1 - z * .3); cam.position.set(0, d * .87, d * .5); cam.lookAt(0, z * .5, 0); }
  function draw() { if (!R) return; view(zoom); R.render(scene, cam); }
  function rest(v) { const i = FACE.indexOf(v || 1); return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(...NORM[i]), new THREE.Vector3(0, 1, 0)); }
  function show(v) {
    if (die) { die.quaternion.copy(rest(v)); die.position.set(0, .7, 0); shadow.position.set(0, .01, 0); shadow.scale.setScalar(1); ring.material.opacity = 0; zoom = 0; draw(); }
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
      if (k < 1) requestAnimationFrame(step); else { tone(880, .25, 'sine', .2); tone(1320, .35, 'sine', .15, .08); flash(); done(); }
    }
    requestAnimationFrame(step);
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

  return { tone, buzz, setTheme, init3d, show, throwDie, confetti, heartbeat, loseSting, setMuted, get muted() { return muted; }, get calm() { return calm; }, redraw: draw };
})();
