import { useRouter } from "next/router";
import SiteLayout from "../components/SiteLayout";
import { ArchiveSearch, HomeLowerSection, getStaticProps as getHomeProps } from "./index";
export async function getStaticProps(){
  const result=await getHomeProps();
  const {start,end,yearStats,intradayDates,dailyRainByDate,archiveRows}=result.props;
  return {props:{start,end,yearStats,intradayDates,dailyRainByDate,archiveRows},revalidate:60};
}
export default function ArchivioDati({start,end,yearStats,intradayDates,dailyRainByDate,archiveRows}){
  const router=useRouter();
  const year=Number(router.query.anno);
  const seasons={DJF:["Inverno",[12,1,2]],MAM:["Primavera",[3,4,5]],JJA:["Estate",[6,7,8]],SON:["Autunno",[9,10,11]]};
  const season=seasons[router.query.stagione];
  const periods=season&&Number.isInteger(year)?season[1].map(m=>`${m===12&&router.query.stagione==="DJF"?year-1:year}-${String(m).padStart(2,"0")}`):[];
  const days=intradayDates.filter(d=>periods.includes(d.slice(0,7)));
  const rain=days.map(d=>dailyRainByDate[d]).filter(Number.isFinite);
  const monthNames=["Gennaio","Febbraio","Marzo","Aprile","Maggio","Giugno","Luglio","Agosto","Settembre","Ottobre","Novembre","Dicembre"];
  return <SiteLayout headerProps={{title:"Archivio dati",kicker:"ARCHIVIO METEO",start,end,showPeriod:false,currentPath:"/archivio-dati"}}><ArchiveSearch dates={intradayDates} rows={archiveRows}/>{periods.length>0&&<section className="season"><h2>{season[0]} {year}</h2><p>{days.length} giorni disponibili · {rain.length?`${rain.reduce((a,b)=>a+b,0).toFixed(1)} mm di pioggia registrata nei dati giornalieri` : "Precipitazioni non disponibili"}</p><div>{periods.map(p=>intradayDates.some(d=>d.startsWith(p))?<a key={p} href={`/mesi/${p.replace("-","/")}`}>{monthNames[Number(p.slice(5))-1]} {p.slice(0,4)} →</a>:<span key={p}>{monthNames[Number(p.slice(5))-1]} {p.slice(0,4)} · non disponibile</span>)}</div><small>Il totale deriva dai dati giornalieri disponibili; non include eventuali correzioni mensili. L’inverno comprende dicembre dell’anno precedente.</small></section>}<HomeLowerSection yearStats={yearStats}/><style jsx>{`.season{margin-top:16px;padding:18px;border:1px solid #dfe7ed;border-radius:18px;background:white;color:#12243a;text-align:center}.season h2{margin:0;font-size:20px}.season p{font-size:14px}.season div{display:flex;gap:8px;justify-content:center;flex-wrap:wrap}.season a,.season span{padding:9px 12px;border:1px solid #dfe7ed;border-radius:8px;font-size:13px;color:#087c78;text-decoration:none}.season span,.season small{color:#637588}.season small{display:block;margin-top:12px}`}</style></SiteLayout>;
}