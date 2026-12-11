/*
 * Mellow Miles — the driver's logbook.
 * Every real place in a city map has a sign on the footpath; driving past it stamps the place
 * into this logbook. Progress is saved in the browser per city. The Logbook tab in the settings
 * sheet lists the places still hidden (nearest first, name withheld until found, with a button
 * that sets the GPS) and the ones already stamped (newest first, with the date found).
 */
(function (global) {
  'use strict';

  const STORE_KEY = 'mellowMiles.logbook.v1';

  function readStore() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
      return raw && typeof raw === 'object' && raw.maps ? raw : { maps: {} };
    } catch (e) {
      return { maps: {} };
    }
  }
  function writeStore(store) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch (e) { /* private mode */ }
  }

  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtDist = d => (d >= 1000 ? (d / 1000).toFixed(1) + ' km' : Math.round(d / 10) * 10 + ' m');
  const fmtDate = t => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

  /**
   * opts.mapId      stable key for this city map
   * opts.city       'Lahore', 'New York', ...
   * opts.places     [{ name, road, x, z }]
   * opts.getPlayer  () => ({ x, z })
   * opts.onGuide    (name) => void   sets the GPS to a place
   * opts.onChange   (found:Set) => void
   */
  function create(opts) {
    const store = readStore();
    const book = (store.maps[opts.mapId] = store.maps[opts.mapId] || {});
    const places = opts.places.slice();
    const names = new Set(places.map(p => p.name));
    const total = places.length;
    const found = new Set(Object.keys(book).filter(n => names.has(n)));

    const chip = document.getElementById('btn-logbook');
    const chipCount = document.getElementById('hud-places');
    const list = document.getElementById('logbook-list');
    const countEl = document.getElementById('logbook-count');
    const totalEl = document.getElementById('logbook-total');
    const cityEl = document.getElementById('logbook-city');
    const fill = document.getElementById('logbook-bar-fill');

    function syncCounts() {
      const n = found.size;
      if (chip) chip.hidden = total === 0;
      if (chipCount) chipCount.textContent = `${n}/${total}`;
      if (countEl) countEl.textContent = n;
      if (totalEl) totalEl.textContent = total;
      if (cityEl) cityEl.textContent = opts.city;
      if (fill) fill.style.width = total ? (100 * n / total).toFixed(1) + '%' : '0%';
    }

    function render() {
      syncCounts();
      if (!list) return;
      const me = opts.getPlayer ? opts.getPlayer() : { x: 0, z: 0 };
      const hidden = places
        .filter(p => !found.has(p.name))
        .map(p => ({ p, d: Math.hypot(p.x - me.x, p.z - me.z) }))
        .sort((a, b) => a.d - b.d);
      const stamped = places
        .filter(p => found.has(p.name))
        .sort((a, b) => (book[b.name].t || 0) - (book[a.name].t || 0));

      let html = '';
      if (!total) {
        html = '<p class="logbook-empty">This drive has no mapped places. Pick a real-street city to start a logbook.</p>';
      } else if (!hidden.length) {
        html += `<div class="logbook-complete"><strong>Logbook complete</strong><span>You have found every place in ${esc(opts.city)}.</span></div>`;
      }
      if (hidden.length) {
        html += `<h4 class="logbook-group">Still hidden <span>${hidden.length}</span></h4><div class="logbook-grid">`;
        hidden.forEach(({ p, d }) => {
          html += `
            <div class="logbook-entry is-hidden">
              <div class="logbook-mark" aria-hidden="true"><i></i></div>
              <div class="logbook-text">
                <strong>Unknown place</strong>
                <span>${p.road ? 'somewhere on <bdi>' + esc(p.road) + '</bdi>' : 'somewhere in ' + esc(opts.city)} · ${fmtDist(d)}</span>
              </div>
              <button type="button" class="logbook-guide" data-guide="${esc(p.name)}">Guide me</button>
            </div>`;
        });
        html += '</div>';
      }
      if (stamped.length) {
        html += `<h4 class="logbook-group">Stamped <span>${stamped.length}</span></h4><div class="logbook-grid">`;
        stamped.forEach(p => {
          const rec = book[p.name];
          html += `
            <div class="logbook-entry is-found">
              <div class="logbook-stamp" aria-hidden="true"><span>Found</span><b>${esc(fmtDate(rec.t))}</b></div>
              <div class="logbook-text">
                <strong>${esc(p.name)}</strong>
                <span><bdi>${esc(rec.road || p.road || opts.city)}</bdi></span>
              </div>
              <button type="button" class="logbook-guide is-quiet" data-guide="${esc(p.name)}">Drive here</button>
            </div>`;
        });
        html += '</div>';
      }
      list.innerHTML = html;
    }

    function onListClick(e) {
      const btn = e.target.closest('[data-guide]');
      if (btn && opts.onGuide) opts.onGuide(btn.dataset.guide);
    }
    if (list) list.addEventListener('click', onListClick);

    /** Records a place; returns { isNew, count, total } */
    function stamp(name, road) {
      if (!names.has(name)) return { isNew: false, count: found.size, total };
      if (found.has(name)) return { isNew: false, count: found.size, total };
      found.add(name);
      book[name] = { t: Date.now(), road: road || '' };
      writeStore(store);
      syncCounts();
      if (chip) {
        chip.classList.remove('is-bump');
        void chip.offsetWidth;
        chip.classList.add('is-bump');
      }
      if (opts.onChange) opts.onChange(found);
      return { isNew: true, count: found.size, total };
    }

    function dispose() {
      if (list) list.removeEventListener('click', onListClick);
    }

    syncCounts();
    if (opts.onChange) opts.onChange(found);
    return { stamp, render, dispose, found, total, isFound: n => found.has(n) };
  }

  global.MellowLogbook = { create };
})(typeof window !== 'undefined' ? window : globalThis);
