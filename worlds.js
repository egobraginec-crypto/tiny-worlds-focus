/* Tiny Worlds Focus - procedural voxel dioramas + isometric canvas renderer.
   No images, no fonts, no network. Depends on logic.js (TWLogic). */
(function (root, factory) {
  var L = root.TWLogic;
  if (!L && typeof require === 'function') L = require('./logic.js');
  var api = factory(L);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TWWorlds = api;
})(typeof self !== 'undefined' ? self : this, function (L) {
  'use strict';

  var G = 16;          // grid footprint
  var VZK = 1.05;      // cube height relative to half tile width
  var TAU = Math.PI * 2;

  /* ---------- color + random helpers ---------- */
  function hex(h) {
    h = String(h).replace('#', '');
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  function mul(c, f) { return [c[0] * f, c[1] * f, c[2] * f]; }
  function mix(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
  function cl8(v) { return v < 0 ? 0 : v > 255 ? 255 : Math.round(v); }
  function css(c, a) {
    return a == null ? 'rgb(' + cl8(c[0]) + ',' + cl8(c[1]) + ',' + cl8(c[2]) + ')'
      : 'rgba(' + cl8(c[0]) + ',' + cl8(c[1]) + ',' + cl8(c[2]) + ',' + a + ')';
  }
  function rng(seed) {
    var s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      var t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function easeOutBounce(p) {
    var n1 = 7.5625, d1 = 2.75;
    if (p < 1 / d1) return n1 * p * p;
    if (p < 2 / d1) { p -= 1.5 / d1; return n1 * p * p + 0.75; }
    if (p < 2.5 / d1) { p -= 2.25 / d1; return n1 * p * p + 0.9375; }
    p -= 2.625 / d1; return n1 * p * p + 0.984375;
  }

  /* ---------- voxel builder ---------- */
  function Builder(seed) {
    var vox = new Map(), part = 0, seq = 0, R = rng(seed);
    function pick(c) { return Array.isArray(c) ? c[Math.floor(R() * c.length)] : c; }
    var b = {
      R: R, pick: pick,
      part: function (p) { part = p; },
      set: function (x, y, z, col, o) {
        o = o || {};
        if (x < 0 || y < 0 || x >= G || y >= G || z < 0) return null;
        var key = x + ',' + y + ',' + z + (o.tag ? ':' + o.tag : '');
        vox.set(key, {
          key: key, x: x, y: y, z: z, col: hex(pick(col)),
          part: o.part != null ? o.part : part,
          h: o.h == null ? 1 : o.h, dz: o.dz || 0, ins: o.ins || 0,
          cl: o.cl ? hex(o.cl) : null, cr: o.cr ? hex(o.cr) : null,
          emit: !!o.emit, j: o.j == null ? 0.05 : o.j, ord: o.ord || 0, seq: seq++
        });
        return key;
      },
      get: function (x, y, z) { return vox.get(x + ',' + y + ',' + z) || null; },
      has: function (x, y, z) { return vox.has(x + ',' + y + ',' + z); },
      del: function (x, y, z) { vox.delete(x + ',' + y + ',' + z); },
      box: function (x0, y0, z0, x1, y1, z1, col, o) {
        for (var z = z0; z <= z1; z++) for (var y = y0; y <= y1; y++) for (var x = x0; x <= x1; x++) b.set(x, y, z, col, o);
      },
      list: function () { return Array.from(vox.values()); }
    };
    return b;
  }

  function faceColors(v, def) {
    var c = v.c, sh = def.shadow, li = def.light;
    var top = mix(mul(c, 1.05), li, 0.07);
    var left = v.emit ? mul(c, 0.95) : mix(mul(c, 0.84), sh, 0.08);
    var right = v.emit ? mul(c, 0.86) : mix(mul(c, 0.68), sh, 0.15);
    if (v.cl) left = mul(v.cl, 0.97);
    if (v.cr) right = mul(v.cr, 0.9);
    v.fT = [css(top), css(mul(top, 0.9)), css(mul(top, 0.8))];
    v.fL = css(left);
    v.fR = css(right);
    v.rim = v.emit ? 0.1 : 0.2;
  }

  function finalize(def, b) {
    var R = b.R, vox = b.list();
    vox.forEach(function (v) { v.c = mul(v.col, 1 + (R() - 0.5) * 2 * v.j); });
    vox.sort(L.compareBuildOrder);
    var index = {};
    vox.forEach(function (v, i) {
      v.bi = i;
      v.full = v.h === 1 && !v.ins && !v.dz;
      faceColors(v, def);
      index[v.key] = i;
    });
    def.vox = vox;
    def.draw = vox.slice().sort(L.comparePaint);
    def.ranges = L.pieceRanges(vox.length, def.pieces);
    def.piecePaint = def.ranges.map(function (r) { return vox.slice(r[0], r[1]).sort(L.comparePaint); });
    var maxZ = 0;
    vox.forEach(function (v) { maxZ = Math.max(maxZ, v.z + v.dz + v.h); });
    def.maxZ = maxZ;
    def.emitters.forEach(function (e) {
      e.reqBi = e.req ? (index[e.req] != null ? index[e.req] : Infinity) : -1;
    });
    def.index = index;
    return def;
  }

  /* ======================================================================
     World 1: Lighthouse Island
     ====================================================================== */
  function buildIsland() {
    var b = Builder(7), R = b.R, x, y, z;
    var cx = 7.6, cy = 7.4;
    function rad(th) { return 5.6 + 0.7 * Math.sin(3 * th + 0.6) + 0.35 * Math.sin(5 * th + 2.1) + 0.2 * Math.sin(7 * th + 0.4); }
    var SAND = ['#EAD5A3', '#E4CD98', '#EEDCAE'], GRASS = ['#86B55C', '#7DAD55', '#8FBD63'], HILL = ['#76A64F', '#6E9E49', '#7BAA53'];
    var ROCK = ['#9EA3A4', '#8E9597', '#A7ABAA'];
    b.part(0);
    for (x = 0; x < G; x++) for (y = 0; y < G; y++) {
      var dx = x + 0.5 - cx, dy = y + 0.5 - cy, d = Math.hypot(dx, dy), r = rad(Math.atan2(dy, dx));
      if (d < r) b.set(x, y, 0, SAND, { part: 0 });
      if (d < r - 1.25) b.set(x, y, 1, GRASS, { part: 1 });
      if (d < r - 1.6 && Math.hypot(x + 0.5 - 6.3, y + 0.5 - 6.2) < 2.9) b.set(x, y, 2, HILL, { part: 2 });
    }
    for (x = 5; x <= 7; x++) for (y = 5; y <= 7; y++) {
      b.set(x, y, 0, SAND, { part: 0 }); b.set(x, y, 1, GRASS, { part: 1 }); b.set(x, y, 2, HILL, { part: 2 });
    }
    for (x = 9; x <= 11; x++) for (y = 8; y <= 10; y++) {
      b.set(x, y, 0, SAND, { part: 0 }); b.set(x, y, 1, GRASS, { part: 1 }); b.del(x, y, 2);
    }
    var ground = {};
    function gtop(x, y) { return ground[x + ',' + y] || 0; }
    for (x = 0; x < G; x++) for (y = 0; y < G; y++) {
      for (z = 2; z >= 0; z--) if (b.has(x, y, z)) { ground[x + ',' + y] = z + 1; break; }
    }
    // path from the house door to the lighthouse door
    var used = {};
    [[10, 11], [9, 11], [8, 10], [8, 9], [8, 8], [8, 7], [8, 6]].forEach(function (p) {
      var g = gtop(p[0], p[1]);
      if (g >= 2) { var v = b.get(p[0], p[1], g - 1); if (v) v.col = hex(b.pick(['#D9C397', '#D2BB8C'])); used[p[0] + ',' + p[1]] = 1; }
    });
    // rocks on the beach and in the shallows
    b.part(3);
    for (x = 0; x < G; x++) for (y = 0; y < G; y++) {
      var g = gtop(x, y);
      if (g === 1 && R() < 0.12) b.set(x, y, 1, ROCK, { h: 0.55, ins: 0.08 });
      else if (g === 0 && R() < 0.1 && (gtop(x - 1, y) || gtop(x + 1, y) || gtop(x, y - 1) || gtop(x, y + 1)) && !(y >= 10 && x >= 10)) {
        b.set(x, y, 0, ROCK, { h: 0.45, ins: 0.1 });
      }
    }
    // lighthouse tower
    b.part(4);
    for (z = 3; z <= 12; z++) for (x = 5; x <= 7; x++) for (y = 5; y <= 7; y++) {
      b.set(x, y, z, (((z - 3) >> 1) % 2 === 1) ? '#CF5841' : '#F2EEE4', { j: 0.025 });
    }
    b.get(7, 6, 3).cr = hex('#5B3B2B'); b.get(7, 6, 4).cr = hex('#5B3B2B');
    b.get(6, 7, 8).cl = hex('#3F5E78'); b.get(7, 6, 10).cr = hex('#3F5E78'); b.get(6, 7, 11).cl = hex('#3F5E78');
    // gallery, lamp room, roof
    b.part(5);
    for (x = 4; x <= 8; x++) for (y = 4; y <= 8; y++) {
      if (x < 5 || x > 7 || y < 5 || y > 7) b.set(x, y, 13, '#3C4349', { h: 0.35, j: 0.02 });
    }
    [[4, 8], [8, 4], [8, 8], [6, 8], [8, 6]].forEach(function (p) { b.set(p[0], p[1], 13, '#3C4349', { tag: 'r', dz: 0.35, ins: 0.43, h: 0.55, j: 0 }); });
    for (z = 13; z <= 14; z++) for (x = 5; x <= 7; x++) for (y = 5; y <= 7; y++) {
      var corner = (x !== 6 && y !== 6);
      b.set(x, y, z, corner ? '#2E3338' : (x === 6 && y === 6 ? '#FFF3C4' : '#FFE6A0'), { emit: !corner, j: 0.02 });
    }
    b.box(5, 5, 15, 7, 7, 15, '#C4472F', { j: 0.03 });
    b.set(6, 6, 16, '#C4472F', { ins: 0.15, h: 0.75 });
    b.set(6, 6, 16, '#2E3338', { tag: 'f', dz: 0.75, ins: 0.42, h: 0.5, j: 0 });
    // keeper's house
    b.part(6);
    b.box(9, 8, 2, 11, 10, 3, ['#EFE5CF', '#EAE0C8'], { j: 0.03 });
    b.get(10, 10, 2).cl = hex('#6A4430');
    b.get(9, 10, 3).cl = hex('#5C88A8'); b.get(11, 9, 3).cr = hex('#5C88A8'); b.get(11, 9, 2).cr = hex('#5C88A8');
    b.part(7);
    b.box(9, 7, 4, 12, 11, 4, ['#4E6A82', '#56728A'], { h: 0.55, j: 0.03 });
    b.box(9, 8, 4, 12, 10, 4, ['#587690', '#4E6A82'], { tag: 'u', dz: 0.55, h: 0.55, j: 0.03 });
    b.box(9, 9, 5, 12, 9, 5, '#3F566B', { dz: 0.1, h: 0.5, j: 0.02 });
    b.set(11, 8, 5, '#A0523F', { dz: 0.1, ins: 0.08, h: 1.1, j: 0.03 });
    // trees
    b.part(8);
    var LEAF = ['#4E8B47', '#5A9A4E', '#457E41', '#63A353'], trees = [];
    [[3, 9], [4, 11], [10, 4], [12, 6], [3, 6], [11, 12], [2, 8], [4, 3], [6, 11], [12, 9], [9, 3]].forEach(function (p) {
      var tx = p[0], ty = p[1], g = gtop(tx, ty);
      if (trees.length >= 4 || g < 2 || b.has(tx, ty, g) || b.has(tx, ty, g + 1) || used[tx + ',' + ty]) return;
      for (var q = 0; q < trees.length; q++) if (Math.abs(trees[q][0] - tx) < 3 && Math.abs(trees[q][1] - ty) < 3) return;
      trees.push(p);
      used[tx + ',' + ty] = 1;
      b.set(tx, ty, g, '#7A5236', { ins: 0.33 });
      for (var ax = -1; ax <= 1; ax++) for (var ay = -1; ay <= 1; ay++) {
        var c = ax !== 0 && ay !== 0;
        if (c && R() < 0.55) continue;
        if (!b.has(tx + ax, ty + ay, g + 1)) b.set(tx + ax, ty + ay, g + 1, LEAF);
      }
      [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1]].forEach(function (q) {
        if (R() < 0.8 && !b.has(tx + q[0], ty + q[1], g + 2)) b.set(tx + q[0], ty + q[1], g + 2, LEAF);
      });
      b.set(tx, ty, g + 2, LEAF);
      if (R() < 0.6) b.set(tx, ty, g + 3, LEAF, { h: 0.7, ins: 0.12 });
    });
    // bushes + flowers
    b.part(9);
    for (x = 0; x < G; x++) for (y = 0; y < G; y++) {
      var gg = gtop(x, y);
      if (gg < 2 || b.has(x, y, gg) || used[x + ',' + y]) continue;
      var rr = R();
      if (rr < 0.07) b.set(x, y, gg, ['#5F9A4C', '#6BA556'], { h: 0.55, ins: 0.12 });
      else if (rr < 0.15) b.set(x, y, gg, ['#F2A0B0', '#F6D55C', '#FFFFFF', '#F2A0B0'], { h: 0.28, ins: 0.36, j: 0 });
    }
    // dock + boat
    b.part(10);
    var dockX = -1;
    for (x = 8; x < G; x++) if (gtop(x, 11) === 0 && gtop(x - 1, 11) > 0) { dockX = x; break; }
    if (dockX > 0) {
      for (var k = 0; k < 4 && dockX + k < G; k++) if (!b.has(dockX + k, 11, 0)) b.set(dockX + k, 11, 0, ['#A47B52', '#9A7149'], { h: 0.3 });
      if (dockX + 3 < G) b.set(dockX + 3, 11, 0, '#7D5A3A', { tag: 'p', dz: 0.3, ins: 0.42, h: 0.5, j: 0 });
    }
    b.part(11);
    var bx = dockX > 0 ? Math.min(dockX + 1, G - 2) : 12;
    if (gtop(bx, 13) === 0 && gtop(bx + 1, 13) === 0 && !b.has(bx, 13, 0) && !b.has(bx + 1, 13, 0)) {
      b.set(bx, 13, 0, '#B8483A', { h: 0.45, j: 0.02 });
      b.set(bx + 1, 13, 0, '#B8483A', { h: 0.45, j: 0.02 });
      b.set(bx + 1, 13, 0, '#F1ECE2', { tag: 'c', dz: 0.45, ins: 0.16, h: 0.42, j: 0 });
      b.set(bx, 13, 0, '#EDE7DA', { tag: 'm', dz: 0.45, ins: 0.44, h: 1.3, j: 0 });
    }
    // story order: ground around the lighthouse, lower tower, the rest of the island growing outward, upper tower...
    b.list().forEach(function (v) {
      if (v.part <= 2) {
        var d = Math.hypot(v.x + 0.5 - 6.5, v.y + 0.5 - 6.5);
        v.part = d < 2.6 ? 0 : 2;
        v.ord = Math.round(d * 1.5);
      } else if (v.part === 4 && v.z <= 7) v.part = 1;
    });

    return finalize({
      id: 'island', name: 'Lighthouse Island', tagline: 'Sea, sand and a lamp that turns', pieces: L.DEFAULT_PIECES,
      sky: ['#8FC8D8', '#C9E3E3', '#F7E2BF'], textOnSky: 'dark',
      light: [255, 244, 214], shadow: [44, 78, 112],
      plinth: { col: '#6D4B35', trim: '#8C6547', depth: 2.3 },
      water: { depth: 1.2, top: ['#86CAD0', '#4FA2B0'], left: ['#4E9DAA', '#2C6E80'], right: ['#3F8A99', '#245E6E'] },
      sun: true, clouds: { rgb: '255,255,255', alpha: 0.75, n: 4 }, gulls: true,
      headroom: 1.4,
      emitters: [
        { type: 'beam', x: 6.5, y: 6.5, z: 14.0, req: '6,6,14' },
        { type: 'smoke', x: 11.5, y: 8.5, z: 6.3, req: '11,8,5', rgb: '240,240,236', alpha: 0.55, speed: 0.16, rise: 2.6, drift: 0.9, r0: 0.16, r1: 0.42 }
      ]
    }, b);
  }

  /* ======================================================================
     World 2: Ramen Shop (dusk)
     ====================================================================== */
  function buildRamen() {
    var b = Builder(23), R = b.R, x, y, z;
    var WOOD = ['#6B4834', '#664431', '#714D38'], POST = '#47301F', SLATE = ['#4A5A72', '#506079', '#45546B'];
    b.part(0);
    b.box(3, 2, 0, 11, 8, 0, ['#B7AB98', '#ADA18E', '#C0B5A3']);
    b.part(1);
    for (z = 1; z <= 4; z++) {
      for (x = 3; x <= 11; x++) b.set(x, 2, z, WOOD);
      for (y = 3; y <= 8; y++) { b.set(3, y, z, WOOD); b.set(11, y, z, WOOD); }
    }
    for (z = 1; z <= 3; z++) for (x = 4; x <= 10; x++) b.get(x, 2, z).cl = hex(z === 3 ? '#F0D29A' : '#E8C78C');
    [[3, 2], [11, 2], [3, 8], [11, 8]].forEach(function (p) { for (z = 1; z <= 4; z++) b.set(p[0], p[1], z, POST, { j: 0.03 }); });
    for (z = 2; z <= 3; z++) for (y = 4; y <= 6; y++) b.get(11, y, z).cr = hex(y === 5 ? '#4A3426' : '#FFCF7A');
    b.get(11, 8, 1).cr = hex('#3A2618');
    // counter + beam + noren
    b.part(2);
    for (x = 4; x <= 10; x++) b.set(x, 8, 1, ['#C89B6A', '#C2945F'], { cl: '#B5865A', j: 0.03 });
    for (x = 4; x <= 10; x++) b.set(x, 8, 2, '#E2C49A', { h: 0.22, j: 0.02 });
    for (x = 3; x <= 11; x++) b.set(x, 8, 4, POST, { j: 0.03 });
    [4, 5, 6, 8, 9, 10].forEach(function (nx) {
      b.set(nx, 8, 3, '#2E4A6B', { dz: 0.2, h: 0.8, ins: 0.04, cl: (nx === 5 || nx === 9) ? '#E9E2D1' : '#2E4A6B', j: 0.02 });
    });
    // inside: shelf, bowls, cook, pot on the counter
    b.part(3);
    for (x = 5; x <= 9; x++) b.set(x, 3, 3, '#8A5E3E', { h: 0.18 });
    b.set(6, 3, 3, '#ECE5D4', { tag: 'b', dz: 0.18, ins: 0.3, h: 0.25, j: 0 });
    b.set(8, 3, 3, '#C8513F', { tag: 'b', dz: 0.18, ins: 0.3, h: 0.25, j: 0 });
    b.set(9, 3, 3, '#ECE5D4', { tag: 'b', dz: 0.18, ins: 0.3, h: 0.25, j: 0 });
    b.set(8, 5, 1, '#F2EFE8', { ins: 0.3, h: 0.95, j: 0 });
    b.set(8, 5, 1, '#E3B48A', { tag: 'h', dz: 0.95, ins: 0.34, h: 0.34, j: 0 });
    b.set(8, 5, 1, '#F7F5F0', { tag: 'c', dz: 1.29, ins: 0.36, h: 0.2, j: 0 });
    b.set(7, 8, 2, '#5B6168', { tag: 'pot', dz: 0.22, ins: 0.18, h: 0.5, j: 0 });
    // roof
    b.part(4);
    // Only roof cells that stay visible (camera sees top, +x and +y faces); cells hidden under the
    // layer above are skipped so the roof is not half the build. R() is still consumed for skipped
    // cells so the random shapes generated later (maple tree) stay the same.
    for (y = 1; y <= 9; y++) for (x = 2; x <= 12; x++) {
      if (y === 1 || y === 9 || x === 12) b.set(x, y, 5, SLATE, { h: 0.6 }); else R();
    }
    for (y = 2; y <= 8; y++) for (x = 2; x <= 12; x++) {
      if (y === 2 || y === 8 || x === 12) b.set(x, y, 5, SLATE, { tag: 'u', dz: 0.6, h: 0.6 }); else R();
    }
    for (y = 3; y <= 7; y++) for (x = 2; x <= 12; x++) {
      if (y === 5 && x < 12) { R(); continue; } // covered by the ridge
      b.set(x, y, 6, SLATE, { dz: 0.2, h: 0.6 });
    }
    b.box(2, 5, 6, 12, 5, 6, '#2F3A48', { tag: 'r', dz: 0.8, h: 0.45, j: 0.03 });
    b.set(4, 4, 6, '#8F4A3A', { tag: 'c', dz: 0.8, ins: 0.08, h: 1.1, j: 0.03 });
    // sign board on the roof edge
    b.part(5);
    for (x = 5; x <= 9; x++) b.set(x, 9, 5, '#F1E3C2', { tag: 's', dz: 0.6, cl: x === 7 ? '#C8442F' : (x === 5 || x === 9 ? '#2E2A26' : '#F1E3C2'), j: 0.02 });
    // lanterns
    b.part(6);
    [3, 11].forEach(function (lx) {
      b.set(lx, 9, 4, '#2A2622', { ins: 0.46, j: 0 });
      b.set(lx, 9, 3, '#D7462C', { dz: 0.08, ins: 0.2, h: 0.85, emit: true, j: 0.02 });
    });
    // outside: stools, vending machine, plants, crates, cat, street lamp, maple
    b.part(7);
    [5, 7, 9].forEach(function (sx) {
      b.set(sx, 9, 0, '#2E2A26', { ins: 0.42, j: 0 });
      b.set(sx, 9, 1, '#B8392C', { ins: 0.2, h: 0.22, j: 0.02 });
    });
    b.part(8);
    for (z = 0; z <= 2; z++) for (y = 5; y <= 6; y++) b.set(13, y, z, '#E8ECEF', { cr: z === 0 ? '#C9CFD4' : (z === 1 ? '#9CCBE6' : '#B8DCEF'), j: 0.02 });
    b.set(13, 5, 3, '#D24A3A', { h: 0.25, j: 0 }); b.set(13, 6, 3, '#D24A3A', { h: 0.25, j: 0 });
    b.part(9);
    [[12, 10], [2, 10]].forEach(function (p) {
      b.set(p[0], p[1], 0, '#B5643C', { ins: 0.2, h: 0.5 });
      b.set(p[0], p[1], 0, ['#4E8B47', '#5A9A4E'], { tag: 'p', dz: 0.5, ins: 0.1, h: 0.75 });
    });
    b.set(14, 9, 0, '#A87B4F', { ins: 0.05, h: 0.8 });
    b.set(14, 8, 0, '#9C7148', { ins: 0.05, h: 0.8 });
    b.set(14, 9, 0, '#B38657', { tag: 't', dz: 0.8, ins: 0.12, h: 0.7 });
    b.set(12, 12, 0, '#E39A4B', { ins: 0.32, h: 0.34, j: 0 });
    b.set(12, 12, 0, '#E39A4B', { tag: 'h', dz: 0.34, ins: 0.37, h: 0.26, j: 0 });
    for (z = 0; z <= 3; z++) b.set(1, 11, z, '#2F3136', { ins: 0.44, j: 0, part: 0, ord: -1 });
    b.set(1, 11, 4, '#FFE2A0', { ins: 0.28, h: 0.45, emit: true, j: 0, part: 0, ord: -1 });
    b.part(11);
    b.set(1, 3, 0, '#6E4A33', { ins: 0.36 }); b.set(1, 3, 1, '#6E4A33', { ins: 0.36 });
    var MAPLE = ['#D9643A', '#E07B3C', '#C9552F', '#E58E45'];
    for (x = 0; x <= 2; x++) for (y = 2; y <= 4; y++) {
      if (x !== 1 && y !== 3 && R() < 0.4) continue;
      b.set(x, y, 2, MAPLE);
    }
    b.set(1, 3, 3, MAPLE); b.set(0, 3, 3, MAPLE); b.set(1, 2, 3, MAPLE);

    return finalize({
      id: 'ramen', name: 'Ramen Shop', tagline: 'A warm counter at dusk', pieces: L.DEFAULT_PIECES,
      sky: ['#243651', '#4A5877', '#C98A72', '#F0B78A'], textOnSky: 'light',
      light: [255, 226, 190], shadow: [40, 44, 92],
      plinth: { col: '#3D2B22', trim: '#5A4032', depth: 1.1 },
      street: true, moon: true, stars: 26, clouds: { rgb: '255,214,190', alpha: 0.22, n: 3 },
      headroom: 2.6,
      emitters: [
        { type: 'smoke', x: 7.5, y: 8.5, z: 2.75, req: '7,8,2:pot', rgb: '255,250,240', alpha: 0.5, speed: 0.28, rise: 2.2, drift: 0.2, r0: 0.1, r1: 0.35 },
        { type: 'smoke', x: 4.5, y: 4.5, z: 8.0, req: '4,4,6:c', rgb: '220,214,214', alpha: 0.42, speed: 0.13, rise: 2.8, drift: 1.0, r0: 0.16, r1: 0.5 },
        { type: 'glow', x: 3.5, y: 9.5, z: 3.5, req: '3,9,3', rgb: '255,120,60', r: 1.5, a: 0.55, f: 2.1 },
        { type: 'glow', x: 11.5, y: 9.5, z: 3.5, req: '11,9,3', rgb: '255,120,60', r: 1.5, a: 0.55, f: 1.7 },
        { type: 'glow', x: 1.5, y: 11.5, z: 4.25, req: '1,11,4', rgb: '255,214,140', r: 2.6, a: 0.5, f: 0.8 },
        { type: 'glow', x: 11.95, y: 5, z: 2.6, req: '11,5,3', rgb: '255,190,110', r: 1.6, a: 0.3, f: 1.1 },
        { type: 'blink', x: 14.02, y: 5.6, z: 2.55, req: '13,6,2', rgb: '120,230,150', period: 1.6, on: 0.9, ph: 0 }
      ]
    }, b);
  }

  /* ======================================================================
     World 3: Space Station (small base on a quiet moon)
     ====================================================================== */
  function buildSpace() {
    var b = Builder(41), R = b.R, x, y, z;
    var WHITE = ['#ECEEF0', '#E4E7EA', '#F1F2F3'], ORANGE = '#E07A3F', GLASS = '#3C8A97';
    var ROCK = ['#7D7770', '#8B847C', '#6E6862'];
    b.part(0);
    [[1, 1], [0, 4], [14, 14], [15, 11], [3, 15], [7, 0], [15, 4]].forEach(function (p) {
      b.set(p[0], p[1], 0, ROCK, { h: 0.8, ins: 0.04 });
      if (R() < 0.6) b.set(p[0] + (R() < 0.5 ? 1 : 0), p[1] + (R() < 0.5 ? 0 : 1), 0, ROCK, { h: 0.55, ins: 0.1 });
      if (R() < 0.5) b.set(p[0], p[1], 1, ROCK, { h: 0.45, ins: 0.2 });
    });
    // landing pad
    b.part(1);
    for (x = 9; x <= 13; x++) for (y = 9; y <= 13; y++) {
      var edge = x === 9 || x === 13 || y === 9 || y === 13;
      var hcell = (x === 10 || x === 12) && y >= 10 && y <= 12 || (x === 11 && y === 11);
      b.set(x, y, 0, edge ? ((x + y) % 2 ? '#D8A93B' : '#8C939C') : (hcell ? '#E9ECEE' : '#8C939C'), { h: 0.3, j: 0.02 });
    }
    // main habitat module
    b.part(2);
    [[2, 3], [8, 3], [2, 5], [8, 5]].forEach(function (p) { b.set(p[0], p[1], 0, '#7E858D', { ins: 0.3 }); });
    for (z = 1; z <= 2; z++) for (x = 2; x <= 8; x++) for (y = 3; y <= 5; y++) {
      b.set(x, y, z, x === 5 ? ORANGE : WHITE, { j: 0.02, cr: x === 8 ? '#C9CED4' : null, cl: (y === 5 && z === 2 && (x === 3 || x === 4 || x === 6 || x === 7)) ? GLASS : null });
    }
    for (x = 3; x <= 7; x++) b.set(x, 4, 3, x === 5 ? ORANGE : WHITE, { h: 0.55, j: 0.02 });
    // corridor + dome
    b.part(3);
    for (y = 6; y <= 8; y++) b.set(5, y, 1, '#C5CAD0', { dz: 0.1, h: 0.8, j: 0.02 });
    b.set(5, 7, 0, '#7E858D', { ins: 0.35 });
    for (z = 0; z <= 2; z++) for (x = 2; x <= 8; x++) for (y = 9; y <= 14; y++) {
      var dd = Math.pow(x + 0.5 - 5.5, 2) + Math.pow(y + 0.5 - 11.5, 2) + Math.pow(z + 0.3, 2);
      if (dd < 2.75 * 2.75) b.set(x, y, z, ((x + y + z) % 3 === 0) ? '#D9DEE3' : ['#9AD3D6', '#8FCBCF'], { j: 0.02 });
    }
    b.set(5, 11, 3, '#D9DEE3', { h: 0.4, ins: 0.2, j: 0 });
    // tower + antenna
    b.part(4);
    for (z = 0; z <= 3; z++) for (x = 11; x <= 13; x++) for (y = 2; y <= 4; y++) {
      b.set(x, y, z, z === 2 ? ORANGE : WHITE, { j: 0.02, cr: (x === 13 && y === 3 && (z === 1 || z === 3)) ? GLASS : null, cl: (y === 4 && x === 12 && z === 1) ? GLASS : null });
    }
    b.set(12, 3, 4, '#9DA4AC', { ins: 0.15, h: 0.6 });
    for (z = 5; z <= 7; z++) b.set(12, 3, z, '#A9B0B8', { ins: 0.44, j: 0 });
    b.set(12, 3, 8, '#D8453A', { ins: 0.38, h: 0.3, emit: true, j: 0 });
    b.set(11, 2, 4, '#B9C0C7', { ins: 0.44, h: 0.4, j: 0 });
    b.set(11, 2, 4, '#F0F2F4', { tag: 'd', dz: 0.4, ins: 0.05, h: 0.22, j: 0 });
    // solar arrays
    b.part(5);
    [[14, 7], [0, 7]].forEach(function (m) {
      b.set(m[0], m[1], 0, '#9DA4AC', { ins: 0.44 }); b.set(m[0], m[1], 1, '#9DA4AC', { ins: 0.44 });
    });
    for (x = 13; x <= 15; x++) for (y = 6; y <= 8; y++) b.set(x, y, 2, (x + y) % 2 ? '#2B4C7E' : '#335A92', { h: 0.18, j: 0.02 });
    for (x = 0; x <= 1; x++) for (y = 6; y <= 8; y++) b.set(x, y, 2, (x + y) % 2 ? '#2B4C7E' : '#335A92', { h: 0.18, j: 0.02 });
    // connector tube between the module and the tower
    b.part(5);
    for (x = 9; x <= 10; x++) b.set(x, 4, 1, '#C5CAD0', { dz: 0.15, ins: 0.12, h: 0.7, j: 0.02 });
    b.set(9, 4, 0, '#7E858D', { ins: 0.38 });
    // details: garden beds, crates, containers, rover, astronaut
    b.part(6);
    for (y = 11; y <= 13; y++) {
      b.set(0, y, 0, '#5E646B', { h: 0.4, ins: 0.06, j: 0.02 });
      b.set(0, y, 0, ['#5DA35A', '#6CB565', '#4E944F'], { tag: 'g', dz: 0.4, ins: 0.16, h: 0.45 });
    }
    b.set(8, 13, 0, '#D9733F', { ins: 0.1, h: 0.7 });
    b.set(8, 12, 0, '#E6E8EB', { ins: 0.12, h: 0.6 });
    b.set(8, 13, 0, '#E6E8EB', { tag: 't', dz: 0.7, ins: 0.18, h: 0.5 });
    b.set(8, 0, 0, '#D9733F', { ins: 0.05, h: 0.9 }); b.set(9, 0, 0, '#C9663A', { ins: 0.05, h: 0.9 });
    b.set(8, 0, 0, '#E8E2D6', { tag: 't', dz: 0.9, ins: 0.08, h: 0.8 });
    [[14, 12], [14, 13]].forEach(function (p, i) {
      b.set(p[0], p[1], 0, '#2A2E33', { ins: 0.28, h: 0.28, j: 0 });
      b.set(p[0], p[1], 0, i ? '#EDEFF1' : ORANGE, { tag: 'b', dz: 0.28, ins: 0.1, h: 0.42, j: 0.02 });
    });
    b.set(14, 12, 0, '#A9B0B8', { tag: 'a', dz: 0.7, ins: 0.46, h: 0.6, j: 0 });
    b.set(10, 7, 0, '#F2F3F5', { ins: 0.36, h: 0.55, j: 0 });
    b.set(10, 7, 0, '#E9B44C', { tag: 'h', dz: 0.55, ins: 0.38, h: 0.3, j: 0 });
    b.set(10, 6, 0, '#C9CED4', { ins: 0.47, h: 1.4, j: 0 });
    b.set(10, 6, 0, ORANGE, { tag: 'f', dz: 1.05, ins: 0.3, h: 0.3, j: 0 });

    return finalize({
      id: 'space', name: 'Space Station', tagline: 'A small base on a quiet moon', pieces: L.DEFAULT_PIECES,
      sky: ['#0B1626', '#13243A', '#1E3550'], textOnSky: 'light',
      light: [232, 242, 255], shadow: [20, 40, 84],
      plinth: { col: '#2D3440', trim: '#4A5566', depth: 1.1 },
      regolith: true, planet: true, stars: 70, shooting: true,
      headroom: 2.2,
      emitters: [
        { type: 'blink', x: 12.5, y: 3.5, z: 8.3, req: '12,3,8', rgb: '255,90,70', period: 1.4, on: 0.5, ph: 0 },
        { type: 'blink', x: 9.15, y: 9.15, z: 0.4, req: '9,9,0', rgb: '120,240,170', period: 2.0, on: 0.6, ph: 0 },
        { type: 'blink', x: 13.85, y: 9.15, z: 0.4, req: '13,9,0', rgb: '120,240,170', period: 2.0, on: 0.6, ph: 0.5 },
        { type: 'blink', x: 13.85, y: 13.85, z: 0.4, req: '13,13,0', rgb: '120,240,170', period: 2.0, on: 0.6, ph: 1.0 },
        { type: 'blink', x: 9.15, y: 13.85, z: 0.4, req: '9,13,0', rgb: '120,240,170', period: 2.0, on: 0.6, ph: 1.5 },
        { type: 'glow', x: 5.5, y: 11.5, z: 1.6, req: '5,11,3', rgb: '140,220,220', r: 3.0, a: 0.22, f: 0.7 },
        { type: 'glow', x: 5, y: 6, z: 2.5, req: '4,5,2', rgb: '120,210,220', r: 1.4, a: 0.25, f: 1.3 }
      ]
    }, b);
  }

  var BUILDERS = { island: buildIsland, ramen: buildRamen, space: buildSpace };
  var LIST = [
    { id: 'island', name: 'Lighthouse Island', tagline: 'Sea, sand and a lamp that turns' },
    { id: 'ramen', name: 'Ramen Shop', tagline: 'A warm counter at dusk' },
    { id: 'space', name: 'Space Station', tagline: 'A small base on a quiet moon' }
  ];
  var cache = {};
  function getWorld(id) {
    if (!BUILDERS[id]) id = 'island';
    if (!cache[id]) cache[id] = BUILDERS[id]();
    return cache[id];
  }

  /* ======================================================================
     Renderer
     ====================================================================== */
  function makeCanvas(w, h) {
    var c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
    return c;
  }

  function quad(ctx, ax, ay, bx, by, cx, cy, dx, dy, fill, seam) {
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.lineTo(cx, cy); ctx.lineTo(dx, dy); ctx.closePath();
    ctx.fillStyle = fill; ctx.fill();
    if (seam) { ctx.strokeStyle = fill; ctx.stroke(); }
  }

  /* Draw one voxel. o: {top,left,right,ao,zOff,ghost (alpha), seam} */
  function drawVoxel(ctx, S, v, o) {
    var x0 = v.x + v.ins, x1 = v.x + 1 - v.ins, y0 = v.y + v.ins, y1 = v.y + 1 - v.ins;
    var z0 = v.z + v.dz + (o.zOff || 0), z1 = z0 + v.h;
    var hw = S.hw, hh = S.hh, vz = S.vz, ox = S.ox, oy = S.oy;
    var ax = ox + (x0 - y0) * hw, ay = oy + (x0 + y0) * hh - z1 * vz;
    var bx = ox + (x1 - y0) * hw, by = oy + (x1 + y0) * hh - z1 * vz;
    var cx = ox + (x1 - y1) * hw, cy = oy + (x1 + y1) * hh - z1 * vz;
    var dx = ox + (x0 - y1) * hw, dy = oy + (x0 + y1) * hh - z1 * vz;
    var hz = (z1 - z0) * vz;
    if (o.ghost != null) {
      var f = 'rgba(255,255,255,' + o.ghost.toFixed(3) + ')';
      quad(ctx, bx, by, cx, cy, cx, cy + hz, bx, by + hz, f, false);
      quad(ctx, dx, dy, cx, cy, cx, cy + hz, dx, dy + hz, f, false);
      quad(ctx, ax, ay, bx, by, cx, cy, dx, dy, f, false);
      return;
    }
    var seam = o.seam !== false;
    if (o.right !== false) quad(ctx, bx, by, cx, cy, cx, cy + hz, bx, by + hz, v.fR, seam);
    if (o.left !== false) quad(ctx, dx, dy, cx, cy, cx, cy + hz, dx, dy + hz, v.fL, seam);
    if (o.top !== false) {
      quad(ctx, ax, ay, bx, by, cx, cy, dx, dy, v.fT[o.ao || 0], seam);
      if (hw > 5) {
        var lw = ctx.lineWidth;
        ctx.lineWidth = Math.max(1, hw * 0.06);
        ctx.strokeStyle = 'rgba(255,255,255,' + v.rim + ')';
        ctx.beginPath();
        if (o.right !== false) { ctx.moveTo(bx, by); ctx.lineTo(cx, cy); }
        if (o.left !== false) { ctx.moveTo(cx, cy); ctx.lineTo(dx, dy); }
        ctx.stroke();
        ctx.lineWidth = lw;
      }
    }
  }

  function proj(S, x, y, z) { return [S.ox + (x - y) * S.hw, S.oy + (x + y) * S.hh - z * S.vz]; }

  function glowAt(ctx, x, y, r, rgb, a) {
    if (!(r > 0)) return;
    var g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(' + rgb + ',' + a + ')');
    g.addColorStop(1, 'rgba(' + rgb + ',0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  }

  var EMIT = {
    beam: function (ctx, S, t, e) {
      var p = proj(S, e.x, e.y, e.z), a = t * 0.55, s = 0.15, Lb = 10;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (var k = 0; k < 2; k++) {
        var ang = a + k * Math.PI;
        var p1 = proj(S, e.x + Math.cos(ang - s) * Lb, e.y + Math.sin(ang - s) * Lb, e.z);
        var p2 = proj(S, e.x + Math.cos(ang + s) * Lb, e.y + Math.sin(ang + s) * Lb, e.z);
        var g = ctx.createLinearGradient(p[0], p[1], (p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2);
        g.addColorStop(0, 'rgba(255,232,160,0.42)');
        g.addColorStop(1, 'rgba(255,232,160,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]); ctx.closePath(); ctx.fill();
      }
      glowAt(ctx, p[0], p[1], S.hw * (1.7 + 0.15 * Math.sin(t * 3)), '255,226,150', 0.6);
      ctx.restore();
    },
    smoke: function (ctx, S, t, e, i) {
      var n = 7;
      for (var k = 0; k < n; k++) {
        var ph = (t * e.speed + k / n + i * 0.13) % 1;
        var x = e.x + Math.sin(ph * 5 + k) * 0.18 + ph * e.drift, y = e.y - ph * e.drift * 0.4, z = e.z + ph * e.rise;
        var p = proj(S, x, y, z), r = S.hw * (e.r0 + ph * e.r1);
        var al = e.alpha * (1 - ph) * Math.min(1, ph * 6);
        ctx.fillStyle = 'rgba(' + e.rgb + ',' + al.toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(p[0], p[1], r, 0, TAU); ctx.fill();
      }
    },
    glow: function (ctx, S, t, e, i) {
      var p = proj(S, e.x, e.y, e.z);
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      glowAt(ctx, p[0], p[1], S.hw * e.r * (1 + 0.06 * Math.sin(t * e.f + i)), e.rgb, (e.a * (0.85 + 0.15 * Math.sin(t * e.f * 1.3 + i))).toFixed(3));
      ctx.restore();
    },
    blink: function (ctx, S, t, e) {
      if (((t + e.ph) % e.period) > e.on) return;
      var p = proj(S, e.x, e.y, e.z);
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      glowAt(ctx, p[0], p[1], S.hw * 0.9, e.rgb, 0.7);
      ctx.restore();
      ctx.fillStyle = 'rgb(' + e.rgb + ')';
      ctx.beginPath(); ctx.arc(p[0], p[1], Math.max(1, S.hw * 0.09), 0, TAU); ctx.fill();
    }
  };

  function createScene(id) {
    var world = getWorld(id);
    var R = rng(99 + id.length * 7);
    var Wpx = 0, Hpx = 0, S = null, base = null, wc = null, shownEnd = -1, plinthTopY = 0;
    var target = 0, shown = 0, anims = [], crack = null, landSet = {};
    var timing = { dur: 520, stagger: 45, gap: 240, puff: 260 }, maxAnim = 4;

    var clouds = [], stars = [], shimmer = [], i;
    if (world.clouds) for (i = 0; i < world.clouds.n; i++) clouds.push({ x: R(), y: 0.06 + R() * 0.22, w: 0.16 + R() * 0.14, s: 0.006 + R() * 0.008 });
    if (world.stars) for (i = 0; i < world.stars; i++) stars.push({ x: R(), y: R() * 0.55, r: 0.4 + R() * 1.1, f: 0.5 + R() * 2, ph: R() * 6 });
    if (world.water) for (i = 0; i < 34; i++) shimmer.push({ u: R() * G, v: R() * G, len: 0.4 + R() * 0.9, ph: R() * 6, sp: 0.1 + R() * 0.2 });

    function layout(w, h, dpr, area) {
      dpr = dpr || 1;
      Wpx = Math.max(1, Math.round(w * dpr)); Hpx = Math.max(1, Math.round(h * dpr));
      area = area || { x: w * 0.04, y: h * 0.03, w: w * 0.92, h: h * 0.94 };
      var topZ = world.maxZ + world.headroom, pd = world.plinth.depth;
      var hw = Math.min(area.w / (2 * G), area.h / (G + (topZ + pd) * VZK));
      var contentH = G * hw + (topZ + pd) * VZK * hw;
      S = { hw: hw * dpr, hh: hw * 0.5 * dpr, vz: hw * VZK * dpr, dpr: dpr, W: Wpx, H: Hpx };
      S.ox = (area.x + area.w / 2) * dpr;
      S.oy = (area.y + (area.h - contentH) / 2) * dpr + topZ * S.vz;
      plinthTopY = S.oy;
      base = makeCanvas(Wpx, Hpx); wc = makeCanvas(Wpx, Hpx);
      paintBase(base.getContext('2d'));
      shownEnd = -1;
      return S;
    }

    function paintBase(c) {
      var g = c.createLinearGradient(0, 0, 0, Hpx);
      world.sky.forEach(function (col, k) { g.addColorStop(k / (world.sky.length - 1), col); });
      c.fillStyle = g; c.fillRect(0, 0, Wpx, Hpx);
      var m = Math.min(Wpx, Hpx);
      if (world.sun) glowAt(c, Wpx * 0.2, Hpx * 0.14, m * 0.45, '255,246,214', 0.55);
      if (world.moon) {
        glowAt(c, Wpx * 0.8, Hpx * 0.13, m * 0.16, '255,236,200', 0.35);
        c.fillStyle = '#F6E9CF'; c.beginPath(); c.arc(Wpx * 0.8, Hpx * 0.13, m * 0.04, 0, TAU); c.fill();
      }
      if (world.planet) {
        var px = Wpx * 0.84, py = Hpx * 0.12, pr = m * 0.11;
        glowAt(c, px, py, pr * 2.2, '120,170,210', 0.18);
        var ring = function (a0, a1) {
          c.save(); c.translate(px, py); c.rotate(-0.35); c.scale(1, 0.28);
          c.strokeStyle = 'rgba(240,214,180,0.55)'; c.lineWidth = pr * 0.12;
          c.beginPath(); c.arc(0, 0, pr * 1.65, a0, a1); c.stroke(); c.restore();
        };
        ring(Math.PI, TAU);
        var pg = c.createRadialGradient(px - pr * 0.4, py - pr * 0.4, pr * 0.1, px, py, pr);
        pg.addColorStop(0, '#E6B07A'); pg.addColorStop(1, '#8A4A30');
        c.fillStyle = pg; c.beginPath(); c.arc(px, py, pr, 0, TAU); c.fill();
        ring(0, Math.PI);
      }
      // soft shadow under the plinth
      var pd = world.plinth.depth, sc = proj(S, G / 2, G / 2, -pd);
      c.save(); c.translate(sc[0], sc[1] + S.hh * 1.2); c.scale(1, 0.5);
      glowAt(c, 0, 0, G * S.hw * 1.05, '0,0,0', 0.28);
      c.restore();
      // plinth body
      var col = hex(world.plinth.col), trim = hex(world.plinth.trim);
      var zTop = world.water ? -world.water.depth : 0;
      boxSides(c, -pd, zTop, mix(mul(col, 0.86), world.shadow, 0.05), mix(mul(col, 0.68), world.shadow, 0.12));
      boxSides(c, zTop - 0.2, zTop, mul(trim, 0.95), mul(trim, 0.78));
      // grain lines
      c.lineWidth = Math.max(1, S.hw * 0.04);
      c.strokeStyle = 'rgba(0,0,0,0.13)';
      [0.35, 0.62, 0.84].forEach(function (f) {
        var z = -pd + (zTop - 0.2 + pd) * f;
        var a = proj(S, 0, G, z), b2 = proj(S, G, G, z), d = proj(S, G, 0, z);
        c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b2[0], b2[1]); c.lineTo(d[0], d[1]); c.stroke();
      });
      if (world.water) {
        var wd = world.water.depth;
        sideGrad(c, 'left', -wd, 0, world.water.left);
        sideGrad(c, 'right', -wd, 0, world.water.right);
        var t0 = proj(S, 0, 0, 0), t1 = proj(S, G, G, 0);
        var tg = c.createLinearGradient(t0[0], t0[1], t1[0], t1[1]);
        tg.addColorStop(0, world.water.top[0]); tg.addColorStop(1, world.water.top[1]);
        topDiamond(c, 0, tg);
        var l0 = proj(S, 0, G, 0), l1 = proj(S, G, G, 0), l2 = proj(S, G, 0, 0);
        c.strokeStyle = 'rgba(255,255,255,0.45)'; c.lineWidth = Math.max(1, S.hw * 0.07);
        c.beginPath(); c.moveTo(l0[0], l0[1]); c.lineTo(l1[0], l1[1]); c.lineTo(l2[0], l2[1]); c.stroke();
      } else {
        topDiamond(c, 0, css(mul(col, 1.1)));
        if (world.street) paintStreet(c);
        if (world.regolith) paintRegolith(c);
      }
    }

    function boxSides(c, z0, z1, leftCol, rightCol) {
      var a = proj(S, 0, G, z1), b2 = proj(S, G, G, z1), d = proj(S, G, 0, z1), hz = (z1 - z0) * S.vz;
      quad(c, a[0], a[1], b2[0], b2[1], b2[0], b2[1] + hz, a[0], a[1] + hz, css(leftCol), true);
      quad(c, b2[0], b2[1], d[0], d[1], d[0], d[1] + hz, b2[0], b2[1] + hz, css(rightCol), true);
    }
    function sideGrad(c, side, z0, z1, cols) {
      var a = side === 'left' ? proj(S, 0, G, z1) : proj(S, G, G, z1);
      var b2 = side === 'left' ? proj(S, G, G, z1) : proj(S, G, 0, z1);
      var hz = (z1 - z0) * S.vz;
      var g = c.createLinearGradient(0, Math.min(a[1], b2[1]), 0, Math.max(a[1], b2[1]) + hz);
      g.addColorStop(0, cols[0]); g.addColorStop(1, cols[1]);
      quad(c, a[0], a[1], b2[0], b2[1], b2[0], b2[1] + hz, a[0], a[1] + hz, g, false);
    }
    function topDiamond(c, z, fill) {
      var a = proj(S, 0, 0, z), b2 = proj(S, G, 0, z), cc = proj(S, G, G, z), d = proj(S, 0, G, z);
      quad(c, a[0], a[1], b2[0], b2[1], cc[0], cc[1], d[0], d[1], fill, false);
    }
    function cellTop(c, x0, y0, x1, y1, fill, stroke) {
      var a = proj(S, x0, y0, 0), b2 = proj(S, x1, y0, 0), cc = proj(S, x1, y1, 0), d = proj(S, x0, y1, 0);
      quad(c, a[0], a[1], b2[0], b2[1], cc[0], cc[1], d[0], d[1], fill, false);
      if (stroke) { c.strokeStyle = stroke; c.stroke(); }
    }
    function paintStreet(c) {
      var r2 = rng(5);
      c.lineWidth = Math.max(1, S.hw * 0.04);
      for (var x = 0; x < G; x++) for (var y = 0; y < G; y++) {
        var col;
        if (y <= 10) col = mul(hex('#BDB3A3'), 0.93 + r2() * 0.1);
        else if (y === 11) col = hex('#9E978B');
        else col = mul(hex('#4B4F58'), 0.95 + r2() * 0.08);
        cellTop(c, x, y, x + 1, y + 1, css(mix(col, world.shadow, 0.08)), y <= 11 ? 'rgba(0,0,0,0.10)' : null);
      }
      for (var k = 0; k < G; k += 2) cellTop(c, k + 0.3, 13.9, k + 1.3 > G ? G : k + 1.3, 14.1, '#E3DCCB', null);
    }
    function paintRegolith(c) {
      var r2 = rng(3);
      for (var x = 0; x < G; x++) for (var y = 0; y < G; y++) {
        cellTop(c, x, y, x + 1, y + 1, css(mix(mul(hex('#77736F'), 0.92 + r2() * 0.12), world.shadow, 0.1)), null);
      }
      [[3.5, 2.5, 1.2], [12, 15, 0.9], [1.5, 12.5, 0.8], [8, 4, 0.6], [15, 1.2, 0.7]].forEach(function (cr) {
        var p = proj(S, cr[0], cr[1], 0), rx = cr[2] * Math.SQRT2 * S.hw, ry = cr[2] * Math.SQRT2 * S.hh;
        c.save(); c.translate(p[0], p[1]); c.scale(1, ry / rx);
        c.fillStyle = 'rgba(40,40,52,0.35)'; c.beginPath(); c.arc(0, 0, rx, 0, TAU); c.fill();
        c.strokeStyle = 'rgba(230,230,240,0.18)'; c.lineWidth = rx * 0.12; c.beginPath(); c.arc(0, rx * 0.06, rx * 0.95, 0.2, Math.PI - 0.2); c.stroke();
        c.restore();
      });
    }

    function rebuildWorld(end) {
      var c = wc.getContext('2d');
      c.clearRect(0, 0, Wpx, Hpx);
      c.lineJoin = 'round';
      c.lineWidth = Math.max(0.6, S.hw * 0.035);
      var occ = new Set(), vox = world.vox, k;
      landSet = {};
      for (k = 0; k < end; k++) {
        var v0 = vox[k];
        if (v0.full) occ.add(v0.x + ',' + v0.y + ',' + v0.z);
        if (v0.z === 0 && v0.h >= 0.9 && !v0.ins) landSet[v0.x + ',' + v0.y] = 1;
      }
      var list = world.draw;
      for (k = 0; k < list.length; k++) {
        var v = list[k];
        if (v.bi >= end) continue;
        var top = true, left = true, right = true, ao = 0;
        if (v.full) {
          top = !occ.has(v.x + ',' + v.y + ',' + (v.z + 1));
          right = !occ.has((v.x + 1) + ',' + v.y + ',' + v.z);
          left = !occ.has(v.x + ',' + (v.y + 1) + ',' + v.z);
          if (!top && !left && !right) continue;
          if (top) {
            if (occ.has((v.x - 1) + ',' + v.y + ',' + (v.z + 1))) ao++;
            if (occ.has(v.x + ',' + (v.y - 1) + ',' + (v.z + 1))) ao++;
          }
        }
        drawVoxel(c, S, v, { top: top, left: left, right: right, ao: ao });
      }
      shownEnd = end;
    }

    function drawWater(ctx, t) {
      var a = proj(S, 0, 0, 0), b2 = proj(S, G, 0, 0), cc = proj(S, G, G, 0), d = proj(S, 0, G, 0);
      ctx.save();
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b2[0], b2[1]); ctx.lineTo(cc[0], cc[1]); ctx.lineTo(d[0], d[1]); ctx.closePath();
      ctx.clip();
      ctx.lineCap = 'round';
      ctx.lineWidth = Math.max(1, S.hw * 0.08);
      for (var k = 0; k < shimmer.length; k++) {
        var s = shimmer[k], u = (s.u + t * s.sp) % G, v = s.v;
        if (landSet[Math.floor(u) + ',' + Math.floor(v)] || landSet[Math.floor(Math.min(G - 1, u + s.len)) + ',' + Math.floor(v)]) continue;
        var al = 0.12 + 0.3 * Math.max(0, Math.sin(t * 1.6 + s.ph));
        var p1 = proj(S, u, v, 0), p2 = proj(S, Math.min(G, u + s.len), v, 0);
        ctx.strokeStyle = 'rgba(255,255,255,' + al.toFixed(3) + ')';
        ctx.beginPath(); ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]); ctx.stroke();
      }
      // foam where water meets built land
      for (var key in landSet) {
        var xy = key.split(','), x = +xy[0], y = +xy[1];
        var nb = [[1, 0], [0, 1], [-1, 0], [0, -1]];
        for (var n = 0; n < 4; n++) {
          var nx = x + nb[n][0], ny = y + nb[n][1];
          if (nx < 0 || ny < 0 || nx >= G || ny >= G || landSet[nx + ',' + ny]) continue;
          var ph = Math.sin(t * 1.4 + x * 0.9 + y * 1.3);
          var off = 0.18 + 0.1 * ph;
          var p = proj(S, x + 0.5 + nb[n][0] * (0.5 + off), y + 0.5 + nb[n][1] * (0.5 + off), 0);
          ctx.fillStyle = 'rgba(255,255,255,' + (0.32 + 0.14 * ph).toFixed(3) + ')';
          ctx.beginPath();
          ctx.ellipse(p[0], p[1], S.hw * 0.42, S.hh * 0.32, 0, 0, TAU);
          ctx.fill();
        }
      }
      ctx.restore();
    }

    function drawSky(ctx, t) {
      var k;
      for (k = 0; k < stars.length; k++) {
        var s = stars[k], y = s.y * Hpx;
        if (y > plinthTopY) continue;
        var a = 0.25 + 0.75 * Math.abs(Math.sin(t * s.f + s.ph));
        ctx.fillStyle = 'rgba(255,250,235,' + a.toFixed(3) + ')';
        var r = s.r * S.dpr;
        ctx.fillRect(s.x * Wpx - r / 2, y - r / 2, r, r);
      }
      for (k = 0; k < clouds.length; k++) {
        var cl = clouds[k], w = cl.w * Wpx, x = (((cl.x + t * cl.s) % 1.4) - 0.2) * Wpx, cy = cl.y * Hpx;
        ctx.fillStyle = 'rgba(' + world.clouds.rgb + ',' + world.clouds.alpha + ')';
        ctx.beginPath();
        ctx.ellipse(x, cy, w * 0.5, w * 0.13, 0, 0, TAU);
        ctx.ellipse(x - w * 0.15, cy - w * 0.08, w * 0.2, w * 0.14, 0, 0, TAU);
        ctx.ellipse(x + w * 0.1, cy - w * 0.11, w * 0.24, w * 0.17, 0, 0, TAU);
        ctx.fill();
      }
      if (world.shooting) {
        var per = 9, ph = (t % per) / 0.9;
        if (ph < 1) {
          var sx = Wpx * (0.15 + 0.1 * Math.floor(t / per % 3)), sy = Hpx * 0.08;
          var ex = sx + Wpx * 0.3 * ph, ey = sy + Hpx * 0.07 * ph;
          var g = ctx.createLinearGradient(ex - Wpx * 0.12, ey - Hpx * 0.028, ex, ey);
          g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(255,255,255,' + (0.8 * (1 - ph)).toFixed(3) + ')');
          ctx.strokeStyle = g; ctx.lineWidth = Math.max(1, S.dpr * 1.5);
          ctx.beginPath(); ctx.moveTo(ex - Wpx * 0.12, ey - Hpx * 0.028); ctx.lineTo(ex, ey); ctx.stroke();
        }
      }
    }

    function drawGulls(ctx, t) {
      ctx.strokeStyle = 'rgba(50,60,70,0.75)';
      ctx.lineWidth = Math.max(1, S.hw * 0.08);
      ctx.lineCap = 'round';
      for (var k = 0; k < 2; k++) {
        var a = t * 0.22 + k * 2.4;
        var p = proj(S, 8 + Math.cos(a) * 7.5, 8 + Math.sin(a) * 6, 15 + Math.sin(t * 0.7 + k) * 1.2 + k * 2);
        var wspan = S.hw * 0.42, flap = Math.sin(t * 7 + k * 2) * S.hw * 0.18;
        ctx.beginPath();
        ctx.moveTo(p[0] - wspan, p[1] - flap);
        ctx.quadraticCurveTo(p[0] - wspan * 0.4, p[1] - S.hw * 0.15, p[0], p[1]);
        ctx.quadraticCurveTo(p[0] + wspan * 0.4, p[1] - S.hw * 0.15, p[0] + wspan, p[1] - flap);
        ctx.stroke();
      }
    }

    function drawAnims(ctx, now) {
      for (var a = 0; a < anims.length; a++) {
        var an = anims[a];
        if (now < an.t0) continue;
        var r = world.ranges[an.piece], list = world.piecePaint[an.piece];
        for (var j = 0; j < list.length; j++) {
          var v = list[j], lt = now - an.t0 - (v.bi - r[0]) * timing.stagger;
          if (lt < 0) continue;
          var p = Math.min(1, lt / timing.dur);
          ctx.globalAlpha = Math.min(1, p * 4);
          drawVoxel(ctx, S, v, { zOff: (1 - easeOutBounce(p)) * 2.4, seam: true });
          ctx.globalAlpha = 1;
          if (p >= 1) {
            var q = (lt - timing.dur) / timing.puff;
            if (q < 1) {
              var c = proj(S, v.x + 0.5, v.y + 0.5, v.z + v.dz);
              ctx.strokeStyle = 'rgba(255,255,255,' + (0.55 * (1 - q)).toFixed(3) + ')';
              ctx.lineWidth = Math.max(1, S.hw * 0.06);
              ctx.beginPath(); ctx.ellipse(c[0], c[1], S.hw * (0.55 + 0.7 * q), S.hh * (0.55 + 0.7 * q), 0, 0, TAU); ctx.stroke();
            }
          }
        }
      }
    }

    function drawGhost(ctx, g, t) {
      if (!g || g.piece == null || g.piece >= world.pieces || g.piece < pendingEnd()) return;
      var list = world.piecePaint[g.piece];
      var al = 0.1 + 0.32 * Math.max(0, Math.min(1, g.prog)) + 0.04 * Math.sin(t * 3);
      for (var j = 0; j < list.length; j++) drawVoxel(ctx, S, list[j], { ghost: Math.max(0.04, al) });
    }

    function drawCrack(ctx, now) {
      if (!crack) return;
      var age = (now - crack.t0) / 1000;
      if (age > 1.6) { crack = null; return; }
      if (age < 0.3) {
        var list = world.piecePaint[crack.piece] || [];
        for (var j = 0; j < list.length; j++) drawVoxel(ctx, S, list[j], { ghost: 0.5 });
        ctx.strokeStyle = 'rgba(70,50,40,0.8)'; ctx.lineWidth = Math.max(1, S.hw * 0.07);
        crack.lines.forEach(function (ln) {
          ctx.beginPath();
          ln.forEach(function (pt, k) { var p = proj(S, pt[0], pt[1], pt[2]); if (k) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); });
          ctx.stroke();
        });
        return;
      }
      var a2 = age - 0.3, fade = Math.max(0, 1 - a2 / 1.3);
      crack.shards.forEach(function (s) {
        var p = proj(S, s.x + s.vx * a2, s.y + s.vy * a2, s.z + s.vz * a2 - 5 * a2 * a2);
        var r = S.hw * s.size, rot = s.rot + a2 * s.spin;
        ctx.fillStyle = 'rgba(' + s.rgb + ',' + (fade * 0.9).toFixed(3) + ')';
        ctx.beginPath();
        ctx.moveTo(p[0] + Math.cos(rot) * r, p[1] + Math.sin(rot) * r);
        ctx.lineTo(p[0] + Math.cos(rot + 2.3) * r, p[1] + Math.sin(rot + 2.3) * r);
        ctx.lineTo(p[0] + Math.cos(rot + 4.1) * r * 0.7, p[1] + Math.sin(rot + 4.1) * r * 0.7);
        ctx.closePath(); ctx.fill();
      });
    }

    function startCrack(piece, now) {
      if (piece == null || piece >= world.pieces) return;
      var list = world.piecePaint[piece], shards = [], lines = [], r2 = rng(Math.floor(now) + piece);
      list.forEach(function (v) {
        var cz = v.z + v.dz + v.h / 2;
        for (var k = 0; k < 7; k++) {
          shards.push({ x: v.x + 0.2 + r2() * 0.6, y: v.y + 0.2 + r2() * 0.6, z: cz + (r2() - 0.5) * 0.6,
            vx: (r2() - 0.5) * 1.6, vy: (r2() - 0.5) * 1.6, vz: 0.6 + r2() * 1.2,
            size: 0.08 + r2() * 0.12, rot: r2() * 6, spin: (r2() - 0.5) * 8, rgb: r2() < 0.5 ? '245,240,230' : '205,196,184' });
        }
        var ln = [], px = v.x + 0.15, py = v.y + 1, pz = v.z + v.dz + v.h;
        for (var s = 0; s < 4; s++) { ln.push([px, py, pz]); px += 0.25; pz -= v.h / 3.5; py += (r2() - 0.5) * 0.05; }
        lines.push(ln);
      });
      crack = { t0: now, piece: piece, shards: shards, lines: lines };
    }

    function drawEmitters(ctx, t, end) {
      var em = world.emitters;
      for (var k = 0; k < em.length; k++) {
        if (em[k].reqBi >= end) continue;
        EMIT[em[k].type](ctx, S, t, em[k], k);
      }
    }

    function pendingEnd() { return anims.length ? anims[anims.length - 1].piece + 1 : shown; }

    function placeTo(n, now, animate) {
      n = Math.max(0, Math.min(world.pieces, Math.floor(n)));
      target = n;
      var p = pendingEnd();
      if (n < p || !animate) { anims = []; shown = n; return; }
      if (n === p) return;
      if (n - p > maxAnim) { anims = []; shown = n - maxAnim; p = shown; }
      var startAt = anims.length ? Math.max(now, anims[anims.length - 1].t0 + timing.gap) : now;
      for (var k = p; k < n; k++) anims.push({ piece: k, t0: startAt + (k - p) * timing.gap, sounded: false });
    }

    function animLen(an) {
      var r = world.ranges[an.piece];
      return timing.dur + timing.stagger * Math.max(0, r[1] - r[0] - 1) + timing.puff;
    }

    /* Advance animations. Returns the number of pieces that just landed (for sound). */
    function update(now) {
      var landed = 0;
      for (var k = 0; k < anims.length; k++) {
        if (!anims[k].sounded && now - anims[k].t0 > timing.dur * 0.7) { anims[k].sounded = true; landed++; }
      }
      while (anims.length && now - anims[0].t0 > animLen(anims[0])) anims.shift();
      shown = anims.length ? anims[0].piece : target;
      return landed;
    }

    function draw(ctx, t, o) {
      o = o || {};
      var now = o.now != null ? o.now : t * 1000;
      var end = L.voxelEnd(shown, world.vox.length, world.pieces);
      if (end !== shownEnd) rebuildWorld(end);
      ctx.drawImage(base, 0, 0);
      drawSky(ctx, t);
      if (world.water) drawWater(ctx, t);
      ctx.drawImage(wc, 0, 0);
      drawAnims(ctx, now);
      if (o.ghost) drawGhost(ctx, o.ghost, t);
      drawCrack(ctx, now);
      drawEmitters(ctx, t, end);
      if (world.gulls) drawGulls(ctx, t);
    }

    return {
      world: world, layout: layout, draw: draw, placeTo: placeTo, update: update, crack: startCrack,
      setTiming: function (tm, m) { for (var k in tm) timing[k] = tm[k]; if (m) maxAnim = m; },
      busy: function () { return anims.length > 0 || !!crack; },
      shownPieces: function () { return shown; },
      size: function () { return { w: Wpx, h: Hpx }; }
    };
  }

  return { G: G, LIST: LIST, getWorld: getWorld, createScene: createScene, _drawVoxel: drawVoxel };
});
