// Follow your nose: the rules of the ant game, with no drawing in them.
// The colony uses the Ant System rule from aco.js (the line-for-line port of the
// ant-colony crate, version 0.2.0): each ant picks its next crumb with chance
// proportional to trail^alpha * closeness^beta, every trail loses a share rho each
// night, and each ant adds 1 / (its trip length) to every path of its closed trip.
// The player is one more ant and follows the same rules.
const GameCore = (() => {
  const A = typeof ACO !== "undefined" ? ACO : require("./aco.js");

  const LEVELS = [
    { id: "nose", name: "Follow your nose", crumbs: 5, alpha: 0, beta: 2, rho: 0.1, warm: 0, days: 3, trails: false,
      lesson: "No ant has been here yet, so there are no trails. All you can smell is how close each crumb is. Closer crumbs smell stronger: closeness is 1 divided by the distance." },
    { id: "trail", name: "The glowing trail", crumbs: 7, alpha: 1, beta: 2, rho: 0.1, warm: 6, days: 3, trails: true,
      lesson: "Other ants have walked here for six days. Every ant leaves a scent trail, and short trips leave stronger scent. Now each crumb's smell mixes the trail with the closeness." },
    { id: "rain", name: "Rainy nights", crumbs: 7, alpha: 1, beta: 2, rho: 0.35, warm: 3, days: 3, trails: true,
      lesson: "Each night, rain washes away part of every trail. Heavy rain makes the colony forget old mistakes fast, but it also forgets good paths if nobody walks them." },
    { id: "beat", name: "Beat the colony", crumbs: 9, alpha: 1, beta: 2, rho: 0.1, warm: 4, days: 3, trails: true,
      lesson: "Nine crumbs. The colony's ants are good at this. Can you find a shorter trip than any of them, or even the shortest trip there is?" },
    { id: "lab", name: "Queen's lab", crumbs: 8, alpha: 1, beta: 2, rho: 0.1, warm: 2, days: 99, trails: true, lab: true,
      lesson: "Your own meadow. Change how much ants trust trails, how much they trust closeness, and how hard it rains, then watch what the colony does." }
  ];

  const ADJ = ["Clover", "Dandelion", "Pebble", "Mossy", "Sunny", "Thistle", "Honey", "Fern", "Acorn", "Puddle", "Bramble", "Poppy"];
  const NOUN = ["Hollow", "Flats", "Garden", "Meadow", "Corner", "Patch", "Dell", "Ridge", "Nook", "Field"];
  const THEMES = [
    { id: "spring", sky: ["#8fd3ff", "#e9f7ff"], far: "#6fae5a", ground: ["#7fc25a", "#3f7f2e"], blade: ["#3f8f2c", "#5fb03e", "#2e6e22"], fog: "#cdebd6", sun: "#fff3b0", night: false },
    { id: "autumn", sky: ["#ffb36b", "#ffe7c9"], far: "#b8683a", ground: ["#d9924a", "#8a4b22"], blade: ["#a8552a", "#c97a2e", "#7f3c1c"], fog: "#f4d2ad", sun: "#fff0cf", night: false },
    { id: "desert", sky: ["#6cc4ff", "#fdf1d6"], far: "#d8a55c", ground: ["#f0cf8a", "#c99a52"], blade: ["#8aa54a", "#a9bd5a", "#6f8a3a"], fog: "#fbe8c2", sun: "#ffffff", night: false },
    { id: "moon", sky: ["#0c1633", "#2c3f72"], far: "#1c2b4c", ground: ["#2f4a3f", "#15261f"], blade: ["#2e5a45", "#3f7a5a", "#1f4032"], fog: "#2a3b5e", sun: "#f3f1d8", night: true }
  ];
  const KINDS = ["sugar", "berry", "seed", "crumb"];

  // A meadow from a seed: the nest (index 0) and crumbs placed at least `gap` apart,
  // plus scenery. Everything comes from the seed, so the same seed gives the same meadow.
  function makeMeadow(seed, crumbs) {
    const r = new A.Rng(seed), n = crumbs + 1, pts = [[50 + (r.f64() - 0.5) * 20, 50 + (r.f64() - 0.5) * 20]];
    const gap = Math.max(9, 34 - 2.2 * n);
    let tries = 0;
    while (pts.length < n && tries < 5000) {
      tries++;
      const p = [8 + r.f64() * 84, 8 + r.f64() * 84];
      if (pts.every(q => (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 >= gap * gap)) pts.push(p);
    }
    while (pts.length < n) pts.push([8 + r.f64() * 84, 8 + r.f64() * 84]);
    const theme = THEMES[r.range(0, THEMES.length)];
    const name = `${ADJ[r.range(0, ADJ.length)]} ${NOUN[r.range(0, NOUN.length)]}`;
    const kinds = pts.map((_, i) => i === 0 ? "nest" : KINDS[r.range(0, KINDS.length)]);
    const blades = Array.from({ length: 520 }, () => ({ x: -10 + r.f64() * 120, y: -10 + r.f64() * 120, h: 0.6 + r.f64() * 1.6, c: r.range(0, 3), lean: (r.f64() - 0.5) * 0.6 }));
    const giants = Array.from({ length: 34 }, () => ({ x: -20 + r.f64() * 140, y: -20 + r.f64() * 140, h: 6 + r.f64() * 12, w: 0.6 + r.f64() * 0.9, c: r.range(0, 3), flower: r.f64() < 0.35, hue: r.range(0, 4) }));
    const pebbles = Array.from({ length: 60 }, () => ({ x: -10 + r.f64() * 120, y: -10 + r.f64() * 120, s: 0.4 + r.f64() * 1.2 }));
    const hills = Array.from({ length: 14 }, (_, k) => ({ a: k / 14 * Math.PI * 2 + r.f64() * 0.3, w: 0.18 + r.f64() * 0.32, h: 0.015 + r.f64() * 0.05 }));
    const dots = Array.from({ length: 900 }, () => ({ x: -10 + r.f64() * 120, y: -10 + r.f64() * 120, s: r.f64() }));
    return { seed, name, theme, pts, kinds, d: A.distances(pts), blades, giants, pebbles, hills, dots };
  }

  // Shortest closed trip through every point, by Held and Karp's dynamic programme.
  // Exact; fine up to about 13 points. Returns { len, tour } with the tour starting at 0.
  function shortestTrip(d) {
    const n = d.length;
    if (n <= 1) return { len: 0, tour: n ? [0] : [] };
    if (n === 2) return { len: d[0][1] * 2, tour: [0, 1] };
    const m = n - 1, S = 1 << m, INF = Infinity;
    const dp = new Float64Array(S * m).fill(INF), par = new Int8Array(S * m).fill(-1);
    for (let j = 0; j < m; j++) dp[(1 << j) * m + j] = d[0][j + 1];
    for (let s = 1; s < S; s++) for (let j = 0; j < m; j++) {
      const v = dp[s * m + j]; if (v === INF || !(s & (1 << j))) continue;
      for (let k = 0; k < m; k++) {
        if (s & (1 << k)) continue;
        const t = s | (1 << k), w = v + d[j + 1][k + 1];
        if (w < dp[t * m + k]) { dp[t * m + k] = w; par[t * m + k] = j; }
      }
    }
    let best = INF, last = -1; const full = S - 1;
    for (let j = 0; j < m; j++) { const w = dp[full * m + j] + d[j + 1][0]; if (w < best) { best = w; last = j; } }
    const tour = []; let s = full, j = last;
    while (j >= 0) { tour.push(j + 1); const p = par[s * m + j]; s &= ~(1 << j); j = p; }
    tour.push(0); tour.reverse();
    return { len: best, tour };
  }

  // How a trip scores against the shortest one: 3 stars for the shortest, 2 within 5%.
  function stars(len, best) { const q = len / best; return q <= 1 + 1e-9 ? 3 : q <= 1.05 ? 2 : 1; }

  // Half-life of an unwalked trail under rain rho: (1 - rho)^t = 1/2.
  function halfLife(rho) { return rho > 0 && rho < 1 ? Math.log(0.5) / Math.log(1 - rho) : Infinity; }

  // One game: a meadow, a pheromone matrix, and days of colony + player trips.
  class Game {
    constructor(level, seed, opts) {
      const L = Object.assign({}, level, opts || {});
      Object.assign(this, { level: L, seed, day: 0, log: [] });
      this.m = makeMeadow(seed, L.crumbs);
      this.n = this.m.pts.length;
      this.rng = new A.Rng(seed * 31 + 7);
      this.ph = new A.Pher(this.n, 1 / this.n, L.rho);
      this.best = shortestTrip(this.m.d);
      this.ants = Math.max(4, this.n);
      this.colonyTours = [];
      for (let k = 0; k < L.warm; k++) this.night(this.colonyDay(), null);
      this.startDay();
    }
    // The colony's trips for one day, each from the nest, by the crate's construction rule.
    colonyDay() {
      const { ph, m, level: L, rng } = this; const out = [];
      for (let a = 0; a < this.ants; a++) { const t = A.construct(ph, m.d, 0, L.alpha, L.beta, rng); out.push({ tour: t, len: A.tourLength(t, m.d) }); }
      return out;
    }
    // Night: rain takes rho of every trail, then each trip adds 1 / length on its paths.
    night(tours, player) {
      this.ph.evaporate();
      for (const t of tours) this.ph.depositTour(t.tour, 1 / t.len);
      if (player) this.ph.depositTour(player.tour, 1 / player.len);
      this.day++;
    }
    startDay() {
      this.trip = [0]; this.visited = new Array(this.n).fill(false); this.visited[0] = true;
      this.colonyTours = this.colonyDay();
    }
    at() { return this.trip[this.trip.length - 1]; }
    done() { return this.trip.length === this.n; }
    // The player's choices from where they stand: each unvisited crumb with its trail,
    // closeness, weight and chance, exactly as an ant of the colony weighs them.
    choices() {
      const cur = this.at(), L = this.level;
      const { out, total } = A.weights(this.ph, this.m.d, cur, this.visited, L.alpha, L.beta);
      return out.map(([j, w]) => ({ j, dist: this.m.d[cur][j], tau: this.ph.get(cur, j), eta: 1 / this.m.d[cur][j], weight: w, p: total > 0 ? w / total : 1 / out.length }));
    }
    // A choice drawn by the ant rule itself (roulette wheel), for "let my nose decide".
    noseChoice() {
      const L = this.level, { out, total } = A.weights(this.ph, this.m.d, this.at(), this.visited, L.alpha, L.beta);
      return A.roulette(out, total, this.rng);
    }
    go(j) {
      if (j < 0 || j >= this.n || this.visited[j]) throw new Error("not a free crumb: " + j);
      this.visited[j] = true; this.trip.push(j);
    }
    // End of day: compare the player's closed trip, the colony's best today and the
    // shortest trip, then run the night.
    endDay() {
      if (!this.done()) throw new Error("trip not finished");
      const len = A.tourLength(this.trip, this.m.d), cb = this.colonyTours.reduce((b, t) => t.len < b.len ? t : b);
      const res = { day: this.day + 1, tour: this.trip.slice(), len, colonyBest: cb, shortest: this.best, stars: stars(len, this.best.len), beatColony: len < cb.len - 1e-9, tiedColony: Math.abs(len - cb.len) <= 1e-9 };
      const before = this.trailSnapshot();
      this.night(this.colonyTours, { tour: this.trip, len });
      res.after = this.trailSnapshot(); res.before = before;
      this.log.push(res);
      return res;
    }
    // Strongest trail and the share of all scent on the shortest trip's paths.
    trailSnapshot() {
      let total = 0, onBest = 0, mx = 0; const n = this.n, E = new Set(A.tourEdges(this.best.tour).map(([i, j]) => i < j ? i * n + j : j * n + i));
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const t = this.ph.get(i, j); total += t; mx = Math.max(mx, t); if (E.has(i * n + j)) onBest += t; }
      return { total, mx, shareOnBest: total > 0 ? onBest / total : 0 };
    }
    maxTrail() { let mx = 0; for (let i = 0; i < this.n; i++) for (let j = i + 1; j < this.n; j++) mx = Math.max(mx, this.ph.get(i, j)); return mx; }
  }

  return { LEVELS, THEMES, makeMeadow, shortestTrip, stars, halfLife, Game };
})();
if (typeof module !== "undefined") module.exports = GameCore;
