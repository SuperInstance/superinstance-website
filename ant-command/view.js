// Ant Command: the view. Draws the meadow from any camera: high over the field,
// behind one ant, or through its eyes. It only reads the game; it changes nothing.
const AntView = (() => {
  const TAU_COL = "53,208,196", YOU_COL = "255,93,58", NEAR = 0.3, FAR = 160;
  const KIND = { sugar: "Sugar cube", berry: "Berry", seed: "Seed", crumb: "Cookie crumb", nest: "Nest" };

  function wrap(a) { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; }
  function mix(a, b, t) { const p = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)); const A = p(a), B = p(b); return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * t)).join(",")})`; }

  // Where ant `ant` is after walking `dist` steps along its closed trip, its heading,
  // and how many crumbs it has reached (0 = just left the nest; steps.length+1 = home).
  function antAt(game, ant, dist) {
    const P = game.m.pts, d = game.d, t = ant.tour; let rem = Math.max(0, dist);
    for (let k = 0; k < t.length; k++) {
      const a = t[k], b = t[(k + 1) % t.length], L = d[a][b];
      if (rem <= L) { const f = L > 0 ? rem / L : 0; return { x: P[a][0] + (P[b][0] - P[a][0]) * f, y: P[a][1] + (P[b][1] - P[a][1]) * f, h: Math.atan2(P[b][1] - P[a][1], P[b][0] - P[a][0]), reached: k, home: false }; }
      rem -= L;
    }
    const n0 = P[0], last = P[t[t.length - 1]];
    return { x: n0[0], y: n0[1], h: Math.atan2(n0[1] - last[1], n0[0] - last[0]), reached: t.length, home: true };
  }

  class View {
    constructor(cv) {
      this.cv = cv; this.ctx = cv.getContext("2d"); this.W = 0; this.H = 0; this.DPR = 1;
      this.cam = { x: 50, y: -10, E: 80, phi: 0.95, th: Math.PI / 2, hz: 0.3 };
      this.hits = []; this.orbit = Math.PI / 2;
    }
    resize(dprCap) {
      this.DPR = Math.min(dprCap || 2, window.devicePixelRatio || 1); this.W = this.cv.clientWidth; this.H = this.cv.clientHeight;
      this.cv.width = Math.round(this.W * this.DPR); this.cv.height = Math.round(this.H * this.DPR);
    }
    // The camera each mode wants. `sel` is the followed ant's position and heading.
    goal(mode, game, sel) {
      const portrait = this.H > this.W;
      if (mode === "overhead" || !sel) {
        const P = game.m.pts, cx = P.reduce((s, p) => s + p[0], 0) / P.length, cy = P.reduce((s, p) => s + p[1], 0) / P.length;
        const back = portrait ? 56 : 62, E = portrait ? 148 : 84;
        return { x: cx - Math.cos(this.orbit) * back, y: cy - Math.sin(this.orbit) * back, E, phi: portrait ? 1.2 : 0.92, th: this.orbit };
      }
      if (mode === "chase") return { x: sel.x - Math.cos(sel.h) * 7, y: sel.y - Math.sin(sel.h) * 7, E: 4.2, phi: 0.36, th: sel.h };
      return { x: sel.x, y: sel.y, E: 1.25, phi: 0.2, th: sel.h };
    }
    ease(goal, dt, instant) {
      const c = this.cam, k = instant ? 1 : Math.min(1, dt * 4);
      c.x += (goal.x - c.x) * k; c.y += (goal.y - c.y) * k; c.E += (goal.E - c.E) * k; c.phi += (goal.phi - c.phi) * k;
      c.th += wrap(goal.th - c.th) * k;
      return Math.hypot(goal.x - c.x, goal.y - c.y) + Math.abs(goal.E - c.E) + Math.abs(wrap(goal.th - c.th)) * 10 > 0.05;
    }
    basis() {
      const c = this.cam, F = 0.9 * Math.max(this.W, this.H * 0.85);
      return { c: Math.cos(c.th), s: Math.sin(c.th), cp: Math.cos(c.phi), sp: Math.sin(c.phi), F, cx: this.W / 2, cy: this.H * 0.5, E: c.E, x: c.x, y: c.y };
    }
    proj(B, x, y, z) {
      const dx = x - B.x, dy = y - B.y, f = dx * B.c + dy * B.s, s = dx * B.s - dy * B.c;
      const depth = f * B.cp + (B.E - (z || 0)) * B.sp; if (depth < NEAR) return null;
      const up = f * B.sp - (B.E - (z || 0)) * B.cp;
      return { x: B.cx + s / depth * B.F, y: B.cy - up / depth * B.F, f: depth, k: B.F / depth };
    }
    // state: { game, dist (steps walked today), sel (ant index), mode, time, sparks }
    render(st) {
      const { ctx, W, H } = this, g = st.game, T = g.m.theme, B = this.basis();
      ctx.setTransform(this.DPR, 0, 0, this.DPR, 0, 0);
      const hz = B.cy - B.sp / B.cp * B.F;
      // Sky and far hills, if the horizon is on screen.
      if (hz > 0) {
        const sg = ctx.createLinearGradient(0, 0, 0, hz); sg.addColorStop(0, T.sky[0]); sg.addColorStop(1, T.sky[1]);
        ctx.fillStyle = sg; ctx.fillRect(0, 0, W, Math.min(H, hz + 1));
        const rel = wrap(0.9 - this.cam.th), sx = B.cx - Math.tan(rel) * B.F;
        if (Math.abs(rel) < 1.2) { ctx.fillStyle = T.sun; ctx.globalAlpha = 0.9; ctx.beginPath(); ctx.arc(sx, hz * 0.4, Math.max(12, W * 0.03), 0, 7); ctx.fill(); ctx.globalAlpha = 1; }
        ctx.fillStyle = T.far; ctx.beginPath(); ctx.moveTo(0, hz + 1);
        for (let x = 0; x <= W + 8; x += 8) {
          const a = this.cam.th - Math.atan((x - B.cx) / B.F); let hh = 0;
          for (const h of g.m.hills) { const d = wrap(a - h.a) / h.w; hh += h.h * Math.exp(-d * d); }
          ctx.lineTo(x, hz - hh * H);
        }
        ctx.lineTo(W, hz + 1); ctx.closePath(); ctx.fill();
      }
      const top = Math.max(0, hz), gg = ctx.createLinearGradient(0, top, 0, H);
      gg.addColorStop(0, hz > 0 ? mix(T.ground[0], T.fog, 0.45) : T.ground[0]); gg.addColorStop(Math.min(1, 0.25), T.ground[0]); gg.addColorStop(1, T.ground[1]);
      ctx.fillStyle = gg; ctx.fillRect(0, top, W, H - top);
      this.dots(B, T, g);
      this.trails(B, g, st);
      this.things(B, T, g, st);
    }
    dots(B, T, g) {
      const { ctx, W } = this, near = this.cam.E < 10;
      ctx.fillStyle = T.night ? "rgba(180,200,255,.16)" : "rgba(40,30,10,.16)";
      for (const d of g.m.dots) {
        if (near) { const dx = d.x - B.x, dy = d.y - B.y; if (dx * dx + dy * dy > 900) continue; }
        const p = this.proj(B, d.x, d.y, 0); if (!p || p.x < -4 || p.x > W + 4) continue;
        const r = Math.max(0.8, (0.1 + 0.14 * d.s) * p.k); ctx.fillRect(p.x - r, p.y - r * 0.5, 2 * r, r);
      }
    }
    ribbon(B, p, q, width, rgb, alpha) {
      const ctx = this.ctx, L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L < 1e-6) return;
      const ux = (q[0] - p[0]) / L, uy = (q[1] - p[1]) / L, nx = -uy * width / 2, ny = ux * width / 2, N = Math.max(2, Math.ceil(L / (this.cam.E > 20 ? 6 : 1.5)));
      let pl = null, pr = null;
      ctx.fillStyle = `rgba(${rgb},${alpha.toFixed(3)})`;
      for (let i = 0; i <= N; i++) {
        const t = i / N, x = p[0] + (q[0] - p[0]) * t, y = p[1] + (q[1] - p[1]) * t;
        const l = this.proj(B, x + nx, y + ny, 0), r = this.proj(B, x - nx, y - ny, 0);
        if (l && r && pl && pr) {
          ctx.beginPath(); ctx.moveTo(pl.x, pl.y); ctx.lineTo(pr.x, pr.y); ctx.lineTo(r.x, r.y); ctx.lineTo(l.x, l.y); ctx.closePath(); ctx.fill();
          if (Math.abs(l.x - r.x) + Math.abs(l.y - r.y) < 1.5) { ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo((pl.x + pr.x) / 2, (pl.y + pr.y) / 2); ctx.lineTo((l.x + r.x) / 2, (l.y + r.y) / 2); ctx.stroke(); }
        }
        pl = l; pr = r;
      }
    }
    trails(B, g, st) {
      // Brightness shows how much stronger a trail is than the weakest one, so a fresh
      // meadow, where every path smells the same, shows no trails at all.
      const n = g.n, P = g.m.pts; let lo = Infinity, hi = 0;
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const v = g.ph.get(i, j); lo = Math.min(lo, v); hi = Math.max(hi, v); }
      const span = hi - lo, wide = this.cam.E > 20 ? 1 : 0.6;
      if (span > hi * 1e-6) for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        const t = (g.ph.get(i, j) - lo) / span; if (t < 0.08) continue;
        this.ribbon(B, P[i], P[j], (0.3 + 1.2 * t) * wide, TAU_COL, 0.22 + 0.68 * t);
      }
      // The followed ant's path walked so far today.
      const ant = g.ants[st.sel]; if (!ant) return;
      const here = antAt(g, ant, st.dist), t = ant.tour;
      for (let k = 0; k < here.reached && k < t.length; k++) this.ribbon(B, P[t[k]], P[t[(k + 1) % t.length]], 0.5, YOU_COL, 0.85);
      if (!here.home) this.ribbon(B, P[t[here.reached]], [here.x, here.y], 0.5, YOU_COL, 0.85);
    }
    things(B, T, g, st) {
      const { ctx, W } = this, m = g.m, items = [], near = this.cam.E < 10;
      const add = (x, y, kind, data, minf) => { const p = this.proj(B, x, y, 0); if (p && p.f > (minf || NEAR) && p.f < FAR && p.x > -W * 0.3 && p.x < W * 1.3) items.push({ p, kind, data }); };
      if (near) for (const b of m.blades) { const dx = b.x - B.x, dy = b.y - B.y; if (dx * dx + dy * dy < 900) add(b.x, b.y, "blade", b, 0.9); }
      for (const b of m.pebbles) add(b.x, b.y, "pebble", b, 0.9);
      for (const b of m.giants) add(b.x, b.y, "giant", b, 4);
      m.pts.forEach((p, k) => add(p[0], p[1], k ? "crumb" : "nest", k, k ? 0.6 : 1.5));
      this.hits = [];
      g.ants.forEach((ant, a) => {
        const at = antAt(g, ant, st.dist); if (at.home && a !== st.sel) return;
        const off = at.home ? 0 : 0.35 * ((a % 3) - 1);
        add(at.x + Math.cos(at.h + 1.57) * off, at.y + Math.sin(at.h + 1.57) * off, "ant", { a, ant, at }, a === st.sel && this.cam.E < 2 ? 99 : 0.8);
      });
      for (const s of st.sparks || []) add(s.x, s.y, "spark", s, 0.5);
      items.sort((a, b) => b.p.f - a.p.f);
      const cp = B.cp;
      for (const it of items) {
        const p = it.p, fog = Math.min(1, p.f / FAR), hk = p.k * (0.35 + 0.65 * cp);
        ctx.globalAlpha = 1 - fog * 0.5;
        if (it.kind === "blade") { const b = it.data, h = b.h * hk; ctx.strokeStyle = T.blade[b.c]; ctx.lineWidth = Math.max(1, 0.08 * p.k); ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.quadraticCurveTo(p.x + b.lean * h * 0.3, p.y - h * 0.6, p.x + b.lean * h, p.y - h); ctx.stroke(); }
        else if (it.kind === "pebble") { const r = it.data.s * p.k * 0.5; ctx.fillStyle = T.night ? "#56607a" : "#a39684"; ctx.beginPath(); ctx.ellipse(p.x, p.y - r * 0.3, r, r * (0.35 + 0.4 * B.sp), 0, 0, 7); ctx.fill(); }
        else if (it.kind === "giant") {
          const b = it.data, h = b.h * hk, w = Math.max(1.5, b.w * p.k);
          ctx.fillStyle = T.blade[b.c]; ctx.beginPath(); ctx.moveTo(p.x - w / 2, p.y); ctx.lineTo(p.x + w / 2, p.y); ctx.lineTo(p.x + w * 0.1, p.y - h); ctx.closePath(); ctx.fill();
          if (b.flower) { const r = Math.max(2, 1.3 * p.k), cols = ["#ffd23f", "#ff7eb6", "#ffffff", "#b388ff"]; ctx.fillStyle = cols[b.hue]; for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283; ctx.beginPath(); ctx.arc(p.x + w * 0.1 + Math.cos(a) * r, p.y - h + Math.sin(a) * r * 0.6, r * 0.6, 0, 7); ctx.fill(); } ctx.fillStyle = "#f2a900"; ctx.beginPath(); ctx.arc(p.x + w * 0.1, p.y - h, r * 0.45, 0, 7); ctx.fill(); }
        } else if (it.kind === "nest") {
          const r = 3.2 * p.k; ctx.fillStyle = "#8a5a2b"; ctx.beginPath(); ctx.ellipse(p.x, p.y, r, r * (0.45 + 0.3 * cp), 0, Math.PI, 0); ctx.fill();
          ctx.fillStyle = "#3b220f"; ctx.beginPath(); ctx.ellipse(p.x, p.y - r * 0.15, r * 0.28, r * 0.2, 0, 0, 7); ctx.fill();
          this.label(p.x, p.y - r * 0.9, "Nest", false);
        } else if (it.kind === "crumb") {
          const k = it.data, s = Math.max(4, 1.6 * p.k), kind = m.kinds[k], y = p.y - s * 0.55;
          if (kind === "sugar") { ctx.fillStyle = "#fbfbff"; ctx.fillRect(p.x - s / 2, p.y - s, s, s); ctx.fillStyle = "#d8def0"; ctx.fillRect(p.x, p.y - s, s / 2, s); }
          else if (kind === "berry") { ctx.fillStyle = "#d7263d"; ctx.beginPath(); ctx.arc(p.x, y, s * 0.55, 0, 7); ctx.fill(); ctx.fillStyle = "rgba(255,255,255,.6)"; ctx.beginPath(); ctx.arc(p.x - s * 0.18, y - s * 0.18, s * 0.12, 0, 7); ctx.fill(); }
          else if (kind === "seed") { ctx.fillStyle = "#d9b26f"; ctx.beginPath(); ctx.ellipse(p.x, y, s * 0.32, s * 0.55, 0.3, 0, 7); ctx.fill(); }
          else { ctx.fillStyle = "#e0a448"; ctx.beginPath(); ctx.moveTo(p.x - s * 0.6, p.y); ctx.lineTo(p.x - s * 0.4, p.y - s * 0.8); ctx.lineTo(p.x + s * 0.3, p.y - s * 0.95); ctx.lineTo(p.x + s * 0.65, p.y - s * 0.2); ctx.closePath(); ctx.fill(); }
          if (this.cam.E > 10 || p.f < 40) this.label(p.x, p.y - s * 1.15, String(k), false);
        } else if (it.kind === "ant") {
          const { a, at } = it.data, sel = a === st.sel, s = Math.max(sel ? 5 : 3.5, 0.6 * p.k), y = p.y - s * 0.45, wig = Math.sin(st.time * 12 + a) * s * 0.15;
          if (sel) { ctx.strokeStyle = "#ff5d3a"; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.ellipse(p.x, p.y, s * 1.6, s * (0.6 + 0.5 * B.sp), 0, 0, 7); ctx.stroke(); }
          ctx.strokeStyle = "#1b120c"; ctx.lineWidth = Math.max(1, s * 0.08);
          for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(p.x + i * s * 0.25, y); ctx.lineTo(p.x + i * s * 0.35 + (i ? wig : -wig), p.y); ctx.stroke(); }
          ctx.fillStyle = it.data.ant.scout ? "#5b2a86" : "#24160d";
          [[-0.45, 0.2], [0, 0.17], [0.42, 0.26]].forEach(([dx, r]) => { ctx.beginPath(); ctx.ellipse(p.x + dx * s, y, r * s * 1.3, r * s, 0, 0, 7); ctx.fill(); });
          if (sel && this.cam.E > 2) this.label(p.x, p.y - s * 1.6, `Ant ${a + 1}`, true);
          const R = Math.max(22, s * 1.4); this.hits.push({ a, x: p.x, y: p.y - s * 0.4, r: R, f: p.f });
        } else if (it.kind === "spark") {
          const s = it.data, r = (0.5 + s.t * 3) * p.k; ctx.strokeStyle = `rgba(255,236,140,${(1 - s.t).toFixed(2)})`; ctx.lineWidth = 2;
          for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283; ctx.beginPath(); ctx.moveTo(p.x + Math.cos(a) * r * 0.4, p.y - 1.2 * p.k + Math.sin(a) * r * 0.4); ctx.lineTo(p.x + Math.cos(a) * r, p.y - 1.2 * p.k + Math.sin(a) * r); ctx.stroke(); }
        }
      }
      ctx.globalAlpha = 1;
    }
    label(x, y, text, on) {
      const ctx = this.ctx; ctx.font = `600 ${on ? 15 : 13}px Inter, system-ui, sans-serif`;
      const w = ctx.measureText(text).width + 12, h = on ? 24 : 20;
      ctx.fillStyle = on ? "#ff5d3a" : "rgba(20,14,10,.72)"; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x - w / 2, y - h, w, h, 10) : ctx.rect(x - w / 2, y - h, w, h); ctx.fill();
      ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(text, x, y - h / 2 + 1);
    }
    // The ant under a tap, nearest the camera first.
    pick(x, y) { let best = null; for (const h of this.hits) if ((h.x - x) ** 2 + (h.y - y) ** 2 <= h.r * h.r && (!best || h.f < best.f)) best = h; return best ? best.a : null; }
  }
  return { View, antAt, KIND, wrap };
})();
if (typeof module !== "undefined") module.exports = AntView;
