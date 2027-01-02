// Line-for-line JavaScript port of the ant-colony crate, version 0.2.0: Ant System with
// elitist ants, Ant Colony System (pseudo-random proportional rule, step-by-step local
// update with ants in lockstep, global update on the best tour's edges only) and MAX-MIN
// Ant System (limits recomputed from the best tour), all depositing on closed tours.
// Checked against the Rust crate by verify.js (same tours and lengths, bit for bit).
const ACO = (() => {
  const M64 = (1n << 64n) - 1n;
  class Rng {
    constructor(seed) { this.s = BigInt(seed) === 0n ? 1n : BigInt(seed) & M64; }
    nextU64() { this.s = (this.s * 6364136223846793005n + 1442695040888963407n) & M64; return this.s; }
    f64() { return Number(this.nextU64() >> 11n) / 9007199254740992; }
    range(a, b) { return a + Math.floor(this.f64() * (b - a)); }
  }
  // Edges of a closed tour, in order, ending with last -> first (tour_edges in pheromone.rs).
  function tourEdges(t) {
    const e = []; for (let k = 0; k + 1 < t.length; k++) e.push([t[k], t[k + 1]]);
    if (t.length > 1) e.push([t[t.length - 1], t[0]]);
    return e;
  }
  class Pher {
    constructor(n, init, rho) { this.n = n; this.rho = rho; this.t = new Float64Array(n * n).fill(init); }
    get(i, j) { return this.t[i * this.n + j]; }
    set(i, j, v) { this.t[i * this.n + j] = v; this.t[j * this.n + i] = v; }
    evaporate() { const f = 1 - this.rho; for (let k = 0; k < this.t.length; k++) this.t[k] *= f; }
    // Open path: no closing edge (PheromoneMatrix::deposit).
    deposit(p, a) { for (let k = 0; k + 1 < p.length; k++) { const i = p[k], j = p[k + 1]; this.t[i * this.n + j] += a; this.t[j * this.n + i] += a; } }
    // Closed tour, closing edge included (PheromoneMatrix::deposit_tour).
    depositTour(p, a) { for (const [i, j] of tourEdges(p)) { this.t[i * this.n + j] += a; this.t[j * this.n + i] += a; } }
    clamp(lo, hi) { for (let k = 0; k < this.t.length; k++) this.t[k] = Math.min(hi, Math.max(lo, this.t[k])); }
  }
  // Weights an ant at `cur` gives each unvisited city (candidate_weights in colony.rs).
  function weights(ph, d, cur, visited, alpha, beta) {
    const out = []; let total = 0;
    for (let j = 0; j < ph.n; j++) {
      if (!visited[j] && j !== cur) {
        const dd = d[cur][j], tau = ph.get(cur, j), eta = dd > 0 ? 1 / dd : 1e10;
        const p = Math.pow(tau, alpha) * Math.pow(eta, beta);
        out.push([j, p]); total += p;
      }
    }
    return { out, total };
  }
  function roulette(out, total, rng) {
    const r = rng.f64() * total; let cum = 0;
    for (const [j, p] of out) { cum += p; if (cum >= r) return j; }
    return out[0][0];
  }
  function argmax(out) { let b = out[0]; for (let k = 1; k < out.length; k++) if (out[k][1] > b[1]) b = out[k]; return b[0]; }
  // Ant System construction (construct_solution).
  function construct(ph, d, start, alpha, beta, rng) {
    const n = ph.n, visited = new Array(n).fill(false), tour = [start];
    let cur = start; visited[cur] = true;
    while (tour.length < n) {
      const { out, total } = weights(ph, d, cur, visited, alpha, beta);
      if (!out.length) break;
      const next = roulette(out, total, rng);
      visited[next] = true; tour.push(next); cur = next;
    }
    return tour;
  }
  function tourLength(t, d) {
    let L = 0; for (let k = 0; k + 1 < t.length; k++) L += d[t[k]][t[k + 1]];
    if (t.length > 1) L += d[t[t.length - 1]][t[0]];
    return L;
  }
  function nnLength(d) {
    const n = d.length; if (n === 0) return 0; let best = Number.MAX_VALUE;
    for (let s = 0; s < n; s++) {
      const seen = new Array(n).fill(false), t = [s]; seen[s] = true;
      while (t.length < n) {
        const c = t[t.length - 1]; let nx = -1;
        for (let j = 0; j < n; j++) if (!seen[j] && (nx < 0 || d[c][j] < d[c][nx])) nx = j;
        seen[nx] = true; t.push(nx);
      }
      const L = tourLength(t, d); if (L < best) best = L;
    }
    return best;
  }
  function distances(c) { return c.map(a => c.map(b => Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2))); }
  // MMAS::trail_limits: [tauMin, tauMax].
  function mmasLimits(rho, bestLen, n) { const hi = 1 / (rho * bestLen); return [hi / (2 * n), hi]; }

  // A colony you can step one iteration at a time. kind: "as" | "acs" | "mmas".
  // Options: ants, alpha, beta, rho; elitist (as); q0 and phi (acs).
  class Colony {
    constructor(kind, d, o, rng) {
      Object.assign(this, { kind, d, o, rng, n: d.length, iter: 0, history: [], lastTours: [], found: false });
      const n = this.n;
      this.best = [...Array(n).keys()]; this.bestLen = tourLength(this.best, d);
      if (n === 0) { this.ph = new Pher(0, 0, o.rho); return; }
      if (kind === "as") {
        this.ph = new Pher(n, 1 / n, o.rho);
      } else if (kind === "acs") {
        if (typeof o.q0 !== "number" || typeof o.phi !== "number") throw new Error("ACS needs numeric q0 and phi");
        this.tau0 = 1 / (n * nnLength(d));
        this.ph = new Pher(n, this.tau0, o.rho);
      } else {
        if (!(o.rho > 0)) throw new Error("MMAS: rho must be positive");
        [this.tauMin, this.tauMax] = mmasLimits(o.rho, nnLength(d), n);
        this.ph = new Pher(n, this.tauMax, o.rho);
      }
    }
    // A candidate for best tour. Ant System keeps a strict `<` against its starting tour
    // 0..n-1; ACS and MMAS take their first tour unconditionally (an Option in Rust).
    offer(t, L) {
      if ((this.kind !== "as" && !this.found) || L < this.bestLen) { this.found = true; this.bestLen = L; this.best = t.slice(); }
    }
    step() {
      const { d, o, n, ph, rng } = this; const tours = [];
      if (n === 0) { this.iter++; this.history.push(0); this.lastTours = []; return; }
      if (this.kind === "as") {
        ph.evaporate();
        for (let a = 0; a < o.ants; a++) {
          const t = construct(ph, d, a % n, o.alpha, o.beta, rng), L = tourLength(t, d);
          this.offer(t, L); ph.depositTour(t, 1 / L); tours.push(t);
        }
        if (o.elitist > 0) ph.depositTour(this.best, o.elitist / this.bestLen);
      } else if (this.kind === "acs") {
        const { phi, q0, alpha, beta } = o, tau0 = this.tau0;
        const local = (i, j) => ph.set(i, j, (1 - phi) * ph.get(i, j) + phi * tau0);
        const vis = [];
        for (let a = 0; a < o.ants; a++) { tours.push([a % n]); const v = new Array(n).fill(false); v[a % n] = true; vis.push(v); }
        // Lockstep: every ant takes step s before any ant takes step s + 1.
        for (let s = 1; s < n; s++) {
          for (let a = 0; a < o.ants; a++) {
            const t = tours[a], cur = t[t.length - 1];
            const { out, total } = weights(ph, d, cur, vis[a], alpha, beta);
            const next = rng.f64() < q0 ? argmax(out) : roulette(out, total, rng);
            vis[a][next] = true; t.push(next); local(cur, next);
          }
        }
        if (n > 1) for (const t of tours) local(t[n - 1], t[0]);
        for (const t of tours) this.offer(t, tourLength(t, d));
        if (this.found) {
          const delta = 1 / this.bestLen;
          for (const [i, j] of tourEdges(this.best)) ph.set(i, j, (1 - o.rho) * ph.get(i, j) + o.rho * delta);
        }
      } else {
        let ib = null, ibL = 0;
        for (let a = 0; a < o.ants; a++) {
          const t = construct(ph, d, a % n, o.alpha, o.beta, rng), L = tourLength(t, d);
          tours.push(t); if (ib === null || L < ibL) { ibL = L; ib = t; }
        }
        if (ib !== null) this.offer(ib, ibL);
        if (this.found) {
          [this.tauMin, this.tauMax] = mmasLimits(o.rho, this.bestLen, n);
          ph.evaporate(); ph.depositTour(this.best, 1 / this.bestLen); ph.clamp(this.tauMin, this.tauMax);
        }
      }
      this.iter++; this.history.push(this.bestLen); this.lastTours = tours;
    }
  }
  return { Rng, Pher, Colony, construct, weights, roulette, argmax, tourEdges, tourLength, nnLength, distances, mmasLimits };
})();
if (typeof module !== "undefined") module.exports = ACO;
