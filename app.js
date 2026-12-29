"use strict";
const $ = (s, r = document) => r.querySelector(s);
const icon = (n) => `<svg aria-hidden="true"><use href="icons.svg#${n}"/></svg>`;
const num = (n) => n.toLocaleString("en-US");
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const PER_PAGE = 20, STORE = "sat-preview-key";
const SKILL = 0, SOURCE = 1, YEAR = 2, TEST = 3, NO = 4, FLAGS = 5;
const CHOICE = 1, PICTURE = 2, REPEAT = 4, UNSURE = 8;

let key = null, cat = null, shown = [], current = -1, reveal = false, route = "";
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
  cat.bySkill = cat.skills.map(() => 0);
  for (const q of cat.index) cat.bySkill[q[SKILL]]++;
  cat.tree = {};
  cat.skills.forEach(([s, sec, dom], i) => { ((cat.tree[sec] ??= {})[dom] ??= []).push(i); });
  $("#signin").hidden = true; $("#app").hidden = false;
  drawNav(); render();
}

/* navigation */
const sum = (ids) => ids.reduce((a, i) => a + cat.bySkill[i], 0);
const SECTIONS = { "Reading and Writing": ["rw", "rw"], Math: ["math", "math"] };
function drawNav() {
  let h = `<a class="item" href="#/">${icon("home")}<span>Overview</span></a>`;
  for (const [sec, doms] of Object.entries(cat.tree)) {
    const [id, ic] = SECTIONS[sec];
    h += `<button class="item" aria-expanded="false" data-g="${id}">${icon(ic)}<span>${sec}</span><svg class="chev" aria-hidden="true"><use href="icons.svg#down"/></svg></button><div id="g-${id}" hidden>
      <a class="item sub" href="#/browse?sec=${id}"><span>All ${sec}</span><span class="cap">${num(sum(Object.values(doms).flat()))}</span></a>`;
    for (const [d, ids] of Object.entries(doms)) h += `<div class="grp">${d}</div>` + ids.map((i) => `<a class="item sub" href="#/browse?skill=${i}"><span>${cat.skills[i][0]}</span><span class="cap">${num(cat.bySkill[i])}</span></a>`).join("");
    h += "</div>";
  }
  h += `<button class="item" id="rand">${icon("random")}<span>Random question</span></button><button class="item push" id="signout">${icon("out")}<span>Sign out</span></button>`;
  $("#nav").innerHTML = h;
}
const group = (id, on) => { $(`[data-g=${id}]`).setAttribute("aria-expanded", on); $(`#g-${id}`).hidden = !on; };
const drawer = (on) => { $("#nav").classList.toggle("open", on); $("#scrim").hidden = !on; $("#menu").setAttribute("aria-expanded", on); };
const random = () => { const i = Math.floor(Math.random() * cat.total); go({ skill: cat.index[i][SKILL], q: i }); };
$("#nav").addEventListener("click", (e) => {
  const g = e.target.closest("[data-g]"), t = e.target.closest("a,button");
  if (g) return group(g.dataset.g, g.getAttribute("aria-expanded") !== "true");
  if (t?.id === "signout") return drawer(false), signOut("");
  if (t?.id === "rand") random();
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
  document.querySelectorAll("#nav a").forEach((a) => {
    const h = a.getAttribute("href"), on = browse ? h === (p.skill != null ? `#/browse?skill=${p.skill}` : `#/browse?sec=${p.sec}`) : h === "#/";
    on ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current");
    if (on && browse) group(a.closest("[id^=g-]").id.slice(2), true);
  });
  browse ? browsePage(p) : overview();
}

/* overview */
function overview() {
  route = "home"; document.title = "Question preview";
  const x = cat.index, count = (f) => x.reduce((n, q) => n + (f(q) ? 1 : 0), 0), top = Math.max(...cat.bySkill);
  const stats = [["Questions", cat.total], ["Unique questions", cat.unique], ["Tests", cat.tests.length], ["Skills", cat.skills.length], ["Pictures", cat.pictures]];
  const sections = Object.entries(cat.tree).map(([sec, doms]) => `<section class="card sec"><div class="sec-h"><h2>${sec}</h2><b>${num(sum(Object.values(doms).flat()))}</b></div>` +
    Object.entries(doms).map(([d, ids]) => `<div class="dom"><div class="dom-h"><h3>${d}</h3><span>${num(sum(ids))}</span></div>` +
      ids.map((i) => `<a class="row" href="#/browse?skill=${i}"><span>${cat.skills[i][0]}</span><span class="num">${num(cat.bySkill[i])}</span>${icon("right")}<i style="--w:${Math.max(1, cat.bySkill[i] / top * 100).toFixed(1)}%"></i></a>`).join("") + "</div>").join("") + "</section>").join("");
  const src = cat.sources.map((s, i) => [s, count((q) => q[SOURCE] === i), `src=${i}`]);
  const years = [...new Set(x.map((q) => q[YEAR]))].filter(Boolean).sort().map((y) => [`Dated ${y}`, count((q) => q[YEAR] === y), `year=${y}`]);
  const table = (t, rows) => { const m = Math.max(...rows.map((r) => r[1])); return `<section class="card sec"><h2>${t}</h2><div class="dom">` + rows.map(([a, n, l]) => `<a class="row" href="#/browse?${l}"><span>${a}</span><span class="num">${num(n)}</span>${icon("right")}<i style="--w:${n / m * 100}%"></i></a>`).join("") + "</div></section>"; };
  $("#main").innerHTML = `<div class="page"><h1>Overview</h1>
    <section class="card hero"><div class="hero-top"><span class="tile">${icon("cap")}</span><div><h2>SAT question bank</h2><p class="muted">Sorted by College Board section, domain and skill</p></div>
      <div class="cta"><a class="btn primary" href="#/browse">Browse questions</a><button class="btn" id="r2">Random question</button></div></div>
      <dl class="stats">${stats.map(([a, b]) => `<div><dt>${a}</dt><dd>${num(b)}</dd></div>`).join("")}</dl></section>
    <div class="two">${sections}</div>
    <div class="two">${table("Source", src)}${table("Year in the test name", years)}</div>
    <section class="card note"><h3>How far to trust the labels</h3><p class="muted">${esc(cat.note)}</p></section></div>`;
  $("#r2").onclick = random; $("#main").scrollTop = 0;
}

/* browse */
const FILTERS = [["src", "Source", () => cat.sources.map((s, i) => [i, s])], ["year", "Year", () => [...new Set(cat.index.map((q) => q[YEAR]))].filter(Boolean).sort((a, b) => b - a).map((y) => [y, y])],
  ["type", "Answer", () => [["choice", "Multiple choice"], ["typed", "Typed answer"]]], ["pic", "Pictures", () => [["1", "With pictures"], ["0", "Text only"]]]];
function matches(p) {
  const secs = p.sec ? new Set(cat.skills.flatMap(([, s], i) => SECTIONS[s][0] === p.sec ? [i] : [])) : null, out = [];
  cat.index.forEach((q, i) => {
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
    $("#main").innerHTML = `<div class="browse"><section class="list" aria-label="Questions"><div class="list-h"><div><h1>${esc(name)}</h1><p class="muted">${num(shown.length)} question${shown.length === 1 ? "" : "s"}</p></div>
      <div class="filters">${FILTERS.map(([k, l, o]) => `<label>${l}<select data-f="${k}"><option value="">All</option>${o().map(([v, t]) => `<option value="${v}"${f[k] === String(v) ? " selected" : ""}>${t}</option>`).join("")}</select></label>`).join("")}</div>
      <label class="switch"><input type="checkbox" role="switch" data-f="uniq"${f.uniq ? " checked" : ""}>Hide repeated questions</label></div>
      <ul class="rows"></ul><div class="pager"></div></section><section class="view" aria-label="Question" tabindex="-1"></section></div>`;
    $(".list-h").addEventListener("change", (e) => { const n = { ...f, [e.target.dataset.f]: e.target.type === "checkbox" ? (e.target.checked ? "1" : "") : e.target.value }; go(n); });
  }
  const at = q != null ? shown.indexOf(+q) : -1, page = at >= 0 ? Math.floor(at / PER_PAGE) : Math.min(Math.max(0, (+pg || 1) - 1), Math.max(0, Math.ceil(shown.length / PER_PAGE) - 1));
  drawRows(page, at, f);
  $(".browse").classList.toggle("open", at >= 0);
  drawQuestion(at >= 0 ? at : page * PER_PAGE, f);
}
async function drawRows(page, at, f) {
  const ul = $(".rows"), ids = shown.slice(page * PER_PAGE, (page + 1) * PER_PAGE), pages = Math.ceil(shown.length / PER_PAGE), stamp = `${route}|${page}`;
  const mark = () => ul.querySelectorAll(".q").forEach((b) => b.setAttribute("aria-current", +b.dataset.i === (at >= 0 ? shown[at] : ids[0])));
  if (ul.dataset.stamp !== stamp) {
    ul.dataset.stamp = stamp; ul.scrollTop = 0;
    ul.innerHTML = ids.length ? ids.map((i) => { const q = cat.index[i]; return `<li><button class="q" data-i="${i}"><span class="cap">${esc(cat.tests[q[TEST]])}${q[NO] ? ` · No. ${q[NO]}` : ""}</span><p><span class="sk" style="height:2.4em"></span></p></button></li>`; }).join("")
      : `<li class="empty">No question matches these filters.<button class="btn" id="clr">${icon("clear")}Clear filters</button></li>`;
    $("#clr")?.addEventListener("click", () => go({ skill: f.skill, sec: f.sec }));
    ul.onclick = (e) => { const b = e.target.closest(".q"); if (b) go({ ...f, q: b.dataset.i }); };
    $(".pager").innerHTML = `<button class="btn icon" id="pp" aria-label="Previous page"${page ? "" : " disabled"}>${icon("left")}</button><span class="cap">Page ${num(Math.min(page + 1, pages || 1))} of ${num(pages || 1)}</span><button class="btn icon" id="pn" aria-label="Next page"${page + 1 < pages ? "" : " disabled"}>${icon("right")}</button>`;
    $("#pp").onclick = () => go({ ...f, p: page }); $("#pn").onclick = () => go({ ...f, p: page + 2 });
    ids.forEach(async (i) => { try { const q = await question(i), el = ul.querySelector(`[data-i="${i}"] p`); if (el) el.textContent = (q.ocr ? q.ocr.replace(/\s+/g, " ") : words(q.b)).slice(0, 170) || "Picture question"; } catch { /* the question view shows the error */ } });
  }
  mark(); ul.querySelector("[aria-current=true]")?.scrollIntoView({ block: "nearest" });
}
async function drawQuestion(at, f) {
  const v = $(".view"), i = shown[at];
  if (i == null) { current = -1; v.innerHTML = ""; return; }
  if (current !== i) reveal = false;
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
      <span class="sp"></span><button class="btn primary" id="show" aria-pressed="${reveal}">${icon(reveal ? "eyeoff" : "eye")}${reveal ? "Hide answer" : "Show answer"}</button></div>
    <div class="meta"><span class="chip a">${dom}</span><span class="chip a">${skill}</span><span class="chip">${esc(cat.tests[x[TEST]])}${x[NO] ? ` · No. ${x[NO]}` : ""}</span><span class="chip">${cat.sources[x[SOURCE]]}</span>${x[FLAGS] & UNSURE ? '<span class="chip w">Skill uncertain</span>' : ""}</div>
    <article class="card paper"><div class="stem">${withPictures(q.b)}</div>${q.o.length ? `<ul class="opts">${q.o.map(([l, h]) => { const r = reveal && l === q.k; return `<li class="opt${r ? " right" : ""}"><b>${l}</b><div>${h ? withPictures(h) : '<span class="muted">See the picture above</span>'}</div>${r ? icon("ok") : ""}</li>`; }).join("")}</ul>` : ""}
      ${reveal ? `<div class="answer" role="status">${icon("ok")}<span>Correct answer: <b>${esc(q.o.length ? q.k : String(q.a).split("//").join(" or "))}</b></span></div>` : ""}</article>
    ${q.ocr ? `<details><summary>Text read from the picture</summary><pre>${esc(q.ocr)}</pre></details>` : ""}</div>`;
  $("#show").onclick = () => { reveal = !reveal; drawQuestion(at, f); };
  $("#prev").onclick = () => go({ ...f, q: shown[at - 1] }); $("#next").onclick = () => go({ ...f, q: shown[at + 1] });
  $("#backlist").onclick = () => go({ ...f, p: Math.floor(at / PER_PAGE) + 1 });
  if (shown[at + 1] != null) question(shown[at + 1]).catch(() => {});
}
addEventListener("keydown", (e) => {
  if (e.key === "Escape") return drawer(false);
  if (!$(".view") || e.ctrlKey || e.metaKey || e.altKey || /^(SELECT|INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
  if (e.key === "ArrowLeft") $("#prev")?.click(); else if (e.key === "ArrowRight") $("#next")?.click(); else if (e.key.toLowerCase() === "a") $("#show")?.click();
});

key = store.get();
key ? open().catch((e) => { if (e.message !== "signed out") { key = null; showSignIn("Can't reach the server. Check your connection and try again."); } }) : showSignIn();
