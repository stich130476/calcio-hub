// CalcioHub — apre Calcio Hub 2.0 (versione online, sempre aggiornata) — versione 1.1 (1 dicembre 2026)
// 1.1: se arriva dalla notifica delle formazioni (…/run/CalcioHub?sl=…&ev=…) apre direttamente la partita
// Pulsante del Pannello di controllo: Comandi Rapidi › Apri URL › scriptable:///run/CalcioHub
// Scarica la pagina, la prepara e solo dopo apre la finestra: niente riquadro nero.
// Tiene una copia locale, così si apre anche senza connessione.

const URL_APP = "https://stich130476.github.io/calcio-hub/";
const fm = FileManager.local();
const copia = fm.joinPath(fm.documentsDirectory(), "calciohub-copia.html");

let html = null;
try {
  const r = new Request(URL_APP + "index.html?t=" + Date.now());
  r.timeoutInterval = 8;
  html = await r.loadString();
  if (!html || html.length < 10000) throw new Error("pagina incompleta");
  fm.writeString(copia, html);                 // aggiorna la copia
} catch (e) {
  if (fm.fileExists(copia)) html = fm.readString(copia);
}

const wv = new WebView();
if (html) {
  await wv.loadHTML(html, URL_APP);            // pronta prima di mostrarsi
  const q = args.queryParameters || {};
  if (/^[a-z0-9_.]+$/i.test(q.sl || "") && /^\d+$/.test(q.ev || "")) {
    try { await wv.evaluateJavaScript(`typeof apriPartita === "function" && apriPartita("${q.sl}", "${q.ev}")`); } catch (e) {}
  }
} else {
  await wv.loadHTML(`<meta name="viewport" content="width=device-width,initial-scale=1">
  <body style="margin:0;background:#070d1c;color:#eef3fb;font:17px -apple-system;padding:80px 24px;text-align:center">
  <h2>Calcio Hub non raggiungibile</h2><p>Controlla la connessione e riprova.</p></body>`);
}
await wv.present(true);
Script.complete();
