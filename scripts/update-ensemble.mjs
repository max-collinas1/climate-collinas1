import fs from 'node:fs/promises';
import path from 'node:path';
const dir='data_raw/ensemble';
const models=[['ifs','ecmwf_ifs025_ensemble',15],['aifs','ecmwf_aifs025_ensemble',15],['gefs','ncep_gefs_seamless',15],['aigefs','ncep_aigefs025',16],['gem','cmc_gem_geps',16],['icon','dwd_icon_global_eps',7]];
const vars=['temperature_2m','temperature_850hPa','precipitation','geopotential_height_500hPa','pressure_msl','wind_speed_10m','wind_gusts_10m','snowfall','dew_point_2m'];
await fs.mkdir(dir,{recursive:true});
async function latest(id,model){
  const domains=id==='gefs'?['ncep_gefs025','ncep_gefs05']:[id==='icon'?'dwd_icon_global_eps_native':model];
  const runs=await Promise.all(domains.map(async domain=>{
    const r=await fetch('https://api.open-meteo.com/data/'+domain+'/static/meta.json',{signal:AbortSignal.timeout(20000),cache:'no-store'});
    if(!r.ok)throw Error(domain+' metadata HTTP '+r.status);
    const m=await r.json(),t=m.last_run_initialisation_time,a=m.last_run_availability_time;
    if(!Number.isSafeInteger(t)||t%21600!==0||t*1000>Date.now()||Date.now()-t*1000>48*3600000||!Number.isFinite(a)||a<t)throw Error(domain+' metadati non validi o scaduti');
    if(!Number.isFinite(m.data_end_time)||m.data_end_time<=t)throw Error('Fine corsa mancante');
    return [t,a,m.last_run_modification_time,m.data_end_time];
  }));
  if(runs.some(([t,a])=>t!==runs[0][0]||a*1000+600000>Date.now()))return null;
  return runs;
}
const deterministic={ifs:'ecmwf_ifs025',aifs:'ecmwf_aifs025',gefs:'gfs_global',aigefs:'ncep_aigfs025',gem:'gem_global',icon:'icon_global'};
function aggregate(v,a,i,t,start){if(v==='precipitation'||v==='snowfall'||v==='wind_gusts_10m'){if(t===start||i<2)return null;const w=a.slice(i-2,i+1);return w.every(Number.isFinite)?(v==='wind_gusts_10m'?Math.max(...w):Math.round(w.reduce((s,x)=>s+x,0)*100)/100):null;}return Number.isFinite(a[i])?a[i]:null;}
async function principal(id,run,data){const model=deterministic[id];const start=run*1000;const last=Math.max(start,...Object.values(data).map(d=>d.time.at(-1)||start));const q=new URLSearchParams({latitude:'39.63836',longitude:'8.84322',models:model,run:new Date(start).toISOString().slice(0,16),hourly:Object.keys(data).join(','),timezone:'GMT',wind_speed_unit:'kmh',forecast_days:String(Math.min(16,Math.floor((last-start)/86400000)+1))});const r=await fetch('https://single-runs-api.open-meteo.com/v1/forecast?'+q,{signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error('Principale HTTP '+r.status);const h=(await r.json()).hourly;if(!Array.isArray(h?.time))throw Error('Principale senza asse temporale');const times=h.time.map(t=>Date.parse(t+'Z'));if(!times.includes(start)||times.some((t,i)=>!Number.isFinite(t)||(i&&t-times[i-1]!==3600000)))throw Error('Asse principale non valido');const lookup=new Map(times.map((t,i)=>[t,i]));let count=0;for(const [v,d] of Object.entries(data)){if(!Array.isArray(h[v])||h[v].length!==times.length)continue;const values=d.time.map(t=>lookup.has(t)?aggregate(v,h[v],lookup.get(t),t,start):null);if(values.some(Number.isFinite)){d.principal=values;count++;}}return count;}
let failures=0,success=0;
for(const [id,model,days] of models){
  try{
    const meta=await latest(id,model);
    if(!meta){console.log(id,'sincronizzazione in corso');continue;}
    const run=meta[0][0],start=run*1000;
    const file=path.join(dir,id+'.json');
    let previous=null;
    try{previous=JSON.parse(await fs.readFile(file,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
    if(previous?.runInitialisationTime>run)throw Error('Metadati arretrati');
    if(previous?.version===5&&previous.runInitialisationTime===run&&JSON.stringify(previous.meta)===JSON.stringify(meta)){
      const hasPrincipal=d=>Array.isArray(d?.principal)&&d.principal.some(Number.isFinite);
      const hasAny=Object.values(previous.data).some(hasPrincipal);
      const needsPrincipal=previous.features!==2||!hasAny||(id==='ifs'&&['temperature_850hPa','geopotential_height_500hPa'].some(v=>previous.data[v]&&!hasPrincipal(previous.data[v])));
      if(!needsPrincipal){console.log(id,'invariato');continue;}
      const before=JSON.stringify(previous.data);
      try{await principal(id,run,previous.data);}catch(e){console.warn(id,e.message);}
      const principalCount=Object.values(previous.data).filter(hasPrincipal).length;
      if(previous.features!==2||JSON.stringify(previous.data)!==before){
        const payload={...previous,features:2,principalCount,updatedAt:new Date().toISOString()};
        await fs.writeFile(file+'.tmp',JSON.stringify(payload));
        await fs.rename(file+'.tmp',file);
      }
      console.log(id,'principale: '+principalCount+'/'+Object.keys(previous.data).length+' parametri; ensemble invariato');
      continue;
    }
    const query=new URLSearchParams({past_days:'2',latitude:'39.63836',longitude:'8.84322',models:model,forecast_days:String(days),hourly:vars.join(','),timezone:'GMT'});
    let response=await fetch('https://ensemble-api.open-meteo.com/v1/ensemble?'+query,{signal:AbortSignal.timeout(90000)});
    if(response.status===400){query.set('hourly',vars.filter(v=>v!=='wind_gusts_10m').join(','));response=await fetch('https://ensemble-api.open-meteo.com/v1/ensemble?'+query,{signal:AbortSignal.timeout(90000)});}
    if(!response.ok)throw Error('HTTP '+response.status+' '+(await response.text()).slice(0,300));
    const raw=await response.json();
    const h=raw.hourly;
    if(!Array.isArray(h?.time)||h.time.length<24)throw Error('Asse temporale non valido');
    const time=h.time.map(t=>Date.parse(t+'Z'));
    if(time.some((t,i)=>!Number.isFinite(t)||(i>0&&t-time[i-1]!==3600000)))throw Error('Intervalli temporali non validi');
    if(!time.includes(start))throw Error('Inizio corsa assente');
    const data={};
    for(const v of vars){
      const keys=Object.keys(h).filter(k=>k===v||new RegExp('^'+v+'_member\\d+$').test(k)).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
      const members=keys.filter(k=>Array.isArray(h[k])&&h[k].length===time.length&&h[k].some(Number.isFinite));
      if(members.length<2)continue;
      const indices=time.map((t,i)=>i).filter(i=>time[i]>=start&&time[i]<meta.at(-1)[3]*1000&&time[i]<=start+days*86400000&&(time[i]-start)%10800000===0);
      data[v]={members:members.map(k=>k===v?'Controllo':k.split('_member')[1]),time:indices.map(i=>time[i]),values:members.map(k=>indices.map(i=>{
        return aggregate(v,h[k],i,time[i],start);
      }))};
    }
    if(!data.temperature_2m||!data.precipitation)throw Error('Parametri essenziali mancanti');
    for(const v of ['temperature_2m','precipitation']){
      const d=data[v];
      if(!d.time.some((t,i)=>t>=Date.now()+86400000&&d.values.every(a=>Number.isFinite(a[i]))))throw Error(v+' previsione incompleta');
    }
    if(JSON.stringify(await latest(id,model))!==JSON.stringify(meta))throw Error('Corsa cambiata durante il download');
    let principalCount=0;
    try{principalCount=await principal(id,run,data);}catch(e){console.warn(id,e.message);}
    const payload={version:5,features:2,principalCount,stepHours:3,runInitialisationTime:run,meta,id,model,updatedAt:new Date().toISOString(),latitude:raw.latitude,longitude:raw.longitude,elevation:raw.elevation,data};
    await fs.writeFile(file+'.tmp',JSON.stringify(payload));
    await fs.rename(file+'.tmp',file);
    success++;console.log(id,new Date(start).toISOString(),Object.keys(data).join(','),Buffer.byteLength(JSON.stringify(payload))+' byte');
  }catch(e){failures++;console.error("::warning::"+id,e.message);}
  await new Promise(r=>setTimeout(r,1500));
}
if(failures&&!success)process.exitCode=1;