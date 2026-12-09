// Calcio Hub · Formazioni ufficiali — versione 1.5 (9 dicembre 2026)
// Stefano Fasolato 🖤💙
//
// Cosa fa: quando escono le formazioni ufficiali di una partita delle tue squadre,
// manda una notifica: "Formazioni ufficiali · Inter–Genoa (Coppa Italia)".
// Il controllo lo fa il widget di questo script: mettilo sulla Home, nella vista Oggi
// o sul blocco schermo. Toccando lo script dentro Scriptable si apre il menu delle squadre.
// 1.5: le formazioni si cercano su due fonti, ESPN e FotMob (FotMob di solito le pubblica prima):
// la notifica parte dalla prima che le ha.

const VERSIONE = "1.5";
const API = "https://site.api.espn.com/apis/site/v2/sports/soccer";
const APP = "https://stich130476.github.io/calcio-hub/";
const KEY = "calciohub.formazioni";

// Competizioni controllate per ogni paese (campionato, coppe nazionali) + coppe europee per tutti
const PAESI = {
  ita: { n: "Italia", l: [["ita.1", "Serie A"], ["ita.2", "Serie B"], ["ita.coppa_italia", "Coppa Italia"], ["ita.super_cup", "Supercoppa Italiana"]] },
  eng: { n: "Inghilterra", l: [["eng.1", "Premier League"], ["eng.2", "Championship"], ["eng.fa", "FA Cup"], ["eng.league_cup", "Carabao Cup"]] },
  esp: { n: "Spagna", l: [["esp.1", "Liga"], ["esp.2", "LaLiga 2"], ["esp.copa_del_rey", "Copa del Rey"], ["esp.super_cup", "Supercopa de España"]] },
  ger: { n: "Germania", l: [["ger.1", "Bundesliga"], ["ger.2", "2. Bundesliga"], ["ger.dfb_pokal", "DFB-Pokal"]] },
  fra: { n: "Francia", l: [["fra.1", "Ligue 1"], ["fra.2", "Ligue 2"], ["fra.coupe_de_france", "Coupe de France"]] },
  sco: { n: "Scozia", l: [["sco.1", "Premiership scozzese"], ["sco.tennents", "Scottish Cup"], ["sco.cis", "Scottish League Cup"]] },
  ned: { n: "Olanda", l: [["ned.1", "Eredivisie"], ["ned.cup", "KNVB Beker"]] },
};
const EUROPA = [["uefa.champions", "Champions League"], ["uefa.europa", "Europa League"], ["uefa.europa.conf", "Conference League"], ["uefa.super_cup", "Supercoppa UEFA"]];
const NOMI = { "inter milan": "Inter", "internazionale": "Inter", "fc internazionale milano": "Inter", "spurs": "Tottenham" };
const nome = n => NOMI[(n || "").toLowerCase()] || n || "?";
// Codici FotMob delle stesse competizioni (le supercoppe non ci sono: lì resta solo ESPN)
const FM = { "ita.1": 55, "ita.2": 86, "ita.coppa_italia": 141, "eng.1": 47, "eng.2": 48, "eng.fa": 132, "eng.league_cup": 133,
  "esp.1": 87, "esp.2": 140, "esp.copa_del_rey": 138, "ger.1": 54, "ger.2": 146, "ger.dfb_pokal": 209, "fra.1": 53, "fra.2": 110,
  "fra.coupe_de_france": 134, "sco.1": 64, "sco.tennents": 137, "sco.cis": 180, "ned.1": 57, "ned.cup": 235,
  "uefa.champions": 42, "uefa.europa": 73, "uefa.europa.conf": 10216 };

function leggi() {
  let c = null;
  try { if (Keychain.contains(KEY)) c = JSON.parse(Keychain.get(KEY)); } catch (e) {}
  if (!c || !c.squadre) c = { squadre: [{ id: "110", nome: "Inter", paese: "ita" }], avvisate: {} };
  if (!c.avvisate) c.avvisate = {};
  if (!c.fm) c.fm = {};
  return c;
}
function salva(c) {
  const limite = Date.now() - 3 * 86400e3;                // dimentica gli avvisi più vecchi di 3 giorni
  for (const k in c.avvisate) if (c.avvisate[k] < limite) delete c.avvisate[k];
  for (const k in c.fm) if (!c.fm[k] || c.fm[k].t < limite) delete c.fm[k];
  Keychain.set(KEY, JSON.stringify(c));
}
async function json(url) {
  const r = new Request(url); r.timeoutInterval = 8;
  try { return await r.loadJSON(); } catch (e) { return null; }
}
// Pagine FotMob: i dati stanno nella pagina stessa (__NEXT_DATA__)
async function pagina(url) {
  const r = new Request(url); r.timeoutInterval = 10; r.headers = { "User-Agent": "Mozilla/5.0" };
  try {
    const h = await r.loadString();
    const m = /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(h || "");
    return m ? JSON.parse(m[1]) : null;
  } catch (e) { return null; }
}
const pulito = s => (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]+/g, " ").trim();
function simile(a, b) {
  a = pulito(a); b = pulito(b); if (!a || !b) return false;
  if (a.includes(b) || b.includes(a)) return true;                       // "Internazionale" / "Inter", "Borussia Dortmund" / "Dortmund"
  const wb = b.split(" ");
  return a.split(" ").some(w => w.length >= 4 && wb.includes(w));
}
// Trova (una volta sola, poi la ricorda) la pagina FotMob della partita ESPN
async function fmPartita(p, c) {
  if (c.fm[p.id]) return c.fm[p.id].u;
  const lid = FM[p.sl]; if (!lid) return null;
  const d = await pagina(`https://www.fotmob.com/leagues/${lid}/fixtures`); if (!d) return null;
  let trovata = null;
  const giro = o => {
    if (trovata || !o || typeof o !== "object") return;
    if (typeof o.pageUrl === "string" && o.pageUrl.startsWith("/matches/") && o.home && o.away) {
      const t = new Date((o.status && o.status.utcTime) || o.utcTime || 0);
      if (Math.abs(t - p.data) < 3 * 3600e3 && simile(o.home.name, p.casaN) && simile(o.away.name, p.ospiteN)) { trovata = o.pageUrl; return; }
    }
    for (const k in o) giro(o[k]);
  };
  giro(d);
  if (trovata) c.fm[p.id] = { u: trovata, t: Date.now() };
  return trovata;
}
// Squadre con la formazione ufficiale (11 titolari) secondo FotMob; le "probabili" non contano
async function fmUscite(p, c) {
  const u = await fmPartita(p, c); if (!u) return [];
  const d = await pagina("https://www.fotmob.com" + u.split("#")[0] + "?t=" + Date.now());   // ?t=: sempre la pagina fresca
  const lu = d && d.props && d.props.pageProps && d.props.pageProps.content && d.props.pageProps.content.lineup;
  if (!lu || lu.lineupType !== "standard") return [];
  return [lu.homeTeam, lu.awayTeam].filter(t => t && (t.starters || []).length >= 11).map(t => nome(t.name));
}
// apre Calcio Hub (script CalcioHub di Scriptable) sulla scheda della partita
const apri = p => p ? `scriptable:///run/CalcioHub?sl=${encodeURIComponent(p.sl)}&ev=${encodeURIComponent(p.id)}` : "scriptable:///run/CalcioHub";
const giorno = d => d.toISOString().slice(0, 10).replace(/-/g, "");

// Partite delle prossime ore per le squadre scelte
async function prossime(c) {
  const oggi = new Date(), dom = new Date(Date.now() + 86400e3);
  const leghe = new Map();
  for (const s of c.squadre) {
    (PAESI[s.paese] ? PAESI[s.paese].l : []).forEach(([sl, n]) => leghe.set(sl, n));
    EUROPA.forEach(([sl, n]) => leghe.set(sl, n));
  }
  const ids = new Set(c.squadre.map(s => String(s.id)));
  const out = [];
  await Promise.all([...leghe].map(async ([sl, comp]) => {
    for (const d of [oggi, dom]) {
      const j = await json(`${API}/${sl}/scoreboard?dates=${giorno(d)}`);
      for (const e of (j && j.events) || []) {
        const cs = ((e.competitions || [])[0] || {}).competitors || [];
        if (!cs.some(x => ids.has(String((x.team || {}).id)))) continue;
        const h = cs.find(x => x.homeAway === "home") || cs[0] || {}, a = cs.find(x => x.homeAway === "away") || cs[1] || {};
        const st = ((((e.competitions || [])[0] || {}).status || e.status || {}).type || {}).state || "pre";
        if (!out.some(x => x.id === e.id))
          out.push({ id: e.id, sl, comp, data: new Date(e.date), stato: st,
                     casaN: (h.team || {}).displayName || "", ospiteN: (a.team || {}).displayName || "",
                     casa: nome((h.team || {}).shortDisplayName || (h.team || {}).displayName),
                     ospite: nome((a.team || {}).shortDisplayName || (a.team || {}).displayName) });
      }
    }
  }));
  return out.sort((x, y) => x.data - y.data);
}

// Controllo: formazioni uscite per le partite che iniziano entro 2 ore
async function controlla(c) {
  const ps = await prossime(c), ora = Date.now();
  const mie = new Set(c.squadre.map(s => String(s.id)));
  for (const p of ps) {
    const manca = p.data - ora;
    if (p.stato !== "pre" || manca > 2 * 3600e3 || manca < -15 * 60e3 || c.avvisate[p.id]) continue;
    const j = await json(`${API}/${p.sl}/summary?event=${p.id}`);
    // 1.4: le ufficiali escono insieme per le due squadre, ma la fonte a volte ne carica una in ritardo:
    // basta che una delle due sia completa (11 titolari)
    const uscite = ((j && j.rosters) || []).filter(r => (r.roster || []).filter(x => x.starter).length >= 11);
    const mia = uscite.find(r => mie.has(String((r.team || {}).id))) || uscite[0];
    let squadre = uscite.map(r => nome(((r.team || {}).shortDisplayName) || ((r.team || {}).displayName)));
    let chi = mia ? nome(((mia.team || {}).shortDisplayName) || ((mia.team || {}).displayName)) : "";
    // 1.5: se ESPN non le ha ancora, si guarda FotMob (solo nell'ultima ora e mezza prima del calcio d'inizio)
    if (!squadre.length && manca < 90 * 60e3) {
      squadre = await fmUscite(p, c).catch(() => []);
      const mio = c.squadre.find(s => squadre.some(n => simile(n, s.nome)));
      chi = mio ? squadre.find(n => simile(n, mio.nome)) : squadre[0];
    }
    if (!squadre.length) continue;
    const n = new Notification();
    n.title = "Formazioni ufficiali";
    n.body = squadre.length >= 2 ? `${p.casa}–${p.ospite} (${p.comp})`
      : `${p.casa}–${p.ospite} (${p.comp}) · uscita la formazione ${chi}`;
    n.subtitle = "Calcio Hub";
    n.openURL = apri(p);                       // 1.2: apre Calcio Hub direttamente sulla partita
    n.threadIdentifier = "calciohub-formazioni";
    await n.schedule();
    c.avvisate[p.id] = ora;
  }
  salva(c);
  return ps;
}

// Widget: prossima partita e stato delle formazioni
function widget(ps, c) {
  const w = new ListWidget();
  const g = new LinearGradient(); g.colors = [new Color("#0f2a5c"), new Color("#070d1c")]; g.locations = [0, 1]; w.backgroundGradient = g;
  w.setPadding(12, 12, 12, 12);
  const fam = config.widgetFamily || "small";
  const p = ps.find(x => x.stato !== "post");
  if (fam.startsWith("accessory")) {
    const t = w.addText(p ? `${p.casa.slice(0, 3).toUpperCase()}–${p.ospite.slice(0, 3).toUpperCase()}` : "—");
    t.font = Font.boldSystemFont(12);
    if (p) { const o = w.addText(c.avvisate[p.id] ? "Formazioni ✓" : p.data.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })); o.font = Font.systemFont(11); }
  } else {
    const k = w.addText("FORMAZIONI"); k.font = Font.boldSystemFont(10); k.textColor = new Color("#f3c969");
    w.addSpacer(4);
    if (p) {
      const t = w.addText(`${p.casa} – ${p.ospite}`); t.font = Font.boldSystemFont(15); t.textColor = Color.white(); t.minimumScaleFactor = 0.7;
      const d = w.addText(`${p.comp} · ${p.data.toLocaleString("it-IT", { weekday: "short", hour: "2-digit", minute: "2-digit" })}`);
      d.font = Font.systemFont(11); d.textColor = new Color("#b9c6e4"); d.minimumScaleFactor = 0.7;
      w.addSpacer();
      const s = w.addText(c.avvisate[p.id] ? "Ufficiali ✓" : (p.data - Date.now() < 2 * 3600e3 ? "In attesa…" : "Nessuna novità"));
      s.font = Font.semiboldSystemFont(12); s.textColor = new Color(c.avvisate[p.id] ? "#2ee66b" : "#6fb0ff");
    } else {
      const t = w.addText("Nessuna partita oggi o domani"); t.font = Font.systemFont(13); t.textColor = Color.white();
    }
  }
  w.url = apri(p);
  // Vicino alla partita il widget chiede a iOS di aggiornarsi spesso (ogni 5 minuti); altrimenti ogni ora
  const vicina = ps.some(x => x.stato === "pre" && x.data - Date.now() < 2.5 * 3600e3 && !c.avvisate[x.id]);
  w.refreshAfterDate = new Date(Date.now() + (vicina ? 5 : 60) * 60e3);
  return w;
}

// Menu delle squadre (si apre toccando lo script in Scriptable)
async function menu(c) {
  while (true) {
    const a = new Alert();
    a.title = "Formazioni ufficiali";
    a.message = "Squadre: " + c.squadre.map(s => s.nome).join(", ") + `\nVersione ${VERSIONE}`;
    a.addAction("Aggiungi una squadra");
    if (c.squadre.length) a.addAction("Togli una squadra");
    a.addAction("Prova la notifica");
    a.addAction("Controlla adesso");
    a.addCancelAction("Fine");
    const r = await a.presentSheet();
    if (r === -1) break;
    const azione = a === null ? "" : ["agg", ...(c.squadre.length ? ["tog"] : []), "prova", "ora"][r];
    if (azione === "agg") {
      const ps = new Alert(); ps.title = "Paese della squadra";
      const chiavi = Object.keys(PAESI); chiavi.forEach(k => ps.addAction(PAESI[k].n)); ps.addCancelAction("Annulla");
      const i = await ps.presentSheet(); if (i === -1) continue;
      const paese = chiavi[i];
      const lega = PAESI[paese].l[0][0];
      const j = await json(`${API}/${lega}/teams`);
      const ts = (((((j || {}).sports || [])[0] || {}).leagues || [])[0] || {}).teams || [];
      if (!ts.length) { const e = new Alert(); e.title = "Dati non raggiungibili"; e.message = "Riprova con la rete dati."; e.addAction("OK"); await e.present(); continue; }
      const tl = new Alert(); tl.title = "Scegli la squadra";
      const lista = ts.map(x => x.team).sort((x, y) => nome(x.displayName).localeCompare(nome(y.displayName)));
      lista.forEach(t => tl.addAction(nome(t.displayName))); tl.addCancelAction("Annulla");
      const k = await tl.presentSheet(); if (k === -1) continue;
      const t = lista[k];
      if (!c.squadre.some(s => String(s.id) === String(t.id))) c.squadre.push({ id: String(t.id), nome: nome(t.displayName), paese });
      salva(c);
    } else if (azione === "tog") {
      const tl = new Alert(); tl.title = "Togli una squadra";
      c.squadre.forEach(s => tl.addDestructiveAction(s.nome)); tl.addCancelAction("Annulla");
      const k = await tl.presentSheet(); if (k === -1) continue;
      c.squadre.splice(k, 1); salva(c);
    } else if (azione === "prova") {
      // 1.3: anche la prova apre l'app sulla prossima partita delle tue squadre
      const pp = await prossime(c), q = pp.find(x => x.stato !== "post") || pp[0];
      const n = new Notification(); n.title = "Formazioni ufficiali"; n.subtitle = "Calcio Hub";
      n.body = (q ? `${q.casa}–${q.ospite} (${q.comp})` : "Calcio Hub") + " · notifica di prova"; n.openURL = apri(q);
      await n.schedule();
    } else if (azione === "ora") {
      const ps = await controlla(c);
      const e = new Alert(); e.title = "Controllo fatto";
      const p = ps.find(x => x.stato !== "post");
      e.message = p ? `Prossima: ${p.casa}–${p.ospite} (${p.comp}), ${p.data.toLocaleString("it-IT", { weekday: "long", hour: "2-digit", minute: "2-digit" })}.` : "Nessuna partita oggi o domani.";
      e.addAction("OK"); await e.present();
    }
  }
}

const c = leggi();
if (config.runsInWidget) {
  const ps = await controlla(c);
  Script.setWidget(widget(ps, c));
} else if (config.runsInApp) {
  await menu(c);
} else {
  await controlla(c);
}
Script.complete();
