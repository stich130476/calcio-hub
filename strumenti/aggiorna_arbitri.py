"""Aggiorna arbitri.json: l'arbitro designato per le partite dei prossimi giorni (e di ieri), preso dalle pagine
pubbliche delle partite su FotMob e abbinato alle partite ESPN dell'app (stessa ora di inizio e squadre simili).
Uso: python3 strumenti/aggiorna_arbitri.py            (gira ogni notte con l'aggiornamento dell'Inter U23)
Formato: { "aggiornato": "AAAA-MM-GG", "partite": { "<id partita ESPN>": { "n": nome, "id": id FotMob, "c": codice paese, "d": data } } }
La foto si carica nell'app da https://images.fotmob.com/image_resources/playerimages/<id>.png"""
import json, urllib.request, ssl, os, re, time, unicodedata, difflib, datetime as dt, pathlib, concurrent.futures as cf
ca = os.path.expanduser('~/.ccr/ca-bundle.crt')
ctx = ssl.create_default_context(cafile=ca) if os.path.exists(ca) else ssl.create_default_context()
def fetch(u, js=True):
    err = None
    for k in range(3):
        try:
            r = urllib.request.Request(u, headers={'User-Agent': 'Mozilla/5.0'})
            b = urllib.request.urlopen(r, context=ctx, timeout=30).read().decode('utf-8', 'replace')
            return json.loads(b) if js else b
        except Exception as e:
            err = e; time.sleep(1.5)
    raise err
def nextdata(html):
    m = re.search(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', html, re.S)
    return json.loads(m.group(1)) if m else {}
def norm(s): return re.sub(r'[^a-z]+', ' ', unicodedata.normalize('NFD', s or '').encode('ascii', 'ignore').decode().lower()).strip()
# campionati e coppe dell'app: id FotMob -> codice ESPN
L = {55:'ita.1', 86:'ita.2', 47:'eng.1', 48:'eng.2', 87:'esp.1', 140:'esp.2', 54:'ger.1', 146:'ger.2', 53:'fra.1', 110:'fra.2',
     57:'ned.1', 61:'por.1', 40:'bel.1', 64:'sco.1', 59:'nor.1', 42:'uefa.champions', 73:'uefa.europa', 10216:'uefa.europa.conf',
     141:'ita.coppa_italia', 132:'eng.fa', 133:'eng.league_cup', 138:'esp.copa_del_rey', 209:'ger.dfb_pokal', 134:'fra.coupe_de_france',
     235:'ned.cup', 186:'por.taca.portugal', 137:'sco.tennents', 180:'sco.cis'}
API = 'https://site.api.espn.com/apis/site/v2/sports/soccer'
oggi = dt.datetime.now(dt.timezone.utc)
da, a = oggi - dt.timedelta(days=1), oggi + dt.timedelta(days=4)
dst = pathlib.Path(__file__).resolve().parent.parent / 'arbitri.json'
old = json.load(open(dst)) if dst.exists() else {}
P = dict(old.get('partite', {}))
# tieni solo le ultime due settimane
limite = (oggi - dt.timedelta(days=14)).strftime('%Y-%m-%d')
P = {k: v for k, v in P.items() if v.get('d', '9999') >= limite}

def fm_matches(lid):
    d = nextdata(fetch(f'https://www.fotmob.com/leagues/{lid}/fixtures', js=False))
    out = []
    def walk(o):
        if isinstance(o, dict):
            if o.get('pageUrl', '').startswith('/matches/') and isinstance(o.get('home'), dict) and isinstance(o.get('away'), dict):
                t = ((o.get('status') or {}).get('utcTime')) or o.get('utcTime')
                if t: out.append((o['pageUrl'], t, o['home'].get('name', ''), o['away'].get('name', '')))
            for v in o.values(): walk(v)
        elif isinstance(o, list):
            for v in o: walk(v)
    walk(d)
    seen = set(); uniq = []
    for m in out:
        if m[0] not in seen: seen.add(m[0]); uniq.append(m)
    return uniq
def fm_referee(page):
    d = nextdata(fetch('https://www.fotmob.com' + page.split('#')[0], js=False))
    s = json.dumps(d)
    i = s.find('"Referee": {')
    if i < 0: return None
    r = json.JSONDecoder().raw_decode(s[i + len('"Referee": '):])[0]
    return {'n': r.get('text'), 'id': r.get('id'), 'c': r.get('countryCode')} if r.get('text') else None
esp_cache = {}
def espn_day(sl, day):
    k = (sl, day)
    if k not in esp_cache:
        try: esp_cache[k] = fetch(f'{API}/{sl}/scoreboard?dates={day}').get('events', [])
        except Exception: esp_cache[k] = []
    return esp_cache[k]
def espn_id(sl, utc, h, aw):
    t = dt.datetime.fromisoformat(utc.replace('Z', '+00:00'))
    best, score = None, 0
    for day in {(t - dt.timedelta(hours=2)).strftime('%Y%m%d'), t.strftime('%Y%m%d')}:
        for e in espn_day(sl, day):
            et = dt.datetime.fromisoformat(e['date'].replace('Z', '+00:00'))
            if abs((et - t).total_seconds()) > 3 * 3600: continue
            cs = (e.get('competitions') or [{}])[0].get('competitors', [])
            nm = {c.get('homeAway'): norm((c.get('team') or {}).get('displayName', '')) for c in cs}
            sc = difflib.SequenceMatcher(None, nm.get('home', ''), norm(h)).ratio() + difflib.SequenceMatcher(None, nm.get('away', ''), norm(aw)).ratio()
            if sc > score: best, score = e['id'], sc
    return best if score >= 0.9 else None
nuovi = 0; prove = {}
for lid, sl in L.items():
    try: ms = fm_matches(lid)
    except Exception as e: print(sl, 'ERR fixtures', e); continue
    vic = [m for m in ms if da <= dt.datetime.fromisoformat(m[1].replace('Z', '+00:00')) <= a]
    todo = []
    for page, utc, h, aw in vic:
        eid = espn_id(sl, utc, h, aw)
        if eid and eid not in P: todo.append((eid, page, utc))
    with cf.ThreadPoolExecutor(5) as ex:
        res = list(ex.map(lambda x: (x, fm_referee(x[1])), todo))
    trovati = 0
    for (eid, page, utc), ref in res:
        if ref:
            ref['d'] = utc[:10]; P[eid] = ref; nuovi += 1; trovati += 1
    prove[sl] = (len(vic), len(todo), trovati)
    print(sl, 'partite vicine', len(vic), 'da cercare', len(todo), 'arbitri trovati', trovati, flush=True)
json.dump({'aggiornato': oggi.strftime('%Y-%m-%d'), 'partite': dict(sorted(P.items()))}, open(dst, 'w'), ensure_ascii=False, separators=(',', ':'))
print(f'arbitri.json: {len(P)} partite ({nuovi} nuove)')
