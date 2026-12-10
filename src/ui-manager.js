/*
 * Mellow Miles — AAA UI Manager
 * Bridges game telemetry to UI. Import after game.js initialises state.
 * All DOM writes are batched and throttled to avoid layout thrash.
 */

(function () {
  'use strict';

  // ── Helpers ──────────────────────────────────────────────────────────────
  function el(id) { return document.getElementById(id); }
  function setText(node, val) { if (node && node.textContent !== String(val)) node.textContent = val; }
  function setWidth(node, pct) { if (node) node.style.width = pct + '%'; }
  function show(node) { if (node) node.classList.remove('hidden'); }
  function hide(node) { if (node) node.classList.add('hidden'); }

  // ── Loading screen ────────────────────────────────────────────────────────
  const bootLoader = el('boot-loader');
  const bootText   = el('boot-loader-text');

  // ── Settings tabs (re-wire to new mm-tab class) ───────────────────────────
  function initTabs() {
    const modal = el('settings-modal');
    if (!modal) return;
    const tabs   = modal.querySelectorAll('[data-tab]');
    const panels = modal.querySelectorAll('[data-tab-panel]');
    tabs.forEach(btn => {
      // add mm-tab-btn class for styling
      btn.classList.add('mm-tab-btn');
      btn.addEventListener('click', () => {
        const target = btn.dataset.tab;
        tabs.forEach(t => {
          const active = t === btn;
          t.classList.toggle('active', active);
          t.setAttribute('aria-selected', String(active));
        });
        panels.forEach(p => {
          p.classList.toggle('hidden', p.dataset.tabPanel !== target);
        });
      });
    });
  }

  // ── Topbar route-menu label sync ─────────────────────────────────────────
  function initRouteMenu() {
    const trigger = el('btn-route-menu');
    const menu    = el('route-pills-bar');
    const label   = el('active-route-label');
    if (!trigger || !menu || !label) return;

    function syncLabel() {
      const active = menu.querySelector('.biome-btn.active');
      if (active) label.textContent = active.textContent.trim();
    }
    function closeMenu() {
      menu.classList.add('hidden');
      trigger.setAttribute('aria-expanded', 'false');
    }
    trigger.addEventListener('click', e => {
      e.stopPropagation();
      const open = menu.classList.toggle('hidden');
      trigger.setAttribute('aria-expanded', String(!open));
    });
    menu.addEventListener('click', e => {
      if (e.target.closest('.biome-btn')) { setTimeout(syncLabel, 0); closeMenu(); }
    });
    document.addEventListener('click', e => {
      if (!menu.classList.contains('hidden') && !menu.contains(e.target) && !trigger.contains(e.target)) closeMenu();
    });
    new MutationObserver(syncLabel).observe(menu, { subtree: true, attributes: true, attributeFilter: ['class'] });
    syncLabel();
  }

  // ── Pause modal ───────────────────────────────────────────────────────────
  function initPauseModal() {
    const pauseModal = el('pause-modal');
    const btnPause   = el('btn-pause');
    const btnResume  = el('btn-pause-resume');
    if (!pauseModal) return;

    function openPause() {
      pauseModal.classList.remove('hidden');
      pauseModal.setAttribute('aria-hidden', 'false');
      // Sync session info from game state if available
      try {
        const state = window.__mellowDebug && window.__mellowDebug.state;
        if (state) {
          const routeLabel = el('active-route-label');
          const pauseRoute = el('pause-route');
          const pauseVeh   = el('pause-vehicle');
          if (pauseRoute && routeLabel) pauseRoute.textContent = routeLabel.textContent;
          if (pauseVeh) {
            const activeVeh = document.querySelector('#vehicle-bar .vehicle-btn.active');
            pauseVeh.textContent = activeVeh ? activeVeh.textContent.trim() : '—';
          }
        }
      } catch (e) { /* ignore */ }
    }
    function closePause() {
      pauseModal.classList.add('hidden');
      pauseModal.setAttribute('aria-hidden', 'true');
    }

    if (btnPause) btnPause.addEventListener('click', openPause);
    if (btnResume) btnResume.addEventListener('click', closePause);

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        if (!pauseModal.classList.contains('hidden')) { closePause(); return; }
        // Only open pause if no other modal is open
        const modals = ['settings-modal','map3d-modal','worldmap-modal','city-nav-picker','mm-board','mm-result'];
        const anyOpen = modals.some(id => { const m = el(id); return m && !m.classList.contains('hidden'); });
        if (!anyOpen && !document.body.classList.contains('menu-active')) openPause();
      }
    });

    // Pause menu action buttons
    const btnGarage = el('btn-pause-garage');
    const btnWorld  = el('btn-pause-world');
    const btnMap    = el('btn-pause-map');
    const btnReset  = el('btn-pause-reset');
    const btnMain   = el('btn-pause-mainmenu');

    if (btnGarage) btnGarage.addEventListener('click', () => { closePause(); el('btn-settings')?.click(); });
    if (btnWorld)  btnWorld.addEventListener('click',  () => { closePause(); el('btn-worldmap')?.click(); });
    if (btnMap)    btnMap.addEventListener('click',    () => { closePause(); el('btn-3dmap')?.click(); });
    if (btnReset)  btnReset.addEventListener('click',  () => { closePause(); el('btn-reset')?.click(); });
    if (btnMain)   btnMain.addEventListener('click',   () => { location.reload(); });
  }

  // ── HUD condition bar colour ──────────────────────────────────────────────
  function updateConditionColour(pct) {
    const row = document.querySelector('.hud-cond-row');
    if (!row) return;
    row.dataset.condition = pct <= 30 ? 'critical' : pct <= 60 ? 'worn' : 'healthy';
  }

  // ── Loading state observer ────────────────────────────────────────────────
  // The game sets #btn-start-label text and enables #btn-start when ready.
  // We watch for that and hide the boot loader.
  function observeBootState() {
    const btnStart = el('btn-start');
    if (!btnStart) return;
    const obs = new MutationObserver(() => {
      if (!btnStart.disabled && bootLoader) {
        setTimeout(() => hide(bootLoader), 600);
        obs.disconnect();
      }
    });
    obs.observe(btnStart, { attributes: true, attributeFilter: ['disabled'] });
  }

  // ── Photo mode ────────────────────────────────────────────────────────────
  function initPhotoMode() {
    const btnPhoto     = el('btn-photomode');
    const btnExitPhoto = el('btn-exit-photomode');
    const HUD_IDS = ['bottom-hud','minimap-panel','mission-hud','city-nav-hud','location-banner'];

    function enterPhoto() {
      HUD_IDS.forEach(id => { const n = el(id); if (n) n.style.visibility = 'hidden'; });
      const hdr = document.querySelector('header.fixed');
      if (hdr) hdr.style.visibility = 'hidden';
      show(btnExitPhoto);
    }
    function exitPhoto() {
      HUD_IDS.forEach(id => { const n = el(id); if (n) n.style.visibility = ''; });
      const hdr = document.querySelector('header.fixed');
      if (hdr) hdr.style.visibility = '';
      hide(btnExitPhoto);
    }

    if (btnPhoto)     btnPhoto.addEventListener('click',     enterPhoto);
    if (btnExitPhoto) btnExitPhoto.addEventListener('click', exitPhoto);
    document.addEventListener('keydown', e => {
      if (e.key === 'h' || e.key === 'H') {
        if (btnExitPhoto && !btnExitPhoto.classList.contains('hidden')) exitPhoto();
        else enterPhoto();
      }
    });
  }

  // ── Traffic density label ─────────────────────────────────────────────────
  function initTrafficDensity() {
    const slider = el('opt-traffic-density');
    const label  = el('traffic-density-label');
    if (!slider || !label) return;
    function update() {
      const v = parseInt(slider.value);
      const tier = v <= 40 ? 'Low' : v <= 65 ? 'Medium' : v <= 85 ? 'High' : 'Very High';
      label.textContent = `${tier} · ${v}%`;
    }
    slider.addEventListener('input', update);
    update();
  }

  // ── Audio volume label ────────────────────────────────────────────────────
  function initAudioVolume() {
    const slider = el('opt-audio-volume');
    const label  = el('audio-volume-label');
    if (!slider || !label) return;
    function update() { label.textContent = slider.value + '%'; }
    slider.addEventListener('input', update);
    update();
  }

  // ── Topbar button active states ───────────────────────────────────────────
  function initTopbarStates() {
    // Camera label sync
    const MODES = ['Chase Cam', 'Cockpit Cam', 'Orbit Cam'];
    let modeIdx = 0;
    const camLabel = el('camera-label');
    const btnCam   = el('btn-camera');
    if (btnCam && camLabel) {
      btnCam.addEventListener('click', () => {
        modeIdx = (modeIdx + 1) % MODES.length;
        camLabel.textContent = MODES[modeIdx];
      });
    }
  }

  // ── Minimap panel click → open map ───────────────────────────────────────
  function initMinimapClick() {
    const panel = el('minimap-panel');
    const btn3d = el('btn-3dmap');
    if (panel && btn3d) {
      panel.addEventListener('click', () => btn3d.click());
    }
  }

  // ── Welcome screen: start button retry on map fail ───────────────────────
  function initRetryButton() {
    // The game already handles this; we just ensure the spinner is visible
    const spin = el('btn-start-spin');
    if (spin) spin.style.display = '';
  }

  // ── Init ──────────────────────────────────────────────────────────────────
  function init() {
    initTabs();
    initRouteMenu();
    initPauseModal();
    initPhotoMode();
    initTrafficDensity();
    initAudioVolume();
    initTopbarStates();
    initMinimapClick();
    initRetryButton();
    observeBootState();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
