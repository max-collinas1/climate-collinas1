import Head from 'next/head';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import {useEffect,useMemo,useState} from 'react';
import SiteLayout from '../components/SiteLayout';
import SiteHeader from '../components/SiteHeader';
const Chart=dynamic(()=>import('echarts-for-react'),{ssr:false});
function makeChartToolbox({ filename, isMobile }) {
  return {
    feature: {
      restore: { title: "Ripristina" },
      saveAsImage: {
        type: "png",
        name: filename,
        backgroundColor: "#ffffff",
        pixelRatio: 2,
        title: "Salva grafico",
      },
    },
    left: isMobile ? undefined : 14,
    right: isMobile ? 5 : undefined,
    top: isMobile ? 5 : 12,
    itemSize: isMobile ? 14 : 17,
    itemGap: isMobile ? 7 : 9,
    iconStyle: {
      borderColor: "#64748b",
      borderWidth: 1.3,
    },
    emphasis: {
      iconStyle: {
        borderColor: "#2563eb",
      },
    },
  };
}
function makePeriodDataZoom() {
  return [
    {
      type: "inside",
      xAxisIndex: 0,
      filterMode: "none",
      zoomOnMouseWheel: true,
      moveOnMouseWheel: true,
      moveOnMouseMove: true,
    },
  ];
}
function makeArchiveToolbox({ filename, isMobile, yAxisCount = 1 }) {
  const base = makeChartToolbox({ filename, isMobile });
  if (isMobile) return { ...base, left: undefined, right: 5, top: 5, itemSize: 15, feature: { saveAsImage: base.feature.saveAsImage } };
  return { ...base, feature: { dataZoom: { title: { zoom: "Zoom area", back: "Zoom precedente" }, xAxisIndex: [0], yAxisIndex: false, filterMode: "none" }, ...base.feature } };
}
function makeArchiveDataZoom(isMobile, yAxisCount = 1) {
  if (isMobile) return [];
  const common = { type: "inside", filterMode: "none", zoomOnMouseWheel: true, moveOnMouseWheel: false, moveOnMouseMove: true };
  return [{ ...common, xAxisIndex: [0] }];
}
const BASE='https://raw.githubusercontent.com/max-collinas1/climate-collinas1/main/data_raw/ensemble/';
const MODELS=[['ifs','ECMWF IFS','#17617b'],['aifs','ECMWF AIFS','#9c54b0'],['gefs','GFS GEFS','#df7b26'],['aigefs','NOAA AIGEFS','#ce4965'],['gem','GEM GEPS','#28976b'],['icon','ICON EPS','#6876c9']];
const PARAMS=[['temperature_850hPa','Temperatura 850 hPa','°C',0],['temperature_2m','Temperatura 2 m','°C',0],['precipitation','Pioggia / 3 h','mm',1],['cumulative','Pioggia cumulata','mm',10],['geopotential_height_500hPa','Geopotenziale 500 hPa','m',5500],['pressure_msl','Pressione MSLP','hPa',1013],['wind_speed_10m','Vento 10 m','km/h',40],['snowfall','Neve / 3 h','cm',1],['dew_point_2m','Punto di rugiada','°C',0]];
const fmt=t=>new Intl.DateTimeFormat('it-IT',{timeZone:'Europe/Rome',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}).format(new Date(t));
const finite=Number.isFinite;
function quantile(a,p){if(!a.length)return null;const x=[...a].sort((a,b)=>a-b),i=(x.length-1)*p,j=Math.floor(i);return x[j]+(x[Math.ceil(i)]-x[j])*(i-j);}
function extract(model,param){
const d=model?.data?.[param==='cumulative'?'precipitation':param];
if(!d||model.version!==5||!finite(model.runInitialisationTime)||d.time[0]!==model.runInitialisationTime*1000)return null;
if(param!=='cumulative')return d;
return {...d,values:d.values.map(v=>{let total=0;return v.map((x,i)=>{if(!i)return 0;if(!finite(x))total=NaN;else total+=x;return finite(total)?Math.round(total*100)/100:null;});})};
}
function stats(d){return d.time.map((t,i)=>{const a=d.values.map(v=>v[i]).filter(finite);return {t,n:a.length,mean:a.length?a.reduce((s,x)=>s+x,0)/a.length:null,p10:quantile(a,.1),p25:quantile(a,.25),p50:quantile(a,.5),p75:quantile(a,.75),p90:quantile(a,.9),a};});}
function line(name,data,color,width=2,extra={}){return {name,type:'line',data,showSymbol:false,connectNulls:false,lineStyle:{color,width},itemStyle:{color},animation:false,...extra};}
function runLabel(model,record){const iso=new Date(record.runInitialisationTime*1000).toISOString();return model[1]+' · Rif. '+iso.slice(8,10)+'/'+iso.slice(5,7)+'/'+iso.slice(0,4)+' · '+iso.slice(11,13)+'Z';}
function chartOption(items,param,mode,threshold,days,mobile,now){const unit=param[2],last=Math.max(now,...items.flatMap(({s})=>s.filter(x=>x.n).map(x=>x.t))),end=Math.max(now+1,Math.min(last,now+days*86400000));const series=[];const pairs=(s,k)=>s.filter(x=>x.t>=now&&x.t<=end).map(x=>[x.t,x[k]]);const names=[];
for(const {model,d,s} of items){const color=model[2];if(mode==='compare'){names.push(model[1]);series.push(line(model[1],pairs(s,'mean'),color,2.4));continue;}
if(mode==='probability'){for(const [lo,hi,label,opacity] of [['p10','p90','P10–P90',.14],['p25','p75','P25–P75',.26]]){names.push(label);series.push(line(label+' inferiore',pairs(s,lo),color,0,{stack:label,stackStrategy:'all',silent:true,tooltip:{show:false}}));series.push(line(label,s.filter(x=>x.t>=now&&x.t<=end).map(x=>[x.t,x[hi]===null?null:x[hi]-x[lo]]),color,0,{stack:label,stackStrategy:'all',areaStyle:{color,opacity},silent:true,tooltip:{show:false}}));}names.push('Mediana','Probabilità ≥ '+threshold+' '+unit);series.push(line('Mediana',pairs(s,'p50'),color,2.6));series.push(line('Probabilità ≥ '+threshold+' '+unit,s.filter(x=>x.t>=now&&x.t<=end).map(x=>[x.t,x.n?100*x.a.filter(v=>v>=threshold).length/x.n:null]),'#d97706',2,{yAxisIndex:1}));continue;}
d.values.forEach((v,i)=>{const control=d.members[i]==='Controllo';series.push(line(control?'Controllo':'Membro '+d.members[i],d.time.map((t,j)=>[t,v[j]]).filter(x=>x[0]>=now&&x[0]<=end),control?'#d97706':color,control?1.8:.7,{silent:!control,lineStyle:{color:control?'#d97706':color,width:control?1.8:.7,opacity:control?1:.24},tooltip:{show:control}}));});names.push('Media ensemble');if(d.members.includes('Controllo'))names.push('Controllo');series.push(line('Media ensemble',pairs(s,'mean'),'#123c50',3));}
const nonnegative=['precipitation','cumulative','wind_speed_10m','snowfall'].includes(param[0]);
const number=v=>finite(v)?v.toLocaleString('it-IT',{maximumFractionDigits:1})+' '+unit:'—';
const axis={type:'value',name:unit,nameLocation:mobile?'end':'middle',nameRotate:mobile?0:90,nameGap:mobile?10:42,nameTextStyle:{color:'#64748b',fontWeight:700,fontSize:mobile?10:12},axisLine:{show:false},axisTick:{show:false},axisLabel:{color:'#475569',fontWeight:650,margin:mobile?4:8,fontSize:mobile?9:11,formatter:v=>Number(v).toLocaleString('it-IT',{maximumFractionDigits:1})},splitLine:{lineStyle:{color:'rgba(130,155,175,.19)'}},splitNumber:5,scale:!nonnegative,...(nonnegative?{min:0}:{})};
const modelTitle=mode==='compare'?'Confronto multimodello':items[0]?.model[1]||'';
const titleText=param[1]+' · Collinas';
return {animation:false,backgroundColor:"#ffffff",title:{text:titleText,subtext:modelTitle+(mode==='probability'?' · Probabilità':''),left:'center',top:mobile?7:10,itemGap:4,textStyle:{color:'#17364b',fontWeight:700,fontSize:mobile?12:18},subtextStyle:{color:'#475569',fontWeight:650,fontSize:mobile?10:12}},grid:{left:mobile?43:68,right:mode==='probability'?(mobile?39:68):mobile?10:30,top:mobile?72:68,bottom:mobile?83:74,show:true,borderWidth:0,backgroundColor:"#f9fbfd"},toolbox:makeArchiveToolbox({filename:`meteo-collinas-${mode}-${items[0]?.model[0]||'ensemble'}-${param[0]}`,isMobile:mobile}),legend:{data:names,type:'scroll',bottom:mobile?8:14,left:'center',width:mobile?'94%':'92%',itemGap:mobile?7:18,itemWidth:mobile?13:18,itemHeight:9,textStyle:{fontSize:mobile?9:11.5,fontWeight:750,color:'#475569'}},tooltip:{trigger:'axis',confine:true,backgroundColor:'rgba(255,255,255,.98)',borderColor:'#dbe3ec',padding:[9,11],extraCssText:'border-radius:10px;box-shadow:0 10px 28px rgba(15,23,42,.12);',textStyle:{color:'#0f172a',fontSize:11},axisPointer:{type:'line',lineStyle:{color:'#94a3b8',type:'dashed'}},formatter:rows=>{const t=rows[0]?.value?.[0];if(!finite(t))return '';const values=items.map(({model,s})=>{const x=s.find(v=>v.t===t);if(!x?.n)return '';const dot=`<span style="color:${model[2]}">●</span> `;if(mode==='compare')return `${dot}${model[1]}: <b>${number(x.mean)}</b>`;return `${dot}${model[1]} · ${x.n} membri<br/>Media: <b>${number(x.mean)}</b><br/>Mediana: ${number(x.p50)}<br/>P10–P90: ${number(x.p10)} – ${number(x.p90)}${mode==='probability'?'<br/>Probabilità ≥ soglia: <b>'+(100*x.a.filter(v=>v>=threshold).length/x.n).toFixed(0)+'%</b>':''}`;});return '<b>'+fmt(t)+'</b><br/>'+values.filter(Boolean).join('<br/>');}},xAxis:{type:'time',min:now,max:end,splitNumber:mobile?4:8,axisLine:{lineStyle:{color:'#cbd5e1'}},axisTick:{show:false},axisLabel:{color:'#475569',fontWeight:650,margin:mobile?4:8,fontSize:mobile?9:11,formatter:v=>fmt(v).replace(/,? /,'\n'),showMinLabel:true,hideOverlap:true},splitLine:{show:true,lineStyle:{color:'rgba(130,155,175,.19)'}}},yAxis:[axis,...(mode==='probability'?[{...axis,name:'%',position:'right',nameRotate:mobile?0:-90,min:0,max:100,scale:false,splitLine:{show:false}}]:[])],dataZoom:makeArchiveDataZoom(mobile).map(z=>({...z,show:false})),series};}
export default function GraficiPrevisionePage(){
const [id,setId]=useState('ifs'),[parameter,setParameter]=useState(PARAMS[0][0]),[mode,setMode]=useState('single'),[days,setDays]=useState(15),[threshold,setThreshold]=useState(0),[cache,setCache]=useState({}),[errors,setErrors]=useState({}),[busy,setBusy]=useState(false),[refresh,setRefresh]=useState(0),[clock,setClock]=useState(0),[mobile,setMobile]=useState(false);
useEffect(()=>{const q=window.matchMedia("(max-width:640px)");const update=()=>setMobile(q.matches);update();q.addEventListener("change",update);return()=>q.removeEventListener("change",update);},[]);
useEffect(()=>{const timer=setInterval(()=>{setRefresh(x=>x+1);setClock(Date.now());},300000);setClock(Date.now());return()=>clearInterval(timer);},[]);
useEffect(()=>{const controller=new AbortController();let alive=true;const wanted=mode==='compare'?MODELS.map(m=>m[0]):[id];setBusy(true);Promise.allSettled(wanted.map(async key=>{try{const r=await fetch(BASE+key+'.json?v='+Math.floor(Date.now()/300000),{signal:controller.signal,cache:'no-store'});if(!r.ok)throw Error('HTTP '+r.status);const data=await r.json();if(data.version!==5||!finite(data.runInitialisationTime)||data.runInitialisationTime*1000!==data.data?.temperature_2m?.time?.[0]||data.id!==key||!data.data?.temperature_2m||!finite(Date.parse(data.updatedAt)))throw Error('Dati non validi');if(alive){setCache(c=>c[key]?.runInitialisationTime>data.runInitialisationTime?c:{...c,[key]:data});setErrors(e=>({...e,[key]:false}));}}catch(e){if(alive&&e.name!=='AbortError')setErrors(v=>({...v,[key]:true}));}})).finally(()=>{if(alive)setBusy(false);});return()=>{alive=false;controller.abort();};},[id,mode,refresh]);
const available=PARAMS.filter(p=>mode==='compare'?MODELS.some(m=>extract(cache[m[0]],p[0])):extract(cache[id],p[0]));
useEffect(()=>{if(available.length&&!available.some(p=>p[0]===parameter)){setParameter(available[0][0]);setThreshold(available[0][3]);}},[id,mode,cache,parameter]);
const param=PARAMS.find(p=>p[0]===parameter)||PARAMS[0];
const items=useMemo(()=>MODELS.filter(m=>mode==='compare'||m[0]===id).map(model=>{const record=cache[model[0]],d=extract(record,parameter);return d?{model:[model[0],runLabel(model,record),model[2]],d,s:stats(d)}:null;}).filter(Boolean),[cache,id,mode,parameter,clock]);
const now=items.length?Math.min(...items.map(x=>x.d.time[0])):0;
const lastValid=Math.max(now,...items.flatMap(({s})=>s.filter(x=>x.n).map(x=>x.t)));
const maxDays=Math.max(1,Math.ceil((lastValid-now)/86400000));
const horizons=items.length?[...new Set([1,3,5,7,10,15,16].filter(d=>d<maxDays).concat(maxDays))]:[];
const effectiveDays=horizons.includes(days)?days:(horizons.filter(d=>d<=days).at(-1)||maxDays);
const option=useMemo(()=>chartOption(items,param,mode,threshold,effectiveDays,mobile,now),[items,param,mode,threshold,effectiveDays,mobile,now]);
const current=cache[id];
return <SiteLayout><Head><title>Grafici Ensemble | Meteo Collinas</title><meta name="description" content="Previsioni ensemble interattive e confronto multimodello per Collinas."/></Head><div className="ensembleHeading"><SiteHeader currentPath="/grafici-previsione" kicker="PREVISIONI" title="Grafici Ensemble" subtitle="Scenari previsionali e incertezza per Collinas"/></div><main className="ensemblePage"><section className="panel"><h2>Previsioni ensemble per Collinas</h2><p className="intro">Confronta gli scenari dei modelli numerici tradizionali e basati sull’intelligenza artificiale. Le previsioni sono riferite al punto di griglia rappresentativo di Collinas.</p><div className="controls"><div className="mobileSelectors"><label>Visualizzazione<select value={mode} onChange={e=>setMode(e.target.value)}><option value="single">Singolo modello</option><option value="compare">Multimodello</option><option value="probability">Probabilità</option></select></label>{mode!=='compare'&&<label>Modello<select value={id} onChange={e=>setId(e.target.value)}>{MODELS.map(m=><option key={m[0]} value={m[0]}>{m[1]}</option>)}</select></label>}<label className="parameterSelect">Parametro<select value={parameter} onChange={e=>{const p=PARAMS.find(p=>p[0]===e.target.value);if(p){setParameter(p[0]);setThreshold(p[3]);}}}>{PARAMS.map(p=><option key={p[0]} value={p[0]} disabled={!!(mode==='compare'?Object.keys(cache).length===MODELS.length:current)&&!available.some(a=>a[0]===p[0])}>{p[1]}</option>)}</select></label></div><div className="tabs">{[['single','Singolo modello'],['compare','Multimodello'],['probability','Probabilità']].map(([v,label])=><button key={v} className={mode===v?'active':''} onClick={()=>setMode(v)}>{label}</button>)}</div>{mode!=='compare'&&<div className="models">{MODELS.map(m=><button key={m[0]} className={id===m[0]?'active':''} onClick={()=>setId(m[0])}>{m[1]}</button>)}</div>}<div className="parameters">{PARAMS.map(p=><button key={p[0]} disabled={!!(mode==='compare'?Object.keys(cache).length===MODELS.length:current)&&!available.some(a=>a[0]===p[0])} className={parameter===p[0]?'active':''} onClick={()=>{setParameter(p[0]);setThreshold(p[3]);}}>{p[1]}</button>)}</div><div className="settings"><label>Orizzonte <select value={items.length?effectiveDays:""} disabled={!items.length} onChange={e=>setDays(Number(e.target.value))}>{!items.length&&<option value="">—</option>}{horizons.map(d=><option key={d} value={d}>{d===maxDays?`Massimo (≈ ${d} g)`:`${d} ${d===1?"giorno":"giorni"}`}</option>)}</select></label>{mode==='probability'&&<label>Soglia ≥ <input type="number" value={threshold} onChange={e=>setThreshold(Number(e.target.value))}/> {param[2]}</label>}<button onClick={()=>setRefresh(x=>x+1)} disabled={busy}>{busy?'Caricamento…':'Ricarica grafici'}</button></div></div><div className="chartTitle"><span>{mode==='compare'?'Medie dei singoli modelli':mode==='probability'?'Distribuzione dei membri e probabilità empirica':'Scenari dei singoli membri e media ensemble'}</span></div>{items.length?<Chart option={option} notMerge={true} lazyUpdate={false} key={`ensemble-v8-${mode}-${id}-${parameter}-${mobile}`} style={{height:mobile?340:410,width:'100%'}}/>:<div className="empty">{busy?'Caricamento delle previsioni…':'Dati non disponibili. Attendere la prima acquisizione automatica o riprovare.'}</div>}{MODELS.filter(([k])=>(mode==='compare'||id===k)&&(errors[k]||clock-cache[k]?.runInitialisationTime*1000>43200000)).map(([k,name])=><p className="source" key={k}>{name} · {errors[k]?'Aggiornamento non verificato':'Corsa di oltre 12 ore fa'}</p>)}<p className="source">Fonte: <a href="https://open-meteo.com/en/docs/ensemble-api" target="_blank" rel="noreferrer">Open-Meteo Ensemble API</a> · Corsa di riferimento dai metadati Open-Meteo (UTC). La serie può includere contributi di corse precedenti. · Asse in ora italiana · Campionamento ogni 3 ore. Le precipitazioni e le nevicate sono accumulate nelle 3 ore precedenti. L’orizzonte effettivo dipende dal modello.</p></section><section className="panel guide"><h2>Come leggere i grafici</h2><p>Una maggiore dispersione indica una maggiore incertezza rappresentata dall’ensemble, non necessariamente un errore maggiore. Le fasce percentili descrivono la distribuzione degli scenari; le probabilità sono frequenze empiriche dei membri disponibili e non probabilità calibrate.</p><Link href="/guida-ensemble">Approfondisci le previsioni ensemble</Link></section></main><style jsx global>{`
.ensembleHeading .pageHeading{text-align:center;padding:12px 0 10px;}
`}</style><style jsx>{`
.mobileSelectors{display:none}.ensemblePage{max-width:1280px;margin:auto;padding:0 0 20px;color:#183747}.panel{background:#eaf2f6;border:1px solid #dce7ec;border-radius:14px;overflow:hidden;margin-bottom:12px;box-shadow:0 4px 16px #163c4e0a}.panel h2{margin:0;background:#153c4e;color:white;text-align:center;padding:12px;font-size:19px;font-weight:800}.intro,.source,.guide p{font-size:13px;line-height:1.55;text-align:center;margin:10px 16px;color:#526775}.controls{padding:10px 12px 12px;background:#153c4e;color:#edf6fa}.tabs,.models,.parameters,.settings{display:flex;flex-wrap:wrap;justify-content:center;gap:6px;margin:8px 0}.tabs{background:#0e2e3e;border-radius:9px;padding:4px}.tabs button{flex:1}.controls button,.settings select,.settings input{border:1px solid #547786;background:#244f61;color:#f0f7fa;border-radius:7px;padding:8px 11px;font-size:12px;font-weight:700;cursor:pointer}.controls button.active{background:#d9edf2;border-color:#d9edf2;color:#153c4e;box-shadow:0 0 0 1px #a9cbd5}.controls button:disabled{opacity:.35;cursor:not-allowed}.settings{align-items:center;font-size:12px}.settings input{width:65px;background:#e4f0f4;color:#153c4e}.settings select{color-scheme:dark}.chartTitle{text-align:center;background:#204b5d;color:#fff;padding:10px;border-top:1px solid #527583;border-bottom:1px solid #527583}.chartTitle h3{margin:0;font-size:17px}.chartTitle span{font-size:12px;color:#c9e0e8}.statusGrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:6px;padding:8px 12px}.status{background:#204b5d;color:#edf6fa;border-radius:8px;padding:8px;text-align:center;display:flex;flex-direction:column;gap:3px;font-size:11px}.status strong{font-size:13px}.status em{color:#ffd39a;font-style:normal}.empty{padding:65px 15px;text-align:center;color:#64748b}.guide{text-align:center;padding-bottom:12px}.guide a,.source a{color:#17617b;font-weight:700}.source{font-size:11px}@media(max-width:640px){.ensemblePage{padding:0 0 16px}.panel h2{font-size:16px;padding:10px}.intro{font-size:12px;margin:8px 10px}.controls{padding:0 7px 5px}.tabs,.models,.parameters{display:none}.mobileSelectors{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;padding:10px 0 4px}.mobileSelectors label{display:flex;flex-direction:column;gap:4px;min-width:0;font-size:11px;font-weight:700;color:#d9edf2}.mobileSelectors label:only-child,.mobileSelectors .parameterSelect{grid-column:1/-1}.mobileSelectors select{width:100%;min-width:0;box-sizing:border-box;border:1px solid #547786;border-radius:7px;background:#244f61;color:#fff;padding:9px 6px;font-size:13px;font-weight:650;color-scheme:dark}.settings{gap:7px;margin:6px 0}.settings label{display:flex;align-items:center;gap:4px;flex-wrap:wrap}.settings select,.settings input{font-size:12px;padding:7px 5px}.settings button{padding:7px 10px}.controls button{font-size:11px;padding:7px 3px}.chartTitle h3{font-size:14px}.statusGrid{grid-template-columns:repeat(2,minmax(0,1fr));padding:5px 7px}.status{padding:6px 3px;font-size:10px}.status:only-child{grid-column:1/-1}}
`}</style></SiteLayout>;
}