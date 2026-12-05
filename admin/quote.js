// Quotation maker in RISE's own format (Particular | Rate | Qty | Amount),
// with quantities that follow the 3D model.
const RQ = (() => {
  const num = (n, d = 0) => (+n || 0).toLocaleString('en-PK', { maximumFractionDigits: d, minimumFractionDigits: d });
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const lines = s => String(s || '').split('\n').map(x => x.trim()).filter(Boolean);
  const AUTO = { modules: 'Modules', kwp: 'kWp', watts: 'Watts', inverters: 'Inverters' };
  const fmtDate = iso => { const d = new Date(iso); return isNaN(d) ? iso : `${d.getDate()}-${d.toLocaleString('en-GB', { month: 'short' })}-${String(d.getFullYear()).slice(2)}`; };

  function defaults(clientName) {
    return {
      date: new Date().toISOString().slice(0, 10),
      attn: clientName || '', title: '', systemType: 'On-Grid', invKw: 100, dcac: 1.2,
      items: [
        { c: 'Inverter', d: 'Huawei 100kW On-Grid Inverter, IP66, built-in Wi-Fi and app for monitoring, 10 year warranty', u: '', q: 'auto:inverters', x: 1, r: 1250000 },
        { c: 'Solar panel', d: '650W BC Technology Bifacial Module', u: '', q: 'auto:modules', x: 1, r: 25188 },
        { c: 'Structure', d: 'Elevated steel-girder structure over shell roof: 4" dia steel pipe posts, base plates, girders', u: '', q: 'auto:modules', x: 1, r: 14500 },
        { c: 'DC Cable', d: 'Copper 6mm, Fire/Water Proof, Double insulation', u: '/coil', q: 'auto:modules', x: 0.1, r: 18500 },
        { c: 'Protection box', d: 'AC/DC Breakers, DC fuse, SPD', u: '', q: 'auto:inverters', x: 1, r: 185000 },
        { c: 'Accessories', d: 'Duct, MC4, Rawal Bolt & etc.', u: '', q: 'auto:modules', x: 1, r: 410 },
        { c: 'AC Cable', d: '4 core armoured copper (inverter to LT panel)', u: '/m', q: 300, x: 1, r: 4200 },
        { c: 'Installation & Commissioning', d: '', u: '/kW', q: 'auto:kwp', x: 1, r: 3500 }
      ],
      extras: [
        { c: 'Transportation', d: 'Ex our Site', r: '', note: 'On Client End' },
        { c: 'Earthing', d: 'Ac/Dc Earthing as per NEPRA Standard', r: 48000, note: 'Optional' }
      ],
      notes: 'All freight charges to be paid by client\nAll prices are exclusive of Govt. taxes, taxes to be paid by Client if applicable.\n100% Advance payment\nAll product warranty valid according to manufacturer company policy\n1 year free after sales service\nNo warranty will be entertained in case of Fire, water, lighting & Natural disaster.',
      signTitle: 'Director Sales', signName: 'Hafiz Qasim Saeed', signCo: 'Rise Solar Solution',
      savings: false, tariff: 45, yieldKwhKwp: 1450
    };
  }
  // Older saved quotes: fill in fields added later.
  function upgrade(Q) {
    const D = defaults(Q.to || Q.attn);
    if (!Q.extras) { Object.keys(D).forEach(k => { if (!(k in Q) || ['items', 'notes'].includes(k)) Q[k] = D[k]; }); Q.attn = Q.attn || Q.to || ''; }
    return Q;
  }

  function sys(Q, st) {
    const modules = st ? st.modules : 0, kwp = st ? st.kwp : 0;
    return { modules, kwp, watts: kwp * 1000, inverters: Q.invKw > 0 ? Math.ceil(kwp / (Q.dcac || 1) / Q.invKw) : 0 };
  }
  const autoKey = it => typeof it.q === 'string' && it.q.startsWith('auto:') ? it.q.slice(5) : '';
  function qtyOf(it, S) {
    const k = autoKey(it); if (!k) return +it.q || 0;
    const v = (S[k] || 0) * (+it.x || 1);
    return k === 'kwp' && (+it.x || 1) === 1 ? +v.toFixed(2) : Math.ceil(v - 1e-9);
  }
  function calc(Q, st) {
    upgrade(Q);
    const S = sys(Q, st);
    const L = Q.items.map(it => { const qty = qtyOf(it, S); return { ...it, qty, amt: qty * (+it.r || 0) }; });
    const total = L.reduce((a, l) => a + l.amt, 0);
    const gen = S.kwp * (+Q.yieldKwhKwp || 0), save = gen * (+Q.tariff || 0);
    return { S, lines: L, total, gen, save, payback: save > 0 ? total / save : 0, perW: S.watts ? total / S.watts : 0 };
  }
  const titleOf = (Q, c) => Q.title || `Installation of ${num(c.S.kwp, c.S.kwp < 100 ? 1 : 0)}Kw ${Q.systemType} System`;

  function editor(el, Q, getStats, onSave) {
    upgrade(Q);
    const f = (k, lab, type = 'text', step) => `<div><label>${lab}</label><input data-k="${k}" type="${type}" ${step ? `step="${step}"` : ''} value="${esc(Q[k])}"></div>`;
    el.innerHTML = `
      <div class="card noprint"><h2>Quotation</h2>
        <div class="grid">${f('date', 'Dated', 'date')}${f('attn', 'Attention: Quotation for')}
          <div><label>System type</label><select data-k="systemType">${['On-Grid', 'Hybrid', 'Off-Grid'].map(x => `<option ${x === Q.systemType ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
          ${f('title', 'Heading (blank = automatic)')}${f('invKw', 'Inverter size (kW)', 'number', '1')}${f('dcac', 'DC/AC ratio', 'number', '0.05')}</div>
        <div class="stats" id="qsys" style="margin-top:12px"></div>
        <p class="muted" style="margin:0">Quantities marked Auto follow the 3D model. Auto qty = model value × multiplier, rounded up.</p>
      </div>
      <div class="card noprint"><h2>Particulars</h2>
        <div style="overflow-x:auto"><table class="qt"><thead><tr><th style="width:130px">Item</th><th>Description</th><th style="width:110px" class="n">Rate</th><th style="width:70px">Rate unit</th><th style="width:220px">Qty</th><th class="n" style="width:120px">Amount</th><th></th></tr></thead><tbody id="qi"></tbody></table></div>
        <button class="btn s" data-act="add" style="margin-top:8px">+ Add line</button>
      </div>
      <div class="card noprint"><h2>Below the total</h2>
        <table class="qt"><thead><tr><th style="width:130px">Item</th><th>Description</th><th style="width:110px">Rate</th><th style="width:160px">Remark</th><th></th></tr></thead><tbody id="qe"></tbody></table>
        <button class="btn s" data-act="addx" style="margin-top:8px">+ Add row</button>
      </div>
      <div class="card noprint"><h2>Notes & signature</h2>
        <div class="grid"><div style="grid-column:1/-1"><label>Notes (one per line)</label><textarea data-k="notes" rows="6">${esc(Q.notes)}</textarea></div>
        ${f('signTitle', 'Signatory title')}${f('signName', 'Signatory name')}${f('signCo', 'Company line')}</div>
        <label class="chk" style="margin-top:10px"><input type="checkbox" data-k="savings" ${Q.savings ? 'checked' : ''}>Show estimated generation & payback</label>
        <div class="grid" id="savf" style="margin-top:6px">${f('tariff', 'Tariff (Rs/kWh)', 'number', '0.5')}${f('yieldKwhKwp', 'Yield (kWh/kWp/yr)', 'number', '10')}</div>
      </div>
      <div class="row noprint" style="margin-bottom:12px"><button class="btn p" data-act="print">Print / save as PDF</button><span class="muted">The preview below is what prints.</span></div>
      <div class="card printme" id="qdoc"></div>`;

    const tb = el.querySelector('#qi'), te = el.querySelector('#qe');
    function rowsHtml() {
      tb.innerHTML = Q.items.map((it, i) => {
        const a = autoKey(it);
        return `<tr data-i="${i}"><td><input data-f="c" value="${esc(it.c)}"></td><td><input data-f="d" value="${esc(it.d)}"></td>
          <td><input data-f="r" type="number" step="any" value="${esc(it.r)}" style="text-align:right"></td><td><input data-f="u" value="${esc(it.u)}" placeholder="/coil"></td>
          <td><div class="row" style="flex-wrap:nowrap;gap:4px"><select data-f="auto" style="width:96px" title="Quantity source">${['', ...Object.keys(AUTO)].map(k => `<option value="${k}" ${k === a ? 'selected' : ''}>${k ? 'Auto: ' + AUTO[k] : 'Manual'}</option>`).join('')}</select>
            ${a ? `<input data-f="x" type="number" step="any" value="${esc(it.x ?? 1)}" title="Multiplier" style="width:60px"><span class="muted" data-qv style="white-space:nowrap"></span>` : `<input data-f="q" type="number" step="any" value="${esc(it.q)}">`}</div></td>
          <td class="n" data-amt></td><td><button class="btn s d" data-act="del" title="Remove line">✕</button></td></tr>`;
      }).join('');
      te.innerHTML = Q.extras.map((x, i) => `<tr data-x="${i}"><td><input data-f="c" value="${esc(x.c)}"></td><td><input data-f="d" value="${esc(x.d)}"></td><td><input data-f="r" value="${esc(x.r)}"></td><td><input data-f="note" value="${esc(x.note)}"></td><td><button class="btn s d" data-act="delx" title="Remove row">✕</button></td></tr>`).join('');
    }
    function refresh() {
      const c = calc(Q, getStats());
      el.querySelector('#qsys').innerHTML = [['Modules', num(c.S.modules)], ['System size', num(c.S.kwp, 2) + ' kWp'], ['Inverters', `${c.S.inverters} × ${Q.invKw} kW`], ['Total', num(c.total) + '/-'], ['Per watt', 'Rs ' + num(c.perW, 1)]].map(([a, b]) => `<div class="stat"><b>${b}</b><span>${a}</span></div>`).join('');
      tb.querySelectorAll('tr').forEach((tr, i) => { tr.querySelector('[data-amt]').textContent = num(c.lines[i].amt); const qv = tr.querySelector('[data-qv]'); if (qv) qv.textContent = '= ' + num(c.lines[i].qty, 2); });
      el.querySelector('#savf').style.display = Q.savings ? '' : 'none';
      el.querySelector('#qdoc').innerHTML = doc(Q, c);
    }
    el.addEventListener('input', e => {
      const t = e.target, k = t.dataset.k, tr = t.closest('tr[data-i]'), tx = t.closest('tr[data-x]'), fl = t.dataset.f;
      if (k) Q[k] = t.type === 'checkbox' ? t.checked : t.type === 'number' ? +t.value : t.value;
      else if (tr && fl) {
        const it = Q.items[+tr.dataset.i];
        if (fl === 'auto') { it.q = t.value ? 'auto:' + t.value : 1; it.x = it.x || 1; rowsHtml(); }
        else it[fl] = t.type === 'number' ? +t.value : t.value;
      } else if (tx && fl) Q.extras[+tx.dataset.x][fl] = t.value;
      else return;
      refresh(); onSave();
    });
    el.addEventListener('click', e => {
      const a = e.target.dataset.act; if (!a) return;
      if (a === 'print') return window.print();
      if (a === 'add') Q.items.push({ c: 'New item', d: '', u: '', q: 1, x: 1, r: 0 });
      if (a === 'del') Q.items.splice(+e.target.closest('tr').dataset.i, 1);
      if (a === 'addx') Q.extras.push({ c: 'Item', d: '', r: '', note: '' });
      if (a === 'delx') Q.extras.splice(+e.target.closest('tr').dataset.x, 1);
      rowsHtml(); refresh(); onSave();
    });
    rowsHtml(); refresh();
  }

  // ---------- printable document ----------
  const logo = '../assets/logo.png';
  function quotePage(Q, c) {
    const rate = l => num(l.r) + esc(l.u || '');
    const qty = l => l.qty < 10 && Number.isInteger(l.qty) ? String(l.qty).padStart(2, '0') : num(l.qty, Number.isInteger(l.qty) ? 0 : 2);
    return `<div class="qp">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:16px">
        <div style="display:flex;align-items:center;gap:12px"><img src="${logo}" alt="" style="height:56px"><div><div><div style="font-size:22px;font-weight:700">RISE Power Solutions</div><div style="color:#666;font-size:13px">Generate · Consume · Contribute</div></div></div></div>
        <div style="border:1px solid #333;padding:6px 14px;white-space:nowrap">Dated: ${esc(fmtDate(Q.date))}</div></div>
      <h3 style="text-align:center;color:#2e74b5;font-weight:400;font-size:21px;margin:28px 0 4px">Attention: Quotation for ${esc(Q.attn)}</h3>
      <h4 style="text-align:center;margin:0 0 14px;font-size:17px">${esc(titleOf(Q, c))}</h4>
      <table class="qtab"><thead><tr><th>Particular</th><th class="c">Rate</th><th class="c">Qty</th><th class="c">Amount</th></tr></thead><tbody>
        ${c.lines.map(l => `<tr><td><b>${esc(l.c)}${l.d ? ':' : ''}</b> ${esc(l.d)}</td><td class="c">${rate(l)}</td><td class="c">${qty(l)}</td><td class="c">${num(l.amt)}</td></tr>`).join('')}
        <tr><td colspan="2" style="border-right:0"></td><td class="c" style="font-size:20px;font-weight:700">Total</td><td class="c" style="font-size:20px;font-weight:700">${num(c.total)}/-</td></tr>
        ${Q.extras.map(x => `<tr class="ex"><td><b>${esc(x.c)}:</b> ${esc(x.d)}</td>${x.r !== '' && x.r != null ? `<td class="c">${isNaN(+x.r) ? esc(x.r) : num(x.r)}</td><td colspan="2" class="c">${esc(x.note)}</td>` : `<td colspan="3" class="c">${esc(x.note)}</td>`}</tr>`).join('')}
      </tbody></table>
      ${Q.savings ? `<p style="margin:12px 0 0"><b>Estimated generation:</b> ${num(c.gen)} kWh/year · <b>Estimated savings:</b> Rs ${num(c.save)}/year at Rs ${num(Q.tariff, 1)}/kWh · <b>Simple payback:</b> ${num(c.payback, 1)} years</p>` : ''}
      <div style="margin:16px 0 0 60px">Note:<ul style="margin:4px 0">${lines(Q.notes).map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>
      <div style="margin:40px 0 0 auto;width:220px">${esc(Q.signTitle)}<br><span style="font-family:'Segoe Script','Brush Script MT',cursive;color:#555">${esc(Q.signName)}</span><br>${esc(Q.signCo)}</div>
    </div>`;
  }

  function doc(Q, c) {
    const css = `<style>.qd{font:15px/1.45 Arial,Helvetica,sans-serif;color:#111}.qd .qp{background:#fff;padding:24px 36px;max-width:850px;margin:0 auto 16px}.qd .qtab{width:100%;border-collapse:collapse}.qd .qtab th,.qd .qtab td{border:1px solid #333;padding:5px 8px;vertical-align:top}.qd .qtab th{font-size:17px;color:#111;text-align:left}.qd .qtab .c{text-align:center}.qd .qtab tr.ex td{font-family:'Times New Roman',serif}@media print{.qd .qp{padding:0;max-width:none;margin:0}}</style>`;
    return css + `<div class="qd">${quotePage(Q, c)}</div>`;
  }

  return { defaults, calc, editor, upgrade };
})();
