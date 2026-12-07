/* Pamboat Tracker - offline expense & income tracker for fishing boats */
'use strict';

const STORE_KEY = 'bangka-tracker-v1';
const CATEGORIES = ['Boat', 'Net / Pokot', 'Engine', 'Tools & Gear', 'Materials', 'Repair / Maintenance', 'Other'];
const EXPENSE_PRESETS = ['Gasoline', 'Diesel', 'Oil', 'Ice', 'Food', 'Bait'];
const FUEL_WORDS = ['gas', 'diesel', 'krudo', 'crudo', 'fuel', 'gasolina'];

let state = loadState();
let currentTab = 'home';
let draft = null;          // trip being edited in the form
let installPrompt = null;  // Android "Add to Home screen" event
let capFilter = { cat: 'all', q: '' };
let tripFilter = 'all'; // 'all' | 'pending' | 'done'

/* ---------------- Storage ---------------- */

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function freshState() {
  const boat = { id: uid(), name: 'Pamboat 1', crew: [] };
  return { version: 1, boats: [boat], activeBoatId: boat.id, capital: [], trips: [] };
}

function loadState() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY));
    if (s && Array.isArray(s.boats) && s.boats.length) {
      s.capital = s.capital || [];
      s.trips = s.trips || [];
      if (s.activeBoatId !== 'all' && !s.boats.some(b => b.id === s.activeBoatId)) s.activeBoatId = s.boats[0].id;
      return s;
    }
  } catch (e) { /* ignore broken data */ }
  return freshState();
}

function saveState() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
  } catch (e) {
    alert('Could not save! Phone storage may be full.');
  }
}

/* ---------------- Helpers ---------------- */

const $ = sel => document.querySelector(sel);

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function num(v) {
  const n = parseFloat(String(v == null ? '' : v).replace(/,/g, ''));
  return isFinite(n) ? n : 0;
}

function peso(n) {
  const sign = n < 0 ? '-' : '';
  return sign + '₱' + Math.abs(n).toLocaleString('en-PH', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function fmtDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });
}

function fmtMonth(ym) {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-PH', { month: 'long', year: 'numeric' });
}

function sum(arr, fn) {
  return arr.reduce((t, x) => t + fn(x), 0);
}

function boatName(id) {
  const b = state.boats.find(b => b.id === id);
  return b ? b.name : '(deleted boat)';
}

let undoFn = null;

function toast(msg, onUndo) {
  const t = $('#toast');
  undoFn = typeof onUndo === 'function' ? onUndo : null;
  t.innerHTML = undoFn
    ? `<span>${esc(msg)}</span><button type="button" class="undo" data-action="undo">Undo</button>`
    : esc(msg);
  t.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { t.classList.add('hidden'); undoFn = null; }, undoFn ? 5000 : 2200);
}

function isAll() {
  return state.activeBoatId === 'all';
}

function defaultBoatId() {
  return isAll() ? state.boats[0].id : state.activeBoatId;
}

function boatOptions(selectedId) {
  return state.boats.map(b =>
    `<option value="${b.id}" ${b.id === selectedId ? 'selected' : ''}>${esc(b.name)}</option>`).join('');
}

/* ---------------- Calculations ---------------- */

function tripTotals(t) {
  const sales = sum(t.sales || [], s => num(s.amount));
  const expenses = sum(t.expenses || [], e => num(e.amount));
  const crew = sum(t.crewPay || [], c => num(c.amount));
  return { sales, expenses, crew, net: sales - expenses - crew };
}

function capitalTotal(c) {
  return c.total != null && c.total !== '' ? num(c.total) : num(c.qty) * num(c.unitCost);
}

function capitalQtyMeta(c) {
  const q = num(c.qty);
  const u = (c.unit || '').trim();
  const uc = num(c.unitCost);
  const qStr = q ? q.toLocaleString('en-PH', { maximumFractionDigits: 2 }) + (u ? ' ' + esc(u) : '') : '';
  if (uc > 0 && (q !== 1 || u)) return `${qStr} × ${peso(uc)}`;
  if (q && (q !== 1 || u)) return qStr;
  return '';
}

function stats(boatId) {
  const match = x => boatId === 'all' || x.boatId === boatId;
  const capital = state.capital.filter(match);
  const trips = state.trips.filter(match);

  const invested = sum(capital, capitalTotal);
  let sales = 0, expenses = 0, crew = 0, fuel = 0;
  const fish = {};
  trips.forEach(t => {
    const tt = tripTotals(t);
    sales += tt.sales; expenses += tt.expenses; crew += tt.crew;
    (t.expenses || []).forEach(e => {
      const n = String(e.name || '').toLowerCase();
      if (FUEL_WORDS.some(w => n.includes(w))) fuel += num(e.amount);
    });
    (t.sales || []).forEach(s => {
      const key = (s.fish || '').trim() || 'Unspecified';
      fish[key] = fish[key] || { amount: 0, kg: 0 };
      fish[key].amount += num(s.amount);
      fish[key].kg += num(s.kg);
    });
  });

  const recovered = sales - expenses - crew;
  const remaining = Math.max(invested - recovered, 0);
  const avg = trips.length ? recovered / trips.length : 0;
  const pct = invested > 0 ? Math.max(0, Math.min(100, (recovered / invested) * 100)) : 0;
  const tripsLeft = remaining > 0 && avg > 0 ? Math.ceil(remaining / avg) : null;
  const profit = recovered - invested;

  return { capital, trips, invested, sales, expenses, crew, fuel, recovered, remaining, avg, pct, tripsLeft, profit, fish };
}

/* ---------------- Rendering ---------------- */

function render() {
  renderBoatSelect();
  document.querySelectorAll('.tabbar button').forEach(b => {
    const active = b.dataset.tab === currentTab;
    b.classList.toggle('active', active);
    if (active) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  const view = $('#view');
  if (currentTab === 'home') view.innerHTML = homeView();
  else if (currentTab === 'capital') view.innerHTML = capitalView();
  else if (currentTab === 'trips') view.innerHTML = tripsView();
  else view.innerHTML = moreView();
}

function renderBoatSelect() {
  const sel = $('#boatSelect');
  let html = boatOptions(state.activeBoatId);
  if (state.boats.length > 1) {
    html = `<option value="all" ${isAll() ? 'selected' : ''}>All boats</option>` + html;
  }
  sel.innerHTML = html;
}

function homeView() {
  const s = stats(state.activeBoatId);
  const done = s.invested > 0 && s.recovered >= s.invested;

  if (!s.capital.length && !s.trips.length) {
    return `
      <div class="card">
        <h2><i class="ic ic-boat"></i> Welcome!</h2>
        <p>Track your boat's starting costs and see how fast your fishing trips pay them back.</p>
        <p><b>Step 1:</b> Add your <b>Capital</b> — everything you bought to start (wood, pokot, engine, tools).</p>
        <p><b>Step 2:</b> After every fishing trip, add a <b>Trip</b> — fuel and other expenses, fish sold, and crew pay.</p>
        <p><b>Step 3:</b> Watch the progress bar fill up until your capital is fully recovered!</p>
      </div>
      <div class="btn-row">
        <button class="btn" data-action="add-capital"><i class="ic ic-plus"></i> Add Capital</button>
        <button class="btn green" data-action="add-trip"><i class="ic ic-plus"></i> New Trip</button>
      </div>`;
  }

  let heroMain, heroSub;
  if (s.invested <= 0) {
    heroMain = peso(s.recovered);
    heroSub = 'Total net income. Add capital items to track recovery.';
  } else if (done) {
    heroMain = '<i class="ic ic-star"></i> Fully recovered!';
    heroSub = `Capital ${peso(s.invested)} is paid back. Profit so far: <b>${peso(s.profit)}</b>`;
  } else {
    heroMain = `${peso(Math.max(s.recovered, 0))} <span style="font-size:16px;opacity:.85">of ${peso(s.invested)}</span>`;
    heroSub = `${s.pct.toFixed(1)}% recovered · ${peso(s.remaining)} to go`;
  }

  const fishList = Object.entries(s.fish).sort((a, b) => b[1].amount - a[1].amount).slice(0, 6);
  const maxFish = fishList.length ? fishList[0][1].amount : 0;
  const recent = [...s.trips].sort(sortTrips).slice(0, 5);

  return `
    <div class="card hero ${done ? 'done' : ''}">
      <div class="label">${isAll() ? 'All boats' : esc(boatName(state.activeBoatId))} · Capital recovered</div>
      <div class="big">${heroMain}</div>
      ${s.invested > 0 ? `<div class="progress"><div style="width:${done ? 100 : s.pct}%"></div></div>` : ''}
      <div class="sub">${heroSub}</div>
      ${s.tripsLeft ? `<div class="sub" style="margin-top:6px"><i class="ic ic-clock"></i> About <b>${s.tripsLeft}</b> more trip${s.tripsLeft > 1 ? 's' : ''} at your current average</div>` : ''}
      ${!done && s.invested > 0 && s.trips.length && s.avg <= 0 ? `<div class="sub" style="margin-top:6px"><i class="ic ic-alert"></i> Trips are not earning yet (average net is ${peso(s.avg)})</div>` : ''}
    </div>

    <div class="btn-row">
      <button class="btn green" data-action="add-trip"><i class="ic ic-plus"></i> New Trip</button>
      <button class="btn light" data-action="add-capital"><i class="ic ic-plus"></i> Capital</button>
    </div>

    <div class="grid">
      <div class="stat"><div class="label">Total capital</div><div class="value">${peso(s.invested)}</div></div>
      <div class="stat"><div class="label">Fishing trips</div><div class="value">${s.trips.length}</div></div>
      <div class="stat"><div class="label">Total sales</div><div class="value pos">${peso(s.sales)}</div></div>
      <div class="stat"><div class="label">Trip expenses</div><div class="value neg">${peso(s.expenses)}</div></div>
      <div class="stat"><div class="label">Fuel (gas/diesel)</div><div class="value">${peso(s.fuel)}</div></div>
      <div class="stat"><div class="label">Crew pay</div><div class="value">${peso(s.crew)}</div></div>
      <div class="stat"><div class="label">Net income</div><div class="value ${s.recovered >= 0 ? 'pos' : 'neg'}">${peso(s.recovered)}</div></div>
      <div class="stat"><div class="label">Average net / trip</div><div class="value ${s.avg >= 0 ? 'pos' : 'neg'}">${peso(s.avg)}</div></div>
    </div>

    ${fishList.length && !(fishList.length === 1 && fishList[0][0] === 'Unspecified') ? `
      <h3>Top catch (by sales)</h3>
      <div class="card">
        ${fishList.map(([name, f]) => `
          <div class="bar-row">
            <div class="bar-name">${esc(name)}</div>
            <div class="bar-track"><div class="bar-fill" style="width:${maxFish ? (f.amount / maxFish) * 100 : 0}%"></div></div>
            <div>${peso(f.amount)}${f.kg ? ` <span class="muted small">${+f.kg.toFixed(2)}kg</span>` : ''}</div>
          </div>`).join('')}
      </div>` : ''}

    ${recent.length ? `
      <h3>Recent trips</h3>
      <div class="list">${recent.map(tripItem).join('')}</div>` : ''}

    <button type="button" class="fab" data-action="add-trip" aria-label="New fishing trip"><i class="ic ic-plus" aria-hidden="true"></i> Trip</button>
  `;
}

function sortTrips(a, b) {
  return (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0);
}

function tripStatus(t) {
  const hasSales = (t.sales || []).some(s => num(s.amount) > 0);
  const hasCrew = (t.crewPay || []).some(c => num(c.amount) > 0);
  if (hasSales && hasCrew) return { done: true, label: 'Done' };
  if (!hasSales && !hasCrew) return { done: false, label: 'Needs sales & crew' };
  if (!hasSales) return { done: false, label: 'Needs sales' };
  return { done: false, label: 'Needs crew pay' };
}

function tripItem(t) {
  const tt = tripTotals(t);
  const st = tripStatus(t);
  const fishNames = [...new Set((t.sales || []).map(s => (s.fish || '').trim()).filter(Boolean))];
  const meta = [
    isAll() ? esc(boatName(t.boatId)) : '',
    `Sales ${peso(tt.sales)}`,
    `Exp ${peso(tt.expenses + tt.crew)}`,
    fishNames.length ? esc(fishNames.slice(0, 3).join(', ')) : ''
  ].filter(Boolean).join(' · ');
  return `
    <div class="item" data-action="edit-trip" data-id="${t.id}">
      <div>
        <div class="title">
          <i class="ic ic-calendar" aria-hidden="true"></i> ${fmtDate(t.date)}
          <span class="badge ${st.done ? 'done' : 'pending'}">${st.label}</span>
        </div>
        <div class="meta">${meta}</div>
      </div>
      <div class="amount ${tt.net >= 0 ? 'pos' : 'neg'}">${tt.net >= 0 ? '+' : ''}${peso(tt.net)}</div>
    </div>`;
}

function filteredCapital(allItems) {
  const q = capFilter.q.trim().toLowerCase();
  return allItems.filter(c => {
    if (capFilter.cat !== 'all' && c.category !== capFilter.cat) return false;
    if (q) {
      const hay = `${c.name || ''} ${c.note || ''} ${c.category || ''} ${c.unit || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function capitalHeroHTML(allItems, items) {
  const filtered = capFilter.cat !== 'all' || capFilter.q.trim() !== '';
  const totalAll = sum(allItems, capitalTotal);
  const totalShown = sum(items, capitalTotal);
  const label = filtered
    ? `${capFilter.cat !== 'all' ? esc(capFilter.cat) : 'Search'} (${items.length} item${items.length !== 1 ? 's' : ''})`
    : `Total capital (${allItems.length} item${allItems.length !== 1 ? 's' : ''})`;
  return `
    <div class="label">${label}</div>
    <div class="big">${peso(totalShown)}</div>
    ${filtered ? `<div class="sub">of ${peso(totalAll)} total capital</div>` : ''}`;
}

function capitalListHTML(items) {
  if (!items.length) {
    return `
      <div class="empty"><i class="ic ic-search" aria-hidden="true"></i>
        <p>No matching items found.</p>
        <button type="button" class="btn light small" data-action="clear-cap-filter">Clear filter</button>
      </div>`;
  }
  const groups = {};
  items.forEach(c => { (groups[c.category] = groups[c.category] || []).push(c); });
  const order = [...CATEGORIES, ...Object.keys(groups).filter(k => !CATEGORIES.includes(k))];
  return order.filter(k => groups[k]).map(cat => {
    const list = groups[cat].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    return `
      <div class="list">
        <div class="group-head"><span>${esc(cat)}</span><span>${peso(sum(list, capitalTotal))}</span></div>
        ${list.map(c => `
          <div class="item" data-action="edit-capital" data-id="${c.id}">
            <div>
              <div class="title">${esc(c.name)}</div>
              <div class="meta">${[
                isAll() ? esc(boatName(c.boatId)) : '',
                capitalQtyMeta(c),
                fmtDate(c.date),
                c.note ? esc(c.note) : ''
              ].filter(Boolean).join(' · ')}</div>
            </div>
            <div class="amount">${peso(capitalTotal(c))}</div>
          </div>`).join('')}
      </div>`;
  }).join('');
}

function capitalView() {
  const s = stats(state.activeBoatId);
  if (!s.capital.length) {
    return `
      <h2>Capital / Starting costs</h2>
      <div class="empty"><i class="ic ic-inbox"></i>
        <p>No items yet.<br>Add everything you spent to start the boat:<br>wood, pokot, engine, ropes, tools…</p>
      </div>
      <button class="btn block" data-action="add-capital"><i class="ic ic-plus"></i> Add Item</button>`;
  }

  const usedCats = [...new Set(s.capital.map(c => c.category))];
  const catOrder = [...CATEGORIES.filter(k => usedCats.includes(k)), ...usedCats.filter(k => !CATEGORIES.includes(k))];
  if (capFilter.cat !== 'all' && !usedCats.includes(capFilter.cat)) capFilter.cat = 'all';

  const items = filteredCapital(s.capital);

  return `
    <h2>Capital / Starting costs</h2>
    <div class="card hero" id="capHero">${capitalHeroHTML(s.capital, items)}</div>
    <button class="btn block" data-action="add-capital" style="margin-bottom:12px"><i class="ic ic-plus"></i> Add Item</button>

    <div class="search-box">
      <i class="ic ic-search" aria-hidden="true"></i>
      <input type="search" id="capSearch" value="${esc(capFilter.q)}" placeholder="Search item name or note…" aria-label="Search capital items">
      ${capFilter.q ? `<button type="button" class="search-clear" data-action="clear-cap-search" aria-label="Clear search"><i class="ic ic-close"></i></button>` : ''}
    </div>

    ${catOrder.length > 1 ? `
      <div class="chips" style="margin-bottom:12px">
        <button type="button" class="chip ${capFilter.cat === 'all' ? 'active' : ''}" data-action="cap-cat" data-cat="all">All</button>
        ${catOrder.map(cat => `<button type="button" class="chip ${capFilter.cat === cat ? 'active' : ''}" data-action="cap-cat" data-cat="${esc(cat)}">${esc(cat)}</button>`).join('')}
      </div>` : ''}

    <div id="capResults">${capitalListHTML(items)}</div>
  `;
}

function updateCapitalResults() {
  const s = stats(state.activeBoatId);
  const items = filteredCapital(s.capital);
  const hero = $('#capHero');
  const res = $('#capResults');
  if (hero) hero.innerHTML = capitalHeroHTML(s.capital, items);
  if (res) {
    res.classList.add('instant');
    res.innerHTML = capitalListHTML(items);
  }
  const box = $('.search-box');
  if (box) {
    const existing = box.querySelector('.search-clear');
    if (capFilter.q && !existing) {
      box.insertAdjacentHTML('beforeend', `<button type="button" class="search-clear" data-action="clear-cap-search" aria-label="Clear search"><i class="ic ic-close"></i></button>`);
    } else if (!capFilter.q && existing) {
      existing.remove();
    }
  }
}

function tripsView() {
  const s = stats(state.activeBoatId);
  if (!s.trips.length) {
    return `
      <h2>Fishing trips</h2>
      <div class="empty"><i class="ic ic-inbox"></i>
        <p>No trips yet.<br>After each trip, record the fuel/expenses,<br>the fish you sold, and the crew pay.</p>
      </div>
      <button class="btn green block" data-action="add-trip"><i class="ic ic-plus"></i> New Trip</button>`;
  }

  const pendingCount = s.trips.filter(t => !tripStatus(t).done).length;
  const doneCount = s.trips.length - pendingCount;
  const shown = s.trips.filter(t => {
    if (tripFilter === 'pending') return !tripStatus(t).done;
    if (tripFilter === 'done') return tripStatus(t).done;
    return true;
  });

  const months = {};
  [...shown].sort(sortTrips).forEach(t => {
    const ym = (t.date || '0000-00').slice(0, 7);
    (months[ym] = months[ym] || []).push(t);
  });

  return `
    <h2>Fishing trips</h2>
    <button class="btn green block" data-action="add-trip" style="margin-bottom:12px"><i class="ic ic-plus"></i> New Trip</button>

    <div class="chips" style="margin-bottom:12px">
      <button type="button" class="chip ${tripFilter === 'all' ? 'active' : ''}" data-action="trip-filter" data-filter="all">All (${s.trips.length})</button>
      <button type="button" class="chip ${tripFilter === 'pending' ? 'active' : ''}" data-action="trip-filter" data-filter="pending">Pending (${pendingCount})</button>
      <button type="button" class="chip ${tripFilter === 'done' ? 'active' : ''}" data-action="trip-filter" data-filter="done">Completed (${doneCount})</button>
    </div>

    ${shown.length ? Object.keys(months).sort().reverse().map(ym => {
      const list = months[ym];
      const tot = list.reduce((a, t) => {
        const x = tripTotals(t);
        a.sales += x.sales; a.net += x.net; return a;
      }, { sales: 0, net: 0 });
      return `
        <div class="list">
          <div class="group-head">
            <span>${fmtMonth(ym)} · ${list.length} trip${list.length > 1 ? 's' : ''}</span>
            <span>Net ${peso(tot.net)}</span>
          </div>
          ${list.map(tripItem).join('')}
        </div>`;
    }).join('') : `
      <div class="empty"><i class="ic ic-check" aria-hidden="true"></i>
        <p>${tripFilter === 'pending' ? 'All trips are completed!' : 'No completed trips yet.'}</p>
        <button type="button" class="btn light small" data-action="trip-filter" data-filter="all">Show all trips</button>
      </div>`}
  `;
}

function moreView() {
  return `
    <h2>Boats</h2>
    <div class="list">
      ${state.boats.map(b => {
        const s = stats(b.id);
        return `
          <div class="item" data-action="edit-boat" data-id="${b.id}">
            <div>
              <div class="title"><i class="ic ic-boat"></i> ${esc(b.name)}</div>
              <div class="meta">${s.trips.length} trips · ${s.invested > 0 ? s.pct.toFixed(0) + '% recovered' : 'no capital yet'}${b.crew && b.crew.length ? ' · Crew: ' + esc(b.crew.join(', ')) : ''}</div>
            </div>
            <div class="amount muted">Edit <i class="ic ic-chevron"></i></div>
          </div>`;
      }).join('')}
    </div>
    <button class="btn light block" data-action="add-boat"><i class="ic ic-plus"></i> Add Boat</button>

    <h3>Backup</h3>
    <div class="notice">
      Your data is saved <b>only on this phone</b>. Make a backup regularly
      (e.g. every week) and keep the file in Google Drive, Messenger, or email.
    </div>
    <div class="btn-row">
      <button class="btn" data-action="export-json"><i class="ic ic-download"></i> Save Backup</button>
      <button class="btn light" data-action="import-json"><i class="ic ic-upload"></i> Restore</button>
    </div>
    <button class="btn light block" data-action="export-csv"><i class="ic ic-chart"></i> Export to Excel (CSV)</button>
    <input type="file" id="importFile" accept=".json,application/json" hidden>

    ${installPrompt ? `
      <h3>Install</h3>
      <button class="btn green block" data-action="install"><i class="ic ic-download"></i> Install app on this phone</button>` : ''}

    <h3>Danger zone</h3>
    <button class="btn danger block" data-action="reset"><i class="ic ic-trash"></i> Delete ALL data</button>

    <p class="muted small" style="text-align:center;margin-top:24px">
      Pamboat Tracker · works offline · ${state.capital.length} capital items · ${state.trips.length} trips
    </p>
  `;
}

/* ---------------- Sheet (popup form) ---------------- */

function openSheet(html, rerender = false) {
  const panel = $('#sheetPanel');
  panel.classList.toggle('rerender', !!rerender);
  panel.innerHTML = html;
  $('#sheet').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeSheet() {
  $('#sheet').classList.add('hidden');
  const panel = $('#sheetPanel');
  panel.classList.remove('rerender');
  panel.innerHTML = '';
  document.body.style.overflow = '';
  draft = null;
}

function sheetHead(title) {
  return `<div class="sheet-head"><h2>${title}</h2><button class="btn ghost" data-action="close"><i class="ic ic-close"></i> Close</button></div>`;
}

/* ----- Capital form ----- */

function capitalForm(id) {
  const c = id ? state.capital.find(x => x.id === id) : null;
  const v = c || { boatId: defaultBoatId(), date: today(), name: '', category: CATEGORIES[0], qty: 1, unit: '', unitCost: '', total: '', note: '' };
  const curTotal = c ? capitalTotal(c) : '';
  openSheet(`
    ${sheetHead(c ? 'Edit item' : 'Add capital item')}
    <form id="capitalForm" data-id="${c ? c.id : ''}">
      ${state.boats.length > 1 ? `<label>Boat</label><select name="boatId">${boatOptions(v.boatId)}</select>` : `<input type="hidden" name="boatId" value="${v.boatId}">`}
      <label>Item name *</label>
      <input name="name" value="${esc(v.name)}" placeholder="e.g. Marine plywood, Pokot, Engine 16hp" required>
      <label>Category</label>
      <select name="category">${CATEGORIES.map(k => `<option ${k === v.category ? 'selected' : ''}>${k}</option>`).join('')}</select>
      <div class="row">
        <div><label>Quantity</label><input name="qty" type="number" inputmode="decimal" step="any" min="0" value="${esc(v.qty)}"></div>
        <div><label>Unit (optional)</label><input name="unit" value="${esc(v.unit || '')}" placeholder="pcs, mh, m, kg" list="unitList"></div>
      </div>
      <datalist id="unitList">
        <option value="pcs"><option value="mh"><option value="m"><option value="kg"><option value="roll"><option value="bundle"><option value="L"><option value="gal"><option value="set">
      </datalist>
      <div class="row">
        <div><label>Unit price ₱ (optional)</label><input name="unitCost" type="number" inputmode="decimal" step="any" min="0" value="${esc(v.unitCost || '')}" placeholder="Optional"></div>
        <div><label>Total amount ₱ *</label><input name="total" type="number" inputmode="decimal" step="any" min="0" value="${esc(curTotal)}" placeholder="Amount on receipt" required></div>
      </div>
      <div class="muted small" style="margin-top:4px">Enter Qty × Unit price to auto-compute, or type Total amount directly.</div>
      <div class="summary"><div class="r total"><span>Total</span><span id="capTotal">${peso(num(curTotal))}</span></div></div>
      <label>Date bought</label>
      <input name="date" type="date" value="${esc(v.date)}">
      <label>Note (optional)</label>
      <input name="note" value="${esc(v.note)}" placeholder="e.g. bought in town hardware">
      <div style="height:14px"></div>
      <button class="btn block" type="submit"><i class="ic ic-check"></i> Save</button>
      ${c ? `<div style="height:10px"></div><button class="btn danger block" type="button" data-action="delete-capital" data-id="${c.id}"><i class="ic ic-trash"></i> Delete item</button>` : ''}
    </form>
  `);
}

function saveCapital(form) {
  const f = new FormData(form);
  const qty = num(f.get('qty')) || 1;
  const unitCost = num(f.get('unitCost'));
  const total = num(f.get('total')) || (unitCost > 0 ? Math.round(qty * unitCost * 100) / 100 : 0);
  const item = {
    boatId: f.get('boatId'),
    name: String(f.get('name')).trim(),
    category: f.get('category'),
    qty,
    unit: String(f.get('unit') || '').trim(),
    unitCost: unitCost || '',
    total,
    date: f.get('date') || today(),
    note: String(f.get('note') || '').trim()
  };
  if (!item.name) return toast('Please enter the item name');
  if (item.total <= 0) return toast('Please enter the total amount');
  const id = form.dataset.id;
  if (id) {
    Object.assign(state.capital.find(x => x.id === id), item);
  } else {
    state.capital.push({ id: uid(), createdAt: Date.now(), ...item });
  }
  saveState();
  closeSheet();
  render();
  toast(id ? 'Item updated' : 'Item added');
}

/* ----- Trip form ----- */

function tripForm(id) {
  const t = id ? state.trips.find(x => x.id === id) : null;
  draft = t ? JSON.parse(JSON.stringify(t)) : {
    id: null,
    boatId: defaultBoatId(),
    date: today(),
    note: '',
    expenses: [{ name: 'Gasoline', amount: '' }],
    sales: [{ fish: '', kg: '', price: '', amount: '' }],
    crewPay: []
  };
  if (!draft.sales.length) draft.sales.push({ fish: '', kg: '', price: '', amount: '' });
  draft.splitPct = draft.splitPct || 50;
  renderTripForm();
}

function renderTripForm(rerender = false) {
  const d = draft;
  const boat = state.boats.find(b => b.id === d.boatId);
  const crewNames = (boat && boat.crew) || [];
  const panel = $('#sheetPanel');
  const scroll = panel.scrollTop;

  openSheet(`
    ${sheetHead(d.id ? 'Edit trip' : 'New fishing trip')}
    <div class="row">
      ${state.boats.length > 1 ? `<div><label>Boat</label><select data-field="boatId">${boatOptions(d.boatId)}</select></div>` : ''}
      <div><label>Date</label><input type="date" data-field="date" value="${esc(d.date)}"></div>
    </div>

    <div class="section">
      <div class="section-title"><span><i class="ic ic-fuel"></i> Trip expenses</span><span class="neg" id="sumExp"></span></div>
      <div class="muted small">Fuel, ice, food, oil… anything spent for this trip.</div>
      <div class="chips">
        ${EXPENSE_PRESETS.map(p => `<button type="button" class="chip" data-action="add-exp" data-name="${p}">+ ${p}</button>`).join('')}
        <button type="button" class="chip" data-action="add-exp" data-name="">+ Other</button>
      </div>
      ${d.expenses.map((e, i) => `
        <div class="line exp">
          <input data-list="expenses" data-idx="${i}" data-key="name" value="${esc(e.name)}" placeholder="What?">
          <input data-list="expenses" data-idx="${i}" data-key="amount" type="number" inputmode="decimal" step="any" value="${esc(e.amount)}" placeholder="₱">
          <button type="button" class="x" aria-label="Remove" data-action="del-row" data-list="expenses" data-idx="${i}"><i class="ic ic-close"></i></button>
        </div>`).join('')}
    </div>

    <div class="section">
      <div class="section-title"><span><i class="ic ic-fish"></i> Fish sold</span><span class="pos" id="sumSales"></span></div>
      <div class="muted small">Fish type and kilo are optional. Enter kilo + price per kilo to auto-compute.</div>
      ${d.sales.map((s, i) => `
        <div class="line sale">
          <input data-list="sales" data-idx="${i}" data-key="fish" value="${esc(s.fish)}" placeholder="Fish type (optional)" list="fishList">
          <input data-list="sales" data-idx="${i}" data-key="amount" type="number" inputmode="decimal" step="any" value="${esc(s.amount)}" placeholder="Amount ₱">
          <button type="button" class="x" aria-label="Remove" data-action="del-row" data-list="sales" data-idx="${i}"><i class="ic ic-close"></i></button>
          <input data-list="sales" data-idx="${i}" data-key="kg" type="number" inputmode="decimal" step="any" value="${esc(s.kg)}" placeholder="Kilo (optional)">
          <input data-list="sales" data-idx="${i}" data-key="price" type="number" inputmode="decimal" step="any" value="${esc(s.price)}" placeholder="₱ per kilo (optional)">
          <span></span>
        </div>`).join('')}
      <datalist id="fishList">${knownFish().map(f => `<option value="${esc(f)}">`).join('')}</datalist>
      <button type="button" class="btn light small" data-action="add-sale" style="margin-top:8px"><i class="ic ic-plus"></i> Add fish sale</button>
    </div>

    <div class="section">
      <div class="section-title"><span><i class="ic ic-users"></i> Crew pay / share</span><span class="neg" id="sumCrew"></span></div>
      <div class="muted small">Optional. Pay of each crew member for this trip.</div>
      ${d.crewPay.map((c, i) => `
        <div class="line crew">
          <input data-list="crewPay" data-idx="${i}" data-key="name" value="${esc(c.name)}" placeholder="Crew name" list="crewList">
          <input data-list="crewPay" data-idx="${i}" data-key="amount" type="number" inputmode="decimal" step="any" value="${esc(c.amount)}" placeholder="₱">
          <button type="button" class="x" aria-label="Remove" data-action="del-row" data-list="crewPay" data-idx="${i}"><i class="ic ic-close"></i></button>
        </div>`).join('')}
      <datalist id="crewList">${crewNames.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
      <button type="button" class="btn light small" data-action="add-crew" style="margin-top:8px"><i class="ic ic-plus"></i> Add crew</button>
      <div class="split-box">
        <div class="small"><b>Quick split:</b> give crew a % of (sales − expenses), divided equally.</div>
        <div class="row" style="margin-top:6px;align-items:center">
          <input type="number" inputmode="decimal" data-field="splitPct" value="${esc(d.splitPct)}" style="max-width:90px">
          <span class="small">% to crew</span>
          <button type="button" class="btn small" data-action="split"><i class="ic ic-scissors"></i> Split</button>
        </div>
      </div>
    </div>

    <label>Note (optional)</label>
    <input data-field="note" value="${esc(d.note)}" placeholder="e.g. strong waves, 5 hours">

    <div class="summary" id="tripSummary"></div>

    <button class="btn green block" data-action="save-trip"><i class="ic ic-check"></i> Save trip</button>
    ${d.id ? `<div style="height:10px"></div><button class="btn danger block" data-action="delete-trip" data-id="${d.id}"><i class="ic ic-trash"></i> Delete trip</button>` : ''}
  `, rerender);
  panel.scrollTop = scroll;
  updateTripSummary();
}

function knownFish() {
  const set = new Set();
  state.trips.forEach(t => (t.sales || []).forEach(s => { if (s.fish && s.fish.trim()) set.add(s.fish.trim()); }));
  return [...set].sort();
}

function updateTripSummary() {
  if (!draft) return;
  const tt = tripTotals(draft);
  $('#sumExp').textContent = tt.expenses ? peso(tt.expenses) : '';
  $('#sumSales').textContent = tt.sales ? peso(tt.sales) : '';
  $('#sumCrew').textContent = tt.crew ? peso(tt.crew) : '';
  $('#tripSummary').innerHTML = `
    <div class="r"><span>Fish sales</span><span class="pos">${peso(tt.sales)}</span></div>
    <div class="r"><span>− Trip expenses</span><span class="neg">${peso(tt.expenses)}</span></div>
    <div class="r"><span>− Crew pay</span><span class="neg">${peso(tt.crew)}</span></div>
    <div class="r total"><span>Net (goes to recovery)</span><span class="${tt.net >= 0 ? 'pos' : 'neg'}">${peso(tt.net)}</span></div>`;
}

function onTripInput(el) {
  if (!draft) return;
  if (el.dataset.field) {
    draft[el.dataset.field] = el.value;
    if (el.dataset.field === 'boatId') renderTripForm(true); // refresh crew suggestions
    return;
  }
  const list = draft[el.dataset.list];
  const row = list && list[+el.dataset.idx];
  if (!row) return;
  row[el.dataset.key] = el.value;

  // auto-compute sale amount from kilo x price
  if (el.dataset.list === 'sales' && (el.dataset.key === 'kg' || el.dataset.key === 'price')) {
    if (num(row.kg) > 0 && num(row.price) > 0) {
      row.amount = String(Math.round(num(row.kg) * num(row.price) * 100) / 100);
      const amt = document.querySelector(`[data-list="sales"][data-idx="${el.dataset.idx}"][data-key="amount"]`);
      if (amt) amt.value = row.amount;
    }
  }
  updateTripSummary();
}

function splitCrew() {
  const tt = tripTotals(draft);
  const base = tt.sales - tt.expenses;
  if (base <= 0) return toast('Enter sales first (sales must be more than expenses)');
  const pct = num(draft.splitPct);
  if (pct <= 0 || pct > 100) return toast('Enter a % from 1 to 100');

  let rows = draft.crewPay.filter(c => c.name.trim() || num(c.amount));
  if (!rows.length) {
    const boat = state.boats.find(b => b.id === draft.boatId);
    const names = boat && boat.crew && boat.crew.length ? boat.crew : ['Crew 1', 'Crew 2', 'Crew 3'];
    rows = names.map(n => ({ name: n, amount: '' }));
  }
  const each = Math.floor((base * pct / 100) / rows.length);
  rows.forEach(r => { r.amount = String(each); });
  draft.crewPay = rows;
  renderTripForm(true);
  toast(`${peso(each)} each for ${rows.length} crew`);
}

function saveTrip() {
  const d = draft;
  const clean = {
    boatId: d.boatId,
    date: d.date || today(),
    note: String(d.note || '').trim(),
    splitPct: num(d.splitPct) || 50,
    expenses: d.expenses
      .filter(e => String(e.name).trim() || num(e.amount))
      .map(e => ({ name: String(e.name).trim() || 'Expense', amount: num(e.amount) })),
    sales: d.sales
      .filter(s => String(s.fish).trim() || num(s.amount) || num(s.kg))
      .map(s => ({ fish: String(s.fish).trim(), kg: num(s.kg) || '', price: num(s.price) || '', amount: num(s.amount) })),
    crewPay: d.crewPay
      .filter(c => String(c.name).trim() || num(c.amount))
      .map((c, i) => ({ name: String(c.name).trim() || `Crew ${i + 1}`, amount: num(c.amount) }))
  };
  if (!clean.expenses.length && !clean.sales.length && !clean.crewPay.length) {
    return toast('Enter at least one expense or sale');
  }

  // remember new crew names on the boat
  const boat = state.boats.find(b => b.id === clean.boatId);
  if (boat) {
    boat.crew = boat.crew || [];
    clean.crewPay.forEach(c => {
      if (!/^Crew \d+$/.test(c.name) && !boat.crew.includes(c.name)) boat.crew.push(c.name);
    });
  }

  const isEdit = !!d.id;
  if (isEdit) {
    Object.assign(state.trips.find(x => x.id === d.id), clean);
  } else {
    state.trips.push({ id: uid(), createdAt: Date.now(), ...clean });
  }
  saveState();
  closeSheet();
  render();
  toast(isEdit ? 'Trip updated' : `Trip saved! Net ${peso(tripTotals(clean).net)}`);
}

/* ----- Boat form ----- */

function boatForm(id) {
  const b = id ? state.boats.find(x => x.id === id) : null;
  openSheet(`
    ${sheetHead(b ? 'Edit boat' : 'Add boat')}
    <form id="boatForm" data-id="${b ? b.id : ''}">
      <label>Boat name *</label>
      <input name="name" value="${esc(b ? b.name : 'Pamboat ' + (state.boats.length + 1))}" required>
      <label>Crew names (one per line)</label>
      <textarea name="crew" rows="4" placeholder="Juan&#10;Pedro&#10;Carlo">${esc(b && b.crew ? b.crew.join('\n') : '')}</textarea>
      <div style="height:14px"></div>
      <button class="btn block" type="submit"><i class="ic ic-check"></i> Save</button>
      ${b && state.boats.length > 1 ? `<div style="height:10px"></div><button class="btn danger block" type="button" data-action="delete-boat" data-id="${b.id}"><i class="ic ic-trash"></i> Delete boat and its records</button>` : ''}
    </form>
  `);
}

function saveBoat(form) {
  const f = new FormData(form);
  const name = String(f.get('name')).trim();
  if (!name) return toast('Please enter a boat name');
  const crew = String(f.get('crew') || '').split('\n').map(s => s.trim()).filter(Boolean);
  const id = form.dataset.id;
  if (id) {
    Object.assign(state.boats.find(b => b.id === id), { name, crew });
  } else {
    const b = { id: uid(), name, crew };
    state.boats.push(b);
    state.activeBoatId = b.id;
  }
  saveState();
  closeSheet();
  render();
  toast('Boat saved');
}

/* ---------------- Backup ---------------- */

function download(filename, content, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function exportJSON() {
  download(`pamboat-backup-${today()}.json`, JSON.stringify(state, null, 2), 'application/json');
  toast('Backup saved to Downloads');
}

function importJSON(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(reader.result);
      if (!data || !Array.isArray(data.boats) || !data.boats.length) throw new Error('bad');
      if (!confirm('Restore this backup? Your current data on this phone will be REPLACED.')) return;
      localStorage.setItem(STORE_KEY, JSON.stringify(data));
      state = loadState();
      render();
      toast('Backup restored!');
    } catch (e) {
      alert('This file is not a valid Pamboat Tracker backup.');
    }
  };
  reader.readAsText(file);
}

function csvCell(v) {
  const s = String(v == null ? '' : v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function exportCSV() {
  const rows = [['Type', 'Boat', 'Date', 'Category / Fish / Crew', 'Item', 'Kilo', 'Qty', 'Price', 'Amount', 'Note']];
  state.capital.forEach(c => rows.push(['Capital', boatName(c.boatId), c.date, c.category, c.name, '', c.unit ? `${c.qty} ${c.unit}` : c.qty, c.unitCost || '', capitalTotal(c), c.note]));
  state.trips.forEach(t => {
    (t.expenses || []).forEach(e => rows.push(['Trip expense', boatName(t.boatId), t.date, '', e.name, '', '', '', -num(e.amount), t.note]));
    (t.sales || []).forEach(s => rows.push(['Fish sale', boatName(t.boatId), t.date, s.fish, '', s.kg, '', s.price, num(s.amount), t.note]));
    (t.crewPay || []).forEach(c => rows.push(['Crew pay', boatName(t.boatId), t.date, c.name, '', '', '', '', -num(c.amount), t.note]));
  });
  // BOM so Excel reads ₱ and special characters correctly
  download(`pamboat-records-${today()}.csv`, '\uFEFF' + rows.map(r => r.map(csvCell).join(',')).join('\r\n'), 'text/csv');
  toast('CSV saved to Downloads');
}

/* ---------------- Events ---------------- */

document.addEventListener('click', e => {
  const tabBtn = e.target.closest('.tabbar button');
  if (tabBtn) {
    currentTab = tabBtn.dataset.tab;
    if (navigator.vibrate) navigator.vibrate(8);
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }

  if (e.target.id === 'sheet') { // tap outside the panel
    if (!draft || confirm('Close without saving?')) closeSheet();
    return;
  }

  const el = e.target.closest('[data-action]');
  if (!el) return;
  const id = el.dataset.id;

  switch (el.dataset.action) {
    case 'undo':
      if (undoFn) {
        const fn = undoFn;
        undoFn = null;
        $('#toast').classList.add('hidden');
        clearTimeout(toast._t);
        fn();
      }
      break;
    case 'trip-filter':
      tripFilter = el.dataset.filter;
      render();
      break;
    case 'cap-cat':
      capFilter.cat = el.dataset.cat;
      document.querySelectorAll('[data-action="cap-cat"]').forEach(b => b.classList.toggle('active', b.dataset.cat === capFilter.cat));
      updateCapitalResults();
      break;
    case 'clear-cap-search': {
      capFilter.q = '';
      const inp = $('#capSearch');
      if (inp) { inp.value = ''; inp.focus(); }
      updateCapitalResults();
      break;
    }
    case 'clear-cap-filter':
      capFilter = { cat: 'all', q: '' };
      render();
      break;
    case 'close': closeSheet(); break;
    case 'add-capital': capitalForm(); break;
    case 'edit-capital': capitalForm(id); break;
    case 'delete-capital': {
      const idx = state.capital.findIndex(x => x.id === id);
      if (idx !== -1) {
        const [removed] = state.capital.splice(idx, 1);
        saveState(); closeSheet(); render();
        toast('Item deleted', () => {
          state.capital.splice(idx, 0, removed);
          saveState(); render(); toast('Item restored');
        });
      }
      break;
    }
    case 'add-trip': tripForm(); break;
    case 'edit-trip': tripForm(id); break;
    case 'delete-trip': {
      const idx = state.trips.findIndex(x => x.id === id);
      if (idx !== -1) {
        const [removed] = state.trips.splice(idx, 1);
        saveState(); closeSheet(); render();
        toast('Trip deleted', () => {
          state.trips.splice(idx, 0, removed);
          saveState(); render(); toast('Trip restored');
        });
      }
      break;
    }
    case 'add-exp': draft.expenses.push({ name: el.dataset.name, amount: '' }); renderTripForm(true); focusLast('expenses', el.dataset.name ? 'amount' : 'name'); break;
    case 'add-sale': draft.sales.push({ fish: '', kg: '', price: '', amount: '' }); renderTripForm(true); focusLast('sales', 'fish'); break;
    case 'add-crew': draft.crewPay.push({ name: '', amount: '' }); renderTripForm(true); focusLast('crewPay', 'name'); break;
    case 'del-row': draft[el.dataset.list].splice(+el.dataset.idx, 1); renderTripForm(true); break;
    case 'split': splitCrew(); break;
    case 'save-trip': saveTrip(); break;
    case 'add-boat': boatForm(); break;
    case 'edit-boat': boatForm(id); break;
    case 'delete-boat': {
      const b = state.boats.find(x => x.id === id);
      if (b && confirm(`Delete "${b.name}" and ALL its capital and trips? This cannot be undone.`)) {
        state.boats = state.boats.filter(x => x.id !== id);
        state.capital = state.capital.filter(x => x.boatId !== id);
        state.trips = state.trips.filter(x => x.boatId !== id);
        if (state.activeBoatId === id || state.boats.length < 2) state.activeBoatId = state.boats[0].id;
        saveState(); closeSheet(); render(); toast('Boat deleted');
      }
      break;
    }
    case 'export-json': exportJSON(); break;
    case 'import-json': $('#importFile').click(); break;
    case 'export-csv': exportCSV(); break;
    case 'install':
      if (installPrompt) {
        installPrompt.prompt();
        installPrompt.userChoice.finally(() => { installPrompt = null; render(); });
      }
      break;
    case 'reset':
      if (confirm('Delete ALL boats, capital and trips? Make a backup first!') &&
          confirm('Are you really sure? This cannot be undone.')) {
        state = freshState(); saveState(); render(); toast('All data deleted');
      }
      break;
  }
});

function focusLast(list, key) {
  const els = document.querySelectorAll(`[data-list="${list}"][data-key="${key}"]`);
  if (els.length) els[els.length - 1].focus();
}

document.addEventListener('input', e => {
  if (e.target.id === 'capSearch') {
    capFilter.q = e.target.value;
    updateCapitalResults();
    return;
  }
  if (e.target.closest('#sheetPanel') && draft && (e.target.dataset.list || e.target.dataset.field)) {
    onTripInput(e.target);
  }
  if (e.target.closest('#capitalForm')) {
    const f = e.target.form.elements;
    const qtyEl = f.namedItem('qty');
    const ucEl = f.namedItem('unitCost');
    const totEl = f.namedItem('total');
    if (e.target === qtyEl || e.target === ucEl) {
      if (num(qtyEl.value) > 0 && num(ucEl.value) > 0) {
        totEl.value = String(Math.round(num(qtyEl.value) * num(ucEl.value) * 100) / 100);
      }
    } else if (e.target === totEl) {
      ucEl.value = '';
    }
    $('#capTotal').textContent = peso(num(totEl.value));
  }
});

document.addEventListener('change', e => {
  if (e.target.id === 'boatSelect') {
    state.activeBoatId = e.target.value;
    saveState();
    render();
  } else if (e.target.id === 'importFile' && e.target.files[0]) {
    importJSON(e.target.files[0]);
    e.target.value = '';
  }
});

document.addEventListener('submit', e => {
  e.preventDefault();
  if (e.target.id === 'capitalForm') saveCapital(e.target);
  else if (e.target.id === 'boatForm') saveBoat(e.target);
});

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !$('#sheet').classList.contains('hidden')) {
    if (!draft || confirm('Close without saving?')) closeSheet();
  }
});

window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  installPrompt = e;
  if (currentTab === 'more') render();
});

/* ---------------- Start ---------------- */

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
if (navigator.storage && navigator.storage.persist) {
  navigator.storage.persist().catch(() => {});
}

render();
