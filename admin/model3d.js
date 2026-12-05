// Parametric 3D model: rectangular shed with barrel-shell roof and a raised
// steel-girder solar structure above it. Units are feet. X = building length,
// Z = building width, Y = up. South faces -Z by default.
const RM3D = (() => {
  const DEF = {
    L: 355.83, W: 141.83, wallH: 37, shells: '3,4,3', shellRise: 8, midRaise: 3,
    clearance: 3, postSpacing: 13,
    watt: 585, modW: 3.71, modL: 7.48, portrait: true, stack: 2, tilt: 10, face: 'S',
    gapX: 0.08, rowGap: 1.5, margin: 2, bays: [true, true, true],
    showStructure: true, showRoof: true, showWalls: true, excluded: []
  };

  function create(el, params, onChange) {
    const P = Object.assign({}, DEF, params || {});
    P.bays = (P.bays || []).slice(); P.excluded = (P.excluded || []).slice();
    const W = () => el.clientWidth, H = () => el.clientHeight;

    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(W(), H());
    renderer.shadowMap.enabled = true;
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xcfe3ee);
    scene.fog = new THREE.Fog(0xcfe3ee, 900, 2200);
    const cam = new THREE.PerspectiveCamera(40, W() / H(), 1, 5000);
    const ctl = new THREE.OrbitControls(cam, renderer.domElement);
    ctl.enableDamping = true; ctl.maxPolarAngle = Math.PI * 0.495;

    scene.add(new THREE.HemisphereLight(0xffffff, 0x8a9a8a, 0.75));
    const sun = new THREE.DirectionalLight(0xffffff, 0.75);
    sun.position.set(-250, 420, -300); sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -320, right: 320, top: 320, bottom: -320, near: 10, far: 1500 });
    scene.add(sun);

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), new THREE.MeshLambertMaterial({ color: 0xb9c7b0 }));
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);

    const grp = new THREE.Group(); scene.add(grp);
    let panelMesh = null, panelKeys = [];
    const M = {
      wall: new THREE.MeshLambertMaterial({ color: 0xeae6dc, transparent: true, opacity: 0.92 }),
      shell: new THREE.MeshLambertMaterial({ color: 0xd8d4cc, side: THREE.DoubleSide }),
      col: new THREE.MeshLambertMaterial({ color: 0x9aa3a8 }),
      steel: new THREE.MeshLambertMaterial({ color: 0x2f3b45 }),
      panel: new THREE.MeshPhongMaterial({ color: 0xffffff, shininess: 80, specular: 0x334455 })
    };
    const C_ON = new THREE.Color(0x1b3f8f), C_OFF = new THREE.Color(0xe07a6a);
    const box = (w, h, d, mat, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; grp.add(m); return m; };

    function shellGeom(x0, span, rise, baseY, W) {
      const R = (span * span / 4 + rise * rise) / (2 * rise), half = Math.asin(span / 2 / R), N = 28;
      const cx = x0 + span / 2, cy = baseY + rise - R, pos = [], idx = [];
      for (let i = 0; i <= N; i++) {
        const a = -half + (2 * half * i) / N, x = cx + R * Math.sin(a), y = cy + R * Math.cos(a);
        pos.push(x, y, -W / 2, x, y, W / 2);
        if (i < N) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
      return g;
    }

    function layout() {
      const shells = String(P.shells).split(',').map(s => Math.max(1, parseInt(s) || 1));
      const nb = shells.length, total = shells.reduce((a, b) => a + b, 0);
      const bays = []; let x = -P.L / 2;
      shells.forEach((n, b) => {
        const len = P.L * n / total, mid = nb >= 3 && b > 0 && b < nb - 1;
        const base = P.wallH + (mid ? P.midRaise : 0);
        bays.push({ x0: x, x1: x + len, n, base, crown: base + P.shellRise, on: P.bays[b] !== false });
        x += len;
      });
      while (P.bays.length < nb) P.bays.push(true);
      P.bays.length = nb;
      const structY = Math.max(...bays.map(b => b.crown)) + P.clearance;
      const mw = P.portrait ? P.modW : P.modL, ml = P.portrait ? P.modL : P.modW;
      const t = P.tilt * Math.PI / 180, depth = ml * P.stack, dh = depth * Math.cos(t);
      const pitch = dh + P.rowGap;
      const rows = Math.max(0, Math.floor((P.W - 2 * P.margin - dh) / pitch) + 1);
      return { bays, structY, mw, ml, t, depth, dh, pitch, rows };
    }

    function build() {
      grp.clear(); panelKeys = [];
      const Lo = layout(), { bays, structY, mw, ml, t, dh, pitch, rows } = Lo;
      // Walls and columns
      if (P.showWalls) {
        bays.forEach(b => {
          const len = b.x1 - b.x0, cx = (b.x0 + b.x1) / 2;
          box(len, b.base, 0.8, M.wall, cx, b.base / 2, -P.W / 2);
          box(len, b.base, 0.8, M.wall, cx, b.base / 2, P.W / 2);
        });
        box(0.8, bays[0].base, P.W, M.wall, -P.L / 2, bays[0].base / 2, 0);
        box(0.8, bays[bays.length - 1].base, P.W, M.wall, P.L / 2, bays[bays.length - 1].base / 2, 0);
        bays.forEach(b => { for (let i = 0; i <= b.n; i++) { const x = b.x0 + (b.x1 - b.x0) * i / b.n; [-1, 1].forEach(s => box(2, b.base, 2, M.col, x, b.base / 2, s * P.W / 2)); } });
      }
      // Shell roof
      if (P.showRoof) bays.forEach(b => { const sp = (b.x1 - b.x0) / b.n; for (let i = 0; i < b.n; i++) { const m = new THREE.Mesh(shellGeom(b.x0 + i * sp, sp, P.shellRise, b.base, P.W), M.shell); m.castShadow = m.receiveShadow = true; grp.add(m); } });

      // Panels
      const zs = P.face === 'S' ? 1 : -1; // low edge toward the facing side
      const z0 = -P.W / 2 + P.margin;
      const items = [];
      bays.forEach((b, bi) => {
        if (!b.on) return;
        const avail = b.x1 - b.x0 - 2 * P.margin, cols = Math.max(0, Math.floor((avail + P.gapX) / (mw + P.gapX)));
        const used = cols * mw + (cols - 1) * P.gapX, xs = b.x0 + P.margin + (avail - used) / 2;
        for (let r = 0; r < rows; r++) {
          const zFront = z0 + r * pitch;
          for (let c = 0; c < cols; c++) for (let s = 0; s < P.stack; s++) {
            const along = (s + 0.5) * ml; // distance along slope from low edge
            const zz = zFront + along * Math.cos(t), yy = structY + 0.6 + along * Math.sin(t);
            items.push({ key: `${bi}:${r}:${c}:${s}`, x: xs + c * (mw + P.gapX) + mw / 2, y: yy, z: zs > 0 ? zz : -zz, bi, r });
          }
        }
      });
      const ex = new Set(P.excluded);
      const geo = new THREE.BoxGeometry(mw - 0.04, 0.13, ml - 0.04);
      panelMesh = new THREE.InstancedMesh(geo, M.panel, Math.max(1, items.length));
      panelMesh.count = items.length; panelMesh.castShadow = true;
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), zs > 0 ? -t : t);
      const mtx = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1);
      items.forEach((it, i) => {
        mtx.compose(new THREE.Vector3(it.x, it.y, it.z), q, one); panelMesh.setMatrixAt(i, mtx);
        panelMesh.setColorAt(i, ex.has(it.key) ? C_OFF : C_ON); panelKeys.push(it.key);
      });
      if (panelMesh.instanceColor) panelMesh.instanceColor.needsUpdate = true;
      grp.add(panelMesh);

      // Steel structure: posts on roof crowns + girders under each table row
      if (P.showStructure && rows > 0) {
        const posts = [], beams = [];
        bays.forEach(b => {
          if (!b.on) return;
          const sp = (b.x1 - b.x0) / b.n;
          // posts at shell valleys/crowns every postSpacing along X, at each row's front and back
          const nx = Math.max(1, Math.round((b.x1 - b.x0) / P.postSpacing));
          for (let i = 0; i <= nx; i++) {
            const x = b.x0 + (b.x1 - b.x0) * i / nx, u = ((x - b.x0) % sp) / sp;
            const roofY = b.base + P.shellRise * (1 - Math.pow(2 * u - 1, 2));
            for (let r = 0; r < rows; r++) {
              const zf = z0 + r * pitch, zb = zf + dh;
              [zf, zb].forEach(zz => posts.push({ x, y0: roofY, y1: structY + (zz === zb ? (P.stack * ml) * Math.sin(t) : 0), z: zs > 0 ? zz : -zz }));
            }
          }
          for (let r = 0; r < rows; r++) {
            const zf = z0 + r * pitch, zb = zf + dh;
            beams.push({ x0: b.x0, x1: b.x1, y: structY + 0.3, z: zs > 0 ? zf : -zf });
            beams.push({ x0: b.x0, x1: b.x1, y: structY + 0.3 + P.stack * ml * Math.sin(t), z: zs > 0 ? zb : -zb });
          }
        });
        const pg = new THREE.CylinderGeometry(0.17, 0.17, 1, 6), pm = new THREE.InstancedMesh(pg, M.steel, posts.length);
        posts.forEach((p, i) => { const h = Math.max(0.1, p.y1 - p.y0); mtx.compose(new THREE.Vector3(p.x, p.y0 + h / 2, p.z), new THREE.Quaternion(), new THREE.Vector3(1, h, 1)); pm.setMatrixAt(i, mtx); });
        grp.add(pm);
        const bg = new THREE.BoxGeometry(1, 0.6, 0.35), bm = new THREE.InstancedMesh(bg, M.steel, beams.length);
        beams.forEach((g, i) => { mtx.compose(new THREE.Vector3((g.x0 + g.x1) / 2, g.y, g.z), new THREE.Quaternion(), new THREE.Vector3(g.x1 - g.x0, 1, 1)); bm.setMatrixAt(i, mtx); });
        grp.add(bm);
      }
      api.stats = stats(Lo, items, ex);
      onChange && onChange(api.stats, P);
    }

    function stats(Lo, items, ex) {
      const per = Lo.bays.map(() => 0);
      let n = 0; items.forEach(it => { if (!ex.has(it.key)) { n++; per[it.bi]++; } });
      return { modules: n, kwp: n * P.watt / 1000, perBay: per, rows: Lo.rows, structHeight: Lo.structY, area: n * P.modW * P.modL };
    }

    // click a module to exclude / include it
    const ray = new THREE.Raycaster(), ptr = new THREE.Vector2(); let down = null;
    renderer.domElement.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
    renderer.domElement.addEventListener('pointerup', e => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4 || !panelMesh) return;
      const r = renderer.domElement.getBoundingClientRect();
      ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ptr, cam);
      const hit = ray.intersectObject(panelMesh)[0];
      if (!hit) return;
      const k = panelKeys[hit.instanceId], i = P.excluded.indexOf(k);
      if (e.shiftKey) { // shift-click toggles the whole row in that bay
        const [b, rr] = k.split(':'), rowKeys = panelKeys.filter(x => x.startsWith(`${b}:${rr}:`));
        const allOff = rowKeys.every(x => P.excluded.includes(x));
        P.excluded = P.excluded.filter(x => !rowKeys.includes(x)); if (!allOff) P.excluded.push(...rowKeys);
      } else if (i >= 0) P.excluded.splice(i, 1); else P.excluded.push(k);
      build();
    });

    function view(v) {
      const d = Math.max(P.L, P.W);
      const pos = { iso: [-0.75 * d, 0.6 * d, -0.9 * d], top: [0, 1.5 * d, 0.01], front: [0, 0.18 * d, -1.25 * d], side: [-1.3 * d, 0.2 * d, 0] }[v] || [-0.75 * d, 0.6 * d, -0.9 * d];
      cam.position.set(...pos); ctl.target.set(0, P.wallH * 0.7, 0); ctl.update();
    }
    function resize() { renderer.setSize(W(), H()); cam.aspect = W() / H(); cam.updateProjectionMatrix(); }
    const ro = new ResizeObserver(resize); ro.observe(el);
    let alive = true;
    (function loop() { if (!alive) return; requestAnimationFrame(loop); ctl.update(); renderer.render(scene, cam); })();

    const api = {
      params: P, stats: null, view,
      set(patch) { Object.assign(P, patch); build(); },
      snapshot() { renderer.render(scene, cam); return renderer.domElement.toDataURL('image/png'); },
      destroy() { alive = false; ro.disconnect(); renderer.dispose(); el.innerHTML = ''; }
    };
    build(); view('iso');
    return api;
  }
  return { create, DEF };
})();
