"""Aggiorna fm-giocatori.json e fm-allenatori.json (+ foto/coach): abbina i giocatori ESPN ai ritratti FotMob (squadre dei campionati principali).
Uso: python3 strumenti/aggiorna_foto_giocatori.py"""
import json,urllib.request,ssl,os,concurrent.futures as cf,time,re,unicodedata,difflib
ca=os.path.expanduser('~/.ccr/ca-bundle.crt')
ctx=ssl.create_default_context(cafile=ca) if os.path.exists(ca) else ssl.create_default_context()
def get(u):
    for k in range(3):
        try:
            r=urllib.request.Request(u,headers={'User-Agent':'Mozilla/5.0'}); return json.load(urllib.request.urlopen(r,context=ctx,timeout=30))
        except Exception as e: err=e; time.sleep(1.5)
    raise err
def norm(s): return re.sub(r'[^a-z]+',' ',unicodedata.normalize('NFD',s or '').encode('ascii','ignore').decode().lower()).strip()
L={55:'ita.1',86:'ita.2',47:'eng.1',48:'eng.2',87:'esp.1',140:'esp.2',54:'ger.1',146:'ger.2',53:'fra.1',110:'fra.2',57:'ned.1',61:'por.1',64:'sco.1'}
API='https://site.api.espn.com/apis/site/v2/sports/soccer'
def fm_teams(lid):
    d=get(f'https://www.fotmob.com/api/data/tltable?leagueId={lid}'); t={}
    def walk(o):
        if isinstance(o,dict):
            if 'id' in o and 'name' in o and ('pts' in o or 'played' in o): t[o['id']]=o['name']
            for v in o.values(): walk(v)
        elif isinstance(o,list):
            for v in o: walk(v)
    walk(d); return t
def fm_squad(tid):
    d=get(f'https://www.fotmob.com/api/data/teams?id={tid}'); out=[]
    for g in ((d.get('squad') or {}).get('squad') or []):
        if g.get('title')=='coach':
            for m in g.get('members',[])[:1]: COACHES[str(m['id'])]=m['name']
            continue
        for m in g.get('members',[]): out.append((m['id'],m['name'],m.get('shirtNumber')))
    return out
def espn_teams(s):
    d=get(f'{API}/{s}/teams'); return [(t['team']['id'],t['team']['displayName'],t['team'].get('shortDisplayName','')) for t in d['sports'][0]['leagues'][0]['teams']]
def espn_roster(s,tid):
    d=get(f'{API}/{s}/teams/{tid}/roster'); return [(a['id'],a.get('fullName') or a.get('displayName'),a.get('jersey'),a.get('lastName','')) for a in d.get('athletes',[])]
mp={}; stats={}; COACHES={}
def do_team(s,et,ft):
    try: er=espn_roster(s,et[0]); fs=fm_squad(ft)
    except Exception as e: return 0,0
    fn={}; 
    for i,n,j in fs: fn.setdefault(norm(n),[]).append(i)
    ok=0
    for aid,n,j,ln in er:
        k=norm(n); hit=None
        if k in fn and len(fn[k])==1: hit=fn[k][0]
        else:
            t=k.split()
            c=[i for i,n2,j2 in fs if (lambda u:(all(x in u for x in t) or all(x in t for x in u)) and len(min(t,u,key=len))>=1 and u[-1:]==t[-1:] )(norm(n2).split())]
            if len(c)==1: hit=c[0]
            else:
                sur=norm(ln).split()[-1:] if ln else t[-1:]
                c=[i for i,n2,j2 in fs if norm(n2).split()[-1:]==sur]
                if len(c)==1: hit=c[0]
                elif j: 
                    c=[i for i,n2,j2 in fs if str(j2)==str(j) and (set(norm(n2).split())&set(t))]
                    if len(c)==1: hit=c[0]
        if hit: mp[str(aid)]=hit; ok+=1
    return ok,len(er)
for lid,s in L.items():
    try: ft=fm_teams(lid); et=espn_teams(s)
    except Exception as e: print(s,'ERR',e); continue
    fnames={norm(v):k for k,v in ft.items()}
    pairs=[]
    for e in et:
        cand=difflib.get_close_matches(norm(e[1]),fnames,1,0.5) or difflib.get_close_matches(norm(e[2]),fnames,1,0.5)
        if cand: pairs.append((e,fnames[cand[0]]))
    with cf.ThreadPoolExecutor(6) as ex: r=list(ex.map(lambda p:do_team(s,*p),pairs))
    stats[s]=(len(et),len(pairs),sum(x[0] for x in r),sum(x[1] for x in r)); print(s,stats[s],flush=True)
# unisce con l'elenco esistente: i giocatori già noti restano, i nuovi si aggiungono
import pathlib
dst=pathlib.Path(__file__).resolve().parent.parent/'fm-giocatori.json'
old=json.load(open(dst)) if dst.exists() else {}
if len(mp) < 3000: print('Troppo pochi giocatori trovati (',len(mp),'): elenco NON aggiornato'); raise SystemExit(1)
new={**old,**mp}; added=len(set(new)-set(old)); changed=sum(1 for k in mp if k in old and old[k]!=mp[k])
json.dump(dict(sorted(new.items())),open(dst,'w'),separators=(',',':'))
print(f'fm-giocatori.json: {len(new)} giocatori ({added} nuovi, {changed} cambiati)')

# --- allenatori: nuove facce in foto/coach/ID.png ed elenco fm-allenatori.json (nome normalizzato -> id) ---
base=dst.parent; cdst=base/'fm-allenatori.json'; cdir=base/'foto'/'coach'; cdir.mkdir(parents=True,exist_ok=True)
cold=json.load(open(cdst)) if cdst.exists() else {}
cnew=dict(cold); nuovi=0
for cid,name in COACHES.items():
    f=cdir/f'{cid}.png'
    if not f.exists():
        try:
            r=urllib.request.Request(f'https://images.fotmob.com/image_resources/playerimages/{cid}.png',headers={'User-Agent':'Mozilla/5.0'})
            b=urllib.request.urlopen(r,context=ctx,timeout=30).read()
            if len(b)>2000: f.write_bytes(b)
        except Exception: pass
    if f.exists():
        k=norm(name)
        if cnew.get(k)!=int(cid): nuovi+=1
        cnew[k]=int(cid)
if len(COACHES)>=150:
    json.dump(dict(sorted(cnew.items())),open(cdst,'w'),separators=(',',':'))
    print(f'fm-allenatori.json: {len(cnew)} allenatori ({nuovi} nuovi o cambiati)')
else: print('Allenatori trovati troppo pochi (',len(COACHES),'): elenco allenatori NON aggiornato')
