const SUMMARY_URL = "https://www.weatherlink.com/embeddablePage/summaryData/84188d76edeb407e81ce85f30f479e54";
const WEATHERLINK_URL = "https://www.weatherlink.com/embeddablePage/getData/865c69d0529a4b2d907ab00a67d2935d";
const CACHE_MS = 60 * 1000;
const ERROR_MS = 60 * 1000;
const BLOCK_MS = 15 * 60 * 1000;
let cached = null;
let cachedAt = 0;
let nextAttemptAt = 0;
let pending = null;
function number(value, min = -Infinity, max = Infinity) {
  if (value === null || value === undefined || typeof value === "boolean" || String(value).trim() === "") return null;
  const parsed = Number(typeof value === "string" ? value.trim().replace(",", ".") : value);
  return Number.isFinite(parsed) && parsed >= min && parsed <= max ? parsed : null;
}
function timestamp(value) {
  const raw = number(value, 1);
  if (raw === null) return null;
  const result = raw < 1e12 ? raw * 1000 : raw;
  return Number.isFinite(new Date(result).getTime()) ? result : null;
}
function normalize(raw) {
  if (!raw || typeof raw !== "object" || raw.noAccess === true || raw.noAccess === "true") throw new Error("Dati WeatherLink non accessibili");
  const units = {
    temp: String(raw.tempUnits || "").replace(/&deg;|&#176;/gi, "°").trim().toLowerCase(),
    wind: String(raw.windUnits || "").trim().toLowerCase(),
    rain: String(raw.rainUnits || "").trim().toLowerCase(),
    pressure: String(raw.barometerUnits || "").trim().toLowerCase(),
  };
  if (!["°c", "c"].includes(units.temp) || units.wind !== "km/h" || units.rain !== "mm" || units.pressure !== "hpa") throw new Error("Unità WeatherLink non riconosciute");
  const observedAt = timestamp(raw.lastReceived);
  if (!observedAt || observedAt > Date.now() + 2 * 60 * 1000) throw new Error("Timestamp WeatherLink non valido");
  const temperature = number(raw.temperature, -90, 65);
  const humidity = number(raw.humidity, 0, 100);
  const wind = number(raw.wind, 0, 400);
  const rain = number(raw.rain, 0, 3000);
  const pressure = number(raw.barometer, 700, 1150);
  if ([temperature, humidity, wind, rain, pressure].every((value) => value === null)) throw new Error("Nessun dato WeatherLink valido");
  return {
    source: "WeatherLink",
    observedAt,
    temperature,
    feelsLike: number(raw.temperatureFeelLike, -100, 100),
    tmax: number(raw.hiTemp, -90, 65),
    tmaxAt: timestamp(raw.hiTempDate),
    tmin: number(raw.loTemp, -90, 65),
    tminAt: timestamp(raw.loTempDate),
    humidity,
    wind: null,
    windDirection: null,
    windMeanMinutes: null,
    windInstantaneous: wind,
    gust: number(raw.gust, 0, 400),
    gustAt: timestamp(raw.gustAt),
    rain,
    seasonalRain: number(raw.seasonalRain, 0, 20000),
    pressure,
    pressureTrend: typeof raw.barometerTrend === "string" ? raw.barometerTrend.slice(0, 80) : null,
  };
}
function normalizeSummary(raw) {
  if (!raw || raw.ownerName !== "Collinas" || raw.noAccess === true || raw.noAccess === "true" || !Array.isArray(raw.currConditionValues)) throw new Error("Summary WeatherLink non valido");
  const observedAt = timestamp(raw.lastReceived);
  if (!observedAt || observedAt > Date.now() + 120000) throw new Error("Timestamp WeatherLink non valido");
  const current = new Map(raw.currConditionValues.map(x => [x.sensorDataName, x]));
  const extremes = new Map((raw.highLowValues || []).map(x => [x.sensorDataName, x]));
  const aggregate = new Map((raw.aggregatedValues || []).map(x => [x.sensorDataName, x]));
  const unit = x => String(x?.unitLabel ?? "").replace(/&deg;|&#176;/gi, "°").trim().toLowerCase();
  const read = (map, key, expected, min, max) => {
    const x = map.get(key);
    return x && expected.includes(unit(x)) ? number(x.convertedValue, min, max) : null;
  };
  const time = key => timestamp(extremes.get(key)?.convertedValue);
  const localDay = value => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit" }).format(value);
  const todayTime = key => {
    const t = time(key);
    return t && t <= observedAt + 60000 && localDay(t) === localDay(observedAt) ? t : null;
  };
  const temp = key => read(current, key, ["°c", "c"], -90, 65);
  const windValue = key => read(current, key, ["km/h"], 0, 400);
  const rainfall = (period) => unit(aggregate.get("Rain")) === "mm" ? number(aggregate.get("Rain")?.convertedValues?.[period], 0, 20000) : null;
  const temperature = temp("Temp");
  const humidity = read(current, "Hum", ["%"], 0, 100);
  const wind = windValue("1 Min Avg Wind Speed");
  const direction = number(current.get("1 Min Scalar Avg Wind Direction")?.value, 0, 360);
  const gustMax = gust => gust !== null && gust > 0 ? number(extremes.get("High Wind Direction")?.value, 0, 360) : null;
  const pressure = read(current, "Barometer", ["hpa"], 700, 1150);
  const rain = rainfall("DAY");
  const tmaxAt = todayTime("High Temp Time");
  const tminAt = todayTime("Low Temp Time");
  const gustAt = todayTime("High Wind Speed Time");
  const gust = gustAt === null ? null : read(extremes, "High Wind Speed", ["km/h"], 0, 400);
  const gustDirection = gustMax(gust);
  const chill = temp("Wind Chill");
  const heat = temp("Heat Index");
  const barTrend = number(current.get("Bar Trend")?.value);
  if ([temperature, humidity, wind, pressure, rain].every(v => v === null)) throw new Error("Nessun dato WeatherLink valido");
  return {
    source: "WeatherLink",
    observedAt,
    temperature,
    feelsLike: temperature === null ? null : temperature <= 10 && chill !== null ? Math.min(temperature, chill) : temperature >= 27 && heat !== null ? Math.max(temperature, heat) : temperature,
    tmax: tmaxAt === null ? null : read(extremes, "High Temp", ["°c", "c"], -90, 65),
    tmaxAt,
    tmin: tminAt === null ? null : read(extremes, "Low Temp", ["°c", "c"], -90, 65),
    tminAt,
    humidity,
    wind,
    windMeanMinutes: 1,
    windDirection: wind !== null && wind > 0 && direction !== null ? direction % 360 : null,
    windInstantaneous: windValue("Wind Speed"),
    gust,
    gustDirection: gustDirection === null ? null : gustDirection % 360,
    gustAt,
    gust10Min: windValue("10 Min High Wind Speed"),
    wind10Min: windValue("10 Min Avg Wind Speed"),
    dewPoint: temp("Dew Point"),
    rain,
    rainRate: read(current, "Rain Rate", ["mm/h"], 0, 2000),
    seasonalRain: rainfall("YEAR"),
    pressure,
    pressureAbsolute: read(current, "Absolute Pressure", ["hpa"], 600, 1150),
    pressureTrend: barTrend === null ? null : barTrend >= 0.06 ? "rising rapidly" : barTrend >= 0.02 ? "rising slowly" : barTrend <= -0.06 ? "falling rapidly" : barTrend <= -0.02 ? "falling slowly" : "steady",
    solar: read(current, "Solar Rad", ["w/m^2", "w/m²", "w/m2"], 0, 2000),
    uv: read(current, "UV Index", ["", "index"], 0, 30),
  };
}
function retryDelay(response) {
  const retryAfter = response.headers.get("retry-after");
  const seconds = retryAfter && /^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 : NaN;
  const dateDelay = retryAfter ? Date.parse(retryAfter) - Date.now() : NaN;
  return Math.max(BLOCK_MS, Number.isFinite(seconds) ? seconds : Number.isFinite(dateDelay) ? dateDelay : 0);
}
async function refresh() {
  if (pending) return pending;
  pending = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(SUMMARY_URL, { headers: { Accept: "application/json" }, cache: "no-store", signal: controller.signal });
      if (!response.ok) {
        nextAttemptAt = Date.now() + ([401, 403, 429].includes(response.status) ? retryDelay(response) : ERROR_MS);
        throw new Error(`WeatherLink HTTP ${response.status}`);
      }
      let incoming;
      try {
        incoming = normalizeSummary(await response.json());
      } catch {
        const fallback = await fetch(WEATHERLINK_URL, { headers: { Accept: "application/json" }, cache: "no-store", signal: controller.signal });
        if (!fallback.ok) {
          nextAttemptAt = Date.now() + ([401,403,429].includes(fallback.status) ? retryDelay(fallback) : ERROR_MS);
          throw new Error("WeatherLink non disponibile");
        }
        incoming = normalize(await fallback.json());
      }
      if (cached && incoming.observedAt < cached.observedAt) throw new Error("Osservazione WeatherLink precedente");
      cached = incoming;
      cachedAt = Date.now();
      nextAttemptAt = 0;
      return cached;
    } catch (error) {
      if (nextAttemptAt <= Date.now()) nextAttemptAt = Date.now() + ERROR_MS;
      throw error;
    } finally {
      clearTimeout(timer);
    }
  })();
  try { return await pending; } finally { pending = null; }
}
export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    res.setHeader("Cache-Control", "no-store");
    return res.status(405).json({ error: "Metodo non consentito" });
  }
  if (cached && Date.now() - cachedAt < CACHE_MS) {
    res.setHeader("Cache-Control", "public, max-age=0, s-maxage=60, stale-while-revalidate=30");
    return res.status(200).json({ ...cached, cachedFallback: false });
  }
  try {
    if (Date.now() < nextAttemptAt) throw new Error("Aggiornamento temporaneamente sospeso");
    const data = await refresh();
    res.setHeader("Cache-Control", "public, max-age=0, s-maxage=60, stale-while-revalidate=30");
    return res.status(200).json({ ...data, cachedFallback: false });
  } catch {
    res.setHeader("Cache-Control", "public, max-age=0, s-maxage=60");
    if (cached) return res.status(200).json({ ...cached, cachedFallback: true });
    return res.status(503).json({ error: "Dati WeatherLink temporaneamente non disponibili" });
  }
}