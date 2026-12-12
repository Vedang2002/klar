/* Klar (site visit copilot). Four scenes walked in order: capture → fill → review → hand over. Plain JS, no build step.
   Every state has a URL (#/v/<visit>/<scene>/…), so a screen can be linked, reloaded and screenshotted. See docs/UI_BRIEF.md. */
"use strict";
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const svg = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const I = {
  mic: svg('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>'),
  cam: svg('<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>'),
  keys: svg('<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h.01M11 10h.01M15 10h.01M8 14h8"/>'),
  arrow: svg('<path d="M5 12h14M13 6l6 6-6 6"/>'), back: svg('<path d="M19 12H5M11 6l-6 6 6 6"/>'),
  pen: svg('<path d="M4 20l4-1 11-11-3-3L5 16z"/>'), doc: svg('<path d="M6 3h9l4 4v14H6z"/><path d="M9 12h6M9 16h4"/>'),
  down: svg('<path d="M12 4v12M6 11l6 6 6-6M5 20h14"/>'), mail: svg('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>'),
  play: svg('<path d="M8 5l11 7-11 7z"/>'), list: svg('<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>'),
};
const FLAG_ICONS = {
  asbestos: svg('<path d="M12 3 2.5 20h19zM12 9v4M12 17h.01"/>'),
  cabinet: svg('<rect x="5" y="3" width="14" height="18" rx="2"/><path d="m13 6-3 6h3l-2 5M16 11h.01"/>'),
  fuse: svg('<path d="M8 3v5m8-5v5M6 8h12v2a6 6 0 0 1-6 6v5M9 13h6"/>'),
  access: svg('<path d="M3 20h5v-5h5v-5h5V5h3M3 4v12"/>'),
  neighbours: svg('<path d="m2 11 5-5 5 5M4 10v8h6v-8m2 0 5-5 5 5m-8-1v9h6V9"/>'),
  existing: svg('<path d="m5 8-2 8h18l-2-8zM8 8 7 16m5-8v8m4-8 1 8M4 12h16M8 20h8M12 16v4"/>'),
  roof: svg('<path d="m2 12 10-8 10 8M5 10v10h14V10M10 12h4v4h-4z"/>'),
  hotwater: svg('<path d="M12 3s-6 7-6 11a6 6 0 0 0 12 0c0-4-6-11-6-11z"/>'),
  listed: svg('<path d="m3 8 9-5 9 5H3zm1 3h16M6 11v7m4-7v7m4-7v7m4-7v7M4 21h16M3 18h18"/>'),
  photos: I.cam, note: svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>'),
};
const ROLE = {consultant: "Consultant", homeowner: "Homeowner", household: "Household member", third_party: "Other person", media: "Recording"};
const STATUS = {conflict: "Conflict", needs_human: "Check this", missing: "Missing", filled: "Filled"};
const STEPS = [["photos", "Reading the photos"], ["speakers", "Working out who is speaking"], ["read", "Reading the conversation"],
               ["sort", "Sorting photos into their slots"], ["verify", "Checking every answer against its evidence"],
               ["cross", "Cross-checking photos and conversation"], ["flags", "Looking for risks"]];
const SIM = {photos: [0, 5.2], speakers: [0, .9], read: [.9, 4.4], sort: [5.2, 5.7], verify: [5.7, 7.9], cross: [7.9, 8.9], flags: [8.9, 10.2]}, END = 10.2;

let R = {scene: "home", q: {}}, V = null, LIST = [], EVAL = null, LAB = null, poll = 0, stale = false, uploading = 0, replay = null, flashId = null, fresh = false, lastKey = "";
let filling = null, fillingAt = 0, fillingTimer = 0, glossary = {}, flagKinds = [], openFlag = null;
let seenVisitProblem = "", retryProblem = null, loadFailed = false;
const skipped = new Set();
const wide = () => matchMedia("(min-width:861px)").matches;
const pad = n => String(n).padStart(2, "0");
const short = name => name.replace(/^[A-Z]{2,3}: /, "");
const plain = text => String(text || "").replace(/\b[A-Z]+\b/g, word => glossary[word] || word);
const segment = (name, blockShown = false) => {
  const match = String(name || "").match(/^([A-Z]{2,3}):\s*(.*)$/);
  return match && glossary[match[1]] ? (blockShown ? plain(match[2]) : `${plain(match[1])} · ${plain(match[2])}`) : plain(name);
};
const sentence = text => { const s = plain(text).toLocaleLowerCase(); return s.charAt(0).toLocaleUpperCase() + s.slice(1); };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + "s"}`;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const clock = t => `${Math.floor(t / 60)}:${pad(Math.floor(t % 60))}`;
const typing = () => { const a = document.activeElement; return !!a && $("#app").contains(a) && (a.tagName === "TEXTAREA" || a.tagName === "INPUT" || a.isContentEditable); };

async function api(path, opt = {}) {
  const init = opt.json !== undefined ? {method: opt.method || "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(opt.json)} : opt;
  let r;
  try { r = await fetch(path, init); }
  catch (cause) { const e = cause instanceof Error ? cause : new Error(String(cause)); e.network = true; e.request = true; throw e; }
  if (!r.ok) {
    const e = new Error((await r.json().catch(() => ({}))).detail || r.statusText || `HTTP ${r.status}`);
    e.status = r.status; e.request = true; throw e;
  }
  return r.json();
}
const health = api("/api/health").catch(e => { fail(e, NO_CONNECTION); return null; });
const errorText = err => String(err instanceof Error ? err.message : err || "");
const plainError = err => errorText(err).replace(/^(?:(?:[\w.$]*(?:Error|Exception)|BudgetExceeded):\s*)+/i, "").trim();
const NO_CONNECTION = {kind: "network", title: "No connection to the server", text: "The app could not reach its server. Check your internet connection. Nothing that was already saved is lost.", retry: true};
const GENERIC_FAILURE = {title: "That did not work", text: "Nothing was changed. Try again."};
const PAGE_FAILURE = {title: "Something went wrong", text: "The page hit an unexpected problem. Reload it; your visits are saved.", retry: true, action: "Reload"};
function problemInfo(err) {
  const raw = errorText(err), text = plainError(err), status = err && err.status;
  if (err && (err.network || (err.request && !navigator.onLine))) return NO_CONNECTION;
  if (/incorrect api key|invalid api key|authentication/i.test(raw))
    return {kind: "auth", title: "The API key was not accepted", text: "The OpenAI API key on this server is wrong or no longer valid. Replace OPENAI_API_KEY in the server's settings and restart it."};
  if (/no api key|OPENAI_API_KEY|ANTHROPIC_API_KEY|DRY_RUN/i.test(raw))
    return {kind: "key", title: "No API key", text: "This server has no OpenAI API key, so photos and conversations cannot be read. Add OPENAI_API_KEY in the server's settings and restart it."};
  if (status === 401 || /\b401\b/.test(raw))
    return {kind: "auth", title: "The API key was not accepted", text: "The OpenAI API key on this server is wrong or no longer valid. Replace OPENAI_API_KEY in the server's settings and restart it."};
  if (/HOURLY_USD_CAP|DAILY_USD_CAP|DAILY_TOKEN_CAP|last hour's spend|last 24 hours' spend|today's spend|today's token limit/i.test(raw))
    return {kind: "budget", title: "Spending limit reached", text};
  if (/timeout|timed out|connection|rate.?limit|overloaded|\b(?:429|502|503)\b/i.test(raw) || [429, 502, 503].includes(status))
    return {kind: "service", title: "The AI service did not answer", text: "Nothing was lost. Try again in a moment.", details: true, retry: true};
  return {kind: "other", title: "The checklist could not be completed", text: "Nothing was lost. Try again; if it keeps happening, the details below say why.", details: true, retry: true};
}
function problem(err, retry, fallback) {
  const classified = problemInfo(err), info = classified.kind === "other" && fallback ? fallback : classified;
  const box = $("#problem"), close = $('[data-act="problem-close"]'), again = $('[data-act="problem-retry"]');
  $("#problemTitle").textContent = info.title; $("#problemText").textContent = info.text;
  $("#problemDetails").hidden = ["key", "auth", "budget"].includes(info.kind) || !errorText(err); $("#problemDetails").open = false;
  $("#problemRaw").textContent = errorText(err);
  retryProblem = info.retry && typeof retry === "function" ? retry : null;
  again.textContent = info.action || "Try again"; $("#caption").hidden = true;
  again.hidden = !retryProblem; close.className = `btn ${retryProblem ? "ghost" : "volt"}`;
  if (!box.open) box.showModal();
  (retryProblem ? again : close).focus();
}
function fail(err, fallback = GENERIC_FAILURE, retry) {
  if (problemInfo(err).kind === "network" && (fallback !== NO_CONNECTION || !retry)) retry = () => R.vid ? load(true) : route();
  return problem(err, retry, fallback);
}
function restoreDialogFocus() {
  if ($("#problem").open) return;
  const dialog = [...document.querySelectorAll("dialog[open]")].filter(el => el.id !== "problem").at(-1);
  if (dialog && !dialog.contains(document.activeElement)) {
    const target = [...dialog.querySelectorAll("button, a[href], input, select, textarea")].find(el => !el.disabled && el.getClientRects().length);
    if (target) target.focus();
  }
}
async function readyForAI(show = true) {
  if ((await health)?.dry_run) { if (show) problem("No API key"); return false; }
  return true;
}
function visitProblem() {
  if (!V || V.stage === "running" || V.stage === "checking" || (!V.error && V.stage !== "error")) return;
  const id = V.id, run = V.stage === "error" ? V.run_id : (V.runs || []).at(-1), key = JSON.stringify([id, V.error || "", run]);
  if (key === seenVisitProblem) return;
  seenVisitProblem = key;
  problem(V.error || "", () => { if (V && V.id === id) return V.stage === "error" ? startFill() : checkPhotos(id); });
}
const purl = (pid, size = "thumb") => `/api/visits/${V.id}/photos/${pid}?size=${size}`;
const MAIL_SUBJECT = "A few open points after our visit";
function say(text, sub, err, undo, link) {
  const c = $("#caption"); c.innerHTML = esc(text) + (sub ? `<small>${esc(sub)}</small>` : "") + (undo ? `<button class="undo" data-act="undo">Undo</button>` : "")
    + (link ? `<a class="undo" target="_blank" rel="noopener" href="${esc(link.href)}">${esc(link.label)}</a>` : "");
  c.className = err ? "err" : ""; c.hidden = false;
  c.style.animation = "none"; void c.offsetWidth; c.style.animation = "";
  clearTimeout(say.t); say.t = setTimeout(() => c.hidden = true, undo || link ? 12000 : err ? 7000 : 5000);
}
const trail = [];  // the answers the user gave, newest last: "Back" returns to the last one
const stepBack = () => { let last; while ((last = trail.pop()) && last.v !== V.id); return last && whereIs(last.f); };
function ago(iso) {
  const d = new Date(iso), m = Math.round((Date.now() - d) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : d.toLocaleDateString("en-GB", {day: "numeric", month: "short"});
}

/* ---------- where we are ---------- */
function parse() {
  const [path, query = ""] = location.hash.replace(/^#\/?/, "").split("?");
  const p = path.split("/").filter(Boolean), q = Object.fromEntries(new URLSearchParams(query));
  if (p[0] === "v" && p[1]) return {vid: p[1], scene: p[2] || "auto", a: p[3], b: p[4], c: p[5], q};
  return {scene: p[0] === "proof" ? "proof" : "home", q};
}
function go(hash, replace) { if (replace || location.hash === hash) { history.replaceState(null, "", hash); route(); } else location.hash = hash; }
function clearFilling() { filling = null; fillingAt = 0; clearTimeout(fillingTimer); }
async function route() {
  const prev = R; R = parse(); replay = null;
  document.body.classList.toggle("nomotion", R.q.still !== undefined);
  if (R.q.all !== undefined) onlyLeft = false;  // ?all: the whole photo list, for a link or a screenshot
  if (R.vid !== prev.vid) { clearFilling(); V = null; seenVisitProblem = ""; loadFailed = false; openFlag = null; skipped.clear(); clearTimeout(poll); document.body.classList.remove("running"); }
  try {
    if (R.scene === "home") LIST = await api("/api/visits");  // opening the app: start a new visit, or pick one from the history
    if (R.vid) localStorage.setItem("svc.last", R.vid);
    if ($("#visits").open) $("#visits").close();
    if (R.scene === "proof") [EVAL, LAB] = await Promise.all([api("/api/eval"), api("/api/lab").catch(() => null)]);
    if (R.vid && !V) return await load(true);
  } catch (e) { fail(e, NO_CONNECTION, () => route()); }
  render();
  visitProblem();
}
async function load(force) {
  clearTimeout(poll);
  if (!R.vid) return;
  const vid = R.vid;
  try {
    const got = await api(`/api/visits/${vid}?since=${force || !V ? -1 : V.version}`);
    if (R.vid !== vid) return;
    loadFailed = false;
    const current = got.unchanged ? V : got, expired = filling === vid && Date.now() - fillingAt >= 30000;
    if (filling === vid && (expired || ["running", "done", "error"].includes(current?.stage))) clearFilling();
    if (!got.unchanged) { const was = V && V.stage; V = got; fresh = fresh || (was === "running" && V.stage === "done"); changed(); visitProblem(); }
    else if ((stale || expired) && !typing()) render();
  } catch (e) {
    if (R.vid !== vid) return;
    if (/no such visit/i.test(e.message)) return go("#/");
    if (!loadFailed) { loadFailed = true; fail(e, NO_CONNECTION, () => load(true)); }
  }
  poll = setTimeout(load, filling === vid || V && (V.stage === "running" || V.stage === "checking") ? 500 : 2500);
}
function changed() {
  document.body.classList.toggle("running", V.stage === "running" || V.stage === "checking");
  if (scene() === "fill" && $(".fill")) { steps(); return paintFill(); }  // update in place: the animation keeps running
  if (typing()) { stale = true; return; }                                // never pull the page from under someone writing
  render();
}
const filled = () => !!V && !!V.ran;  // the whole checklist has been filled at least once
function scene() {
  if (!R.vid) return R.scene;
  if (!V) return "loading";
  let s = R.scene === "auto" ? (V.stage === "running" ? "fill" : filled() ? "review" : "capture") : R.scene;
  if ((s === "review" || s === "handover") && !filled()) s = V.stage === "running" ? "fill" : "capture";
  if (s === "fill" && !filled() && V.stage !== "running" && V.stage !== "error" && filling !== V.id) s = "capture";
  return SCENES[s] ? s : "capture";
}

/* ---------- the visit, as the screens need it ---------- */
const item = f => V.items[f.id] || {status: "missing", value: null, display: "", evidence: [], note: ""};
const hid = f => (V.hidden || []).includes(f.id);
const attention = f => { const it = item(f); return it.status === "conflict" ? 0 : it.status === "needs_human" ? 1 : it.status === "missing" && f.required ? 2 : -1; };
const stillOpen = () => V.fields.filter(f => f.fillable && !hid(f) && attention(f) >= 0).sort((a, b) => attention(a) - attention(b));
const needs = () => stillOpen().filter(f => !skipped.has(f.id));
function sections() {
  const out = [];
  for (const f of V.fields) {
    if (hid(f)) continue;
    let s = out[out.length - 1];
    if (!s || s.key !== f.group) out.push(s = {key: f.group, block: f.block, name: f.segment, all: [], fields: []});
    s.all.push(f); if (f.fillable) s.fields.push(f);
  }
  return out.filter(s => s.fields.length);
}
const whereIs = id => { const secs = sections(), i = secs.findIndex(s => s.fields.some(f => f.id === id)); return i < 0 ? null : `#/v/${V.id}/review/s/${i}/${id}`; };
function slotOf(pid) {
  for (const f of V.fields) for (const s of f.slots || []) if (((item(f).value || {})[s.id] || []).includes(pid)) return s.title;
  return null;
}

/* ---------- frame ---------- */
function steps() {
  const el = $("#steps");
  if (!R.vid || !V) { el.innerHTML = ""; return; }
  const ok = filled(), sc = scene(), n = ok ? needs().length : 0;
  const defs = [["capture", "Capture", true], ["fill", "Fill", ok || V.stage === "running"], ["review", "Review", ok], ["handover", "Hand over", ok]];
  const current = defs.findIndex(([k]) => k === sc);
  el.innerHTML = defs.map(([k, l, can], i) => `${i ? '<i class="sep"></i>' : ""}<a class="step ${sc === k ? "on" : can ? "can" : ""} ${i < current ? "done" : ""}" ${can ? `href="#/v/${V.id}/${k}"` : 'aria-disabled="true"'}${sc === k ? ' aria-current="step"' : ""}>
    <b>${pad(i + 1)}</b><i class="step-tick" aria-hidden="true">✓</i><span>${l}</span>${k === "review" && n && sc !== k && sc !== "handover" ? `<i class="n">${n}</i>` : ""}</a>`).join("");
}
function render() {
  stale = false;
  const sc = scene(), app = $("#app"), keep = {};
  if (R.vid && V && R.scene !== sc) { R.scene = sc; history.replaceState(null, "", `#/v/${V.id}/${sc}`); }
  if (sc === "review" && R.a !== "needs" && R.a !== "s") { R.a = needs().length ? "needs" : "s"; R.b = "0"; history.replaceState(null, "", `#/v/${V.id}/review/${R.a}/0`); }
  const key = [sc, R.vid, R.a, R.b].join("/"), same = key === lastKey, sameScene = lastKey.split("/")[0] === sc;
  app.querySelectorAll("[data-keep]").forEach(e => keep[e.dataset.keep] = e.scrollTop);
  document.body.dataset.scene = sc; document.body.classList.toggle("has-visit", !!R.vid && !!V); lastKey = key;
  steps();
  $(".toplink.tl-proof").classList.toggle("on", sc === "proof");
  $("#vswName").textContent = R.vid && V ? V.name : "Your visits";
  app.innerHTML = SCENES[sc]();
  if (sameScene) app.firstElementChild.style.animation = "none";
  app.querySelectorAll("[data-keep]").forEach(e => { if (same || e.dataset.keep === "rail") e.scrollTop = keep[e.dataset.keep] || 0; });
  if (same) {}
  else if (wide()) app.scrollTop = 0; else scrollTo(0, 0);
  $("#dock").hidden = !["capture", "review"].includes(sc);
  if (AFTER[sc]) AFTER[sc](same);
  if (R.q.photo && V) { const id = V.photo_order.find(i => V.photos[i].alias === R.q.photo); delete R.q.photo; if (id) showPhoto(id); }
}
const SCENES = {loading: () => ""}, AFTER = {};

/* ---------- home ---------- */
SCENES.home = () => `<section class="scene home0"><div>
    <p class="eyebrow">${LIST.length ? "New site visit" : "No visits yet"}</p>
    <h1>${LIST.length ? "Start a new visit." : "Start your first visit."}</h1>
    <div class="cta-row"><button class="btn volt big" data-act="new">Start a visit ${I.arrow}</button><button class="link" data-act="new-with">Use a different checklist</button></div>
    ${LIST.length ? `<details class="plg history" ${localStorage.getItem("svc.hist") === "1" ? "open" : ""}><summary><span class="chev"></span><span>Earlier visits</span><span class="mono">${LIST.length}</span></summary>${visitRows()}</details>` : ""}
  </div></section>`;
document.addEventListener("toggle", e => { if (e.target.matches && e.target.matches("details.history")) localStorage.setItem("svc.hist", e.target.open ? "1" : ""); }, true);  // the history stays folded or open as you left it
function visitRows() {  // filled visits first, empty ones at the end
  const rank = v => v.counts && v.counts.filled != null ? 0 : 1;
  const rows = [...LIST].sort((a, b) => rank(a) - rank(b)).map(v => {
    const c = v.counts || {}, att = v.to_decide || 0;
    const meta = v.stage === "running" ? "Filling now" : c.filled != null ? `${c.filled} answered · ${att ? `<i>${att} to decide</i>` : "<b>nothing left to decide</b>"}` : `${plural(v.photos, "photo")} · not filled yet`;
    return `<a class="vp ${v.id === R.vid ? "on" : ""}" href="#/v/${v.id}"><span class="nm">${esc(v.name)}</span>
      <span class="mt">${meta} · ${ago(v.updated)}</span><button class="del" data-act="del" data-id="${v.id}" aria-label="Delete this visit">×</button></a>`;
  });
  if (!rows.length) return `<p class="none">No visits yet.</p>`;
  if (rows.length <= 4) return rows.join("");  // a short list stays whole; a long one keeps the first three and folds the rest
  return rows.slice(0, 3).join("") + `<details class="plg vmore"><summary><span class="chev"></span><span>More visits</span><span class="mono">${rows.length - 3}</span></summary>${rows.slice(3).join("")}</details>`;
}
async function openVisits() {
  try { LIST = await api("/api/visits"); } catch (e) { return fail(e, NO_CONNECTION, openVisits); }
  $("#visitList").innerHTML = visitRows();
  if (!$("#visits").open) $("#visits").showModal();
}

/* ---------- 01 capture ---------- */
const SERIOUS = /blur|dark|glare|reflect|expos/i, clean = s => String(s || "").replace(/<\/?mark>|\*\*/g, "").trim();
function shots() {  // every photo the checklist asks for, and what we have for it so far
  const out = [], an = id => V.photos[id].analysis || {};
  for (const f of V.fields) {
    if (f.type !== "Image" || hid(f)) continue;
    const it = item(f);
    for (const s of f.slots) {
      const ids = (it.value || {})[s.id] || [];
      const weak = ids.filter(id => an(id).usable === false || (an(id).issues || []).some(i => SERIOUS.test(i)));
      const odd = ids.filter(id => (V.pins || {})[id] && an(id).subject && !(an(id).slots || []).some(x => x.slot === s.id));
      const state = it.na ? "na" : !ids.length ? (s.required ? "need" : "optional") : weak.length === ids.length ? "retake" : odd.length ? "check" : "ok";
      const why = state === "retake" ? `${V.photos[weak[0]].alias}: ${(an(weak[0]).issues || []).find(i => SERIOUS.test(i)) || "hard to use"}. Take it again.`
        : state === "check" ? `Is this the right photo? It looks like: ${an(odd[0]).subject}.` : state === "na" ? "Marked not applicable." : "";
      out.push({f, s, ids, state, why, hint: clean(f.description) || clean(s.description)});
    }
  }
  return out;
}
const rm = (sid, what, label) => `<button class="rm" data-act="rm-src" data-id="${sid}" aria-label="Remove ${what}" title="Remove ${what}">${label || "×"}</button>`;
function armed(t, label) {  // destructive buttons ask twice: the first tap arms them for a few seconds
  if (t.dataset.armed) return true;
  t.dataset.armed = "1"; t.dataset.was = t.innerHTML; t.classList.add("armed"); t.textContent = label;
  setTimeout(() => { if (t.isConnected) { delete t.dataset.armed; t.classList.remove("armed"); t.innerHTML = t.dataset.was; } }, 3500);
  return false;
}
async function removed(r, what) {
  await load(true); render();
  say(`${what} removed`, r.checklist === "updating" ? "The checklist is being worked out again without it." : r.checklist === "empty" ? "Nothing is left in this visit." : "");
}
let covered = null, lit = {}, onlyLeft = true;  // the photo list shows what is still to take, or everything
let hintFor = null;  // the one row whose "how to take it" hint is open
const groupOpen = {};  // sections of the photo list the user folded or unfolded
const kept = new Set();  // sections shown with something to do: they stay listed and open after their last photo lands
SCENES.capture = () => {
  const talk = V.sources.filter(s => s.kind === "transcript"), notes = V.sources.filter(s => s.kind === "voice_note"), mails = V.sources.filter(s => s.kind === "message");
  const n = V.photo_order.length, list = shots(), must = list.filter(x => x.s.required && x.state !== "na"), have = must.filter(x => x.ids.length).length;
  const placed = new Set(list.flatMap(x => x.ids)), reading = V.photo_order.filter(id => !V.photos[id].analysis && !placed.has(id));
  const loose = V.photo_order.filter(id => V.photos[id].analysis && !placed.has(id));
  const news = V.photo_order.some(id => !V.photos[id].analysis) || V.sources.some(s => !s.read), busy = V.stage === "running";
  const mini = id => `<button class="mi" data-photo="${id}"><img loading="lazy" src="${purl(id)}" alt=""></button>`;
  const todo = list.filter(x => ["need", "retake", "check"].includes(x.state)), showing = onlyLeft && todo.length ? todo : list;
  const line = x => `<div class="plr ${x.state}" id="s-${x.s.id}"><i class="m"></i>
      <button class="plt" data-act="hint" data-s="${x.s.id}"><b>${esc(x.s.title)}</b>${x.why ? `<small>${esc(x.why)}</small>` : hintFor === x.s.id && x.hint ? `<small>${esc(x.hint)}</small>` : ""}</button>
      ${x.ids.length ? `<span class="minis">${x.ids.slice(0, 3).map(mini).join("")}${x.ids.length > 3 ? `<span class="more">+${x.ids.length - 3}</span>` : ""}</span>` : x.state === "optional" ? `<span class="mono">optional</span>` : ""}
      <button class="cam" data-act="photos" data-slot="${x.s.id}" aria-label="Add a photo: ${esc(x.s.title)}">${I.cam}</button></div>`;
  const groups = [...new Set(list.filter(x => showing.includes(x) || kept.has(V.id + x.f.group)).map(x => x.f.group))];
  const rows = groups.map(g => {
    const mine = list.filter(y => y.f.group === g), req = mine.filter(y => y.s.required), busy = mine.some(y => ["need", "retake", "check"].includes(y.state));
    if (busy) kept.add(V.id + g);
    const open = groupOpen[V.id + g] ?? (busy || kept.has(V.id + g));  // sections with something to do start open, finished ones folded
    return `<details class="plg ${busy ? "" : "fine"}" ${open ? "open" : ""}><summary data-g="${g}"><span class="chev"></span><span class="gn">${esc(segment(mine[0].f.segment))}</span>
      <span class="mono">${req.length ? `${req.filter(y => y.ids.length).length}/${req.length}` : "optional"}</span></summary>${mine.map(line).join("")}</details>`;
  }).join("") || `<p class="hintline">This checklist asks for no photos.</p>`;
  const tray = (title, ids, extra, showCount = true) => ids.length || extra ? `<div class="tray"><p class="plh"><span>${title}</span>${showCount ? `<span class="mono">${ids.length + (extra || 0)}</span>` : ""}</p>
      <div class="pgrid">${ids.map(id => `<button class="pt ${V.photos[id].analysis ? "" : "up"}" data-photo="${id}"><img loading="lazy" src="${purl(id)}" alt=""></button>`).join("")}${Array.from({length: extra || 0}, () => `<div class="pt up"></div>`).join("")}</div></div>` : "";
  const talkHtml = talk.map(s => {
    const last = s.segments[s.segments.length - 1], who = new Set(s.segments.map(x => x.speaker)).size;
    return `<div class="nmrow"><p class="nm">${esc(s.name)}</p>${rm(s.id, "this conversation", "Remove")}</div><p class="mt">${s.segments.length} lines · ${Math.round((last.t || 0) / 60)} min · ${plural(who, "voice")}</p>
      <div class="peek">${s.segments.slice(0, 5).map(x => `<b>${esc(x.speaker)}</b> ${esc(x.text)}`).join("<br>")}</div>`;
  }).join("<br>");
  const cta = busy ? `<a class="btn volt big" href="#/v/${V.id}/fill">Watch it fill ${I.arrow}</a>`
    : filled() && !news ? `<a class="btn volt big" href="#/v/${V.id}/review">Go to the checklist ${I.arrow}</a>`
    : `<button class="btn volt big" data-act="fill" ${n || V.sources.length ? "" : "disabled"}>${filled() ? "Update the checklist" : "Fill the checklist"} ${I.arrow}</button>`;
  const left = must.length - have;
  return `<section class="scene capture">
    <div class="head">
      <h2 class="title" contenteditable="plaintext-only" spellcheck="false" data-name>${esc(V.name)}</h2>
      ${V.error && V.stage !== "running" ? `<p class="lede warn">${esc(problemInfo(V.error).title)}.</p>` : ""}
      ${!must.length || !left ? `<p class="lede">${must.length ? "Every photo the checklist needs is here." : "Add what you saw and heard."}</p>` : ""}
      <div class="act">${cta}</div>
      <nav class="capture-jumps" aria-label="Capture sections">
        <button data-act="jump" data-to="photos">Photos${must.length && !left ? " ✓" : ""}</button>
        <button data-act="jump" data-to="talk">Conversation${talk.length ? " ✓" : ""}</button>
        <button data-act="jump" data-to="notes">Notes${notes.length + mails.length ? " ✓" : ""}</button>
      </nav></div>
    <div class="lanes">
      <article class="lane photos" id="lane-photos" data-drop>
        <div class="lane-h"><h3>Photos</h3>${todo.length ? `<span class="seg"><button class="${onlyLeft ? "on" : ""}" data-act="left" data-v="1">To take ${todo.length}</button><button class="${onlyLeft ? "" : "on"}" data-act="left" data-v="">All ${list.length}</button></span>` : ""}</div>
        ${must.length ? `<div class="bar"><i style="width:${100 * have / must.length}%"></i></div>` : ""}
        <div class="addrow"><button class="btn ink" data-act="photos">${I.cam} Add photos</button><span>Any order. They are sorted for you.</span></div>
        ${tray(V.stage === "checking" || uploading ? "Being read" : "Waiting to be read", reading, uploading)}${tray("Not sorted yet · tap one to place it", loose, 0, false)}
        <div class="pl">${rows}</div>
      </article>
      <div class="side2">
        <article class="lane talk" id="lane-talk" data-drop>
          <div class="lane-h"><h3>Conversation</h3>${talk.length ? "" : '<span class="mono">optional</span>'}</div>
          ${talkHtml ? talkHtml + `<button class="link addmore" data-act="talk">Add another conversation</button>` : `<button class="add wide" data-act="talk"><span>${I.doc}Add the meeting transcript<br>(.json from Reonic)</span></button>`}
        </article>
        <article class="lane" id="lane-notes">
          <div class="lane-h"><h3>Notes and messages</h3><span class="mono">${notes.length + mails.length ? pad(notes.length + mails.length) : "optional"}</span></div>
          ${notes.map(s => `<div class="nt"><p>${esc(s.segments.map(x => x.text).join(" "))}</p>${rm(s.id, "this note")}</div>`).join("")}
          ${mails.map(s => `<div class="nt mail"><p><span class="mono">from the homeowner</span>${esc(s.segments.map(x => x.text).join(" ").slice(0, 220))}${s.segments.map(x => x.text).join(" ").length > 220 ? "…" : ""}</p>${rm(s.id, "this message")}</div>`).join("")}
          <p class="hintline">Tap the microphone and say what you noticed. <button class="link" data-act="type">Or type it.</button> <button class="link" data-act="mail">Paste a message from the homeowner.</button></p>
        </article>
      </div>
    </div>
  </section>`;
};
AFTER.capture = () => {  // a slot that just got its first photo lights up
  const now = new Set(shots().filter(x => x.ids.length).map(x => x.s.id));
  if (covered && covered.vid === V.id) for (const id of now) if (!covered.set.has(id)) lit[id] = Date.now() + 1500;
  for (const id in lit) { const el = lit[id] > Date.now() && document.getElementById("s-" + id); if (el) el.classList.add("flash"); else delete lit[id]; }
  covered = {vid: V.id, set: now};
};

/* ---------- 02 fill ---------- */
SCENES.fill = () => {
  const n = V.photo_order.length, cols = n <= 4 ? 2 : n <= 9 ? 3 : n <= 12 ? 4 : n <= 20 ? 5 : 6;
  return `<section class="scene fill">
    <div class="left"><h2 id="fh"></h2>
      <div id="ferr" class="ferr" hidden></div>
      <ol class="stl">${STEPS.map(([k, l]) => `<li class="st" data-k="${k}"><i></i><span>${l}</span><span class="d"></span></li>`).join("")}</ol>
      <div class="result">
        <div class="nums"><div><b data-n="filled">0</b><span>answered, each with proof</span></div><div class="hot"><b data-n="you">0</b><span>for you to decide</span></div><div><b data-n="open">0</b><span>not mentioned</span></div></div>
        <div class="cta-row" id="fcta"></div>
      </div></div>
    <div class="right"><div class="wall" style="--cols:${cols}">${V.photo_order.map(id => `<button class="ph" data-photo="${id}"><img src="${purl(id)}" alt=""><span class="warn" hidden></span>
      <span class="cap"><b></b><span></span></span></button>`).join("")}</div><div class="heard" id="fheard"></div></div>
  </section>`;
};
AFTER.fill = () => { if (R.q.replay !== undefined) startReplay(R.q.replay); else if (V.stage !== "running" && filling !== V.id) fresh = true; paintFill(); };
function startReplay(at) {
  replay = {t0: performance.now(), t: at ? +at : 0, fixed: !!at};
  const root = $(".fill"); if (root) { delete root.dataset.done; root.querySelectorAll(".ph").forEach(e => e.classList.remove("read", "scan")); }
  const tick = () => {
    if (!replay || replay.fixed || !$(".fill")) return;
    replay.t = (performance.now() - replay.t0) / 1000;
    if (replay.t > END + .25) { replay = null; fresh = true; }
    paintFill(); if (replay) requestAnimationFrame(tick);
  };
  if (!replay.fixed) requestAnimationFrame(tick);
}
function fillModel() {
  const order = V.photo_order, n = order.length, st = {}, read = new Set(), scan = new Set();
  let done = false, sorted = false;
  if (replay) {
    const t = replay.t, rank = order.map((_, i) => i).sort((a, b) => (a * 37 + 11) % 101 - (b * 37 + 11) % 101);
    for (const [k] of STEPS) st[k] = {status: t < SIM[k][0] ? "pending" : t < SIM[k][1] ? "running" : "done"};
    rank.forEach((i, pos) => { const at = .9 + (pos + 1) / n * 4.2; if (t >= at) read.add(order[i]); else if (t >= at - 1.1) scan.add(order[i]); });
    sorted = t >= SIM.sort[1]; done = t >= END;
  } else if (V.stage === "running" || filling === V.id) {
    for (const p of V.stage === "running" ? (V.progress || []) : []) st[p.key] = {status: p.status};
    const reading = (st.photos || {}).status === "running";
    for (const id of order) if (V.photos[id].analysis) read.add(id); else if (reading) scan.add(id);
    sorted = (st.sort || {}).status === "done";
  } else { done = V.stage !== "error" && filled(); sorted = true; for (const id of order) if (V.photos[id].analysis) read.add(id); }
  const facts = Object.fromEntries((filling === V.id && V.stage !== "running" ? [] : ((replay || done) && V.story ? V.story.steps : V.progress) || []).map(p => [p.key, p]));
  for (const [k] of STEPS) {
    const s = st[k] || (st[k] = {status: done ? "done" : "pending"}), f = facts[k];
    if (!replay && f && f.status === "error") s.status = "error";
    if (s.status === "done" && f) {
      const d = f.detail || "", m = k === "verify" ? d.match(/(\d+) dropped/) : k === "cross" ? d.match(/(\d+) dis/) : k === "flags" ? d.match(/(\d+) flag/) : null;
      const what = k === "photos" ? `${n} read` : k === "verify" && m ? `${m[1]} dropped` : k === "cross" && m ? plural(+m[1], "disagreement") : k === "flags" && m ? plural(+m[1], "flag") : "";
      s.note = [what, f.seconds != null ? `${f.seconds}s` : ""].filter(Boolean).join(" · ");
    }
  }
  const on = k => st[k].status === "running", secs = V.story ? Math.round(V.story.seconds) : null;
  const head = V.stage === "error" && !replay ? `The checklist could not be completed. <em>Try again.</em>`
    : done ? (secs ? `The checklist filled itself in <em>${secs} seconds.</em>` : `The checklist is <em>filled.</em>`)
    : on("photos") && (on("read") || on("speakers")) ? `Reading <em>${plural(n, "photo")}</em> and the conversation`
    : on("photos") ? `Reading <em>${plural(n, "photo")}</em>` : on("read") || on("speakers") ? `Reading <em>the conversation</em>`
    : on("sort") ? `Sorting photos into <em>their slots</em>` : on("verify") ? `Checking every answer against <em>its evidence</em>`
    : on("cross") ? `Cross-checking photos <em>against</em> what was said` : on("flags") ? `Looking for what the planner <em>must know</em>` : `Starting`;
  return {st, read, scan, done, sorted, head, known: st.speakers.status === "done"};
}
function paintFill() {
  const root = $(".fill"); if (!root) return;
  const m = fillModel();
  root.querySelectorAll(".st").forEach(li => { const s = m.st[li.dataset.k]; li.className = "st " + s.status; li.lastElementChild.textContent = s.note || ""; });
  root.querySelectorAll(".ph").forEach(el => {
    const id = el.dataset.photo, rd = m.read.has(id), a = V.photos[id].analysis;
    el.classList.toggle("read", rd); el.classList.toggle("scan", m.scan.has(id));
    if (!rd || !a) return;
    const slot = m.sorted ? slotOf(id) : null, cap = el.querySelector(".cap"), w = el.querySelector(".warn");
    cap.firstElementChild.textContent = a.subject;
    cap.lastElementChild.textContent = slot ? "→ " + slot : m.sorted ? "not placed" : ""; cap.lastElementChild.className = slot ? "" : "no";
    w.hidden = !(a.issues || []).length; w.textContent = (a.issues || [])[0] || ""; w.classList.toggle("bad", a.usable === false);
  });
  if (root.dataset.head !== m.head) { root.dataset.head = m.head; const h = $("#fh"); h.innerHTML = m.head; h.style.animation = "none"; void h.offsetWidth; h.style.animation = "enter .45s var(--ease) both"; }
  const talk = V.sources.find(s => s.kind === "transcript"), notes = V.sources.length - (talk ? 1 : 0);
  $("#fheard").className = "heard" + (m.known ? " known" : "");
  $("#fheard").innerHTML = [!V.photo_order.length ? `<span>No photos in this visit.</span>` : ""].join("");
  root.classList.toggle("done", m.done);
  if (m.done && !root.dataset.done) {
    root.dataset.done = "1";
    const c = V.counts || {}, vals = {filled: c.filled || 0, you: stillOpen().length, open: V.fields.filter(f => f.fillable && !hid(f) && item(f).status === "missing" && !f.required).length};
    root.querySelectorAll("[data-n]").forEach(b => count(b, vals[b.dataset.n], fresh));
    fresh = false;
    $("#fcta").innerHTML = `<a class="btn volt big" href="#/v/${V.id}/review">Start deciding ${I.arrow}</a>
      <button class="link" data-act="replay">Replay</button>`;
  }
  $("#ferr").hidden = !(V.stage === "error" && !replay);
  if (V.stage === "error" && !replay) $("#ferr").innerHTML = `<p>${esc(problemInfo(V.error).title)}.</p><button class="btn volt" data-act="fill">Try again ${I.arrow}</button>`;
  if (!m.done) delete root.dataset.done;
}
function count(el, to, animate) {
  if (!animate || R.q.still !== undefined) { el.textContent = to; return; }
  const t0 = performance.now(), step = now => { const p = Math.min(1, (now - t0) / 900); el.textContent = Math.round(to * (1 - Math.pow(1 - p, 3))); if (p < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}

/* ---------- 03 review ---------- */
SCENES.review = () => {
  const secs = sections(), queue = needs();
  let rail = `<p class="eyebrow">Needs you</p><a class="rl needs ${queue.length ? "" : "clear"} ${R.a === "needs" ? "on" : ""}" href="#/v/${V.id}/review/needs/0">
    <b>${wide() ? (queue.length ? pad(queue.length) : "✓") : queue.length}</b><span>${wide() ? (queue.length ? (queue.length === 1 ? "decision" : "decisions") + " to make" : "Nothing to decide") : "Decisions to make"}</span></a>`, block = null;
  const si = clamp(+R.b || 0, 0, secs.length - 1);
  secs.forEach((s, i) => {
    const b = s.block;
    if (b !== block) { block = b; rail += `<p class="eyebrow">${esc(plain(s.block))}</p>`; }
    const done = s.fields.filter(f => item(f).status === "filled").length, worst = Math.min(9, ...s.fields.map(attention).filter(a => a >= 0));
    rail += `<a class="rl ${R.a === "s" && i === si ? "on" : ""}" href="#/v/${V.id}/review/s/${i}"><b>${pad(i + 1)}</b><span>${esc(segment(s.name, true))}</span>
      <span class="c">${worst < (wide() ? 2 : 9) ? `<i class="dot ${worst === 1 ? "a" : ""}"></i>` : ""}${done}/${s.fields.length}</span></a>`;
  });
  rail = `<nav class="rail" data-keep="rail">${rail}</nav>`;
  const pos = R.a === "needs" ? (queue.length ? clamp(+R.b || 0, 0, queue.length - 1) + 1 : 0) : si + 1;
  const switchName = R.a === "needs" ? "Decisions to make" : segment(secs[si]?.name || "", true);
  const nav = wide() ? rail : `<div class="review-switch"><button class="section-switch" data-act="sections-open" aria-haspopup="dialog"><span>${esc(switchName)}</span><span class="section-position">${pos} / ${R.a === "needs" ? queue.length : secs.length}<i class="chev"></i></span></button></div>
    <dialog id="sections" aria-labelledby="sections-title"><div class="dlg"><div class="dlg-head"><h3 id="sections-title">Sections</h3><button class="x" data-act="sections-close" aria-label="Close sections">×</button></div>${rail}</div></dialog>`;
  if (R.a === "needs") return `<section class="scene review q">${nav}${queueView(queue, secs)}</section>`;
  const sec = secs[si], done = sec.fields.filter(f => item(f).status === "filled").length, att = sec.fields.filter(f => attention(f) >= 0).length;
  let sel = sec.fields.find(f => f.id === R.c);
  if (!sel && wide()) sel = sec.fields.find(f => attention(f) >= 0) || sec.fields[0];
  const sigs = sec.all.filter(f => f.type === "Signature").length;
  const rows = sec.all.map(f => f.type === "Title" ? (short(sec.name).toLowerCase() === f.title.toLowerCase() ? "" : `<p class="grp">${esc(sentence(f.title))}</p>`) : f.fillable ? row(f, sel, si) : "").join("");
  const prev = si > 0 ? `<a class="btn ghost" href="#/v/${V.id}/review/s/${si - 1}">${I.back} Previous</a>` : queue.length ? `<a class="btn ghost" href="#/v/${V.id}/review/needs/0">${I.back} Decisions</a>` : "<span></span>";
  const next = si < secs.length - 1 ? `<a class="btn volt" href="#/v/${V.id}/review/s/${si + 1}"><span>Next<span class="lg">: ${esc(segment(secs[si + 1].name))}</span></span> ${I.arrow}</a>` : `<a class="btn volt" href="#/v/${V.id}/handover">Hand over ${I.arrow}</a>`;
  return `<section class="scene review">${nav}
    <div class="mid" data-keep="mid"><p class="eyebrow">Section ${si + 1} of ${secs.length} · ${esc(plain(sec.block))}</p><h2>${esc(segment(sec.name, true))}</h2>
      <p class="sub"><span class="desktop-sub">${done} of ${sec.fields.length} answered${att ? ` · ${att} need you` : ""}</span><span class="phone-sub">${esc(plain(sec.block))} · ${done} of ${sec.fields.length} answered</span></p>${rows}
      ${sigs ? `<p class="sig">${I.pen}${plural(sigs, "signature field")} · signed in person</p>` : ""}<div class="pager">${prev}${next}</div></div>
    <aside class="panel ${R.c ? "open" : ""}" data-keep="panel" data-f="${sel ? sel.id : ""}">${sel ? detail(sel) : ""}</aside></section>`;
};
let lastShown = "";
AFTER.review = same => {
  const mid = $(".mid"), panel = $(".panel"), shown = R.a === "needs" ? (mid.dataset.f || "") : (panel && panel.dataset.f || "");
  if (!same || (R.a === "needs" && shown !== lastShown)) mid.classList.add("fresh");
  if (panel && shown !== lastShown) panel.classList.add("fresh");
  lastShown = shown;
  if (flashId) { const el = document.getElementById("r-" + flashId); flashId = null; if (el) { el.classList.add("flash"); el.scrollIntoView({block: "nearest"}); } }
};
function row(f, sel, si) {
  const it = item(f), ids = f.type === "Image" ? Object.values(it.value || {}).flat() : [];
  const an = it.na ? "Not applicable" : f.type === "Image" ? (ids.length ? `<span class="minis">${ids.slice(0, 5).map(id => `<img loading="lazy" src="${purl(id)}" alt="">`).join("")}${ids.length > 5 ? `<span class="more">+${ids.length - 5}</span>` : ""}</span>` : "") : esc(it.display);
  const hint = it.source === "human" ? "You" : it.status === "conflict" ? plural((it.alternatives || []).length, "answer") : it.status === "needs_human" ? "Check" : it.status === "missing" && an ? "A photo is missing" : "";
  return `<a class="row ${sel && sel.id === f.id ? "on" : ""}" id="r-${f.id}" href="#/v/${V.id}/review/s/${si}/${f.id}"><i class="m ${it.status} ${f.required ? "req" : ""} ${attention(f) >= 0 ? "attention" : ""}"></i><span class="qn">${esc(f.title)}</span>
    <span class="an ${an ? "" : f.required ? "req" : "no"}">${an || (f.required ? (f.type === "Image" ? "No photo yet" : "Missing") : "Not mentioned")}${hint ? `<small>${hint}</small>` : ""}</span></a>`;
}
function tagOf(it, f) {
  return f && f.type === "Image" && it.status === "filled" && it.source !== "human" ? `<span class="tag">placed by the copilot</span>` : it.source === "human" ? `<span class="tag you">set by you</span>` : it.status === "filled" ? `<span class="tag">Filled automatically · ${Math.round((it.confidence || 0) * 100)}% confidence</span>`
    : `<span class="tag ${it.status}">${STATUS[it.status].toLowerCase()}</span>`;
}
function detail(f) {
  const it = item(f), long = (it.display || "").length > 40;
  const ans = f.type === "Image" ? "" : `<p class="ans ${long ? "long" : ""} ${it.display ? "" : "no"}">${esc(it.display) || (f.required ? "No answer yet" : "Not mentioned")}</p>`;
  const why = it.note || (it.status === "missing" ? (f.type === "Image" ? "No photo of this was taken." : "Not covered in the conversation or the photos.") : "");
  return `<button class="close" data-act="close-panel" aria-label="Close">×</button><p class="eyebrow">${esc(segment(f.segment))}</p><h3>${esc(f.title)}</h3>
    ${ans}${tagOf(it, f)}${why ? `<p class="why">${esc(why)}</p>` : ""}${evidence(it, f)}${editor(f, it)}`;
}
function shot(e) {
  const p = V.photos[e.photo]; if (!p) return "";
  return `<button class="shot" data-photo="${e.photo}"><img loading="lazy" src="${purl(e.photo, "model")}" alt=""><span class="fc"><b>${esc(p.alias)}</b>${esc(e.note || (p.analysis || {}).subject || "")}${e.superseded ? " (overruled)" : ""}</span></button>`;
}
function excerpt(sid, evs) {
  const src = V.sources.find(s => s.id === sid); if (!src) return "";
  const by = new Map(src.segments.map(s => [s.i, s])), cited = new Map(evs.map(e => [e.segment, e])), show = new Set();
  for (const i of cited.keys()) for (const j of [i - 1, i, i + 1]) if (by.has(j)) show.add(j);
  let last = null, h = "";
  for (const i of [...show].sort((a, b) => a - b)) {
    const s = by.get(i), e = cited.get(i), role = ((src.roles || {})[s.speaker] || {}).role;
    if (last !== null && i > last + 1) h += `<div class="ln gap">⋯</div>`; last = i;
    const who = src.kind === "transcript" ? `${ROLE[role] || s.speaker}${s.t != null ? " · " + clock(s.t) : ""}` : src.kind === "voice_note" ? "Your note" : "Message";
    h += `<div class="ln ${e ? (e.superseded ? "old" : "cited") : ""}"><span class="w">${esc(who)}</span><q>${esc(s.text)}</q>${e && e.superseded ? `<span class="rp">replaced${e.note ? ": " + esc(e.note) : " later"}</span>` : ""}</div>`;
  }
  return `<div class="talkx">${h}</div>`;
}
function evidence(it, f) {
  const ev = it.evidence || [], said = ev.filter(e => e.source);
  let h = ev.filter(e => e.type === "human").map(e => `<div class="byyou">${esc(e.note)}${it.before && it.before.display ? `<small>The copilot had: ${esc(it.before.display)}</small>` : ""}</div>`).join("");
  if (f.type !== "Image") {
    const ph = [...new Map(ev.filter(e => e.type === "photo").map(e => [e.photo, e])).values()], yes = ph.filter(e => !e.superseded);
    h += yes.slice(0, 1).map(shot).join("") + (yes.length > 1 ? `<div class="shots2">${yes.slice(1, 5).map(shot).join("")}</div>` : "");
    var over = ph.filter(e => e.superseded);
  }
  for (const sid of new Set(said.map(e => e.source))) h += excerpt(sid, said.filter(e => e.source === sid));
  if (over && over.length) h += `<div class="shots2">${over.slice(0, 4).map(shot).join("")}</div>`;
  return h ? `<p class="sec">Where it comes from</p>${h}` : "";
}
function controls(f, it) {
  if (f.type === "Radio" || f.type === "Checkbox") {
    const on = f.type === "Radio" ? [it.value] : (it.value || []);
    return `<div class="opts">${f.options.map(o => `<button class="opt ${on.includes(o.id) ? "on" : ""}" data-act="set" data-f="${f.id}" data-v="${o.id}">${esc(o.text)}</button>`).join("")}</div>`;
  }
  if (f.type === "Freetext") return `<textarea rows="3" data-text="${f.id}" placeholder="Type the answer, or tap the microphone and say it">${esc(it.value || "")}</textarea>
    <div class="erow"><button class="btn ink sm" data-act="save" data-f="${f.id}">Save</button></div>`;
  return f.slots.map(s => { const ids = (it.value || {})[s.id] || [];
    return `<div class="slot"><p class="sn">${esc(s.title)}${s.required ? " <i>*</i>" : ""}</p><div class="thumbs">${ids.map(id => { const a = V.photos[id].analysis || {};
      return `<button class="th ${a.usable === false ? "bad" : ""}" data-photo="${id}"><img loading="lazy" src="${purl(id)}" alt=""><span class="al">${esc(V.photos[id].alias)}</span></button>`; }).join("")}
      <button class="add" data-act="photos" data-slot="${s.id}"><span>${I.cam}${ids.length ? "Add" : "Add a photo"}</span></button></div></div>`; }).join("");
}
function editor(f, it) {
  const more = it.source === "human" ? `<button class="link" data-act="reset" data-f="${f.id}">Give it back to the copilot</button>`
    : it.status !== "filled" ? `<button class="link" data-act="na" data-f="${f.id}">Not applicable</button>` : "";
  return `<p class="sec">${f.type === "Image" ? "Photos" : "Change it"}</p>${controls(f, it)}${more ? `<div class="erow">${more}</div>` : ""}`;
}
const backing = a => { const said = String(a.from).split(", ").filter(x => !x.startsWith("photo ")), n = (a.photos || []).length;
  return "says " + [n ? plural(n, "photo") : "", ...said].filter(Boolean).join(" and "); };
function queueView(queue, secs) {
  if (!queue.length) return `<div class="mid"><div class="clear"><span class="orb deco"><span class="core"></span></span><h2>Nothing left to decide.</h2>
    <p class="lede">${skipped.size ? `You skipped ${plural(skipped.size, "question")}. They stay open in the hand-over.` : "All answers are documented. Review the checklist or hand it over."}</p>
    <div class="cta-row"><a class="btn ghost" href="#/v/${V.id}/review/s/0">Walk through the checklist</a><a class="btn volt" href="#/v/${V.id}/handover">Hand over ${I.arrow}</a></div></div></div>`;
  const i = clamp(+R.b || 0, 0, queue.length - 1), f = queue[i], it = item(f), kind = attention(f);
  const lead = kind === 0 ? "The sources disagree. Choose the correct answer." : kind === 1 ? "Suggested answer. Please confirm." : f.type === "Image" ? (it.note || "No photo of this was taken.") : "Not covered during the visit.";
  let left;
  if (kind === 0) left = `<div class="alts">${(it.alternatives || []).map((a, j) => `<button class="alt" data-act="alt" data-f="${f.id}" data-i="${j}"><b>${esc(a.display)}</b><span class="use">use this →</span><span>${esc(backing(a))}</span><span class="tp">${(a.photos || []).slice(0, 4).map(id => `<img src="${purl(id)}" alt="">`).join("")}</span></button>`).join("")}</div>
      <p class="why">${esc(it.note)}</p><p class="sec">Or choose yourself</p>${controls(f, it)}`;
  else if (kind === 1) left = `<p class="ans ${(it.display || "").length > 40 ? "long" : ""}">${esc(it.display)}</p><p class="why">${esc(it.note)}</p>
      <div class="erow"><button class="btn volt" data-act="confirm" data-f="${f.id}">Confirm</button></div><p class="sec">Or change it</p>${controls(f, it)}`;
  else left = `${it.note && f.type !== "Image" ? `<p class="why" style="margin:0 0 16px">${esc(it.note)}</p>` : ""}${controls(f, it)}<div class="erow"><button class="link" data-act="na" data-f="${f.id}">Not applicable</button></div>`;
  const at = whereIs(f.id);
  return `<div class="mid" data-keep="mid" data-f="${f.id}">
    <div class="qhead"><p class="eyebrow">Decision ${i + 1} of ${queue.length}</p><span class="tag ${it.status}">${STATUS[it.status].toLowerCase()}</span>
      ${queue.length <= 16 ? `<span class="dots">${queue.map((_, j) => `<i class="${j === i ? "on" : ""}"></i>`).join("")}</span>` : ""}</div>
    <h2>${esc(f.title)}</h2><p class="sub">${lead} <a class="link" href="${at}">${esc(segment(f.segment))}</a></p>
    <div class="qgrid ${f.type === "Image" ? "one" : ""}"><div>${left}</div>${f.type === "Image" ? "" : `<div>${evidence(it, f) || `<p class="sec">Where it comes from</p><p class="why" style="margin:0">No evidence found.</p>`}</div>`}</div>
    <div class="pager">${i || trail.some(x => x.v === V.id) ? `<button class="btn ghost" data-act="back" data-i="${i}">${I.back} Back</button>` : "<span></span>"}
      <span class="mono">tap the microphone, say the answer, check it, send</span>
      <button class="btn ink" data-act="skip" data-f="${f.id}"><span>Skip<span class="lg">${i < queue.length - 1 ? " for now" : " and finish"}</span></span> ${I.arrow}</button></div></div>`;
}

/* ---------- 04 hand over ---------- */
const FLAG_NOTE = {id: "note", label: "Good to know", tint: "stone", words: [], why: ""};
function flagKind(flag) {
  if (!flagKinds.length) return FLAG_NOTE;
  if (flag.kind === "quality") return flagKinds.find(k => k.id === "photos") || FLAG_NOTE;
  const text = String(flag.text || "").toLowerCase();
  return flagKinds.find(k => (k.words || []).some(word => new RegExp("(^|[^a-z])" + word).test(text))) || flagKinds.find(k => k.id === "note") || FLAG_NOTE;
}
function flagCard(x) {
  const kind = flagKind(x), tint = ["clay", "ochre", "moss", "sky", "plum", "stone"].includes(kind.tint) ? kind.tint : "stone";
  const expanded = openFlag === x.i, field = (x.fields || []).find(id => whereIs(id));
  const photos = (x.photos || []).filter(id => V.photos[id]), quotes = x.quotes || [];
  const level = ["high", "medium", "low"].includes(x.level) ? x.level : "low";
  return `<article class="hflag ${expanded ? "open" : ""}" data-flag="${x.i}">
    <button class="hflag-toggle" data-act="flag-toggle" data-i="${x.i}" aria-expanded="${expanded}" aria-controls="flag-more-${x.i}">
      <span class="hflag-icon ${tint}" aria-hidden="true">${FLAG_ICONS[kind.id] || FLAG_ICONS.note}</span>
      <span class="hflag-copy"><span class="hflag-kind">${esc(kind.label)}</span><span class="hflag-text">${esc(x.text)}</span></span>
      <span class="hflag-level ${level}">${level[0].toUpperCase() + level.slice(1)}</span>
    </button>
    <div class="hflag-more" id="flag-more-${x.i}" ${expanded ? "" : "hidden"}>
      ${kind.why ? `<p class="hflag-why"><b>Why it matters</b>${esc(kind.why)}</p>` : ""}
      ${quotes.length ? `<div class="talkx">${quotes.map(q => `<div class="ln cited"><span class="w">${esc(ROLE[q.role] || q.speaker || "Said on site")}</span><q>“${esc(q.quote)}”</q></div>`).join("")}</div>` : ""}
      ${photos.length ? `<div class="hflag-photos">${photos.map(id => `<button class="hflag-photo" data-photo="${esc(id)}" aria-label="Open photo ${esc(V.photos[id].alias || "")}"><img loading="lazy" src="${purl(id)}" alt=""></button>`).join("")}</div>` : ""}
      ${field || photos.length ? `<button class="link hflag-evidence" data-act="flag" data-i="${x.i}">${field ? "Open in the checklist" : "See the evidence"} ${I.arrow}</button>` : ""}
    </div>
  </article>`;
}
SCENES.handover = () => {
  const c = V.counts || {}, total = (c.filled || 0) + (c.missing || 0) + (c.conflict || 0) + (c.needs_human || 0), op = stillOpen();
  const flags = (V.flags || []).map((x, i) => ({...x, i})).sort((a, b) => (a.level === "high" ? 0 : 1) - (b.level === "high" ? 0 : 1));
  const highs = flags.filter(x => x.level === "high").length, checks = flags.length - highs;
  const pct = n => `${(100 * (n || 0) / (total || 1)).toFixed(1)}%`;
  return `<section class="scene hand">
    <div class="head"><p class="eyebrow">${esc(V.name)}</p>
      <h2>${highs ? `What the planner <em>must know</em>.` : op.length ? `Almost there.` : `Ready for <em>the planner.</em>`}</h2>
      <div class="hand-stats">
        ${highs ? `<div class="hand-stat risk"><span>Risks</span><b>${highs}</b></div>` : ""}
        ${checks ? `<div class="hand-stat check"><span>To check</span><b>${checks}</b></div>` : ""}
        <div class="hand-stat answered"><span>Answered</span><b>${c.filled || 0} <small>of ${total}</small></b>
          <div class="bar"><i style="width:${pct(c.filled)}"></i><i class="c" style="width:${pct(c.conflict)}"></i><i class="a" style="width:${pct(c.needs_human)}"></i></div></div>
        ${op.length ? `<a class="hand-stat decisions" href="#/v/${V.id}/review/needs/0"><span>Open decisions ${I.arrow}</span><b>${op.length}</b></a>` : ""}
      </div>
    </div>
    <div>${flags.length ? `<div class="hflag-grid">${flags.map(flagCard).join("")}</div>` : `<p class="why">Nothing to flag from this visit.</p>`}</div>
    <div class="side">
      <div class="acts"><button class="btn volt" data-act="ask">${op.length ? "Ask the homeowner by email" : "Email the homeowner"} ${I.mail}</button>
        <button class="btn ghost" data-act="export">Download the filled checklist ${I.down}</button>
        <button class="btn ghost" data-act="trace">Processing log ${I.list}</button></div>
      <div class="trace" id="trace"></div>
    </div></section>`;
};

/* ---------- proof: our own test visits ---------- */
SCENES.proof = () => {
  const ev = EVAL || [], all = ev.flatMap(v => v.rows), ok = all.filter(r => r.result === "match").length;
  const lab = LAB || {}, sy = lab.synth, rx = lab.reonic, pct = x => x == null ? "–" : `${Math.round(x * 1000) / 10}%`;
  const caught = o => Object.values(o || {}).reduce((t, [a, n]) => [t[0] + a, t[1] + n], [0, 0]);
  const TRAP = (sy && sy.trap_names) || {};
  const labHtml = sy || rx ? `<div class="tv labv"><div class="pstats"><p class="big">${pct(sy && sy.accuracy)}<small> right</small></p>
      <p class="mono" style="margin-top:10px">${sy ? `${sy.n} generated visits · ${sy.invented} invented answers` : ""}</p>
      ${sy && sy.held_out && sy.held_out.n ? `<p class="mono">${pct(sy.held_out.accuracy)} on the ${sy.held_out.n} visits we never tuned on</p>` : ""}
      ${rx ? `<p class="mono">${pct(rx.accuracy)} on Reonic's ${rx.n} transcripts · ${rx.invented} invented</p>` : ""}
      ${sy ? `<p class="mono">${sy.seconds_avg}s · $${sy.usd_avg} per visit</p>` : ""}
      </div>
    <div><h3>Every field, scored against answers fixed in advance</h3><details class="pmore"><summary>How these tests were made</summary><p class="about">Generated visits: a house and its true checklist come first, then a 30-minute conversation and photos with planted traps. Reonic's three transcripts: answer keys we wrote line by line. A wrong guess counts against us more than an honest "still open".</p></details>
      ${sy ? `<details class="pmore"><summary>${caught(sy.by_trap)[0]} of ${caught(sy.by_trap)[1]} traps caught · per kind</summary><div class="tr h lab"><span>caught</span><span>planted trap</span></div>` + Object.entries(sy.by_trap || {}).sort((a, b) => (a[1][0] / a[1][1]) - (b[1][0] / b[1][1])).map(([k, [a, n]]) =>
        `<div class="tr lab"><span class="r ${a === n ? "match" : "missed"}">${a}/${n}</span><span>${esc(TRAP[k] || k.replace(/_/g, " "))}</span></div>`).join("")
        + `<p class="mono" style="margin-top:10px">scripts/lab_run.py</p></details>` : ""}</div></div>` : "";
  const weak = {};  // where it still fails: every wrong field of both test sets, grouped by checklist item
  [sy, rx].filter(Boolean).forEach(set => (set.misses || []).forEach(m => { const w = weak[m.title] = weak[m.title] || {n: 0, missed: 0, invented: 0, wrong: 0}; w.n++; w[m.outcome] = (w[m.outcome] || 0) + 1; }));
  const top = Object.entries(weak).sort((a, b) => b[1].n - a[1].n).slice(0, 4), runs = (sy ? sy.n : 0) + (rx ? rx.n : 0);
  const kind = w => [w.missed && `${w.missed} left open`, w.invented && `${w.invented} invented`, w.wrong && `${w.wrong} wrong`].filter(Boolean).join(" · ");
  const fails = top.length ? `<div class="pfail"><p class="eyebrow">Where it still fails</p>
      ${top.map(([t, w]) => `<div class="pf"><b>${w.n}×</b><span>${esc(t)}<small>${kind(w)}</small></span></div>`).join("")}
      <p class="mono" style="margin-top:8px">misses across all ${runs} test visits, most frequent first</p></div>` : "";
  const vis = sy && sy.visits ? sy.visits.slice().sort((a, b) => a.visit.localeCompare(b.visit)) : [];
  const avg = vis.length ? vis.reduce((t, v) => t + v.accuracy, 0) / vis.length : null;
  const chart = vis.length ? `<aside class="pchart"><p class="eyebrow">Accuracy per test visit · scale 80–100%</p>
      <div class="pbars" style="--n:${vis.length}">${vis.map(v => `<div class="pb ${v.held_out ? "held" : ""}" title="${esc(v.visit)}: ${pct(v.accuracy)} right${v.held_out ? ", never tuned on" : ""}"><i style="height:${Math.max(3, Math.min(100, Math.round((v.accuracy - 0.8) / 0.2 * 100)))}%"></i><span>${[1, 5, 10, 15, 20].includes(Number(v.visit.slice(-2))) ? esc(v.visit.slice(-2)) : ""}</span></div>`).join("")}</div>
      <p class="mono pkey"><b class="k held"></b>never tuned on · <b class="k"></b>tuned on · average ${pct(avg)}</p></aside>` : "";
  return `<section class="scene proof"><div class="pmain"><div class="head"><p class="eyebrow">How we know it works</p>
      <h2>${sy ? `${caught(sy.by_trap)[0]} of ${caught(sy.by_trap)[1]} planted traps caught <em>on ${sy.n} test visits.</em>` : ev.length ? `${ok} of ${all.length} expected results on <em>our own test visits.</em>` : `No test visits have been run yet.`}</h2>
      <p class="lede">Test visits with the right answers fixed in advance. Misses are shown, not hidden.</p></div>
    ${fails}${labHtml}
    ${ev.length && (sy || rx) ? `<p class="eyebrow" style="grid-column:1/-1;margin-top:28px">Scenario visits, written by hand</p>` : ""}${ev.map(v => { const bad = v.rows.filter(r => r.result !== "match"), t = v.tally;
      return `<details class="tv-fold"><summary><b>${esc(v.name)}</b><span class="r ${t.match === v.rows.length ? "match" : "missed"}">${t.match} / ${v.rows.length}</span></summary><div class="tv"><div><p class="big">${t.match}<small> / ${v.rows.length}</small></p><p class="mono" style="margin-top:10px">${v.seconds}s · ${Math.round(v.tokens / 1000)}k tokens · ${esc(v.model)}</p>
          <p class="mono">${t.wrong} wrong · ${t.missed} missed · ${t.invented} invented</p><a class="link" style="display:inline-block;margin-top:12px" href="#/v/${v.visit_id}/review">Open this visit</a></div>
        <div><details class="pmore"><summary>What this visit tests</summary><p class="about">${esc(v.about)}</p></details>
          <div class="tr h"><span>result</span><span>what we checked</span><span>expected</span><span>got</span></div>
          ${(bad.length ? bad : []).concat(v.rows.filter(r => r.result === "match").slice(0, bad.length ? 4 : 10)).map(r => `<div class="tr"><span class="r ${r.result}">${r.result}</span><span>${esc(r.title)}</span>
            <span>${esc(typeof r.expected === "string" ? r.expected : r.expected === null ? "left empty" : JSON.stringify(r.expected).replace(/[{}"\[\]]/g, " "))}</span><span>${esc(r.got || "left empty")}</span></div>`).join("")}
          <p class="mono" style="margin-top:10px">${bad.length ? `${bad.length} not matching, shown first · ` : ""}${v.rows.length} checks in total · scripts/evaluate.py</p></div></div></details>`; }).join("")}
  </div>${chart}
  </section>`;
};

/* ---------- photo, message, export ---------- */
function showPhoto(pid) {
  const p = V.photos[pid], a = p.analysis || {};
  const slots = V.fields.flatMap(f => (f.slots || []).map(s => ({id: s.id, name: `${segment(f.segment)} · ${s.title}`})));
  const now = slots.filter(s => V.fields.some(f => ((item(f).value || {})[s.id] || []).includes(pid))).map(s => s.id);
  const li = (title, xs) => xs && xs.length ? `<p class="sec">${title}</p><ul>${xs.map(x => `<li>${esc(typeof x === "string" ? x : `${x.text}${x.what ? ` · ${x.what}` : ""}`)}</li>`).join("")}</ul>` : "";
  $("#lightboxBody").innerHTML = `<div class="lb"><img src="${purl(pid, "keep")}" alt=""><div class="lbside">
    <p class="eyebrow">${esc(p.alias)}</p><h3>${esc(a.subject || "Not read yet")}</h3><p>${esc(a.shows || "")}</p>
    ${li("What it shows", a.observations)}${li("Readable", a.readable)}${li("Not visible", a.hidden)}${li("Photo quality", a.issues)}
    <p class="sec">Where it belongs</p><select id="move"><option value="auto">Let the copilot decide</option><option value="none" ${a.subject && !now.length ? "selected" : ""}>Nowhere</option>
      ${slots.map(s => `<option value="${s.id}" ${now[0] === s.id ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select>
    <div class="dlg-row"><button class="btn ghost danger" data-act="rm-photo" data-id="${pid}">Delete photo</button><span class="grow"></span><button class="btn ghost" data-act="close-photo">Close</button><button class="btn volt" data-act="move" data-id="${pid}">Save</button></div></div></div>`;
  $("#lightbox").showModal();
  if (document.activeElement) document.activeElement.blur();
  $("#lightbox").scrollTop = 0; $(".lbside").scrollTop = 0;
}
function homeownerPoints() {
  const op = stillOpen().filter(f => item(f).status === "missing"), ph = op.filter(f => f.type === "Image"), qs = op.filter(f => f.type !== "Image");
  const photos = ph.flatMap(f => f.slots.filter(s => s.required && !((item(f).value || {})[s.id] || []).length).map(s => `- ${s.title}${clean(f.description) ? ` (${clean(f.description).replace(/\.$/, "")})` : ""}`));
  const asks = qs.map(f => `- ${f.title}${f.options ? ` (${f.options.map(o => o.text).join(" / ")})` : ""}`);
  return {photos, asks};
}
function homeownerMessage({photos, asks} = homeownerPoints()) {
  if (!photos.length && !asks.length) return "Hello,\n\nthank you for your time during our visit. We have everything we need from you for now.\n\nKind regards";
  return [`Hello,`, ``, `thank you for your time during our visit. To finish the planning we still need a few things from you.`,
    ...(photos.length ? [``, `Could you send us a photo of:`, ...photos] : []), ...(asks.length ? [``, `And could you tell us:`, ...asks] : []),
    ``, `A reply to this message is enough. Thank you!`].join("\n");
}
function sentNote(text, links, err) {  // inside the dialog: anything shown behind an open dialog cannot be clicked
  const n = $("#msgSent"); n.className = err ? "sent err" : "sent";
  n.innerHTML = esc(text) + (links ? `<span class="weblinks">${links.map(([l, h]) => `<a class="btn ghost sm"${h.startsWith("mailto:") ? "" : ' target="_blank" rel="noopener"'} href="${esc(h)}">${esc(l)} ↗</a>`).join("")}</span>` : "");
  n.hidden = false;
}
function askLog() {
  const a = V.followups || [], last = a[a.length - 1];
  $("#msgLog").textContent = last ? `asked ${ago(last.at)} · ${last.channel === "copied" ? "copied" : last.channel === "email" ? "by email" : "shared"}${a.length > 1 ? ` · ${a.length} times` : ""}` : "";
}
function openTyped(mode, secureHint = false) {
  const t = $("#typed"); t.dataset.mode = mode; $("#typedText").value = "";
  $("#typedLabel").textContent = mode === "mail" ? "Paste an email or message from the homeowner" : mode === "note" ? "Type a note" : "Type a correction or a note";
  $("#typedMic").hidden = !secureHint;
  $("#typedText").rows = mode === "mail" ? 9 : 4; t.showModal();
}
function typedProblem(err) {
  const t = $("#typed"); if (!t.open) { t.returnValue = "cancel"; t.showModal(); }
  fail(err);
}
function exportJson() {  // the server writes it: options and photos by name, evidence per answer, flags
  const a = document.createElement("a"); a.href = `/api/visits/${V.id}/export`; a.download = ""; a.click();
}
async function showTrace() {
  const el = $("#trace"); if (el.innerHTML) { el.innerHTML = ""; return; }
  let runs; try { runs = await api(`/api/visits/${V.id}/trace`); } catch (e) { return fail(e); }
  el.innerHTML = runs.reverse().map(r => `<b>${esc(r.trigger)}</b>` + r.steps.filter(s => !["goal"].includes(s.kind)).map(s => { let d = {}; try { d = JSON.parse(s.payload); } catch (e) {}
    return `<div><span>${esc(s.kind)} · ${esc(s.name)}</span><span>${d.seconds != null ? d.seconds + "s" : ""}${d.input_tokens ? ` · ${((d.input_tokens + d.output_tokens) / 1000).toFixed(1)}k tokens` : ""}</span></div>`; }).join("")).join("");
}

/* ---------- doing things ---------- */
async function setItem(id, body) {
  try { await api(`/api/visits/${V.id}/items/${id}`, {method: "PUT", json: body}); trail.push({v: V.id, f: id}); } catch (e) { fail(e, GENERIC_FAILURE, () => setItem(id, body)); }
  await load(true); if (stale || !typing()) render();
}
async function startFill() {
  const id = V && V.id;
  if (!id || !await readyForAI() || R.vid !== id) return;
  try { await api(`/api/visits/${id}/run`, {method: "POST"}); }
  catch (e) { return fail(e, GENERIC_FAILURE, startFill); }
  if (R.vid !== id) return;
  filling = id; fillingAt = Date.now(); clearTimeout(fillingTimer);
  fillingTimer = setTimeout(() => { if (filling === id) { clearFilling(); if (R.vid === id) { if (typing()) stale = true; else render(); } } }, 30000);
  fresh = false; await load(true); if (R.vid === id) return go(`#/v/${id}/fill`);
}
async function checkPhotos(id) {
  if (!await readyForAI() || R.vid !== id) return;
  try { await api(`/api/visits/${id}/check`, {method: "POST"}); }
  catch (e) { return fail(e, GENERIC_FAILURE, () => checkPhotos(id)); }
  if (R.vid === id) await load(true);
}
async function upload(files, slot) {
  const imgs = [...files].filter(f => f.type.startsWith("image/"));
  if (!imgs.length) return;
  uploading += imgs.length; if (scene() === "capture") render();
  let i = 0, added = 0;
  const worker = async () => { while (i < imgs.length) { const f = imgs[i++];
    try { const p = await api(`/api/visits/${V.id}/photos?name=${encodeURIComponent(f.name)}`, {method: "POST", body: f});
          added++;
          if (slot) await api(`/api/visits/${V.id}/photos/${p.id}/slots`, {method: "PUT", json: {slots: [slot]}}); }
    catch (e) { fail(e, {title: "The photo could not be added", text: `"${f.name}" was not saved. It may not be an image, or it is too large. Choose another photo or try again.`}); }
    uploading--; await load(true); } };
  await Promise.all([worker(), worker(), worker()]);
  if (!added) { await load(true); return render(); }
  if (!await readyForAI(false)) {
    say("Photos added", "Add an API key to read them.");
    await load(true); return render();
  }
  const id = V.id, capture = scene() === "capture";
  try { await api(`/api/visits/${id}/${capture ? "check" : "run"}`, {method: "POST"});
    if (!capture) say(`Reading ${plural(imgs.length, "new photo")}`); }
  catch (e) { fail(e, GENERIC_FAILURE, () => capture ? checkPhotos(id) : startFill()); }
  await load(true); render();
}
async function addTalk(file) {
  const invalid = {title: "This file is not a conversation", text: `"${file.name}" could not be read. The conversation must be a transcript file in Reonic's format (.json).`};
  let d; try { d = JSON.parse(await file.text()); } catch (e) { return fail(e, invalid); }
  if (!Array.isArray(d.segments)) return fail(null, invalid);
  try { await api(`/api/visits/${V.id}/sources`, {json: {kind: "transcript", name: d.meetingName || file.name, segments: d.segments}}); }
  catch (e) { return fail(e); }
  await load(true); render();
}
function inView() {  // the field the user is looking at: the open decision, or the answer selected in a section
  if (scene() !== "review") return "";
  const el = R.a === "needs" ? $(".mid[data-f]") : $(".panel[data-f]");
  return (el && el.dataset.f) || "";
}
const sayTo = () => scene() === "capture" ? "?mode=note" : inView() ? `?field=${inView()}` : "";
async function heard(r) {
  await load(true);
  const first = (r.changed || [])[0], at = first && whereIs(first.field);
  for (const c of r.changed || []) trail.push({v: V.id, f: c.field});
  say(r.reply || "Got it", r.text, false, !!first || r.kept_as_note);
  if (at && scene() === "review" && R.a !== "needs") { flashId = first.field; go(at, true); } else render();  // in the queue: stay, the next decision comes up
}
async function newVisit(checklist, named) {
  try { const made = await api("/api/visits", {json: {name: "New visit", checklist: checklist || null, checklist_name: named || null}}); go(`#/v/${made.id}/capture`); }
  catch (e) { fail(e, {title: "The visit could not be started", text: "Nothing was created. Try again.", retry: true}, () => newVisit(checklist, named)); }
}
async function openChecklistPicker() {
  let list; try { list = await api("/api/checklists"); } catch (e) { return fail(e, NO_CONNECTION, openChecklistPicker); }
  $("#pickList").innerHTML = list.map(c => `<button class="ck" data-act="new" data-ck="${c.id}"><b>${esc(plain(c.name))}</b>
    <span>${plural(c.questions, "question")} · ${plural(c.photo_slots, "photo")}${c.name === c.blocks.join(" + ") ? "" : " · " + esc(plain(c.blocks.join(", ")))}</span></button>`).join("");
  return $("#pick").showModal();
}

document.addEventListener("click", async e => {
  if (e.target.closest("#visitList a.vp") && !e.target.closest("[data-act]")) seenVisitProblem = "";
  if (e.target.closest("#sections .rl")) $("#sections").close();
  const fold = e.target.closest("summary[data-g]");
  if (fold) { e.preventDefault(); groupOpen[V.id + fold.dataset.g] = !fold.parentElement.open; return render(); }
  const row = e.target.closest("a.row");
  if (row) { e.preventDefault(); return go(row.getAttribute("href"), true); }
  const ph = e.target.closest("[data-photo]");
  if (ph && !e.target.closest("[data-act]")) return showPhoto(ph.dataset.photo);
  const t = e.target.closest("[data-act]"); if (!t) return;
  const d = t.dataset, f = d.f && V.fields.find(x => x.id === d.f), it = f && item(f);
  switch (d.act) {
    case "new": $("#pick").close(); $("#visits").close(); return newVisit(null, d.ck);
    case "new-with": $("#visits").close(); return openChecklistPicker();
    case "upload-checklist": $("#pick").close(); return $("#pickChecklist").click();
    case "close-pick": return $("#pick").close();
    case "mail": return openTyped("mail");
    case "sections-open": return $("#sections").showModal();
    case "sections-close": return $("#sections").close();
    case "problem-close": retryProblem = null; $("#problem").close(); return restoreDialogFocus();
    case "problem-retry": { const retry = retryProblem; retryProblem = null; $("#problem").close(); restoreDialogFocus(); if (retry) return retry(); return; }
    case "jump": {
      const lane = $(`#lane-${d.to}`), page = $(".capture");
      if (!lane || !page) return;
      const target = scrollY + lane.getBoundingClientRect().top - $("#top").offsetHeight - 12;
      const room = document.documentElement.scrollHeight - innerHeight;
      if (target > room) page.style.paddingBottom = `${parseFloat(getComputedStyle(page).paddingBottom) + target - room}px`;
      return lane.scrollIntoView({behavior: "smooth", block: "start"});
    }
    case "left": onlyLeft = !!d.v; return render();
    case "hint": hintFor = hintFor === d.s ? null : d.s; return render();
    case "del": e.preventDefault(); if (confirm("Delete this visit and its photos?")) { try { await api(`/api/visits/${d.id}`, {method: "DELETE"}); } catch (x) { return fail(x); }
      if (d.id === R.vid) { localStorage.removeItem("svc.last"); go("#/"); } else if (R.scene === "home") route(); if ($("#visits").open) openVisits(); } return;
    case "photos": { const pick = $("#pickPhotos"); pick.dataset.slot = d.slot || "";
      if (d.slot && scene() === "capture" && !wide()) pick.setAttribute("capture", "environment"); else pick.removeAttribute("capture");  // on the phone: straight to the camera
      return pick.click(); }
    case "talk": return $("#pickTalk").click();
    case "type": return openTyped(scene() === "capture" ? "note" : "say");
    case "fill": return startFill();
    case "replay": return startReplay("");
    case "set": if (f.type === "Radio") return setItem(f.id, it.value === d.v && it.source === "human" ? {value: null} : {value: d.v});
      { const cur = new Set(it.value || []); cur.has(d.v) ? cur.delete(d.v) : cur.add(d.v); return setItem(f.id, {value: cur.size ? [...cur] : null}); }
    case "save": { const v = $(`[data-text="${f.id}"]`).value.trim(); document.activeElement.blur(); return setItem(f.id, {value: v || null}); }
    case "alt": return setItem(f.id, {value: it.alternatives[+d.i].value});
    case "confirm": return setItem(f.id, {value: it.value});
    case "na": return setItem(f.id, {na: true});
    case "reset": return setItem(f.id, {value: null});
    case "skip": skipped.add(f.id); return render();
    case "back": return go(stepBack() || (+d.i ? `#/v/${V.id}/review/needs/${+d.i - 1}` : `#/v/${V.id}/fill`));  // to your last answer, else one decision back
    case "undo": { $("#caption").hidden = true;
      try { const r = await api(`/api/visits/${V.id}/undo`, {method: "POST"}); trail.pop(); await load(true); render(); return say("Taken back", `"${r.said}" changed nothing.`); }
      catch (x) { return say("There is nothing to take back", "", true); } }
    case "visits": return openVisits();
    case "close-visits": return $("#visits").close();
    case "heard-no": $("#heard").hidden = true; return say("Discarded", "Nothing was changed.");
    case "heard-again": $("#heard").hidden = true; return startRec();
    case "close-panel": return go(`#/v/${V.id}/review/s/${R.b}`, true);
    case "flag-toggle": {
      openFlag = openFlag === +d.i ? null : +d.i;
      document.querySelectorAll(".hflag").forEach(card => {
        const active = +card.dataset.flag === openFlag;
        card.classList.toggle("open", active); $(".hflag-toggle", card).setAttribute("aria-expanded", String(active)); $(".hflag-more", card).hidden = !active;
      });
      return;
    }
    case "flag": { const x = V.flags[+d.i], field = (x.fields || []).find(id => whereIs(id));
      if (field) return go(whereIs(field)); if ((x.photos || [])[0]) return showPhoto(x.photos[0]); return; }
    case "ask": { const id = V.id; if (!await readyForAI() || R.vid !== id) return;
      const points = homeownerPoints(), empty = !points.photos.length && !points.asks.length, plain = homeownerMessage(points), box = $("#msgText");
      $("#msgSent").hidden = true; $("#msgEmpty").hidden = true;
      box.value = plain; $("#replyText").value = ""; $("#msgShare").hidden = !navigator.share; askLog(); $("#msg").showModal();
      $("#msgNote").textContent = "putting it in the homeowner's words…";
      try { const r = await api(`/api/visits/${V.id}/ask`);  // a better-worded draft, unless the user already started editing
        const draft = String(r.message || "").trim();
        if (draft && box.value === plain) box.value = r.message;
        $("#msgEmpty").hidden = !(empty && !draft);
        $("#msgNote").textContent = r.left_out && r.left_out.length ? `not asked, only you can tell: ${r.left_out.join(" · ")}` : ""; }
      catch (x) { $("#msgEmpty").hidden = !empty; $("#msgNote").textContent = ""; fail(x); }
      return; }
    case "send-msg": { const text = $("#msgText").value;
      try { if (d.ch === "copied") await navigator.clipboard.writeText(text);
            else if (d.ch === "shared") await navigator.share({text});
            else await navigator.clipboard.writeText(text).catch(() => {}); }  // email: copy, then the user picks where to write it; no tab opens by itself
      catch (x) { return fail(x); }
      try { await api(`/api/visits/${V.id}/followups`, {json: {text, channel: d.ch}}); } catch (x) { return fail(x); }
      await load(true); askLog();
      const su = encodeURIComponent(MAIL_SUBJECT), bo = encodeURIComponent(text);
      return sentNote(d.ch === "copied" ? "Copied. Paste it into your mail or messenger."
        : d.ch === "shared" ? "Handed to your phone. Nothing is sent until you send it there."
        : "Copied. Pick where to write it; the message is filled in, or paste it with Ctrl+V:",
        d.ch === "email" ? [["Mail app", "mailto:?subject=" + su + "&body=" + (bo.length > 1850 ? encodeURIComponent("(Paste the message here with Ctrl+V.)") : bo)],
                            ["Gmail", `https://mail.google.com/mail/?view=cm&fs=1&su=${su}&body=${bo}`],
                            ["Outlook", `https://outlook.live.com/mail/0/deeplink/compose?subject=${su}&body=${bo}`],
                            ["Outlook (work)", `https://outlook.office.com/mail/deeplink/compose?subject=${su}&body=${bo}`]] : null); }
    case "add-reply": { const text = $("#replyText").value.trim(); if (!text) return fail(null, {title: "Add a reply", text: "Paste their answer into the box first."});
      try { await api(`/api/visits/${V.id}/sources?run=true`, {json: {kind: "message", name: "Reply from the homeowner", text}}); }
      catch (x) { return fail(x); }
      $("#msg").close(); await load(true); say("Reply added", "Reading it now. The answers update here.");
      return render(); }
    case "export": return exportJson();
    case "trace": return showTrace();
    case "close-photo": return $("#lightbox").close();
    case "rm-src": { if (!armed(t, "Remove?")) return;
      const s = V.sources.find(x => x.id === d.id), what = !s ? "It" : s.kind === "transcript" ? "Conversation" : s.kind === "message" ? "Message" : "Note";
      try { await removed(await api(`/api/visits/${V.id}/sources/${d.id}`, {method: "DELETE"}), what); }
      catch (x) { fail(x, x.status === 409 ? {title: "Still reading", text: "Wait until the photos and notes have been read, then remove it."} : {title: "It could not be removed", text: "Nothing was changed. Try again."}); }
      return; }
    case "rm-photo": { if (!armed(t, "Tap again to delete this photo")) return;
      try { const result = await api(`/api/visits/${V.id}/photos/${d.id}`, {method: "DELETE"}); $("#lightbox").close(); await removed(result, "Photo"); }
      catch (x) { fail(x, x.status === 409 ? {title: "Still reading", text: "Wait until the photos and notes have been read, then remove it."} : {title: "It could not be removed", text: "Nothing was changed. Try again."}); }
      return; }
    case "move": { const v = $("#move").value;
      try { await api(`/api/visits/${V.id}/photos/${d.id}/slots`, {method: "PUT", json: {slots: v === "auto" ? null : v === "none" ? [] : [v]}}); }
      catch (x) { return fail(x); }
      $("#lightbox").close(); await load(true); return render(); }
  }
});
$("#pickPhotos").onchange = e => { upload(e.target.files, e.target.dataset.slot); e.target.value = ""; };
$("#pickTalk").onchange = e => { if (e.target.files[0]) addTalk(e.target.files[0]); e.target.value = ""; };
$("#pickChecklist").onchange = async e => { const file = e.target.files[0]; e.target.value = ""; if (!file) return;
  try { const d = JSON.parse(await file.text()); if (!Array.isArray(d.blocks)) throw new Error("no blocks"); newVisit(d); }
  catch (x) { fail(x, {title: "This file is not a checklist", text: `"${file.name}" is not a checklist in Reonic's format.`}); } };
$("#typed").onclose = async e => { const text = $("#typedText").value.trim(); if (e.target.returnValue !== "go" || !text) return;
  if (e.target.dataset.mode === "mail") {
    try { await api(`/api/visits/${V.id}/sources?run=${filled()}`, {json: {kind: "message", name: "Message from the homeowner", text}}); say("Message added", filled() ? "Reading it now" : "It is read when the checklist is filled"); }
    catch (x) { typedProblem(x); }
    await load(true); return render();
  }
  try { heard(await api(`/api/visits/${V.id}/say${sayTo()}`, {json: {text}})); } catch (x) { typedProblem(x); } };
document.addEventListener("focusout", async e => { const el = e.target;
  if (el.matches && el.matches("[data-name]") && V && el.textContent.trim() && el.textContent.trim() !== V.name) {
    try { await api(`/api/visits/${V.id}`, {method: "PATCH", json: {name: el.textContent.trim()}}); load(true); } catch (x) { fail(x); }
  } });
document.addEventListener("keydown", e => {
  if (e.target.matches && e.target.matches("[data-name]") && e.key === "Enter") { e.preventDefault(); e.target.blur(); }
  if (document.querySelector("dialog[open]")) return;
  if (!$("#heard").hidden) {  // what was heard is waiting: Enter sends it, Escape discards it
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); return $("#heard").requestSubmit(); }
    if (e.key === "Escape") { $("#heard").hidden = true; return say("Discarded", "Nothing was changed."); }
    if (document.activeElement === $("#heardText")) return;
  }
  if (typing() || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.code === "Space" && !$("#dock").hidden) { e.preventDefault(); if (!e.repeat) startRec(); return; }
  if (scene() !== "review" || !V) return;
  if (R.a === "needs" && (e.key === "Enter" || /^[1-9]$/.test(e.key))) { const b = e.key === "Enter" ? $('[data-act="confirm"]') : document.querySelectorAll(".alt")[+e.key - 1]; if (b) { e.preventDefault(); b.click(); } return; }
  const dir = {ArrowRight: 1, ArrowLeft: -1, ArrowDown: 1, ArrowUp: -1}[e.key]; if (!dir) return;
  e.preventDefault();
  if (R.a === "needs") { const n = needs().length, i = clamp((+R.b || 0) + dir, 0, n - 1); return go(`#/v/${V.id}/review/needs/${i}`); }
  const secs = sections(), si = clamp(+R.b || 0, 0, secs.length - 1);
  if (e.key === "ArrowRight" || e.key === "ArrowLeft") { const j = si + dir; return j < 0 || j >= secs.length ? (j >= secs.length ? go(`#/v/${V.id}/handover`) : null) : go(`#/v/${V.id}/review/s/${j}`); }
  const fs = secs[si].fields, on = $(".row.on"), cur = on ? fs.findIndex(f => "r-" + f.id === on.id) : -1, nx = fs[clamp(cur + dir, 0, fs.length - 1)];
  go(`#/v/${V.id}/review/s/${si}/${nx.id}`, true); const el = document.getElementById("r-" + nx.id); if (el) el.scrollIntoView({block: "nearest"});
});
document.addEventListener("keyup", e => { if (e.code === "Space") stopRec(); });
for (const ev of ["dragover", "dragleave", "drop"]) document.addEventListener(ev, e => {
  const lane = e.target.closest && e.target.closest("[data-drop]"); if (!lane || !e.dataTransfer) return;
  e.preventDefault(); lane.classList.toggle("over", ev === "dragover");
  if (ev === "drop") { const fs = [...e.dataTransfer.files]; upload(fs); const j = fs.find(f => f.name.toLowerCase().endsWith(".json")); if (j) addTalk(j); }
});

/* ---------- voice: tap the orb, talk, tap again. Or hold it (or the space bar) and let go. ---------- */
let rec = null, chunks = [], meter = 0, starting = false, endWhenReady = false, downAt = 0, limit = 0;
async function startRec() {
  if (rec || starting || !V) return;
  const id = V.id; starting = true; endWhenReady = false;
  if (!await readyForAI() || !V || V.id !== id) { starting = false; endWhenReady = false; return; }
  if (!navigator.mediaDevices?.getUserMedia) {
    starting = false;
    return fail(null, {title: "The microphone needs the secure address", text: "Open the https address of this app, or type your note.", retry: true, action: "Type instead"},
      () => openTyped(scene() === "capture" ? "note" : "say", true));
  }
  const orb = $("#orb"); $("#heard").hidden = true;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({audio: true});
    const ctx = new (window.AudioContext || window.webkitAudioContext)(), an = ctx.createAnalyser(), buf = new Uint8Array(256);
    ctx.createMediaStreamSource(stream).connect(an); an.fftSize = 512;
    const level = () => { if (!rec) return; an.getByteTimeDomainData(buf); let s = 0; for (const v of buf) s += (v - 128) ** 2; orb.style.setProperty("--lvl", Math.min(1, Math.sqrt(s / buf.length) / 40).toFixed(3)); meter = requestAnimationFrame(level); };
    const to = sayTo();  // where it goes is decided when the recording starts, not when it ends
    rec = new MediaRecorder(stream); chunks = [];
    rec.ondataavailable = e => chunks.push(e.data);
    rec.onstop = async () => {
      stream.getTracks().forEach(t => t.stop()); ctx.close(); cancelAnimationFrame(meter); clearTimeout(limit);
      const blob = new Blob(chunks, {type: rec.mimeType}); rec = null; orb.classList.remove("rec"); orb.style.setProperty("--lvl", 0);
      if (blob.size < 1500) return say("I did not catch that", "Tap the microphone, speak, then tap again.");
      orb.classList.add("think"); say("Writing down what you said");
      try { const r = await api(`/api/visits/${V.id}/transcribe`, {method: "POST", headers: {"Content-Type": blob.type || "audio/webm"}, body: blob});
        if (r.text) askHeard(r.text, to); else say("I did not catch that", "Tap the microphone, speak, then tap again."); }
      catch (x) {
        const fallback = {title: "The recording could not be used", text: "Nothing was saved. Try again, or type your note.", retry: true, action: "Type instead"};
        fail(x, fallback, problemInfo(x).kind === "service" ? startRec : () => openTyped(scene() === "capture" ? "note" : "say"));
      }
      orb.classList.remove("think");
    };
    rec.start(); orb.classList.add("rec"); level(); starting = false;
    const f = to.startsWith("?field=") && V.fields.find(x => x.id === to.slice(7));
    say(f ? `Listening for: ${f.title}` : "Listening", "Tap the microphone again when you are done");
    limit = setTimeout(stopRec, 60000);
    if (endWhenReady) stopRec();
  } catch (x) { starting = false; fail(x, {title: "The microphone is blocked", text: "Allow the microphone for this page in your browser's settings, or type your note.", retry: true, action: "Type instead"},
    () => openTyped(scene() === "capture" ? "note" : "say")); }
}
let heardTo = "";
function askHeard(text, to) {  // nothing is written until the user has read it and pressed Send
  const f = to.startsWith("?field=") && V.fields.find(x => x.id === to.slice(7));
  heardTo = to; $("#heardText").value = text; $("#caption").hidden = true;
  $("#heardFor").textContent = to === "?mode=note" ? "Check the text, then save it as a note." : f ? `Check the text, then send. You are at: ${f.title}` : "Check the text, then send.";
  $("#heard").hidden = false;
}
$("#heard").addEventListener("submit", async e => {
  e.preventDefault(); const text = $("#heardText").value.trim(), orb = $("#orb"); $("#heard").hidden = true; $("#heardText").blur();
  if (!text) return;
  orb.classList.add("think"); say("Sending");
  try { await heard(await api(`/api/visits/${V.id}/say${heardTo}`, {json: {text}})); } catch (x) { fail(x); }
  orb.classList.remove("think");
});
function stopRec() { if (starting) endWhenReady = true; else if (rec && rec.state === "recording") rec.stop(); }
$("#orb").addEventListener("pointerdown", e => {
  e.preventDefault(); try { e.currentTarget.setPointerCapture(e.pointerId); } catch (x) {}
  if (rec || starting) { downAt = 0; return stopRec(); }  // second tap: done
  downAt = Date.now(); startRec();
});
for (const ev of ["pointerup", "pointercancel"]) $("#orb").addEventListener(ev, () => {
  if (downAt && Date.now() - downAt > 450) stopRec();  // it was held: letting go ends it. A short tap keeps listening.
  downAt = 0;
});

/* ---------- start ---------- */
$("#orb .glyph").innerHTML = I.mic; $('.dk[data-act="photos"]').innerHTML = I.cam; $('.dk[data-act="type"]').innerHTML = I.keys;
$("#problem").addEventListener("close", restoreDialogFocus);
window.addEventListener("error", e => fail(e.error || e.message, PAGE_FAILURE, () => location.reload()));
window.addEventListener("unhandledrejection", e => { e.preventDefault(); fail(e.reason, PAGE_FAILURE, () => location.reload()); });
window.addEventListener("hashchange", route);
window.addEventListener("resize", () => { clearTimeout(window.rz); window.rz = setTimeout(() => { if (!typing()) render(); }, 200); });
const asset = path => fetch(path).catch(e => { e.network = true; fail(e, NO_CONNECTION); return null; });
asset("/static/glossary.json").then(r => r && r.ok ? r.json() : {}).then(words => {
  glossary = words && typeof words === "object" ? words : {};
  if (V) { if (typing()) stale = true; else render(); }
}).catch(() => {});
asset("/static/flag_kinds.json").then(r => r && r.ok ? r.json() : []).then(kinds => {
  flagKinds = Array.isArray(kinds) ? kinds.filter(k => k && k.id && Array.isArray(k.words) && k.words.every(w => typeof w === "string")) : [];
  if (V && scene() === "handover") { if (typing()) stale = true; else render(); }
}).catch(() => { flagKinds = []; });
route();
