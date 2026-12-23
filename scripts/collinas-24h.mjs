import fs from "node:fs";
import {setTimeout as wait} from "node:timers/promises";
const url="https://www.weatherlink.com/embeddablePage/summaryData/84188d76edeb407e81ce85f30f479e54";
const folder="risultati";
fs.mkdirSync(folder,{recursive:true});
const clock=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Rome",dateStyle:"short",timeStyle:"medium"});
const num=v=>/^-?\d+([.,]\d+)?$/.test(String(v))?Number(String(v).replace(",",".")):null;
const fields=["Rain Rate", "60 Min Rain Total", "Rain Storm", "Wind Speed", "Wind Direction", "1 Min Avg Wind Speed", "1 Min Scalar Avg Wind Direction", "2 Min Avg Wind Speed", "2 Min High Wind Speed", "10 Min Avg Wind Speed", "10 Min High Wind Speed", "Solar Rad", "UV Index", "Temp", "Hum", "Dew Point", "Wet Bulb", "Heat Index", "Wind Chill", "THW Index", "THSW Index", "Barometer", "Bar Trend", "Absolute Pressure", "High Wind Speed Time", "High UV Index Time", "Low Wind Chill Time", "High Dew Point", "High Heat Index", "Low Temp", "Low Hum Time", "High Temp", "High Hum", "Low Dew Point Time", "High Wind Direction", "Low Hum", "High Heat Index Time", "Low Wet Bulb Time", "High UV Index", "High Hum Time", "High Solar Rad", "Low Wet Bulb", "Low Temp Time", "Low Dew Point", "High Temp Time", "High Wind Speed", "High Dew Point Time", "High Solar Rad Time", "Low Wind Chill", "High Bar Time", "Low Bar Time", "Low Bar", "High Bar"];
const part=Number(process.argv[2]);
const previous=part===1?{}:JSON.parse(fs.readFileSync(folder+"/report.json","utf8"));
if(!Number.isInteger(part)||part<1||part>6||(part>1&&previous.part!==part-1))throw Error("Sequenza non valida");
const start=previous.start??(Math.ceil((Date.now()-40000)/60000)*60000+40000);
const rows=previous.rows??[],checks=previous.checks??[],units=previous.units??{},intervals=previous.intervals_seconds??{};
const from=rows.length;
let aborted=false;
let last=rows.length?Date.parse(rows.at(-1).utc):0,errors=0;
function save(){
  const columns=[...new Set(rows.flatMap(r=>Object.keys(r)))];
  if(rows.length)fs.writeFileSync(folder+"/collinas.csv",[columns.join(","),...rows.map(r=>columns.map(k=>r[k]??"").join(","))].join("\n")+"\n");
  const minutes=new Set(rows.map(r=>Math.floor((Date.parse(r.utc)-start+40000)/60000)).filter(i=>i>=0&&i<part*240));
  const missing=Array.from({length:part*240},(_,i)=>i).filter(i=>!minutes.has(i)).map(i=>new Date(start-40000+i*60000).toISOString());
  const report={part,start,rows,missing,coverage:minutes.size/(part*240),attempts:checks.filter(c=>c.request).length,distinct:rows.length,duplicates:checks.filter(c=>c.status==="duplicate").length,intervals_seconds:intervals,units,checks};
  fs.writeFileSync(folder+"/report.json",JSON.stringify(report,null,2)+"\n");
}
for(let i=(part-1)*240;i<part*240;i++){
  const target=start+i*60000;
  await wait(Math.max(0,target-Date.now()));
  if(Date.now()>target+10000){checks.push({status:"runner_late",slot:i});continue;}
  const c={request:new Date().toISOString()};
  checks.push(c);
  let stop=false;
  try{
    const res=await fetch(url,{headers:{Accept:"application/json","User-Agent":"MeteoCollinas/1.0 (station owner test)"},signal:AbortSignal.timeout(10000),redirect:"manual"});
    if(res.status>=500)throw Error("server");
    if(!res.ok||!res.headers.get("content-type")?.includes("application/json")){
      stop=true;
      throw Error("stop_HTTP_"+res.status);
    }
    const d=await res.json(),t=Number(d.lastReceived);
    if(d.ownerName!=="Collinas"||!Number.isSafeInteger(t)||!Array.isArray(d.currConditionValues)||!d.currConditionValues.some(x=>x.sensorDataName==="Temp"))throw Error("stop_format");
    c.observation=new Date(t).toISOString();
    c.age_s=Math.round((Date.now()-t)/1000);
    if(c.age_s>300||c.age_s< -60)c.status="stale_or_clock";
    else if(t<=last)c.status=t===last?"duplicate":"out_of_order";
    else{
      const row={local_Rome:clock.format(t).replaceAll(",",""),utc:c.observation,age_s:c.age_s};
      for(const x of [...d.currConditionValues,...(d.highLowValues??[])]){
        const n=x.sensorDataName;
        if(!fields.includes(n))continue;
        const k=n.replaceAll(" ","_");
        const v=num(n.includes("Direction")||n==="Bar Trend"?x.value:x.convertedValue);
        row[k]=n.endsWith(" Time")?(v>0?new Date(v*1000).toISOString():null):v;
        units[k]=n.endsWith(" Time")?"UTC":n.includes("Direction")?"deg":n==="Bar Trend"?"raw":x.unitLabel;
      }
      for(const x of d.aggregatedValues??[])if(["Rain","ET"].includes(x.sensorDataName))for(const period of ["DAY","MONTH","YEAR"]){
        const k=x.sensorDataName+"_"+period;
        row[k]=num(x.convertedValues?.[period]);
        units[k]=x.unitLabel;
      }
      if(last){const dt=(t-last)/1000;intervals[dt]=(intervals[dt]??0)+1;}
      last=t;
      rows.push(row);
      c.status="ok";
    }
    errors=0;
  }catch(e){
    c.status=e.message.startsWith("stop_")?e.message:"network_or_format";
    if(++errors>=2||c.status.startsWith("stop_")||e instanceof SyntaxError)stop=true;
  }
  if(i%10===9||stop)save();
  console.log(i+1,c.status,c.observation??"",rows.length,"distinte");
  if(stop){aborted=true;break;}
}
save();
const report=JSON.parse(fs.readFileSync(folder+"/report.json"));
const summary="Blocco "+part+"/6 | minuti mancanti "+report.missing.length+" | tentativi "+report.attempts+" | distinti "+rows.length+" | intervalli in secondi "+JSON.stringify(intervals);
console.log(summary);
if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,summary+"\n");
if(aborted||rows.length===from)process.exitCode=1;
