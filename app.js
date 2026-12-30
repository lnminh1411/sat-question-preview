"use strict";
const $ = (s, r = document) => r.querySelector(s);
const icon = (n) => `<svg aria-hidden="true"><use href="icons.svg#${n}"/></svg>`;
const num = (n) => n.toLocaleString("en-US");
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const PER_PAGE = 20, STORE = "sat-preview-key";
const SKILL = 0, SOURCE = 1, YEAR = 2, TEST = 3, NO = 4, FLAGS = 5, LEVEL = 6, ID = 7, AI = 4;
const CHOICE = 1, PICTURE = 2, REPEAT = 4, UNSURE = 8;

let set = "", key = null, cat = null, shown = [], current = -1, reveal = false, pick = "", route = "";
const chunks = new Map();
const url = (p) => `${window.API}/d/${key}/${p}`;
const store = { get() { try { return localStorage.getItem(STORE); } catch { return null; } }, set(v) { try { v ? localStorage.setItem(STORE, v) : localStorage.removeItem(STORE); } catch { /* private window */ } } };

async function get(p) {
  const r = await fetch(url(p), { credentials: "omit" });
  if (r.status === 401) { signOut("The password or the questions changed. Sign in again."); throw new Error("signed out"); }
  if (!r.ok) throw new Error(`The server answered ${r.status}.`);
  return r.json();
}
function chunk(n) {
  if (!chunks.has(n)) { const p = get(`c/${n}.json`); chunks.set(n, p); p.catch(() => chunks.delete(n)); }
  return chunks.get(n);
}
const question = async (i) => (await chunk(Math.floor(i / cat.chunk)))[i % cat.chunk];
const withPictures = (h) => h.replace(/data-s="/g, `loading="lazy" decoding="async" src="${url("i/")}`).replace(/<table>/g, '<div class="tw"><table>').replace(/<\/table>/g, "</table></div>");
const words = (h) => { const d = new DOMParser().parseFromString(h.replace(/<img[^>]*alt="([^"]*)"[^>]*>/g, (_, a) => ` ${a || "[formula]"} `).replace(/<\/(p|li|td)>/g, " "), "text/html"); return d.body.textContent.replace(/\s+/g, " ").trim(); };

/* LaTeX between $...$ in plain text; \$ is a dollar sign */
function tex(s) {
  return String(s ?? "").split(/(?<!\\)\$((?:[^$\\]|\\.)*)(?<!\\)\$/).map((p, i) => i % 2 ? katex.renderToString(p, { throwOnError: false, strict: false }) : esc(p.replace(/\\\$/g, "$")).replace(/&lt;(\/?u)&gt;/g, "<$1>")).join("");
}
const paras = (s) => tex(s).split("\n").map((p) => `<p>${p}</p>`).join("");
const body = (q) => q.x ? paras(q.x) + (q.tb ? `<div class="tw"><table>${q.tb.map((r) => `<tr>${r.map((c) => `<td>${tex(c)}</td>`).join("")}</tr>`).join("")}</table></div>` : "") + (q.q ? `<p>${tex(q.q)}</p>` : "") : withPictures(q.b);
const option = (q, h) => q.x ? `<p>${tex(h)}</p>` : h ? withPictures(h) : '<span class="muted">See the picture above</span>';
const brief = (q) => q.x ? q.x.replace(/\\\$/g, "\u0001").replace(/\$/g, "").replace(/\u0001/g, "$").replace(/\\(frac)\{([^{}]*)\}\{([^{}]*)\}/g, "$2/$3").replace(/\\(ell|le|ge|ne|pi|theta|cdot|times|sqrt|circ|triangle|angle|overline)(?![a-z])/g, (_, w) => ({ ell: "ℓ", le: "≤", ge: "≥", ne: "≠", pi: "π", theta: "θ", cdot: "·", times: "×", sqrt: "√", circ: "°", triangle: "△", angle: "∠" })[w] ?? "").replace(/\\[a-z]+ ?|[{}]|<\/?u>/g, "") : q.ocr ? q.ocr : words(q.b);

/* answers given, kept in this browser: id -> [given, 1 right / 0 wrong] */
const LOG = "sat-preview-answers";
let log = {}; try { log = JSON.parse(localStorage.getItem(LOG)) || {}; } catch { /* private window */ }
const sid = (i) => { const q = cat.index[i]; return q[ID] || `${cat.tests[q[TEST]]}|${q[SOURCE]}|${q[NO]}`; };
const save = (i, v) => { v ? log[sid(i)] = v : delete log[sid(i)]; try { localStorage.setItem(LOG, JSON.stringify(log)); } catch { /* private window */ } };
const value = (t) => { const s = String(t).replace(/[\s,$%]/g, "").replace("−", "-"), m = /^(-?\d*\.?\d+)(?:\/(\d*\.?\d+))?$/.exec(s); return m ? m[1] / (m[2] || 1) : NaN; };
const isRight = (q, given) => q.o.length ? given === q.k : String(q.a).split("//").some((a) => a.trim() === given.trim() || Math.abs(value(a) - value(given)) < 1e-9);
const mark = (i) => { const v = log[sid(i)]; return v ? `<span class="mk ${v[1] ? "ok" : "no"}">${icon(v[1] ? "ok" : "x")}<span class="vh">${v[1] ? "Right" : "Wrong"}</span></span>` : ""; };

/* sign in */
function showSignIn(msg = "") { $("#app").hidden = true; $("#signin").hidden = false; $("#pwerr").textContent = msg; $("#pw").focus(); }
function signOut(msg) { key = null; cat = null; chunks.clear(); store.set(null); $("#main").innerHTML = ""; showSignIn(msg); }
$("#signin form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const b = $("button", e.target); b.disabled = true; $("#pwerr").textContent = "";
  try {
    const r = await fetch(`${window.API}/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: $("#pw").value }) });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error);
    key = d.key; $("#pw").value = ""; await open(); store.set(key);
  } catch (x) { if (x.message !== "signed out") $("#pwerr").textContent = x instanceof TypeError ? "Can't reach the server. Check your connection and try again." : x.message; }
  b.disabled = false;
});
async function open() {
  cat = await get("catalog.json");
  cat.counts = { "": cat.skills.map(() => 0), ai: cat.skills.map(() => 0) };
  for (const q of cat.index) cat.counts[q[SOURCE] === AI ? "ai" : ""][q[SKILL]]++;
  cat.has = cat.counts.ai.some(Boolean);
  cat.tree = {};
  cat.skills.forEach(([s, sec, dom], i) => { ((cat.tree[sec] ??= {})[dom] ??= []).push(i); });
  $("#signin").hidden = true; $("#app").hidden = false;
  drawNav(); render();
}

/* navigation */
const inSet = (q) => (q[SOURCE] === AI) === (set === "ai"), pre = (s = set) => s ? `set=${s}&` : "";
const sum = (ids, s = set) => ids.reduce((a, i) => a + cat.counts[s][i], 0), sets = () => [["", "Course questions", "cap"], ...(cat.has ? [["ai", "AI-Assisted Questions", "ai"]] : [])];
const SECTIONS = { "Reading and Writing": ["rw", "rw"], Math: ["math", "math"] };
function drawNav() {
  let h = `<a class="item" href="#/">${icon("home")}<span>Overview</span></a>`;
  for (const [st, name, pic] of sets()) {
    h += `<a class="item set" href="#/browse?${pre(st)}">${icon(pic)}<span>${name}</span><span class="cap">${num(cat.counts[st].reduce((a, b) => a + b))}</span></a>`;
    for (const [sec, doms] of Object.entries(cat.tree)) {
      const all = Object.values(doms).flat(), [sid, ic] = SECTIONS[sec], id = st + sid;
      if (!sum(all, st)) continue;
      h += `<button class="item" aria-expanded="false" data-g="${id}">${icon(ic)}<span>${sec}</span><svg class="chev" aria-hidden="true"><use href="icons.svg#down"/></svg></button><div id="g-${id}" hidden>
      <a class="item sub" href="#/browse?${pre(st)}sec=${sid}"><span>All ${sec}</span><span class="cap">${num(sum(all, st))}</span></a>`;
      for (const [d, ids] of Object.entries(doms)) h += `<div class="grp">${d}</div>` + ids.map((i) => `<a class="item sub" href="#/browse?${pre(st)}skill=${i}"><span>${cat.skills[i][0]}</span><span class="cap">${num(cat.counts[st][i])}</span></a>`).join("");
      h += "</div>";
    }
  }
  h += `<button class="item push" id="signout">${icon("out")}<span>Sign out</span></button>`;
  $("#nav").innerHTML = h;
}
const group = (id, on) => { $(`[data-g=${id}]`).setAttribute("aria-expanded", on); $(`#g-${id}`).hidden = !on; };
const drawer = (on) => { $("#nav").classList.toggle("open", on); $("#scrim").hidden = !on; $("#menu").setAttribute("aria-expanded", on); };
const random = (s) => { set = s; let i; do i = Math.floor(Math.random() * cat.total); while (!inSet(cat.index[i])); go({ set, skill: cat.index[i][SKILL], q: i }); };
$("#nav").addEventListener("click", (e) => {
  const g = e.target.closest("[data-g]"), t = e.target.closest("a,button");
  if (g) return group(g.dataset.g, g.getAttribute("aria-expanded") !== "true");
  if (t?.id === "signout") return drawer(false), signOut("");
  if (t) drawer(false);
});
$("#menu").onclick = () => drawer(!$("#nav").classList.contains("open"));
$("#scrim").onclick = () => drawer(false);

/* routes */
const params = () => Object.fromEntries(new URLSearchParams(location.hash.split("?")[1] || ""));
const link = (p) => "#/browse?" + new URLSearchParams(Object.entries(p).filter(([, v]) => v !== "" && v != null));
const go = (p) => { location.hash = link(p); };
addEventListener("hashchange", () => cat && render());
function render() {
  const p = params(), browse = location.hash.startsWith("#/browse");
  set = browse && cat.has && p.set === "ai" ? "ai" : "";
  document.querySelectorAll("#nav a").forEach((a) => {
    const h = a.getAttribute("href"), on = browse ? h === `#/browse?${pre()}` + (p.skill != null ? `skill=${p.skill}` : p.sec ? `sec=${p.sec}` : "") : h === "#/";
    on ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current");
    const g = on && a.closest("[id^=g-]"); if (g) group(g.id.slice(2), true);
  });
  browse ? browsePage(p) : overview();
}

/* overview: the course's questions and the AI-assisted ones on one page */
function overview() {
  route = "home"; document.title = "Question preview";
  const both = sets(), ids = cat.skills.map((_, i) => i), total = (i) => both.reduce((n, [s]) => n + cat.counts[s][i], 0), top = Math.max(...ids.map(total));
  const own = { "": cat.index.filter((q) => q[SOURCE] !== AI), ai: cat.index.filter((q) => q[SOURCE] === AI) }, count = (s, f) => own[s].reduce((n, q) => n + (f(q) ? 1 : 0), 0);
  const stats = { "": [["Questions", own[""].length], ["Unique", cat.unique], ["Tests", cat.tests.length], ["Pictures", cat.pictures]], ai: [["Questions", own.ai.length], ["Reading and Writing", 0], ["Math", 0], ["Sources cited", cat.sourcesCited]] };
  Object.values(cat.tree).forEach((d, i) => { stats.ai[i + 1][1] = sum(Object.values(d).flat(), "ai"); });
  const banks = both.map(([s, name, pic]) => `<section class="card hero"><div class="hero-top"><span class="tile">${icon(pic)}</span><div><h2>${name}</h2></div></div>
      <dl class="stats">${stats[s].map(([a, b]) => `<div><dt>${a}</dt><dd>${num(b)}</dd></div>`).join("")}</dl>
      <div class="cta"><a class="btn primary" href="#/browse?${pre(s)}">Browse questions</a><button class="btn" data-random="${s}">Random question</button></div></section>`).join("");
  const heads = both.map(([s]) => `<span class="key k${s}">${s ? "AI-Assisted" : "Course"}</span>`).join("");
  const cells = (name, list, l) => both.map(([s]) => { const n = sum(list, s); return n ? `<a class="n" href="#/browse?${pre(s)}${l}" aria-label="${name}, ${s ? "AI-Assisted" : "Course"}: ${num(n)} questions">${num(n)}</a>` : `<span class="n none">0</span>`; }).join("");
  const sections = Object.entries(cat.tree).map(([sec, doms]) => `<section class="card sec"><div class="duo head"><h2>${sec}</h2>${heads}</div><div class="duo all"><span>All</span>${cells(sec, Object.values(doms).flat(), `sec=${SECTIONS[sec][0]}`)}</div>` +
    Object.entries(doms).map(([d, list]) => `<div class="dom"><h3>${d}</h3>` + list.map((i) => `<div class="duo"><span>${cat.skills[i][0]}</span>${cells(cat.skills[i][0], [i], `skill=${i}`)}<i>${both.map(([s]) => `<b class="k${s}" style="width:${(cat.counts[s][i] / top * 100).toFixed(1)}%"></b>`).join("")}</i></div>`).join("") + "</div>").join("") + "</section>").join("");
  const table = (t, s, rows) => { const m = Math.max(...rows.map((r) => r[1])); return `<section class="card sec"><h2>${t}</h2><div class="dom">` + rows.map(([a, n, l]) => `<a class="row" href="#/browse?${pre(s)}${l}"><span>${a}</span><span class="num">${num(n)}</span>${icon("right")}<i class="k${s}" style="--w:${n / m * 100}%"></i></a>`).join("") + "</div></section>"; };
  const years = [...new Set(own[""].map((q) => q[YEAR]))].filter(Boolean).sort().map((y) => [`Dated ${y}`, count("", (q) => q[YEAR] === y), `year=${y}`]);
  $("#main").innerHTML = `<div class="page"><h1>Overview</h1>
    <div class="two">${banks}</div>
    <div class="two">${sections}</div>
    <div class="two more">${table("Course questions by source", "", cat.sources.slice(0, AI).map((a, i) => [a, count("", (q) => q[SOURCE] === i), `src=${i}`]))}${table("Course questions by year", "", years)}${cat.has ? table("AI-Assisted Questions by level", "ai", [1, 2, 3].map((l) => [LEVELS[l], count("ai", (q) => q[LEVEL] === l), `level=${l}`])) : ""}</div></div>`;
  document.querySelectorAll("[data-random]").forEach((b) => { b.onclick = () => random(b.dataset.random); }); $("#main").scrollTop = 0;
}

/* browse */
const LEVELS = ["", "Easy", "Medium", "Hard"];
const STATUS = ["status", "Your answers", () => [["none", "Not answered"], ["wrong", "Wrong"], ["right", "Right"]]];
const FILTERS = () => set === "ai" ? [STATUS, ["level", "Level", () => [[1, "Easy"], [2, "Medium"], [3, "Hard"]]], ["type", "Answer", () => [["choice", "Multiple choice"], ["typed", "Typed answer"]]]] : [STATUS, ["src", "Source", () => cat.sources.slice(0, AI).map((s, i) => [i, s])], ["year", "Year", () => [...new Set(cat.index.map((q) => q[YEAR]))].filter(Boolean).sort((a, b) => b - a).map((y) => [y, y])],
  ["type", "Answer", () => [["choice", "Multiple choice"], ["typed", "Typed answer"]]], ["pic", "Pictures", () => [["1", "With pictures"], ["0", "Text only"]]]];
function matches(p) {
  const secs = p.sec ? new Set(cat.skills.flatMap(([, s], i) => SECTIONS[s][0] === p.sec ? [i] : [])) : null, out = [];
  cat.index.forEach((q, i) => {
    if (!inSet(q) || p.level && q[LEVEL] !== +p.level) return;
    if (p.status) { const v = log[sid(i)]; if (p.status === "none" ? v : !v || !!v[1] !== (p.status === "right")) return; }
    if (p.skill != null && q[SKILL] !== +p.skill || secs && !secs.has(q[SKILL]) || p.src != null && q[SOURCE] !== +p.src || p.year && q[YEAR] !== +p.year) return;
    if (p.type && !!(q[FLAGS] & CHOICE) !== (p.type === "choice") || p.pic && !!(q[FLAGS] & PICTURE) !== (p.pic === "1") || p.uniq && q[FLAGS] & REPEAT) return;
    out.push(i);
  });
  return out;
}
function browsePage(p) {
  const { q, p: pg, ...f } = p, sig = JSON.stringify(f);
  if (route !== sig) {
    route = sig; shown = matches(f); reveal = false;
    const name = f.skill != null ? cat.skills[f.skill]?.[0] : f.sec === "rw" ? "Reading and Writing" : f.sec === "math" ? "Math" : "All questions";
    document.title = `${name} · Question preview`;
    $("#main").innerHTML = `<div class="browse"><section class="list" aria-label="Questions"><div class="list-h"><div><h1>${esc(name)}</h1><p class="muted" id="tally"></p></div>
      <div class="filters">${FILTERS().map(([k, l, o]) => `<label>${l}<select data-f="${k}"><option value="">All</option>${o().map(([v, t]) => `<option value="${v}"${f[k] === String(v) ? " selected" : ""}>${t}</option>`).join("")}</select></label>`).join("")}</div>
      ${set ? "" : `<label class="switch"><input type="checkbox" role="switch" data-f="uniq"${f.uniq ? " checked" : ""}>Hide repeated questions</label>`}</div>
      <ul class="rows"></ul><div class="pager"></div></section><section class="view" aria-label="Question" tabindex="-1"></section></div>`;
    $(".list-h").addEventListener("change", (e) => { const n = { ...f, [e.target.dataset.f]: e.target.type === "checkbox" ? (e.target.checked ? "1" : "") : e.target.value }; go(n); });
  }
  tally();
  const at = q != null ? shown.indexOf(+q) : -1, page = at >= 0 ? Math.floor(at / PER_PAGE) : Math.min(Math.max(0, (+pg || 1) - 1), Math.max(0, Math.ceil(shown.length / PER_PAGE) - 1));
  drawRows(page, at, f);
  $(".browse").classList.toggle("open", at >= 0);
  drawQuestion(at >= 0 ? at : page * PER_PAGE, f);
}
function tally() { const v = shown.map((i) => log[sid(i)]).filter(Boolean), r = v.filter((x) => x[1]).length; $("#tally").textContent = `${num(shown.length)} question${shown.length === 1 ? "" : "s"}${v.length ? `, ${num(v.length)} answered, ${Math.round(r / v.length * 100)}% right` : ""}`; }
async function drawRows(page, at, f) {
  const ul = $(".rows"), ids = shown.slice(page * PER_PAGE, (page + 1) * PER_PAGE), pages = Math.ceil(shown.length / PER_PAGE), stamp = `${route}|${page}`;
  const point = () => ul.querySelectorAll(".q").forEach((b) => b.setAttribute("aria-current", +b.dataset.i === (at >= 0 ? shown[at] : ids[0])));
  if (ul.dataset.stamp !== stamp) {
    ul.dataset.stamp = stamp; ul.scrollTop = 0;
    ul.innerHTML = ids.length ? ids.map((i) => { const q = cat.index[i]; return `<li><button class="q" data-i="${i}">${mark(i)}<span class="cap">${q[SOURCE] === AI ? LEVELS[q[LEVEL]] : esc(cat.tests[q[TEST]]) + (q[NO] ? ` · No. ${q[NO]}` : "")}</span><p><span class="sk" style="height:2.4em"></span></p></button></li>`; }).join("")
      : `<li class="empty">No question matches these filters.<button class="btn" id="clr">${icon("clear")}Clear filters</button></li>`;
    $("#clr")?.addEventListener("click", () => go({ set, skill: f.skill, sec: f.sec }));
    ul.onclick = (e) => { const b = e.target.closest(".q"); if (b) go({ ...f, q: b.dataset.i }); };
    $(".pager").innerHTML = `<button class="btn icon" id="pp" aria-label="Previous page"${page ? "" : " disabled"}>${icon("left")}</button><span class="cap">Page ${num(Math.min(page + 1, pages || 1))} of ${num(pages || 1)}</span><button class="btn icon" id="pn" aria-label="Next page"${page + 1 < pages ? "" : " disabled"}>${icon("right")}</button>`;
    $("#pp").onclick = () => go({ ...f, p: page }); $("#pn").onclick = () => go({ ...f, p: page + 2 });
    ids.forEach(async (i) => { try { const q = await question(i), el = ul.querySelector(`[data-i="${i}"] p`); if (el) el.textContent = brief(q).replace(/\s+/g, " ").slice(0, 170) || "Picture question"; } catch { /* the question view shows the error */ } });
  }
  point(); ul.querySelector("[aria-current=true]")?.scrollIntoView({ block: "nearest" });
}
async function drawQuestion(at, f) {
  const v = $(".view"), i = shown[at];
  if (i == null) { current = -1; v.innerHTML = ""; return; }
  if (current !== i) { reveal = false; pick = ""; }
  current = i;
  let q;
  const wait = setTimeout(() => { v.innerHTML = `<div class="view-in"><span class="sk" style="height:44px;margin-bottom:16px"></span><span class="sk" style="height:320px"></span></div>`; }, 150);
  try { q = await question(i); } catch (e) {
    clearTimeout(wait); if (!cat || current !== i) return;
    v.innerHTML = `<div class="banner" role="alert"><span>This question didn't load. ${esc(e.message)}</span><button class="btn">Try again</button></div>`; $("button", v).onclick = () => drawQuestion(at, f); return;
  }
  clearTimeout(wait); if (current !== i || !$(".view")) return;
  const x = cat.index[i], [skill, , dom] = cat.skills[x[SKILL]];
  v.innerHTML = `<div class="view-in"><div class="tools"><button class="btn" id="backlist">${icon("back")}List</button>
      <button class="btn icon" id="prev" aria-label="Previous question"${at ? "" : " disabled"}>${icon("left")}</button><span class="cap">${num(at + 1)} of ${num(shown.length)}</span><button class="btn icon" id="next" aria-label="Next question"${at + 1 < shown.length ? "" : " disabled"}>${icon("right")}</button>
      <span class="sp"></span>${reveal ? `<button class="btn" id="again">Try again</button>` : `<button class="btn" id="show">${icon("eye")}Show answer</button><button class="btn primary" id="check"${pick ? "" : " disabled"}>Check</button>`}</div>
    <div class="meta"><span class="chip a">${dom}</span><span class="chip a">${skill}</span>${x[SOURCE] === AI ? `<span class="chip">${LEVELS[x[LEVEL]]}</span><span class="chip">AI-Assisted</span>` : `<span class="chip">${esc(cat.tests[x[TEST]])}${x[NO] ? ` · No. ${x[NO]}` : ""}</span><span class="chip">${cat.sources[x[SOURCE]]}</span>`}${x[FLAGS] & UNSURE ? '<span class="chip w">Skill uncertain</span>' : ""}</div>
    <article class="card paper"><div class="stem">${body(q)}</div>${q.o.length ? `<ul class="opts"${reveal ? "" : ' role="radiogroup" aria-label="Answers"'}>${q.o.map(([l, h], j) => { const r = reveal && l === q.k, w = reveal && l === pick && !r; return `<li class="opt${r ? " right" : w ? " wrong" : !reveal && l === pick ? " picked" : ""}"${reveal ? "" : ` role="radio" tabindex="0" aria-checked="${l === pick}" data-l="${l}"`}><b>${l}</b><div>${option(q, h)}</div>${r ? icon("ok") : w ? icon("x") : ""}${reveal && q.w?.[j] ? `<div class="why">${l === q.t ? '<span class="chip w">Tempting</span> ' : ""}${tex(q.w[j])}</div>` : ""}</li>`; }).join("")}</ul>` : `<label class="typed">Your answer<input id="typed" inputmode="text" autocomplete="off" spellcheck="false" maxlength="12" value="${esc(pick)}"${reveal ? " disabled" : ""}></label>`}
      ${reveal ? `<div class="answer${pick && !isRight(q, pick) ? " no" : ""}" role="status">${icon(pick && !isRight(q, pick) ? "x" : "ok")}<span>${q.nb ? "The course's answer: " : `${pick ? (isRight(q, pick) ? "Right. " : "Wrong. ") : ""}Correct answer: `}<b>${esc(q.o.length ? q.k : String(q.a).split("//").join(" or "))}</b></span></div>${q.nb ? `<div class="why solo note">${tex(q.nb)}</div>` : ""}${!q.o.length && q.e ? `<div class="why solo">${tex(q.e)}</div>` : ""}` : ""}${q.s ? `<p class="cite">${q.s.map((s) => `Adapted from <a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title)}</a> by ${esc(s.by)}${s.year ? `, ${esc(s.year)}` : ""} (${esc(s.lic)})`).join("; ")}.</p>` : ""}</article>
    ${reveal && q.g ? '<section class="card calc" aria-label="Graph"></section>' : ""}
    ${q.ocr ? `<details><summary>Text read from the picture</summary><pre>${esc(q.ocr)}</pre></details>` : ""}</div>`;
  if (reveal && q.g) graphCard($(".calc"), q.g);
  const again = () => drawQuestion(at, f), check = () => { if (!pick || reveal) return; save(i, [pick, isRight(q, pick) ? 1 : 0]); reveal = true; const row = $(`.q[data-i="${i}"]`); if (row) { $(".mk", row)?.remove(); row.insertAdjacentHTML("afterbegin", mark(i)); } tally(); again(); };
  if (reveal) $("#again").onclick = () => { reveal = false; pick = ""; again(); };
  else { $("#show").onclick = () => { pick = ""; reveal = true; again(); }; $("#check").onclick = check; }
  if (!reveal) v.querySelectorAll("[data-l]").forEach((o) => { const go2 = () => { pick = o.dataset.l; v.querySelectorAll("[data-l]").forEach((p) => { p.classList.toggle("picked", p === o); p.setAttribute("aria-checked", p === o); }); $("#check").disabled = false; }; o.onclick = go2; o.onkeydown = (e) => { if (e.key === " " || (e.key === "Enter" && pick !== o.dataset.l)) { e.preventDefault(); e.stopPropagation(); go2(); } }; });
  const ty = $("#typed"); if (ty && !reveal) { ty.oninput = () => { pick = ty.value.trim(); $("#check").disabled = !pick; }; ty.onkeydown = (e) => { if (e.key === "Enter") check(); }; }
  $("#prev").onclick = () => go({ ...f, q: shown[at - 1] }); $("#next").onclick = () => go({ ...f, q: shown[at + 1] });
  $("#backlist").onclick = () => go({ ...f, p: Math.floor(at / PER_PAGE) + 1 });
  if (shown[at + 1] != null) question(shown[at + 1]).catch(() => {});
}
/* click a picture or formula to see it large, click again to close */
let big = null;
function unzoom() { if (!big) return false; const b = big; big = null; b.box.remove(); b.from?.focus?.(); return true; }
function zoomIn(el) {
  const box = document.createElement("div"), from = document.activeElement; box.className = "big"; box.tabIndex = 0; box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); box.setAttribute("aria-label", "Enlarged. Click or press Escape to close.");
  const c = el.cloneNode(true), r = el.getBoundingClientRect(), k = Math.min(innerWidth * .86 / r.width, innerHeight * .8 / r.height, el.tagName === "IMG" && el.classList.contains("pic") ? 3 : 5), sheet = document.createElement("div"); sheet.className = "sheet";
  if (c.tagName === "IMG") { c.removeAttribute("class"); c.style.width = `${r.width * k}px`; c.style.height = "auto"; } else c.style.fontSize = `${parseFloat(getComputedStyle(el).fontSize) * k}px`;
  sheet.append(c); box.append(sheet); document.body.append(box); big = { box, from }; box.onclick = unzoom; box.focus();
}
$("#main").addEventListener("click", (e) => {
  const el = e.target.closest(".paper img, .paper .katex, .calc .katex"); if (!el) return;
  const o = el.closest("[data-l]"); if (o && !o.dataset.was) return;
  e.preventDefault(); e.stopPropagation(); zoomIn(el);
}, true);
$("#main").addEventListener("click", () => document.querySelectorAll("[data-l]").forEach((o) => { o.classList.contains("picked") ? o.dataset.was = 1 : delete o.dataset.was; }));

/* graph with the reason for every line */
function graphCard(el, g) {
  el.innerHTML = `<div class="calc-l"><h3>Solve it with a graph</h3><ol class="eqs"></ol>${g.steps?.length ? `<h3>Read the answer</h3><ol class="steps">${g.steps.map((s) => `<li>${tex(s)}</li>`).join("")}</ol>` : ""}</div><div class="calc-r"><div class="plot"></div><div class="zoom"><button class="btn icon" aria-label="Zoom in">+</button><button class="btn icon" aria-label="Zoom out">−</button><button class="btn" >Reset</button></div></div>`;
  const plot = $(".plot", el), r = Graph.mount(plot, { expr: g.expr, view: g.view });
  $(".eqs", el).innerHTML = r.lines.map((l, i) => `<li style="--c:${l.color}"><div class="eq">${tex(`$${l.src}$`)}${l.result ? `<span class="res">${esc(l.result)}</span>` : ""}</div>${g.why?.[i] ? `<p>${tex(g.why[i])}</p>` : ""}</li>`).join("");
  if (r.table) plot.parentElement.insertAdjacentHTML("beforeend", `<div class="tw"><table class="data"><tr><td>x</td>${r.table.map((p) => `<td>${p[0]}</td>`).join("")}</tr><tr><td>y</td>${r.table.map((p) => `<td>${p[1]}</td>`).join("")}</tr></table></div>`);
  if (!plot.firstChild) { el.classList.add("plain"); $(".calc-r", el).remove(); return; }
  const [a, b, c] = el.querySelectorAll(".zoom button"); a.onclick = () => r.zoom(.7); b.onclick = () => r.zoom(1.4); c.onclick = () => r.reset();
}
addEventListener("keydown", (e) => {
  if (e.key === "Escape") return unzoom() || drawer(false);
  if (big) return void ((e.key === "Enter" || e.key === " ") && (e.preventDefault(), unzoom()));
  if (!$(".view") || e.defaultPrevented || e.target.tagName === "CANVAS" || e.ctrlKey || e.metaKey || e.altKey || /^(SELECT|INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
  if (e.key === "ArrowLeft") $("#prev")?.click(); else if (e.key === "ArrowRight") $("#next")?.click(); else if (e.key === "Enter" && !/^(BUTTON|A|SUMMARY)$/.test(e.target.tagName)) $("#check")?.click(); else if (/^[a-d1-4]$/i.test(e.key)) $(`[data-l="${"ABCD"["abcd".indexOf(e.key.toLowerCase()) >= 0 ? "abcd".indexOf(e.key.toLowerCase()) : e.key - 1]}"]`)?.click();
});

key = store.get();
key ? open().catch((e) => { if (e.message !== "signed out") { key = null; showSignIn("Can't reach the server. Check your connection and try again."); } }) : showSignIn();
