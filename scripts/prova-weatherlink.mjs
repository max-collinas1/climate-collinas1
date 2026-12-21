import fs from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {setTimeout as wait} from "node:timers/promises";
const url="https://www.weatherlink.com/embeddablePage/getData/865c69d0529a4b2d907ab00a67d2935d";
const clock=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Rome",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});
const cols="date,time,temp_c,dewpoint_c,rh_pct,wind_dir_txt,wind_kmh,gust_kmh,wind_dir_deg,press_hpa,rain_rate_mmph,rain_acc_mm,uv,solar_wm2,key,value,source_utc,fetch_utc,interval_s,rain_delta_mm,rain_rate_mean_mmph,gust_day_max_kmh,gust_at_utc,temp_day_min_c,temp_min_at_utc,temp_day_max_c,temp_max_at_utc".split(",");
const dirs="N NNE NE ENE E ESE SE SSE S SSO SO OSO O ONO NO NNO".split(" ");
const iso=t=>new Date(t).toISOString();
function num(v,min=-Infinity,max=Infinity){
  if(typeof v!=="number"&&(typeof v!=="string"||!/^[-+]?\d+(?:[.,]\d+)?$/.test(v.trim())))return null;
  const n=Number(String(v).trim().replace(",","."));
  return Number.isFinite(n)&&n>=min&&n<=max?n:null;
}
const timestamp=v=>num(v,1000000000000,9999999999999);
const stamp=v=>timestamp(v)?iso(timestamp(v)):null;
export function sample(d,now,prev){
  if(!d||d.noAccess||d.timeZoneId!=="Europe/Rome"||!/^Collinas\b/i.test(d.systemLocation)||!["&deg;C","°C","C"].includes(d.tempUnits)||d.rainUnits!=="mm"||d.windUnits!=="km/h"||d.barometerUnits!=="hPa")throw Error("schema_o_unita");
  const t=timestamp(d.lastReceived);
  if(!t||t>now+30000||t<now-300000)throw Error("orario_non_valido_o_vecchio");
  if(prev&&t<=Date.parse(prev.source_utc))throw Error(t===Date.parse(prev.source_utc)?"duplicato":"fuori_ordine");
  const [date,hhmmss]=clock.format(t).split(" ");
  const dir=num(d.windDirection,0,360),rain=num(d.rain,0),temp=num(d.temperature,-80,70);
  if(temp===null&&rain===null)throw Error("dati_assenti");
  const dt=prev?(t-Date.parse(prev.source_utc))/1000:null;
  const ok=prev&&date===prev.date&&dt>=30&&dt<=90&&rain!==null&&prev.rain_acc_mm!==null&&rain>=prev.rain_acc_mm;
  const delta=ok?Number((rain-prev.rain_acc_mm).toFixed(4)):null;
  return {date,time:hhmmss.slice(0,5),temp_c:temp,rh_pct:num(d.humidity,0,100),wind_dir_txt:dir===null?null:dirs[Math.round(dir/22.5)%16],wind_kmh:num(d.wind,0),wind_dir_deg:dir,press_hpa:num(d.barometer,800,1100),rain_acc_mm:rain,source_utc:iso(t),fetch_utc:iso(now),interval_s:dt,rain_delta_mm:delta,rain_rate_mean_mmph:ok?Number((delta*3600/dt).toFixed(3)):null,gust_day_max_kmh:num(d.gust,0),gust_at_utc:stamp(d.gustAt),temp_day_min_c:num(d.loTemp,-80,70),temp_min_at_utc:stamp(d.loTempDate),temp_day_max_c:num(d.hiTemp,-80,70),temp_max_at_utc:stamp(d.hiTempDate)};
}
export async function collect({request=fetch,sleep=wait,now=Date.now}={}){
  const start=now(),rows=[],checks=[];
  const folder=path.join("data_raw","weatherlink-test",iso(start).replace(/[:.]/g,"-"));
  fs.mkdirSync(folder,{recursive:true});
  for(let i=0;i<16;i++){
    const target=start+60000*i;
    await sleep(Math.max(0,target-now()));
    const entry={at:iso(now())};
    checks.push(entry);
    let stop=false;
    try{
      if(now()-target>15000)throw Error("ritardo_runner");
      const res=await request(url,{headers:{Accept:"application/json"},signal:AbortSignal.timeout(12000),redirect:"error",cache:"no-store"});
      if(!res.ok){
        stop=res.status>=400&&res.status<500;
        throw Error("HTTP_"+res.status);
      }
      if(!res.headers.get("content-type")?.includes("application/json")){stop=true;throw Error("risposta_non_json");}
      const d=await res.json();
      entry.source_utc=stamp(d?.lastReceived);
      const row=sample(d,now(),rows.at(-1));
      rows.push(row);
      entry.status="ok";
      const file=path.join(folder,row.date+".csv");
      if(!fs.existsSync(file))fs.writeFileSync(file,cols.join(",")+"\n");
      fs.appendFileSync(file,cols.map(c=>row[c]??"").join(",")+"\n");
    }catch(e){
      if(e.code&&typeof e.code==="string"&&e.code.startsWith("E"))throw e;
      entry.status=/^(HTTP_\d+|duplicato|fuori_ordine|orario_non_valido_o_vecchio|dati_assenti|ritardo_runner|schema_o_unita|risposta_non_json)$/.test(e.message)?e.message:"errore_richiesta";
      if(entry.status==="schema_o_unita")stop=true;
    }
    console.log(i+1,entry.at,entry.status,entry.source_utc??"");
    if(stop)break;
  }
  const report={station:"Collinas",start:iso(start),end:iso(now()),attempts:checks.length,unique:rows.length,duplicates:checks.filter(c=>c.status==="duplicato").length,intervals_60s:rows.filter(r=>r.interval_s===60).length,intervals_over_90s:rows.filter(r=>r.interval_s>90).length,rain_intervals:rows.filter(r=>r.rain_delta_mm>0).length,checks};
  fs.writeFileSync(path.join(folder,"report.json"),JSON.stringify(report,null,2)+"\n");
  console.log("Campioni distinti",report.unique,"su",report.attempts);
  return report;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const r=await collect();
  if(r.unique<2||r.attempts!==16)process.exitCode=1;
}
