import os,json,time,math,struct,urllib.request,urllib.parse,urllib.error,xml.etree.ElementTree as ET
from pathlib import Path
from datetime import datetime,timezone,timedelta
from zoneinfo import ZoneInfo
UTC=timezone.utc
ROME=ZoneInfo("Europe/Rome")
OUT=Path("data_raw/pearome/latest.json")
PREFIX="TOTAL_PRECIPITATION__GROUND_OR_WATER_SURFACE___"
FMT="%Y-%m-%dT%H.%M.%SZ"
def check(ok,reason):
    if not ok: raise ValueError(reason)
def uint(b):
    return int.from_bytes(b,"big")
def signed(b):
    v=uint(b)
    return -(v&32767) if v&32768 else v
def stamp(b):
    return datetime(uint(b[:2]),*b[2:7],tzinfo=UTC)
def decode(b,run,h,m):
    check(b[:4]==b"GRIB" and b[6:8]==bytes([0,2]) and b[-4:]==b"7777" and uint(b[8:16])==len(b),"GRIB2 non valido")
    i=16
    sections={}
    while i<len(b)-4:
        size=uint(b[i:i+4])
        check(5<=size<=len(b)-4-i and b[i+4] not in sections,"Sezioni GRIB non valide")
        sections[b[i+4]]=b[i:i+size]
        i+=size
    a,g,p,d,mask,values=[sections[k] for k in (1,3,4,5,6,7)]
    check(stamp(a[12:19])==run and uint(p[7:9])==11 and p[35]==m and p[36]==25,"Run o membro errato")
    check(stamp(p[37:44])==run+timedelta(hours=h) and p[17]==1 and uint(p[18:22])==h-1,"Scadenza errata")
    check(p[9]==1 and p[10] in (8,52) and p[22]==1 and p[44]==1 and uint(p[45:49])==0 and p[49]==1 and p[51]==1 and uint(p[52:56])==1,"Richiesto accumulo orario al suolo")
    check(uint(g[12:14])==0 and uint(g[6:10])==9 and uint(g[30:34])==uint(g[34:38])==3 and uint(g[38:42])==0,"Griglia inattesa")
    check(uint(g[46:50])+uint(g[55:59])==79300000 and uint(g[50:54])+uint(g[59:63])==17700000 and uint(g[63:67])==uint(g[67:71])==25000,"Centro diverso da Collinas")
    check(uint(d[9:11])==0 and mask[5] in (0,255),"Compressione non supportata")
    bitmap=511 if mask[5]==255 else uint(mask[6:8])>>7
    check(bitmap&16 and bitmap.bit_count()==uint(d[5:9]),"Cella centrale assente")
    bits=d[19]
    offset=(bitmap>>5).bit_count()*bits
    data=values[5:]
    check(bits<=32 and len(data)*8>=bits*bitmap.bit_count(),"Dati incompleti")
    packed=(uint(data)>>(len(data)*8-offset-bits))&((1<<bits)-1)
    mm=(struct.unpack(">f",d[11:15])[0]+packed*2.0**signed(d[15:17]))*10.0**(-signed(d[17:19]))
    check(math.isfinite(mm) and 0<=mm<=500,"Accumulo fuori intervallo")
    return mm
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args): return None
client=urllib.request.build_opener(NoRedirect)
calls=0
last=0
def request(member,action,params):
    global calls,last
    url=f"https://public-api.meteofrance.fr/public/pearome/1.0/wcs/MF-NWP-HIGHRES-PEARO{member:03d}-0025-FRANCE-WCS/{action}?"
    url+=urllib.parse.urlencode(dict(service="WCS",version="2.0.1",**params),doseq=True)
    req=urllib.request.Request(url,headers={"apikey":os.environ["MF_API_KEY"]})
    for trial in range(3):
        check(calls<1350,"Limite richieste raggiunto")
        time.sleep(max(0,last+2.1-time.monotonic()))
        last=time.monotonic()
        calls+=1
        try:
            with client.open(req,timeout=20) as res:
                limit=4000000 if action=="GetCapabilities" else 8192
                b=res.read(limit+1)
                check(len(b)<=limit,"Risposta troppo grande")
                return b
        except urllib.error.HTTPError as e:
            if trial==2 or e.code not in (429,500,502,503,504): raise
            delay=e.headers.get("Retry-After","")
            time.sleep(max(65,int(delay) if delay.isdigit() else 0))
        except (urllib.error.URLError,TimeoutError):
            if trial==2: raise
            time.sleep(10)
def compact(run,rows):
    check(len(rows)==51 and all(len(r)==25 for r in rows),"Ensemble incompleto")
    probabilities={}
    for width in (1,3,6,23,24,25):
        probabilities[str(width)]=[4*sum(math.fsum(v)>=0.2-1e-9 for v in zip(*rows[i:i+width])) for i in range(52-width)]
    return dict(version=1,run=int(run.timestamp()),members=25,threshold=0.2,lat=39.65,lon=8.85,probabilities=probabilities)
def main():
    check(os.environ.get("MF_API_KEY","").strip(),"Secret MF_API_KEY mancante")
    mode=os.getenv("PEAROME_MODE","test")
    check(mode in ("test","full","publish"),"Modalità errata")
    now=datetime.now(UTC)
    root=ET.fromstring(request(0,"GetCapabilities",{"language":"eng"}))
    ids=[e.text for e in root.iter() if e.tag.split("}")[-1]=="CoverageId" and (e.text or "").startswith(PREFIX) and e.text.endswith("_PT1H")]
    run=max(datetime.strptime(x[len(PREFIX):-5],FMT).replace(tzinfo=UTC) for x in ids)
    check(timedelta(0)<=now-run<timedelta(hours=12),"Run non recente")
    if mode=="publish" and OUT.exists() and json.loads(OUT.read_text())["run"]>=run.timestamp():
        print("Run già elaborato")
        return
    rows=[]
    hours=range(1,52) if mode!="test" else [min(51,int((now-run).total_seconds()/3600)+2)]
    for h in hours:
        params={"coverageid":PREFIX+run.strftime(FMT)+"_PT1H","subset":[f"time({h*3600})","lat(39.625,39.675)","long(8.825,8.875)"],"format":"application/wmo-grib"}
        values=[decode(request(m,"GetCoverage",params),run,h,m) for m in range(25)]
        rows.append(values)
        print(run.isoformat(),"+",h,"fine ora",(run+timedelta(hours=h)).astimezone(ROME).isoformat(),"P >= 0.2 mm",4*sum(v>=0.2 for v in values),"%", "min/max",min(values),max(values),flush=True)
    if mode=="test": return
    payload=json.dumps(compact(run,rows),separators=(",",":"))
    print("Richieste",calls,"JSON byte",len(payload))
    if mode=="publish":
        OUT.parent.mkdir(parents=True,exist_ok=True)
        tmp=OUT.with_suffix(".tmp")
        tmp.write_text(payload,encoding="utf-8")
        tmp.replace(OUT)
if __name__=="__main__": main()