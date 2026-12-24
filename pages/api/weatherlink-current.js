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
  const parsed = Number(value);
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
    wind,
    windDirection: number(raw.windDirection, 0, 360),
    gust: number(raw.gust, 0, 400),
    gustAt: timestamp(raw.gustAt),
    rain,
    seasonalRain: number(raw.seasonalRain, 0, 20000),
    pressure,
    pressureTrend: typeof raw.barometerTrend === "string" ? raw.barometerTrend.slice(0, 80) : null,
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
      const response = await fetch(WEATHERLINK_URL, { headers: { Accept: "application/json" }, cache: "no-store", signal: controller.signal });
      if (!response.ok) {
        nextAttemptAt = Date.now() + ([401, 403, 429].includes(response.status) ? retryDelay(response) : ERROR_MS);
        throw new Error(`WeatherLink HTTP ${response.status}`);
      }
      cached = normalize(await response.json());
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