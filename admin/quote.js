// Quotation: data model, calculations, editor and printable document.
const RQ = (() => {
  const pk = n => 'Rs ' + Math.round(n || 0).toLocaleString('en-PK');
  const num = (n, d = 0) => (+n || 0).toLocaleString('en-PK', { maximumFractionDigits: d, minimumFractionDigits: d });
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const AUTO = { modules: 'Module count', kwp: 'System kWp', watts: 'System watts', inverters: 'Inverter count' };

  function defaults(clientName) {
    const d = new Date();
    return {
      no: `RISE-Q-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`,
      date: d.toISOString().slice(0, 10), validDays: 15,
      to: clientName || '', attn: '', subject: 'Supply & installation of on-grid solar PV system',
      systemType: 'On-Grid (Net Metering)', invKw: 100, dcac: 1.2,
      tariff: 45, yieldKwhKwp: 1450, gstPct: 18, discount: 0,
      items: [
        { d: 'Solar PV modules', s: 'N-type bifacial, Tier-1 (wattage from 3D model)', u: 'Nos', q: 'auto:modules', r: 15500 },
        { d: 'On-grid inverter', s: '100 kW three-phase, Tier-1', u: 'Nos', q: 'auto:inverters', r: 1250000 },
        { d: 'Elevated steel-girder mounting structure', s: 'Over shell roof: 4" dia steel pipe posts, base plates, girders, hot-dip galvanised', u: 'Watt', q: 'auto:watts', r: 16 },
        { d: 'DC cabling & protection', s: '6 mm² PV cable, MC4, DC combiner boxes, SPD', u: 'kWp', q: 'auto:kwp', r: 4500 },
        { d: 'AC cabling & ACDB', s: 'Armoured copper cable, breakers, AC SPD, synchronisation panel', u: 'Lot', q: 1, r: 1200000 },
        { d: 'Earthing & lightning protection', s: 'Chemical earthing pits, lightning arrestor', u: 'Lot', q: 1, r: 450000 },
        { d: 'Remote monitoring', s: 'Wi-Fi / 4G data logger with app access', u: 'Lot', q: 1, r: 60000 },
        { d: 'Net metering & approvals', s: 'Documentation, DISCO / NEPRA application, bidirectional meter', u: 'Lot', q: 1, r: 400000 },
        { d: 'Installation, testing & commissioning', s: 'Skilled installation team, testing, handover', u: 'Watt', q: 'auto:watts', r: 6 },
        { d: 'Transportation & lifting', s: 'Delivery to site, crane for roof lifting', u: 'Lot', q: 1, r: 350000 }
      ],
      payment: '60% advance with purchase order\n30% on delivery of material to site\n10% after testing & commissioning',
      warranty: 'PV modules: 12-year product, 30-year linear performance\nInverter: 10 years (manufacturer)\nStructure: 10 years against manufacturing defects\nWorkmanship: 2 years',
      notes: 'Prices are based on current exchange rates and may change if the PKR/USD rate moves by more than 3% before order confirmation.\nCivil work, roof repairs and any utility upgrade fees are not included unless listed.'
    };
  }

  function sys(Q, st) {
    const modules = st ? st.modules : 0, kwp = st ? st.kwp : 0;
    const inverters = Q.invKw > 0 ? Math.ceil(kwp / (Q.dcac || 1) / Q.invKw) : 0;
    return { modules, kwp, watts: kwp * 1000, inverters };
  }
  function qtyOf(it, S) { return typeof it.q === 'string' && it.q.startsWith('auto:') ? S[it.q.slice(5)] || 0 : +it.q || 0; }

  function calc(Q, st) {
    const S = sys(Q, st);
    const lines = Q.items.map(it => { const qty = qtyOf(it, S); return { ...it, qty, amt: qty * (+it.r || 0) }; });
    const sub = lines.reduce((a, l) => a + l.amt, 0), disc = +Q.discount || 0, taxable = sub - disc;
    const gst = taxable * (+Q.gstPct || 0) / 100, total = taxable + gst;
    const gen = S.kwp * (+Q.yieldKwhKwp || 0), save = gen * (+Q.tariff || 0);
    return { S, lines, sub, disc, gst, total, gen, save, payback: save > 0 ? total / save : 0, perW: S.watts ? total / S.watts : 0, co2: gen * 0.45 / 1000 };
  }

  function editor(el, Q, getStats, onSave) {
    const f = (k, lab, type = 'text', step) => `<div><label>${lab}</label><input data-k="${k}" type="${type}" ${step ? `step="${step}"` : ''} value="${esc(Q[k])}"></div>`;
    const ta = (k, lab) => `<div style="grid-column:1/-1"><label>${lab}</label><textarea data-k="${k}" rows="4">${esc(Q[k])}</textarea></div>`;
    el.innerHTML = `
      <div class="card noprint"><h2>Quotation details</h2>
        <div class="grid">${f('no', 'Quotation no.')}${f('date', 'Date', 'date')}${f('validDays', 'Valid for (days)', 'number')}${f('to', 'Client')}${f('attn', 'Attention')}${f('subject', 'Subject')}${f('systemType', 'System type')}</div>
      </div>
      <div class="card noprint"><h2>System & financial inputs</h2>
        <p class="muted" style="margin-top:-6px">Module count and kWp come live from the 3D model. Change the model and these update.</p>
        <div class="stats" id="qsys"></div>
        <div class="grid">${f('invKw', 'Inverter size (kW)', 'number', '1')}${f('dcac', 'DC/AC ratio', 'number', '0.05')}${f('tariff', 'Grid tariff (Rs/kWh)', 'number', '0.5')}${f('yieldKwhKwp', 'Yield (kWh/kWp/yr)', 'number', '10')}${f('gstPct', 'GST / sales tax %', 'number', '0.5')}${f('discount', 'Discount (Rs)', 'number', '1000')}</div>
      </div>
      <div class="card noprint"><h2>Line items</h2>
        <div style="overflow-x:auto"><table class="qt"><thead><tr><th>Item</th><th>Specification</th><th style="width:80px">Unit</th><th style="width:170px">Qty</th><th style="width:130px" class="n">Rate (Rs)</th><th class="n" style="width:140px">Amount</th><th></th></tr></thead><tbody id="qi"></tbody></table></div>
        <button class="btn s" id="qadd" style="margin-top:8px">+ Add line</button>
      </div>
      <div class="card noprint"><h2>Terms</h2><div class="grid">${ta('payment', 'Payment terms (one per line)')}${ta('warranty', 'Warranty (one per line)')}${ta('notes', 'Notes / exclusions (one per line)')}</div></div>
      <div class="row noprint" style="margin-bottom:12px"><button class="btn p" id="qprint">Print / save as PDF</button><span class="muted">Preview below is exactly what prints.</span></div>
      <div class="card printme" id="qdoc"></div>`;

    const items = el.querySelector('#qi');
    function rowsHtml() {
      const S = sys(Q, getStats());
      items.innerHTML = Q.items.map((it, i) => {
        const auto = typeof it.q === 'string' && it.q.startsWith('auto:') ? it.q.slice(5) : '';
        return `<tr data-i="${i}">
          <td><input data-f="d" value="${esc(it.d)}"></td><td><input data-f="s" value="${esc(it.s)}"></td><td><input data-f="u" value="${esc(it.u)}"></td>
          <td><div class="row" style="flex-wrap:nowrap;gap:4px"><select data-f="auto" style="width:92px">${['', ...Object.keys(AUTO)].map(k => `<option value="${k}" ${k === auto ? 'selected' : ''}>${k ? AUTO[k] : 'Manual'}</option>`).join('')}</select>
            <input data-f="q" type="number" step="any" value="${auto ? +(S[auto] || 0).toFixed(2) : esc(it.q)}" ${auto ? 'disabled' : ''}></div></td>
          <td><input data-f="r" type="number" step="any" value="${esc(it.r)}" style="text-align:right"></td>
          <td class="n" data-amt></td><td><button class="btn s d" data-del title="Remove line">✕</button></td></tr>`;
      }).join('');
    }
    function refresh() {
      const c = calc(Q, getStats());
      el.querySelector('#qsys').innerHTML = [['Modules', num(c.S.modules)], ['System size', num(c.S.kwp, 2) + ' kWp'], ['Inverters', `${c.S.inverters} × ${Q.invKw} kW`], ['Total', pk(c.total)], ['Per watt', 'Rs ' + num(c.perW, 1)], ['Payback', num(c.payback, 1) + ' yrs']].map(([a, b]) => `<div class="stat"><b>${b}</b><span>${a}</span></div>`).join('');
      items.querySelectorAll('tr').forEach((tr, i) => { tr.querySelector('[data-amt]').textContent = num(c.lines[i].amt); const a = c.lines[i]; if (typeof a.q === 'string') tr.querySelector('[data-f=q]').value = +a.qty.toFixed(2); });
      el.querySelector('#qdoc').innerHTML = doc(Q, c);
    }
    el.addEventListener('input', e => {
      const k = e.target.dataset.k, tr = e.target.closest('tr[data-i]');
      if (k) Q[k] = e.target.type === 'number' ? +e.target.value : e.target.value;
      else if (tr) {
        const it = Q.items[+tr.dataset.i], fld = e.target.dataset.f;
        if (fld === 'auto') { it.q = e.target.value ? 'auto:' + e.target.value : 1; rowsHtml(); }
        else if (fld) it[fld] = e.target.type === 'number' ? +e.target.value : e.target.value;
      } else return;
      refresh(); onSave();
    });
    el.addEventListener('click', e => {
      if (e.target.id === 'qadd') { Q.items.push({ d: 'New item', s: '', u: 'Lot', q: 1, r: 0 }); rowsHtml(); refresh(); onSave(); }
      if (e.target.matches('[data-del]')) { Q.items.splice(+e.target.closest('tr').dataset.i, 1); rowsHtml(); refresh(); onSave(); }
      if (e.target.id === 'qprint') window.print();
    });
    rowsHtml(); refresh();
    return { refresh: () => { rowsHtml(); refresh(); } };
  }

  function doc(Q, c) {
    const valid = new Date(Q.date); valid.setDate(valid.getDate() + (+Q.validDays || 0));
    const list = s => '<ul>' + String(s || '').split('\n').filter(x => x.trim()).map(x => `<li>${esc(x)}</li>`).join('') + '</ul>';
    return `<div class="qdoc">
      <div class="qh"><div><img src="../assets/logo.png" alt="RISE Energy"><div><b>RISE Energy – Solar Solutions</b><br><span class="muted">Wapda Town Phase 1, Lahore · +92 323 6487214 · risesolution.pk</span></div></div>
        <div style="text-align:right"><h2 style="margin:0;color:var(--f)">QUOTATION</h2><div>No. <b>${esc(Q.no)}</b></div><div>Date: ${esc(Q.date)}</div><div class="muted">Valid until ${valid.toISOString().slice(0, 10)}</div></div></div>
      <p><b>To:</b> ${esc(Q.to)}${Q.attn ? `<br><b>Attn:</b> ${esc(Q.attn)}` : ''}<br><b>Subject:</b> ${esc(Q.subject)}</p>
      <h3>System summary</h3>
      <table><tbody>
        <tr><td>System type</td><td><b>${esc(Q.systemType)}</b></td><td>System size</td><td><b>${num(c.S.kwp, 2)} kWp</b></td></tr>
        <tr><td>PV modules</td><td><b>${num(c.S.modules)}</b></td><td>Inverters</td><td><b>${c.S.inverters} × ${esc(Q.invKw)} kW</b></td></tr>
        <tr><td>Est. annual generation</td><td><b>${num(c.gen)} kWh</b></td><td>Est. annual savings</td><td><b>${pk(c.save)}</b></td></tr>
        <tr><td>Simple payback</td><td><b>${num(c.payback, 1)} years</b></td><td>CO₂ avoided / yr</td><td><b>${num(c.co2, 1)} t</b></td></tr>
      </tbody></table>
      <h3>Bill of quantities</h3>
      <table><thead><tr><th>#</th><th>Description</th><th>Unit</th><th class="n">Qty</th><th class="n">Rate</th><th class="n">Amount (Rs)</th></tr></thead><tbody>
        ${c.lines.map((l, i) => `<tr><td>${i + 1}</td><td><b>${esc(l.d)}</b>${l.s ? `<br><span class="muted">${esc(l.s)}</span>` : ''}</td><td>${esc(l.u)}</td><td class="n">${num(l.qty, 2)}</td><td class="n">${num(l.r, 2)}</td><td class="n">${num(l.amt)}</td></tr>`).join('')}
        <tr class="tot"><td colspan="5" class="n">Subtotal</td><td class="n">${num(c.sub)}</td></tr>
        ${c.disc ? `<tr class="tot"><td colspan="5" class="n">Discount</td><td class="n">−${num(c.disc)}</td></tr>` : ''}
        ${Q.gstPct ? `<tr class="tot"><td colspan="5" class="n">GST / sales tax @ ${num(Q.gstPct, 1)}%</td><td class="n">${num(c.gst)}</td></tr>` : ''}
        <tr class="gt"><td colspan="5" class="n">Grand total</td><td class="n">${pk(c.total)}</td></tr>
      </tbody></table>
      <p class="muted">Rs ${num(c.perW, 1)} per watt. Generation uses ${num(Q.yieldKwhKwp)} kWh/kWp/yr; savings use Rs ${num(Q.tariff, 1)}/kWh. Actual results depend on weather, shading and tariff changes.</p>
      <h3>Payment terms</h3>${list(Q.payment)}
      <h3>Warranty</h3>${list(Q.warranty)}
      <h3>Notes</h3>${list(Q.notes)}
      <div style="display:flex;justify-content:space-between;margin-top:48px"><div>______________________<br>For RISE Energy</div><div>______________________<br>Client acceptance</div></div>
    </div>`;
  }
  return { defaults, calc, editor };
})();
