import { useEffect, useState } from "react";
const PULL_INTERVAL = 60000;
const STALE_AFTER = 5 * 60000;
const STATION_LINK = "https://www.weatherlink.com/embeddablePage/show/865c69d0529a4b2d907ab00a67d2935d/signature";
function numeric(value) { return typeof value === "number" && Number.isFinite(value); }
function format(value, digits = 1, unit = "") {
  return numeric(value) ? `${value.toLocaleString("it-IT", { minimumFractionDigits: digits, maximumFractionDigits: digits })}${unit ? ` ${unit}` : ""}` : "—";
}
function clock(value) {
  return numeric(value) && Number.isFinite(new Date(value).getTime()) ? new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit" }).format(new Date(value)) : "—";
}
function dayClock(value) {
  return numeric(value) && Number.isFinite(new Date(value).getTime()) ? new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(value)) : "—";
}
function cardinal(value) {
  return numeric(value) ? ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSO", "SO", "OSO", "O", "ONO", "NO", "NNO"][Math.round(value / 22.5) % 16] : "";
}
function trend(value) {
  const known = {
    "rising rapidly": "In rapido aumento",
    "rising slowly": "In lento aumento",
    steady: "Stabile",
    "falling slowly": "In lenta diminuzione",
    "falling rapidly": "In rapida diminuzione",
  };
  return known[String(value || "").trim().toLowerCase()] || "";
}
function MetricIcon({ type }) {
  const paths = {
    humidity: <><path d="M12 3C9 7 6 10 6 14a6 6 0 0 0 12 0c0-4-3-7-6-11Z"/><path d="M9 15a3 3 0 0 0 3 3"/></>,
    wind: <><path d="M3 9h12a3 3 0 1 0-3-3"/><path d="M3 13h16a2.5 2.5 0 1 1-2.5 2.5"/><path d="M3 17h7"/></>,
    gust: <><path d="M3 7h15l-3-3m3 3-3 3"/><path d="M3 12h10M3 17h16l-3-3m3 3-3 3"/></>,
    rain: <><path d="M6 14a4 4 0 0 1-1-8 6 6 0 0 1 11-1 4.5 4.5 0 0 1 1 9"/><path d="m8 16-1 3m6-3-1 3m6-3-1 3"/></>,
    pressure: <><path d="M5 18a8 8 0 1 1 14 0H5Z"/><path d="m12 13 3-4"/><circle cx="12" cy="13" r="1"/></>,
  };
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[type]}</svg>;
}
export default function CurrentObservations({ headingLevel = 1 }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(0);
  useEffect(() => {
    let alive = true;
    let inFlight = false;
    let lastAttempt = 0;
    let controller = null;
    const load = async () => {
      if (!alive || inFlight || Date.now() - lastAttempt < 50000) return;
      lastAttempt = Date.now();
      inFlight = true;
      controller = new AbortController();
      const timeout = window.setTimeout(() => controller?.abort(), 12000);
      try {
        const response = await fetch("/api/weatherlink-current", { signal: controller.signal });
        if (!response.ok) throw new Error("WeatherLink non disponibile");
        const result = await response.json();
        if (!numeric(result?.observedAt)) throw new Error("Osservazione non valida");
        if (alive) {
          setData((previous) => !previous || result.observedAt >= previous.observedAt ? result : previous);
          setError(Boolean(result.cachedFallback));
        }
      } catch {
        if (alive) setError(true);
      } finally {
        window.clearTimeout(timeout);
        inFlight = false;
        controller = null;
        if (alive) { setLoading(false); setNow(Date.now()); }
      }
    };
    const tick = () => {
      setNow(Date.now());
      if (document.visibilityState === "visible") load();
    };
    const onVisible = () => { if (document.visibilityState === "visible") tick(); };
    tick();
    const interval = window.setInterval(tick, PULL_INTERVAL);
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", onVisible);
      controller?.abort();
    };
  }, []);
  const stale = Boolean(data && now && now - data.observedAt > STALE_AFTER);
  const status = loading && !data ? "Caricamento…" : !data ? "Dati temporaneamente non disponibili" : error || stale ? "Ultima osservazione disponibile" : "Aggiornato";
  const tone = loading && !data ? "neutral" : !data || error || stale ? "warning" : "online";
  const windDirection = numeric(data?.wind) ? data.wind === 0 ? "Calma di vento" : numeric(data.windDirection) && data.windDirection >= 0 && data.windDirection <= 360 ? `${cardinal(data.windDirection)} · ${Math.round(data.windDirection) % 360}°` : "Direzione non disponibile" : "";
  const metrics = [
    { icon: "humidity", label: "Umidità", value: format(data?.humidity, 1, "%") },
    { icon: "wind", label: "Vento medio (1 min)", value: format(data?.wind, 1, "km/h"), detail: windDirection },
    { icon: "gust", label: "Raffica max", value: format(data?.gust, 1, "km/h"), detail: data?.gustAt ? `ore ${clock(data.gustAt)}` : "" },
    { icon: "rain", label: "Pioggia oggi", value: format(data?.rain, 1, "mm"), rain: true },
    { icon: "pressure", label: "Pressione", value: format(data?.pressure, 1, "hPa"), detail: trend(data?.pressureTrend) },
  ];
  return (
    <section className="observations" aria-label="Osservazioni attuali della stazione meteorologica">
      <div className="obsHeader">
        <div>
          {headingLevel === 1 ? <h1>Situazione attuale</h1> : <h2>Situazione attuale</h2>}
          <p>Collinas · 290 m s.l.m. · <a href={STATION_LINK} target="_blank" rel="noreferrer">Davis WeatherLink</a></p>
        </div>
        <div className="obsTime" role="status" aria-live="polite">
          <span className={`status ${tone}`}><i aria-hidden="true" />{status}</span>
          {data && <span className="timestamp">{dayClock(data.observedAt)}</span>}
        </div>
      </div>
      <div className="obsBody">
        <div className="temperatureBlock">
          <div className="mainTemperature">
          <span className="temperatureLabel">Temperatura</span>
          <div className="currentTemp"><strong>{format(data?.temperature, 1)}</strong><span>°C</span></div>
          {numeric(data?.feelsLike) && (!numeric(data?.temperature) || Math.round(data.feelsLike * 10) !== Math.round(data.temperature * 10)) && <div className="feels">Percepita <b>{format(data.feelsLike, 1, "°C")}</b></div>}
          </div>
          <div className="extremes">
            <div><span>MINIMA</span><strong className="minTemp">{format(data?.tmin, 1, "°C")}</strong><small>{data?.tminAt ? `ore ${clock(data.tminAt)}` : "—"}</small></div>
            <div><span>MASSIMA</span><strong className="maxTemp">{format(data?.tmax, 1, "°C")}</strong><small>{data?.tmaxAt ? `ore ${clock(data.tmaxAt)}` : "—"}</small></div>
          </div>
        </div>
        <dl className="metricList">
          {metrics.map((metric) => <div className="metric" key={metric.label}>
            <dt><span className="metricIcon"><MetricIcon type={metric.icon} /></span>{metric.label}</dt>
            <dd><strong className={metric.rain ? "rainValue" : ""}>{metric.value}</strong>{metric.detail && <small>{metric.detail}</small>}</dd>
          </div>)}
        </dl>
      </div>
      {(error || stale) && <p className="notice">{data ? "I valori potrebbero non riflettere la situazione attuale. Controlla l’orario della misura." : "Non è stato possibile recuperare le osservazioni. I dati mancanti non vengono interpretati come zero."}</p>}
      <style jsx>{`
        .observations { box-sizing: border-box; padding: 21px 24px 23px; border: 1px solid #264660; border-radius: 20px; color: #f3f8ff; background: radial-gradient(ellipse at 2% 110%,#215775 0%,transparent 55%), linear-gradient(115deg,#10263e 0%,#152e49 53%,#153b53 100%); box-shadow: 0 12px 30px rgba(20,46,70,.15); }
        .obsHeader { display: flex; justify-content: space-between; gap: 12px; align-items: flex-start; }
        .obsHeader h1, .obsHeader h2 { margin: 0; font-size: 23px; color: #fff; font-weight: 720; line-height: 1.16; letter-spacing: -.035em; }
        .obsHeader p { margin: 5px 0 0; color: #b7cbdc; font-size: 12px; }
        .obsHeader a { color: #89e0dc; font-weight: 600; text-decoration: none; }
        .obsHeader a:hover { text-decoration: underline; }
        .obsTime { display: flex; align-items: center; flex-wrap: wrap; justify-content: flex-end; gap: 7px; color: #c6d6e5; font-size: 11px; }
        .status { display: inline-flex; gap: 6px; align-items: center; font-weight: 650; color: #c9d8e6; }
        .status i { width: 7px; height: 7px; border-radius: 50%; display: inline-block; background: #94a8ba; }
        .status.online { color: #a7f2ce; }
        .status.online i { background: #6de0ac; box-shadow: 0 0 0 4px rgba(109,224,172,.13); }
        .status.warning { color: #ffcf86; }
        .status.warning i { background: #ffb64f; }
        .timestamp { color: #b9cddd; font-variant-numeric: tabular-nums; }
        .obsBody { display: grid; grid-template-columns: minmax(300px,.95fr) minmax(0,2.1fr); gap: 16px; margin-top: 21px; align-items: stretch; }
        .temperatureBlock { min-width: 0; display: flex; align-items: center; gap: 16px; padding: 2px 17px 2px 0; border-right: 1px solid rgba(192,225,249,.18); }
        .mainTemperature { flex: 1; min-width: 0; }
        .temperatureLabel { color: #bed0e0; font-size: 12px; font-weight: 550; }
        .currentTemp { display: flex; align-items: baseline; gap: 3px; color: #fff; line-height: 1; margin: 5px 0; font-variant-numeric: tabular-nums; white-space: nowrap; }
        .currentTemp strong { font-size: clamp(42px,4.7vw,65px); font-weight: 620; letter-spacing: -.07em; }
        .currentTemp span { font-size: 22px; font-weight: 450; color: #d3e2ef; }
        .feels { color: #b9cfdf; font-size: 11px; }
        .feels b { color: #f1f8ff; font-weight: 650; }
        .extremes { display: grid; gap: 12px; flex-shrink: 0; }
        .extremes > div { display: grid; grid-template-columns: auto auto; align-items: baseline; column-gap: 7px; row-gap: 3px; }
        .extremes span { color: #c1d5e5; font-size: 10px; font-weight: 550; }
        .extremes strong { font-size: 16px; font-weight: 700; line-height: 1.1; white-space: nowrap; }
        .extremes small { grid-column: 1 / -1; color: #a9c1d6; font-size: 11px; }
        .minTemp { color: #85d0ff; }
        .maxTemp { color: #ffb38f; }
        .metricList { margin: 0; padding: 0; display: grid; grid-template-columns: repeat(5,minmax(0,1fr)); gap: 8px; min-width: 0; }
        .metric { display: flex; flex-direction: column; justify-content: center; gap: 9px; min-width: 0; background: rgba(209,235,255,.065); border: 1px solid rgba(190,223,248,.12); border-radius: 13px; padding: 11px 9px; }
        .metric dt { display: flex; align-items: center; gap: 5px; font-size: 11px; color: #c4d7e6; font-weight: 550; line-height: 1.2; }
        .metricIcon { width: 19px; height: 19px; flex: 0 0 19px; color: #85c7ea; }
        .metricIcon :global(svg) { width: 100%; height: 100%; }
        .metric dd { display: grid; gap: 5px; margin: 0; font-variant-numeric: tabular-nums; }
        .metric dd strong { font-size: clamp(16px,1.45vw,21px); color: #f5faff; font-weight: 680; line-height: 1.12; letter-spacing: -.035em; }
        .metric dd strong.rainValue { color: #87e9e3; }
        .metric dd small { font-size: 10px; color: #c1d3e2; line-height: 1.3; }
        .notice { margin: 12px 0 0; color: #ffda9d; font-size: 12px; }
        @media (max-width: 1120px) {
          .obsBody { grid-template-columns: 1fr; gap: 14px; margin-top: 16px; }
          .temperatureBlock { border-right: 0; padding: 0; }
          .extremes { grid-template-columns: repeat(2,auto); gap: 20px; }
        }
        @media (max-width: 650px) {
          .observations { padding: 15px 13px; border-radius: 17px; }
          .obsHeader h1, .obsHeader h2 { font-size: 20px; }
          .obsHeader { flex-wrap: wrap; gap: 8px; }
          .obsHeader p { font-size: 11px; }
          .obsTime { justify-content: flex-start; font-size: 10px; }
          .obsBody { margin-top: 12px; gap: 13px; }
          .temperatureBlock { gap: 12px; }
          .currentTemp strong { font-size: 52px; }
          .extremes { grid-template-columns: 1fr; gap: 7px; }
          .metricList { grid-template-columns: repeat(3,minmax(0,1fr)); gap: 6px; }
          .metric:last-child { grid-column: span 2; }
          .metric { padding: 8px 7px; gap: 5px; min-height: 59px; }
          .metric dt { font-size: 10px; gap: 3px; }
          .metricIcon { width: 15px; height: 15px; flex-basis: 15px; }
          .metric dd strong { font-size: 16px; }
        }
        @media (max-width: 365px) {
          .currentTemp strong { font-size: 42px; }
          .currentTemp span { font-size: 17px; }
          .extremes strong { font-size: 14px; }
          .metric dd strong { font-size: 14px; }
          .metricIcon { display: none; }
        }
      `}</style>
    </section>
  );
}