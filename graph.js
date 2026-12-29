"use strict";
/* Small graphing calculator: reads Desmos-style LaTeX, evaluates it, draws it on a canvas. No dependencies.
   Graph.analyze([latex, ...]) -> lines with kind, value, error (works without a page, used by the tests)
   Graph.mount(element, { expr, view }) -> draws the lines; returns { lines, reset } */
(() => {
const GREEK = "alpha beta theta phi sigma mu tau omega lambda delta gamma rho".split(" ");
const FN1 = { sin: Math.sin, cos: Math.cos, tan: Math.tan, arcsin: Math.asin, arccos: Math.acos, arctan: Math.atan, sec: (x) => 1 / Math.cos(x), csc: (x) => 1 / Math.sin(x), cot: (x) => 1 / Math.tan(x),
  ln: Math.log, exp: Math.exp, abs: Math.abs, floor: Math.floor, ceil: Math.ceil, sign: Math.sign, sqrt: Math.sqrt };
const sorted = (a) => [...a].sort((x, y) => x - y), sum = (a) => a.reduce((x, y) => x + y, 0), mean = (a) => sum(a) / a.length;
const quant = (a, q) => { const s = sorted(a), k = (s.length - 1) * q, i = Math.floor(k); return s[i] + (k - i) * ((s[i + 1] ?? s[i]) - s[i]); };
const half = (a, up) => { const s = sorted(a), m = Math.floor(s.length / 2); return quant(up ? s.slice(s.length - m) : s.slice(0, m), .5); };
const vari = (a, d) => sum(a.map((x) => (x - mean(a)) ** 2)) / (a.length - d), gcd = (a, b) => b ? gcd(b, a % b) : Math.abs(a), fact = (n) => { let r = 1; for (let i = 2; i <= n; i++) r *= i; return Number.isInteger(n) && n >= 0 ? r : NaN; };
const AGG = { mean, average: mean, median: (a) => quant(a, .5), total: sum, sum, length: (a) => a.length, count: (a) => a.length, min: (a) => Math.min(...a), max: (a) => Math.max(...a), stdev: (a) => Math.sqrt(vari(a, 1)), stdevp: (a) => Math.sqrt(vari(a, 0)),
  var: (a) => vari(a, 1), varp: (a) => vari(a, 0), mad: (a) => mean(a.map((x) => Math.abs(x - mean(a)))), sort: sorted, unique: (a) => [...new Set(a)] };
const FN2 = { mod: (a, b) => a - b * Math.floor(a / b), gcd, lcm: (a, b) => Math.abs(a * b) / gcd(a, b), nCr: (n, k) => fact(n) / fact(k) / fact(n - k), nPr: (n, k) => fact(n) / fact(n - k), round: (x, d = 0) => { const p = 10 ** d; return Math.round((x + Number.EPSILON * Math.sign(x)) * p) / p; } };
const NAMES = new Set([...Object.keys(FN1), ...Object.keys(AGG), ...Object.keys(FN2), "polygon", "join", "quartile", "quantile", "log", "stddev", "corr"]);

/* ---------- text -> tokens ---------- */
function lex(src) {
  const s = src.replace(/\\(left|right|big|Big|bigl|bigr|displaystyle|,|;|!|:)(?![a-zA-Z])/g, "").replace(/\\(dfrac|tfrac)/g, "\\frac").replace(/\\ /g, " ").replace(/−/g, "-");
  const out = []; let i = 0;
  const push = (t, v) => out.push({ t, v });
  while (i < s.length) {
    const c = s[i]; let m;
    if (/\s/.test(c)) { i++; continue; }
    if ((m = /^(\d+(?:\.(?!\.)\d*)?|\.\d+)/.exec(s.slice(i)))) { push("num", +m[0]); i += m[0].length; continue; }
    if (c === "\\") {
      m = /^\\([a-zA-Z]+|[%{}|])/.exec(s.slice(i)); if (!m) throw new Error("unknown command"); i += m[0].length; const n = m[1];
      if (n === "operatorname" || n === "mathrm" || n === "text") { const g = /^\s*\{([^}]*)\}/.exec(s.slice(i)); if (!g) throw new Error("name missing"); i += g[0].length; push("name", g[1].trim()); }
      else if (n === "{") push("op", "{"); else if (n === "}") push("op", "}"); else if (n === "%") push("op", "%");
      else if (n === "cdot" || n === "times" || n === "ast") push("op", "*"); else if (n === "div") push("op", "/");
      else if (/^(le|leq)$/.test(n)) push("rel", "<="); else if (/^(ge|geq)$/.test(n)) push("rel", ">="); else if (n === "lt") push("rel", "<"); else if (n === "gt") push("rel", ">"); else if (n === "sim") push("rel", "~");
      else if (n === "pi") push("num", Math.PI); else if (n === "infty") push("num", Infinity); else if (n === "circ" || n === "degree") push("op", "deg");
      else if (GREEK.includes(n)) push("id", n); else if (NAMES.has(n)) push("name", n); else if (n === "frac" || n === "sum") push("cmd", n); else throw new Error(`\\${n} is not supported`);
      continue;
    }
    if (/[a-zA-Z]/.test(c)) {
      const w = /^[a-zA-Z]+/.exec(s.slice(i))[0];
      if (w.length > 2 && NAMES.has(w)) { push("name", w); i += w.length; continue; }
      let id = c; i++; const g = /^_(?:\{([^}]*)\}|(\w))/.exec(s.slice(i)); if (g) { id += "_" + (g[1] ?? g[2]); i += g[0].length; } push("id", id); continue;
    }
    if (c === "<" || c === ">") { const e = s[i + 1] === "="; push("rel", c + (e ? "=" : "")); i += e ? 2 : 1; continue; }
    if (c === "=") { push("rel", "="); i++; continue; } if (c === "~") { push("rel", "~"); i++; continue; } if (c === "≤" || c === "≥") { push("rel", c === "≤" ? "<=" : ">="); i++; continue; }
    if (s.startsWith("...", i)) { push("op", "..."); i += 3; continue; }
    if ("+-*/^(),[]{}|!:%'_".includes(c)) { push(c === "{" || c === "}" ? "brace" : "op", c); i++; continue; }
    throw new Error(`"${c}" is not supported`);
  }
  return out;
}

/* ---------- tokens -> functions of an environment ---------- */
const isL = Array.isArray, isP = (v) => v && v.pt;
function lift(f, ...a) {                               // element by element over lists and points
  if (a.some(isL)) { const n = Math.min(...a.filter(isL).map((x) => x.length)); return Array.from({ length: n }, (_, i) => lift(f, ...a.map((x) => isL(x) ? x[i] : x))); }
  if (a.some(isP)) return { pt: [0, 1].map((k) => f(...a.map((x) => isP(x) ? x.pt[k] : x))) };
  return f(...a);
}
const REL = { "=": (a, b) => Math.abs(a - b) < 1e-9 * Math.max(1, Math.abs(a)), "<": (a, b) => a < b, ">": (a, b) => a > b, "<=": (a, b) => a <= b + 1e-12, ">=": (a, b) => a >= b - 1e-12 };
function parse(tokens) {
  let i = 0, bars = 0; const vars = new Set(), calls = new Set();
  const peek = () => tokens[i], is = (v, t) => tokens[i] && tokens[i].v === v && (!t || tokens[i].t === t);
  const eat = (v) => { if (!is(v)) throw new Error(`"${v}" missing`); i++; };
  const group = () => { if (is("{", "brace")) { i++; const e = add(); eat("}"); return e; } const t = tokens[i]; if (t && t.t === "num") { i++; if (t.v > 9 && Number.isInteger(t.v)) { const d = String(t.v); tokens.splice(i, 0, { t: "num", v: +d.slice(1) }); return () => +d[0]; } return () => t.v; } return atom(); };
  function add() { let a = mul(); while (is("+") || is("-")) { const o = tokens[i++].v, l = a, r = mul(); a = o === "+" ? (e) => lift((x, y) => x + y, l(e), r(e)) : (e) => lift((x, y) => x - y, l(e), r(e)); } return a; }
  const starts = () => { const t = peek(); return t && (t.t === "num" || t.t === "id" || t.t === "name" || t.t === "cmd" || t.v === "(" || t.v === "[" || (t.v === "|" && !bars) || (t.v === "{" && t.t === "op")); };
  function mul() {
    let a = unary();
    for (;;) {
      if (is("*")) { i++; const l = a, r = unary(); a = (e) => lift((x, y) => x * y, l(e), r(e)); }
      else if (is("/")) { i++; const l = a, r = unary(), t = r.times; a = t ? (e) => e.fn?.[t[0]] ? lift((x, y) => x / y, l(e), r(e)) : lift((x, y, z) => x / y * z, l(e), need(e, t[0]), t[1](e)) : (e) => lift((x, y) => x / y, l(e), r(e)); }
      else if (is("{", "op")) { const c = braces(), l = a; a = (e) => c(e) === undefined ? NaN : l(e); }          // restriction y=x{x>0}
      else if (starts()) { const l = a, r = power(); a = (e) => lift((x, y) => x * y, l(e), r(e)); }
      else return a;
    }
  }
  function unary() { if (is("-")) { i++; const r = unary(); return (e) => lift((x) => -x, r(e)); } if (is("+")) { i++; return unary(); } return power(); }
  // a(x-h)^2 with a number a: the sign after the bracket belongs to the bracket only. f(x)^2 with a function f: to the whole call.
  const onto = (l, op) => { if (!l.times) return op(l); const [n, arg] = l.times, whole = op(l), inner = op(arg); return (e) => e.fn?.[n] ? whole(e) : lift((x, y) => x * y, need(e, n), inner(e)); };
  function power() {
    let a = post(atom());
    if (is("^")) { i++;
      if (is("{", "brace") && tokens[i + 1]?.v === "deg") { i += 2; eat("}"); return onto(a, (l) => (e) => lift((x) => x * Math.PI / 180, l(e))); }
      if (is("deg")) { i++; return onto(a, (l) => (e) => lift((x) => x * Math.PI / 180, l(e))); }
      const neg = is("-") && ++i, r = group(); a = post(onto(a, (l) => (e) => lift((x, y) => { const p = neg ? -y : y; if (x < 0 && !Number.isInteger(p)) { const q = [3, 5, 7, 9].find((d) => Math.abs(p * d - Math.round(p * d)) < 1e-9); if (q) { const n = Math.round(p * q); return (n % 2 ? -1 : 1) * Math.abs(x) ** p; } } return x ** p; }, l(e), r(e)))); }
    return a;
  }
  function post(a) {
    for (;;) {
      if (is("!")) { i++; a = onto(a, (l) => (e) => lift(fact, l(e))); }
      else if (is("deg")) { i++; a = onto(a, (l) => (e) => lift((x) => x * Math.PI / 180, l(e))); }
      else if (is("%")) { i++; if (tokens[i]?.t === "name" && tokens[i].v === "of" || tokens[i]?.v === "o" && tokens[i + 1]?.v === "f") { i += tokens[i].t === "name" ? 1 : 2; const l = a, r = unary(); return (e) => lift((x, y) => x / 100 * y, l(e), r(e)); } const l = a; a = (e) => lift((x) => x / 100, l(e)); }
      else if (is("[")) { i++; const s0 = i, l = a; let k = null, c = null; try { c = cond(); eat("]"); } catch { c = null; i = s0; try { k = add(); eat("]"); } catch { k = null; i = s0 - 1; k = atom(); } }
        a = (e) => { const L = l(e); if (c) { const v = c(e); return L.filter((_, j) => isL(v) ? v[j] : v); } const n = k(e); if (!isL(L)) { if (isL(n)) return lift((x, y) => x * y, L, n); throw new Error("not a list"); } return isL(n) ? n.map((x) => L[x - 1]) : L[n - 1] ?? NaN; }; }
      else return a;
    }
  }
  function args() { eat("("); const a = [add()]; while (is(",")) { i++; a.push(add()); } eat(")"); return a; }
  function cond() { const a = [add()], o = []; while (peek()?.t === "rel") { o.push(tokens[i++].v); a.push(add()); } if (!o.length) throw new Error("condition missing"); return (e) => { const v = a.map((f) => f(e)); return lift((...w) => o.every((r, k) => REL[r](w[k], w[k + 1])), ...v); }; }
  function braces() {                                  // {cond: value, cond: value, otherwise}
    i++; const parts = []; let other = null;
    for (;;) { const s0 = i; let c = null; try { c = cond(); } catch { i = s0; other = add(); }
      if (c) { let v = () => 1; if (is(":")) { i++; v = add(); } parts.push([c, v]); } if (is(",")) { i++; continue; } eat("}"); break; }
    return (e) => { const at = (k) => { if (k === parts.length) return other ? other(e) : undefined; const c = parts[k][0](e); if (!isL(c)) return c ? parts[k][1](e) : at(k + 1); return lift((q, u, w) => q ? u : w, c, parts[k][1](e), at(k + 1) ?? NaN); }; return at(0); };
  }
  function atom() {
    const t = tokens[i++]; if (!t) throw new Error("the line ends too early");
    if (t.t === "num") return () => t.v;
    if (t.t === "cmd" && t.v === "frac") { const a = group(), b = group(); return (e) => lift((x, y) => x / y, a(e), b(e)); }
    if (t.t === "cmd") {                               // sum_{n=1}^{10} body ("_" was dropped by the lexer only for letters)
      throw new Error("sums are not supported"); }
    if (t.t === "name") {
      const n = t.v;
      if (n === "sqrt") { let k = null; if (is("[")) { i++; k = add(); eat("]"); } const a = is("(") ? args()[0] : group(); return (e) => k ? lift((x, r) => x < 0 && r % 2 ? -((-x) ** (1 / r)) : x ** (1 / r), a(e), k(e)) : lift(Math.sqrt, a(e)); }
      if (n === "log") { let b = () => 10; if (is("_")) { i++; b = group(); } const a = is("(") ? args() : [unary()]; if (a[1]) b = a[1]; return (e) => lift((x, y) => Math.log(x) / Math.log(y), a[0](e), b(e)); }
      if (FN1[n]) { let p = null; if (is("^")) { i++; const neg = is("{", "brace") && tokens[i + 1]?.v === "-"; const q = neg ? (i += 2, add()) : group(); if (neg) eat("}"); p = [q, neg]; }
        const a = is("(") ? args()[0] : (() => { let x = power(); while (peek() && (peek().t === "num" || peek().t === "id" || peek().v === "frac")) { const l = x, r = power(); x = (e) => lift((u, v) => u * v, l(e), r(e)); } return x; })();
        const inv = { sin: Math.asin, cos: Math.acos, tan: Math.atan };
        if (p && p[1]) return (e) => lift(inv[n] ?? FN1[n], a(e)); return p ? (e) => lift((x, k) => FN1[n](x) ** k, a(e), p[0](e)) : (e) => lift(FN1[n], a(e)); }
      if (AGG[n]) { const a = args(); return (e) => { const v = a.length > 1 ? a.map((f) => f(e)) : a[0](e); if (!isL(v)) throw new Error(`${n} needs a list`); if (!v.length) return NaN; return AGG[n](v); }; }
      if (n === "polygon") { const a = args(); return (e) => { const v = a.flatMap((f) => f(e)); if (!v.every(isP)) throw new Error("a polygon needs points"); v.closed = true; return v; }; }
      if (n === "join") { const a = args(); return (e) => a.flatMap((f) => f(e)); }
      if (n === "quartile") { const a = args(); return (e) => { const L = a[0](e), q = a[1](e); return q === 0 ? Math.min(...L) : q === 1 ? half(L, 0) : q === 2 ? quant(L, .5) : q === 3 ? half(L, 1) : Math.max(...L); }; }
      if (n === "quantile") { const a = args(); return (e) => quant(a[0](e), a[1](e)); }
      if (n === "corr") { const a = args(); return (e) => { const x = a[0](e), y = a[1](e), mx = mean(x), my = mean(y); return sum(x.map((v, k) => (v - mx) * (y[k] - my))) / Math.sqrt(sum(x.map((v) => (v - mx) ** 2)) * sum(y.map((v) => (v - my) ** 2))); }; }
      if (FN2[n]) { const a = args(); return (e) => lift(FN2[n], ...a.map((f) => f(e))); }
      throw new Error(`"${n}" is not supported`);
    }
    if (t.t === "id") {
      if (is("(")) {                                   // f(4) when f is a function, else multiplication
        const s0 = i; let a = null; try { a = args(); } catch { i = s0; }
        if (a) { const tag = (f) => { if (a.length === 1) f.times = [t.v, a[0]]; return f; }; calls.add(t.v); if (t.v !== "x" && t.v !== "y") return tag((e) => { const f = e.fn?.[t.v]; if (f) return f(...a.map((g) => g(e))); if (a.length > 1) throw new Error(`${t.v} is not defined`); return lift((x, y) => x * y, need(e, t.v), a[0](e)); }); vars.add(t.v); return tag((e) => lift((x, y) => x * y, need(e, t.v), a[0](e))); }
      }
      vars.add(t.v); return (e) => need(e, t.v);
    }
    if (t.v === "(") { const a = [add()]; while (is(",")) { i++; a.push(add()); } eat(")"); if (a.length === 1) return a[0]; if (a.length > 2) throw new Error("a point has two coordinates"); return (e) => { const x = a[0](e), y = a[1](e); return isL(x) || isL(y) ? Array.from({ length: Math.min(...[x, y].filter(isL).map((v) => v.length)) }, (_, k) => ({ pt: [isL(x) ? x[k] : x, isL(y) ? y[k] : y] })) : { pt: [x, y] }; }; }
    if (t.v === "[") {
      if (is("]")) { i++; return () => []; } const a = [add()]; let to = null;
      while (is(",") || is("...")) { if (is("...")) { i++; if (is(",")) i++; to = add(); break; } i++; if (is("...")) continue; a.push(add()); } eat("]");
      return (e) => { const v = a.flatMap((f) => f(e)); if (!to) return v; const end = to(e), st = v.length > 1 ? v[1] - v[0] : 1; const r = []; for (let x = v[0]; st > 0 ? x <= end + 1e-9 : x >= end - 1e-9; x += st) { r.push(x); if (r.length > 5000) break; } return r; };
    }
    if (t.v === "|") { bars++; const keep = bars; const a = add(); eat("|"); bars = keep - 1; return (e) => lift(Math.abs, a(e)); }
    if (t.v === "{" && t.t === "op") { i--; const b = braces(); return (e) => b(e) ?? NaN; }
    if (t.v === "{") { const a = add(); eat("}"); return a; }
    throw new Error(`"${t.v}" is in the wrong place`);
  }
  const need = (e, n) => { if (n in e) return e[n]?.lazy ? e[n].lazy(e) : e[n]; if (n === "e") return Math.E; throw new Error(`${n} has no value`); };
  const sides = [add()], rels = []; while (peek()?.t === "rel") { rels.push(tokens[i++].v); sides.push(add()); }
  if (i < tokens.length) throw new Error(`"${tokens[i].v}" is in the wrong place`);
  return { sides, rels, vars, calls };
}

/* ---------- regression: least squares, Gauss-Newton with damping ---------- */
function fit(model, y, names, env) {
  const run = (p) => { const e = { ...env }; names.forEach((n, k) => { e[n] = p[k]; }); const v = model(e); return y.map((_, k) => (isL(v) ? v[k] : v)); };
  const err = (p) => { const v = run(p); const s = sum(v.map((x, k) => (x - y[k]) ** 2)); return Number.isFinite(s) ? s : Infinity; };
  let best = null;
  for (const st of [1, .5, 1.1, 2, -1, 10, .1]) {
    let p = names.map(() => st), E = err(p), lam = 1e-3;
    for (let it = 0; it < 300 && Number.isFinite(E); it++) {
      const v = run(p), r = v.map((x, k) => y[k] - x), J = names.map((_, j) => { const h = 1e-6 * Math.max(1, Math.abs(p[j])), q = [...p]; q[j] += h; return run(q).map((x, k) => (x - v[k]) / h); });
      const A = J.map((a) => J.map((b) => sum(a.map((x, k) => x * b[k])))), g = J.map((a) => sum(a.map((x, k) => x * r[k])));
      const M = A.map((row, a) => [...row.map((x, b) => a === b ? x * (1 + lam) + 1e-14 : x), g[a]]), n = names.length;
      for (let c = 0; c < n; c++) { let q = c; for (let k = c; k < n; k++) if (Math.abs(M[k][c]) > Math.abs(M[q][c])) q = k; [M[c], M[q]] = [M[q], M[c]]; for (let k = 0; k < n; k++) if (k !== c && M[c][c]) { const f = M[k][c] / M[c][c]; for (let z = c; z <= n; z++) M[k][z] -= f * M[c][z]; } }
      const d = M.map((row, k) => row[n] / row[k]), np = p.map((x, k) => x + (Number.isFinite(d[k]) ? d[k] : 0)), nE = err(np);
      if (nE < E) { const done = E - nE < 1e-14 * (1 + E); p = np; E = nE; lam /= 4; if (done) break; } else { lam *= 5; if (lam > 1e12) break; }
    }
    if (Number.isFinite(E) && (!best || E < best.E * (1 - 1e-9))) best = { p, E };
    if (best && best.E < 1e-12) break;
  }
  if (!best) throw new Error("no fit found");
  const my = mean(y), tot = sum(y.map((v) => (v - my) ** 2));
  return { p: best.p.map((v) => Math.abs(v) < 1e-9 ? 0 : v), r2: tot ? 1 - best.E / tot : 1 };
}

/* ---------- lines ---------- */
const show = (v) => isP(v) ? `(${v.pt.map(show).join(", ")})` : isL(v) ? (v.length > 12 ? `${v.length} values` : `[${v.map(show).join(", ")}]`) : typeof v !== "number" ? String(v) : !Number.isFinite(v) ? "undefined" : (+v.toPrecision(10) === Math.round(v) ? String(Math.round(v)) : String(+v.toPrecision(7))).replace("-", "−");
function analyze(expr) {
  const env = { fn: {} }, lines = expr.map((src) => { try { return { src, ...parse(lex(src)) }; } catch (e) { try { return { src, ...parse(lex(`[${src}]`)) }; } catch { return { src, error: e.message }; } } });
  const free = (l, extra = []) => [...l.vars].filter((v) => !(v in env) && v !== "e" && !extra.includes(v));
  const only = (toks) => toks.length === 1 && toks[0].t === "id" ? toks[0].v : null;
  const DEF = /^\s*((?:[a-wzA-Z]|[xy](?=_))(?:_\{?\w+\}?)?)\s*=/, extra = [];
  lines.forEach((l) => { const p = l.src.split(/,(?=\s*[a-zA-Z](?:_\{?\w+\}?)?\s*=)/); if (p.length > 1 && p.every((s) => DEF.test(s))) { p.forEach((s) => { try { extra.push({ src: s, ...parse(lex(s)) }); } catch { /* shown as text */ } }); delete l.error; l.kind = "text"; } });
  const named = new Set([...lines, ...extra].map((l) => DEF.exec(l.src)?.[1].replace(/[{}]/g, "")).filter(Boolean));
  let todo = [...extra, ...lines.filter((l) => !l.error && l.kind !== "text")];
  for (let pass = 0; pass < 8 && todo.length; pass++) {
    const later = [];
    for (const l of todo) {
      try {
        const cut = lex(l.src), k = cut.findIndex((t) => t.t === "rel"), left = k > 0 ? cut.slice(0, k) : [], name = only(left);
        const fdef = k > 0 && l.rels[0] === "=" && l.rels.length === 1 && left.length >= 4 && left[0].t === "id" && !/^[xy]$/.test(left[0].v) && left[1].v === "(" && left.at(-1).v === ")" && left.slice(2, -1).every((t, j) => j % 2 ? t.v === "," : t.t === "id") ? left : null;
        if (fdef) {
          const ps = fdef.slice(2, -1).filter((t) => t.t === "id").map((t) => t.v), body = l.sides[1], n = fdef[0].v;
          const waits = [...parse(cut.slice(k + 1)).vars].filter((v) => !ps.includes(v) && !(v in env) && v !== "e" && v !== n); if (waits.length) { later.push(l); l.wait = waits; continue; }
          env.fn[n] = (...a) => { const e = { ...env }; ps.forEach((p, j) => { e[p] = a[j]; }); return body(e); };
          Object.assign(l, { kind: ps.length === 1 ? "curve" : "function", f: ps.length === 1 ? (x) => env.fn[n](x) : null, label: n }); continue;
        }
        if (l.rels[0] === "~") {
          const early = [...l.vars].filter((v) => !(v in env) && named.has(v)); if (early.length) { later.push(l); l.wait = early; continue; }
          const rhs = parse(cut.slice(k + 1)), y = l.sides[0](env), ps = [...rhs.vars].filter((v) => !(v in env) && v !== "e"); if (!isL(y)) throw new Error("the left side of ~ must be a list");
          if (!ps.length) throw new Error("nothing to fit"); const r = fit(l.sides[1], y, ps, env); ps.forEach((n, j) => { env[n] = r.p[j]; });
          const xs = [...rhs.vars].find((v) => isL(env[v])); Object.assign(l, { kind: "fit", params: ps.map((n, j) => [n, r.p[j]]), r2: r.r2, f: xs ? (x) => l.sides[1]({ ...env, [xs]: x }) : null }); continue;
        }
        const undef = [...l.calls].filter((c) => !env.fn[c] && !(c in env) && !/^[xye]$/.test(c)); if (undef.length) { later.push(l); l.wait = undef; continue; }
        const un = free(l, ["x", "y"]), hasX = l.vars.has("x") || [...l.vars].some((v) => env[v]?.lazy), hasY = l.vars.has("y");
        if (name && l.rels[0] === "=" && l.rels.length === 1 && !/^[xy]$/.test(name)) {
          const deps = parse(cut.slice(k + 1)); if ([...deps.vars].some((v) => env[v]?.lazy)) deps.vars.add("x"); const w = [...deps.vars].filter((v) => !(v in env) && v !== "e");
          if (deps.vars.has(name) || w.some((v) => v === "x" || v === "y")) { if (w.every((v) => /^[xy]$/.test(v)) && !deps.vars.has("y") && !deps.vars.has(name)) { env[name] = { lazy: (e) => l.sides[1](e) }; Object.assign(l, { kind: "curve", f: (x) => l.sides[1]({ ...env, x }) }); continue; } throw new Error("solve for this letter first"); }
          if (w.length) { later.push(l); l.wait = w; continue; }
          env[name] = l.sides[1](env); Object.assign(l, { kind: "value", name, value: env[name] }); continue;
        }
        if (un.length === 1 && l.vars.size === 1 && !l.calls.size && l.rels.join() === "=" && !named.has(un[0])) { Object.assign(l, { kind: "vertical", eq: (x) => { const e = { ...env, [un[0]]: x }; return l.sides[0](e) - l.sides[1](e); } }); l.eq(1.234); continue; }
        if (un.length) { later.push(l); l.wait = un; continue; }
        if (!l.rels.length) {
          if (hasY) throw new Error("this needs an equals sign");
          if (hasX) { const v = l.sides[0]; const t = v({ ...env, x: 1.234 }); if (isP(t)) throw new Error("a point needs numbers"); Object.assign(l, { kind: "curve", f: (x) => v({ ...env, x }) }); continue; }
          const v = l.sides[0](env); Object.assign(l, isP(v) || (isL(v) && isP(v[0])) ? { kind: "points", closed: v.closed, pts: (isL(v) ? v : [v]).map((p) => p.pt) } : { kind: "value", value: v }); continue;
        }
        if (l.rels.length === 1 && l.rels[0] === "=") {
          if (!hasX && !hasY) { const a = l.sides[0](env), b = l.sides[1](env); Object.assign(l, { kind: "check", value: REL["="](a, b) }); continue; }
          const L = name, r = parse(cut.slice(k + 1)), one = only(cut.slice(k + 1)), q = parse(left);
          if (L === "y" && !r.vars.has("y")) { l.sides[1]({ ...env, x: 1.234 }); Object.assign(l, { kind: "curve", f: (x) => l.sides[1]({ ...env, x }) }); continue; }
          if (one === "y" && !q.vars.has("y")) { Object.assign(l, { kind: "curve", f: (x) => l.sides[0]({ ...env, x }) }); continue; }
          if (L === "x" && !r.vars.has("x")) { const g = (y) => l.sides[1]({ ...env, y }); g(1.234); Object.assign(l, r.vars.has("y") ? { kind: "sideways", g } : { kind: "vertical", at: [g(0)] }); continue; }
          if (!hasY) { Object.assign(l, { kind: "vertical", eq: (x) => { const e = { ...env, x }; return l.sides[0](e) - l.sides[1](e); } }); l.eq(1.234); continue; }
        }
        const F = l.sides.slice(1).map((s, j) => (x, y) => { const e = { ...env, x, y }; return l.sides[j](e) - s(e); }); F.forEach((f) => { if (typeof f(1.2, 3.4) !== "number") throw new Error("can't draw this"); });
        Object.assign(l, { kind: l.rels[0] === "=" ? "implicit" : "region", F, ops: l.rels });
      } catch (e) { l.error = e.message; }
    }
    if (later.length === todo.length) { later.forEach((l) => { l.error = `${l.wait.join(", ")} has no value`; }); break; }
    todo = later;
  }
  return { lines, env };
}
function describe(l) {
  if (l.error) return "";
  if (l.kind === "value") return typeof l.value === "number" || isP(l.value) || (isL(l.value) && !/\[/.test(l.src)) ? "= " + show(l.value) : "";
  if (l.kind === "check") return l.value ? "true" : "false";
  if (l.kind === "fit") return l.params.map(([n, v]) => `${n.replace("_", "")} = ${show(+v.toPrecision(6))}`).join(", ") + `, R² = ${show(+l.r2.toFixed(4))}`;
  return "";
}

/* ---------- numbers on curves ---------- */
function roots(f, a, b, n = 800) {
  const out = [], add = (x) => { if (!out.some((r) => Math.abs(r - x) < (b - a) * 1e-5)) out.push(Math.abs(x) < 1e-10 ? 0 : x); }; let x0 = a, y0 = f(a), p = null; const h = (b - a) / n;
  for (let k = 1; k <= n; k++) {
    const x1 = a + h * k, y1 = f(x1);
    if (y0 === 0) add(x0);
    else if (Number.isFinite(y0) && Number.isFinite(y1) && y0 * y1 < 0) { let l = x0, r = x1, fl = y0; for (let j = 0; j < 60; j++) { const m = (l + r) / 2, v = f(m); if (fl * v <= 0) r = m; else { l = m; fl = v; } } const m = (l + r) / 2; if (Math.abs(f(m)) < 1e-6 * (1 + Math.abs(y0) + Math.abs(y1))) add(m); }
    else if (p !== null && Math.abs(y0) < Math.abs(p) && Math.abs(y0) <= Math.abs(y1) && Number.isFinite(y1)) { let l = x0 - h, r = x1; for (let j = 0; j < 80; j++) { const u = l + (r - l) / 3, w = r - (r - l) / 3; Math.abs(f(u)) < Math.abs(f(w)) ? r = w : l = u; } const m = (l + r) / 2; if (Math.abs(f(m)) < 1e-9 * (1 + Math.abs(p))) add(m); }
    p = y0; x0 = x1; y0 = y1;
  }
  return out;
}
function extrema(f, a, b, n = 600) {
  const out = [], h = (b - a) / n;
  for (let k = 1; k < n; k++) { const x = a + h * k, p = f(x - h), c = f(x), q = f(x + h); if (![p, c, q].every(Number.isFinite)) continue; const s = c > p && c >= q ? -1 : c < p && c <= q ? 1 : 0; if (!s) continue;
    let l = x - h, r = x + h; for (let j = 0; j < 80; j++) { const u = l + (r - l) / 3, w = r - (r - l) / 3; s * f(u) < s * f(w) ? r = w : l = u; } const m = (l + r) / 2; if (Math.abs(f(m) - c) < 1 + Math.abs(c)) out.push(Math.round(m * 1e6) / 1e6); }
  return out;
}

/* ---------- drawing ---------- */
const INK = ["#0067c0", "#c42b1c", "#107c10", "#744da9", "#ca5010", "#038387"];
function mount(el, { expr, view }) {
  const { lines, env } = analyze(expr); lines.forEach((l, k) => { l.color = INK[k % INK.length]; });
  const xs = env.x_1, ys = env.y_1, table = isL(xs) && isL(ys) ? xs.map((x, k) => [x, ys[k]]) : null; if (table) lines.push({ kind: "points", pts: table, color: "#202020", hidden: true });
  const drawn = lines.filter((l) => !l.error && /curve|points|implicit|region|vertical|sideways|fit/.test(l.kind) && (l.kind !== "fit" || l.f)), res = { lines: lines.filter((l) => !l.hidden).map((l) => ({ ...l, result: describe(l) })), table, reset() {} };
  if (!drawn.length) return res;
  const pts = drawn.flatMap((l) => l.pts || []), cv = document.createElement("canvas"); cv.tabIndex = 0; cv.setAttribute("role", "img"); cv.setAttribute("aria-label", "Graph of " + expr.join("; ")); el.append(cv);
  let home = view, V;
  if (!home) { const X = pts.map((p) => p[0]), Y = pts.map((p) => p[1]); home = pts.length ? [Math.min(0, ...X), Math.max(1, ...X), Math.min(0, ...Y), Math.max(1, ...Y)].map((v, k, a) => v + (k % 2 ? 1 : -1) * .15 * (a[k | 1] - a[k & 2])) : null; }
  const g = cv.getContext("2d"); let W = 0, H = 0;
  const size = () => { const r = el.getBoundingClientRect(), d = devicePixelRatio || 1; W = Math.max(200, r.width); H = Math.max(200, r.height); cv.width = W * d; cv.height = H * d; g.setTransform(d, 0, 0, d, 0, 0); if (!V) V = home ? [...home] : fitView(10 * H / W); draw(); };
  const fitView = (h) => {                             // default view, taller when turning points or crossings lie outside
    const c = drawn.filter((l) => l.f), y = c.flatMap((l) => extrema(l.f, -10, 10).map(l.f)); for (let p = 0; p < c.length; p++) for (let q = p + 1; q < c.length; q++) roots((x) => c[p].f(x) - c[q].f(x), -10, 10).forEach((x) => y.push(c[p].f(x)));
    const far = Math.max(0, ...y.filter((v) => Number.isFinite(v) && Math.abs(v) < 1e6).map(Math.abs)); return far > h * .9 ? [-10, 10, -far * 1.25, far * 1.25] : [-10, 10, -h, h];
  };
  const X = (x) => (x - V[0]) / (V[1] - V[0]) * W, Y = (y) => (V[3] - y) / (V[3] - V[2]) * H, ix = (p) => V[0] + p / W * (V[1] - V[0]), iy = (p) => V[3] - p / H * (V[3] - V[2]);
  const step = (span, px) => { const r = span / (px / 70), e = 10 ** Math.floor(Math.log10(r)); return [1, 2, 5, 10].map((k) => k * e).find((s) => s >= r); };
  function marks() {                                   // points worth reading: crossings, else zeros and turning points
    const c = drawn.filter((l) => l.f), out = [], [a, b, lo, hi] = V, inside = (x, y) => x >= a && x <= b && y >= lo && y <= hi && out.push([x, y]);
    for (let p = 0; p < c.length; p++) for (let q = p + 1; q < c.length; q++) roots((x) => c[p].f(x) - c[q].f(x), a, b).forEach((x) => inside(x, c[p].f(x)));
    drawn.filter((l) => l.kind === "vertical").forEach((l) => (l.at || roots(l.eq, a, b)).forEach((x) => { const o = c.map((k) => k.f(x)); o.length ? o.forEach((y) => inside(x, y)) : inside(x, 0); }));
    const imp = drawn.filter((l) => l.kind === "implicit"); if (imp.length > 1 || (imp.length && c.length)) for (let p = 0; p < imp.length; p++) { const o = [...imp.slice(p + 1).map((l) => l.F[0]), ...c.map((l) => (x, y) => y - l.f(x))]; o.forEach((G) => cross(imp[p].F[0], G).forEach(([x, y]) => inside(x, y))); }
    if (!out.length && imp.length && !c.length) imp.slice(0, 2).forEach((l) => { const F = l.F[0], h = (V[1] - V[0]) * 1e-4; [(x, y) => (F(x + h, y) - F(x - h, y)) / 2 / h, (x, y) => (F(x, y + h) - F(x, y - h)) / 2 / h].forEach((G) => cross(F, G).forEach(([x, y]) => inside(+x.toPrecision(8), +y.toPrecision(8)))); });
    if (!out.length && c.length === 1) { roots(c[0].f, a, b).forEach((x) => inside(x, 0)); extrema(c[0].f, a, b).forEach((x) => inside(x, c[0].f(x))); const y0 = c[0].f(0); Number.isFinite(y0) && a <= 0 && b >= 0 && inside(0, y0); }
    return out.filter((p, k) => out.findIndex((q) => Math.hypot(X(q[0]) - X(p[0]), Y(q[1]) - Y(p[1])) < 4) === k).slice(0, 8);
  }
  function cross(F, G) {                               // Newton from a grid of starts
    const out = [], hx = (V[1] - V[0]) * 1e-6, hy = (V[3] - V[2]) * 1e-6;
    for (let p = 0; p < 12; p++) for (let q = 0; q < 12; q++) { let x = V[0] + (p + .5) / 12 * (V[1] - V[0]), y = V[2] + (q + .5) / 12 * (V[3] - V[2]), ok = false;
      for (let k = 0; k < 30; k++) { const f = F(x, y), h = G(x, y), a = (F(x + hx, y) - f) / hx, b = (F(x, y + hy) - f) / hy, c = (G(x + hx, y) - h) / hx, d = (G(x, y + hy) - h) / hy, D = a * d - b * c; if (!D || !Number.isFinite(D)) break; const dx = (f * d - b * h) / D, dy = (a * h - c * f) / D; x -= dx; y -= dy; if (Math.abs(dx) < Math.abs(hx) * 1e-3 && Math.abs(dy) < Math.abs(hy) * 1e-3) { ok = true; break; } }
      if (ok && !out.some((o) => Math.hypot(o[0] - x, o[1] - y) < 1e-4 * (V[1] - V[0]))) out.push([x, y]); }
    return out;
  }
  function draw() {
    g.clearRect(0, 0, W, H); g.fillStyle = "#fff"; g.fillRect(0, 0, W, H); g.font = '11px "Segoe UI",system-ui,sans-serif';
    const sx = step(V[1] - V[0], W), sy = step(V[3] - V[2], H), ax = Math.min(W - 1, Math.max(0, X(0))), ay = Math.min(H - 1, Math.max(0, Y(0)));
    g.lineWidth = 1; g.strokeStyle = "rgba(0,0,0,.08)"; g.beginPath(); for (let v = Math.ceil(V[0] / sx) * sx; v <= V[1]; v += sx) { g.moveTo(X(v), 0); g.lineTo(X(v), H); } for (let v = Math.ceil(V[2] / sy) * sy; v <= V[3]; v += sy) { g.moveTo(0, Y(v)); g.lineTo(W, Y(v)); } g.stroke();
    for (const l of drawn) if (l.kind === "region") { g.fillStyle = l.color + "26"; const s = 4; for (let p = 0; p < W; p += s) for (let q = 0; q < H; q += s) { const x = ix(p + s / 2), y = iy(q + s / 2); if (l.F.every((f, k) => { const v = f(x, y); return l.ops[k][0] === "<" ? v < 0 : v > 0; })) g.fillRect(p, q, s, s); } }
    g.strokeStyle = "rgba(0,0,0,.6)"; g.beginPath(); g.moveTo(ax, 0); g.lineTo(ax, H); g.moveTo(0, ay); g.lineTo(W, ay); g.stroke();
    g.fillStyle = "rgba(0,0,0,.62)"; const lab = (v) => (Math.abs(v) >= 1e5 ? v.toExponential(0) : +v.toPrecision(6)).toLocaleString("en-US").replace("-", "−");
    g.textAlign = "center"; g.textBaseline = ay > H - 18 ? "bottom" : "top"; for (let v = Math.ceil(V[0] / sx) * sx; v <= V[1]; v += sx) if (Math.abs(v) > sx / 2 && X(v) > 14 && X(v) < W - 14) g.fillText(lab(v), X(v), ay + (ay > H - 18 ? -4 : 4));
    g.textBaseline = "middle"; g.textAlign = ax < 34 ? "left" : "right"; for (let v = Math.ceil(V[2] / sy) * sy; v <= V[3]; v += sy) if (Math.abs(v) > sy / 2 && Y(v) > 8 && Y(v) < H - 8) g.fillText(lab(v), ax + (ax < 34 ? 5 : -5), Y(v));
    g.lineWidth = 2.4; g.lineJoin = "round";
    for (const l of drawn) {
      g.strokeStyle = g.fillStyle = l.color; g.setLineDash([]);
      if (l.f) { g.beginPath(); let up = false, last = 0; for (let p = 0; p <= W; p += .5) { const y = l.f(ix(p)), q = Y(y); if (!Number.isFinite(q) || (up && Math.abs(q - last) > H * 1.5 )) { up = false; if (!Number.isFinite(q)) continue; } const c = Math.max(-H, Math.min(2 * H, q)); up ? g.lineTo(p, c) : g.moveTo(p, c); up = true; last = q; } g.stroke(); }
      if (l.kind === "sideways") { g.beginPath(); let up = false; for (let q = 0; q <= H; q += .5) { const p = X(l.g(iy(q))); if (!Number.isFinite(p) || p < -W || p > 2 * W) { up = false; continue; } up ? g.lineTo(p, q) : g.moveTo(p, q); up = true; } g.stroke(); }
      if (l.kind === "vertical") { g.beginPath(); for (const x of l.at || roots(l.eq, V[0], V[1])) { g.moveTo(X(x), 0); g.lineTo(X(x), H); } g.stroke(); }
      if (l.F) l.F.forEach((f, n) => { if (l.ops[n].length === 1 && l.ops[n] !== "=") g.setLineDash([7, 5]); contour(f); g.setLineDash([]); });
      if (l.closed) { g.beginPath(); l.pts.forEach(([x, y], k) => k ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y))); g.closePath(); g.globalAlpha = .14; g.fill(); g.globalAlpha = 1; g.stroke(); }
      if (l.pts) for (const [x, y] of l.pts) { g.beginPath(); g.arc(X(x), Y(y), 4.5, 0, 7); g.fill(); }
    }
    g.font = '600 12px "Segoe UI",system-ui,sans-serif'; const few = pts.length <= 6 ? pts : [];
    for (const [x, y] of [...marks(), ...few]) { const p = X(x), q = Y(y), t = `(${show(+x.toPrecision(6))}, ${show(+y.toPrecision(6))})`, w = g.measureText(t).width + 12, a = Math.min(W - w - 4, Math.max(4, p + 8)), b = q < 34 ? q + 10 : q - 30; g.beginPath(); g.arc(p, q, 5, 0, 7); g.fillStyle = "#fff"; g.fill(); g.lineWidth = 2; g.strokeStyle = "#202020"; g.stroke(); g.fillStyle = "rgba(255,255,255,.94)"; g.strokeStyle = "rgba(0,0,0,.16)"; g.lineWidth = 1; g.beginPath(); g.roundRect(a, b, w, 21, 4); g.fill(); g.stroke(); g.fillStyle = "rgba(0,0,0,.894)"; g.textAlign = "left"; g.textBaseline = "middle"; g.fillText(t, a + 6, b + 11); }
  }
  function contour(f) {                                // marching squares
    const s = 5, nx = Math.ceil(W / s), ny = Math.ceil(H / s), v = new Float64Array((nx + 1) * (ny + 1)); for (let q = 0; q <= ny; q++) for (let p = 0; p <= nx; p++) v[q * (nx + 1) + p] = f(ix(p * s), iy(q * s));
    g.beginPath(); for (let q = 0; q < ny; q++) for (let p = 0; p < nx; p++) { const a = v[q * (nx + 1) + p], b = v[q * (nx + 1) + p + 1], c = v[(q + 1) * (nx + 1) + p + 1], d = v[(q + 1) * (nx + 1) + p], e = [], t = (m, n) => m / (m - n); if (![a, b, c, d].every(Number.isFinite)) continue;
      if ((a < 0) !== (b < 0)) e.push([p + t(a, b), q]); if ((b < 0) !== (c < 0)) e.push([p + 1, q + t(b, c)]); if ((c < 0) !== (d < 0)) e.push([p + t(d, c), q + 1]); if ((d < 0) !== (a < 0)) e.push([p, q + t(a, d)]);
      for (let k = 0; k + 1 < e.length; k += 2) { g.moveTo(e[k][0] * s, e[k][1] * s); g.lineTo(e[k + 1][0] * s, e[k + 1][1] * s); } } g.stroke();
  }
  /* pan and zoom */
  let raf = 0; const later = () => { raf ||= requestAnimationFrame(() => { raf = 0; draw(); }); }, hold = new Map();
  const zoom = (k, p = W / 2, q = H / 2) => { const x = ix(p), y = iy(q); V = [x + (V[0] - x) * k, x + (V[1] - x) * k, y + (V[2] - y) * k, y + (V[3] - y) * k]; later(); }, pan = (dx, dy) => { const a = dx / W * (V[1] - V[0]), b = dy / H * (V[3] - V[2]); V = [V[0] - a, V[1] - a, V[2] + b, V[3] + b]; later(); };
  cv.addEventListener("wheel", (e) => { if (!e.ctrlKey && document.activeElement !== cv) return; e.preventDefault(); zoom(e.deltaY > 0 ? 1.12 : 1 / 1.12, e.offsetX, e.offsetY); }, { passive: false });
  cv.addEventListener("pointerdown", (e) => { cv.setPointerCapture(e.pointerId); hold.set(e.pointerId, [e.offsetX, e.offsetY]); });
  cv.addEventListener("pointermove", (e) => { const o = hold.get(e.pointerId); if (!o) return; const n = [e.offsetX, e.offsetY]; if (hold.size === 1) pan(n[0] - o[0], n[1] - o[1]); else { const r = [...hold].find(([i]) => i !== e.pointerId)[1], d0 = Math.hypot(o[0] - r[0], o[1] - r[1]), d1 = Math.hypot(n[0] - r[0], n[1] - r[1]); if (d1 > 5) zoom(d0 / d1, r[0], r[1]); } hold.set(e.pointerId, n); });
  ["pointerup", "pointercancel"].forEach((t) => cv.addEventListener(t, (e) => hold.delete(e.pointerId)));
  cv.addEventListener("keydown", (e) => { const k = { ArrowLeft: () => pan(40, 0), ArrowRight: () => pan(-40, 0), ArrowUp: () => pan(0, 40), ArrowDown: () => pan(0, -40), "+": () => zoom(.8), "=": () => zoom(.8), "-": () => zoom(1.25), 0: () => res.reset() }[e.key]; if (k) { e.preventDefault(); e.stopPropagation(); k(); } });
  res.reset = () => { V = null; size(); }; res.zoom = zoom; new ResizeObserver(size).observe(el);
  return res;
}
globalThis.Graph = { analyze, describe, mount, roots, extrema };
})();
