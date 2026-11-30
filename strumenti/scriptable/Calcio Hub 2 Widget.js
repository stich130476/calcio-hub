// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: deep-purple; icon-glyph: magic;
// Calcio Hub 2.0 — Widget per la schermata Home
// Mostra la prossima partita (o il risultato live) della squadra scelta.
// Squadra predefinita: Inter. Per cambiarla: tieni premuto il widget › Modifica widget › Parametro,
// e scrivi il nome della squadra (es. Padova, Venezia, Rangers).
// Toccando il widget si apre Calcio Hub 2.0.
//
// Widget GRANDE: le tue squadre (Inter, Padova, Venezia, Rangers) una per riga, con posizione
// in classifica, e in fondo "Accadde oggi" dalla sezione Storia dell'app.
// Widget EXTRA-LARGE (solo iPad): le partite in schede su due colonne, con "Accadde oggi" per intero.
// Se due tue squadre giocano tra loro, la partita compare una volta sola.
// Per cambiare le squadre: Parametro › nomi separati da virgola (es. Inter, Padova, Venezia, Rangers).

const API = "https://site.api.espn.com/apis/site/v2/sports/soccer";
const OPEN_URL = "scriptable:///run/CalcioHub";
const TZ = "Europe/Rome";

const KNOWN = {
  inter:   { name: "Inter",   id: "110", leagues: ["ita.1", "ita.2"] },
  padova:  { name: "Padova",  leagues: ["ita.2", "ita.1", "ita.3"] },
  venezia: { name: "Venezia", leagues: ["ita.1", "ita.2", "ita.3"] },
  rangers: { name: "Rangers", leagues: ["sco.1"] }
};
const ALL_LEAGUES = ["ita.1", "ita.2", "ita.3", "eng.1", "esp.1", "ger.1", "fra.1", "ned.1", "bel.1", "sco.1"];
const NAMES = {
  "ita.1": "Serie A", "ita.2": "Serie B", "ita.3": "Serie C", "eng.1": "Premier League", "esp.1": "Liga",
  "ger.1": "Bundesliga", "fra.1": "Ligue 1", "ned.1": "Eredivisie", "bel.1": "Jupiler Pro League",
  "sco.1": "Premiership", "ita.coppa_italia": "Coppa Italia", "uefa.champions": "Champions League",
  "uefa.europa": "Europa League", "uefa.europa.conf": "Conference League", "uefa.super_cup": "Supercoppa UEFA",
  "ita.super_cup": "Supercoppa Italiana", "eng.fa": "FA Cup", "eng.league_cup": "Carabao Cup", "eng.charity": "Community Shield",
  "esp.copa_del_rey": "Copa del Rey", "esp.super_cup": "Supercopa", "ger.dfb_pokal": "DFB-Pokal", "ger.super_cup": "Supercup",
  "fra.coupe_de_france": "Coupe de France", "fra.super_cup": "Trophée des Champions", "ned.cup": "KNVB Beker", "ned.supercup": "Johan Cruyff Shield",
  "sco.tennents": "Scottish Cup", "sco.cis": "Scottish League Cup"
};

// ---------- utilità ----------
const fm = FileManager.local();
const cacheDir = fm.joinPath(fm.cacheDirectory(), "calciohub2-widget");
if (!fm.fileExists(cacheDir)) fm.createDirectory(cacheDir);

async function getJSON(url, ttlSec) {
  const f = fm.joinPath(cacheDir, url.replace(/[^a-z0-9]/gi, "_").slice(-150) + ".json");
  if (fm.fileExists(f) && (Date.now() - fm.modificationDate(f).getTime()) < ttlSec * 1000) {
    try { return JSON.parse(fm.readString(f)); } catch (e) {}
  }
  try {
    const r = new Request(url); r.timeoutInterval = 10;
    const j = await r.loadJSON();
    fm.writeString(f, JSON.stringify(j));
    return j;
  } catch (e) {
    if (fm.fileExists(f)) return JSON.parse(fm.readString(f));
    throw e;
  }
}
async function getImage(url) {
  if (!url) return null;
  const f = fm.joinPath(cacheDir, "img_" + url.replace(/[^a-z0-9]/gi, "_").slice(-120));
  if (fm.fileExists(f)) return fm.readImage(f);
  try { const img = await new Request(url).loadImage(); fm.writeImage(f, img); return img; } catch (e) { return null; }
}
const fmt = (d, o) => d.toLocaleString("it-IT", Object.assign({ timeZone: TZ }, o));
const dayKey = d => fmt(d, { year: "numeric", month: "2-digit", day: "2-digit" }).split("/").reverse().join("");

// nomi in italiano (ESPN li dà in inglese)
const IT = { "Inter Milan": "Inter", "Internazionale": "Inter", "AC Milan": "Milan", "AS Roma": "Roma", "Hellas Verona": "Verona",
  "Bayern Munich": "Bayern Monaco", "Barcelona": "Barcellona", "Sevilla": "Siviglia", "Marseille": "Marsiglia", "Lyon": "Lione",
  "Nice": "Nizza", "Paris Saint-Germain": "PSG", "Paris SG": "PSG", "Tottenham Hotspur": "Tottenham", "Red Star Belgrade": "Stella Rossa",
  "Dynamo Kyiv": "Dinamo Kiev", "Sporting CP": "Sporting Lisbona", "Bayer Leverkusen": "Leverkusen", "Atletico Madrid": "Atlético Madrid",
  "Borussia Monchengladbach": "Borussia M'gladbach", "Wolverhampton Wanderers": "Wolverhampton", "Brighton & Hove Albion": "Brighton",
  "Copenhagen": "Copenaghen", "Celtic": "Celtic", "PSV Eindhoven": "PSV" };
const itName = n => IT[n] || n;
function norm(e, slug) {
  const c = (e.competitions && e.competitions[0]) || {};
  const side = h => {
    const x = (c.competitors || []).find(k => k.homeAway === h) || {}, t = x.team || {};
    const sc = x.score == null ? null : (typeof x.score === "object" ? (x.score.displayValue ?? x.score.value) : x.score);
    return { id: String(t.id || ""), name: itName(t.shortDisplayName || t.displayName || "?"), full: t.displayName || "",
             logo: t.logo || (t.logos && t.logos[0] && t.logos[0].href) || "", score: sc,
             so: x.shootoutScore ?? null };
  };
  const status = c.status || e.status || {}, st = status.type || {};
  return { id: e.id, date: new Date(e.date), slug, home: side("home"), away: side("away"),
           state: st.state || "pre", name: st.name || "", detail: st.shortDetail || "", clock: status.displayClock };
}

// ---------- ricerca della partita ----------
async function findTeam(query) {
  const key = query.toLowerCase().trim();
  const k = KNOWN[key];
  const re = new RegExp("^" + (k ? k.name : query).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  return { name: k ? k.name : query, id: k && k.id, re, leagues: k ? k.leagues : ALL_LEAGUES };
}
async function nextMatch(team) {
  const today = dayKey(new Date());
  const found = [];
  const isMe = t => (team.id && t.id === team.id) || team.re.test(t.full) || team.re.test(t.name);
  // campionato: giornate dal calendario della lega
  for (const s of team.leagues) {
    let days = [];
    try {
      const sb = await getJSON(`${API}/${s}/scoreboard`, 86400);
      days = [...new Set((((sb.leagues || [])[0] || {}).calendar || []).map(x => String(x.value || x.startDate || x).slice(0, 10).replace(/-/g, "")))].sort();
    } catch (e) { continue; }
    const pick = [...days.filter(d => d < today).slice(-1), ...days.filter(d => d >= today).slice(0, 8)];
    const res = await Promise.all(pick.map(d => getJSON(`${API}/${s}/scoreboard?dates=${d}`, d === today ? 50 : d < today ? 86400 : 1800).catch(() => ({}))));
    for (const r of res) for (const e of (r.events || [])) {
      const m = norm(e, s);
      if (isMe(m.home) || isMe(m.away)) { found.push(m); if (!team.id) team.id = isMe(m.home) ? m.home.id : m.away.id; }
    }
    if (found.length) { team.home = s; break; }
  }
  // coppe ed Europa
  if (team.id) {
    const DOM = { "ita.1":["ita.coppa_italia","ita.super_cup"], "ita.2":["ita.coppa_italia"], "ita.3":["ita.coppa_italia"],
      "eng.1":["eng.fa","eng.league_cup","eng.charity"], "esp.1":["esp.copa_del_rey","esp.super_cup"], "ger.1":["ger.dfb_pokal","ger.super_cup"],
      "fra.1":["fra.coupe_de_france","fra.super_cup"], "ned.1":["ned.cup","ned.supercup"], "sco.1":["sco.tennents","sco.cis"] };
    const cups = ["uefa.champions", "uefa.europa", "uefa.europa.conf", "uefa.super_cup"].concat(DOM[team.home] || []);
    await Promise.all(cups.map(async s => {
      try {
        const j = await getJSON(`${API}/${s}/teams/${team.id}/schedule?fixture=true`, 1800);
        for (const e of (j.events || [])) if (!found.some(x => x.id === e.id)) found.push(norm(e, s));
      } catch (e) {}
    }));
  }
  found.sort((a, b) => a.date - b.date);
  team.all = found;
  const now = Date.now();
  // priorità: in corso › finita da meno di 3 ore › prossima
  let m = found.find(x => x.state === "in")
       || found.filter(x => x.state === "post" && now - x.date.getTime() < 5 * 3600e3).pop()
       || found.find(x => x.state === "pre" && x.date.getTime() > now - 2 * 3600e3);
  // risultato live aggiornato dal tabellone del giorno
  if (m && m.state !== "post" && dayKey(m.date) === today) {
    try {
      const j = await getJSON(`${API}/${m.slug}/scoreboard?dates=${today}`, 30);
      const e = (j.events || []).find(x => x.id === m.id);
      if (e) m = norm(e, m.slug);
    } catch (e) {}
  }
  return m;
}

// ---------- grafica ----------
// "Liquid Glass" dietro gli stemmi, come nell'app: luce morbida bianca al centro che sfuma a zero.
let GLOW = null;
function glow() {
  if (GLOW) return GLOW;
  const S = 120, dc = new DrawContext();
  dc.size = new Size(S, S); dc.opaque = false; dc.respectScreenScale = true;
  const cx = S / 2, cy = S / 2, R = S / 2;
  const smooth = (a, b, x) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
  const f = t => t < 0.68 ? 0.03 + 0.17 * smooth(0.42, 0.68, t) : 0.20 * (1 - smooth(0.68, 1, t));
  const N = 60, step = R / N;
  for (let k = 1; k <= N; k++) {
    const t = (k - 0.5) / N, r = R * t, a = 1 - Math.sqrt(1 - f(t));
    if (a <= 0.002) continue;
    dc.setStrokeColor(new Color("#ffffff", a)); dc.setLineWidth(step * 2);
    dc.strokeEllipse(new Rect(cx - r, cy - r, r * 2, r * 2));
  }
  GLOW = dc.getImage();
  return GLOW;
}
// stemmi scuri (blu notte o neri) che sullo sfondo del widget quasi spariscono: dischetto chiaro dietro (id ESPN)
const DARK_CRESTS = new Set(["367", "111"]);   // Tottenham, Juventus
// stemma dentro il suo alone di luce
function crestSpot(stack, img, t, crestSize) {
  const box = Math.round(crestSize * 1.5);
  const sp = stack.addStack(); sp.size = new Size(box, box); sp.cornerRadius = box / 2;
  sp.backgroundImage = glow(); sp.centerAlignContent();
  sp.addSpacer();
  if (img && DARK_CRESTS.has(String(t.id || ""))) {
    const d = Math.round(crestSize * 1.18);
    const disc = sp.addStack(); disc.size = new Size(d, d); disc.cornerRadius = d / 2;
    disc.backgroundColor = new Color("#f4f6fb"); disc.centerAlignContent();
    disc.addSpacer();
    const wi = disc.addImage(img); wi.imageSize = new Size(Math.round(crestSize * 0.82), Math.round(crestSize * 0.82));
    disc.addSpacer();
  }
  else if (img) { const wi = sp.addImage(img); wi.imageSize = new Size(crestSize, crestSize); }
  else { const tx = sp.addText(t.name.slice(0, 3).toUpperCase()); tx.font = Font.boldSystemFont(crestSize / 2.4); tx.textColor = C.fg2; }
  sp.addSpacer();
}
const C = {
  bg1: new Color("#12285a"), bg2: new Color("#070d1c"),
  fg: new Color("#f2f6fd"), fg2: new Color("#c9d6ea"), mute: new Color("#8aa0c2"),
  live: new Color("#2ee66b"), red: new Color("#ff5a5f"), draw: new Color("#8aa0c2"), gold: new Color("#ffc94d"), orange: new Color("#ff9a3d")
};
function base() {
  const w = new ListWidget();
  const g = new LinearGradient();
  g.colors = [C.bg1, C.bg2]; g.locations = [0, 1];
  g.startPoint = new Point(0, 0); g.endPoint = new Point(1, 1);
  w.backgroundGradient = g;
  w.url = OPEN_URL;
  return w;
}
function phaseText(m) {
  const n = m.name + " " + m.detail;
  if (m.state === "in") {
    if (/SHOOTOUT/i.test(n)) return "Rigori in corso";
    if (/HALFTIME/i.test(m.name)) return "Intervallo";
    return (m.clock && m.clock !== "0'" ? m.clock : "In corso") + (/EXTRA|\bET\b/i.test(n) ? " · Suppl." : "");
  }
  if (m.state === "post") {
    if (/PEN|SHOOTOUT/i.test(n)) return m.home.so != null ? `Rigori ${m.home.so}–${m.away.so}` : "Dopo i rigori";
    if (/AET|EXTRA/i.test(n)) return "Dopo i suppl.";
    return "Finale";
  }
  const dd = Math.round((new Date(dayKey(m.date).replace(/(\d{4})(\d{2})(\d{2})/, "$1-$2-$3")) - new Date(dayKey(new Date()).replace(/(\d{4})(\d{2})(\d{2})/, "$1-$2-$3"))) / 864e5);
  const cap = x => x.charAt(0).toUpperCase() + x.slice(1);
  if (dd === 0) return "Oggi";
  if (dd === 1) return "Domani";
  if (dd > 1 && dd < 7) return cap(fmt(m.date, { weekday: "long", day: "numeric" }));
  return cap(fmt(m.date, { weekday: "short", day: "numeric", month: "short" }).replace(/\./g, ""));
}
async function teamCol(stack, t, size, small) {
  const col = stack.addStack(); col.layoutVertically(); col.centerAlignContent();
  const row = col.addStack(); row.addSpacer();
  const img = await getImage(t.logo);
  crestSpot(row, img, t, size);
  row.addSpacer();
  if (!small) {
    col.addSpacer(1);
    const nr = col.addStack(); nr.addSpacer();
    const n = nr.addText(t.name); n.font = Font.semiboldSystemFont(12); n.textColor = C.fg; n.lineLimit = 1; n.minimumScaleFactor = 0.7;
    nr.addSpacer();
  }
}
async function build(team, m, family) {
  const w = base();
  const small = family === "small";
  w.setPadding(small ? 12 : 14, 14, small ? 12 : 14, 14);
  if (!m) {
    const t = w.addText(team.name); t.font = Font.boldSystemFont(16); t.textColor = C.fg;
    w.addSpacer(6);
    const s = w.addText("Nessuna partita in programma"); s.font = Font.systemFont(12); s.textColor = C.mute;
    return w;
  }
  const top = w.addStack(); top.centerAlignContent();
  if (m.state === "in") { const dot = top.addText("●"); dot.font = Font.systemFont(10); dot.textColor = C.live; top.addSpacer(4); }
  const comp = top.addText((NAMES[m.slug] || m.slug).toUpperCase());
  comp.font = Font.semiboldSystemFont(small ? 9 : 10); comp.textColor = m.state === "in" ? C.live : C.fg2; comp.lineLimit = 1;
  top.addSpacer();
  if (!small) { const tag = top.addText(m.state === "in" ? "IN DIRETTA" : m.state === "post" ? "RISULTATO" : "PROSSIMA"); tag.font = Font.boldSystemFont(9); tag.textColor = m.state === "in" ? C.live : C.mute; }
  w.addSpacer();
  const mid = w.addStack(); mid.centerAlignContent();
  await teamCol(mid, m.home, small ? 30 : 38, small);
  mid.addSpacer(small ? 4 : 8);
  const c = mid.addStack(); c.layoutVertically(); c.centerAlignContent();
  const big = m.state === "pre" ? fmt(m.date, { hour: "2-digit", minute: "2-digit" }) : `${m.home.score ?? 0}–${m.away.score ?? 0}`;
  const r1 = c.addStack(); r1.addSpacer();
  const bt = r1.addText(big); bt.font = Font.boldRoundedSystemFont(small ? 20 : 26); bt.textColor = m.state === "in" ? C.live : C.fg; bt.minimumScaleFactor = 0.6; bt.lineLimit = 1;
  r1.addSpacer();
  c.addSpacer(2);
  const r2 = c.addStack(); r2.addSpacer();
  const pt = r2.addText(phaseText(m)); pt.font = Font.semiboldSystemFont(small ? 9 : 11);
  pt.textColor = /Rigori|suppl/i.test(phaseText(m)) ? C.gold : m.state === "in" ? C.live : C.mute; pt.lineLimit = 1; pt.minimumScaleFactor = 0.7;
  r2.addSpacer();
  mid.addSpacer(small ? 4 : 8);
  await teamCol(mid, m.away, small ? 30 : 38, small);
  w.addSpacer();
  const now = Date.now();
  const nextRefresh = m.state === "in" ? now + 60e3 : Math.min(now + 30 * 60e3, Math.max(now + 60e3, m.date.getTime()));
  w.refreshAfterDate = new Date(nextRefresh);
  return w;
}


// ---------- widget grande / extra-large: le mie squadre + Accadde oggi ----------
const DEFAULT_FAVS = ["Inter", "Padova", "Venezia", "Rangers"];
const STD = "https://site.api.espn.com/apis/v2/sports/soccer";

async function getText(url, ttlSec) {
  const f = fm.joinPath(cacheDir, "txt_" + url.replace(/[^a-z0-9]/gi, "_").slice(-120));
  if (fm.fileExists(f) && (Date.now() - fm.modificationDate(f).getTime()) < ttlSec * 1000) return fm.readString(f);
  try {
    const r = new Request(url); r.timeoutInterval = 12;
    const t = await r.loadString();
    if (t && t.length > 10000) { fm.writeString(f, t); return t; }
  } catch (e) {}
  return fm.fileExists(f) ? fm.readString(f) : null;
}
async function standings(slug) {
  const out = {};
  try {
    const j = await getJSON(`${STD}/${slug}/standings`, 3600);
    const walk = o => {
      if (!o) return;
      ((o.standings || {}).entries || []).forEach(e => {
        const st = {}; (e.stats || []).forEach(x => st[x.name] = x.value ?? +x.displayValue);
        if (e.team && e.team.id) out[String(e.team.id)] = { rank: st.rank || null, pts: st.points ?? null };
      });
      (o.children || []).forEach(walk);
    };
    walk(j);
  } catch (e) {}
  return out;
}
async function storia() {
  const html = await getText("https://stich130476.github.io/calcio-hub/index.html", 12 * 3600);
  if (!html) return null;
  const grab = name => { const m = html.match(new RegExp("^const " + name + " = (.*);$", "m")); try { return m ? JSON.parse(m[1]) : null; } catch (e) { return null; } };
  return { ev: grab("STORIA_EVENTI") || [], rec: grab("STORIA_RECORD") || [] };
}
function accaddeOggi(st, favNames) {
  if (!st) return null;
  const d = new Date();
  const k = fmt(d, { month: "2-digit", day: "2-digit" }).split("/").reverse().join("-");
  const isFav = e => (e[3] || []).some(t => favNames.some(n => n.toLowerCase() === String(t).toLowerCase()));
  const evs = st.ev.filter(e => e[0] === k).sort((a, b) => isFav(b) - isFav(a) || b[1] - a[1]);
  if (evs.length) {
    const y = evs[0][1], ago = d.getFullYear() - y;
    return { label: "ACCADDE OGGI", side: `${y} · ${ago === 0 ? "quest'anno" : ago === 1 ? "un anno fa" : ago + " anni fa"}`, text: evs[0][2], fav: isFav(evs[0]) };
  }
  if (!st.rec.length) return null;
  const doy = Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), 0, 0)) / 864e5);
  const r = st.rec[doy % st.rec.length];
  return { label: "LO SAPEVI?", side: "Record del giorno", text: `${r[1]}: ${r[3]}, ${r[2]}${r[4] ? " (" + r[4] + ")" : ""}.`, fav: false };
}
async function formOf(id, slug, extra) {
  if (!id) return [];
  const all = [...(extra || [])];
  if (slug) {
    try {
      const j = await getJSON(`${API}/${slug}/teams/${id}/schedule`, 3 * 3600);
      for (const e of (j.events || [])) if (!all.some(x => x.id === e.id)) all.push(norm(e, slug));
    } catch (e) {}
  }
  return all.filter(m => m.state === "post" && m.home.score != null && m.away.score != null)
    .sort((a, b) => a.date - b.date).slice(-5)
    .map(m => {
      const me = m.home.id === id ? m.home : m.away, op = me === m.home ? m.away : m.home;
      const a = +me.score, b = +op.score;
      return a > b ? "V" : a < b ? "P" : "N";
    });
}

// misure: extra-large (iPad), grande su iPad (più basso dell'iPhone), grande su iPhone
function sizes(family) {
  if (family === "extraLarge") return { pad: 14, crest: 26, name: 15, time: 18, score: 21, info: 12, dot: 10, phase: 12, center: 66, text: 14, head: 13, lbl: 11.5 };
  if (Device.isPad()) return { pad: 11, crest: 20, name: 12.5, time: 15, score: 17, info: 10.5, dot: 8.5, phase: 10.5, center: 52, text: 12.5, head: 11.5, lbl: 10.5 };
  return { pad: 12, crest: 23, name: 13.5, time: 16, score: 19, info: 12, dot: 9.5, phase: 11.5, center: 56, text: 13.5, head: 12, lbl: 11 };
}

// metà squadra: si allarga in modo uguale a destra e a sinistra, così l'orario resta al centro esatto
async function sideStack(row, t, align, gold, mine, S) {
  const s = row.addStack(); s.centerAlignContent();
  const img = await getImage(t.logo);
  const crest = () => crestSpot(s, img, t, S.crest);
  const name = () => {
    const n = s.addText(t.name);
    n.font = mine ? Font.boldSystemFont(S.name) : Font.mediumSystemFont(S.name - 0.5);
    n.textColor = gold ? C.gold : mine ? C.fg : C.fg2; n.lineLimit = 1; n.minimumScaleFactor = 0.65;
  };
  if (align === "left") { crest(); s.addSpacer(5); name(); s.addSpacer(); }
  else { s.addSpacer(); name(); s.addSpacer(5); crest(); }
}

// una partita: riga classifica/forma, riga squadre, riga competizione
async function matchBlock(box, it, itIds, favIds, S) {
  const { team, m } = it, sd = it.sd || {};
  const info = box.addStack(); info.centerAlignContent();
  const stat = x => x && x.rank ? `${x.rank}° · ${x.pts != null ? x.pts + " pt" : ""}`.replace(/ · $/, "") : "";
  const dots = fo => fo.forEach((r, k) => {
    const d = info.addText("●"); d.font = Font.systemFont(S.dot);
    d.textColor = r === "V" ? C.live : r === "P" ? C.red : C.draw;
    if (k < fo.length - 1) info.addSpacer(2.5);
  });
  const label = (x, mine) => { const t = stat(x); if (!t) return false; const l = info.addText(t); l.font = Font.boldSystemFont(S.info); l.textColor = mine ? C.fg : C.fg2; l.minimumScaleFactor = 0.8; l.lineLimit = 1; return true; };
  if (!m) {
    const tn = info.addText(team.name.toUpperCase()); tn.font = Font.heavySystemFont(S.info); tn.textColor = C.fg2;
    info.addSpacer();
    box.addSpacer(4);
    const nr = box.addStack();
    const nt = nr.addText("Nessuna partita in programma"); nt.font = Font.systemFont(S.phase); nt.textColor = C.mute;
    nr.addSpacer();
    return null;
  }
  const mine = t => favIds.has(t.id);
  const H = sd.home || {}, A = sd.away || {};
  if (label(H, mine(m.home)) && (H.form || []).length) info.addSpacer(6);
  dots(H.form || []);
  info.addSpacer();
  dots(A.form || []);
  if (stat(A) && (A.form || []).length) info.addSpacer(6);
  label(A, mine(m.away));
  box.addSpacer(2);

  const row = box.addStack(); row.centerAlignContent();
  const euro = /^uefa\./.test(m.slug);
  await sideStack(row, m.home, "left", euro && itIds.has(m.home.id), mine(m.home), S);
  const c = row.addStack(); c.size = new Size(S.center, Math.round(S.crest * 1.5)); c.centerAlignContent();
  const big = m.state === "pre" ? fmt(m.date, { hour: "2-digit", minute: "2-digit" }) : `${m.home.score ?? 0}–${m.away.score ?? 0}`;
  c.addSpacer();
  const bt = c.addText(big); bt.font = Font.boldRoundedSystemFont(m.state === "pre" ? S.time : S.score); bt.lineLimit = 1; bt.minimumScaleFactor = 0.7;
  bt.textColor = m.state === "in" ? C.live : C.fg;
  c.addSpacer();
  await sideStack(row, m.away, "right", euro && itIds.has(m.away.id), mine(m.away), S);

  box.addSpacer(1);
  const ph = box.addStack(); ph.addSpacer();
  const day = phaseText(m);
  const pt = ph.addText((m.state === "in" ? "● " : "") + `${NAMES[m.slug] || m.slug} · ${day}`);
  pt.font = Font.boldSystemFont(S.phase); pt.lineLimit = 1; pt.minimumScaleFactor = 0.8;
  pt.textColor = m.state === "in" ? C.live : /Rigori|suppl/i.test(day) ? C.gold : C.fg2;
  ph.addSpacer();
  return m;
}

// "Accadde oggi" / "Lo sapevi?": testo allineato a sinistra, mai tagliato a metà
function aoBlock(box, ao, S, lines) {
  const a = box.addStack(); a.centerAlignContent();
  const sym = SFSymbol.named(ao.label === "ACCADDE OGGI" ? "calendar" : "trophy.fill");
  if (sym) { const si = a.addImage(sym.image); si.imageSize = new Size(S.lbl + 2, S.lbl + 2); si.tintColor = C.gold; a.addSpacer(5); }
  const al = a.addText(ao.label); al.font = Font.heavySystemFont(S.lbl); al.textColor = C.gold;
  a.addSpacer();
  const as = a.addText(ao.side); as.font = Font.boldSystemFont(S.lbl); as.textColor = C.fg2; as.lineLimit = 1;
  box.addSpacer(4);
  const tr = box.addStack();
  const tx = tr.addText(ao.text); tx.font = Font.mediumSystemFont(S.text); tx.textColor = C.fg;
  tx.lineLimit = lines; tx.minimumScaleFactor = 0.7;
  tr.addSpacer();
}

function divider(w) {
  const line = w.addStack(); line.size = new Size(0, 1); line.backgroundColor = new Color("#ffffff", 0.12); line.addSpacer();
}

async function buildLarge(items, itIds, favIds, ao, family) {
  const S = sizes(family), xl = family === "extraLarge";
  const w = base();
  w.setPadding(S.pad, S.pad + 2, S.pad, S.pad + 2);
  // intestazione
  const h = w.addStack(); h.centerAlignContent();
  const ht = h.addText("CALCIO HUB"); ht.font = Font.heavySystemFont(S.head); ht.textColor = C.fg2;
  h.addSpacer();
  const dt = h.addText(fmt(new Date(), { weekday: "long", day: "numeric", month: "long" })); dt.font = Font.boldSystemFont(S.head + 0.5); dt.textColor = C.fg2;
  w.addSpacer(xl ? 10 : 6);

  let refresh = Date.now() + 30 * 60e3;
  const track = m => {
    if (!m) return;
    if (m.state === "in") refresh = Math.min(refresh, Date.now() + 60e3);
    else if (m.state === "pre") refresh = Math.min(refresh, Math.max(Date.now() + 60e3, m.date.getTime()));
  };

  if (!xl) {
    // GRANDE: una partita per riga
    for (let i = 0; i < items.length; i++) {
      if (i) w.addSpacer();
      const box = w.addStack(); box.layoutVertically();
      track(await matchBlock(box, items[i], itIds, favIds, S));
    }
    if (ao) {
      w.addSpacer(Device.isPad() ? 6 : 8);
      divider(w);
      w.addSpacer(Device.isPad() ? 6 : 8);
      aoBlock(w, ao, S, Device.isPad() ? 2 : 3);
    }
  } else {
    // EXTRA-LARGE: schede su due colonne; se le partite sono dispari, "Accadde oggi" occupa la scheda libera
    const cards = items.map(it => ({ it }));
    const aoInGrid = ao && cards.length % 2 === 1;
    if (aoInGrid) cards.push({ ao });
    for (let i = 0; i < cards.length; i += 2) {
      if (i) w.addSpacer(10);
      const gr = w.addStack(); gr.topAlignContent();
      for (let k = 0; k < 2; k++) {
        if (k) gr.addSpacer(12);
        const cd = cards[i + k];
        const card = gr.addStack(); card.layoutVertically();
        card.setPadding(10, 12, 10, 12);
        if (!cd) { const e = card.addStack(); e.addSpacer(); continue; }
        card.backgroundColor = new Color("#ffffff", 0.06); card.cornerRadius = 16;
        if (cd.ao) aoBlock(card, cd.ao, S, 4);
        else track(await matchBlock(card, cd.it, itIds, favIds, S));
      }
    }
    w.addSpacer();
    if (ao && !aoInGrid) {
      divider(w);
      w.addSpacer(8);
      aoBlock(w, ao, S, 2);
    }
  }
  w.refreshAfterDate = new Date(refresh);
  return w;
}

async function runLarge(param, family) {
  const names = param && param.includes(",") ? param.split(",").map(x => x.trim()).filter(Boolean).slice(0, 4) : DEFAULT_FAVS;
  const teams = await Promise.all(names.map(findTeam));
  const [results, st] = await Promise.all([
    Promise.all(teams.map(t => nextMatch(t).catch(() => null))),
    storia().catch(() => null)
  ]);
  const favIds = new Set(teams.map(t => t.id).filter(Boolean));
  // niente doppioni: se due tue squadre giocano tra loro, la partita compare una volta
  const seen = new Set(), items = [];
  teams.forEach((t, i) => {
    const m = results[i];
    if (m) { if (seen.has(m.id)) return; seen.add(m.id); }
    items.push({ team: t, m });
  });
  const slugs = [...new Set(["ita.1", "ita.2", "ita.3", ...teams.map(t => t.home).filter(Boolean),
    ...items.filter(x => x.m).map(x => x.m.slug).filter(x => !/^uefa\.|cup|coppa|super|pokal|copa|coupe|fa$|charity|tennents|cis/.test(x))])];
  const tabs = await Promise.all(slugs.map(standings));
  const itIds = new Set();
  slugs.forEach((s, i) => { if (/^ita\./.test(s)) Object.keys(tabs[i]).forEach(id => itIds.add(id)); });
  const where = id => { for (let i = 0; i < slugs.length; i++) if (tabs[i][id]) return { slug: slugs[i], ...tabs[i][id] }; return null; };
  const teamById = id => teams.find(t => t.id && t.id === id);
  await Promise.all(items.map(async it => {
    if (!it.m) { it.sd = {}; return; }
    const side = async t => {
      const wh = where(t.id) || {};
      const tm = teamById(t.id);
      const lg = tm ? tm.home : (wh.slug || null);
      return { rank: wh.rank, pts: wh.pts, form: await formOf(t.id, lg, tm ? tm.all : []).catch(() => []) };
    };
    const [home, away] = await Promise.all([side(it.m.home), side(it.m.away)]);
    it.sd = { home, away };
  }));
  return buildLarge(items, itIds, favIds, accaddeOggi(st, names), family);
}

// ---------- avvio ----------
const raw = (args.widgetParameter || "").trim();
let family = config.widgetFamily;
if (!config.runsInWidget) {
  const a = new Alert(); a.title = "Anteprima del widget";
  const opts = [["Grande", "large"]];
  if (Device.isPad()) opts.push(["Extra-large", "extraLarge"]);
  opts.push(["Medio", "medium"]);
  opts.forEach(o => a.addAction(o[0]));
  a.addCancelAction("Annulla");
  const k = await a.presentSheet();
  family = k >= 0 && k < opts.length ? opts[k][1] : "none";
}
family = family || "medium";
let widget = null;
if (family === "none") {
} else if (family === "large" || family === "extraLarge") {
  widget = await runLarge(raw, family);
} else {
  const team = await findTeam(raw && !raw.includes(",") ? raw : "Inter");
  let match = null;
  try { match = await nextMatch(team); } catch (e) {}
  widget = await build(team, match, family);
}
if (config.runsInWidget) Script.setWidget(widget);
else if (!widget) {}
else if (family === "extraLarge") await widget.presentExtraLarge();
else if (family === "large") await widget.presentLarge();
else await widget.presentMedium();
Script.complete();
