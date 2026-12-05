// RISE Energy admin: login, clients, projects, 3D model, drawings, quotations.
// Data lives encrypted in admin/data/ (published) and in this browser (edits).
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const uid = () => Math.random().toString(36).slice(2, 10);
  const LS = 'rise_admin_v1', SS = 'rise_admin_key';
  let KEY = null, RAW = null, SALT = null, DB = null, model = null;

  // ---------- storage ----------
  const idb = (() => {
    let p; const open = () => p || (p = new Promise((res, rej) => { const r = indexedDB.open('rise_admin', 1); r.onupgradeneeded = () => r.result.createObjectStore('files'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
    const tx = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction('files', mode); const q = fn(t.objectStore('files')); t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error); }); };
    return { get: k => tx('readonly', s => s.get(k)), put: (k, v) => tx('readwrite', s => s.put(v, k)), del: k => tx('readwrite', s => s.delete(k)) };
  })();

  let saveT;
  function save() { clearTimeout(saveT); saveT = setTimeout(async () => { try { localStorage.setItem(LS, JSON.stringify({ salt: SALT, ...(await RC.encJSON(KEY, DB)) })); } catch (e) { console.error(e); } }, 400); }

  async function fetchJSON(u) { const r = await fetch(u, { cache: 'no-cache' }); if (!r.ok) throw new Error(r.status); return r.json(); }

  async function fileBlob(f) {
    let box = await idb.get(f.id).catch(() => null);
    if (!box && f.seed) box = await fetchJSON(`data/${f.id}.enc`);
    if (!box) throw new Error('File not found on this device');
    return new Blob([await RC.decBytes(KEY, box)], { type: f.type });
  }

  // ---------- auth ----------
  async function login(user, pass) {
    const seed = await fetchJSON('data/data.enc');
    SALT = seed.salt;
    RAW = await RC.deriveRaw(user, pass, SALT);
    KEY = await RC.keyFromRaw(RAW);
    let local = null; try { local = JSON.parse(localStorage.getItem(LS) || 'null'); } catch { }
    if (local && local.salt === SALT) { try { DB = await RC.decJSON(KEY, local); } catch { DB = null; } }
    if (!DB) DB = await RC.decJSON(KEY, seed); // throws on wrong credentials
    sessionStorage.setItem(SS, JSON.stringify({ salt: SALT, raw: RC.b64(RAW) }));
  }
  async function resume() {
    const s = JSON.parse(sessionStorage.getItem(SS) || 'null'); if (!s) return false;
    try {
      SALT = s.salt; RAW = RC.unb64(s.raw); KEY = await RC.keyFromRaw(RAW);
      const local = JSON.parse(localStorage.getItem(LS) || 'null');
      DB = local && local.salt === SALT ? await RC.decJSON(KEY, local) : await RC.decJSON(KEY, await fetchJSON('data/data.enc'));
      return true;
    } catch { sessionStorage.removeItem(SS); return false; }
  }

  $('#lform').addEventListener('submit', async e => {
    e.preventDefault(); $('#lerr').textContent = ''; $('#lbtn').disabled = true; $('#lbtn').textContent = 'Signing in…';
    try { await login($('#lu').value, $('#lp').value); start(); }
    catch { $('#lerr').textContent = 'Wrong username or password.'; }
    finally { $('#lbtn').disabled = false; $('#lbtn').textContent = 'Sign in'; }
  });
  $('#bout').onclick = () => { sessionStorage.removeItem(SS); location.hash = ''; location.reload(); };
  $('#bexport').onclick = exportData;

  function start() { $('#login').classList.add('hid'); $('#app').classList.remove('hid'); route(); }
  window.addEventListener('hashchange', () => KEY && route());

  // ---------- export (to publish edits on the live site) ----------
  async function exportData() {
    const dl = (name, obj) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(obj)], { type: 'application/json' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
    const out = []; DB.clients.forEach(c => c.projects.forEach(p => p.files.forEach(f => { if (!f.seed) out.push(f); })));
    for (const f of out) { const box = await idb.get(f.id); if (box) { dl(`${f.id}.enc`, box); f.seed = true; } }
    dl('data.enc', { salt: SALT, ...(await RC.encJSON(KEY, DB)) }); save();
    alert(`Downloaded data.enc${out.length ? ` and ${out.length} file(s)` : ''}.\n\nTo publish: put them in the site's admin/data/ folder and push to GitHub. Everything stays encrypted with your admin password.`);
  }

  // ---------- routing ----------
  const findC = id => DB.clients.find(c => c.id === id);
  function route() {
    if (model) { model.destroy(); model = null; }
    const [, a, b, c, tab] = location.hash.split('/');
    const main = $('#main');
    if (a === 'c' && findC(b)) {
      const cl = findC(b);
      if (c) { const p = cl.projects.find(x => x.id === c); if (p) return projectView(main, cl, p, tab || 'overview'); }
      return clientView(main, cl);
    }
    dashboard(main);
  }

  // ---------- dashboard ----------
  function dashboard(main) {
    const projs = DB.clients.flatMap(c => c.projects);
    const kwp = projs.reduce((a, p) => a + (p.stats ? p.stats.kwp : 0), 0);
    main.innerHTML = `<div class="stats">${[['Clients', DB.clients.length], ['Projects', projs.length], ['Designed capacity', kwp.toFixed(1) + ' kWp']].map(([a, b]) => `<div class="stat"><b>${b}</b><span>${a}</span></div>`).join('')}</div>
      <div class="card"><div class="row" style="justify-content:space-between;margin-bottom:8px"><h2 style="margin:0">Clients</h2><div class="row"><input id="q" placeholder="Search clients" style="width:220px"><button class="btn p" id="nc">+ New client</button></div></div>
      <div style="overflow-x:auto"><table><thead><tr><th>Client</th><th>Contact</th><th>Phone</th><th>Projects</th><th class="n">Capacity</th></tr></thead><tbody id="ct"></tbody></table></div></div>`;
    const draw = () => {
      const q = $('#q').value.toLowerCase();
      $('#ct').innerHTML = DB.clients.filter(c => !q || (c.name + c.contact + c.city).toLowerCase().includes(q)).map(c => `<tr style="cursor:pointer" data-id="${c.id}"><td><a href="#/c/${c.id}"><b>${esc(c.name)}</b></a><br><span class="muted">${esc(c.city)}</span></td><td>${esc(c.contact)}</td><td>${esc(c.phone)}</td><td>${c.projects.length}</td><td class="n">${c.projects.reduce((a, p) => a + (p.stats ? p.stats.kwp : 0), 0).toFixed(1)} kWp</td></tr>`).join('') || '<tr><td colspan="5" class="muted">No clients yet.</td></tr>';
    };
    $('#q').oninput = draw; draw();
    $('#ct').onclick = e => { const tr = e.target.closest('tr[data-id]'); if (tr) location.hash = `#/c/${tr.dataset.id}`; };
    $('#nc').onclick = () => { const c = { id: uid(), name: 'New client', contact: '', phone: '', email: '', city: '', address: '', notes: '', projects: [] }; DB.clients.push(c); save(); location.hash = `#/c/${c.id}`; };
  }

  // ---------- client ----------
  function clientView(main, cl) {
    const f = (k, lab) => `<div><label>${lab}</label><input data-k="${k}" value="${esc(cl[k])}"></div>`;
    main.innerHTML = `<div class="crumb"><a href="#/">Clients</a> › ${esc(cl.name)}</div>
      <div class="card"><h2>Client details</h2><div class="grid">${f('name', 'Company / name')}${f('contact', 'Contact person')}${f('phone', 'Phone')}${f('email', 'Email')}${f('city', 'City')}${f('address', 'Address')}</div>
        <div style="margin-top:10px"><label>Notes</label><textarea data-k="notes" rows="3">${esc(cl.notes)}</textarea></div>
        <div class="row" style="margin-top:10px"><button class="btn s d" id="dc">Delete client</button></div></div>
      <div class="card"><div class="row" style="justify-content:space-between;margin-bottom:8px"><h2 style="margin:0">Projects</h2><button class="btn p" id="np">+ New project</button></div>
        <table><thead><tr><th>Project</th><th>Site</th><th>Status</th><th class="n">Modules</th><th class="n">kWp</th></tr></thead><tbody>
        ${cl.projects.map(p => `<tr><td><a href="#/c/${cl.id}/${p.id}"><b>${esc(p.name)}</b></a></td><td>${esc(p.site)}</td><td><span class="pill">${esc(p.status)}</span></td><td class="n">${p.stats ? p.stats.modules : '–'}</td><td class="n">${p.stats ? p.stats.kwp.toFixed(2) : '–'}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">No projects yet.</td></tr>'}
        </tbody></table></div>`;
    main.querySelectorAll('[data-k]').forEach(i => i.oninput = () => { cl[i.dataset.k] = i.value; save(); });
    $('#np').onclick = () => { const p = newProject(cl.name); cl.projects.push(p); save(); location.hash = `#/c/${cl.id}/${p.id}/model`; };
    $('#dc').onclick = () => { if (confirm(`Delete ${cl.name} and all its projects? This cannot be undone.`)) { DB.clients.splice(DB.clients.indexOf(cl), 1); save(); location.hash = '#/'; } };
  }
  function newProject(clientName) { return { id: uid(), name: 'New project', site: '', status: 'Survey', model: { ...RM3D.DEF, bays: [true, true, true], excluded: [] }, quote: RQ.defaults(clientName), files: [], stats: null }; }

  // ---------- project ----------
  function projectView(main, cl, p, tab) {
    const T = { overview: 'Overview', model: '3D model & solar layout', drawings: 'Drawings', quote: 'Quotation' };
    main.innerHTML = `<div class="crumb"><a href="#/">Clients</a> › <a href="#/c/${cl.id}">${esc(cl.name)}</a> › ${esc(p.name)}</div>
      <div class="tabs">${Object.entries(T).map(([k, v]) => `<button class="${k === tab ? 'on' : ''}" data-t="${k}">${v}</button>`).join('')}</div><div id="pv"></div>`;
    main.querySelector('.tabs').onclick = e => { const t = e.target.dataset.t; if (t) location.hash = `#/c/${cl.id}/${p.id}/${t}`; };
    const pv = $('#pv');
    if (tab === 'model') return modelTab(pv, p);
    if (tab === 'drawings') return drawingsTab(pv, p);
    if (tab === 'quote') return RQ.editor(pv, p.quote, () => p.stats, save);
    overviewTab(pv, cl, p);
  }

  function overviewTab(pv, cl, p) {
    const s = p.stats, c = RQ.calc(p.quote, s);
    pv.innerHTML = `<div class="card"><h2>Project</h2><div class="grid">
        <div><label>Project name</label><input data-k="name" value="${esc(p.name)}"></div>
        <div><label>Site</label><input data-k="site" value="${esc(p.site)}"></div>
        <div><label>Status</label><select data-k="status">${['Survey', 'Design', 'Quoted', 'Won', 'Installing', 'Commissioned', 'Lost'].map(x => `<option ${x === p.status ? 'selected' : ''}>${x}</option>`).join('')}</select></div></div>
        <div style="margin-top:10px"><label>Notes</label><textarea data-k="notes" rows="3">${esc(p.notes)}</textarea></div>
        <div class="row" style="margin-top:10px"><button class="btn s d" id="dp">Delete project</button></div></div>
      <div class="card"><h2>At a glance</h2><div class="stats">${[['Modules', s ? s.modules : '–'], ['System size', s ? s.kwp.toFixed(2) + ' kWp' : '–'], ['Structure height', s ? s.structHeight.toFixed(1) + ' ft' : '–'], ['Quotation total', 'Rs ' + Math.round(c.total).toLocaleString('en-PK')], ['Annual generation', Math.round(c.gen).toLocaleString('en-PK') + ' kWh'], ['Payback', c.payback.toFixed(1) + ' yrs'], ['Drawings', p.files.length]].map(([a, b]) => `<div class="stat"><b>${b}</b><span>${a}</span></div>`).join('')}</div>
      ${p.snapshot ? `<img src="${p.snapshot}" alt="3D model snapshot" style="width:100%;max-width:900px;border-radius:10px">` : '<p class="muted">Open the 3D model tab to generate the layout.</p>'}</div>`;
    pv.querySelectorAll('[data-k]').forEach(i => i.oninput = i.onchange = () => { p[i.dataset.k] = i.value; save(); });
    $('#dp').onclick = () => { if (confirm(`Delete project "${p.name}"? This cannot be undone.`)) { cl.projects.splice(cl.projects.indexOf(p), 1); save(); location.hash = `#/c/${cl.id}`; } };
  }

  // ---------- 3D ----------
  function modelTab(pv, p) {
    const m = p.model;
    const sl = (k, lab, min, max, step) => `<div class="sl"><label>${lab}</label><input type="range" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${m[k]}"><input type="number" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${m[k]}"></div>`;
    const ck = (k, lab) => `<label class="chk"><input type="checkbox" data-k="${k}" ${m[k] ? 'checked' : ''}>${lab}</label>`;
    pv.innerHTML = `<div class="m3"><div class="ctl">
      <fieldset><legend>Building (ft)</legend>${sl('L', 'Length', 50, 600, 0.5)}${sl('W', 'Width', 30, 300, 0.5)}${sl('wallH', 'Wall / spring height', 10, 60, 0.5)}</fieldset>
      <fieldset><legend>Shell roof</legend><div style="margin-bottom:8px"><label>Shells per bay (comma separated)</label><input data-k="shells" value="${esc(m.shells)}"></div>
        ${sl('shellRise', 'Shell rise', 1, 25, 0.5)}${sl('midRaise', 'Middle bay raised by', 0, 15, 0.5)}
        <div id="bays"></div></fieldset>
      <fieldset><legend>Steel structure</legend>${sl('clearance', 'Clearance above crown', 0, 15, 0.5)}${sl('postSpacing', 'Post spacing', 6, 30, 0.5)}</fieldset>
      <fieldset><legend>PV modules</legend>${sl('watt', 'Module watts', 300, 750, 5)}${sl('modW', 'Module width (ft)', 2.5, 4.5, 0.01)}${sl('modL', 'Module length (ft)', 5, 8.5, 0.01)}
        ${ck('portrait', 'Portrait orientation')}${sl('stack', 'Modules per table (deep)', 1, 4, 1)}${sl('tilt', 'Tilt (°)', 0, 35, 1)}
        <div style="margin-bottom:8px"><label>Facing</label><select data-k="face"><option value="S" ${m.face === 'S' ? 'selected' : ''}>South</option><option value="N" ${m.face === 'N' ? 'selected' : ''}>North</option></select></div>
        ${sl('rowGap', 'Gap between rows (ft)', 0, 12, 0.25)}${sl('gapX', 'Gap between modules (ft)', 0, 1, 0.01)}${sl('margin', 'Edge margin (ft)', 0, 15, 0.5)}</fieldset>
      <fieldset><legend>Show</legend>${ck('showSite', 'Master plan site')}${ck('showRoof', 'Shell roof')}${ck('showWalls', 'Walls & columns')}${ck('showStructure', 'Steel structure')}</fieldset>
      <div class="row"><button class="btn s" id="clrx">Restore removed modules</button><button class="btn s" id="rst">Reset to defaults</button></div>
    </div>
    <div id="view"><div id="hud"></div><div id="vbtn">${['iso', 'top', 'front', 'side'].map(v => `<button class="btn s" data-v="${v}">${v[0].toUpperCase() + v.slice(1)}</button>`).join('')}<button class="btn s" id="snap">Save snapshot</button></div>
      <div id="hint">Drag to orbit · scroll to zoom · click a module to remove/restore · shift-click a row</div></div></div>`;
    const view = $('#view');
    const hud = st => {
      $('#hud').innerHTML = `<b>${st.modules.toLocaleString()}</b> modules · <b>${st.kwp.toFixed(2)} kWp</b><br><span class="muted">${st.rows} rows · bays: ${st.perBay.join(' / ')} · structure top ≈ ${st.structHeight.toFixed(1)} ft</span>`;
      p.stats = { ...st }; save();
    };
    model = RM3D.create(view, m, (st, P) => { Object.assign(m, P); hud(st); });
    const bays = () => { $('#bays').innerHTML = '<label>Bays with panels</label>' + m.bays.map((on, i) => `<label class="chk"><input type="checkbox" data-bay="${i}" ${on ? 'checked' : ''}>Bay ${i + 1}</label>`).join(''); };
    bays();
    pv.querySelector('.ctl').addEventListener('input', e => {
      const t = e.target;
      if (t.dataset.bay != null) { m.bays[+t.dataset.bay] = t.checked; return model.set({ bays: m.bays }); }
      const k = t.dataset.k; if (!k) return;
      let v = t.type === 'checkbox' ? t.checked : (t.type === 'range' || t.type === 'number') ? +t.value : t.value;
      pv.querySelectorAll(`[data-k="${k}"]`).forEach(o => { if (o !== t && o.type !== 'checkbox') o.value = v; });
      const patch = { [k]: v };
      if (['shells', 'portrait', 'stack', 'L', 'W', 'modW', 'modL', 'rowGap', 'margin', 'gapX', 'tilt', 'face'].includes(k)) patch.excluded = []; // layout changed: removed-module keys no longer match
      model.set(patch);
      if (k === 'showSite') model.view('iso');
      if (k === 'shells') bays();
    });
    $('#vbtn').onclick = e => { const v = e.target.dataset.v; if (v) model.view(v); if (e.target.id === 'snap') { p.snapshot = model.snapshot(); save(); e.target.textContent = 'Saved ✓'; setTimeout(() => e.target.textContent = 'Save snapshot', 1500); } };
    $('#clrx').onclick = () => model.set({ excluded: [] });
    $('#rst').onclick = () => { if (confirm('Reset all model settings to defaults?')) { p.model = { ...RM3D.DEF, bays: [true, true, true], excluded: [] }; save(); route(); } };
  }

  // ---------- drawings ----------
  function drawingsTab(pv, p) {
    pv.innerHTML = `<div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">Drawings & documents</h2>
      <label class="btn p" style="margin:0">+ Upload PDF / image<input type="file" id="up" accept="application/pdf,image/*" multiple hidden></label></div>
      <p class="muted">Files are encrypted with your admin password before they are stored.</p>
      <table><tbody id="fl"></tbody></table></div><div class="card"><div id="fv" class="muted">Select a file to view it.</div></div>`;
    const list = () => { $('#fl').innerHTML = p.files.map((f, i) => `<tr><td><a href="#" data-open="${i}"><b>${esc(f.name)}</b></a><br><span class="muted">${esc(f.label || '')}</span></td><td class="muted">${(f.size / 1024).toFixed(0)} KB</td><td style="text-align:right"><button class="btn s" data-dl="${i}">Download</button> <button class="btn s d" data-rm="${i}">Remove</button></td></tr>`).join('') || '<tr><td class="muted">No files yet.</td></tr>'; };
    let url;
    const open = async i => {
      const f = p.files[i]; $('#fv').textContent = 'Decrypting…';
      try { const b = await fileBlob(f); if (url) URL.revokeObjectURL(url); url = URL.createObjectURL(b);
        $('#fv').innerHTML = f.type.startsWith('image/') ? `<img src="${url}" style="max-width:100%">` : `<iframe class="pdf" src="${url}" title="${esc(f.name)}"></iframe>`;
      } catch (e) { $('#fv').textContent = 'Could not open: ' + e.message; }
    };
    pv.onclick = async e => {
      const t = e.target;
      if (t.dataset.open) { e.preventDefault(); open(+t.dataset.open); }
      if (t.dataset.dl) { const f = p.files[+t.dataset.dl], a = document.createElement('a'); a.href = URL.createObjectURL(await fileBlob(f)); a.download = f.name; a.click(); }
      if (t.dataset.rm && confirm('Remove this file from the project?')) { const f = p.files.splice(+t.dataset.rm, 1)[0]; idb.del(f.id).catch(() => { }); save(); list(); }
    };
    $('#up').onchange = async e => {
      for (const file of e.target.files) {
        const id = uid() + uid(), box = await RC.encBytes(KEY, new Uint8Array(await file.arrayBuffer()));
        await idb.put(id, box); p.files.push({ id, name: file.name, type: file.type || 'application/pdf', size: file.size, seed: false });
      }
      save(); list(); e.target.value = '';
    };
    list(); if (p.files.length) open(0);
  }

  // ---------- boot ----------
  resume().then(ok => { if (ok) start(); else $('#lu').focus(); });
})();
