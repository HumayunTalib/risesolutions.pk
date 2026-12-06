// RISE Energy project console: login, dashboard, clients, projects, 3D model,
// drawings and quotations. Data lives encrypted in admin/data/ (published) and
// in this browser (edits).
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const uid = () => Math.random().toString(36).slice(2, 10);
  const ic = n => `<svg class="ic"><use href="#i-${n}"/></svg>`;
  const fmt = (n, d = 0) => (+n || 0).toLocaleString('en-PK', { maximumFractionDigits: d, minimumFractionDigits: d });
  const rs = n => n >= 1e7 ? 'Rs ' + fmt(n / 1e7, 2) + ' Cr' : n >= 1e5 ? 'Rs ' + fmt(n / 1e5, 1) + ' Lac' : 'Rs ' + fmt(n);
  const LS = 'rise_admin_v1', SS = 'rise_admin_key';
  const STATUS = [['Survey', '#8a96a1'], ['Design', '#15909a'], ['Quoted', '#3b7dc4'], ['Won', '#1f9d5c'], ['Installing', '#b7791f'], ['Commissioned', '#0b3b2e'], ['Lost', '#c8372d']];
  const SCOL = Object.fromEntries(STATUS);
  // Monthly share of annual PV yield for central Punjab (Lahore), Jan..Dec.
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const PROFILE = [95, 110, 140, 155, 165, 150, 135, 130, 130, 125, 105, 90].map(v => v / 1530);
  let KEY = null, RAW = null, DB = null, model = null;
  // Envelope: one random data key (KID) encrypts everything; each user has it wrapped with their own password.
  let ENV = null, ME = null; // ENV = { kid, keys: [{ id, salt, w }] }; ME = { u, name, role }
  const isAdmin = () => ME && ME.role === 'admin';

  // ---------- storage ----------
  const idb = (() => {
    let p; const open = () => p || (p = new Promise((res, rej) => { const r = indexedDB.open('rise_admin', 1); r.onupgradeneeded = () => r.result.createObjectStore('files'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
    const tx = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction('files', mode); const q = fn(t.objectStore('files')); t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error); }); };
    return { get: k => tx('readonly', s => s.get(k)), put: (k, v) => tx('readwrite', s => s.put(v, k)), del: k => tx('readwrite', s => s.delete(k)) };
  })();
  let saveT;
  const envelope = async () => ({ v: 2, kid: ENV.kid, keys: ENV.keys, ...(await RC.encJSON(KEY, DB)) });
  function save(internal) { if (!isAdmin()) return; if (!internal) { DB.rev = (DB.rev || 0) + 1; RS.changed(); } RS.Cloud.badge(); clearTimeout(saveT); saveT = setTimeout(async () => { try { localStorage.setItem(LS, JSON.stringify(await envelope())); } catch (e) { console.error(e); } }, 400); }
  async function fetchJSON(u) { const r = await fetch(u, { cache: 'no-cache' }); if (!r.ok) throw new Error(r.status); return r.json(); }
  async function fileBlob(f) {
    let box = await idb.get(f.id).catch(() => null);
    if (!box && f.seed) box = await fetchJSON(`data/${f.id}.enc`);
    if (!box) throw new Error('File not found on this device');
    return new Blob([await RC.decBytes(KEY, box)], { type: f.type });
  }

  // ---------- auth ----------
  const uidOf = async u => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('rise:' + u.trim().toLowerCase())))].map(x => x.toString(16).padStart(2, '0')).join('').slice(0, 24);
  async function wrapFor(u, pass) {
    const salt = RC.b64(crypto.getRandomValues(new Uint8Array(16)));
    const kek = await RC.keyFromRaw(await RC.deriveRaw(u, pass, salt));
    return { id: await uidOf(u), salt, w: await RC.encBytes(kek, RAW) };
  }
  function setMe(u) {
    const rec = (DB.users || []).find(x => x.u === u.trim().toLowerCase());
    ME = rec ? { ...rec } : { u, name: u, role: 'partner' };
    document.body.classList.toggle('ro', !isAdmin());
    $('#who').innerHTML = `<b>${esc(ME.name)}</b><span class="role ${ME.role}">${ME.role === 'admin' ? 'Admin' : 'Partner'}</span>`;
  }
  async function openEnv(env, u, pass) {
    const id = await uidOf(u), k = env.keys.find(x => x.id === id); if (!k) throw new Error('no user');
    const kek = await RC.keyFromRaw(await RC.deriveRaw(u, pass, k.salt));
    return RC.decBytes(kek, k.w);
  }
  const ctx = { get DB() { return DB; }, setDB: d => { DB = d; }, get KEY() { return KEY; }, get ENV() { return ENV; }, get ME() { return ME; }, isAdmin: () => isAdmin(),
    save: x => save(x), route: () => route(), chrome: (...a) => chrome(...a), kpi: (...a) => kpi(...a), pill: x => pill(x), esc, ic, fmt, rs, uid: () => uid() + uid().slice(0, 4), idb, envelope: () => envelope(), newProject: n => newProject(n) };
  async function boot(fresh) {
    RS.migrate(DB); await RS.init(ctx);
    if (await RS.syncDown()) { /* newer cloud data loaded */ }
    if (fresh && isAdmin()) { RS.log('Signed in'); save(true); }
    RS.Cloud.badge();
    setInterval(async () => { if (document.hidden) return; const a = document.activeElement; if (a && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) return; if (await RS.syncDown()) route(); }, 120e3);
  }
  async function login(user, pass) {
    const seed = await fetchJSON('data/data.enc');
    let local = null; try { local = JSON.parse(localStorage.getItem(LS) || 'null'); } catch { }
    const useLocal = local && local.v === 2 && local.kid === seed.kid;
    let env = useLocal ? local : seed;
    try { RAW = await openEnv(env, user, pass); } catch (e) { if (!useLocal) throw e; env = seed; RAW = await openEnv(seed, user, pass); }
    KEY = await RC.keyFromRaw(RAW); ENV = { kid: env.kid, keys: env.keys };
    DB = await RC.decJSON(KEY, env);
    if (local && local.salt && !local.kid) await migrateV1(local, user, pass);
    setMe(user);
    const sess = JSON.stringify({ raw: RC.b64(RAW), kid: ENV.kid, u: ME.u, exp: Date.now() + 7 * 864e5 });
    await boot(true);
    sessionStorage.setItem(SS, sess); if ($('#lrem').checked) localStorage.setItem(SS, sess); else localStorage.removeItem(SS);
  }
  // Older browsers hold edits encrypted directly with the admin password: bring them over once.
  async function migrateV1(local, user, pass) {
    try {
      const old = await RC.keyFromRaw(await RC.deriveRaw(user, pass, local.salt));
      const odb = await RC.decJSON(old, local);
      for (const c of odb.clients) for (const p of c.projects) for (const fl of p.files) if (!fl.seed) { const box = await idb.get(fl.id); if (box) await idb.put(fl.id, await RC.encBytes(KEY, await RC.decBytes(old, box))); }
      DB.clients = odb.clients; localStorage.setItem(LS, JSON.stringify(await envelope()));
    } catch { /* not this user's old data */ }
  }
  async function resume() {
    const s = JSON.parse(sessionStorage.getItem(SS) || localStorage.getItem(SS) || 'null'); if (!s || !s.kid || (s.exp && s.exp < Date.now())) { localStorage.removeItem(SS); return false; }
    try {
      RAW = RC.unb64(s.raw); KEY = await RC.keyFromRaw(RAW);
      const local = JSON.parse(localStorage.getItem(LS) || 'null');
      const env = local && local.kid === s.kid ? local : await fetchJSON('data/data.enc');
      ENV = { kid: env.kid, keys: env.keys }; DB = await RC.decJSON(KEY, env); setMe(s.u); await boot(false);
      return true;
    } catch { sessionStorage.removeItem(SS); localStorage.removeItem(SS); return false; }
  }
  $('#lform').addEventListener('submit', async e => {
    e.preventDefault(); $('#lerr').textContent = ''; $('#lbtn').disabled = true; $('#lbtn').textContent = 'Signing in…';
    try { await login($('#lu').value, $('#lp').value); start(); }
    catch { $('#lerr').textContent = 'Wrong username or password.'; }
    finally { $('#lbtn').disabled = false; $('#lbtn').textContent = 'Sign in'; }
  });
  $('#bout').onclick = () => { sessionStorage.removeItem(SS); localStorage.removeItem(SS); location.hash = ''; location.reload(); };
  $('#bexport').onclick = () => isAdmin() && exportData();
  $('#menu').onclick = () => $('#side').classList.toggle('open');
  function start() { $('#login').classList.add('hid'); $('#app').classList.remove('hid'); route(); }
  window.addEventListener('hashchange', () => KEY && route());

  async function exportData() {
    const dl = (name, obj) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(obj)], { type: 'application/json' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
    const out = []; DB.clients.forEach(c => c.projects.forEach(p => p.files.forEach(f => { if (!f.seed) out.push(f); })));
    for (const f of out) { const box = await idb.get(f.id); if (box) { dl(`${f.id}.enc`, box); f.seed = true; } }
    dl('data.enc', await envelope()); save();
    alert(`Downloaded data.enc${out.length ? ` and ${out.length} file(s)` : ''}.\n\nTo publish: put them in the site's admin/data/ folder and push to GitHub. Everything stays encrypted; each user opens it with their own password.`);
  }

  // ---------- shared calculations ----------
  const allProjects = () => DB.clients.flatMap(c => c.projects.map(p => ({ c, p })));
  function perf(p) {
    const s = p.stats || { modules: 0, kwp: 0 }, q = RQ.calc(p.quote, p.stats);
    const yieldK = +p.quote.yieldKwhKwp || 1450, gen = s.kwp * yieldK;
    const co2 = gen * 0.45 / 1000; // t/yr, grid emission factor 0.45 kg/kWh
    return { s, q, gen, monthly: PROFILE.map(f => gen * f), co2, trees: co2 / 0.022, coal: gen * 0.4 / 1000, life: Array.from({ length: 25 }, (_, i) => gen * Math.pow(0.995, i)).reduce((a, b) => a + b, 0) };
  }
  function design(p) {
    const D = p.design || (p.design = { mps: 18, voc: 52.3, tc: -0.25, tmin: 0, vmax: 1100, mppt: 10 });
    const s = p.stats || { modules: 0 }, inv = RQ.calc(p.quote, p.stats).S.inverters || 1;
    const strings = Math.ceil(s.modules / D.mps), perInv = Math.ceil(strings / inv);
    const vocMax = D.mps * D.voc * (1 + (-D.tc / 100) * (25 - D.tmin));
    return { D, strings, perInv, inv, vocMax, ok: vocMax <= D.vmax, mpptOk: perInv <= D.mppt * 2 };
  }
  const kpi = (icon, val, lab) => `<div class="kpi"><div class="ico">${ic(icon)}</div><div><b>${val}</b><span>${lab}</span></div></div>`;
  const pill = st => `<span class="pill" style="--pc:${SCOL[st] || '#8a96a1'}">${esc(st)}</span>`;

  // ---------- routing ----------
  const findC = id => DB.clients.find(c => c.id === id);
  function chrome(title, crumb, nav, actions = '') {
    $('#ptitle').textContent = title; $('#crumb').innerHTML = crumb || ''; $('#tact').innerHTML = actions;
    document.querySelectorAll('aside nav a').forEach(a => a.classList.toggle('on', a.dataset.nav === nav));
    $('#recent').innerHTML = allProjects().slice(-5).reverse().map(({ c, p }) => `<a href="#/c/${c.id}/${p.id}" data-nav="${p.id}">${ic('panel')}<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(c.name)}</span></a>`).join('');
    document.querySelectorAll('#recent a').forEach(a => a.classList.toggle('on', a.dataset.nav === nav));
    $('#side').classList.remove('open');
  }
  function route() { routeInner(); lock(); }
  function lock() {
    if (isAdmin()) return;
    const m = $('#main');
    m.querySelectorAll('input:not(#q),select,textarea').forEach(i => { i.disabled = true; });
    m.querySelectorAll('button').forEach(b => { if (!(b.dataset.t || b.dataset.v || b.dataset.dl || /print|download/i.test(b.textContent))) b.style.display = 'none'; });
  }
  new MutationObserver(() => { if (ME && !isAdmin()) lock(); }).observe(document.getElementById('main'), { childList: true, subtree: true });
  function routeInner() {
    if (model) { model.destroy(); model = null; }
    const [, a, b, c, tab] = location.hash.split('/');
    const main = $('#main'); main.onclick = null;
    if (a === 'c' && findC(b)) {
      const cl = findC(b);
      if (c) { const p = cl.projects.find(x => x.id === c); if (p) return projectView(main, cl, p, tab || 'overview'); }
      return clientView(main, cl);
    }
    if (a === 'clients') return clientsView(main);
    if (a === 'users' && isAdmin()) return usersView(main);
    if (a === 'projects') return RS.projectsView(main);
    if (a === 'traffic') return RS.trafficView(main, b);
    if (isAdmin() && a === 'library') return RS.libraryView(main);
    if (isAdmin() && a === 'history') return RS.historyView(main);
    if (isAdmin() && a === 'backups') return RS.backupsView(main);
    if (isAdmin() && a === 'blender') return RS.blenderView(main, b);
    if (isAdmin() && a === 'activity') return RS.activityView(main);
    dashboard(main);
  }

  // ---------- users & roles (admin only) ----------
  function usersView(main) {
    chrome('User access', 'Settings', 'users', `<button class="btn p" id="nu">${ic('plus')}Add user</button>`);
    const U = DB.users || (DB.users = []);
    const has = u => ENV.keys.some(k => k.id === u._id);
    const draw = async () => {
      for (const u of U) u._id = await uidOf(u.u);
      main.innerHTML = `<div class="card"><h2>${ic('users')}Users and roles<span class="muted">${U.length} accounts</span></h2><div style="overflow-x:auto"><table><thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Access</th><th></th></tr></thead><tbody>
        ${U.map((u, i) => `<tr><td><input data-i="${i}" value="${esc(u.name)}" style="max-width:220px"></td><td><code>${esc(u.u)}</code></td>
          <td><select data-r="${i}" ${u.u === ME.u ? 'disabled' : ''}><option value="admin" ${u.role === 'admin' ? 'selected' : ''}>Admin: full access</option><option value="partner" ${u.role === 'partner' ? 'selected' : ''}>Partner: view only</option></select></td>
          <td>${has(u) ? '<span class="pill" style="--pc:#1f9d5c">Active</span>' : '<span class="pill" style="--pc:#c8372d">No password</span>'}</td>
          <td class="n" style="white-space:nowrap"><button class="btn s" data-pw="${i}">Set password</button> ${u.u === ME.u ? '' : `<button class="btn s d" data-del="${i}">Remove</button>`}</td></tr>`).join('')}
        </tbody></table></div>
        <p class="muted" style="margin:14px 0 0">Admins can create and edit everything. Partners see the dashboard, clients, 3D designs, drawings and quotations, but cannot change or export anything. After any change here, use <b>Export data</b> and publish the files so the new logins work on the live site.</p></div>`;
    };
    const commit = () => { save(); draw(); };
    const genPw = () => 'Rise-' + Array.from(crypto.getRandomValues(new Uint8Array(9)), b => 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 55]).join('').replace(/^(.{6})/, '$1-');
    async function setPw(u) {
      const pw = prompt(`New password for ${u.name} (${u.u}).\nLeave as is to use this generated one:`, genPw()); if (!pw) return;
      if (pw.length < 8) return alert('Use at least 8 characters.');
      const w = await wrapFor(u.u, pw); ENV.keys = ENV.keys.filter(k => k.id !== w.id).concat(w); commit();
      alert(`Password set for ${u.u}.\n\nShare it privately, then Export data and publish so it works on the live site.`);
    }
    main.onclick = async e => {
      const t = e.target.closest('button'); if (!t) return;
      if (t.dataset.pw) return setPw(U[+t.dataset.pw]);
      if (t.dataset.del) { const u = U[+t.dataset.del]; if (!confirm(`Remove ${u.name} (${u.u})? They will no longer be able to sign in once you export and publish.`)) return; ENV.keys = ENV.keys.filter(k => k.id !== u._id); U.splice(+t.dataset.del, 1); commit(); }
    };
    main.oninput = e => { const i = e.target.dataset.i; if (i != null) { U[+i].name = e.target.value; save(); } };
    main.onchange = e => { const r = e.target.dataset.r; if (r != null) { U[+r].role = e.target.value; commit(); } };
    $('#nu').onclick = async () => {
      const u = (prompt('Username for the new user (letters, numbers, dot or dash):') || '').trim().toLowerCase(); if (!u) return;
      if (!/^[a-z0-9.\-]{3,32}$/.test(u)) return alert('Use 3 to 32 letters, numbers, dots or dashes.');
      if (U.some(x => x.u === u)) return alert('That username already exists.');
      const role = confirm('Give this user full Admin access?\n\nOK = Admin, Cancel = Partner (view only)') ? 'admin' : 'partner';
      const rec = { u, name: prompt('Display name:', role === 'partner' ? 'Partner' : u) || u, role }; U.push(rec); await draw(); await setPw(rec);
    };
    draw();
  }

  // ---------- dashboard ----------
  function dashboard(main) {
    chrome('Dashboard', 'Overview', 'home', `<button class="btn p" id="nc">${ic('plus')}New client</button>`);
    const ap = allProjects(), live = ap.filter(x => x.p.status !== 'Lost');
    const kwp = live.reduce((a, x) => a + (x.p.stats ? x.p.stats.kwp : 0), 0);
    const val = live.reduce((a, x) => a + perf(x.p).q.total, 0), gen = live.reduce((a, x) => a + perf(x.p).gen, 0);
    const counts = STATUS.map(([s, col]) => [s, col, ap.filter(x => x.p.status === s).length]).filter(x => x[2]);
    main.innerHTML = `<div class="kpis">${kpi('users', DB.clients.length, 'Clients')}${kpi('panel', ap.length, 'Projects')}${kpi('bolt', fmt(kwp, 1) + ' kWp', 'Capacity in pipeline')}${kpi('cash', rs(val), 'Quoted value')}${kpi('sun', fmt(gen / 1000) + ' MWh', 'Annual generation (est.)')}${kpi('co2', fmt(gen * 0.45 / 1000) + ' t', 'CO₂ avoided per year')}</div>
      <div class="card"><h2>${ic('chart')}Project pipeline<span class="muted">${ap.length} projects</span></h2>
        <div class="pipe">${counts.map(([s, col, n]) => `<i style="flex:${n};background:${col}" title="${s}: ${n}"></i>`).join('')}</div>
        <div class="legend">${counts.map(([s, col, n]) => `<span style="--pc:${col}">${s} · ${n}</span>`).join('')}</div></div>
      <div class="card"><h2>${ic('panel')}Projects</h2><div style="overflow-x:auto"><table><thead><tr><th>Project</th><th>Client</th><th>Status</th><th class="n">System</th><th class="n">Quotation</th><th class="n">Yield / yr</th></tr></thead><tbody>
        ${ap.map(({ c, p }) => { const f = perf(p); return `<tr><td><a href="#/c/${c.id}/${p.id}"><b>${esc(p.name)}</b></a></td><td>${esc(c.name)}</td><td>${pill(p.status)}</td><td class="n">${fmt(f.s.kwp, 1)} kWp</td><td class="n">${rs(f.q.total)}</td><td class="n">${fmt(f.gen / 1000)} MWh</td></tr>`; }).join('') || '<tr><td colspan="6" class="muted">No projects yet.</td></tr>'}
      </tbody></table></div></div>`;
    $('#nc').onclick = newClient;
  }
  function newClient() { const c = { id: uid() + uid().slice(0, 4), code: 'RC-' + String(++DB.seq).padStart(4, '0'), createdAt: new Date().toISOString(), history: [], name: 'New client', contact: '', phone: '', email: '', city: '', address: '', notes: '', projects: [] }; DB.clients.push(c); RS.log('Registered client', c.code); save(); location.hash = `#/c/${c.id}`; }

  function clientsView(main) {
    chrome('Clients', 'Directory', 'clients', `<button class="btn p" id="nc">${ic('plus')}New client</button>`);
    main.innerHTML = `<div class="card"><div class="row" style="margin-bottom:12px"><input id="q" placeholder="Search by name, contact or city" style="max-width:340px"></div>
      <div style="overflow-x:auto"><table><thead><tr><th>Client</th><th>Contact</th><th>Phone</th><th>Projects</th><th class="n">Capacity</th></tr></thead><tbody id="ct"></tbody></table></div></div>`;
    const draw = () => {
      const q = $('#q').value.toLowerCase();
      $('#ct').innerHTML = DB.clients.filter(c => !q || (c.name + c.contact + c.city).toLowerCase().includes(q)).map(c => `<tr style="cursor:pointer" data-id="${c.id}"><td><a href="#/c/${c.id}"><b>${esc(c.name)}</b></a><br><span class="muted">${esc(c.city)}</span></td><td>${esc(c.contact)}</td><td>${esc(c.phone)}</td><td>${c.projects.length}</td><td class="n">${fmt(c.projects.reduce((a, p) => a + (p.stats ? p.stats.kwp : 0), 0), 1)} kWp</td></tr>`).join('') || '<tr><td colspan="5" class="muted">No clients found.</td></tr>';
    };
    $('#q').oninput = draw; draw();
    $('#ct').onclick = e => { const tr = e.target.closest('tr[data-id]'); if (tr) location.hash = `#/c/${tr.dataset.id}`; };
    $('#nc').onclick = newClient;
  }

  // ---------- client ----------
  function clientView(main, cl) {
    chrome(cl.name, `<a href="#/clients">Clients</a> · <code>${esc(cl.code || '')}</code>`, 'clients', `<button class="btn p" id="np">${ic('plus')}New project</button>`);
    const f = (k, lab) => `<div><label>${lab}</label><input data-k="${k}" value="${esc(cl[k])}"></div>`;
    main.innerHTML = `<div class="cols"><div class="card"><h2>${ic('panel')}Projects</h2>
        <table><thead><tr><th>Project</th><th>Site</th><th>Status</th><th class="n">Modules</th><th class="n">kWp</th></tr></thead><tbody>
        ${cl.projects.map(p => `<tr><td><a href="#/c/${cl.id}/${p.id}"><b>${esc(p.name)}</b></a></td><td class="muted">${esc(p.site)}</td><td>${pill(p.status)}</td><td class="n">${p.stats ? fmt(p.stats.modules) : '–'}</td><td class="n">${p.stats ? fmt(p.stats.kwp, 2) : '–'}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">No projects yet.</td></tr>'}
        </tbody></table></div>
      <div class="card"><h2>${ic('users')}Client details</h2><div class="grid" style="grid-template-columns:1fr">${f('name', 'Company / name')}${f('contact', 'Contact person')}${f('phone', 'Phone')}${f('email', 'Email')}${f('city', 'City')}${f('address', 'Address')}
        <div><label>Notes</label><textarea data-k="notes" rows="3">${esc(cl.notes)}</textarea></div></div>
        <div class="row" style="margin-top:14px"><button class="btn s d" id="dc">Archive client</button></div></div></div>${RS.clientHistory(cl)}`;
    main.querySelectorAll('[data-k]').forEach(i => i.oninput = () => { cl[i.dataset.k] = i.value; save(); if (i.dataset.k === 'name') $('#ptitle').textContent = i.value; });
    $('#np').onclick = () => RS.newProjectDialog(cl.id);
    $('#dc').onclick = () => RS.trashClient(cl);
  }
  function newProject(clientName) { return { id: uid(), name: 'New project', site: '', status: 'Survey', model: { ...RM3D.DEF, bays: [true, true, true], excluded: [] }, quote: RQ.defaults(clientName), files: [], stats: null, versions: [], createdAt: new Date().toISOString() }; }

  // ---------- project ----------
  function projectView(main, cl, p, tab) {
    const T = { overview: ['grid', 'Overview'], model: ['cube', '3D design'], drawings: ['file', 'Drawings'], quote: ['cash', 'Quotation'], ...(isAdmin() ? { history: ['chart', 'History'] } : {}) };
    chrome(p.name, `<a href="#/clients">Clients</a> / <a href="#/c/${cl.id}">${esc(cl.name)}</a> · <code>${esc(p.code || '')}</code>`, p.id, pill(p.status) + (isAdmin() ? RS.projectActions(cl, p) : '')); RS.bindProjectActions(cl, p);
    main.innerHTML = `<div class="tabs">${Object.entries(T).map(([k, [i, v]]) => `<button class="${k === tab ? 'on' : ''}" data-t="${k}">${ic(i)}${v}</button>`).join('')}</div><div id="pv"></div>`;
    main.querySelector('.tabs').onclick = e => { const b = e.target.closest('[data-t]'); if (b) location.hash = `#/c/${cl.id}/${p.id}/${b.dataset.t}`; };
    const pv = $('#pv');
    if (tab === 'model') return modelTab(pv, p);
    if (tab === 'drawings') return drawingsTab(pv, p);
    if (tab === 'quote') return RQ.editor(pv, p.quote, () => p.stats, save);
    if (tab === 'history' && isAdmin()) return RS.historyTab(pv, cl, p);
    overviewTab(pv, cl, p);
  }

  function barChart(el, vals) {
    const W = 640, H = 230, L = 44, B = 26, T = 10, max = Math.max(1, ...vals);
    const step = Math.pow(10, Math.floor(Math.log10(max))), top = Math.ceil(max / step) * step;
    const ticks = [0, .25, .5, .75, 1].map(f => f * top), bw = (W - L) / 12, w = Math.min(28, bw * 0.55);
    const y = v => T + (H - T - B) * (1 - v / top), unit = top >= 1e4 ? [1000, 'MWh'] : [1, 'kWh'];
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Estimated monthly generation">
      ${ticks.map(t => `<line x1="${L}" x2="${W}" y1="${y(t)}" y2="${y(t)}" stroke="#e8edf0"/><text x="${L - 8}" y="${y(t) + 4}" text-anchor="end" font-size="11" fill="#677480">${fmt(t / unit[0])}</text>`).join('')}
      <text x="0" y="${T - 2}" font-size="11" fill="#677480">${unit[1]}</text>
      ${vals.map((v, i) => { const x = L + bw * i + (bw - w) / 2, h = Math.max(0, H - B - y(v)), r = Math.min(4, h / 2); return `<g data-i="${i}"><rect class="bar" x="${x}" y="${y(v)}" width="${w}" height="${h}" rx="${r}"/><rect class="bar" x="${x}" y="${H - B - r}" width="${w}" height="${r}"/><rect class="hit" x="${L + bw * i}" y="${T}" width="${bw}" height="${H - T - B}"/><text x="${L + bw * i + bw / 2}" y="${H - 8}" text-anchor="middle" font-size="11" fill="#677480">${MONTHS[i]}</text></g>`; }).join('')}
      <line x1="${L}" x2="${W}" y1="${H - B}" y2="${H - B}" stroke="#c9d2d9"/></svg><div class="tip"></div>`;
    const tip = el.querySelector('.tip'), svg = el.querySelector('svg');
    svg.addEventListener('mousemove', e => {
      const g = e.target.closest('g[data-i]'); svg.querySelectorAll('g.on').forEach(x => x.classList.remove('on'));
      if (!g) { tip.style.opacity = 0; return; }
      g.classList.add('on'); const i = +g.dataset.i, r = el.getBoundingClientRect(), br = g.querySelector('.bar').getBoundingClientRect();
      tip.innerHTML = `<b>${MONTHS[i]}</b> · ${fmt(vals[i])} kWh`; tip.style.left = (br.left + br.width / 2 - r.left) + 'px'; tip.style.top = (br.top - r.top) + 'px'; tip.style.opacity = 1;
    });
    svg.addEventListener('mouseleave', () => { tip.style.opacity = 0; svg.querySelectorAll('g.on').forEach(x => x.classList.remove('on')); });
  }

  function overviewTab(pv, cl, p) {
    const f = perf(p), d = design(p), D = d.D;
    const num = (k, lab, step) => `<div><label>${lab}</label><input type="number" step="${step}" data-d="${k}" value="${D[k]}"></div>`;
    pv.innerHTML = `<div class="kpis">${kpi('bolt', fmt(f.s.kwp, 2) + ' kWp', 'DC capacity')}${kpi('panel', fmt(f.s.modules), `Modules · ${p.model.watt} W`)}${kpi('str', `${d.inv} × ${p.quote.invKw} kW`, 'Inverters')}${kpi('sun', fmt(f.gen / 1000, 1) + ' MWh', 'Annual yield (est.)')}${kpi('cash', rs(f.q.total), 'Quotation total')}${kpi('chart', f.q.save ? fmt(f.q.payback, 1) + ' yrs' : '–', 'Simple payback')}</div>
      <div class="cols">
        <div class="card"><h2>${ic('chart')}Estimated monthly generation<span class="muted">${fmt(p.quote.yieldKwhKwp)} kWh/kWp/yr · Lahore profile</span></h2><div class="chart" id="mchart"></div>
          <details style="margin-top:8px"><summary class="muted" style="cursor:pointer">Table view</summary><table style="margin-top:6px"><tbody><tr>${MONTHS.map(m => `<th class="n">${m}</th>`).join('')}</tr><tr>${f.monthly.map(v => `<td class="n">${fmt(v / 1000, 1)}</td>`).join('')}</tr></tbody></table><span class="muted">MWh</span></details></div>
        <div class="card"><h2>${ic('leaf')}Environmental benefits<span class="muted">per year</span></h2>
          <div class="ben"><div>${ic('co2')}<b>${fmt(f.co2)} t</b><span>CO₂ avoided</span></div><div>${ic('tree')}<b>${fmt(f.trees)}</b><span>Trees equivalent</span></div><div>${ic('bolt')}<b>${fmt(f.coal)} t</b><span>Coal saved</span></div></div>
          <p class="muted" style="margin:12px 0 0">25-year generation: <b style="color:var(--c)">${fmt(f.life / 1e6, 2)} GWh</b> at 0.5%/yr module degradation.</p></div>
      </div>
      <div class="cols" style="margin-top:18px">
        <div class="card"><h2>${ic('str')}String design<span class="muted">${d.ok ? '✓ Within inverter voltage' : '⚠ Check string voltage'}</span></h2>
          <div class="stats">${[['Strings', fmt(d.strings)], ['Strings / inverter', fmt(d.perInv)], ['Max string Voc', fmt(d.vocMax) + ' V'], ['Inverter limit', fmt(D.vmax) + ' V']].map(([a, b]) => `<div class="stat"><b>${b}</b><span>${a}</span></div>`).join('')}</div>
          ${d.ok ? '' : `<p style="color:var(--warn);margin:0 0 10px;font-size:13px">⚠ Cold-morning string voltage exceeds the inverter limit. Reduce modules per string.</p>`}
          <div class="grid">${num('mps', 'Modules per string', 1)}${num('voc', 'Module Voc (V)', 0.1)}${num('tc', 'Voc temp. coeff. (%/°C)', 0.01)}${num('tmin', 'Site min. temp. (°C)', 1)}${num('vmax', 'Inverter max DC (V)', 10)}${num('mppt', 'MPPTs per inverter', 1)}</div></div>
        <div class="card"><h2>${ic('cube')}Layout snapshot</h2>${p.snapshot ? `<img src="${p.snapshot}" alt="3D model snapshot" style="width:100%;border-radius:10px">` : '<p class="muted">Open 3D design and click “Save snapshot”.</p>'}</div>
      </div>
      <div class="card" style="margin-top:18px"><h2>${ic('file')}Project details</h2><div class="grid">
        <div><label>Project name</label><input data-k="name" value="${esc(p.name)}"></div>
        <div><label>Site</label><input data-k="site" value="${esc(p.site)}"></div>
        <div><label>Status</label><select data-k="status">${STATUS.map(([x]) => `<option ${x === p.status ? 'selected' : ''}>${x}</option>`).join('')}</select></div></div>
        <div style="margin-top:12px"><label>Notes</label><textarea data-k="notes" rows="3">${esc(p.notes)}</textarea></div>
        <div class="row" style="margin-top:12px"><button class="btn s d" id="dp">Archive project</button></div></div>`;
    barChart($('#mchart'), f.monthly);
    pv.querySelectorAll('[data-k]').forEach(i => i.onchange = i.oninput = () => { p[i.dataset.k] = i.value; save(); if (i.dataset.k !== 'notes' && i.type !== 'text') route(); });
    pv.querySelectorAll('[data-d]').forEach(i => i.onchange = () => { D[i.dataset.d] = +i.value; save(); route(); });
    $('#dp').onclick = () => RS.trashProject(cl, p);
  }

  // ---------- 3D ----------
  function modelTab(pv, p) {
    const m = p.model;
    const sl = (k, lab, min, max, step) => `<div class="sl"><label>${lab}</label><input type="range" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${m[k]}"><input type="number" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${m[k]}"></div>`;
    const ck = (k, lab) => `<label class="chk"><input type="checkbox" data-k="${k}" ${m[k] ? 'checked' : ''}>${lab}</label>`;
    pv.innerHTML = `<div class="m3"><div class="ctl">
      <fieldset><legend>Display</legend>${ck('showSite', 'Master plan site')}${ck('showRoof', 'Shell roof')}${ck('showWalls', 'Walls & columns')}${ck('showStructure', 'Steel structure')}</fieldset>
      <fieldset><legend>PV modules</legend>${sl('watt', 'Module power (W)', 300, 750, 5)}${sl('modW', 'Module width (ft)', 2.5, 4.5, 0.01)}${sl('modL', 'Module length (ft)', 5, 8.5, 0.01)}
        ${ck('portrait', 'Portrait orientation')}${sl('stack', 'Modules per table (deep)', 1, 4, 1)}${sl('tilt', 'Tilt (°)', 0, 35, 1)}
        <div style="margin-bottom:10px"><label>Azimuth</label><select data-k="face"><option value="S" ${m.face === 'S' ? 'selected' : ''}>South-facing</option><option value="N" ${m.face === 'N' ? 'selected' : ''}>North-facing</option></select></div>
        ${sl('rowGap', 'Gap between rows (ft)', 0, 12, 0.01)}${sl('gapX', 'Gap between modules (ft)', 0, 1, 0.01)}${sl('margin', 'Edge margin (ft)', 0, 15, 0.1)}</fieldset>
      <fieldset><legend>Building (ft)</legend>${sl('L', 'Length', 50, 600, 0.5)}${sl('W', 'Width', 30, 300, 0.5)}${sl('wallH', 'Wall / spring height', 10, 60, 0.5)}</fieldset>
      <fieldset><legend>Shell roof</legend><div style="margin-bottom:10px"><label>Shells per bay (comma separated)</label><input data-k="shells" value="${esc(m.shells)}"></div>
        ${sl('shellRise', 'Shell rise', 1, 25, 0.5)}${sl('midRaise', 'Middle bay raised by', 0, 15, 0.5)}<div id="bays"></div></fieldset>
      <fieldset><legend>Steel structure</legend>${sl('clearance', 'Clearance above crown', 0, 15, 0.5)}${sl('postSpacing', 'Post spacing', 6, 30, 0.5)}</fieldset>
      <div class="row"><button class="btn s" id="clrx">Restore removed modules</button><button class="btn s" id="rst">Reset to defaults</button></div>
    </div>
    <div id="view"><div id="hud" class="glass"></div><div id="vbtn" class="glass">${['iso', 'top', 'front', 'side'].map(v => `<button class="btn s" data-v="${v}">${v[0].toUpperCase() + v.slice(1)}</button>`).join('')}<button class="btn s" id="snap">${ic('down')}Snapshot</button></div>
      <svg id="compass" class="glass" viewBox="0 0 64 64" aria-label="Compass: north up in top view"><circle cx="32" cy="32" r="22" fill="none" stroke="#c9d2d9"/><path d="M32 10l5 22h-10z" fill="#c8372d"/><path d="M32 54l5-22h-10z" fill="#8a96a1"/><text x="32" y="9" text-anchor="middle" font-size="9" font-weight="700" fill="#17212b">N</text></svg>
      <div id="hint" class="glass">Drag to orbit · Scroll to zoom · Click a module to remove/restore · Shift-click a row</div></div></div>`;
    const hud = st => {
      $('#hud').innerHTML = [[fmt(st.modules), 'Modules'], [fmt(st.kwp, 1) + ' kWp', 'DC capacity'], [st.rows, 'Rows'], [fmt(st.structHeight, 1) + ' ft', 'Structure top']].map(([a, b]) => `<div><b>${a}</b><span>${b}</span></div>`).join('');
      p.stats = { ...st }; save();
    };
    model = RM3D.create($('#view'), m, (st, P) => { Object.assign(m, P); hud(st); });
    const bays = () => { $('#bays').innerHTML = '<label>Bays with panels</label>' + m.bays.map((on, i) => `<label class="chk"><input type="checkbox" data-bay="${i}" ${on ? 'checked' : ''}>Bay ${i + 1}</label>`).join(''); };
    bays();
    pv.querySelector('.ctl').addEventListener('input', e => {
      const t = e.target;
      if (t.dataset.bay != null) { m.bays[+t.dataset.bay] = t.checked; return model.set({ bays: m.bays }); }
      const k = t.dataset.k; if (!k) return;
      const v = t.type === 'checkbox' ? t.checked : (t.type === 'range' || t.type === 'number') ? +t.value : t.value;
      pv.querySelectorAll(`[data-k="${k}"]`).forEach(o => { if (o !== t && o.type !== 'checkbox') o.value = v; });
      const patch = { [k]: v };
      if (['shells', 'portrait', 'stack', 'L', 'W', 'modW', 'modL', 'rowGap', 'margin', 'gapX', 'tilt', 'face'].includes(k)) patch.excluded = [];
      model.set(patch);
      if (k === 'showSite') model.view('iso');
      if (k === 'shells') bays();
    });
    $('#vbtn').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.v) model.view(b.dataset.v); if (b.id === 'snap') { p.snapshot = model.snapshot(); save(); b.lastChild.textContent = 'Saved ✓'; setTimeout(() => b.lastChild.textContent = 'Snapshot', 1500); } };
    $('#clrx').onclick = () => model.set({ excluded: [] });
    $('#rst').onclick = () => { if (confirm('Reset all model settings to defaults?')) { p.model = { ...RM3D.DEF, bays: [true, true, true], excluded: [] }; save(); route(); } };
  }

  // ---------- drawings ----------
  function drawingsTab(pv, p) {
    pv.innerHTML = `<div class="cols" style="grid-template-columns:320px 1fr"><div class="card"><h2>${ic('file')}Documents</h2>
      <label class="btn p" style="margin:0 0 12px;width:100%;justify-content:center">${ic('plus')}Upload PDF / image<input type="file" id="up" accept="application/pdf,image/*" multiple hidden></label>
      <div id="fl"></div><p class="muted" style="margin:12px 0 0">Files are encrypted with your admin password before they are stored.</p></div>
      <div class="card"><div id="fv" class="muted">Select a file to view it.</div></div></div>`;
    let cur = 0, url;
    const list = () => { $('#fl').innerHTML = p.files.map((f, i) => `<div style="display:flex;gap:10px;align-items:flex-start;padding:10px;border-radius:10px;margin-bottom:6px;cursor:pointer;background:${i === cur ? '#eef7f2' : 'transparent'}" data-open="${i}">${ic('file')}<div style="flex:1;min-width:0"><b style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(f.name)}</b><span class="muted">${esc(f.label || '')} · ${fmt(f.size / 1024)} KB</span><div class="row" style="margin-top:6px"><button class="btn s" data-dl="${i}">Download</button><button class="btn s d" data-rm="${i}">Remove</button></div></div></div>`).join('') || '<p class="muted">No files yet.</p>'; };
    const open = async i => {
      cur = i; list(); const f = p.files[i]; $('#fv').textContent = 'Decrypting…';
      try { const b = await fileBlob(f); if (url) URL.revokeObjectURL(url); url = URL.createObjectURL(b);
        $('#fv').innerHTML = f.type.startsWith('image/') ? `<img src="${url}" style="max-width:100%">` : `<iframe class="pdf" src="${url}" title="${esc(f.name)}"></iframe>`;
      } catch (e) { $('#fv').textContent = 'Could not open: ' + e.message; }
    };
    pv.onclick = async e => {
      const t = e.target.closest('[data-dl],[data-rm],[data-open]'); if (!t) return;
      if (t.dataset.dl) { e.stopPropagation(); const f = p.files[+t.dataset.dl], a = document.createElement('a'); a.href = URL.createObjectURL(await fileBlob(f)); a.download = f.name; a.click(); return; }
      if (t.dataset.rm) { if (confirm('Remove this file from the project?')) { const f = p.files.splice(+t.dataset.rm, 1)[0]; if (!RS.fileInUse(DB, f.id)) idb.del(f.id).catch(() => { }); RS.log('Removed file', p.name, f.name); save(); cur = 0; list(); } return; }
      if (t.dataset.open) open(+t.dataset.open);
    };
    $('#up').onchange = async e => {
      for (const file of e.target.files) {
        const id = uid() + uid(), box = await RC.encBytes(KEY, new Uint8Array(await file.arrayBuffer()));
        RS.log('Uploaded file', p.name, file.name); await idb.put(id, box); p.files.push({ id, name: file.name, type: file.type || 'application/pdf', size: file.size, seed: false });
      }
      save(); list(); e.target.value = '';
    };
    list(); if (p.files.length) open(0);
  }

  resume().then(ok => { document.body.classList.remove('boot'); if (ok) start(); else $('#lu').focus(); });
})();
