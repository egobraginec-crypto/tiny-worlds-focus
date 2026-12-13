/* Tiny Worlds Focus - pure logic (no DOM, no network).
   Works in the browser (window.TWLogic) and in node (require('./logic.js')). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TWLogic = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var STRICT_LIMIT_MS = 10000;   // hidden for MORE than this -> crack
  var FAST_SPEED = 60;           // fast mode: 1 real second = 1 focus minute
  var DEFAULT_TOTAL_MIN = 600;   // a full world = 10 hours of focus
  var DEFAULT_PIECES = 150;      // pieces per world
  var PRESETS = [25, 50, 90];
  var WORLD_SIZES_MIN = [60, 300, 600, 1200];
  var CUSTOM_MAX_MIN = 180;
  var EPS = 1e-6;

  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
    'August', 'September', 'October', 'November', 'December'];

  function num(v, d) { return (typeof v === 'number' && isFinite(v)) ? v : d; }

  /* ---------- progress math ---------- */

  function secPerPiece(totalMin, pieces) {
    totalMin = num(totalMin, 0) > 0 ? totalMin : DEFAULT_TOTAL_MIN;
    pieces = num(pieces, 0) > 0 ? pieces : DEFAULT_PIECES;
    return totalMin * 60 / pieces;
  }

  /* Number of fully placed pieces for a total of focused seconds. */
  function piecesForSeconds(sec, totalMin, pieces) {
    pieces = num(pieces, 0) > 0 ? pieces : DEFAULT_PIECES;
    if (!(sec > 0)) return 0;
    var n = Math.floor(sec / secPerPiece(totalMin, pieces) + EPS);
    return n > pieces ? pieces : n;
  }

  /* Fraction [0,1) of the piece currently being built (1 when the world is complete). */
  function pieceProgress(sec, totalMin, pieces) {
    pieces = num(pieces, 0) > 0 ? pieces : DEFAULT_PIECES;
    if (!(sec > 0)) return 0;
    if (piecesForSeconds(sec, totalMin, pieces) >= pieces) return 1;
    var q = sec / secPerPiece(totalMin, pieces);
    var f = q - Math.floor(q + EPS);
    return f < 0 ? 0 : (f > 1 ? 1 : f);
  }

  /* Split voxelCount voxels (already in build order) into `pieces` contiguous ranges [start, end). */
  function pieceRanges(voxelCount, pieces) {
    var out = [];
    for (var i = 0; i < pieces; i++) {
      out.push([Math.floor(i * voxelCount / pieces), Math.floor((i + 1) * voxelCount / pieces)]);
    }
    return out;
  }

  /* Index (exclusive) of the last voxel shown when n pieces are placed. */
  function voxelEnd(n, voxelCount, pieces) {
    if (n <= 0) return 0;
    if (n >= pieces) return voxelCount;
    return Math.floor(n * voxelCount / pieces);
  }

  /* Build order: part (story order), then optional ring/order key, then layer, then rows. */
  function compareBuildOrder(a, b) {
    return (a.part - b.part) || ((a.ord || 0) - (b.ord || 0)) ||
      ((a.z + (a.dz || 0)) - (b.z + (b.dz || 0))) ||
      (a.y - b.y) || (a.x - b.x) || ((a.seq || 0) - (b.seq || 0));
  }

  /* Painter order for an isometric grid: back to front by x+y+z. */
  function comparePaint(a, b) {
    return ((a.x + a.y + a.z) - (b.x + b.y + b.z)) ||
      ((a.dz || 0) - (b.dz || 0)) || (a.z - b.z) || ((a.seq || 0) - (b.seq || 0));
  }

  function goalStats(goal, pieces) {
    pieces = pieces || DEFAULT_PIECES;
    var real = num(goal && goal.realSec, 0), fast = num(goal && goal.fastSec, 0);
    var totalMin = num(goal && goal.totalMin, DEFAULT_TOTAL_MIN) || DEFAULT_TOTAL_MIN;
    var total = real + fast;
    return {
      realSec: real, fastSec: fast, totalSec: total, totalMin: totalMin,
      targetSec: totalMin * 60,
      pieces: piecesForSeconds(total, totalMin, pieces),
      progress: pieceProgress(total, totalMin, pieces),
      fraction: Math.min(1, total / (totalMin * 60)),
      complete: total >= totalMin * 60 - EPS,
      demo: fast > 0
    };
  }

  /* ---------- timer + strict mode ---------- */

  /* Advance a session by dtMs of real time, at `speed`, capped by session target and room left in the world. */
  function advance(sessionSec, dtMs, speed, targetSec, roomSec) {
    var dt = Math.max(0, num(dtMs, 0)) / 1000 * (num(speed, 1) || 1);
    var v = sessionSec + dt;
    if (typeof targetSec === 'number' && v > targetSec) v = targetSec;
    if (typeof roomSec === 'number' && v > roomSec) v = roomSec;
    return v;
  }

  function shouldCrack(strict, hiddenMs, limitMs) {
    var lim = typeof limitMs === 'number' ? limitMs : STRICT_LIMIT_MS;
    return !!strict && num(hiddenMs, 0) > lim;
  }

  /* After a crack: keep session progress only up to the last placed piece.
     Progress from earlier sessions (baseSec) is never taken away. Returns kept session seconds. */
  function crackKeepSeconds(baseSec, sessionSec, spp) {
    var total = baseSec + sessionSec;
    var boundary = Math.floor(total / spp + EPS) * spp;
    if (boundary > total) boundary = total;
    var keep = Math.max(baseSec, boundary) - baseSec;
    if (keep < 0) keep = 0;
    if (keep > sessionSec) keep = sessionSec;
    return keep;
  }

  /* What gets written to storage mid-session: in strict mode only whole pieces count,
     so closing the tab mid-piece behaves like leaving it. */
  function saveableSessionSec(strict, baseSec, sessionSec, spp) {
    return strict ? crackKeepSeconds(baseSec, sessionSec, spp) : sessionSec;
  }

  /* Decide what happens when the tab becomes visible again.
     o: {running, strict, hiddenMs, speed, baseSec, sessionSec, targetSec, roomSec, spp} */
  function resolveReturn(o) {
    if (!o.running) return { cracked: false, sessionSec: o.sessionSec, lostSec: 0 };
    if (shouldCrack(o.strict, o.hiddenMs)) {
      var keep = crackKeepSeconds(o.baseSec, o.sessionSec, o.spp);
      return { cracked: true, sessionSec: keep, lostSec: o.sessionSec - keep };
    }
    return {
      cracked: false,
      sessionSec: advance(o.sessionSec, o.hiddenMs, o.speed, o.targetSec, o.roomSec),
      lostSec: 0
    };
  }

  function clampCustomMinutes(v) {
    var n = typeof v === 'number' ? Math.round(v) : parseInt(String(v), 10);
    if (!isFinite(n) || n < 1) return null;
    return n > CUSTOM_MAX_MIN ? CUSTOM_MAX_MIN : n;
  }

  /* ---------- formatting ---------- */

  function formatHM(sec) {
    var m = Math.floor(Math.max(0, num(sec, 0)) / 60 + EPS);
    return Math.floor(m / 60) + ' h ' + (m % 60) + ' min';
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function formatClock(sec) {
    var s = Math.max(0, Math.ceil(num(sec, 0) - EPS));
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    return h > 0 ? h + ':' + pad2(m) + ':' + pad2(r) : m + ':' + pad2(r);
  }

  function monthYear(date) {
    var d = date instanceof Date ? date : new Date(date);
    return MONTHS[d.getMonth()] + ' ' + d.getFullYear();
  }

  function formatDate(ts) {
    var d = new Date(ts);
    return MONTHS[d.getMonth()].slice(0, 3) + ' ' + d.getDate() + ', ' + d.getFullYear();
  }

  function cleanName(s) {
    var t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    if (t.length > 40) t = t.slice(0, 40).trim();
    return t || 'My focus';
  }

  /* Caption for exports. Any fast-mode progress => "demo speed", never real hours.
     fraction (0..1) is used while the timelapse counter runs up. */
  function exportCaption(goal, date, fraction) {
    var real = num(goal && goal.realSec, 0), fast = num(goal && goal.fastSec, 0);
    var demo = fast > 0;
    var f = typeof fraction === 'number' ? Math.max(0, Math.min(1, fraction)) : 1;
    var first = demo ? 'demo speed' : formatHM(real * f) + ' focused';
    var parts = [first, cleanName(goal && goal.name), monthYear(date || new Date())];
    return { demo: demo, parts: parts, text: parts.join(' · ') };
  }

  return {
    STRICT_LIMIT_MS: STRICT_LIMIT_MS, FAST_SPEED: FAST_SPEED, DEFAULT_TOTAL_MIN: DEFAULT_TOTAL_MIN,
    DEFAULT_PIECES: DEFAULT_PIECES, PRESETS: PRESETS, WORLD_SIZES_MIN: WORLD_SIZES_MIN,
    CUSTOM_MAX_MIN: CUSTOM_MAX_MIN, MONTHS: MONTHS,
    secPerPiece: secPerPiece, piecesForSeconds: piecesForSeconds, pieceProgress: pieceProgress,
    pieceRanges: pieceRanges, voxelEnd: voxelEnd, compareBuildOrder: compareBuildOrder,
    comparePaint: comparePaint, goalStats: goalStats, advance: advance, shouldCrack: shouldCrack,
    crackKeepSeconds: crackKeepSeconds, saveableSessionSec: saveableSessionSec,
    resolveReturn: resolveReturn, clampCustomMinutes: clampCustomMinutes, formatHM: formatHM,
    formatClock: formatClock, monthYear: monthYear, formatDate: formatDate, cleanName: cleanName,
    exportCaption: exportCaption
  };
});
