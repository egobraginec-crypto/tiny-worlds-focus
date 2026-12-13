/* Tiny Worlds Focus - demo app UI. No network, no tracking. Progress lives in localStorage only. */
(function () {
  'use strict';
  var L = window.TWLogic, TW = window.TWWorlds;
  var PIECES = L.DEFAULT_PIECES;
  var KEY = 'tinyWorldsFocus.v1';
  var FONT = 'ui-rounded, "SF Pro Rounded", "Segoe UI", system-ui, -apple-system, Roboto, Arial, sans-serif';
  var WORLD_IDS = {};
  TW.LIST.forEach(function (w) { WORLD_IDS[w.id] = w; });

  function $(id) { return document.getElementById(id); }
  function el(tag, attrs, text) {
    var n = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      if (attrs[k] == null || attrs[k] === false) continue;
      if (k === 'class') n.className = attrs[k]; else n.setAttribute(k, attrs[k] === true ? '' : attrs[k]);
    }
    if (text != null) n.textContent = text;
    return n;
  }
  function num(v, d) { return typeof v === 'number' && isFinite(v) ? v : d; }

  /* ---------------- storage ---------------- */
  var memStore = null;
  function readStore() {
    try { var s = window.localStorage.getItem(KEY); return s ? JSON.parse(s) : null; }
    catch (e) { return memStore; }
  }
  function writeStore(d) {
    try { window.localStorage.setItem(KEY, JSON.stringify(d)); }
    catch (e) { memStore = JSON.parse(JSON.stringify(d)); }
  }
  function normalize(d) {
    d = d && typeof d === 'object' ? d : {};
    var goals = Array.isArray(d.goals) ? d.goals.filter(function (g) { return g && typeof g.id === 'string'; }) : [];
    goals.forEach(function (g) {
      g.name = L.cleanName(g.name);
      if (!WORLD_IDS[g.world]) g.world = 'island';
      g.realSec = Math.max(0, num(g.realSec, 0));
      g.fastSec = Math.max(0, num(g.fastSec, 0));
      if (L.WORLD_SIZES_MIN.indexOf(g.totalMin) < 0) g.totalMin = L.DEFAULT_TOTAL_MIN;
      g.createdAt = num(g.createdAt, Date.now());
      g.finishedAt = typeof g.finishedAt === 'number' ? g.finishedAt : null;
    });
    var s = d.settings || {};
    var preset = ['25', '50', '90', 'custom'].indexOf(String(s.preset)) >= 0 ? String(s.preset) : '25';
    return {
      v: 1, goals: goals, activeId: typeof d.activeId === 'string' ? d.activeId : null,
      settings: {
        strict: s.strict !== false, fast: !!s.fast, sound: !!s.sound, preset: preset,
        custom: L.clampCustomMinutes(s.custom) || 30,
        world: WORLD_IDS[s.world] ? s.world : 'island',
        size: L.WORLD_SIZES_MIN.indexOf(s.size) >= 0 ? s.size : L.DEFAULT_TOTAL_MIN
      }
    };
  }
  var data = normalize(readStore());
  function persist() { writeStore(data); }

  function goalById(id) { for (var i = 0; i < data.goals.length; i++) if (data.goals[i].id === id) return data.goals[i]; return null; }
  function activeGoal() { return data.activeId ? goalById(data.activeId) : null; }

  /* ---------------- sound (muted by default) ---------------- */
  var Sound = {
    ctx: null,
    ensure: function () {
      if (!this.ctx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        try { this.ctx = new AC(); } catch (e) { return null; }
      }
      if (this.ctx.state === 'suspended' && this.ctx.resume) {
        var p = this.ctx.resume(); if (p && p.catch) p.catch(function () {});
      }
      return this.ctx;
    },
    tone: function (c, f, t, vol, dur, type) {
      var o = c.createOscillator(), g = c.createGain();
      o.type = type; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 0.82, t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + dur + 0.03);
    },
    place: function () {
      if (!data.settings.sound) return;
      var c = this.ensure(); if (!c) return;
      var t = c.currentTime + 0.01;
      this.tone(c, 540, t, 0.11, 0.16, 'triangle');
      this.tone(c, 1080, t, 0.03, 0.09, 'sine');
    },
    crack: function () {
      if (!data.settings.sound) return;
      var c = this.ensure(); if (!c) return;
      var len = Math.floor(c.sampleRate * 0.3), buf = c.createBuffer(1, len, c.sampleRate), ch = buf.getChannelData(0);
      for (var i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
      var src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
      f.type = 'bandpass'; f.frequency.value = 1700; g.gain.value = 0.18;
      src.buffer = buf; src.connect(f); f.connect(g); g.connect(c.destination); src.start();
    },
    done: function () {
      if (!data.settings.sound) return;
      var c = this.ensure(); if (!c) return;
      var t = c.currentTime + 0.02, self = this;
      [523.25, 659.25, 783.99].forEach(function (f, i) { self.tone(c, f, t + i * 0.13, 0.08, 0.6, 'sine'); });
    }
  };

  /* ---------------- toast + modal ---------------- */
  var toastTimer = 0;
  function toast(msg) {
    var t = $('toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 3600);
  }

  var modalState = null;
  function openModal(o) {
    closeModal(true);
    modalState = { onClose: o.onClose || null, dismissable: o.dismissable !== false, lastFocus: document.activeElement };
    $('modalTitle').textContent = o.title || '';
    var body = $('modalBody'); body.textContent = '';
    (o.body || []).forEach(function (b) { body.appendChild(typeof b === 'string' ? el('p', null, b) : b); });
    setModalActions(o.actions || []);
    $('modal').hidden = false;
    var first = $('modalActions').querySelector('button, a');
    if (first) first.focus();
  }
  function setModalActions(list) {
    var box = $('modalActions'); box.textContent = '';
    list.forEach(function (a) {
      var n;
      if (a.href) {
        n = el('a', { class: 'btn ' + (a.cls || ''), href: a.href, download: a.download || null }, a.label);
      } else {
        n = el('button', { type: 'button', class: 'btn ' + (a.cls || '') }, a.label);
        n.addEventListener('click', function () { if (a.onClick) a.onClick(); else closeModal(); });
      }
      if (a.id) n.id = a.id;
      box.appendChild(n);
    });
  }
  function closeModal(silent) {
    if (!modalState) return;
    var st = modalState; modalState = null;
    $('modal').hidden = true;
    if (st.onClose) st.onClose();
    if (!silent && st.lastFocus && st.lastFocus.focus) { try { st.lastFocus.focus(); } catch (e) { /* ignore */ } }
  }
  $('modal').addEventListener('click', function (e) { if (e.target === $('modal') && modalState && modalState.dismissable) closeModal(); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && modalState && modalState.dismissable) { closeModal(); return; }
    if (e.key === 'Tab' && modalState) {
      // keep keyboard focus inside the open dialog
      var f = $('modal').querySelectorAll('button, a[href], video');
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1], inside = $('modal').contains(document.activeElement);
      if (e.shiftKey && (document.activeElement === first || !inside)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (document.activeElement === last || !inside)) { e.preventDefault(); first.focus(); }
    }
  });

  /* ---------------- screens ---------------- */
  var screen = 'home';
  function show(name) {
    screen = name;
    ['home', 'world', 'shelf'].forEach(function (s) { $('screen-' + s).hidden = s !== name; });
    $('navHome').setAttribute('aria-current', name === 'home' ? 'page' : 'false');
    $('navShelf').setAttribute('aria-current', name === 'shelf' ? 'page' : 'false');
    window.scrollTo(0, 0);
    if (name === 'home') renderHome();
    if (name === 'shelf') renderShelf();
    if (name === 'world') { setupScene(); renderWorldUI(); startLoop(); }
  }
  function guardNav(target) {
    if (session) { toast('Pause and end the session first, or keep going.'); return; }
    show(target);
  }
  $('navHome').addEventListener('click', function () { guardNav('home'); });
  $('navShelf').addEventListener('click', function () { guardNav('shelf'); });

  /* static thumbnail of a world */
  function drawThumb(canvas, worldId, pieces) {
    var r = canvas.getBoundingClientRect();
    var w = Math.max(60, Math.round(r.width || 110)), h = Math.max(60, Math.round(r.height || w * 1.1));
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    var sc = TW.createScene(worldId);
    sc.layout(w, h, dpr, { x: w * 0.02, y: h * 0.03, w: w * 0.96, h: h * 0.94 });
    sc.placeTo(pieces, 0, false); sc.update(0);
    sc.draw(canvas.getContext('2d'), 2.2, { now: 0 });
  }

  /* ---------------- home ---------------- */
  var pickersDrawn = false;
  function renderHome() {
    var wp = $('worldPick');
    if (!wp.childElementCount) {
      TW.LIST.forEach(function (w) {
        var btn = el('button', { type: 'button', class: 'wp', role: 'radio', 'data-id': w.id, 'aria-label': w.name + ': ' + w.tagline });
        btn.appendChild(el('canvas', { 'aria-hidden': 'true' }));
        btn.appendChild(el('span', { class: 'wp-name' }, w.name));
        btn.addEventListener('click', function () { data.settings.world = w.id; persist(); updatePick(); });
        wp.appendChild(btn);
      });
      var sp = $('sizePick');
      L.WORLD_SIZES_MIN.forEach(function (m) {
        var b = el('button', { type: 'button', role: 'radio', 'data-min': String(m) }, (m / 60) + ' h' + (m === 60 ? ' (quick)' : ''));
        b.addEventListener('click', function () { data.settings.size = m; persist(); updatePick(); });
        sp.appendChild(b);
      });
    }
    updatePick();
    if (!pickersDrawn) {
      pickersDrawn = true;
      requestAnimationFrame(function () {
        Array.prototype.forEach.call(wp.querySelectorAll('.wp'), function (b) { drawThumb(b.querySelector('canvas'), b.getAttribute('data-id'), PIECES); });
      });
    }
    renderGoalList();
  }
  function updatePick() {
    Array.prototype.forEach.call($('worldPick').children, function (b) { b.setAttribute('aria-checked', String(b.getAttribute('data-id') === data.settings.world)); });
    Array.prototype.forEach.call($('sizePick').children, function (b) { b.setAttribute('aria-checked', String(+b.getAttribute('data-min') === data.settings.size)); });
  }
  function goalLine(g) {
    var st = L.goalStats(g, PIECES);
    var s = WORLD_IDS[g.world].name + ' · ' + L.formatHM(st.realSec) + ' of ' + (g.totalMin / 60) + ' h';
    if (st.fastSec > 0) s += ' · includes demo speed';
    return s;
  }
  function renderGoalList() {
    var list = $('goalList'); list.textContent = '';
    var open = data.goals.filter(function (g) { return !g.finishedAt; }).sort(function (a, b) { return b.createdAt - a.createdAt; });
    $('progressWrap').hidden = open.length === 0;
    open.forEach(function (g) {
      var st = L.goalStats(g, PIECES);
      var li = el('li', { class: 'goal-item' });
      var txt = el('div');
      txt.appendChild(el('div', { class: 'gi-name' }, g.name));
      txt.appendChild(el('div', { class: 'gi-sub' }, goalLine(g)));
      var acts = el('div', { class: 'gi-actions' });
      var openBtn = el('button', { type: 'button', class: 'btn small' }, 'Open');
      openBtn.addEventListener('click', function () { openGoal(g.id); });
      var delBtn = el('button', { type: 'button', class: 'btn small ghost', 'aria-label': 'Delete ' + g.name }, 'Delete');
      delBtn.addEventListener('click', function () { confirmDelete(g); });
      acts.appendChild(openBtn); acts.appendChild(delBtn);
      var meter = el('div', { class: 'mini-meter' }); var fill = el('span'); fill.style.width = (st.fraction * 100).toFixed(1) + '%'; meter.appendChild(fill);
      li.appendChild(txt); li.appendChild(acts); li.appendChild(meter);
      list.appendChild(li);
    });
  }
  function confirmDelete(g) {
    openModal({
      title: 'Delete this world?',
      body: ['"' + g.name + '" and its progress will be removed from this browser. This cannot be undone.'],
      actions: [
        { label: 'Cancel' },
        { label: 'Delete', cls: 'danger solid', onClick: function () {
          data.goals = data.goals.filter(function (x) { return x.id !== g.id; });
          if (data.activeId === g.id) data.activeId = null;
          persist(); closeModal(); renderHome(); toast('World deleted.');
        } }
      ]
    });
  }
  $('goalName').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('btnCreate').click(); });
  $('btnCreate').addEventListener('click', function () {
    var g = {
      id: 'g' + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36),
      name: L.cleanName($('goalName').value), world: data.settings.world, totalMin: data.settings.size,
      realSec: 0, fastSec: 0, createdAt: Date.now(), finishedAt: null
    };
    data.goals.push(g);
    $('goalName').value = '';
    openGoal(g.id);
  });
  function openGoal(id) {
    data.activeId = id; persist();
    show('world');
  }

  /* ---------------- world screen ---------------- */
  var canvas = $('worldCanvas'), ctx = canvas.getContext('2d');
  var scene = null, sceneGoalId = null, cssW = 0, cssH = 0, curDpr = 0, rafId = 0, lastDraw = 0;
  var reduceMQ = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  function reducedMotion() { return !!(reduceMQ && reduceMQ.matches); }

  function liveTotals(g) {
    var real = g.realSec, fast = g.fastSec;
    if (session && session.goalId === g.id) {
      real = session.baseReal + (session.mode === 'real' ? session.sessionSec : 0);
      fast = session.baseFast + (session.mode === 'fast' ? session.sessionSec : 0);
    }
    return L.goalStats({ realSec: real, fastSec: fast, totalMin: g.totalMin, name: g.name }, PIECES);
  }

  function setupScene() {
    var g = activeGoal();
    if (!g) { show('home'); return; }
    if (!scene || sceneGoalId !== g.id) {
      scene = TW.createScene(g.world);
      sceneGoalId = g.id;
      $('stage').style.background = scene.world.sky[0];
      cssW = 0;
      sizeCanvas();
      scene.placeTo(liveTotals(g).pieces, performance.now(), false);
    } else sizeCanvas();
  }
  function sizeCanvas() {
    var r = $('stage').getBoundingClientRect();
    var w = Math.round(r.width), h = Math.round(r.height);
    if (!w || !h || !scene) return;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    if (w === cssW && h === cssH && dpr === curDpr) return;
    cssW = w; cssH = h; curDpr = dpr;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    lastDraw = 0; // resizing clears the canvas: redraw on the next frame
    scene.layout(w, h, dpr);
  }
  function ghostInfo() {
    var g = activeGoal();
    if (!session || !g || session.goalId !== g.id) return null;
    var st = liveTotals(g);
    if (st.complete) return null;
    return { piece: st.pieces, prog: st.progress };
  }
  function loop(now) {
    rafId = 0;
    if (screen !== 'world' || !scene || document.hidden) return;
    rafId = requestAnimationFrame(loop);
    sizeCanvas();
    if (scene.update(now)) Sound.place();
    var reduce = reducedMotion();
    // full frame rate only while a piece lands or cracks; ambient scene at about 15 fps
    // (reduced motion: the scene is static, so redraw rarely)
    if (!scene.busy() && lastDraw && now - lastDraw < (reduce ? 500 : 66)) return;
    lastDraw = now;
    scene.draw(ctx, reduce ? 2 : now / 1000, { now: now, ghost: ghostInfo() });
  }
  function startLoop() { if (!rafId && screen === 'world') rafId = requestAnimationFrame(loop); }

  function selectedMinutes() {
    return data.settings.preset === 'custom' ? (L.clampCustomMinutes($('customMin').value) || data.settings.custom) : +data.settings.preset;
  }

  // presets
  (function buildPresets() {
    var box = $('presets');
    L.PRESETS.map(String).concat(['custom']).forEach(function (p) {
      var b = el('button', { type: 'button', role: 'radio', 'data-p': p }, p === 'custom' ? 'Custom' : p + ' min');
      b.addEventListener('click', function () { data.settings.preset = p; persist(); renderWorldUI(); });
      box.appendChild(b);
    });
    $('customMin').value = String(data.settings.custom);
    $('customMin').addEventListener('change', function () {
      var v = L.clampCustomMinutes(this.value) || data.settings.custom;
      this.value = String(v); data.settings.custom = v; persist(); renderWorldUI();
    });
    $('customMin').addEventListener('input', function () { if (!session) renderWorldUI(); });
  })();

  // toggles
  $('optStrict').checked = data.settings.strict;
  $('optFast').checked = data.settings.fast;
  $('optSound').checked = data.settings.sound;
  $('optStrict').addEventListener('change', function () { data.settings.strict = this.checked; persist(); renderWorldUI(); });
  $('optFast').addEventListener('change', function () {
    data.settings.fast = this.checked; persist(); renderWorldUI();
    toast(this.checked ? 'Fast mode on: time runs 60x. These minutes are marked as demo speed.' : 'Fast mode off: real time.');
  });
  $('optSound').addEventListener('change', function () {
    data.settings.sound = this.checked; persist();
    if (this.checked) { Sound.ensure(); Sound.place(); }
  });

  function renderWorldUI() {
    var g = activeGoal();
    if (!g || screen !== 'world') return;
    var st = liveTotals(g), world = WORLD_IDS[g.world];
    $('goalTitle').textContent = g.name;
    $('goalSub').textContent = world.name + ' · finishes at ' + (g.totalMin / 60) + ' h';
    $('goalHours').textContent = L.formatHM(st.realSec);
    $('goalHoursNote').textContent = st.fastSec > 0 ? 'real focus · plus ' + L.formatHM(st.fastSec) + ' demo speed' : 'real focus in total';
    $('meterFill').style.width = (st.fraction * 100).toFixed(1) + '%';
    $('pieceBadge').textContent = st.complete ? 'World complete' : 'Piece ' + st.pieces + ' of ' + PIECES;
    var fastNow = session ? session.mode === 'fast' : data.settings.fast;
    $('fastBadge').hidden = !fastNow;

    var spp = L.secPerPiece(g.totalMin, PIECES);
    if (session) {
      $('clock').textContent = L.formatClock(session.targetSec - session.sessionSec);
      var m = Math.floor(session.sessionSec / 60 + 1e-6);
      var nextIn = (1 - st.progress) * spp;
      var demo = session.mode === 'fast' ? ' (demo speed)' : '';
      $('clockSub').textContent = (session.running ? '' : 'Paused · ') + 'This session: ' + m + ' min focused' + demo +
        (st.complete ? '' : ' · next piece in ' + L.formatClock(nextIn));
    } else if (st.complete) {
      $('clock').textContent = 'Done';
      $('clockSub').textContent = 'This world is complete and sits on your shelf.';
    } else {
      var mins = selectedMinutes();
      $('clock').textContent = L.formatClock(mins * 60);
      var est = Math.floor(mins * 60 / spp);
      $('clockSub').textContent = 'One piece every ' + Math.round(spp / 60 * 10) / 10 + ' min of focus · about ' + est + ' new piece' + (est === 1 ? '' : 's') + ' in this session';
    }

    Array.prototype.forEach.call($('presets').children, function (b) {
      b.setAttribute('aria-checked', String(b.getAttribute('data-p') === data.settings.preset));
      b.disabled = !!session;
    });
    $('customRow').hidden = data.settings.preset !== 'custom';
    $('customMin').disabled = !!session;

    $('btnStart').hidden = !!session;
    $('btnStart').disabled = st.complete;
    $('btnPause').hidden = !session;
    $('btnPause').textContent = session && !session.running ? 'Resume' : 'Pause';
    $('btnEnd').hidden = !session;
    ['optStrict', 'optFast'].forEach(function (id) { $(id).disabled = !!session; });
    $('lockNote').hidden = !session;
    $('btnExport').disabled = !!session || st.totalSec <= 0;
    syncWake();
  }

  /* keep the screen on while a session runs (Screen Wake Lock API; no-op where unsupported) */
  var wakeSentinel = null, wakePending = false;
  function syncWake() {
    if (!('wakeLock' in navigator)) return;
    var want = !!(session && session.running && !document.hidden);
    if (want && !wakeSentinel && !wakePending) {
      wakePending = true;
      navigator.wakeLock.request('screen').then(function (w) {
        wakePending = false;
        if (!(session && session.running)) { w.release(); return; }
        wakeSentinel = w;
        w.addEventListener('release', function () { if (wakeSentinel === w) wakeSentinel = null; });
      }).catch(function () { wakePending = false; });
    } else if (!want && wakeSentinel) {
      var w = wakeSentinel; wakeSentinel = null; w.release().catch(function () {});
    }
  }

  /* ---------------- sessions ---------------- */
  var session = null;

  function startSession() {
    var g = activeGoal();
    if (!g || session) return;
    var st = L.goalStats(g, PIECES);
    if (st.complete) return;
    var fast = data.settings.fast;
    session = {
      goalId: g.id, mode: fast ? 'fast' : 'real', speed: fast ? L.FAST_SPEED : 1,
      targetSec: selectedMinutes() * 60, sessionSec: 0, baseReal: g.realSec, baseFast: g.fastSec,
      roomSec: st.targetSec - st.totalSec, spp: L.secPerPiece(g.totalMin, PIECES),
      running: true, lastTick: performance.now(), hiddenAt: null, lastSave: Date.now(), piecesAtStart: st.pieces
    };
    if (data.settings.sound) Sound.ensure(); // unlock audio inside the tap
    renderWorldUI();
  }
  function baseSec() { return session.baseReal + session.baseFast; }
  function accrue() {
    var now = performance.now();
    session.sessionSec = L.advance(session.sessionSec, now - session.lastTick, session.speed, session.targetSec, session.roomSec);
    session.lastTick = now;
  }
  function tick() {
    if (!session || !session.running || document.hidden) return;
    accrue();
    afterProgress();
  }
  function afterProgress() {
    var g = goalById(session.goalId);
    if (!g) { session = null; return; }
    var st = liveTotals(g);
    if (scene && sceneGoalId === g.id) scene.placeTo(st.pieces, performance.now(), screen === 'world' && !reducedMotion());
    if (Date.now() - session.lastSave > 5000) persistSession();
    if (session.sessionSec >= session.targetSec - 1e-6 || session.sessionSec >= session.roomSec - 1e-6) finishSession(true);
    else renderWorldUI();
  }
  function persistSession() {
    if (!session) return;
    var g = goalById(session.goalId);
    if (!g) return;
    var keep = L.saveableSessionSec(data.settings.strict, baseSec(), session.sessionSec, session.spp);
    if (session.mode === 'real') g.realSec = session.baseReal + keep; else g.fastSec = session.baseFast + keep;
    session.lastSave = Date.now();
    persist();
  }
  function finishSession(reachedEnd) {
    if (!session) return;
    var s = session, g = goalById(s.goalId);
    session = null;
    if (!g) return;
    if (s.mode === 'real') g.realSec = s.baseReal + s.sessionSec; else g.fastSec = s.baseFast + s.sessionSec;
    var st = L.goalStats(g, PIECES);
    var placed = st.pieces - s.piecesAtStart;
    var justFinished = st.complete && !g.finishedAt;
    if (justFinished) g.finishedAt = Date.now();
    persist();
    renderWorldUI();
    var mins = Math.floor(s.sessionSec / 60 + 1e-6);
    if (justFinished) {
      Sound.done();
      openModal({
        title: 'World complete',
        body: ['"' + g.name + '" is finished with ' + L.formatHM(g.realSec) + ' of real focus' +
          (g.fastSec > 0 ? ', plus demo-speed time from fast mode.' : '.') + ' It is on your shelf now.'],
        actions: [
          { label: 'Make timelapse', cls: 'primary', onClick: function () { closeModal(true); openExport(g); } },
          { label: 'See shelf', onClick: function () { closeModal(true); show('shelf'); } }
        ]
      });
    } else if (reachedEnd) {
      Sound.done();
      toast('Session done: ' + mins + ' min focused' + (s.mode === 'fast' ? ' (demo speed)' : '') + ', ' + placed + ' piece' + (placed === 1 ? '' : 's') + ' placed.');
    } else {
      toast('Session ended: ' + mins + ' min counted' + (s.mode === 'fast' ? ' (demo speed)' : '') + '.');
    }
  }

  $('btnStart').addEventListener('click', startSession);
  $('btnPause').addEventListener('click', function () {
    if (!session) return;
    if (session.running) { accrue(); session.running = false; persistSession(); }
    else { session.running = true; session.lastTick = performance.now(); }
    renderWorldUI();
  });
  $('btnEnd').addEventListener('click', function () {
    if (!session) return;
    if (session.running) accrue();
    finishSession(false);
  });

  setInterval(tick, 250);

  function secondsText(ms) {
    var s = Math.round(ms / 1000);
    return s < 120 ? s + ' seconds' : Math.round(s / 60) + ' minutes';
  }
  function lostText(sec) {
    var m = Math.round(sec / 60);
    return m < 1 ? 'less than a minute' : m + ' min';
  }

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      if (session && session.running) { accrue(); session.hiddenAt = Date.now(); persistSession(); }
      return;
    }
    if (session && session.hiddenAt != null) {
      var hiddenMs = Date.now() - session.hiddenAt;
      session.hiddenAt = null;
      var r = L.resolveReturn({
        running: session.running, strict: data.settings.strict, hiddenMs: hiddenMs, speed: session.speed,
        baseSec: baseSec(), sessionSec: session.sessionSec, targetSec: session.targetSec,
        roomSec: session.roomSec, spp: session.spp
      });
      session.lastTick = performance.now();
      var g = activeGoal();
      if (r.cracked) {
        var crackPiece = g ? liveTotals(g).pieces : null;
        session.sessionSec = r.sessionSec;
        session.running = false;
        persistSession();
        // the hide handler may have crossed a piece boundary without syncing the scene: catch up first
        if (scene && g && sceneGoalId === g.id && crackPiece != null) scene.placeTo(crackPiece, performance.now(), false);
        if (scene && crackPiece != null) scene.crack(crackPiece, performance.now());
        Sound.crack();
        renderWorldUI();
        openModal({
          title: 'The piece cracked',
          body: [
            'You were away from this tab for ' + secondsText(hiddenMs) + '. Strict mode cracks the piece being built after 10 seconds away.',
            'Lost: ' + lostText(r.lostSec) + (session.mode === 'fast' ? ' (demo speed)' : '') + ' since your last placed piece. Everything already built is safe. The timer is paused.'
          ],
          actions: [
            { label: 'Resume focus', cls: 'primary', onClick: function () {
              closeModal();
              if (session) { session.running = true; session.lastTick = performance.now(); renderWorldUI(); }
            } },
            { label: 'End session', onClick: function () { closeModal(); finishSession(false); } }
          ]
        });
      } else {
        afterProgress();
      }
    }
    startLoop();
  });
  window.addEventListener('pagehide', function () { persistSession(); });

  /* ---------------- shelf ---------------- */
  function renderShelf() {
    var grid = $('shelfGrid'); grid.textContent = '';
    var done = data.goals.filter(function (g) { return g.finishedAt; }).sort(function (a, b) { return b.finishedAt - a.finishedAt; });
    if (!done.length) {
      grid.appendChild(el('div', { class: 'empty' }, 'No finished worlds yet. Finish one by focusing until it is complete. To see the whole flow quickly, pick the 1 h size and turn on fast mode.'));
    }
    var thumbs = [];
    done.forEach(function (g) {
      var card = el('article', { class: 'shelf-item' });
      var cv = el('canvas', { role: 'img', 'aria-label': WORLD_IDS[g.world].name + ' for ' + g.name });
      card.appendChild(cv);
      var body = el('div', { class: 'si-body' });
      body.appendChild(el('div', { class: 'si-name' }, g.name));
      body.appendChild(el('div', { class: 'si-sub' }, WORLD_IDS[g.world].name));
      body.appendChild(el('div', { class: 'si-sub' }, L.formatHM(g.realSec) + ' real focus'));
      if (g.fastSec > 0) body.appendChild(el('span', { class: 'demo-chip' }, 'includes demo speed'));
      body.appendChild(el('div', { class: 'si-sub' }, 'Finished ' + L.formatDate(g.finishedAt)));
      var b = el('button', { type: 'button', class: 'btn small' }, 'Timelapse');
      b.addEventListener('click', function () { openExport(g); });
      body.appendChild(b);
      card.appendChild(body);
      grid.appendChild(card);
      thumbs.push([cv, g.world]);
    });
    requestAnimationFrame(function () { thumbs.forEach(function (t) { drawThumb(t[0], t[1], PIECES); }); });
  }
  $('btnReset').addEventListener('click', function () {
    openModal({
      title: 'Reset all progress?',
      body: ['This deletes every world, finished or not, and all focus time stored in this browser. It cannot be undone.'],
      actions: [
        { label: 'Cancel' },
        { label: 'Delete everything', cls: 'danger solid', onClick: function () {
          session = null;
          data.goals = []; data.activeId = null;
          scene = null; sceneGoalId = null;
          persist(); closeModal(); renderShelf(); toast('All progress deleted.');
        } }
      ]
    });
  });

  /* ---------------- timelapse export ---------------- */
  var EW = 1080, EH = 1920;
  function canRecord() {
    return typeof window.MediaRecorder === 'function' &&
      typeof HTMLCanvasElement !== 'undefined' && typeof HTMLCanvasElement.prototype.captureStream === 'function';
  }
  function pickMime() {
    // H.264 level 4.0 (x028) is the lowest level that covers 1080x1920 at 30 fps
    var c = ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1.4D0028', 'video/mp4;codecs=avc1.420028', 'video/mp4;codecs=avc1', 'video/mp4',
      'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
    if (!window.MediaRecorder || typeof MediaRecorder.isTypeSupported !== 'function') return '';
    for (var i = 0; i < c.length; i++) { try { if (MediaRecorder.isTypeSupported(c[i])) return c[i]; } catch (e) { /* ignore */ } }
    return '';
  }
  function slug(s) { return (String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30)) || 'world'; }
  function fileName(ex, ext) {
    var d = ex.date;
    return 'tiny-worlds-' + slug(ex.goal.name) + '-' + d.getFullYear() + '-' + (d.getMonth() < 9 ? '0' : '') + (d.getMonth() + 1) + '.' + ext;
  }
  function roundRect(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y); c.lineTo(x + w - r, y); c.arcTo(x + w, y, x + w, y + r, r);
    c.lineTo(x + w, y + h - r); c.arcTo(x + w, y + h, x + w - r, y + h, r);
    c.lineTo(x + r, y + h); c.arcTo(x, y + h, x, y + h - r, r);
    c.lineTo(x, y + r); c.arcTo(x, y, x + r, y, r); c.closePath();
  }
  function fitFont(c, text, maxW, size, weight) {
    var s = size;
    do { c.font = weight + ' ' + s + 'px ' + FONT; s -= 2; } while (c.measureText(text).width > maxW && s > 20);
  }
  function drawExportFrame(ex, t, frac, now) {
    var c = ex.ctx, world = ex.scene.world, light = world.textOnSky === 'light';
    ex.scene.draw(c, t, { now: now });
    c.textAlign = 'center'; c.textBaseline = 'alphabetic';
    c.fillStyle = light ? 'rgba(255,248,236,0.9)' : 'rgba(31,42,40,0.82)';
    c.font = '700 46px ' + FONT;
    c.fillText(world.name, EW / 2, 150);
    var cap = L.exportCaption(ex.goal, ex.date, frac);
    roundRect(c, 80, 1470, 920, 240, 40);
    c.fillStyle = 'rgba(251,247,239,0.94)'; c.fill();
    var line1 = cap.parts[0], line2 = cap.parts.slice(1).join(' · ');
    c.fillStyle = '#1F2A28'; fitFont(c, line1, 840, 86, 800); c.fillText(line1, EW / 2, 1585);
    c.fillStyle = '#56605B'; fitFont(c, line2, 840, 46, 600); c.fillText(line2, EW / 2, 1662);
    c.fillStyle = light ? 'rgba(255,248,236,0.72)' : 'rgba(31,42,40,0.6)';
    c.font = '600 32px ' + FONT;
    c.fillText('Tiny Worlds Focus', EW / 2, 1852);
  }

  function openExport(goal) {
    if (session) { toast('End the session first.'); return; }
    var st = L.goalStats(goal, PIECES);
    if (st.totalSec <= 0) { toast('Focus for a few minutes first, then make a timelapse.'); return; }
    var cv = document.createElement('canvas'); cv.width = EW; cv.height = EH;
    var ex = { goal: goal, stats: st, canvas: cv, ctx: cv.getContext('2d'), scene: TW.createScene(goal.world), date: new Date(goal.finishedAt || Date.now()), url: null, rec: null, raf: 0, closed: false };
    ex.scene.layout(EW, EH, 1, { x: 40, y: 230, w: 1000, h: 1190 });
    ex.scene.setTiming({ dur: 320, stagger: 14, gap: 45, puff: 200 }, 8);
    ex.scene.placeTo(st.pieces, 0, false); ex.scene.update(0);
    drawExportFrame(ex, 2.0, 1, 0);
    var wrap = el('div', { class: 'export-preview' }); wrap.appendChild(cv);
    var status = el('p', { class: 'export-status' }, canRecord() ? 'About 10 seconds, 1080 x 1920, from empty to now.' : 'This browser cannot record video here. You can save the final frame as a PNG image.');
    var cap = L.exportCaption(goal, ex.date, 1);
    var note = el('p', { class: 'fine' }, cap.demo
      ? 'This world includes fast-mode progress, so the video says "demo speed" instead of hours.'
      : 'The time shown is your real focused time for this goal: ' + L.formatHM(goal.realSec) + '.');
    ex.status = status; ex.wrap = wrap;
    openModal({ title: 'Timelapse', body: [wrap, status, note], actions: exportActions(ex), onClose: function () { cleanupExport(ex); } });
  }
  function exportActions(ex) {
    var a = [];
    if (canRecord()) a.push({ label: 'Record video', cls: 'primary', onClick: function () { startRecording(ex); } });
    a.push({ label: 'Save PNG', onClick: function () { savePng(ex); } });
    a.push({ label: 'Close', cls: 'ghost' });
    return a;
  }
  function cleanupExport(ex) {
    ex.closed = true;
    if (ex.raf) cancelAnimationFrame(ex.raf);
    if (ex.rec && ex.rec.state === 'recording') { try { ex.rec.stop(); } catch (e) { /* ignore */ } }
    if (ex.url) { var u = ex.url; ex.url = null; setTimeout(function () { URL.revokeObjectURL(u); }, 1000); }
  }
  function offerFile(ex, blob, ext, label) {
    if (ex.closed) return;
    if (ex.url) URL.revokeObjectURL(ex.url);
    ex.url = URL.createObjectURL(blob);
    var name = fileName(ex, ext);
    var acts = [{ label: label, cls: 'primary', href: ex.url, download: name }];
    try {
      var file = new File([blob], name, { type: blob.type });
      if (navigator.canShare && navigator.share && navigator.canShare({ files: [file] })) {
        acts.push({ label: 'Share', onClick: function () { navigator.share({ files: [file], title: 'My tiny world' }).catch(function () {}); } });
      }
    } catch (e) { /* File constructor missing: skip share */ }
    if (canRecord()) acts.push({ label: ext === 'png' ? 'Record video' : 'Record again', onClick: function () { startRecording(ex); } });
    acts.push({ label: 'Close', cls: 'ghost' });
    setModalActions(acts);
  }
  function savePng(ex) {
    if (ex.raf) { cancelAnimationFrame(ex.raf); ex.raf = 0; }
    showCanvas(ex);
    ex.scene.placeTo(ex.stats.pieces, 0, false); ex.scene.update(0);
    drawExportFrame(ex, 2.0, 1, 0);
    ex.status.textContent = 'Final frame ready (1080 x 1920 PNG).';
    if (ex.canvas.toBlob) {
      ex.canvas.toBlob(function (b) { if (b) offerFile(ex, b, 'png', 'Download PNG'); }, 'image/png');
    } else {
      setModalActions([{ label: 'Download PNG', cls: 'primary', href: ex.canvas.toDataURL('image/png'), download: fileName(ex, 'png') }, { label: 'Close', cls: 'ghost' }]);
    }
  }
  function showCanvas(ex) {
    if (ex.canvas.parentNode !== ex.wrap) { ex.wrap.textContent = ''; ex.wrap.appendChild(ex.canvas); }
  }
  function startRecording(ex) {
    if (ex.closed || (ex.rec && ex.rec.state === 'recording')) return;
    showCanvas(ex);
    var stream = null, rec = null, mime = pickMime();
    try { stream = ex.canvas.captureStream(30); } catch (e) { stream = null; }
    if (stream) {
      try { rec = mime ? new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8000000 }) : new MediaRecorder(stream); }
      catch (e) { try { rec = new MediaRecorder(stream); } catch (e2) { rec = null; } }
    }
    if (!rec) { ex.status.textContent = 'Video recording is not available here, so here is the final frame as a PNG.'; savePng(ex); return; }
    ex.rec = rec;
    var chunks = [], failed = false;
    rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
    rec.onerror = function () {
      failed = true;
      if (ex.raf) { cancelAnimationFrame(ex.raf); ex.raf = 0; }
      try { if (rec.state !== 'inactive') rec.stop(); } catch (e) { /* ignore */ }
      if (!ex.closed) { ex.status.textContent = 'Recording failed, so here is the final frame as a PNG.'; savePng(ex); }
    };
    rec.onstop = function () {
      if (stream) stream.getTracks().forEach(function (tr) { tr.stop(); });
      if (ex.closed || failed) return; // after an error the PNG fallback stays; partial chunks are dropped
      var type = String(rec.mimeType || mime || 'video/webm').split(';')[0] || 'video/webm';
      var blob = new Blob(chunks, { type: type });
      if (!blob.size) { ex.status.textContent = 'The recording came out empty, so here is the final frame as a PNG.'; savePng(ex); return; }
      var ext = type.indexOf('mp4') >= 0 ? 'mp4' : 'webm';
      var url = URL.createObjectURL(blob);
      var v = el('video', { controls: true, playsinline: true, loop: true, muted: true, autoplay: true });
      v.muted = true; v.src = url;
      ex.wrap.textContent = ''; ex.wrap.appendChild(v);
      ex.status.textContent = 'Video ready (' + ext.toUpperCase() + ', about 10 s).' + (ext === 'webm' ? ' Some phones play WebM only in a browser; TikTok and Reels may need it converted to MP4.' : '');
      offerFile(ex, blob, ext, 'Download video');
      // the <video> keeps its own URL; release it when the modal closes
      var prevClose = modalState && modalState.onClose;
      if (modalState) modalState.onClose = function () { if (prevClose) prevClose(); setTimeout(function () { URL.revokeObjectURL(url); }, 1000); };
    };
    setModalActions([{ label: 'Stop', onClick: function () { if (rec.state === 'recording') { if (ex.raf) cancelAnimationFrame(ex.raf); ex.raf = 0; rec.stop(); } } }]);
    var DUR = 10000, B0 = 700, B1 = 8200, final = ex.stats.pieces;
    ex.scene.placeTo(0, 0, false); ex.scene.update(0);
    var t0 = performance.now();
    drawExportFrame(ex, t0 / 1000, 0, t0);
    try { rec.start(250); } catch (e) { ex.status.textContent = 'Recording could not start, so here is the final frame as a PNG.'; savePng(ex); return; }
    function step(now) {
      if (ex.closed) return;
      var elp = now - t0;
      var f = Math.max(0, Math.min(1, (elp - B0) / (B1 - B0)));
      var fe = f < 0.5 ? 2 * f * f : 1 - Math.pow(-2 * f + 2, 2) / 2;
      var n = Math.round(fe * final);
      ex.scene.placeTo(n, now, true); ex.scene.update(now);
      var frac = elp >= B1 ? 1 : (final > 0 ? n / final : fe);
      drawExportFrame(ex, now / 1000, frac, now);
      ex.status.textContent = 'Recording, ' + Math.max(0, Math.ceil((DUR - elp) / 1000)) + ' s left. Keep this tab open.';
      if (elp < DUR) ex.raf = requestAnimationFrame(step);
      else { ex.raf = 0; if (rec.state === 'recording') rec.stop(); }
    }
    ex.raf = requestAnimationFrame(step);
  }

  $('btnExport').addEventListener('click', function () { var g = activeGoal(); if (g) openExport(g); });

  /* ---------------- boot ---------------- */
  window.addEventListener('resize', function () { if (screen === 'world') { sizeCanvas(); } });
  show('home');
})();
