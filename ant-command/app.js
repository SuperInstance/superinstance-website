// Ant Command: the commander's screen. The colony runs by itself; you watch from above,
// follow any ant, read what it is thinking, hear your field officer's report each evening,
// and decide. Rules: command-core.js. Drawing: view.js. Voice: the ant-command-api Worker.
{
const $ = id => document.getElementById(id);
const C = CommandCore, V = AntView;
const reduce = matchMedia("(prefers-reduced-motion: reduce)");
const API = (document.querySelector('meta[name="ant-api"]')?.content || "").replace(/\/+$/, "");
const view = new V.View($("cv"));

// ---------- settings kept in this browser only ----------
const KEY = "antcommand.v1";
let prefs = { speak: true, pause: true, aiThoughts: false, crumbs: 9, wins: 0 };
try { Object.assign(prefs, JSON.parse(localStorage.getItem(KEY) || "{}")); } catch (e) { /* storage off */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch (e) { /* storage off */ } };

// ---------- state ----------
const S = { g: null, dist: 0, speed: 1, paused: true, sel: 0, mode: "overhead", lastReached: -1, report: null, running: false, last: 0, sparks: [], busy: false };
const SPEED = 24; // steps per second at 1x

function newMeadow(seed) {
  S.g = new C.Command(seed || 1 + Math.floor(Math.random() * 99999), prefs.crumbs);
  S.dist = 0; S.sel = 0; S.lastReached = -1; S.report = null; S.paused = false;
  $("feed").innerHTML = ""; $("report").hidden = true;
  say(`Day 1 in ${S.g.m.name}. ${S.g.antsN} ants, ${S.g.n - 1} crumbs. The shortest trip here is ${Math.round(S.g.best.len)} steps.`, "sys");
  hud(); thoughtsFor(); kick();
}
function dayLength() { return Math.max(...S.g.ants.map(a => a.len)); }

// ---------- feed ----------
function say(text, who, el) {
  const f = $("feed"), p = el || document.createElement("p");
  p.className = who; p.textContent = text;
  if (!el) { f.appendChild(p); while (f.children.length > 60) f.firstChild.remove(); }
  f.scrollTop = f.scrollHeight;
  return p;
}
function thoughtsFor() { $("antName").textContent = `Ant ${S.sel + 1}${S.g.ants[S.sel].scout ? ", a scout" : ""}`; }
async function thinkAloud(k) {
  const ant = S.g.ants[S.sel], line = C.thought(S.g, ant, k), p = say(`Ant ${S.sel + 1}: ${line}`, "ant");
  if (!API || !prefs.aiThoughts) return;
  const r = await api("/api/thought", { line, scout: ant.scout }, 3500);
  if (r && r.text) say(`Ant ${S.sel + 1}: ${r.text}`, "ant", p);
}

// ---------- the Worker (optional: the game runs without it) ----------
async function api(path, body, ms) {
  if (!API) return null;
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms || 6000);
  try {
    const isAudio = body instanceof Blob;
    const r = await fetch(API + path, { method: "POST", body: isAudio ? body : JSON.stringify(body), headers: { "Content-Type": isAudio ? body.type.split(";")[0] : "application/json" }, signal: ctl.signal });
    if (!r.ok) return null; return await r.json();
  } catch (e) { return null; } finally { clearTimeout(t); }
}

// ---------- the evening report ----------
async function evening() {
  const rep = S.g.endDay();
  S.dist = 0; S.lastReached = -1;
  const o = S.g.officer(); S.report = o;
  hud();
  if (rep.won && rep.won.day === rep.day) { prefs.wins++; save(); say(`Day ${rep.day}: the colony found the shortest trip and holds it. Well commanded.`, "win"); }
  showReport(o);
  if (prefs.pause) S.paused = true;
  let text = `${o.see} I suggest: ${o.options[0].label.toLowerCase()}.`;
  const p = say(`Officer, evening ${o.day}: ${text}`, "off");
  const r = await api("/api/officer", { see: o.see, options: o.options, recommend: o.recommend }, 4500);
  if (r && r.text && S.report === o) { text = r.text; say(`Officer, evening ${o.day}: ${text}`, "off", p); $("reportSee").textContent = text; }
  speak(text);
  thoughtsFor(); kick();
}
function showReport(o) {
  $("report").hidden = false;
  $("reportHead").textContent = `Field officer, evening ${o.day}`;
  $("reportSee").textContent = o.see;
  $("reportOpts").innerHTML = o.options.map((x, i) => `<button data-o="${x.id}" class="${i ? "" : "rec"}"><b>${x.label}</b><span>${i ? "" : "Officer suggests. "}${x.explain}</span></button>`).join("");
  $("heard").textContent = "";
}
function decide(id, how) {
  if (!id) return;
  const before = Object.assign({}, S.g.orders), ch = S.g.apply(id);
  S.dist = Math.min(S.dist, 0); S.lastReached = -1;
  const lbl = C.ORDERS[id].label;
  say(`You${how ? ` (${how})` : ""}: ${lbl}. ${change(before, ch.after) || "The rule stays as it was."}`, "you");
  $("report").hidden = true; S.report = null; S.paused = false;
  hud(); thoughtsFor(); kick();
}
function change(a, b) {
  const out = [];
  if (a.alpha !== b.alpha) out.push(`α ${a.alpha} to ${b.alpha}`);
  if (a.beta !== b.beta) out.push(`β ${a.beta} to ${b.beta}`);
  if (a.rho !== b.rho) out.push(`rain ρ ${a.rho} to ${b.rho}`);
  if (a.scouts !== b.scouts) out.push(b.scouts ? "scouts out" : "scouts back");
  if (a.mark !== b.mark) out.push(b.mark ? "best path marked" : "marking off");
  return out.length ? `Now: ${out.join(", ")}.` : "";
}
$("reportOpts").addEventListener("click", e => { const b = e.target.closest("button[data-o]"); if (b) decide(b.dataset.o, "tapped"); });
$("orderForm").addEventListener("submit", async e => {
  e.preventDefault(); const t = $("orderText").value.trim(); if (!t) return;
  $("orderText").value = ""; await understand(t, "typed");
});

// What the commander meant: a word match first, then (with the Worker) a model's pick.
async function understand(text, how) {
  const offered = S.report ? S.report.options.map(o => o.id) : ["hold"];
  $("heard").textContent = `Heard: "${text}"`;
  let id = C.matchOrder(text, offered);
  if (!id && API) { const r = await api("/api/command", { text, options: offered.map(id => ({ id })) }, 5000); id = r && r.id; }
  if (id) decide(id, how); else { $("heard").textContent = `Heard: "${text}". I couldn't match that to an order. Try "send scouts", "hold steady" or "option two".`; }
}

// ---------- push-to-talk ----------
let rec = null, chunks = [], stream = null;
const ptt = $("ptt");
if (API && navigator.mediaDevices && window.MediaRecorder) { ptt.hidden = false; $("voicenote").hidden = false; }
async function startTalk(e) {
  e.preventDefault(); if (rec) return;
  try {
    stream = stream || await navigator.mediaDevices.getUserMedia({ audio: true });
    const type = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm", "audio/ogg"].find(t => MediaRecorder.isTypeSupported(t)) || "";
    rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined); chunks = [];
    rec.ondataavailable = ev => { if (ev.data.size) chunks.push(ev.data); };
    rec.onstop = async () => {
      const blob = new Blob(chunks, { type: rec.mimeType || type || "audio/webm" }); rec = null;
      ptt.classList.remove("on"); ptt.textContent = "Listening…";
      const r = blob.size ? await api("/api/transcribe", blob, 12000) : null;
      ptt.textContent = "Hold to talk";
      if (r && r.text) understand(r.text, "said"); else $("heard").textContent = r ? "I didn't catch that. Hold the button while you speak." : "The voice service didn't answer. You can tap or type an order.";
    };
    rec.start(); ptt.classList.add("on"); ptt.textContent = "Talking… let go to send";
    stopSpeaking();
  } catch (err) { $("heard").textContent = "The microphone isn't available here. You can tap or type an order."; rec = null; }
}
function endTalk(e) { e.preventDefault(); if (rec && rec.state === "recording") rec.stop(); }
ptt.addEventListener("pointerdown", startTalk);
for (const ev of ["pointerup", "pointercancel", "pointerleave"]) ptt.addEventListener(ev, endTalk);
ptt.addEventListener("keydown", e => { if ((e.key === " " || e.key === "Enter") && !e.repeat) startTalk(e); });
ptt.addEventListener("keyup", e => { if (e.key === " " || e.key === "Enter") endTalk(e); });

// ---------- the officer's voice (the browser's own speech) ----------
function speak(text) {
  if (!prefs.speak || !window.speechSynthesis) return;
  try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.rate = 1.02; speechSynthesis.speak(u); } catch (e) { /* no speech */ }
}
function stopSpeaking() { try { window.speechSynthesis && speechSynthesis.cancel(); } catch (e) { /* no speech */ } }

// ---------- HUD and controls ----------
function hud() {
  const g = S.g, last = g.log[g.log.length - 1], o = g.orders;
  $("hMeadow").textContent = g.m.name;
  $("hDay").textContent = `Day ${g.day + 1}`;
  $("hBest").textContent = last ? Math.round(last.todayBest) : "–";
  $("hShort").textContent = Math.round(g.best.len);
  $("hRule").textContent = `α ${o.alpha} · β ${o.beta} · rain ρ ${o.rho}${o.scouts ? " · scouts out" : ""}${o.mark ? " · best path marked" : ""}`;
  $("pause").textContent = S.paused ? "Play" : "Pause";
  $("pause").setAttribute("aria-pressed", String(S.paused));
  for (const b of document.querySelectorAll("[data-cam]")) b.setAttribute("aria-pressed", String(b.dataset.cam === S.mode));
  for (const b of document.querySelectorAll("[data-speed]")) b.setAttribute("aria-pressed", String(+b.dataset.speed === S.speed));
  $("speakT").checked = prefs.speak; $("pauseT").checked = prefs.pause; $("aiT").checked = prefs.aiThoughts; $("aiRow").hidden = !API;
}
$("pause").addEventListener("click", () => { S.paused = !S.paused; hud(); kick(); });
document.querySelectorAll("[data-speed]").forEach(b => b.addEventListener("click", () => { S.speed = +b.dataset.speed; hud(); }));
document.querySelectorAll("[data-cam]").forEach(b => b.addEventListener("click", () => { S.mode = b.dataset.cam; hud(); kick(); }));
$("prevAnt").addEventListener("click", () => follow(S.sel - 1));
$("nextAnt").addEventListener("click", () => follow(S.sel + 1));
$("turnL").addEventListener("click", () => { view.orbit += 0.6; kick(); });
$("turnR").addEventListener("click", () => { view.orbit -= 0.6; kick(); });
$("orders").addEventListener("click", () => { showReport({ day: S.g.day, see: "Any order, any time. It takes effect from the next trip.", options: Object.entries(C.ORDERS).map(([id, x]) => ({ id, label: x.label, explain: x.explain })) }); S.report = { options: Object.keys(C.ORDERS).map(id => ({ id })) }; $("reportHead").textContent = "Orders"; });
$("closeReport").addEventListener("click", () => { $("report").hidden = true; if (S.report) decide("hold", "closed the report"); });
$("speakT").addEventListener("change", e => { prefs.speak = e.target.checked; save(); if (!prefs.speak) stopSpeaking(); });
$("pauseT").addEventListener("change", e => { prefs.pause = e.target.checked; save(); });
$("aiT").addEventListener("change", e => { prefs.aiThoughts = e.target.checked; save(); });
$("newMeadow").addEventListener("click", () => newMeadow());
$("size").addEventListener("change", e => { prefs.crumbs = +e.target.value; save(); newMeadow(); });
function follow(a) {
  const n = S.g.ants.length; S.sel = ((a % n) + n) % n; S.lastReached = -1;
  if (S.mode === "overhead") S.mode = "chase";
  say(`Now following ant ${S.sel + 1}${S.g.ants[S.sel].scout ? ", a scout" : ""}.`, "sys"); thoughtsFor(); hud(); kick();
}
$("cv").addEventListener("click", e => {
  const r = $("cv").getBoundingClientRect(), a = view.pick(e.clientX - r.left, e.clientY - r.top);
  if (a !== null) follow(a);
});
let drag = null;
$("cv").addEventListener("pointerdown", e => { drag = { x: e.clientX, o: view.orbit }; });
$("cv").addEventListener("pointermove", e => { if (drag && S.mode === "overhead" && Math.abs(e.clientX - drag.x) > 6) { view.orbit = drag.o + (e.clientX - drag.x) * 0.008; kick(); } });
addEventListener("pointerup", () => { drag = null; });
addEventListener("keydown", e => {
  if (e.target.closest("input, textarea, select")) return;
  if (e.key === "ArrowRight") follow(S.sel + 1); else if (e.key === "ArrowLeft") follow(S.sel - 1);
  else if (e.key === "p") { S.paused = !S.paused; hud(); kick(); }
});

// ---------- the loop ----------
function frame(ts) {
  const dt = Math.min(0.05, S.last ? (ts - S.last) / 1000 : 0); S.last = ts;
  let busy = false;
  if (!S.paused && !S.report) {
    S.dist += dt * SPEED * S.speed; busy = true;
    const ant = S.g.ants[S.sel], at = V.antAt(S.g, ant, S.dist);
    if (at.reached !== S.lastReached) {
      if (S.lastReached >= 0 && at.reached > 0 && !at.home) S.sparks.push({ x: at.x, y: at.y, t: 0 });
      S.lastReached = at.reached; thinkAloud(at.home ? ant.steps.length + 1 : at.reached);
    }
    if (S.dist >= dayLength() + 6) evening();
  }
  S.sparks = S.sparks.filter(s => (s.t += dt * 1.5) < 1); if (S.sparks.length) busy = true;
  const sel = S.g.ants[S.sel] ? V.antAt(S.g, S.g.ants[S.sel], S.dist) : null;
  if (view.ease(view.goal(S.mode, S.g, sel), dt, reduce.matches)) busy = true;
  view.render({ game: S.g, dist: S.dist, sel: S.sel, mode: S.mode, time: ts / 1000, sparks: S.sparks });
  if (busy) requestAnimationFrame(frame); else S.running = false;
}
function kick() { if (!S.running && S.g) { S.running = true; S.last = 0; requestAnimationFrame(frame); } }
const ro = new ResizeObserver(() => { view.resize(); kick(); }); ro.observe($("cv"));
// The report and the camera buttons are placed around the bottom panel, whatever its height.
const root = document.documentElement.style, side = document.querySelector(".side");
const so = new ResizeObserver(() => { root.setProperty("--dock", $("dock").offsetHeight + "px"); root.setProperty("--side", side.offsetHeight + "px"); });
so.observe($("dock")); so.observe(side);
$("more").open = matchMedia("(min-width:701px) and (min-height:561px)").matches;

// ---------- start ----------
$("start").addEventListener("click", () => {
  $("intro").hidden = true; speak(""); newMeadow();
  say("You command from above. Tap any ant to follow it, or switch the camera. Each evening your field officer reports and suggests an order. Tap it, type it" + (API ? ", or hold the talk button and say it." : "."), "sys");
});
view.resize(); S.g = new C.Command(1 + Math.floor(Math.random() * 99999), prefs.crumbs); $("size").value = String(prefs.crumbs); hud(); thoughtsFor(); kick();
window.AntCommand = { S, view, decide, understand, evening };
}
