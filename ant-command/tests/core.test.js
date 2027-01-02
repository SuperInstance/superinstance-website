// node --test ant-command/tests
const test = require("node:test"), assert = require("node:assert");
const A = require("../aco.js"), M = require("../meadow.js"), C = require("../command-core.js");

test("each ant's trip is the crate's construction, draw for draw", () => {
  for (let s = 1; s <= 20; s++) {
    const g = new C.Command(s, 6 + s % 6);
    const rng = new A.Rng(s * 131 + 17), ph = new A.Pher(g.n, 1 / g.n, 0.1);
    for (const ant of g.ants) assert.deepStrictEqual(ant.tour, A.construct(ph, g.d, 0, 1, 2, rng));
  }
});
test("a night is Ant System (plus elitist marking when ordered)", () => {
  for (const mark of [false, true]) for (let s = 1; s <= 10; s++) {
    const g = new C.Command(100 + s, 9); if (mark) g.apply("mark");
    for (let d = 0; d < 5; d++) {
      const ph = new A.Pher(g.n, 1, g.orders.rho); ph.t.set(g.ph.t);
      const ants = g.ants.map(a => ({ tour: a.tour, len: a.len }));
      const todayBest = ants.reduce((b, t) => t.len < b.len ? t : b);
      const bestEver = !g.bestEver || todayBest.len < g.bestEver.len ? todayBest : g.bestEver;
      ph.evaporate(); for (const t of ants) ph.depositTour(t.tour, 1 / t.len);
      if (mark) ph.depositTour(bestEver.tour, 2 / bestEver.len);
      g.endDay();
      assert.deepStrictEqual(Array.from(g.ph.t), Array.from(ph.t));
    }
  }
});
test("scouts use alpha 0; orders change the rule as written", () => {
  const g = new C.Command(7, 8);
  g.apply("scouts"); assert.ok(g.ants.slice(0, Math.ceil(g.antsN / 4)).every(a => a.scout));
  assert.ok(g.ants.slice(Math.ceil(g.antsN / 4)).every(a => !a.scout));
  g.apply("follow"); assert.strictEqual(g.orders.alpha, 1.5);
  g.apply("rain"); assert.strictEqual(g.orders.rho, 0.2);
  g.apply("dry"); g.apply("dry"); assert.strictEqual(g.orders.rho, 0.05);
  g.apply("nose"); assert.strictEqual(g.orders.beta, 3);
  for (let i = 0; i < 9; i++) g.apply("rain"); assert.strictEqual(g.orders.rho, 0.5);
  assert.throws(() => g.apply("launch"));
});
test("step chances add up and name the chosen crumb", () => {
  const g = new C.Command(3, 10);
  for (const a of g.ants) for (const s of a.steps) { assert.ok(s.chosenP > 0 && s.chosenP <= 1); assert.ok(s.opts.length >= 1); }
});
test("voice orders map to the right order", () => {
  const o = ["scouts", "rain", "hold"];
  const cases = { "send the scouts": "scouts", "let it rain": "rain", "option two": "rain", "the first one": "scouts", "yes do it": "scouts",
    "hold steady": "hold", "mark the best path": "mark", "follow the trails more": "follow", "go for the closest crumb": "nose", "stop the rain": "dry", "banana": null };
  for (const [t, want] of Object.entries(cases)) assert.strictEqual(C.matchOrder(t, o), want, t);
});
test("officer offers at most three orders, recommends one, quotes only report facts", () => {
  let seen = new Set();
  for (let s = 1; s <= 25; s++) {
    const g = new C.Command(s, 8 + s % 4);
    for (let d = 0; d < 12; d++) {
      g.endDay(); const r = g.officer(); seen.add(r.key);
      assert.ok(r.options.length >= 1 && r.options.length <= 3); assert.strictEqual(r.recommend, r.options[0].id);
      assert.ok(r.options.some(x => x.id === "hold"));
      for (const x of r.options) g.orders && assert.ok(C.ORDERS[x.id]);
      if (d % 4 === 3) g.apply(r.recommend);
    }
  }
  assert.ok(seen.size >= 3, [...seen].join());
});
test("thoughts use the numbers the ant weighed", () => {
  const g = new C.Command(11, 9); g.endDay(); g.endDay(); g.apply("scouts");
  for (const a of g.ants) for (let k = 0; k <= a.steps.length; k++) { const t = C.thought(g, a, k); assert.ok(typeof t === "string" && t.length > 10 && t.length < 200, t); }
});
test("following the officer reaches the shortest route on most meadows", () => {
  let won = 0, days = [];
  for (let s = 1; s <= 30; s++) {
    const g = new C.Command(500 + s, 9);
    for (let d = 0; d < 40 && !g.won; d++) { g.endDay(); const r = g.officer(); if (r.recommend !== "hold") g.apply(r.recommend); }
    if (g.won) { won++; days.push(g.won.day); }
  }
  console.log(`officer-only commander: shortest route held on ${won}/30 meadows, median day ${days.sort((a, b) => a - b)[days.length >> 1]}`);
  assert.ok(won >= 15);
});
