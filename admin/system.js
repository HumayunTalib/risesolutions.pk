// RISE console: data integrity, versions, templates, components, trash, backups,
// GitHub cloud sync, activity log and the Artificial Blender (rules engine).
// Everything stays encrypted with the data key; nothing leaves the browser in clear text.
const RS = (() => {
  let X; // context from app.js (getters for DB, KEY, ME …)
  const REPO = 'HumayunTalib/risesolutions.pk', BR = 'main', DPATH = 'admin/data/';
  const now = () => new Date().toISOString();
  const clone = o => JSON.parse(JSON.stringify(o));
  const CONF_KEYS = ['name', 'site', 'status', 'notes', 'model', 'quote', 'design'];
  const COMP = { model: '3D layout & structure', quote: 'Quotation', design: 'String design', files: 'Drawings & files', details: 'Project details' };
  const hash = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].slice(0, 8).map(b => b.toString(16).padStart(2, '0')).join('');
  const when = t => { const d = new Date(t); return isNaN(d) ? '–' : d.toLocaleString('en-PK', { dateStyle: 'medium', timeStyle: 'short' }); };
  const ago = t => { const s = (Date.now() - new Date(t)) / 1000; return s < 60 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' h ago' : Math.round(s / 86400) + ' d ago'; };

  // ---------- schema, migration, validation ----------
  function migrate(db) {
    db.v = 3; db.rev = db.rev || 1;
    for (const k of ['templates', 'components', 'trash', 'log']) db[k] = db[k] || [];
    db.seq = db.seq || 0;
    for (const c of db.clients) {
      if (!c.code) c.code = 'RC-' + String(++db.seq).padStart(4, '0');
      c.createdAt = c.createdAt || now(); c.history = c.history || [];
      for (const p of c.projects) { p.code = p.code || c.code + '-P' + String((c.projects.indexOf(p) + 1)).padStart(2, '0'); p.createdAt = p.createdAt || now(); p.versions = p.versions || []; p.files = p.files || []; }
    }
    return db;
  }
  function validate(db) {
    const e = [], ids = new Set();
    if (!db || !Array.isArray(db.clients)) return ['Clients list is missing'];
    for (const c of db.clients) {
      if (!c.id || !c.name) e.push(`Client without id or name (${c.code || '?'})`);
      if (ids.has(c.id)) e.push(`Duplicate client id ${c.id}`); ids.add(c.id);
      if (!Array.isArray(c.projects)) { e.push(`${c.name}: projects missing`); continue; }
      for (const p of c.projects) {
        if (!p.id || !p.model || !p.quote) e.push(`${c.name} / ${p.name || '?'}: incomplete project`);
        if (ids.has(p.id)) e.push(`Duplicate project id ${p.id}`); ids.add(p.id);
        if (!Array.isArray(p.files)) e.push(`${p.name}: files list missing`);
      }
    }
    if (!Array.isArray(db.users) || !db.users.some(u => u.role === 'admin')) e.push('At least one admin user is required');
    return e;
  }

  // ---------- activity log ----------
  function log(action, target = '', detail = '') {
    const D = X.DB; D.log.unshift({ t: now(), u: X.ME ? X.ME.u : '?', action, target, detail });
    if (D.log.length > 1000) D.log.length = 1000;
  }
  // Atomic change: work on a copy, validate, then swap in. Optional safety backup first.
  async function tx(label, fn, { backup = false, target = '' } = {}) {
    if (!X.isAdmin()) { alert('View-only account.'); return false; }
    const next = clone(X.DB); const res = await fn(next);
    if (res === false) return false;
    const errs = validate(next); if (errs.length) { alert('Change cancelled. Data check failed:\n\n• ' + errs.join('\n• ')); return false; }
    if (backup) await backupNow('Before: ' + label);
    X.setDB(next); log(label, target); X.save(); return true;
  }

  // ---------- versions ----------
  const confOf = p => clone(Object.fromEntries(CONF_KEYS.map(k => [k, p[k]])));
  async function snapshotVersion(p, label, force) {
    const conf = confOf(p), h = await hash(JSON.stringify(conf)), last = p.versions[0];
    if (!force && last && last.h === h) return false;
    p.versions.unshift({ id: X.uid(), t: now(), by: X.ME.u, label, h, conf, stats: p.stats ? clone(p.stats) : null });
    if (p.versions.length > 60) p.versions.length = 60; return true;
  }
  let autoT;
  function changed() { // called after each save by an admin
    clearTimeout(autoT); autoT = setTimeout(async () => {
      let n = 0; for (const c of X.DB.clients) for (const p of c.projects) { const last = p.versions[0]; if (!last || Date.now() - new Date(last.t) > 10 * 60e3) if (await snapshotVersion(p, 'Auto-save')) n++; }
      if (n) X.save(true);
      scheduleBackup(); Cloud.scheduleAuto();
    }, 4000);
  }
  function diff(a, b, path = '') {
    const out = []; const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
    for (const k of keys) {
      if (k === 'excluded' || k === 'items') { if (JSON.stringify((a || {})[k]) !== JSON.stringify((b || {})[k])) out.push([path + k, summarise((a || {})[k]), summarise((b || {})[k])]); continue; }
      const x = (a || {})[k], y = (b || {})[k];
      if (x && y && typeof x === 'object' && typeof y === 'object' && !Array.isArray(x)) out.push(...diff(x, y, path + k + '.'));
      else if (JSON.stringify(x) !== JSON.stringify(y)) out.push([path + k, summarise(x), summarise(y)]);
    }
    return out;
  }
  const summarise = v => Array.isArray(v) ? `${v.length} item${v.length === 1 ? '' : 's'}` : v == null || v === '' ? '–' : typeof v === 'object' ? '{…}' : String(v).slice(0, 60);
  const diffTable = rows => rows.length ? `<div style="overflow-x:auto;max-height:340px"><table><thead><tr><th>Field</th><th>Before</th><th>After</th></tr></thead><tbody>${rows.map(([k, a, b]) => `<tr><td><code>${X.esc(k)}</code></td><td class="muted">${X.esc(a)}</td><td><b>${X.esc(b)}</b></td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">No differences.</p>';

  function historyTab(pv, cl, p) {
    const V = p.versions, cur = confOf(p);
    pv.innerHTML = `<div class="card"><h2>${X.ic('chart')}Version history<span class="muted">${V.length} saved versions · auto-saved every 10 min of changes</span></h2>
      <div class="row" style="margin-bottom:12px"><button class="btn p s" id="vsave">${X.ic('plus')}Save version now</button></div>
      <div style="overflow-x:auto"><table><thead><tr><th>Saved</th><th>By</th><th>Label</th><th class="n">kWp</th><th class="n">Changes vs now</th><th></th></tr></thead><tbody>
      ${V.map((v, i) => `<tr><td>${when(v.t)}<br><span class="muted">${ago(v.t)}</span></td><td>${X.esc(v.by)}</td><td>${X.esc(v.label)}</td><td class="n">${v.stats ? X.fmt(v.stats.kwp, 1) : '–'}</td><td class="n">${diff(v.conf, cur).length}</td>
        <td class="n" style="white-space:nowrap"><button class="btn s" data-cmp="${i}">Compare</button> <button class="btn s" data-rest="${i}">Restore</button></td></tr>`).join('') || '<tr><td colspan="6" class="muted">No versions yet. Click “Save version now”.</td></tr>'}
      </tbody></table></div><div id="vcmp" style="margin-top:14px"></div></div>`;
    pv.onclick = async e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.id === 'vsave') { const l = prompt('Version label:', 'Manual save'); if (l === null) return; await snapshotVersion(p, l || 'Manual save', true); log('Saved version', p.name, l); X.save(); X.route(); }
      if (b.dataset.cmp) { const v = V[+b.dataset.cmp]; $('#vcmp').innerHTML = `<h3 style="margin:0 0 8px;font-size:14px">${when(v.t)} → current</h3>` + diffTable(diff(v.conf, cur)); }
      if (b.dataset.rest) {
        const v = V[+b.dataset.rest]; if (!confirm(`Restore “${p.name}” to the version from ${when(v.t)}?\n\nThe current state is saved as a new version first, so this can be undone.`)) return;
        await tx('Restored project version', D => { const c = D.clients.find(x => x.id === cl.id), q = c.projects.find(x => x.id === p.id); return snapshotVersion(q, 'Before restore', true).then(() => { Object.assign(q, clone(v.conf)); q.stats = v.stats ? clone(v.stats) : q.stats; }); }, { target: p.name });
        X.route();
      }
    };
  }
  const $ = s => document.querySelector(s);

  // ---------- trash (soft delete) ----------
  async function trashClient(cl) {
    if (!confirm(`Archive client “${cl.name}” and its ${cl.projects.length} project(s)?\n\nIt moves to History → Archive and can be restored at any time.`)) return;
    if (await tx('Archived client', D => { const i = D.clients.findIndex(c => c.id === cl.id); D.trash.unshift({ id: X.uid(), type: 'client', t: now(), by: X.ME.u, item: D.clients.splice(i, 1)[0] }); }, { target: cl.name })) location.hash = '#/clients';
  }
  async function trashProject(cl, p) {
    if (!confirm(`Archive project “${p.name}”?\n\nIt moves to History → Archive and can be restored.`)) return;
    if (await tx('Archived project', D => { const c = D.clients.find(x => x.id === cl.id), i = c.projects.findIndex(x => x.id === p.id); D.trash.unshift({ id: X.uid(), type: 'project', clientId: c.id, clientName: c.name, t: now(), by: X.ME.u, item: c.projects.splice(i, 1)[0] }); }, { target: p.name })) location.hash = `#/c/${cl.id}`;
  }
  const fileInUse = (db, id) => db.clients.some(c => c.projects.some(p => p.files.some(f => f.id === id))) || db.trash.some(t => JSON.stringify(t.item).includes(id)) || db.templates.some(t => JSON.stringify(t).includes(id)) || db.components.some(t => JSON.stringify(t).includes(id));

  // ---------- duplicate / templates / components ----------
  function freshCopy(D, src, name, client) {
    const p = clone(src); p.id = X.uid(); p.name = name; p.createdAt = now(); p.versions = []; p.snapshot = src.snapshot || null;
    p.code = client.code + '-P' + String(client.projects.length + 1).padStart(2, '0'); return p;
  }
  async function duplicateProject(cl, p) {
    const name = prompt('Name for the copy:', p.name + ' (copy)'); if (!name) return;
    let id; await tx('Duplicated project', D => { const c = D.clients.find(x => x.id === cl.id), q = freshCopy(D, p, name, c); id = q.id; c.projects.push(q); }, { target: name });
    if (id) location.hash = `#/c/${cl.id}/${id}`;
  }
  async function saveTemplate(p) {
    const name = prompt('Template name:', p.name + ' template'); if (!name) return;
    await tx('Saved template', D => { D.templates.unshift({ id: X.uid(), name, t: now(), by: X.ME.u, from: p.name, conf: clone({ model: p.model, quote: p.quote, design: p.design, site: p.site, notes: p.notes }), stats: p.stats ? clone(p.stats) : null }); }, { target: name });
  }
  async function saveComponent(p, type) {
    const name = prompt(`Name for this ${COMP[type]} component:`, `${p.name}: ${COMP[type]}`); if (!name) return;
    const data = type === 'details' ? { site: p.site, notes: p.notes, status: p.status } : clone(p[type] || null);
    await tx('Saved component', D => { D.components.unshift({ id: X.uid(), type, name, t: now(), by: X.ME.u, from: p.name, data, stats: type === 'model' && p.stats ? clone(p.stats) : null }); }, { target: name });
  }
  function projectActions(cl, p) {
    return `<button class="btn s adm" data-pa="ver">${X.ic('chart')}Save version</button><button class="btn s adm" data-pa="dup">${X.ic('plus')}Duplicate</button><button class="btn s adm" data-pa="tpl">${X.ic('file')}Save as template</button><button class="btn s adm" data-pa="blend">${X.ic('cube')}Blend…</button>`;
  }
  function bindProjectActions(cl, p) {
    const t = document.getElementById('tact'); if (!t) return;
    t.onclick = async e => {
      const b = e.target.closest('[data-pa]'); if (!b) return; const a = b.dataset.pa;
      if (a === 'ver') { await snapshotVersion(p, prompt('Version label:', 'Manual save') || 'Manual save', true); log('Saved version', p.name); X.save(); location.hash = `#/c/${cl.id}/${p.id}/history`; }
      if (a === 'dup') duplicateProject(cl, p);
      if (a === 'tpl') saveTemplate(p);
      if (a === 'blend') location.hash = `#/blender/${p.id}`;
    };
  }

  // ---------- projects page ----------
  function projectsView(main) {
    const isA = X.isAdmin();
    X.chrome('Projects', 'Project management', 'projects', isA ? `<button class="btn p" id="npj">${X.ic('plus')}New project</button>` : '');
    const ap = X.DB.clients.flatMap(c => c.projects.map(p => ({ c, p })));
    main.innerHTML = `<div class="card"><div class="row" style="margin-bottom:12px"><input id="q" placeholder="Search projects, clients or codes" style="max-width:340px"></div><div style="overflow-x:auto"><table><thead><tr><th>Code</th><th>Project</th><th>Client</th><th>Status</th><th class="n">kWp</th><th class="n">Versions</th><th>Updated</th>${isA ? '<th></th>' : ''}</tr></thead><tbody id="pt"></tbody></table></div></div>`;
    const draw = () => { const q = $('#q').value.toLowerCase(); $('#pt').innerHTML = ap.filter(({ c, p }) => !q || (p.name + c.name + p.code + c.code).toLowerCase().includes(q)).map(({ c, p }) => `<tr><td><code>${X.esc(p.code)}</code></td><td><a href="#/c/${c.id}/${p.id}"><b>${X.esc(p.name)}</b></a></td><td>${X.esc(c.name)}</td><td>${X.pill(p.status)}</td><td class="n">${p.stats ? X.fmt(p.stats.kwp, 1) : '–'}</td><td class="n">${p.versions.length}</td><td class="muted">${p.versions[0] ? ago(p.versions[0].t) : '–'}</td>${isA ? `<td class="n" style="white-space:nowrap"><button class="btn s" data-dup="${p.id}">Duplicate</button> <a class="btn s" href="#/blender/${p.id}">Blend</a></td>` : ''}</tr>`).join('') || '<tr><td colspan="8" class="muted">No projects.</td></tr>'; };
    $('#q').oninput = draw; draw();
    main.onclick = e => { const b = e.target.closest('[data-dup]'); if (b) { const x = ap.find(o => o.p.id === b.dataset.dup); duplicateProject(x.c, x.p); } };
    if (isA) $('#npj').onclick = () => newProjectDialog();
  }
  async function newProjectDialog(clientId) {
    const D = X.DB; if (!D.clients.length) return alert('Create a client first.');
    const cs = D.clients.map((c, i) => `${i + 1}. ${c.name}`).join('\n');
    const ci = clientId ? D.clients.findIndex(c => c.id === clientId) : (+prompt(`Which client?\n${cs}`, '1') - 1); const cl = D.clients[ci]; if (!cl) return;
    const srcs = [['Blank project', null], ...D.templates.map(t => ['Template: ' + t.name, t]), ...D.clients.flatMap(c => c.projects.map(p => [`Copy of: ${c.name} / ${p.name}`, { conf: confOf(p), stats: p.stats, files: p.files }]))];
    const pick = +prompt('Start from:\n' + srcs.map((s, i) => `${i + 1}. ${s[0]}`).join('\n'), '1') - 1; if (!srcs[pick]) return;
    const name = prompt('Project name:', 'New project'); if (!name) return;
    let id; await tx('Created project', T => { const c = T.clients.find(x => x.id === cl.id); const p = X.newProject(c.name); const s = srcs[pick][1];
      if (s) { Object.assign(p, clone(s.conf)); p.stats = s.stats ? clone(s.stats) : null; if (s.files) p.files = clone(s.files); }
      p.name = name; p.status = 'Survey'; p.code = c.code + '-P' + String(c.projects.length + 1).padStart(2, '0'); p.createdAt = now(); p.versions = []; id = p.id; c.projects.push(p); }, { target: name });
    if (id) location.hash = `#/c/${cl.id}/${id}`;
  }

  // ---------- library (templates & components) ----------
  function libraryView(main) {
    X.chrome('Library', 'Reusable templates & components', 'library');
    const D = X.DB, P = D.clients.flatMap(c => c.projects.map(p => ({ c, p })));
    main.innerHTML = `<div class="cols"><div class="card"><h2>${X.ic('file')}Project templates<span class="muted">${D.templates.length}</span></h2>
      <table><thead><tr><th>Template</th><th>From</th><th class="n">kWp</th><th></th></tr></thead><tbody>${D.templates.map((t, i) => `<tr><td><b>${X.esc(t.name)}</b><br><span class="muted">${when(t.t)}</span></td><td class="muted">${X.esc(t.from)}</td><td class="n">${t.stats ? X.fmt(t.stats.kwp, 1) : '–'}</td><td class="n" style="white-space:nowrap"><button class="btn s" data-ut="${i}">Use</button> <button class="btn s d" data-dt="${i}">Delete</button></td></tr>`).join('') || '<tr><td colspan="4" class="muted">No templates yet. Open a project and click “Save as template”.</td></tr>'}</tbody></table></div>
      <div class="card"><h2>${X.ic('cube')}Save a component from a project</h2><div class="grid" style="grid-template-columns:1fr 1fr">
        <div><label>Project</label><select id="cp">${P.map(({ c, p }) => `<option value="${p.id}">${X.esc(c.name)} / ${X.esc(p.name)}</option>`).join('')}</select></div>
        <div><label>Component</label><select id="ct">${Object.entries(COMP).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div></div>
        <div class="row" style="margin-top:12px"><button class="btn p s" id="csave">${X.ic('plus')}Save to library</button></div></div></div>
      <div class="card" style="margin-top:18px"><h2>${X.ic('panel')}Reusable components<span class="muted">${D.components.length}</span></h2><div style="overflow-x:auto"><table><thead><tr><th>Component</th><th>Type</th><th>From</th><th>Saved</th><th></th></tr></thead><tbody>
      ${D.components.map((k, i) => `<tr><td><b>${X.esc(k.name)}</b></td><td>${COMP[k.type]}</td><td class="muted">${X.esc(k.from)}</td><td class="muted">${ago(k.t)}</td><td class="n" style="white-space:nowrap"><a class="btn s" href="#/blender/c:${k.id}">Apply in Blender</a> <button class="btn s d" data-dc="${i}">Delete</button></td></tr>`).join('') || '<tr><td colspan="5" class="muted">No components yet.</td></tr>'}</tbody></table></div></div>`;
    main.onclick = async e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.id === 'csave') { const x = P.find(o => o.p.id === $('#cp').value); if (x) { await saveComponent(x.p, $('#ct').value); X.route(); } }
      if (b.dataset.ut) newProjectDialogFromTemplate(D.templates[+b.dataset.ut]);
      if (b.dataset.dt && confirm('Delete this template? Projects made from it are not affected.')) { await tx('Deleted template', T => { T.templates.splice(+b.dataset.dt, 1); }); X.route(); }
      if (b.dataset.dc && confirm('Delete this component? Projects that used it are not affected.')) { await tx('Deleted component', T => { T.components.splice(+b.dataset.dc, 1); }); X.route(); }
    };
  }
  async function newProjectDialogFromTemplate(t) {
    const D = X.DB; const ci = +prompt('Create under which client?\n' + D.clients.map((c, i) => `${i + 1}. ${c.name}`).join('\n'), '1') - 1; const cl = D.clients[ci]; if (!cl) return;
    const name = prompt('Project name:', t.name.replace(/ template$/i, '')); if (!name) return;
    let id; await tx('Created project from template', T => { const c = T.clients.find(x => x.id === cl.id), p = X.newProject(c.name); Object.assign(p, clone(t.conf)); p.stats = t.stats ? clone(t.stats) : null; p.name = name; p.code = c.code + '-P' + String(c.projects.length + 1).padStart(2, '0'); p.createdAt = now(); p.versions = []; id = p.id; c.projects.push(p); }, { target: name });
    if (id) location.hash = `#/c/${cl.id}/${id}`;
  }

  // ---------- history & archive ----------
  function historyView(main) {
    X.chrome('History', 'Versions & archive', 'history');
    const D = X.DB, V = D.clients.flatMap(c => c.projects.flatMap(p => p.versions.map(v => ({ c, p, v })))).sort((a, b) => b.v.t.localeCompare(a.v.t)).slice(0, 80);
    main.innerHTML = `<div class="card"><h2>${X.ic('out')}Archive<span class="muted">${D.trash.length} archived · restorable</span></h2><div style="overflow-x:auto"><table><thead><tr><th>Item</th><th>Type</th><th>Archived</th><th>By</th><th></th></tr></thead><tbody>
      ${D.trash.map((t, i) => `<tr><td><b>${X.esc(t.item.name)}</b>${t.clientName ? `<br><span class="muted">${X.esc(t.clientName)}</span>` : ''}</td><td>${t.type}</td><td>${when(t.t)}</td><td>${X.esc(t.by)}</td><td class="n" style="white-space:nowrap"><button class="btn s" data-rt="${i}">Restore</button> <button class="btn s d" data-pg="${i}">Delete forever</button></td></tr>`).join('') || '<tr><td colspan="5" class="muted">Nothing archived.</td></tr>'}
      </tbody></table></div></div>
      <div class="card"><h2>${X.ic('chart')}Recent project versions</h2><div style="overflow-x:auto"><table><thead><tr><th>Saved</th><th>Project</th><th>Label</th><th>By</th><th></th></tr></thead><tbody>
      ${V.map(({ c, p, v }) => `<tr><td>${when(v.t)}</td><td>${X.esc(c.name)} / <b>${X.esc(p.name)}</b></td><td>${X.esc(v.label)}</td><td>${X.esc(v.by)}</td><td class="n"><a class="btn s" href="#/c/${c.id}/${p.id}/history">Open history</a></td></tr>`).join('') || '<tr><td colspan="5" class="muted">No versions yet.</td></tr>'}
      </tbody></table></div></div>`;
    main.onclick = async e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.rt) { const t = D.trash[+b.dataset.rt];
        await tx('Restored from archive', T => { const i = T.trash.findIndex(x => x.id === t.id), it = T.trash.splice(i, 1)[0];
          if (it.type === 'client') { if (T.clients.some(c => c.id === it.item.id)) { alert('A client with this id already exists.'); return false; } T.clients.push(it.item); }
          else { const c = T.clients.find(x => x.id === it.clientId); if (!c) { alert('Its client is archived too. Restore the client first.'); return false; } c.projects.push(it.item); } }, { target: t.item.name }); X.route(); }
      if (b.dataset.pg) { const t = D.trash[+b.dataset.pg]; if (!confirm(`Permanently delete “${t.item.name}”?\n\nA backup is taken first, but it will no longer appear in the archive.`)) return;
        await tx('Permanently deleted', T => { T.trash.splice(T.trash.findIndex(x => x.id === t.id), 1); }, { backup: true, target: t.item.name });
        for (const f of JSON.stringify(t.item).match(/"id":"[a-z0-9]{16}"/g) || []) { const id = f.slice(6, -1); if (!fileInUse(X.DB, id)) X.idb.del(id).catch(() => { }); }
        X.route(); }
    };
  }

  // ---------- backups ----------
  let bT, lastBk = 0;
  function scheduleBackup() { clearTimeout(bT); bT = setTimeout(() => backupNow('Automatic'), Math.max(0, 30 * 60e3 - (Date.now() - lastBk))); }
  async function listBackups() { return ((await X.idb.get('__backups').catch(() => null)) || []).sort((a, b) => b.t.localeCompare(a.t)); }
  async function backupNow(label) {
    if (!X.isAdmin()) return;
    const env = await X.envelope(), body = JSON.stringify(env), meta = { id: X.uid() + X.uid(), t: now(), by: X.ME.u, label, rev: X.DB.rev, clients: X.DB.clients.length, projects: X.DB.clients.reduce((a, c) => a + c.projects.length, 0), size: body.length, h: await hash(body) };
    await X.idb.put('bk:' + meta.id, env);
    let L = await listBackups(); L.unshift(meta);
    // retention: newest 20, then one per day for 30 days, safety copies kept 30 days
    const keep = new Set(), days = new Set();
    L.forEach((b, i) => { const d = b.t.slice(0, 10), age = Date.now() - new Date(b.t); if (i < 20 || (age < 30 * 864e5 && (!days.has(d) || b.label.startsWith('Before')))) keep.add(b.id); days.add(d); });
    for (const b of L) if (!keep.has(b.id)) await X.idb.del('bk:' + b.id).catch(() => { });
    L = L.filter(b => keep.has(b.id)); await X.idb.put('__backups', L); lastBk = Date.now(); return meta;
  }
  async function verifyBackup(env) {
    if (env.kid !== X.ENV.kid) throw new Error('This backup was made with a different data key (before a re-key). It can only be opened with the passwords of that time.');
    const db = await RC.decJSON(X.KEY, env); const errs = validate(migrate(db)); if (errs.length) throw new Error('Backup data failed checks:\n• ' + errs.join('\n• '));
    return db;
  }
  async function restoreEnv(env, label) {
    const db = await verifyBackup(env);
    if (!confirm(`Restore “${label}”?\n\nIt has ${db.clients.length} clients and ${db.clients.reduce((a, c) => a + c.projects.length, 0)} projects. The current data is backed up first, so this can be undone.`)) return;
    await backupNow('Before restore'); db.users = X.DB.users; db.log = X.DB.log; db.rev = X.DB.rev + 1; X.setDB(db); log('Restored backup', label); X.save(); X.route();
  }
  async function backupsView(main) {
    X.chrome('Backup & recovery', 'Data protection', 'backups', `<button class="btn p" id="bnow">${X.ic('down')}Back up now</button>`);
    const L = await listBackups(), C = Cloud.cfg();
    main.innerHTML = `<div class="kpis">${X.kpi('down', L.length, 'Local backups')}${X.kpi('chart', L[0] ? ago(L[0].t) : 'never', 'Last local backup')}${X.kpi('web', C.token ? (Cloud.state.pubRev === X.DB.rev ? 'Up to date' : 'Changes to publish') : 'Not connected', 'Cloud (GitHub)')}${X.kpi('sun', 'rev ' + X.DB.rev, 'Data revision')}</div>
      <div class="cols"><div class="card"><h2>${X.ic('web')}Cloud sync & off-site history</h2>
        <p class="muted" style="margin:0 0 12px">Saves the encrypted data to the website's GitHub repository. Every save is a commit, so every version can be restored, and partners and other devices see changes within about a minute.</p>
        <div class="grid" style="grid-template-columns:1fr"><div><label>GitHub token (fine-grained, this repository only, “Contents: read and write”)</label><input id="gtok" type="password" placeholder="${C.token ? '•••••••• saved (encrypted on this device)' : 'github_pat_…'}" autocomplete="off"></div>
        <label class="chk"><input type="checkbox" id="gauto" ${C.auto !== false ? 'checked' : ''}>Publish automatically 20 seconds after each change</label></div>
        <div class="row" style="margin-top:12px"><button class="btn p s" id="gsave">Save connection</button><button class="btn s" id="gpub">${X.ic('web')}Publish now</button><button class="btn s" id="ghist">Load cloud history</button>${C.token ? '<button class="btn s d" id="gdel">Disconnect</button>' : ''}</div>
        <div id="gmsg" class="muted" style="margin-top:10px">${X.esc(Cloud.state.msg || '')}</div><div id="gh" style="margin-top:10px"></div></div>
      <div class="card"><h2>${X.ic('down')}Backup file</h2><p class="muted" style="margin:0 0 12px">Download a full encrypted backup, or restore one. Backups are checked (decrypted and validated) before anything is replaced.</p>
        <div class="row"><button class="btn s" id="bdl">${X.ic('down')}Download full backup</button><label class="btn s">${X.ic('plus')}Restore from file<input type="file" id="bup" accept=".enc,.json,application/json" hidden></label><button class="btn s" id="btest">Run restore test</button></div><div id="bmsg" style="margin-top:10px"></div>
        <h3 style="font-size:13px;margin:18px 0 6px">Schedule</h3><ul class="muted" style="margin:0;padding-left:18px;font-size:13px"><li>Automatic local backup every 30 min while changes are being made, and before every restore, archive purge and Blender change.</li><li>Kept: newest 20, plus one per day for 30 days.</li><li>Cloud: a commit on every publish (auto 20 s after changes when connected). History kept indefinitely in GitHub.</li></ul></div></div>
      <div class="card" style="margin-top:18px"><h2>${X.ic('chart')}Local backups<span class="muted">stored encrypted in this browser</span></h2><div style="overflow-x:auto"><table><thead><tr><th>When</th><th>Type</th><th>By</th><th class="n">Clients</th><th class="n">Projects</th><th class="n">Size</th><th></th></tr></thead><tbody>
      ${L.map((b, i) => `<tr><td>${when(b.t)}<br><span class="muted">${ago(b.t)}</span></td><td>${X.esc(b.label)}</td><td>${X.esc(b.by)}</td><td class="n">${b.clients}</td><td class="n">${b.projects}</td><td class="n">${X.fmt(b.size / 1024)} KB</td><td class="n" style="white-space:nowrap"><button class="btn s" data-bv="${i}">Verify</button> <button class="btn s" data-br="${i}">Restore</button> <button class="btn s" data-bd="${i}">Download</button></td></tr>`).join('') || '<tr><td colspan="7" class="muted">No backups yet.</td></tr>'}
      </tbody></table></div></div>`;
    const msg = (h, ok) => { $('#bmsg').innerHTML = `<span style="color:${ok ? 'var(--ok,#1f9d5c)' : 'var(--err,#c8372d)'}">${h}</span>`; };
    const dl = (name, obj) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(obj)], { type: 'application/json' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
    $('#bnow').onclick = async () => { await backupNow('Manual'); log('Manual backup'); X.save(); X.route(); };
    $('#bdl').onclick = async () => { dl(`rise-backup-${now().slice(0, 16).replace(/[:T]/g, '-')}.enc`, await X.envelope()); log('Downloaded backup'); X.save(); };
    $('#bup').onchange = async e => { try { const env = JSON.parse(await e.target.files[0].text()); await restoreEnv(env, e.target.files[0].name); } catch (er) { msg(X.esc(er.message), false); } e.target.value = ''; };
    $('#btest').onclick = async () => { try { const m = await backupNow('Restore test'); const env = await X.idb.get('bk:' + m.id); const db = await verifyBackup(env); const same = JSON.stringify(db.clients) === JSON.stringify(X.DB.clients); msg(`✓ Restore test passed: backup written, read back, decrypted and validated (${db.clients.length} clients, ${db.clients.reduce((a, c) => a + c.projects.length, 0)} projects${same ? ', identical to live data' : ''}). Live data was not changed.`, same); log('Restore test', '', same ? 'passed' : 'mismatch'); X.save(); } catch (er) { msg('✗ ' + X.esc(er.message), false); } };
    main.onclick = async e => {
      const b = e.target.closest('button'); if (!b) return; const L2 = await listBackups();
      const pick = k => L2[+b.dataset[k]], get = async m => { const env = await X.idb.get('bk:' + m.id); if (!env) throw new Error('Backup body missing'); if (await hash(JSON.stringify(env)) !== m.h) throw new Error('Checksum mismatch: backup is corrupted'); return env; };
      try {
        if (b.dataset.bv) { const m = pick('bv'), db = await verifyBackup(await get(m)); msg(`✓ ${when(m.t)}: checksum OK, decrypts, ${db.clients.length} clients pass validation.`, true); }
        if (b.dataset.br) { const m = pick('br'); await restoreEnv(await get(m), `${m.label} backup of ${when(m.t)}`); }
        if (b.dataset.bd) { const m = pick('bd'); dl(`rise-backup-${m.t.slice(0, 16).replace(/[:T]/g, '-')}.enc`, await get(m)); }
      } catch (er) { msg('✗ ' + X.esc(er.message), false); }
      if (b.id === 'gsave') { await Cloud.setCfg({ token: $('#gtok').value.trim() || C.token, auto: $('#gauto').checked }); const r = await Cloud.test(); alert(r); X.route(); }
      if (b.id === 'gdel' && confirm('Disconnect cloud sync on this device?')) { await Cloud.setCfg({}); X.route(); }
      if (b.id === 'gpub') { b.disabled = true; b.textContent = 'Publishing…'; const r = await Cloud.publish(true); alert(r); X.route(); }
      if (b.id === 'ghist') { $('#gh').textContent = 'Loading…'; try { const H = await Cloud.history(); $('#gh').innerHTML = `<table><tbody>${H.map((h, i) => `<tr><td>${when(h.t)}</td><td class="muted">${X.esc(h.msg)}</td><td class="n"><button class="btn s" data-gr="${i}">Restore</button></td></tr>`).join('')}</tbody></table>`; $('#gh').onclick = async ev => { const g = ev.target.closest('[data-gr]'); if (!g) return; const h = H[+g.dataset.gr]; try { await restoreEnv(await Cloud.at(h.sha), `cloud version of ${when(h.t)}`); } catch (er) { alert(er.message); } }; } catch (er) { $('#gh').textContent = er.message; } }
    };
  }

  // ---------- cloud sync via GitHub contents API ----------
  const Cloud = (() => {
    const K = 'rise_cloud_v1'; let cfgC = {}, autoT; const state = { pubRev: 0, msg: '' };
    const api = async (path, opt = {}) => { const r = await fetch('https://api.github.com/repos/' + REPO + path, { ...opt, headers: { Accept: 'application/vnd.github+json', ...(cfgC.token ? { Authorization: 'Bearer ' + cfgC.token } : {}), ...(opt.headers || {}) } }); if (!r.ok) throw new Error(`GitHub ${r.status}: ${(await r.json().catch(() => ({}))).message || r.statusText}`); return r.json(); };
    const b64u = s => btoa(unescape(encodeURIComponent(s)));
    async function load() { try { const s = JSON.parse(localStorage.getItem(K) || 'null'); cfgC = s && s.kid === X.ENV.kid ? await RC.decJSON(X.KEY, s) : {}; } catch { cfgC = {}; } state.pubRev = cfgC.pubRev || 0; }
    async function setCfg(c) { cfgC = { ...c, pubRev: state.pubRev }; localStorage.setItem(K, JSON.stringify({ kid: X.ENV.kid, ...(await RC.encJSON(X.KEY, cfgC)) })); }
    async function test() { if (!cfgC.token) return 'Token removed.'; try { const r = await api(''); return r.permissions && r.permissions.push ? '✓ Connected to ' + REPO + ' with write access.' : '⚠ Connected, but this token cannot write to the repository.'; } catch (e) { return '✗ ' + e.message; } }
    async function sha(path) { try { return (await api('/contents/' + path + '?ref=' + BR)).sha; } catch { return undefined; } }
    async function put(path, content, message) { return api('/contents/' + path, { method: 'PUT', body: JSON.stringify({ message, content: b64u(content), branch: BR, sha: await sha(path) }) }); }
    let busy = false;
    async function publish(manual) {
      if (!X.isAdmin()) return 'View-only account.'; if (!cfgC.token) return 'Connect a GitHub token first (Backup & recovery).'; if (busy) return 'Already publishing.';
      busy = true; state.msg = 'Publishing…';
      try {
        const files = X.DB.clients.flatMap(c => c.projects.flatMap(p => p.files)).filter(f => !f.seed);
        for (const f of files) { const box = await X.idb.get(f.id); if (box) { await put(DPATH + f.id + '.enc', JSON.stringify(box), `Admin: add encrypted file ${f.id}`); f.seed = true; } }
        const rev = X.DB.rev; await put(DPATH + 'data.enc', JSON.stringify(await X.envelope()), `Admin data rev ${rev} by ${X.ME.u}`);
        state.pubRev = rev; await setCfg(cfgC); X.save(true); state.msg = `✓ Published revision ${rev} ${new Date().toLocaleTimeString()}. Live for everyone within about a minute.`;
        log('Published to cloud', '', 'rev ' + rev); return state.msg;
      } catch (e) { state.msg = '✗ Publish failed: ' + e.message; return state.msg; } finally { busy = false; badge(); }
    }
    function scheduleAuto() { badge(); if (!cfgC.token || cfgC.auto === false || !X.isAdmin()) return; clearTimeout(autoT); autoT = setTimeout(() => publish(false), 20e3); }
    async function latest() { // freshest published envelope, bypassing the 10-minute Pages cache
      try { const r = await fetch(`https://api.github.com/repos/${REPO}/contents/${DPATH}data.enc?ref=${BR}`, { headers: { Accept: 'application/vnd.github.raw+json', ...(cfgC.token ? { Authorization: 'Bearer ' + cfgC.token } : {}) }, cache: 'no-store' }); if (r.ok) return r.json(); } catch { }
      return null;
    }
    async function history() { const H = await api(`/commits?path=${DPATH}data.enc&sha=${BR}&per_page=30`); return H.map(h => ({ sha: h.sha, t: h.commit.author.date, msg: h.commit.message.split('\n')[0] })); }
    async function at(ref) { const r = await fetch(`https://api.github.com/repos/${REPO}/contents/${DPATH}data.enc?ref=${ref}`, { headers: { Accept: 'application/vnd.github.raw+json', ...(cfgC.token ? { Authorization: 'Bearer ' + cfgC.token } : {}) } }); if (!r.ok) throw new Error('GitHub ' + r.status); return r.json(); }
    function badge() { const el = document.getElementById('sync'); if (!el || !X.DB) return; const pending = X.isAdmin() && X.DB.rev !== state.pubRev; el.className = 'sync ' + (!cfgC.token ? 'off' : pending ? 'pend' : 'ok'); el.textContent = !X.isAdmin() ? 'Synced from cloud' : !cfgC.token ? 'Saved on this device only' : pending ? (busy ? 'Publishing…' : 'Changes not yet published') : 'All changes published'; }
    return { load, setCfg, cfg: () => cfgC, test, publish, scheduleAuto, latest, history, at, state, badge };
  })();

  // Pull the newest cloud data if it is newer than what this browser has (never overwrites unpublished local work).
  async function syncDown() {
    const env = await Cloud.latest(); if (!env || env.kid !== X.ENV.kid) return false;
    let db; try { db = migrate(await RC.decJSON(X.KEY, env)); } catch { return false; }
    const local = X.DB, localDirty = X.isAdmin() && local.rev !== Cloud.state.pubRev && local.rev > (Cloud.state.pubRev || 0);
    if (db.rev > local.rev && !localDirty) { X.setDB(db); if (X.isAdmin()) { Cloud.state.pubRev = db.rev; X.save(true); } return true; }
    if (db.rev > local.rev && localDirty) Cloud.state.msg = '⚠ The cloud has newer data than your unpublished changes. Publish to overwrite, or restore the cloud version from Backup & recovery.';
    return false;
  }

  // ---------- activity log ----------
  function activityView(main) {
    X.chrome('Activity log', 'Audit trail', 'activity', `<button class="btn s" id="lcsv">${X.ic('down')}Export CSV</button>`);
    const L = X.DB.log, days = Array.from({ length: 14 }, (_, i) => new Date(Date.now() - (13 - i) * 864e5).toISOString().slice(0, 10)), cnt = days.map(d => L.filter(l => l.t.startsWith(d)).length), mx = Math.max(1, ...cnt);
    main.innerHTML = `<div class="card"><h2>${X.ic('chart')}Changes per day<span class="muted">last 14 days · ${L.length} entries kept</span></h2>
      <div style="display:flex;align-items:flex-end;gap:6px;height:90px">${cnt.map((n, i) => `<div title="${days[i]}: ${n}" style="flex:1;display:flex;flex-direction:column;align-items:center;gap:4px"><span class="muted" style="font-size:11px">${n || ''}</span><i style="display:block;width:100%;max-width:26px;height:${Math.max(2, n / mx * 64)}px;background:#15909a;border-radius:4px 4px 0 0"></i></div>`).join('')}</div>
      <div style="display:flex;gap:6px;margin-top:4px">${days.map(d => `<span class="muted" style="flex:1;text-align:center;font-size:10px">${d.slice(8)}</span>`).join('')}</div></div>
      <div class="card"><div class="row" style="margin-bottom:12px"><input id="q" placeholder="Filter by user, action or item" style="max-width:340px"></div><div style="overflow-x:auto"><table><thead><tr><th>When</th><th>User</th><th>Action</th><th>Item</th><th>Detail</th></tr></thead><tbody id="lt"></tbody></table></div></div>`;
    const draw = () => { const q = $('#q').value.toLowerCase(); $('#lt').innerHTML = L.filter(l => !q || (l.u + l.action + l.target + l.detail).toLowerCase().includes(q)).slice(0, 300).map(l => `<tr><td>${when(l.t)}</td><td>${X.esc(l.u)}</td><td>${X.esc(l.action)}</td><td>${X.esc(l.target)}</td><td class="muted">${X.esc(l.detail)}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">No activity.</td></tr>'; };
    $('#q').oninput = draw; draw();
    $('#lcsv').onclick = () => { const csv = 'time,user,action,item,detail\n' + L.map(l => [l.t, l.u, l.action, l.target, l.detail].map(v => '"' + String(v || '').replace(/"/g, '""') + '"').join(',')).join('\n'); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'rise-activity.csv'; a.click(); };
  }

  // ---------- Artificial Blender ----------
  // Turns admin choices and short written instructions into a previewed, approved change set.
  const MODES = {
    reuse: ['Reuse', 'Copy chosen components unchanged into a new project.'],
    modify: ['Modify', 'Change components of one project with instructions (a version is kept).'],
    combine: ['Combine', 'Build a new project from components of different projects.'],
    generate: ['Generate', 'Create a new configuration from targets such as kWp and module size.'],
    replace: ['Replace', 'Swap an existing project’s setup for another configuration.']
  };
  const MODEL_KEYS = { tilt: 'tilt', 'row gap': 'rowGap', rowgap: 'rowGap', margin: 'margin', length: 'L', width: 'W', 'wall height': 'wallH', clearance: 'clearance', 'post spacing': 'postSpacing', stack: 'stack', 'shell rise': 'shellRise' };
  function parseInstructions(txt) {
    const ops = [], unknown = [];
    for (const raw of txt.split(/[\n;,]+|\band\b/i).map(s => s.trim()).filter(Boolean)) {
      const s = raw.toLowerCase(); let m;
      if ((m = s.match(/(\d{3})\s*w(att)?\b.*modul|modul.*?(\d{3})\s*w/))) ops.push(['model.watt', +(m[1] || m[3]), raw]);
      else if ((m = s.match(/target\s*(?:of\s*)?([\d.]+)\s*(kwp|kw|mw)/)) || (m = s.match(/([\d.]+)\s*(kwp|mw)\b/))) ops.push(['target.kwp', +m[1] * (m[2] === 'mw' ? 1000 : 1), raw]);
      else if (/portrait/.test(s)) ops.push(['model.portrait', true, raw]);
      else if (/landscape/.test(s)) ops.push(['model.portrait', false, raw]);
      else if (/north/.test(s)) ops.push(['model.face', 'N', raw]);
      else if (/south/.test(s)) ops.push(['model.face', 'S', raw]);
      else if ((m = s.match(/inverters?\s*(?:of|size|to)?\s*([\d.]+)\s*kw/)) || (m = s.match(/([\d.]+)\s*kw\s*inverter/))) ops.push(['quote.invKw', +m[1], raw]);
      else if ((m = s.match(/status\s*(?:to|=|:)?\s*(survey|design|quoted|won|installing|commissioned|lost)/))) ops.push(['status', m[1][0].toUpperCase() + m[1].slice(1), raw]);
      else if ((m = raw.match(/(?:rename|name)\s*(?:to|=|:)?\s*["“]?(.+?)["”]?$/i))) ops.push(['name', m[1].trim(), raw]);
      else if ((m = s.match(/(?:modules|panels)\s*per\s*string\s*(?:to|=|:)?\s*(\d+)/))) ops.push(['design.mps', +m[1], raw]);
      else if ((m = s.match(/yield\s*(?:to|=|:)?\s*(\d{3,4})/))) ops.push(['quote.yieldKwhKwp', +m[1], raw]);
      else { let hit = false; for (const [w, k] of Object.entries(MODEL_KEYS)) if ((m = s.match(new RegExp(w + '\\s*(?:to|=|:|of)?\\s*([\\d.]+)')))) { ops.push(['model.' + k, +m[1], raw]); hit = true; break; } if (!hit) unknown.push(raw); }
    }
    return { ops, unknown };
  }
  const setPath = (o, p, v) => { const k = p.split('.'); let t = o; while (k.length > 1) { const x = k.shift(); t = t[x] = t[x] || {}; } t[k[0]] = v; };
  function analyze(D) {
    const out = [], names = {}, files = {};
    for (const c of D.clients) {
      const n = c.name.trim().toLowerCase(); (names[n] = names[n] || []).push(c);
      if (!c.phone && !c.email) out.push(['warn', c.name, 'Client has no phone or email']);
      if (!c.projects.length) out.push(['info', c.name, 'Client has no projects']);
      for (const p of c.projects) {
        const where = `${c.name} / ${p.name}`;
        if (!p.stats || !p.stats.modules) out.push(['warn', where, 'No module count yet: open the 3D design once']);
        const q = RQ.calc(p.quote, p.stats); if (!q.total) out.push(['warn', where, 'Quotation total is zero']);
        if (p.stats && p.stats.kwp && q.perW && (q.perW < 60 || q.perW > 400)) out.push(['warn', where, `Unusual price per watt: Rs ${X.fmt(q.perW, 1)}`]);
        const d = p.design; if (d && d.mps * d.voc * (1 + (-d.tc / 100) * (25 - d.tmin)) > d.vmax) out.push(['err', where, 'String voltage exceeds inverter limit']);
        if (p.model && p.model.tilt > 30) out.push(['info', where, 'Tilt above 30°: check wind load']);
        if (!p.files.length) out.push(['info', where, 'No drawings attached']);
        for (const f of p.files) { const k = f.name + '|' + f.size; (files[k] = files[k] || []).push(where); }
      }
    }
    for (const [n, cs] of Object.entries(names)) if (cs.length > 1) out.push(['warn', cs[0].name, `${cs.length} clients share this name (possible duplicate)`]);
    for (const [k, w] of Object.entries(files)) if (new Set(w).size > 1) out.push(['info', k.split('|')[0], 'Same file attached to: ' + [...new Set(w)].join(', ')]);
    return out;
  }
  function blenderView(main, arg) {
    X.chrome('Artificial Blender', 'Combine, reuse and generate project configurations', 'blender');
    const D = X.DB, P = D.clients.flatMap(c => c.projects.map(p => ({ c, p }))), comp = arg && arg.startsWith('c:') ? D.components.find(k => k.id === arg.slice(2)) : null;
    const opt = (sel) => P.map(({ c, p }) => `<option value="${p.id}" ${p.id === sel ? 'selected' : ''}>${X.esc(c.name)} / ${X.esc(p.name)}</option>`).join('');
    const srcSel = k => `<select data-src="${k}"><option value="">${k === 'files' || k === 'details' ? '— keep / none —' : '— default —'}</option>${opt(arg && !comp ? arg : '')}${D.components.filter(x => x.type === k).map(x => `<option value="c:${x.id}" ${comp && comp.id === x.id ? 'selected' : ''}>Library: ${X.esc(x.name)}</option>`).join('')}</select>`;
    main.innerHTML = `<div class="card"><h2>${X.ic('cube')}1 · What should the Blender do?</h2><div class="modes">${Object.entries(MODES).map(([k, [t, d]], i) => `<label class="mode"><input type="radio" name="bm" value="${k}" ${(comp ? k === 'combine' : arg ? k === 'modify' : i === 0) ? 'checked' : ''}><b>${t}</b><span>${d}</span></label>`).join('')}</div></div>
      <div class="cols"><div class="card"><h2>${X.ic('panel')}2 · Sources & target</h2>
        <div class="grid" style="grid-template-columns:1fr">
          <div id="tgtw"><label>Target project (will be changed)</label><select id="tgt">${opt(arg && !comp ? arg : '')}</select></div>
          <div id="neww"><label>New project under client</label><select id="ncl">${D.clients.map(c => `<option value="${c.id}">${X.esc(c.name)}</option>`).join('')}</select></div>
          <div id="nnw"><label>New project name</label><input id="nname" value="Blended project"></div>
          ${Object.entries(COMP).map(([k, v]) => `<div class="srcw" data-k="${k}"><label>${v} from</label>${srcSel(k)}</div>`).join('')}
        </div></div>
      <div class="card"><h2>${X.ic('file')}3 · Instructions <span class="muted">optional</span></h2>
        <textarea id="ins" rows="6" placeholder="One per line, e.g.\nuse 585 W modules\ntarget 500 kWp\ntilt 15\nportrait\ninverter 100 kW\nmodules per string 20\nstatus quoted\nrename to Millat Phase 2"></textarea>
        <p class="muted" style="font-size:12px;margin:8px 0 0">Understood: module watts, target kWp/MW, tilt, row gap, margin, length, width, wall height, clearance, post spacing, portrait/landscape, north/south, inverter kW, modules per string, yield, status, rename.</p>
        <div class="row" style="margin-top:12px"><button class="btn p" id="prev">${X.ic('chart')}Preview changes</button><button class="btn" id="ana">Analyse all projects</button></div></div></div>
      <div id="out"></div>`;
    const mode = () => main.querySelector('[name=bm]:checked').value;
    const vis = () => { const m = mode(); $('#tgtw').style.display = m === 'modify' || m === 'replace' ? '' : 'none'; $('#neww').style.display = $('#nnw').style.display = m === 'modify' || m === 'replace' ? 'none' : ''; main.querySelectorAll('.srcw').forEach(w => w.style.display = m === 'modify' || m === 'generate' && w.dataset.k !== 'model' && w.dataset.k !== 'quote' ? 'none' : ''); };
    main.querySelectorAll('[name=bm]').forEach(r => r.onchange = vis); vis();
    const resolve = (k, v) => { if (!v) return null; if (v.startsWith('c:')) { const c = D.components.find(x => x.id === v.slice(2)); return c ? { from: 'Library: ' + c.name, data: c.data, stats: c.stats } : null; } const x = P.find(o => o.p.id === v); if (!x) return null; return { from: x.c.name + ' / ' + x.p.name, data: k === 'details' ? { site: x.p.site, notes: x.p.notes, status: x.p.status } : x.p[k], stats: k === 'model' ? x.p.stats : null }; };
    let plan = null;
    $('#ana').onclick = () => { const A = analyze(D); const col = { err: '#c8372d', warn: '#b7791f', info: '#3b7dc4' };
      $('#out').innerHTML = `<div class="card"><h2>${X.ic('chart')}Analysis<span class="muted">${A.filter(a => a[0] === 'err').length} errors · ${A.filter(a => a[0] === 'warn').length} warnings · ${A.filter(a => a[0] === 'info').length} notes</span></h2><table><tbody>${A.map(([l, w, t]) => `<tr><td><span class="pill" style="--pc:${col[l]}">${l === 'err' ? 'Error' : l === 'warn' ? 'Warning' : 'Note'}</span></td><td><b>${X.esc(w)}</b></td><td>${X.esc(t)}</td></tr>`).join('') || '<tr><td class="muted">No issues found.</td></tr>'}</tbody></table></div>`; };
    $('#prev').onclick = () => {
      const m = mode(), { ops, unknown } = parseInstructions($('#ins').value), notes = [];
      let base, target = null;
      if (m === 'modify' || m === 'replace') { target = P.find(o => o.p.id === $('#tgt').value); if (!target) return alert('Choose a target project.'); base = clone(target.p); }
      else { const cl = D.clients.find(c => c.id === $('#ncl').value); if (!cl) return alert('Create a client first.'); base = X.newProject(cl.name); base.name = $('#nname').value || 'Blended project'; }
      const before = clone(base); let srcStats = base.stats;
      if (m !== 'modify') for (const k of Object.keys(COMP)) {
        const sel = main.querySelector(`[data-src="${k}"]`).value, r = resolve(k, sel); if (!r) continue;
        if (k === 'details') Object.assign(base, clone(r.data)); else if (k === 'files') base.files = clone(r.data || []); else base[k] = clone(r.data);
        if (k === 'model' && r.stats) srcStats = clone(r.stats); notes.push(`${COMP[k]} ← ${r.from}`);
      }
      if (m === 'reuse' && !notes.length) return alert('Pick at least one component to reuse.');
      if (m === 'combine' && new Set([...main.querySelectorAll('[data-src]')].map(s => s.value).filter(Boolean)).size < 2) notes.push('⚠ Only one source chosen: this is a reuse, not a combination.');
      if (m === 'modify' && !ops.length) return alert('Write at least one instruction for Modify.');
      let tk = null;
      for (const [path, v] of ops) { if (path === 'target.kwp') { tk = v; continue; } setPath(base, path, v); }
      // derived values: estimate modules/kWp; size roof length to hit a target
      const w = +base.model.watt || 650, mods0 = srcStats && srcStats.modules ? srcStats.modules * (srcStats.kwp ? 1 : 1) : 0;
      if (tk) { const need = Math.ceil(tk * 1000 / w); if (mods0 && base.model.L) { const L = Math.min(2000, Math.max(50, base.model.L * need / mods0)); base.model.L = Math.round(L * 2) / 2; notes.push(`Target ${X.fmt(tk)} kWp → ${X.fmt(need)} × ${w} W modules; building length scaled to ${base.model.L} ft (estimate, the 3D view recalculates exactly).`); } else notes.push(`Target ${X.fmt(tk)} kWp → about ${X.fmt(need)} modules of ${w} W. Set the roof size in 3D design.`); base.stats = { modules: need, kwp: need * w / 1000 }; }
      else if (srcStats && srcStats.modules) { base.stats = { ...srcStats, kwp: srcStats.modules * w / 1000 }; if (w !== (before.model.watt || w)) notes.push(`Module power ${before.model.watt} → ${w} W: capacity becomes ${X.fmt(base.stats.kwp, 1)} kWp.`); }
      const issues = []; const d = base.design; if (d && d.mps * d.voc * (1 + (-d.tc / 100) * (25 - d.tmin)) > d.vmax) issues.push('String voltage would exceed the inverter limit.');
      if (base.model.tilt > 30) issues.push('Tilt above 30°: check wind load.');
      const changes = diff(confOf(before), confOf(base));
      plan = { m, target, base, label: MODES[m][0] };
      $('#out').innerHTML = `<div class="card"><h2>${X.ic('chart')}Preview · ${MODES[m][0]}<span class="muted">${m === 'modify' || m === 'replace' ? 'changes an existing project' : 'creates a new project'} · nothing is saved yet</span></h2>
        <div class="stats">${[['Changed fields', changes.length], ['Modules (est.)', base.stats ? X.fmt(base.stats.modules) : '–'], ['Capacity (est.)', base.stats ? X.fmt(base.stats.kwp, 1) + ' kWp' : '–'], ['Quotation (est.)', X.rs(RQ.calc(base.quote, base.stats).total)]].map(([a, b]) => `<div class="stat"><b>${b}</b><span>${a}</span></div>`).join('')}</div>
        ${notes.length ? `<ul style="margin:0 0 10px;padding-left:18px">${notes.map(n => `<li>${X.esc(n)}</li>`).join('')}</ul>` : ''}
        ${ops.length ? `<p class="muted" style="margin:0 0 6px">Instructions understood: ${ops.map(o => `<code>${X.esc(o[2])}</code>`).join(' ')}</p>` : ''}
        ${unknown.length ? `<p style="color:#b7791f;margin:0 0 6px">⚠ Not understood (ignored): ${unknown.map(u => `<code>${X.esc(u)}</code>`).join(' ')}</p>` : ''}
        ${issues.map(i => `<p style="color:#c8372d;margin:0 0 6px">⚠ ${X.esc(i)}</p>`).join('')}
        ${diffTable(changes)}
        <div class="row" style="margin-top:14px"><button class="btn p" id="apply">${X.ic('plus')}Approve & apply</button><button class="btn" id="cancel">Discard</button></div>
        <p class="muted" style="font-size:12px;margin:8px 0 0">${target ? 'A backup and a project version are saved first, so this can be undone from History.' : 'A backup is saved first. Existing projects are not touched.'}</p></div>`;
      $('#cancel').onclick = () => { plan = null; $('#out').innerHTML = ''; };
      $('#apply').onclick = async () => {
        if (target && !confirm(`Apply ${plan.label} to “${target.p.name}”? Its current setup is kept as a version.`)) return;
        let dest;
        const ok = await tx('Blender: ' + plan.label, async T => {
          if (target) { const c = T.clients.find(x => x.id === target.c.id), q = c.projects.find(x => x.id === target.p.id); await snapshotVersion(q, 'Before Blender ' + plan.label, true); for (const k of [...CONF_KEYS, 'files', 'stats']) q[k] = clone(plan.base[k]); await snapshotVersion(q, 'Blender ' + plan.label, true); dest = [c.id, q.id]; }
          else { const c = T.clients.find(x => x.id === $('#ncl').value); const q = plan.base; q.id = X.uid(); q.code = c.code + '-P' + String(c.projects.length + 1).padStart(2, '0'); q.createdAt = now(); q.versions = []; await snapshotVersion(q, 'Created by Blender (' + plan.label + ')', true); c.projects.push(q); dest = [c.id, q.id]; }
        }, { backup: true, target: target ? target.p.name : plan.base.name });
        if (ok) location.hash = `#/c/${dest[0]}/${dest[1]}`;
      };
    };
  }

  // ---------- client registry extras ----------
  function clientHistory(cl) {
    const L = X.DB.log.filter(l => l.target === cl.name || cl.projects.some(p => p.name === l.target)).slice(0, 12);
    return `<div class="card"><h2>${X.ic('chart')}Client record</h2><div class="stats">${[['Client ID', cl.code], ['Registered', new Date(cl.createdAt).toLocaleDateString('en-PK')], ['Projects', cl.projects.length], ['Files', cl.projects.reduce((a, p) => a + p.files.length, 0)]].map(([a, b]) => `<div class="stat"><b>${X.esc(b)}</b><span>${a}</span></div>`).join('')}</div>
      <table><tbody>${L.map(l => `<tr><td class="muted">${ago(l.t)}</td><td>${X.esc(l.u)}</td><td>${X.esc(l.action)}: ${X.esc(l.target)}</td></tr>`).join('') || '<tr><td class="muted">No recorded activity yet.</td></tr>'}</tbody></table></div>`;
  }


  // ---------- site traffic (Cloudflare Web Analytics via the stats Worker) ----------
  const SRC = [['Search', /(^|\.)(google|bing|duckduckgo|yahoo|yandex|baidu|ecosia|brave)\./i, '#15909a'], ['Social', /(facebook|fb\.|instagram|t\.co$|x\.com|twitter|linkedin|lnkd|youtube|tiktok|pinterest|reddit|whatsapp|wa\.me|snapchat|threads)/i, '#3b7dc4'], ['AI assistants', /(chatgpt|openai|perplexity|claude\.ai|gemini|copilot)/i, '#7b5cc4'], ['Internal', /risesolution\.pk$/i, '#8a96a1']];
  const srcGroup = h => { if (!h) return ['Direct', '#0b3b2e']; for (const [n, re, c] of SRC) if (re.test(h)) return [n, c]; return ['Referral', '#b7791f']; };
  async function trafficView(main, range) {
    const days = [7, 30, 90].includes(+range) ? +range : 30, cfg = X.DB.analytics || {};
    X.chrome('Site traffic', 'Website viewership · risesolution.pk', 'traffic', `<div class="seg">${[7, 30, 90].map(d => `<a class="btn s ${d === days ? 'p' : ''}" href="#/traffic/${d}">${d} days</a>`).join('')}</div>`);
    const setup = X.isAdmin() ? `<div class="card"><h2>${X.ic('web')}Connection</h2><p class="muted" style="margin:0 0 10px">Visitor data comes from Cloudflare Web Analytics (installed on every public page, cookie-free). The admin panel reads it through a small Cloudflare Worker.</p>
      <div class="grid"><div><label>Stats Worker URL</label><input id="aurl" value="${X.esc(cfg.url || '')}" placeholder="https://rise-stats.<name>.workers.dev"></div><div><label>Panel key</label><input id="akey" type="password" placeholder="${cfg.key ? '•••••••• saved' : 'PANEL_KEY from the Worker'}"></div></div>
      <div class="row" style="margin-top:12px"><button class="btn p s" id="asave">Save</button><a class="btn s" href="https://dash.cloudflare.com/0908d75eb868019da4d902fca2f928ba/web-analytics/overview?siteTag~in=482dfe4916324e2c8f18dd09b2f02b34" target="_blank" rel="noopener">${X.ic('web')}Open full Cloudflare report</a></div></div>` : '';
    if (!cfg.url || !cfg.key) { main.innerHTML = `<div class="card"><h2>${X.ic('chart')}Waiting for connection</h2><p class="muted" style="margin:0">Tracking is live on the website and collecting data. ${X.isAdmin() ? 'Add the stats Worker below to show it here.' : 'An admin needs to connect the stats Worker.'}</p></div>${setup}`; bindSetup(); return; }
    main.innerHTML = '<div class="card"><p class="muted" style="margin:0">Loading traffic…</p></div>' + setup; bindSetup();
    let D; try { const r = await fetch(cfg.url.replace(/\/$/, '') + '/?days=' + days, { headers: { 'X-Panel-Key': cfg.key } }); D = await r.json(); if (!r.ok || D.error) throw new Error(D.error || r.status); }
    catch (e) { main.innerHTML = `<div class="card"><h2>${X.ic('chart')}Could not load traffic</h2><p style="color:#c8372d;margin:0">${X.esc(e.message)}</p></div>` + setup; bindSetup(); return; }
    const byDay = Object.fromEntries(D.days.map(x => [x.key, x])), dates = Array.from({ length: days }, (_, i) => new Date(Date.now() - (days - 1 - i) * 864e5).toISOString().slice(0, 10));
    const vis = dates.map(d => byDay[d] ? byDay[d].visits : 0), pv = dates.map(d => byDay[d] ? byDay[d].views : 0);
    const tv = vis.reduce((a, b) => a + b, 0), tp = pv.reduce((a, b) => a + b, 0), half = Math.floor(days / 2), prev = vis.slice(0, half).reduce((a, b) => a + b, 0), cur = vis.slice(-half).reduce((a, b) => a + b, 0);
    const groups = {}; for (const r of D.refs) { const [g, c] = srcGroup(r.key); (groups[g] = groups[g] || { visits: 0, c, hosts: [] }).visits += r.visits; groups[g].hosts.push(r); }
    const G = Object.entries(groups).filter(([g]) => g !== 'Internal').sort((a, b) => b[1].visits - a[1].visits), gt = G.reduce((a, [, x]) => a + x.visits, 0) || 1;
    const blogV = D.pages.filter(p => p.key.startsWith('/blog/')).reduce((a, p) => a + p.views, 0);
    const mx = Math.max(1, ...vis), bar = (rows, total, lab) => rows.map(r => `<tr><td style="max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${X.esc(r.key)}">${lab(r)}</td><td class="n">${X.fmt(r.visits ?? r.views)}</td><td style="width:40%"><i style="display:block;height:8px;border-radius:4px;background:#15909a;width:${Math.max(2, (r.visits ?? r.views) / total * 100)}%"></i></td></tr>`).join('');
    main.innerHTML = `<div class="kpis">${X.kpi('users', X.fmt(tv), 'Visits')}${X.kpi('file', X.fmt(tp), 'Page views')}${X.kpi('chart', tv ? (tp / tv).toFixed(1) : '–', 'Pages per visit')}${X.kpi('sun', prev ? ((cur - prev) / prev * 100 >= 0 ? '+' : '') + Math.round((cur - prev) / prev * 100) + '%' : '–', 'Trend vs previous half')}${X.kpi('leaf', X.fmt(blogV), 'Solar guide views')}${X.kpi('web', G[0] ? G[0][0] : '–', 'Top traffic source')}</div>
      <div class="card"><h2>${X.ic('chart')}Visits per day<span class="muted">${D.from} → ${D.to}</span></h2>
        <div style="display:flex;align-items:flex-end;gap:${days > 40 ? 1 : 3}px;height:160px">${vis.map((v, i) => `<i title="${dates[i]}: ${v} visits, ${pv[i]} views" style="flex:1;display:block;height:${Math.max(2, v / mx * 150)}px;background:#15909a;border-radius:3px 3px 0 0"></i>`).join('')}</div>
        <div style="display:flex;justify-content:space-between" class="muted"><span>${dates[0]}</span><span>${dates[dates.length - 1]}</span></div></div>
      <div class="cols"><div class="card"><h2>${X.ic('web')}Traffic sources<span class="muted">what drives visits</span></h2>
        <div style="display:flex;height:14px;border-radius:7px;overflow:hidden;margin-bottom:12px;gap:2px">${G.map(([g, x]) => `<i title="${g}: ${x.visits}" style="flex:${x.visits};background:${x.c}"></i>`).join('')}</div>
        <table><tbody>${G.map(([g, x]) => `<tr><td><span class="pill" style="--pc:${x.c}">${g}</span></td><td class="n"><b>${X.fmt(x.visits)}</b></td><td class="n muted">${Math.round(x.visits / gt * 100)}%</td><td class="muted">${g === 'Direct' ? 'typed URL, bookmarks, WhatsApp/apps' : x.hosts.slice(0, 3).map(h => X.esc(h.key)).join(', ')}</td></tr>`).join('') || '<tr><td class="muted">No visits yet.</td></tr>'}</tbody></table></div>
      <div class="card"><h2>${X.ic('file')}Top referring sites</h2><table><tbody>${bar(D.refs.filter(r => r.key && !/risesolution\.pk$/.test(r.key)).slice(0, 10), Math.max(1, ...D.refs.map(r => r.visits)), r => X.esc(r.key)) || '<tr><td class="muted">None yet.</td></tr>'}</tbody></table></div></div>
      <div class="cols" style="margin-top:18px"><div class="card"><h2>${X.ic('panel')}Top pages</h2><table><tbody>${bar(D.pages.slice(0, 12).map(p => ({ ...p, visits: undefined })), Math.max(1, ...D.pages.map(p => p.views)), r => `<a href="https://risesolution.pk${X.esc(r.key)}" target="_blank" rel="noopener">${X.esc(r.key === '/' ? 'Homepage' : r.key.replace(/^\/blog\//, 'Guide: ').replace(/\/$/, ''))}</a>`)}</tbody></table></div>
      <div class="card"><h2>${X.ic('users')}Visitors</h2><h3 style="font-size:13px;margin:0 0 6px">Countries</h3><table><tbody>${bar(D.countries.slice(0, 8), Math.max(1, ...D.countries.map(r => r.visits)), r => X.esc(r.key || 'Unknown'))}</tbody></table>
        <h3 style="font-size:13px;margin:14px 0 6px">Devices</h3><table><tbody>${bar(D.devices, Math.max(1, ...D.devices.map(r => r.visits)), r => X.esc(r.key || 'Other'))}</tbody></table></div></div>` + setup;
    bindSetup();
    function bindSetup() { const b = document.getElementById('asave'); if (b) b.onclick = async () => { await tx('Updated analytics connection', T => { T.analytics = { url: document.getElementById('aurl').value.trim(), key: document.getElementById('akey').value.trim() || cfg.key || '' }; }); X.route(); }; }
  }

  async function init(ctx) { X = ctx; await Cloud.load(); }
  return { init, trafficView, migrate, validate, log, tx, changed, historyTab, trashClient, trashProject, fileInUse, projectActions, bindProjectActions, projectsView, newProjectDialog, libraryView, historyView, backupsView, activityView, blenderView, clientHistory, syncDown, backupNow, Cloud };
})();
