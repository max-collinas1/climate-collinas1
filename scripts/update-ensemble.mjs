import fs from 'node:fs/promises';
import path from 'node:path';
const dir='data_raw/ensemble';
const models=[['ifs','ecmwf_ifs025_ensemble',15],['aifs','ecmwf_aifs025_ensemble',15],['gefs','ncep_gefs_seamless',15],['aigefs','ncep_aigefs025',16],['gem','cmc_gem_geps',16],['icon','dwd_icon_global_eps',7]];
const vars=['temperature_2m','temperature_850hPa','precipitation','geopotential_height_500hPa','pressure_msl','wind_speed_10m','snowfall','dew_point_2m'];
await fs.mkdir(dir,{recursive:true});
let failures=0;
for(const [id,model,days] of models){
  try{
    const query=new URLSearchParams({latitude:'39.63836',longitude:'8.84322',models:model,forecast_days:String(days),hourly:vars.join(','),timezone:'GMT'});
    const response=await fetch('https://ensemble-api.open-meteo.com/v1/ensemble?'+query,{signal:AbortSignal.timeout(90000)});
    if(!response.ok)throw Error('HTTP '+response.status+' '+(await response.text()).slice(0,300));
    const raw=await response.json();
    const h=raw.hourly;
    if(!Array.isArray(h?.time)||h.time.length<24)throw Error('Asse temporale non valido');
    const time=h.time.map(t=>Date.parse(t+'Z'));
    if(time.some((t,i)=>!Number.isFinite(t)||(i>0&&t-time[i-1]!==3600000)))throw Error('Intervalli temporali non validi');
    const data={};
    for(const v of vars){
      const keys=Object.keys(h).filter(k=>k===v||new RegExp('^'+v+'_member\\d+$').test(k)).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
      const members=keys.filter(k=>Array.isArray(h[k])&&h[k].length===time.length&&h[k].some(Number.isFinite));
      if(members.length<2)continue;
      const indices=time.map((t,i)=>i).filter(i=>new Date(time[i]).getUTCHours()%6===0);
      data[v]={members:members.map(k=>k===v?'Controllo':k.split('_member')[1]),time:indices.map(i=>time[i]),values:members.map(k=>indices.map(i=>{
        if(v==='precipitation'||v==='snowfall'){
          if(i<5)return null;
          const a=h[k].slice(i-5,i+1);
          return a.every(Number.isFinite)?Math.round(a.reduce((s,x)=>s+x,0)*100)/100:null;
        }
        return Number.isFinite(h[k][i])?h[k][i]:null;
      }))};
    }
    if(!data.temperature_2m||!data.precipitation)throw Error('Parametri essenziali mancanti');
    const now=Date.now();
    if(time.at(-1)<now+86400000)throw Error('Previsione scaduta');
    const file=path.join(dir,id+'.json');
    let previous=null;
    try{previous=JSON.parse(await fs.readFile(file,'utf8'));}catch{}
    if(previous&&JSON.stringify(previous.data)===JSON.stringify(data)){console.log(id,'invariato');continue;}
    const payload={version:1,id,model,updatedAt:new Date().toISOString(),latitude:raw.latitude,longitude:raw.longitude,elevation:raw.elevation,data};
    await fs.writeFile(file+'.tmp',JSON.stringify(payload));
    await fs.rename(file+'.tmp',file);
    console.log(id,Object.keys(data).join(','),Buffer.byteLength(JSON.stringify(payload))+' byte');
  }catch(e){failures++;console.error(id,e.message);}
  await new Promise(r=>setTimeout(r,1500));
}
if(failures)process.exitCode=1;