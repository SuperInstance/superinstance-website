// Ant Command: the rules of the commander game, with no drawing in them.
// The colony runs the Ant System rule of the ant-colony crate (version 0.2.0, ported
// line for line in aco.js) on a meadow from meadow.js. You give orders; each order
// changes one part of the ants' rule, and the field officer reads the colony's numbers
// to suggest whether to steer. Standard library JavaScript; runs in Node for the tests.
const CommandCore = (() => {
  const A = typeof ACO !== "undefined" ? ACO : require("./aco.js");
  const M = typeof GameCore !== "undefined" ? GameCore : require("./meadow.js");

  // Every order, what it changes in the rule, and the words that name it.
  const ORDERS = {
    hold:   { label: "Hold steady", words: ["hold", "steady", "carry on", "keep going", "do nothing", "no change", "leave it", "wait"],
              explain: "Change nothing. The colony keeps its rule." },
    follow: { label: "Follow the trails", words: ["follow", "trail", "trails", "smell", "scent", "crowd"],
              explain: "Ants trust scent trails more: α goes up by 0.5." },
    nose:   { label: "Go for the closest", words: ["closest", "nearest", "close", "near", "nose", "distance", "short hop"],
              explain: "Ants trust closeness more: β goes up by 1." },
    rain:   { label: "Send rain", words: ["rain", "wash", "forget", "storm", "clear"],
              explain: "Old trails fade faster: ρ doubles, up to 0.5." },
    dry:    { label: "Stop the rain", words: ["dry", "stop the rain", "sun", "keep the trails", "remember"],
              explain: "Trails last longer: ρ halves, down to 0.02." },
    scouts: { label: "Send scouts", words: ["scout", "scouts", "explore", "explorers", "search"],
              explain: "A quarter of the ants ignore trails (α = 0) and explore." },
    recall: { label: "Call the scouts back", words: ["recall", "call back", "bring back", "no scouts", "stop scouting"],
              explain: "Scouts rejoin the colony and use its rule again." },
    mark:   { label: "Mark the best path", words: ["mark", "best path", "best route", "flag", "highlight", "elite"],
              explain: "Each night, extra scent goes on the best trip found so far (2 elitist ants)." },
    unmark: { label: "Stop marking", words: ["unmark", "stop marking", "no marking", "remove the mark"],
              explain: "No extra scent on the best trip." }
  };

  // The word that picks an order from what the commander said, among the options offered.
  // Numbers ("one", "two", "the first") pick by position. Returns an order id or null.
  function matchOrder(text, optionIds) {
    const t = " " + String(text || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ") + " ";
    const nums = [[" one ", " first ", " 1 "], [" two ", " second ", " 2 "], [" three ", " third ", " 3 "]];
    for (let i = 0; i < nums.length && i < optionIds.length; i++) if (nums[i].some(w => t.includes(w))) return optionIds[i];
    if ([" yes ", " do it ", " agreed ", " go ahead ", " sounds good ", " ok ", " okay "].some(w => t.includes(w))) return optionIds[0];
    let best = null, bestLen = 0;
    for (const id of Object.keys(ORDERS)) for (const w of ORDERS[id].words) {
      if (t.includes(" " + w + " ") && w.length > bestLen) { best = id; bestLen = w.length; }
    }
    return best;
  }

  class Command {
    constructor(seed, crumbs) {
      this.seed = seed;
      this.m = M.makeMeadow(seed, crumbs);
      this.n = this.m.pts.length; this.d = this.m.d;
      this.best = M.shortestTrip(this.d);
      this.rng = new A.Rng(seed * 131 + 17);
      this.orders = { alpha: 1, beta: 2, rho: 0.1, scouts: false, mark: false };
      this.ph = new A.Pher(this.n, 1 / this.n, this.orders.rho);
      this.antsN = Math.max(6, this.n);
      this.day = 0; this.log = []; this.bestEver = null; this.won = null; this.issued = [];
      this.startDay();
    }
    isScout(a) { return this.orders.scouts && a < Math.ceil(this.antsN / 4); }
    // One ant's trip, step by step, with what it weighed at each step. The draws use the
    // same weights and roulette wheel as the crate's construct_solution, in the same order.
    trip(a) {
      const alpha = this.isScout(a) ? 0 : this.orders.alpha, beta = this.orders.beta, n = this.n;
      const visited = new Array(n).fill(false), tour = [0], steps = [];
      let cur = 0; visited[0] = true;
      while (tour.length < n) {
        const { out, total } = A.weights(this.ph, this.d, cur, visited, alpha, beta);
        const next = A.roulette(out, total, this.rng);
        const opts = out.map(([j, w]) => ({ j, p: total > 0 ? w / total : 1 / out.length, tau: this.ph.get(cur, j), dist: this.d[cur][j] }))
          .sort((x, y) => y.p - x.p);
        steps.push({ from: cur, to: next, opts: opts.slice(0, 3), chosenP: opts.find(o => o.j === next).p, rank: opts.findIndex(o => o.j === next) });
        visited[next] = true; tour.push(next); cur = next;
      }
      return { a, scout: this.isScout(a), tour, len: A.tourLength(tour, this.d), steps };
    }
    startDay() { this.ants = Array.from({ length: this.antsN }, (_, a) => this.trip(a)); }
    // Night: rain takes rho of every trail; each ant adds 1 / length on its closed trip;
    // with marking on, 2 elitist ants add 2 / length on the best trip so far.
    endDay() {
      const today = this.ants.reduce((b, t) => t.len < b.len ? t : b);
      const improved = !this.bestEver || today.len < this.bestEver.len - 1e-9;
      if (improved) this.bestEver = { tour: today.tour.slice(), len: today.len, day: this.day + 1 };
      const distinct = new Set(this.ants.map(t => canon(t.tour))).size;
      this.ph.rho = this.orders.rho; this.ph.evaporate();
      for (const t of this.ants) this.ph.depositTour(t.tour, 1 / t.len);
      if (this.orders.mark) this.ph.depositTour(this.bestEver.tour, 2 / this.bestEver.len);
      this.day++;
      const share = this.shareOnShortest();
      const rep = { day: this.day, todayBest: today.len, todayAnt: today.a, bestEver: this.bestEver.len, improved, distinct, ants: this.antsN,
        share, shortest: this.best.len, gap: (today.len / this.best.len - 1) * 100, orders: Object.assign({}, this.orders) };
      if (!this.won && Math.abs(today.len - this.best.len) < 1e-9 && share >= 0.5) this.won = { day: this.day };
      rep.won = this.won;
      this.log.push(rep);
      this.startDay();
      return rep;
    }
    shareOnShortest() {
      const n = this.n, E = new Set(A.tourEdges(this.best.tour).map(([i, j]) => i < j ? i * n + j : j * n + i));
      let tot = 0, on = 0;
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const t = this.ph.get(i, j); tot += t; if (E.has(i * n + j)) on += t; }
      return tot > 0 ? on / tot : 0;
    }
    maxTrail() { let mx = 0; for (let i = 0; i < this.n; i++) for (let j = i + 1; j < this.n; j++) mx = Math.max(mx, this.ph.get(i, j)); return mx; }
    // Apply an order from the next day on. Returns what changed, in words.
    apply(id) {
      const o = this.orders, before = Object.assign({}, o);
      if (id === "follow") o.alpha = Math.min(3, o.alpha + 0.5);
      else if (id === "nose") o.beta = Math.min(6, o.beta + 1);
      else if (id === "rain") o.rho = Math.min(0.5, +(o.rho * 2).toFixed(3));
      else if (id === "dry") o.rho = Math.max(0.02, +(o.rho / 2).toFixed(3));
      else if (id === "scouts") o.scouts = true;
      else if (id === "recall") o.scouts = false;
      else if (id === "mark") o.mark = true;
      else if (id === "unmark") o.mark = false;
      else if (id !== "hold") throw new Error("unknown order " + id);
      this.issued.push({ day: this.day, id });
      this.startDay(); // today's trips are redrawn under the new rule
      return { id, before, after: Object.assign({}, o) };
    }
    // The field officer's read of the last day: what it sees, and up to three orders,
    // the first being the one it recommends. Only facts from the report go in.
    officer() {
      const r = this.log[this.log.length - 1]; if (!r) return null;
      const o = this.orders, last3 = this.log.slice(-3), stuck = last3.length === 3 && last3.every(x => !x.improved);
      let key, see, opts;
      if (r.day === 1 && !r.won) { key = "first"; see = `First day done. The best ant walked ${Math.round(r.todayBest)} steps${r.gap > 0.01 ? `, ${fmtGap(r.gap)} more than the shortest trip` : ", the shortest trip there is"}. The trails are only starting to form.`; opts = ["hold", "follow", "scouts"]; }
      else if (r.won) { key = "won"; see = `Every trail leads the right way: today's best trip is the shortest there is, and ${pct(r.share)} of all scent lies on it.`; opts = ["hold", o.mark ? "unmark" : "rain", "scouts"]; }
      else if (r.distinct <= 2 && r.gap > 0.01) { key = "stuck"; see = `The colony has settled: ${r.distinct === 1 ? "every ant walked the same trip" : "the ants walked only 2 different trips"}, ${fmtGap(r.gap)} longer than the shortest.`; opts = [o.scouts ? "rain" : "scouts", o.scouts ? "nose" : "rain", "hold"]; }
      else if (r.day >= 4 && r.share < 0.25 && r.distinct >= r.ants - 1) { key = "scattered"; see = `The ants are still scattered: ${r.distinct} different trips among ${r.ants} ants, and only ${pct(r.share)} of the scent is on the shortest route's paths.`; opts = [o.mark ? "follow" : "mark", o.alpha < 3 ? "follow" : "dry", "hold"]; }
      else if (r.improved) { key = "better"; see = `Good day: the best trip so far got shorter, to ${Math.round(r.bestEver)} steps${r.gap > 0.01 ? `, ${fmtGap(r.gap)} over the shortest` : ""}.`; opts = ["hold", o.mark ? "follow" : "mark", "scouts"]; }
      else if (stuck && r.gap > 1) { key = "slow"; see = `No better trip for 3 days. Today's best is ${fmtGap(r.gap)} longer than the shortest.`; opts = [o.mark ? "rain" : "mark", o.scouts ? "recall" : "scouts", "hold"]; }
      else { key = "steady"; see = `Steady. Today's best trip is ${Math.round(r.todayBest)} steps${r.gap > 0.01 ? `, ${fmtGap(r.gap)} over the shortest` : ", the shortest there is"}.`; opts = ["hold", "follow", "rain"]; }
      opts = [...new Set(opts)].filter(id => !(id === "scouts" && o.scouts) && !(id === "mark" && o.mark) && !(id === "recall" && !o.scouts) && !(id === "unmark" && !o.mark));
      if (!opts.includes("hold")) opts.push("hold");
      opts = opts.slice(0, 3);
      return { key, day: r.day, see, options: opts.map(id => ({ id, label: ORDERS[id].label, explain: ORDERS[id].explain })), recommend: opts[0], facts: r };
    }
  }

  // What an ant is thinking at one step, from the numbers it weighed. Plain words, and
  // every number in it is one the ant actually used.
  const KIND = { sugar: "sugar cube", berry: "berry", seed: "seed", crumb: "cookie crumb", nest: "nest" };
  function thought(game, ant, k) {
    if (k === ant.steps.length) return `That's every crumb. Heading home to the nest.`;
    const s = ant.steps[k]; if (!s) return `Back at the nest. My trip was ${Math.round(ant.len)} steps.`;
    const m = game.m, here = k === 0 ? "the nest" : `the ${KIND[m.kinds[s.from]]} (crumb ${s.from})`;
    const top = s.opts[0], to = `the ${KIND[m.kinds[s.to]]} (crumb ${s.to})`;
    let lo = Infinity, hi = 0;
    for (let i = 0; i < game.n; i++) for (let j = i + 1; j < game.n; j++) { const v = game.ph.get(i, j); lo = Math.min(lo, v); hi = Math.max(hi, v); }
    const trailWord = tau => { if (hi - lo <= hi * 1e-6) return "no trail yet"; const r = (tau - lo) / (hi - lo); return r > 0.6 ? "a strong trail" : r > 0.25 ? "a faint trail" : "almost no trail"; };
    const v = (game.day * 7 + ant.a * 3 + k) % 3;
    if (ant.scout) return [`Scout's rule: I ignore scent. From ${here}, ${to} is ${Math.round(s.opts.find(o => o.j === s.to)?.dist ?? game.d[s.from][s.to])} steps away. Going.`,
      `Nobody has told me where to go, and that's the point. I pick ${to}.`, `Scouting from ${here}. I can smell ${trailWord(top.tau)} but I'm not following it. ${to} it is.`][v];
    if (s.rank === 0) return [`From ${here}, ${to} pulls hardest: ${pct(s.chosenP)} of my pull. ${trailWord(s.opts[0].tau)[0].toUpperCase() + trailWord(s.opts[0].tau).slice(1)} leads there.`,
      `${to[0].toUpperCase() + to.slice(1)}: ${Math.round(game.d[s.from][s.to])} steps and ${trailWord(s.opts[0].tau)}. ${s.chosenP > 0.7 ? "Easy choice" : "Best bet"}, ${pct(s.chosenP)}.`, `Following the best smell from ${here} to ${to}.`][v];
    return [`Most ants would go to crumb ${top.j} (${pct(top.p)}), but my roll said ${to} (${pct(s.chosenP)}). Let's see.`,
      `Taking the road less smelled: ${to}, only ${pct(s.chosenP)} of my pull.`, `Hmm, ${trailWord(top.tau)} to crumb ${top.j}, yet I'm heading for ${to}.`][v];
  }
  function canon(t) { const r = t.slice(1); const f = r.join(","), b = r.slice().reverse().join(","); return f < b ? f : b; }
  function pct(x) { return `${Math.round(100 * x)}%`; }
  function fmtGap(g) { return g < 0.5 ? `${g.toFixed(1)}%` : `${Math.round(g)}%`; }

  return { ORDERS, matchOrder, Command, thought };
})();
if (typeof module !== "undefined") module.exports = CommandCore;
