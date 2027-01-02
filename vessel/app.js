const PARTS = [
  { id: "compass", name: "Heading in", pn: "NMEA 0183 talker → MAX3232ESE+", note: "Compass sentence enters through a MAX3232ESE+ level shifter. Isolation stays ahead of the ESP32." },
  { id: "rai", name: "Rudder angle in", pn: "RAI sender → ADS1115IDGSR", note: "Rudder-angle voltage is digitized by a TI ADS1115IDGSR. The same ADC family taps tank senders and analog gauges." },
  { id: "iso", name: "Isolate", pn: "ISO7741QDWRQ1", note: "TI ISO7741 digital isolator keeps engine-room noise and ground shift off the logic side." },
  { id: "esp", name: "Pilot ESP32", pn: "ESP32-S3-WROOM-1", note: "Local loop: deadband, rudder, counter-rudder, yaw, turn-rate. Direct pins. Small screen, ComNav 1001 class." },
  { id: "opto", name: "Drive isolate", pn: "PC817X2NSZ0F", note: "Sharp PC817 optocoupler between the ESP32 pin and the relay coil driver." },
  { id: "relay", name: "Port / stbd relays", pn: "Omron G5LE-14 DC12 ×2", note: "One relay for port solenoid, one for starboard. Coil side is 12 V. Contact side switches the steering solenoids." },
  { id: "sol", name: "Steering solenoids", pn: "Hydraulic port & starboard coils", note: "The relays trigger the existing steering solenoids. This PoC does not invent a new ram." },
  { id: "bypass", name: "Wheel bypass", pn: "Helm transfer switch", note: "The wheel can take the solenoids off the ESP32. Electronics keep listening." },
  { id: "observer", name: "Observer remote", pn: "Arduino UNO Q / Ventuno Q", note: "Watches heading, rudder, and sea state. Holds a learned steering vector. Suggests. Does not seize the wheel." },
];

const state = {
  t: 0,
  trip: null,
  heading: 214,
  rudder: 0,
  hooks: 0,
  fishHook: 10,
  refs: [],
  voice: [],
  part: null,
  bypass: false,
  deck: false,
};

const cells = [
  ["sounder", "depth", "fm"],
  ["sounder", "bottom", ""],
  ["helm", "heading", "deg"],
  ["helm", "rudder", "deg"],
  ["helm", "stw", "kn"],
  ["helm", "wind", "kn"],
  ["engine", "rpm", "rpm"],
  ["engine", "coolant", "C"],
  ["engine", "oil", "psi"],
  ["engine", "egt", "C"],
  ["tanks", "fuel", "%"],
  ["tanks", "water", "%"],
  ["tanks", "bilge", ""],
  ["deck", "station", ""],
  ["pilot", "mode", ""],
  ["observer", "steer_vec", ""],
  ["thermal", "engine_roi", ""],
  ["orin", "deck_count", ""],
];

function $(id) { return document.getElementById(id); }

function values() {
  const wobble = Math.sin(state.t / 7);
  const heat = state.trip === "heat" ? 18 : 0;
  const bilge = state.trip === "bilge" ? "HIGH" : "DRY";
  state.heading = (214 + wobble * 3 + 360) % 360;
  state.rudder = state.bypass ? 0 : Math.sin(state.t / 5) * 4;
  return {
    depth: (42 + wobble * 1.4).toFixed(1),
    bottom: wobble > 0.4 ? "hard" : "mud",
    heading: state.heading.toFixed(1),
    rudder: state.rudder.toFixed(1),
    stw: (6.2 + wobble * 0.3).toFixed(1),
    wind: (14 + wobble * 2).toFixed(0),
    rpm: String(Math.round(1180 + wobble * 20)),
    coolant: (82 + heat + wobble).toFixed(1),
    oil: (48 + wobble).toFixed(0),
    egt: (310 + heat * 2).toFixed(0),
    fuel: (68 - state.t * 0.01).toFixed(0),
    water: "74",
    bilge,
    station: state.deck ? "BACK DECK" : "WHEEL",
    mode: state.bypass ? "BYPASS" : "PILOT",
    steer_vec: state.bypass ? "listen" : "observe",
    engine_roi: state.trip === "heat" ? "HOT" : "NORMAL",
    deck_count: String(2 + (state.t % 3)),
  };
}

function health(cell, value) {
  if (cell === "bilge" && value === "HIGH") return "TRIP";
  if (cell === "coolant" && Number(value) > 95) return "TRIP";
  if (cell === "engine_roi" && value === "HOT") return "REVIEW";
  return "GREEN";
}

const CONVERTERS = [
  {
    address: "engine.coolant",
    raw: (v) => `${(0.42 + (Number(v.coolant) - 82) * 0.012).toFixed(3)} V`,
    converter: "sender volts → temperature curve",
    views: {
      engine: (v) => `${(0.42 + (Number(v.coolant) - 82) * 0.012).toFixed(3)} V`,
      helm: (v) => `${(40 + (Number(v.coolant) - 60) * 1.6).toFixed(0)}° needle`,
      captain: (v) => `${v.coolant} C`,
    },
  },
  {
    address: "engine.rpm",
    raw: (v) => `${(Number(v.rpm) * 2).toFixed(0)} Hz`,
    converter: "tach hertz → rpm",
    views: {
      engine: (v) => `${(Number(v.rpm) * 2).toFixed(0)} Hz`,
      helm: (v) => `${v.rpm} rpm`,
      captain: (v) => `${v.rpm} rpm`,
    },
  },
  {
    address: "engine.oil",
    raw: (v) => `${(18 + Number(v.oil) * 3.2).toFixed(0)} ohm`,
    converter: "sender ohms → pressure",
    views: {
      engine: (v) => `${(18 + Number(v.oil) * 3.2).toFixed(0)} ohm`,
      helm: (v) => `${(Number(v.oil) * 1.7).toFixed(0)}° needle`,
      captain: (v) => `${v.oil} psi`,
    },
  },
  {
    address: "sounder.depth",
    raw: (v) => `${(Number(v.depth) * 1.8288).toFixed(2)} m`,
    converter: "meters → fathoms",
    views: {
      engine: (v) => `${(Number(v.depth) * 1.8288).toFixed(2)} m`,
      helm: (v) => `${v.depth} fm`,
      captain: (v) => `${v.depth} fm`,
    },
  },
];

function renderConverters() {
  const v = values();
  const station = $("stationView") ? $("stationView").value : "helm";
  const cards = {
    engine: ["Engine room", "Sees the sender. Volts, ohms, hertz, meters."],
    helm: ["Helm", "Sees the gauge. Needle angle and the units on the dial."],
    captain: ["Captain", "Sees the sheet. Temperature, pressure, rpm, fathoms."],
  };
  if ($("convertGrid")) {
    $("convertGrid").innerHTML = Object.entries(cards).map(([id, [title, text]]) =>
      `<article class="convert-card${id === station ? " on" : ""}"><h3>${title}</h3><p>${text}</p></article>`
    ).join("");
  }
  const body = $("convertSheet") && $("convertSheet").querySelector("tbody");
  if (!body) return;
  body.innerHTML = CONVERTERS.map((row) => {
    const seen = row.views[station](v);
    return `<tr><td>${row.address}</td><td>${row.raw(v)}</td><td>${row.converter}</td><td>${seen}</td></tr>`;
  }).join("");
}

function renderSheet() {
  const v = values();
  const filter = ($("sheetFilter").value || "").toLowerCase();
  const body = $("sheet").querySelector("tbody");
  body.innerHTML = "";
  for (const [station, cell, unit] of cells) {
    const value = v[cell];
    const rowText = `${station} ${cell} ${value}`.toLowerCase();
    if (filter && !rowText.includes(filter)) continue;
    const h = health(cell, value);
    const tr = document.createElement("tr");
    tr.className = "fresh";
    tr.innerHTML = `<td>${station}</td><td>${cell}</td><td class="${h === "GREEN" ? "" : "alert"}">${value}</td><td>${unit}</td><td>0.4 s</td><td>${h}</td>`;
    body.appendChild(tr);
  }
}

function renderPills() {
  const v = values();
  const trip = state.trip ? "TRIP" : "WATCH";
  $("statusPills").innerHTML = `
    <div class="pill"><b>${trip}</b> vessel watch</div>
    <div class="pill">HDG <b>${v.heading}</b></div>
    <div class="pill">DEPTH <b>${v.depth}</b> fm</div>
    <div class="pill">BILGE <b>${v.bilge}</b></div>`;
}

function renderTiers() {
  $("tiers").innerHTML = [
    ["Nerves", "ESP32 + converters tap gauges, floats, NMEA, sounder summaries."],
    ["Sheet", "Need-to-know cells on the vessel LAN. Phone and TimeZero read here."],
    ["Conduit", "UNO Q / Ventuno Q observe, speak, and hold learned vectors."],
    ["Cortex", "Thor or Orin: thermal normal, catch logs, night training."],
  ].map(([h, p]) => `<article class="tier"><h3>${h}</h3><p>${p}</p></article>`).join("");
}

function renderExplode() {
  const explode = Number($("explode").value) / 100;
  const stage = $("stage");
  stage.innerHTML = "";
  PARTS.forEach((part, i) => {
    const el = document.createElement("button");
    el.type = "button";
    el.className = "layer" + (part.id === state.part ? " on" : "");
    el.dataset.id = part.id;
    const z = (i - 4) * (10 + explode * 28);
    const y = (i - 4) * (14 + explode * 22);
    el.style.transform = `translate3d(${(i - 4) * explode * 8}px, ${y}px, ${z}px) rotateX(48deg) rotateZ(-8deg)`;
    el.innerHTML = `<small>${part.pn}</small><strong>${part.name}</strong>`;
    el.addEventListener("click", () => selectPart(part.id));
    stage.appendChild(el);
  });
}

function selectPart(id) {
  state.part = id;
  const part = PARTS.find((p) => p.id === id);
  document.querySelectorAll(".layer").forEach((el) => el.classList.toggle("on", el.dataset.id === id));
  $("partCard").textContent = `${part.name} · ${part.pn}. ${part.note}`;
}

function renderWalk() {
  $("walk").innerHTML = PARTS.map((p, i) => `<button type="button" data-id="${p.id}">${i + 1}. ${p.name}</button>`).join("");
  $("walk").onclick = (ev) => {
    const btn = ev.target.closest("button");
    if (btn) selectPart(btn.dataset.id);
  };
}

function renderHooks() {
  const row = $("hookRow");
  row.innerHTML = "";
  for (let i = 1; i <= 30; i++) {
    const el = document.createElement("div");
    el.className = "hook" + (i <= state.hooks ? " on" : "") + (i === state.fishHook && state.hooks >= i ? " fish" : "");
    el.textContent = String(i);
    row.appendChild(el);
  }
  const depth = state.hooks ? (state.hooks * 1.5).toFixed(1) : "—";
  $("hookReadout").textContent = `Hook ${state.hooks} of 30 · depth ${depth} fm` +
    (state.hooks >= state.fishHook ? ` · fish at hook ${state.fishHook} = ${(state.fishHook * 1.5).toFixed(1)} fm` : "");
}

function drawEcho() {
  const c = $("echo");
  const g = c.getContext("2d");
  g.fillStyle = "#07110e";
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = "#1d3a32";
  for (let y = 20; y < c.height; y += 28) {
    g.beginPath(); g.moveTo(0, y); g.lineTo(c.width, y); g.stroke();
  }
  g.fillStyle = "#3d8f78";
  for (let x = 0; x < c.width; x += 6) {
    const bottom = 210 + Math.sin((x + state.t * 4) / 40) * 10;
    g.fillRect(x, bottom, 4, c.height - bottom);
  }
  const fishDepth = state.fishHook * 1.5;
  const y = 20 + fishDepth * 4;
  g.fillStyle = "#d7b56d";
  g.beginPath();
  g.ellipse(300, y, 46, 12, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#e7f0ea";
  g.font = "12px sans-serif";
  g.fillText(`school ~ ${fishDepth.toFixed(1)} fm`, 210, y - 16);
  if (state.hooks) {
    const hy = 20 + state.hooks * 1.5 * 4;
    g.strokeStyle = "#d36b4f";
    g.beginPath(); g.moveTo(40, hy); g.lineTo(c.width - 20, hy); g.stroke();
  }
}

function showPhone(text) {
  const v = values();
  const q = text.toLowerCase();
  let html = "";
  if (q.includes("engine") || q.includes("gauge")) {
    html = ["rpm", "coolant", "oil", "egt"].map((k) => `<div class="gauge"><span>${k}</span><b>${v[k]}</b></div>`).join("");
  } else if (q.includes("bilge") || q.includes("tank")) {
    html = ["bilge", "fuel", "water"].map((k) => `<div class="gauge"><span>${k}</span><b>${v[k]}</b></div>`).join("");
  } else if (q.includes("steer") || q.includes("heading")) {
    html = ["heading", "rudder", "mode"].map((k) => `<div class="gauge"><span>${k}</span><b>${v[k]}</b></div>`).join("");
  } else {
    html = `<p>I can show engine gauges, tanks, bilge, or heading from the vessel sheet.</p>`;
  }
  $("phoneScreen").innerHTML = html;
  state.voice.unshift(text);
  $("utterances").textContent = "Heard: " + state.voice.slice(0, 4).join(" · ");
}

function askLog(q) {
  const lines = [
    "Log search, not footage search.",
    "Last 3 days, this area:",
    "Best catch rate: Tuesday 06:40–08:10, 15.0 fm, hook 10 band, 11 kings.",
    "Sunday was thinner: 4 coho, mixed 9–12 fm.",
    "If a tote event is missing, watch the clip and teach the tote.",
  ];
  $("askOut").textContent = q + "\n\n" + lines.join("\n");
}

function teachTote(tote) {
  const map = { port: "pink salmon", starboard: "king salmon", middle: "coho salmon" };
  const species = map[tote];
  state.refs.unshift(`${species} · walked backward from ${tote} tote · stick ${$("stick").checked ? "on" : "off"} · scale ${$("scale").checked ? "on" : "off"}`);
  $("refList").innerHTML = state.refs.slice(0, 6).map((r) => `<li>${r}</li>`).join("");
  $("teachNote").textContent = `Learned ${species} from the ${tote} tote. Reference still kept.`;
  document.querySelectorAll(".totes button").forEach((b) => {
    b.classList.toggle("on", b.dataset.tote === tote);
    b.setAttribute("aria-pressed", String(b.dataset.tote === tote));
  });
}

function tick() {
  state.t += 1;
  renderPills();
  renderSheet();
  renderConverters();
  drawEcho();
}

function bind() {
  const tabs = [...document.querySelectorAll(".tabs button")];
  const showView = (btn) => {
    tabs.forEach((b) => {
      b.classList.toggle("on", b === btn);
      b.setAttribute("aria-selected", String(b === btn));
      b.tabIndex = b === btn ? 0 : -1;
    });
    document.querySelectorAll(".view").forEach((v) => v.classList.toggle("on", v.id === "view-" + btn.dataset.view));
  };
  $("tabs").onclick = (ev) => {
    const btn = ev.target.closest("button");
    if (btn) showView(btn);
  };
  $("tabs").onkeydown = (ev) => {
    const i = tabs.indexOf(document.activeElement);
    const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[ev.key];
    if (i < 0 || to === undefined) return;
    ev.preventDefault();
    const btn = tabs[(to + tabs.length) % tabs.length];
    btn.focus();
    showView(btn);
  };
  $("hull").onclick = (ev) => {
    const zone = ev.target.closest(".zone");
    if (!zone) return;
    document.querySelectorAll(".zone").forEach((z) => z.classList.toggle("hot", z === zone));
    $("sheetFilter").value = zone.dataset.station;
    renderSheet();
    const sheetTab = document.querySelector('.tabs button[data-view="sheet"]');
    sheetTab.click();
    sheetTab.focus();
  };
  $("tripBilge").onclick = () => { state.trip = "bilge"; $("tripNote").textContent = "Bilge float HIGH. Sheet cell trips. Review, not a pump command."; tick(); };
  $("tripHeat").onclick = () => { state.trip = "heat"; $("tripNote").textContent = "Coolant and thermal ROI leave normal. REVIEW for the captain."; tick(); };
  $("clearTrip").onclick = () => { state.trip = null; $("tripNote").textContent = "Normal watch. GREEN is a health receipt, not permission to move gear."; tick(); };
  $("explode").oninput = renderExplode;
  $("wheelBypass").onchange = (ev) => { state.bypass = ev.target.checked; };
  $("deckStation").onchange = (ev) => { state.deck = ev.target.checked; };
  $("sheetFilter").oninput = renderSheet;
  if ($("stationView")) $("stationView").onchange = renderConverters;
  $("voiceForm").onsubmit = (ev) => { ev.preventDefault(); showPhone($("voiceIn").value || "show engine gauges"); };
  $("askForm").onsubmit = (ev) => { ev.preventDefault(); askLog($("askIn").value); };
  $("unsnap").onclick = () => { state.hooks = Math.min(30, state.hooks + 1); renderHooks(); drawEcho(); };
  $("resetHooks").onclick = () => { state.hooks = 0; renderHooks(); drawEcho(); };
  document.querySelectorAll(".totes button").forEach((b) => { b.onclick = () => teachTote(b.dataset.tote); });
}

renderTiers();
renderWalk();
renderExplode();
selectPart("esp");
renderHooks();
bind();
tick();
setInterval(tick, 900);
window.__vesselPoc = { state, PARTS, values, health, CONVERTERS, renderConverters };
