import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/router";
import SiteLayout from "../components/SiteLayout";
import { readCivilProtectionLive, readDailyLive, readMonthlyOverridesLive } from "../lib/liveData";
const ReactECharts = dynamic(() => import("echarts-for-react"), { ssr: false });
function findMonthlyOverride(overrides, ym, field) {
  return (
    (overrides || []).find(
      (o) =>
        String(o?.scope ?? "") === "month" &&
        String(o?.ym ?? "") === String(ym) &&
        String(o?.field ?? "") === String(field),
    ) || null
  );
}
function n(x) {
  if (x === null || x === undefined || x === "") return NaN;
  const v = Number(x);
  return Number.isFinite(v) ? v : NaN;
}
function fmt(x, d = 1) {
  const v = n(x);
  if (!Number.isFinite(v)) return "—";
  return v.toFixed(d);
}
function round1(x) {
  const v = n(x);
  if (!Number.isFinite(v)) return null;
  return Math.round((v + Number.EPSILON) * 10) / 10;
}
function sumFinite(arr) {
  let s = 0;
  let ok = false;
  for (const x of arr) {
    const v = n(x);
    if (Number.isFinite(v)) {
      s += v;
      ok = true;
    }
  }
  return ok ? s : NaN;
}
function avgFinite(arr) {
  let s = 0;
  let c = 0;
  for (const x of arr) {
    const v = n(x);
    if (Number.isFinite(v)) {
      s += v;
      c += 1;
    }
  }
  return c ? s / c : NaN;
}
function minFinite(arr) {
  let m = Infinity;
  let ok = false;
  for (const x of arr) {
    const v = n(x);
    if (Number.isFinite(v)) {
      m = Math.min(m, v);
      ok = true;
    }
  }
  return ok ? m : NaN;
}
function maxFinite(arr) {
  let m = -Infinity;
  let ok = false;
  for (const x of arr) {
    const v = n(x);
    if (Number.isFinite(v)) {
      m = Math.max(m, v);
      ok = true;
    }
  }
  return ok ? m : NaN;
}
function clamp01(x) {
  if (!Number.isFinite(x)) return 0;
  return Math.max(0, Math.min(1, x));
}
function applyRainMonthOverride(rawValue, override) {
  const ov = n(override?.value);
  if (Number.isFinite(ov)) {
    return {
      value: ov,
      isOverride: true,
      source: String(override?.source ?? ""),
      label: String(override?.label ?? "Dato ARPAS"),
      note: String(override?.note ?? ""),
    };
  }
  return {
    value: rawValue,
    isOverride: false,
    source: "",
    label: "",
    note: "",
  };
}
const MONTHS_IT_FULL = [
  "Gennaio",
  "Febbraio",
  "Marzo",
  "Aprile",
  "Maggio",
  "Giugno",
  "Luglio",
  "Agosto",
  "Settembre",
  "Ottobre",
  "Novembre",
  "Dicembre",
];
const MONTHS_IT_LOWER = MONTHS_IT_FULL.map((x) => x.toLowerCase());
const WEEKDAYS_IT = [
  "domenica",
  "lunedì",
  "martedì",
  "mercoledì",
  "giovedì",
  "venerdì",
  "sabato",
];
function monthFull(ym) {
  const mm = Number(String(ym).slice(5, 7));
  return MONTHS_IT_FULL[mm - 1] || String(ym);
}
function pad2(x) {
  return String(x).padStart(2, "0");
}
function dateToISO(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
function isoToLocalDate(iso, hour = 12) {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), hour, 0, 0, 0);
}
function addDaysISO(iso, amount) {
  const d = isoToLocalDate(iso);
  if (!d) return iso;
  d.setDate(d.getDate() + amount);
  return dateToISO(d);
}
function dateRangeISO(startISO, endISO) {
  const start = isoToLocalDate(startISO);
  const end = isoToLocalDate(endISO);
  if (!start || !end || start > end) return [];
  const out = [];
  const cursor = new Date(start);
  while (cursor <= end) {
    out.push(dateToISO(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return out;
}
function getPeriodBounds(mode, selectedDate) {
  if (!selectedDate) return { startISO: null, endISO: null };
  if (mode === "day") {
    return { startISO: selectedDate, endISO: selectedDate };
  }
  if (mode === "week") {
    return {
      startISO: addDaysISO(selectedDate, -7),
      endISO: selectedDate,
    };
  }
  if (mode === "month") {
    return {
      startISO: addDaysISO(selectedDate, -30),
      endISO: selectedDate,
    };
  }
  return { startISO: selectedDate, endISO: selectedDate };
}
function formatLongDate(iso) {
  const d = isoToLocalDate(iso);
  if (!d) return iso || "—";
  return `${WEEKDAYS_IT[d.getDay()]} ${d.getDate()} ${MONTHS_IT_LOWER[d.getMonth()]} ${d.getFullYear()}`;
}
function formatPeriodLabel(mode, selectedDate) {
  if (!selectedDate) return "—";
  if (mode === "day") return formatLongDate(selectedDate);
  if (mode === "week" || mode === "month") {
    return `Fino a ${formatLongDate(selectedDate)}`;
  }
  return formatLongDate(selectedDate);
}
function degToCardinal8(v) {
  const nn = Number(v);
  if (!Number.isFinite(nn)) return "";
  const d = ((nn % 360) + 360) % 360;
  const ix = Math.round(d / 45) % 8;
  return ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][ix];
}
function niceStep(range, targetTicks = 6) {
  if (!Number.isFinite(range) || range <= 0) return 1;
  const rough = range / targetTicks;
  const pow10 = Math.pow(10, Math.floor(Math.log10(rough)));
  const r = rough / pow10;
  let step;
  if (r <= 1) step = 1;
  else if (r <= 2) step = 2;
  else if (r <= 2.5) step = 2.5;
  else if (r <= 5) step = 5;
  else step = 10;
  return step * pow10;
}
function axisNice(min, max, targetTicks = 6) {
  if (!Number.isFinite(min) || !Number.isFinite(max) || min === max) {
    return { min: 0, max: 1, interval: 0.2 };
  }
  const range = max - min;
  const interval = niceStep(range, targetTicks);
  const niceMin = Math.floor(min / interval) * interval;
  const niceMax = Math.ceil(max / interval) * interval;
  return { min: niceMin, max: niceMax, interval };
}
function pointAtOrBeforeTimestamp(pairs, timestamp) {
  if (!Array.isArray(pairs) || !Number.isFinite(Number(timestamp))) return null;
  const limit = Number(timestamp);
  for (let i = pairs.length - 1; i >= 0; i -= 1) {
    const point = pairs[i];
    const x = Number(point?.[0]);
    const y = n(point?.[1]);
    if (Number.isFinite(x) && x <= limit && Number.isFinite(y)) {
      return [x, y];
    }
  }
  return null;
}
function makeRealtimePulseSeries(
  dataPairs,
  timestamp,
  yAxisIndex = 0,
  seriesName = "Dato live",
) {
  const point = pointAtOrBeforeTimestamp(dataPairs, timestamp);
  if (!point) return null;
  return {
    name: seriesName,
    type: "effectScatter",
    data: [point],
    yAxisIndex,
    coordinateSystem: "cartesian2d",
    symbol: "circle",
    symbolSize: 6,
    showEffectOn: "render",
    animation: true,
    rippleEffect: {
      brushType: "stroke",
      scale: 3,
      period: 1.8,
      number: 2,
    },
    itemStyle: {
      color: "#ef4444",
      borderColor: "#ffffff",
      borderWidth: 1.5,
      shadowBlur: 6,
      shadowColor: "rgba(239, 68, 68, 0.55)",
    },
    emphasis: { scale: false },
    tooltip: { show: false },
    silent: true,
    zlevel: 10,
    z: 100,
  };
}
function trimTrailingNullPoints(pairs) {
  if (!Array.isArray(pairs) || !pairs.length) return [];
  let lastValidIndex = -1;
  for (let index = pairs.length - 1; index >= 0; index -= 1) {
    const timestamp = Number(pairs[index]?.[0]);
    const value = n(pairs[index]?.[1]);
    if (Number.isFinite(timestamp) && Number.isFinite(value)) {
      lastValidIndex = index;
      break;
    }
  }
  return lastValidIndex >= 0 ? pairs.slice(0, lastValidIndex + 1) : [];
}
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
    left: isMobile ? 10 : 14,
    top: isMobile ? 9 : 13,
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
function formatChartDateReference(mode, startTimestamp, endTimestamp, selectedDate) {
  if (mode === "day") {
    const date = isoToLocalDate(selectedDate);
    if (!date) return "";
    return `${date.getDate()} ${MONTHS_IT_LOWER[date.getMonth()]} ${date.getFullYear()}`;
  }
  const start = Number.isFinite(Number(startTimestamp))
    ? new Date(Number(startTimestamp))
    : null;
  const end = Number.isFinite(Number(endTimestamp))
    ? new Date(Number(endTimestamp))
    : null;
  if (!start || !end) return "";
  const startDay = start.getDate();
  const endDay = end.getDate();
  const startMonth = MONTHS_IT_LOWER[start.getMonth()];
  const endMonth = MONTHS_IT_LOWER[end.getMonth()];
  const startYear = start.getFullYear();
  const endYear = end.getFullYear();
  if (startYear === endYear && start.getMonth() === end.getMonth()) {
    return `Dal ${startDay} al ${endDay} ${endMonth} ${endYear}`;
  }
  if (startYear === endYear) {
    return `Dal ${startDay} ${startMonth} al ${endDay} ${endMonth} ${endYear}`;
  }
  return `Dal ${startDay} ${startMonth} ${startYear} al ${endDay} ${endMonth} ${endYear}`;
}
function makeDailyBoundaryMarkLine(mode, startTimestamp, endTimestamp) {
  if (mode === "day") return null;
  const start = Number(startTimestamp);
  const end = Number(endTimestamp);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) {
    return null;
  }
  const first = new Date(start);
  first.setHours(0, 0, 0, 0);
  if (first.getTime() <= start) first.setDate(first.getDate() + 1);
  const data = [];
  const cursor = new Date(first);
  let guard = 0;
  while (cursor.getTime() < end && guard < 40) {
    data.push({ xAxis: cursor.getTime() });
    cursor.setDate(cursor.getDate() + 1);
    guard += 1;
  }
  if (!data.length) return null;
  return {
    silent: true,
    symbol: "none",
    label: { show: false },
    lineStyle: {
      color: "rgba(148, 163, 184, 0.18)",
      width: 1,
      type: "solid",
    },
    data,
  };
}
function makePeriodTimeline(startISO, endISO, stepMinutes = 60) {
  const start = isoToLocalDate(startISO, 0);
  const endExclusive = isoToLocalDate(addDaysISO(endISO, 1), 0);
  if (!start || !endExclusive || start >= endExclusive) return [];
  const out = [];
  let cursor = new Date(start);
  let safety = 0;
  const maxSteps = Math.max(1, Math.ceil(((endExclusive - start) / 60000) / Math.max(1, stepMinutes)) + 4);
  while (cursor < endExclusive && safety < maxSteps) {
    out.push(cursor.getTime());
    const next = new Date(cursor);
    next.setMinutes(next.getMinutes() + stepMinutes, 0, 0);
    if (next.getTime() <= cursor.getTime()) break;
    cursor = next;
    safety += 1;
  }
  return out;
}
function dailyTempField(row, field) {
  const value = n(row?.[field]);
  return Number.isFinite(value) ? value : NaN;
}
function dailyTmin(row) {
  return dailyTempField(row, "tmin");
}
function dailyTmax(row) {
  return dailyTempField(row, "tmax");
}
function dailyTmean(row) {
  const raw = n(row?.tmean);
  const tmin = dailyTmin(row);
  const tmax = dailyTmax(row);
  const mid =
    Number.isFinite(tmin) && Number.isFinite(tmax) ? (tmin + tmax) / 2 : NaN;
  if (Number.isFinite(raw)) {
    return raw;
  }
  if (Number.isFinite(mid)) return mid;
  return NaN;
}
function dailyRain(row) {
  const v = n(row?.rain_total);
  return Number.isFinite(v) ? v : NaN;
}
function dailyGust(row) {
  const v = n(row?.gust_max);
  return Number.isFinite(v) ? v : NaN;
}
function firstFiniteField(row, keys = []) {
  for (const key of keys) {
    const value = n(row?.[key]);
    if (Number.isFinite(value)) return value;
  }
  return NaN;
}
function longestDrySpellDays(rows, threshold = 1) {
  let longest = 0;
  let current = 0;
  for (const row of Array.isArray(rows) ? rows : []) {
    const rain = dailyRain(row);
    if (Number.isFinite(rain) && rain < threshold) {
      current += 1;
      longest = Math.max(longest, current);
    } else {
      current = 0;
    }
  }
  return longest;
}
function yearlyExpectedDays(year) {
  const y = Number(year);
  if (!Number.isFinite(y)) return 365;
  const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  return leap ? 366 : 365;
}
function longestWetSpellDays(rows, threshold = 1) {
  let longest = 0;
  let current = 0;
  for (const row of Array.isArray(rows) ? rows : []) {
    const rain = dailyRain(row);
    if (Number.isFinite(rain) && rain >= threshold) {
      current += 1;
      longest = Math.max(longest, current);
    } else {
      current = 0;
    }
  }
  return longest;
}
export async function getStaticProps() {
  const rows = (await readDailyLive())
    .filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(String(r?.date || "")))
    .sort((a, b) => String(a?.date || "").localeCompare(String(b?.date || "")));
  const overrides = await readMonthlyOverridesLive();
  const years = Array.from(
    new Set(rows.map((r) => String(r?.date || "").slice(0, 4)).filter(Boolean)),
  ).sort((a, b) => b.localeCompare(a));
  const start = rows.length ? rows[0].date : null;
  const end = rows.length ? rows[rows.length - 1].date : null;
  const byYear = new Map();
  for (const r of rows) {
    const y = String(r?.date || "").slice(0, 4);
    if (!y) continue;
    if (!byYear.has(y)) byYear.set(y, []);
    byYear.get(y).push(r);
  }
  const yearStats = years.map((y) => {
    const d = byYear.get(y) || [];
    const byMonth = new Map();
    for (const row of d) {
      const ym = String(row?.date || "").slice(0, 7);
      if (!ym) continue;
      if (!byMonth.has(ym)) byMonth.set(ym, []);
      byMonth.get(ym).push(row);
    }
    const monthly = Array.from(byMonth.keys())
      .sort()
      .map((ym) => {
        const arr = byMonth.get(ym) || [];
        const rawRainSum = sumFinite(arr.map((x) => x.rain_total));
        const rainOverride = findMonthlyOverride(overrides, ym, "rainSum");
        const resolvedRain = applyRainMonthOverride(rawRainSum, rainOverride);
        return {
          ym,
          rainSum: resolvedRain.value,
          rainIsOverride: resolvedRain.isOverride,
          rainLabel: resolvedRain.label,
          rainSource: resolvedRain.source,
          rainNote: resolvedRain.note,
        };
      });
    const overrideMonths = monthly.filter((m) => m.rainIsOverride);
    const tminValues = d.map((x) => dailyTmin(x)).filter(Number.isFinite);
    const tmeanValues = d.map((x) => dailyTmean(x)).filter(Number.isFinite);
    const tmaxValues = d.map((x) => dailyTmax(x)).filter(Number.isFinite);
    const rainValues = d.map((x) => dailyRain(x)).filter(Number.isFinite);
    const rainRateValues = d.map((x) => firstFiniteField(x, ["rainrate_max", "rain_rate_max", "rain_rate_mmph_max"])).filter(Number.isFinite);
    const humidityMeanValues = d
      .map((row) =>
        firstFiniteField(row, [
          "rh_mean",
          "rh_avg",
          "humidity_mean",
          "humidity_avg",
          "rh_pct_mean",
          "rh_pct_avg",
        ]),
      )
      .filter(Number.isFinite);
    const humidityMinValues = d
      .map((row) =>
        firstFiniteField(row, [
          "rh_min",
          "humidity_min",
          "rh_pct_min",
        ]),
      )
      .filter(Number.isFinite);
    const humidityMaxValues = d
      .map((row) =>
        firstFiniteField(row, [
          "rh_max",
          "humidity_max",
          "rh_pct_max",
        ]),
      )
      .filter(Number.isFinite);
    const windMeanValues = d
      .map((row) =>
        firstFiniteField(row, [
          "wind_mean",
          "wind_avg",
          "wind_kmh_mean",
          "wind_kmh_avg",
          "wind_speed_mean",
          "wind_speed_avg",
        ]),
      )
      .filter(Number.isFinite);
    const windMaxMeanValues = d
      .map((row) =>
        firstFiniteField(row, [
          "wind_max",
          "wind_kmh_max",
          "wind_speed_max",
        ]),
      )
      .filter(Number.isFinite);
    const gustMeanValues = d
      .map((row) =>
        firstFiniteField(row, [
          "gust_mean",
          "gust_avg",
          "gust_kmh_mean",
          "gust_kmh_avg",
          "wind_gust_mean",
          "wind_gust_avg",
        ]),
      )
      .filter(Number.isFinite);
    const gustMaxValues = d
      .map((row) =>
        firstFiniteField(row, [
          "gust_max",
          "gust_kmh",
          "gust_kmh_max",
          "wind_gust_max",
          "wind_gust_kmh",
        ]),
      )
      .filter(Number.isFinite);
    const pressureMeanValues = d
      .map((row) =>
        firstFiniteField(row, [
          "press_mean",
          "press_avg",
          "pressure_mean",
          "pressure_avg",
          "press_hpa_mean",
          "press_hpa_avg",
        ]),
      )
      .filter(Number.isFinite);
    const pressureMinValues = d
      .map((row) =>
        firstFiniteField(row, [
          "press_min",
          "pressure_min",
          "press_hpa_min",
        ]),
      )
      .filter(Number.isFinite);
    const pressureMaxValues = d
      .map((row) =>
        firstFiniteField(row, [
          "press_max",
          "pressure_max",
          "press_hpa_max",
        ]),
      )
      .filter(Number.isFinite);
    const solarMeanDayValues = d.map((row) => firstFiniteField(row, ["solar_mean_pos"])).filter(Number.isFinite);
    const solarMaxDayValues = d.map((row) => firstFiniteField(row, ["solar_max"])).filter(Number.isFinite);
    const uvMeanDayValues = d.map((row) => firstFiniteField(row, ["uv_mean_pos"])).filter(Number.isFinite);
    const uvMaxDayValues = d.map((row) => firstFiniteField(row, ["uv_max"])).filter(Number.isFinite);
    const rainSum = sumFinite(monthly.map((m) => m.rainSum));
    const expectedDays = yearlyExpectedDays(y);
    const lastDate = d.length ? String(d[d.length - 1]?.date || "") : "";
    const yearEnded = lastDate === `${y}-12-31`;
    const coverage = expectedDays > 0 ? d.length / expectedDays : 0;
    const complete = yearEnded && coverage >= 0.99;
    return {
      year: y,
      ndays: d.length,
      expectedDays,
      complete,
      tmin: tminValues.length ? Math.min(...tminValues) : null,
      tmax: tmaxValues.length ? Math.max(...tmaxValues) : null,
      tmaxLowest: tmaxValues.length ? Math.min(...tmaxValues) : null,
      tminHighest: tminValues.length ? Math.max(...tminValues) : null,
      tmean: tmeanValues.length ? avgFinite(tmeanValues) : null,
      tmeanHighest: tmeanValues.length ? Math.max(...tmeanValues) : null,
      tmeanLowest: tmeanValues.length ? Math.min(...tmeanValues) : null,
      tminMean: tminValues.length ? avgFinite(tminValues) : null,
      tmaxMean: tmaxValues.length ? avgFinite(tmaxValues) : null,
      summerDays25: tmaxValues.filter((value) => value >= 25).length,
      hotDays30: tmaxValues.filter((value) => value >= 30).length,
      hotDays35: tmaxValues.filter((value) => value >= 35).length,
      hotDays40: tmaxValues.filter((value) => value >= 40).length,
      tropicalNights20: tminValues.filter((value) => value >= 20).length,
      veryWarmNights25: tminValues.filter((value) => value >= 25).length,
      frostDays0: tminValues.filter((value) => value <= 0).length,
      rain: Number.isFinite(rainSum) ? rainSum : null,
      rainyDays: rainValues.filter((value) => value >= 1).length,
      rainDays5: rainValues.filter((value) => value >= 5).length,
      rainDays10: rainValues.filter((value) => value >= 10).length,
      rainDays20: rainValues.filter((value) => value >= 20).length,
      rainDays30: rainValues.filter((value) => value >= 30).length,
      rainDays50: rainValues.filter((value) => value >= 50).length,
      rainDays100: rainValues.filter((value) => value >= 100).length,
      dryDays1: rainValues.filter((value) => value < 1).length,
      rainMax24h: rainValues.length ? Math.max(...rainValues) : null,
      rainRateMax: rainRateValues.length ? Math.max(...rainRateValues) : null,
      drySpellMax: rainValues.length ? longestDrySpellDays(d, 1) : null,
      wetSpellMax: rainValues.length ? longestWetSpellDays(d, 1) : null,
      humidityMean: humidityMeanValues.length
        ? avgFinite(humidityMeanValues)
        : null,
      humidityMinMean: humidityMinValues.length
        ? avgFinite(humidityMinValues)
        : null,
      humidityMaxMean: humidityMaxValues.length
        ? avgFinite(humidityMaxValues)
        : null,
      humidityMin: humidityMinValues.length
        ? Math.min(...humidityMinValues)
        : null,
      humidityMinHighest: humidityMinValues.length ? Math.max(...humidityMinValues) : null,
      humidityMaxLowest: humidityMaxValues.length ? Math.min(...humidityMaxValues) : null,
      humidityMax: humidityMaxValues.length
        ? Math.max(...humidityMaxValues)
        : null,
      windMean: windMeanValues.length ? avgFinite(windMeanValues) : null,
      windMaxMean: windMaxMeanValues.length
        ? Math.max(...windMaxMeanValues)
        : null,
      gustMean: gustMeanValues.length ? avgFinite(gustMeanValues) : null,
      gustMax: gustMaxValues.length ? Math.max(...gustMaxValues) : null,
      windMaxLowest: windMaxMeanValues.length ? Math.min(...windMaxMeanValues) : null,
      gustMaxLowest: gustMaxValues.length ? Math.min(...gustMaxValues) : null,
      pressureMean: pressureMeanValues.length
        ? avgFinite(pressureMeanValues)
        : null,
      pressureMin: pressureMinValues.length
        ? Math.min(...pressureMinValues)
        : null,
      pressureMax: pressureMaxValues.length
        ? Math.max(...pressureMaxValues)
        : null,
      pressureMaxLowest: pressureMaxValues.length ? Math.min(...pressureMaxValues) : null,
      pressureMinHighest: pressureMinValues.length ? Math.max(...pressureMinValues) : null,
      solarMeanPos: solarMeanDayValues.length ? avgFinite(solarMeanDayValues) : null,
      solarDailyMaxMean: solarMaxDayValues.length ? avgFinite(solarMaxDayValues) : null,
      solarMax: solarMaxDayValues.length ? Math.max(...solarMaxDayValues) : null,
      solarMaxLowest: solarMaxDayValues.some((value) => value > 0) ? Math.min(...solarMaxDayValues.filter((value) => value > 0)) : null,
      solarDays: solarMaxDayValues.length,
      uvMeanPos: uvMeanDayValues.length ? avgFinite(uvMeanDayValues) : null,
      uvDailyMaxMean: uvMaxDayValues.length ? avgFinite(uvMaxDayValues) : null,
      uvMax: uvMaxDayValues.length ? Math.max(...uvMaxDayValues) : null,
      uvMaxLowest: uvMaxDayValues.some((value) => value > 0) ? Math.min(...uvMaxDayValues.filter((value) => value > 0)) : null,
      uvDays: uvMaxDayValues.length,
      rainHasOverride: overrideMonths.length > 0,
      rainOverrideMonthsText: overrideMonths
        .map((m) => monthFull(m.ym))
        .join(", "),
    };
  });
  const dailyDates = rows
    .map((r) => String(r?.date || "").slice(0, 10))
    .filter((iso) => /^\d{4}-\d{2}-\d{2}$/.test(iso));
  const intradayDates = Array.from(new Set(dailyDates)).sort();
  const dailyRainByDate = {};
  for (const row of rows) {
    const iso = String(row?.date || "").slice(0, 10);
    const rain = dailyRain(row);
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
      dailyRainByDate[iso] = Number.isFinite(rain) ? round1(rain) : null;
    }
  }
  const civilProtectionStatus = await readCivilProtectionLive();
  return {
    props: {
      start,
      end,
      yearStats,
      civilProtectionStatus,
      intradayDates,
      dailyRainByDate,
    },
    revalidate: 60,
  };
}
function chooseCivilSnapshot(previous, next) {
  if (!next || typeof next !== "object" || !next.advisory) return previous;
  const nextTime = Date.parse(next.checkedAt || next.updatedAt || "");
  const previousTime = Date.parse(previous?.checkedAt || previous?.updatedAt || "");
  if (!Number.isFinite(nextTime) || (Number.isFinite(previousTime) && nextTime < previousTime)) return previous;
  return next;
}
export default function Home({
  yearStats = [],
  civilProtectionStatus = null,
  start = null,
  end = null,
  intradayDates = [],
  dailyRainByDate = {},
}) {
  const [liveCivilProtectionStatus, setLiveCivilProtectionStatus] = useState(
    civilProtectionStatus,
  );
  const [showArchive, setShowArchive] = useState(false);
  useEffect(() => {
    setLiveCivilProtectionStatus((previous) => chooseCivilSnapshot(previous, civilProtectionStatus));
  }, [civilProtectionStatus]);
  useEffect(() => {
    let active = true;
    let inFlight = false;
    let controller = null;
    const loadCivilProtection = async () => {
      if (!active || inFlight) return;
      inFlight = true;
      controller = new AbortController();
      const timeout = window.setTimeout(() => controller?.abort(), 12000);
      try {
        const response = await fetch(
          `https://raw.githubusercontent.com/max-collinas1/climate-collinas1/main/public/data/protezione-civile.json?t=${Date.now()}`,
          {
            signal: controller.signal,
            cache: "no-store",
            headers: {
              Accept: "application/json",
            },
          },
        );
        if (!response.ok) return;
        const next = await response.json();
        if (active && next) {
          setLiveCivilProtectionStatus((previous) => chooseCivilSnapshot(previous, next));
        }
      } catch {} finally {
        window.clearTimeout(timeout);
        inFlight = false;
        controller = null;
      }
    };
    loadCivilProtection();
    const intervalId = window.setInterval(loadCivilProtection, 60000);
    const refreshOnFocus = () => {
      loadCivilProtection();
    };
    const refreshOnVisibility = () => {
      if (document.visibilityState === "visible") {
        loadCivilProtection();
      }
    };
    window.addEventListener("focus", refreshOnFocus);
    document.addEventListener("visibilitychange", refreshOnVisibility);
    return () => {
      active = false;
      window.clearInterval(intervalId);
      controller?.abort();
      window.removeEventListener("focus", refreshOnFocus);
      document.removeEventListener("visibilitychange", refreshOnVisibility);
    };
  }, []);
  return (
    <SiteLayout
      headerProps={{
        title: "Meteo Collinas",
        kicker: "ARCHIVIO METEO",
        start,
        end,
        showPeriod: false,
        currentPath: "/",
      }}
    >
      <CivilProtectionSection status={liveCivilProtectionStatus} />
      <div className="chartWrap">
        <PeriodChart intradayDates={intradayDates} dailyRainByDate={dailyRainByDate} />
      </div>
      <ForecastSection />
      <section className="archiveWrap" aria-label="Archivio meteorologico">
        <button type="button" className="archiveToggle" aria-expanded={showArchive} aria-controls="homeArchiveContent" onClick={() => setShowArchive((value) => !value)}>
          <span>Archivio e climatologia</span><span className="archiveArrow" aria-hidden="true">{showArchive ? "−" : "+"}</span>
        </button>
        <div id="homeArchiveContent" hidden={!showArchive}>{showArchive && <HomeLowerSection yearStats={yearStats} />}</div>
      </section>
      <style jsx>{`
        .chartWrap { margin-top: 18px; }
        .archiveWrap { margin-top: 18px; border-top: 1px solid #dfe5e7; }
        .archiveToggle { width: 100%; padding: 14px 0; border: 0; background: transparent; display: flex; align-items: center; justify-content: space-between; gap: 12px; color: #12243a; font-size: 19px; font-weight: 750; text-align: left; cursor: pointer; }
        .archiveArrow { color: #087c78; font-size: 22px; font-weight: 500; }
        @media (max-width: 600px) { .chartWrap { margin-top: 12px; } .archiveToggle { font-size: 17px; } }
      `}</style>
    </SiteLayout>
  );
}
function civilLevelMeta(level) {
  const key = String(level || "unknown").toLowerCase();
  const map = {
    green: {
      label: "Verde",
      color: "#16a34a",
      soft: "#effcf4",
      border: "#c9efd5",
      icon: "✓",
    },
    yellow: {
      label: "Gialla",
      color: "#d99a00",
      soft: "#fffaf0",
      border: "#f6df9d",
      icon: "!",
    },
    orange: {
      label: "Arancione",
      color: "#ea580c",
      soft: "#fff7ed",
      border: "#fed7aa",
      icon: "!",
    },
    red: {
      label: "Rossa",
      color: "#dc2626",
      soft: "#fef2f2",
      border: "#fecaca",
      icon: "!",
    },
    unknown: {
      label: "Da verificare",
      color: "#64748b",
      soft: "#f8fafc",
      border: "#dbe3ec",
      icon: "?",
    },
  };
  return map[key] || map.unknown;
}
function formatCivilDateTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return String(value);
  return new Intl.DateTimeFormat("it-IT", {
    timeZone: "Europe/Rome",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}
function formatCivilTime(value) {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return new Intl.DateTimeFormat("it-IT", {
    timeZone: "Europe/Rome",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}
function civilAlertHeadline(period) {
  const data = period && typeof period === "object" ? period : {};
  const meta = civilLevelMeta(data.level);
  if (data.label && !/da verificare/i.test(String(data.label))) {
    return String(data.label);
  }
  if (String(data.level || "").toLowerCase() === "unknown") {
    return "Stato da verificare";
  }
  return `Allerta ${meta.label.toLowerCase()}`;
}
function CivilProtectionStatusCard({ title, period, next = false }) {
  const data = period && typeof period === "object" ? period : {};
  const meta = civilLevelMeta(data.level);
  const risks = Array.isArray(data.risks) ? data.risks : [];
  const startTime = next ? formatCivilTime(data.validFrom) : "";
  const isUnknown = String(data.level || "unknown").toLowerCase() === "unknown";
  const badge = next
    ? startTime
      ? `DALLE ${startTime}`
      : "DA VERIFICARE"
    : isUnknown
      ? "DA VERIFICARE"
      : "IN CORSO";
  const defaultNote = next
    ? risks.length
      ? `Prevista criticità per ${risks.join(", ").toLowerCase()}.`
      : "Nessuna nuova criticità indicata per la prossima fase."
    : isUnknown
      ? "Consulta gli avvisi ufficiali per conoscere lo stato in vigore."
      : "Situazione attuale riferita alla zona di allerta di Collinas.";
  return (
    <article
      className={`civilStatusCard ${next ? "next" : "current"}`}
      style={{
        "--civil-level": meta.color,
        "--civil-soft": meta.soft,
        "--civil-border": meta.border,
      }}
    >
      <div className="civilStatusTop">
        <div>
          <h3>{title}</h3>
          <span>{formatCivilDateTime(data.validFrom)}</span>
        </div>
        <b className="civilStatusBadge">{badge}</b>
      </div>
      <div className="civilStatusHero">
        <span className="civilHeroIcon" aria-hidden="true">{meta.icon}</span>
        <div>
          <strong>{civilAlertHeadline(data)}</strong>
          {next && startTime ? <span>Dalle {startTime}</span> : null}
        </div>
      </div>
      <div className="civilStatusDivider" />
      <p className="civilStatusNote">{data.note || defaultNote}</p>
      {next ? (
        <div className="civilNextRisks">
          <span>Rischi previsti</span>
          {risks.length ? (
            <div className="civilRiskChips">
              {risks.map((risk) => (
                <b key={risk}>{risk}</b>
              ))}
            </div>
          ) : (
            <small>Nessun rischio specificato</small>
          )}
        </div>
      ) : null}
    </article>
  );
}
function CivilProtectionInfoCard({ icon, title, children }) {
  return (
    <div className="civilInfoCard">
      <span className="civilInfoIcon" aria-hidden="true">{icon}</span>
      <div>
        <strong>{title}</strong>
        {children}
      </div>
    </div>
  );
}
function civilBulletinState(advisory, now) {
  const levels = advisory?.riskLevels || {};
  const score = { green: 1, yellow: 2, orange: 3, red: 4 };
  const start = Date.parse(advisory?.validFrom || advisory?.bulletinValidFrom || "");
  const end = Date.parse(advisory?.validTo || advisory?.bulletinValidTo || "");
  const validityKnown = Number.isFinite(start) && Number.isFinite(end) && end > start;
  const expired = validityKnown && Number.isFinite(now) && now > end + 59999;
  const future = validityKnown && Number.isFinite(now) && now < start;
  const riskValues = [levels.hydrogeological, levels.hydraulic, levels.thunderstorms];
  const known = [...riskValues, advisory?.level].filter((value) => Object.hasOwn(score, value));
  const confirmed = known.filter((value) => score[value] > score.green);
  const highest = confirmed.reduce((best, value) => score[value] > score[best] ? value : best, "green");
  const complete = riskValues.every((value) => Object.hasOwn(score, value));
  const level = expired || advisory?.appliesToZone === false ? "unknown" : confirmed.length ? highest : complete && validityKnown && !future && Number.isFinite(now) ? "green" : "unknown";
  return { level, expired, future, validityKnown, complete };
}
function CivilMapImage({ url, fallback, alt, sourceUrl }) {
  const [attempt, setAttempt] = useState(0);
  const urls = [...new Set([url, fallback].filter(Boolean))];
  const src = urls[attempt];
  return src ? <a href={sourceUrl} target="_blank" rel="noreferrer"><img src={src} alt={alt} loading="lazy" onError={() => setAttempt((value) => value + 1)} /></a> : <div className="civilMapError">Mappa non disponibile · <a href={sourceUrl} target="_blank" rel="noreferrer">consulta la fonte ufficiale</a><style jsx>{`.civilMapError { font-size: 12px; padding: 10px; text-align: center; color: #536a80; } .civilMapError a { color: #147d89; }`}</style></div>;
}
function CivilProtectionSection({ status = null }) {
  const [mobileCivilDay, setMobileCivilDay] = useState("today");
  const [civilNow, setCivilNow] = useState(null);
  useEffect(() => {
    const refresh = () => setCivilNow(Date.now());
    refresh();
    const id = window.setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.clearInterval(id); window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, []);
  const data = status || {};
  const advisory = data?.advisory || null;
  const noticeState = civilBulletinState(advisory, civilNow ?? NaN);
  const riskLevels = noticeState.expired || advisory?.appliesToZone === false ? {} : advisory?.riskLevels || {};
  const sourceUrl =
    data?.sourceUrl ||
    "https://www.sardegnaambiente.it/protezionecivile/";
  const checkedAt = data?.checkedAt || data?.updatedAt || null;
  const liveCivilMirror = (value) => {
    if (!value) return null;
    if (/^https?:\/\//i.test(value)) return value;
    const clean = String(value).replace(/^\/+/, "");
    const repoPath = clean.startsWith("data/") ? `public/${clean}` : clean;
    const stamp = checkedAt ? `?t=${encodeURIComponent(checkedAt)}` : "";
    return `https://raw.githubusercontent.com/max-collinas1/climate-collinas1/main/${repoPath}${stamp}`;
  };
  const liveCivilAsset = (value, sourceImage) => {
    const source = String(sourceImage || "");
    if (/^https:\/\/(?:www\.)?sardegnaambiente\.it\/immagini\/[^?#]+\.jpe?g(?:[?#].*)?$/i.test(source)) {
      return source;
    }
    return liveCivilMirror(value);
  };
  const formatDate = (value) => {
    if (!value) return "Data non disponibile";
    const normalized = String(value).replace(
      /^(\d{2})-(\d{2})-(\d{4})$/,
      "$3-$2-$1",
    );
    const date = new Date(`${normalized}T12:00:00`);
    if (!Number.isFinite(date.getTime())) return String(value);
    return new Intl.DateTimeFormat("it-IT", {
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(date);
  };
  const formatUpdated = (value) => {
    if (!value) return "Aggiornamento automatico";
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return "Aggiornamento automatico";
    return new Intl.DateTimeFormat("it-IT", {
      timeZone: "Europe/Rome",
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  };
  const formatAlertDateTime = (value) => {
    if (!value) return null;
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return null;
    return new Intl.DateTimeFormat("it-IT", {
      timeZone: "Europe/Rome",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  };
  const formatAlertClock = (value) => {
    if (!value) return null;
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return null;
    return new Intl.DateTimeFormat("it-IT", {
      timeZone: "Europe/Rome",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  };
  const parseCivilDateParts = (value) => {
    const text = String(value || "").trim();
    let match = text.match(/^(\d{2})-(\d{2})-(\d{4})$/);
    if (match) {
      return {
        year: Number(match[3]),
        month: Number(match[2]),
        day: Number(match[1]),
      };
    }
    match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (match) {
      return {
        year: Number(match[1]),
        month: Number(match[2]),
        day: Number(match[3]),
      };
    }
    return null;
  };
  const formatRomeDateTimeParts = (value) => {
    if (!value) return null;
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return null;
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Rome",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(date);
    const get = (type) => Number(parts.find((part) => part.type === type)?.value);
    const result = {
      year: get("year"),
      month: get("month"),
      day: get("day"),
      hour: get("hour"),
      minute: get("minute"),
    };
    return Object.values(result).every(Number.isFinite) ? result : null;
  };
  const serialMinute = (parts) => {
    if (!parts) return null;
    return (
      Date.UTC(parts.year, parts.month - 1, parts.day, 0, 0, 0, 0) / 60000 +
      parts.hour * 60 +
      parts.minute
    );
  };
  const metaForLevel = (value) => {
    const level = ["green", "yellow", "orange", "red"].includes(value)
      ? value
      : "unknown";
    const map = {
      green: { label: "Nulla da segnalare", className: "green", color: "#22c55e" },
      yellow: { label: "Gialla", className: "yellow", color: "#eab308" },
      orange: { label: "Arancione", className: "orange", color: "#f97316" },
      red: { label: "Rossa", className: "red", color: "#ef4444" },
      unknown: { label: "Non verificato", className: "unknown", color: "#cbd5e1" },
    };
    return map[level];
  };
  const hydroMeta = metaForLevel(riskLevels.hydrogeological);
  const hydraulicMeta = metaForLevel(riskLevels.hydraulic);
  const thunderMeta = metaForLevel(riskLevels.thunderstorms);
  const summaryLevel = noticeState.level;
  const summary = {
    green: {
      title: "Nessuna criticità",
      description: "Nessuna criticità prevista per la zona SARD-C di Collinas.",
      icon: "✓",
    },
    yellow: {
      title: "Allerta gialla",
      description: "Criticità ordinaria prevista per la zona SARD-C di Collinas.",
      icon: "!",
    },
    orange: {
      title: "Allerta arancione",
      description: "Criticità moderata prevista per la zona SARD-C di Collinas.",
      icon: "!",
    },
    red: {
      title: "Allerta rossa",
      description: "Criticità elevata prevista per la zona SARD-C di Collinas.",
      icon: "!",
    },
    unknown: {
      title: noticeState.expired ? "Bollettino scaduto" : noticeState.future ? "Bollettino non ancora in vigore" : "Criticità da verificare",
      description: noticeState.expired ? "In attesa di un bollettino valido." : "Consulta gli avvisi della zona SARD-C.",
      icon: "?",
    },
  }[summaryLevel];
  const rawValidFrom = advisory?.validFrom || advisory?.bulletinValidFrom || null;
  const rawValidTo = advisory?.validTo || advisory?.bulletinValidTo || null;
  const validFrom = formatAlertDateTime(rawValidFrom);
  const validTo = formatAlertDateTime(rawValidTo);
  const hasValidity = Boolean(validFrom && validTo);
  const todayParts = parseCivilDateParts(data?.today?.date);
  const startParts = formatRomeDateTimeParts(rawValidFrom);
  const endParts = formatRomeDateTimeParts(rawValidTo);
  const timelineStartHour = 0;
  const baseMinute = todayParts
    ? Date.UTC(
        todayParts.year,
        todayParts.month - 1,
        todayParts.day,
        timelineStartHour,
        0,
        0,
        0,
      ) / 60000
    : null;
  const startMinute = serialMinute(startParts);
  const endMinute = serialMinute(endParts);
  const windowMinutes = 48 * 60;
  const midnightPct = 50;
  const startPct =
    Number.isFinite(baseMinute) && Number.isFinite(startMinute)
      ? Math.max(0, Math.min(100, ((startMinute - baseMinute) / windowMinutes) * 100))
      : null;
  const endPct =
    Number.isFinite(baseMinute) && Number.isFinite(endMinute)
      ? Math.max(0, Math.min(100, ((endMinute - baseMinute) / windowMinutes) * 100))
      : null;
  const hasTimeline =
    hasValidity && !noticeState.expired && noticeState.validityKnown &&
    Number.isFinite(startPct) &&
    Number.isFinite(endPct) &&
    endPct > startPct;
  const timelineStyle = hasTimeline
    ? {
        "--civil-start": `${startPct}%`,
        "--civil-width": `${Math.max(0.75, endPct - startPct)}%`,
        "--civil-mid": `${midnightPct}%`,
      }
    : {
        "--civil-mid": `${midnightPct}%`,
      };
  const todayKey = formatRomeDateTimeParts(civilNow ?? Date.parse(checkedAt || ""));
  const dateSerial = (parts) => parts ? Date.UTC(parts.year, parts.month - 1, parts.day) : NaN;
  const mapTodayMatches = dateSerial(todayParts) === dateSerial(todayKey);
  const mapTomorrowMatches = dateSerial(parseCivilDateParts(data?.tomorrow?.date)) === dateSerial(todayKey) + 86400000;
  const timelineHourTicks = Array.from({ length: 7 }, (_, index) => {
    const offset = (index + 1) * 6;
    return { pct: (offset / 48) * 100, label: `${String(offset % 24).padStart(2, "0")}:00`, major: offset === 24 };
  });
  const risks = [
    {
      key: "hydro",
      label: "Idrogeologico",
      meta: hydroMeta,
      icon: (
        <svg viewBox="0 0 24 24">
          <path d="M12 3 2.8 20h18.4L12 3Z" />
          <path d="m8.2 16.2 3.8-6.1 3.8 6.1" />
          <path d="M8.4 18.2h7.2" />
        </svg>
      ),
    },
    {
      key: "hydraulic",
      label: "Idraulico",
      meta: hydraulicMeta,
      icon: (
        <svg viewBox="0 0 24 24">
          <path d="M3 8c2 0 2 2 4 2s2-2 4-2 2 2 4 2 2-2 4-2 2 2 2 2" />
          <path d="M3 13c2 0 2 2 4 2s2-2 4-2 2 2 4 2 2-2 4-2 2 2 2 2" />
          <path d="M3 18c2 0 2 2 4 2s2-2 4-2 2 2 4 2 2-2 4-2 2 2 2 2" />
        </svg>
      ),
    },
    {
      key: "storm",
      label: "Temporali",
      meta: thunderMeta,
      icon: (
        <svg viewBox="0 0 24 24">
          <path d="M7 17h9.5a4 4 0 0 0 .7-7.9A5.5 5.5 0 0 0 6.7 8 4.5 4.5 0 0 0 7 17Z" />
          <path d="m12 15-2 4h3l-1 3 4-5h-3l2-2" />
        </svg>
      ),
    },
  ];
  return (
    <article className="lowerPanel civilCompactSection">
      <details className="civilExpandable">
        <summary className={`civilOverview ${summaryLevel}`} style={{ "--civil-overview-tone": metaForLevel(summaryLevel).color }}>
          <div className="civilOverviewMain">
            <span className="civilOverviewDot" aria-hidden="true" />
            <div className="civilOverviewText"><strong>Protezione Civile <small>SARD-C</small></strong><b>{summary.title}{noticeState.future && summaryLevel !== "unknown" ? " prevista" : ""}{summaryLevel !== "unknown" && !noticeState.validityKnown ? " · validità da verificare" : ""}</b></div>
          </div>
          <div className="civilOverviewSide">
            {hasValidity && <span className="civilOverviewValidity">{validFrom} – {validTo}</span>}
            <span className="civilOverviewChecked">{checkedAt ? `Controllo ${formatUpdated(checkedAt)}` : "Controllo non disponibile"}</span>
          </div>
          <span className="civilOverviewChevron" aria-hidden="true">⌄</span>
        </summary>
        <div className="civilExpandedBody">
      <section className="civilCompactTimelinePanel">
        <div className="civilCompactTimelineTitle">
          <strong>
            Validità · Bacini Montevecchio–Pischilappiu
          </strong>
          {hasValidity ? (
            <div className="civilCompactValidityText">
              <span>{validFrom}</span>
              <b>→</b>
              <span>{validTo}</span>
            </div>
          ) : null}
        </div>
        <div
          className={`civilCompactTimeline ${summaryLevel}`}
          style={{ ...timelineStyle, "--civil-tone": metaForLevel(summaryLevel).color }}
        >
          <span className="civilCompactBase" />
          {timelineHourTicks.map((tick) => (
            <i
              key={`${tick.pct}-${tick.label}`}
              className={`civilCompactHourTick ${tick.major ? "major" : ""}`}
              style={{ left: `${tick.pct}%` }}
              aria-hidden="true"
            >
              {tick.label ? <span>{tick.label}</span> : null}
            </i>
          ))}
          <i className="civilCompactMid" />
          {hasTimeline ? (
            <>
              <span className="civilCompactSegment" />
              <i className="civilCompactNode start" />
              <i className="civilCompactNode end" />
              {endPct - startPct >= 12 && startMinute >= baseMinute && <em className="civilCompactClock start">{formatAlertClock(rawValidFrom)}</em>}
              {endPct - startPct >= 12 && endMinute <= baseMinute + windowMinutes && <em className="civilCompactClock end">{formatAlertClock(rawValidTo)}</em>}
            </>
          ) : (
            <em className="civilCompactUnavailable">Periodo non disponibile</em>
          )}
        </div>
        <div className="civilCompactDays">
          <span>{formatDate(data?.today?.date)}</span>
          <span>{formatDate(data?.tomorrow?.date)}</span>
        </div>
      </section>
      <div className="civilMobileTabs" role="group" aria-label="Seleziona la mappa">
        <button
          type="button"
          className={mobileCivilDay === "today" ? "active" : ""} aria-pressed={mobileCivilDay === "today"}
          onClick={() => setMobileCivilDay("today")}
        >
          {mapTodayMatches ? "Oggi" : "Prima mappa"}
        </button>
        <button
          type="button"
          className={mobileCivilDay === "tomorrow" ? "active" : ""} aria-pressed={mobileCivilDay === "tomorrow"}
          onClick={() => setMobileCivilDay("tomorrow")}
        >
          {mapTomorrowMatches ? "Domani" : "Seconda mappa"}
        </button>
      </div>
      <div className="civilCompactMain">
        <div className="civilCompactMaps">
          <section
            className={`civilCompactMapCard ${
              mobileCivilDay === "today" ? "mobileActive" : "mobileInactive"
            }`}
          >
            <div className="civilCompactMapHead">
              <div>
                <h3>{mapTodayMatches ? "Oggi" : "Mappa del"}</h3>
                <span>{formatDate(data?.today?.date)}</span>
              </div>
              {data?.today?.pending && <small className="mapPending">In attesa</small>}
            </div>
            <div className="civilCompactMapVisual">
              {data?.today?.mapUrl && !data?.today?.pending ? (
                <CivilMapImage key={`today-${checkedAt}-${data.today.mapUrl}`} url={liveCivilAsset(data.today.mapUrl, data.today.sourceImage)} fallback={liveCivilMirror(data.today.mapUrl)} sourceUrl={sourceUrl} alt={`Mappa ufficiale di criticità per ${formatDate(data?.today?.date)}`} />
              ) : (
                <div className="civilCompactMapEmpty">
                  {data?.today?.note || "Mappa non disponibile"}
                </div>
              )}
            </div>
          </section>
          <section
            className={`civilCompactMapCard ${
              mobileCivilDay === "tomorrow" ? "mobileActive" : "mobileInactive"
            }`}
          >
            <div className="civilCompactMapHead">
              <div>
                <h3>{mapTomorrowMatches ? "Domani" : "Mappa del"}</h3>
                <span>{formatDate(data?.tomorrow?.date)}</span>
              </div>
              {data?.tomorrow?.pending && <small className="mapPending">In attesa</small>}
            </div>
            <div className="civilCompactMapVisual">
              {data?.tomorrow?.mapUrl && !data?.tomorrow?.pending ? (
                <CivilMapImage key={`tomorrow-${checkedAt}-${data.tomorrow.mapUrl}`} url={liveCivilAsset(data.tomorrow.mapUrl, data.tomorrow.sourceImage)} fallback={liveCivilMirror(data.tomorrow.mapUrl)} sourceUrl={sourceUrl} alt={`Mappa ufficiale di criticità per ${formatDate(data?.tomorrow?.date)}`} />
              ) : (
                <div className="civilCompactMapEmpty">
                  {data?.tomorrow?.note || "Mappa non disponibile"}
                </div>
              )}
            </div>
          </section>
        </div>
        <aside className={`civilCompactStatus ${summaryLevel}`}>
          <div className="civilCompactStatusHead">
            <span>{summary.icon}</span>
            <div><strong>Zona SARD-C</strong><p>{noticeState.expired ? "Bollettino scaduto" : noticeState.future ? "Validità futura" : !noticeState.complete ? "Verifica parziale" : "Livelli del bollettino"}</p></div>
          </div>
          <div className="civilCompactRisks">
            {risks.map((risk) => (
              <div className="civilCompactRisk" key={risk.key}>
                <span className="civilCompactRiskIcon" aria-hidden="true">
                  {risk.icon}
                </span>
                <div className="civilCompactRiskBody">
                  <div className="civilCompactRiskTop">
                    <strong>{risk.label}</strong>
                    <b className={`riskBadge ${risk.meta.className}`}>{risk.meta.label}</b>
                  </div>
                </div>
              </div>
            ))}
          </div>
          <a
            className="civilCompactButton"
            href={advisory?.detailSourceUrl || advisory?.url || sourceUrl}
            target="_blank"
            rel="noreferrer"
          >
            Bollettino ufficiale
            <span aria-hidden="true">→</span>
          </a>
          <a className="civilRegionalLink" href={data?.bulletinSourceUrl || sourceUrl} target="_blank" rel="noreferrer">Protezione Civile regionale ↗</a>
        </aside>
      </div>
        </div>
      </details>
      <style jsx>{`
        .civilCompactSection { margin: 0; min-width: 0; }
        .civilExpandable { min-width: 0; }
        .civilExpandable summary::-webkit-details-marker { display: none; }
        .civilOverview { color: #17364b; cursor: pointer; list-style: none; display: flex; align-items: center; gap: 12px; padding: 9px 13px; background: #fff; border: 1px solid #dfe9ef; border-radius: 12px; min-height: 36px; }
        .civilOverview:hover { border-color: #b7c8d4; }
        .civilOverview:focus-visible { outline: 2px solid #147d89; outline-offset: 2px; }
        .civilOverview.yellow { background: #fff8df; border-color: #e4c262; }
        .civilOverview.orange { background: #fff0e3; border-color: #ebac76; }
        .civilOverview.red { background: #fff0ef; border-color: #ef9b98; }
        .civilOverview.unknown { background: #f8fafc; border-color: #d3dee7; }
        .civilOverviewMain { display: flex; align-items: center; gap: 9px; min-width: 0; flex: 1; }
        .civilOverviewDot { width: 10px; height: 10px; border-radius: 50%; background: var(--civil-overview-tone); flex: 0 0 10px; }
        .civilOverviewText { display: flex; align-items: center; flex-wrap: wrap; gap: 5px 12px; }
        .civilOverviewText strong { font-size: 13px; font-weight: 720; }
        .civilOverviewText strong small { font-size: 10px; color: #607789; font-weight: 500; margin-left: 4px; }
        .civilOverviewText b { font-size: 12px; color: #315a46; font-weight: 700; }
        .civilOverview.yellow .civilOverviewText b { color: #835800; }
        .civilOverview.orange .civilOverviewText b { color: #963d00; }
        .civilOverview.red .civilOverviewText b { color: #b11d26; }
        .civilOverview.unknown .civilOverviewText b { color: #526579; }
        .civilOverviewSide { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 3px 12px; text-align: right; }
        .civilOverviewValidity, .civilOverviewChecked { font-size: 10px; color: #536b7d; }
        .civilOverviewChevron { font-size: 22px; color: #536b7d; line-height: 1; flex: 0 0 auto; }
        .civilExpandable[open] .civilOverviewChevron { transform: rotate(180deg); }
        .civilExpandedBody { display: flex; flex-direction: column; gap: 8px; padding: 9px; margin-top: 6px; border: 1px solid #dfe9ef; border-radius: 14px; background: #fff; }
        .civilCompactTimelinePanel { min-width: 0; border-radius: 10px; padding: 10px 20px 8px; background: #f1f5f8; }
        .civilCompactTimelineTitle { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px; }
        .civilCompactTimelineTitle strong { color: #17364b; font-size: 12px; font-weight: 700; }
        .civilCompactValidityText { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; color: #526b7f; font-size: 11px; }
        .civilCompactTimeline { position: relative; height: 48px; margin: 4px 9px 0; }
        .civilCompactBase, .civilCompactSegment { position: absolute; top: 50%; transform: translateY(-50%); height: 5px; border-radius: 999px; }
        .civilCompactBase { left: 0; right: 0; background: #d4dfe8; }
        .civilCompactSegment { left: var(--civil-start,0%); width: var(--civil-width,0%); background: var(--civil-tone,#94a3b8); }
        .civilCompactMid { position: absolute; top: 17px; bottom: 17px; left: var(--civil-mid,50%); width: 2px; background: #9cadbd; }
        .civilCompactHourTick { position: absolute; top: 50%; width: 1px; height: 10px; background: #b5c5d2; transform: translate(-50%,-50%); z-index: 2; }
        .civilCompactHourTick.major { height: 14px; width: 2px; }
        .civilCompactHourTick span { position: absolute; top: 13px; left: 50%; transform: translateX(-50%); color: #5e7387; font-size: 9px; font-style: normal; white-space: nowrap; }
        .civilCompactNode { position: absolute; left: var(--civil-start); top: 50%; width: 10px; height: 10px; border: 2px solid var(--civil-tone); background: #fff; border-radius: 50%; transform: translate(-50%,-50%); }
        .civilCompactNode.end, .civilCompactClock.end { left: calc(var(--civil-start) + var(--civil-width)); }
        .civilCompactClock { position: absolute; left: var(--civil-start); top: 0; transform: translateX(-50%); font-size: 10px; font-style: normal; font-weight: 750; color: #17364b; }
        .civilCompactUnavailable { position: absolute; top: 2px; left: 50%; transform: translateX(-50%); white-space: nowrap; font-size: 10px; color: #536b7d; font-style: normal; }
        .civilCompactDays { display: flex; justify-content: space-between; color: #536b7d; font-size: 10px; gap: 8px; }
        .civilMobileTabs { display: none; }
        .civilCompactMain { display: grid; grid-template-columns: minmax(0,1.65fr) minmax(260px,1fr); gap: 8px; }
        .civilCompactMaps { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 8px; min-width: 0; }
        .civilCompactMapCard { padding: 10px; min-width: 0; display: flex; flex-direction: column; gap: 7px; background: #f2f6f9; border-radius: 12px; }
        .civilCompactMapHead { display: flex; justify-content: space-between; gap: 6px; align-items: center; }
        .civilCompactMapHead h3 { margin: 0; font-size: 14px; color: #17364b; }
        .civilCompactMapHead span { color: #5c7285; font-size: 11px; }
        .mapPending { color: #7a5a17; font-size: 10px; }
        .civilCompactMapVisual { height: 175px; min-width: 0; display: flex; align-items: center; justify-content: center; border-radius: 8px; background: #fff; overflow: hidden; }
        .civilCompactMapVisual :global(a) { max-width: 100%; max-height: 100%; display: flex; align-items: center; justify-content: center; }
        .civilCompactMapVisual :global(img) { display: block; max-width: 100%; max-height: 169px; object-fit: contain; }
        .civilCompactMapEmpty { color: #536b7d; text-align: center; padding: 10px; font-size: 11px; }
        .civilCompactStatus { display: flex; flex-direction: column; min-width: 0; padding: 11px 12px; background: #f2f6f9; border-radius: 12px; gap: 10px; }
        .civilCompactStatusHead { display: flex; align-items: center; gap: 8px; color: #17364b; }
        .civilCompactStatusHead > span { width: 30px; height: 30px; display: grid; place-items: center; border-radius: 9px; background: #e3eee8; color: #218558; font-size: 18px; font-weight: 750; flex-shrink: 0; }
        .civilCompactStatus.yellow .civilCompactStatusHead > span { background: #fff0c1; color: #896000; }
        .civilCompactStatus.orange .civilCompactStatusHead > span { background: #ffddc6; color: #a64b10; }
        .civilCompactStatus.red .civilCompactStatusHead > span { background: #ffd9df; color: #b71e39; }
        .civilCompactStatus.unknown .civilCompactStatusHead > span { background: #e3eaf1; color: #526579; }
        .civilCompactStatusHead strong { font-size: 13px; }
        .civilCompactStatusHead p { margin: 2px 0 0; font-size: 11px; color: #526b7f; }
        .civilCompactRisks { display: grid; gap: 7px; }
        .civilCompactRisk { display: grid; grid-template-columns: 24px minmax(0,1fr); align-items: center; gap: 7px; }
        .civilCompactRiskIcon { color: #476d85; display: grid; place-items: center; }
        .civilCompactRiskIcon :global(svg) { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
        .civilCompactRiskBody { min-width: 0; }
        .civilCompactRiskTop { display: flex; justify-content: space-between; gap: 5px; align-items: center; }
        .civilCompactRiskTop strong { color: #17364b; font-size: 12px; font-weight: 650; }
        .riskBadge { padding: 4px 7px; border-radius: 6px; font-size: 10px; font-weight: 700; text-align: center; }
        .riskBadge.green { background: #dcefe5; color: #17613c; }
        .riskBadge.yellow { background: #fff0c1; color: #835800; }
        .riskBadge.orange { background: #ffddc6; color: #983b00; }
        .riskBadge.red { background: #ffd9df; color: #ab2135; }
        .riskBadge.unknown { background: #e1e9f1; color: #4a6074; }
        .civilCompactButton { margin-top: auto; display: flex; align-items: center; justify-content: center; gap: 7px; min-height: 34px; border-radius: 8px; background: #176b7e; color: #fff; text-decoration: none; font-size: 12px; font-weight: 700; }
        .civilCompactButton:hover { background: #105567; }
        .civilRegionalLink { color: #176b7e; text-align: center; font-size: 11px; font-weight: 650; text-decoration: none; }
        .civilRegionalLink:hover { text-decoration: underline; }
        @media (max-width: 790px) { .civilCompactMain { grid-template-columns: 1fr; } }
        @media (max-width: 600px) {
          .civilOverview { padding: 9px; flex-wrap: wrap; gap: 6px 9px; }
          .civilOverviewMain { flex-basis: calc(100% - 33px); }
          .civilOverviewSide { order: 2; flex: 1; justify-content: flex-start; text-align: left; gap: 3px 8px; }
          .civilOverviewText b { font-size: 11px; }
          .civilExpandedBody { padding: 6px; gap: 6px; }
          .civilCompactTimelinePanel { padding: 8px 10px; }
          .civilCompactTimelineTitle { gap: 4px; }
          .civilCompactHourTick:not(.major) span { display: none; }
          .civilMobileTabs { display: grid; grid-template-columns: 1fr 1fr; gap: 5px; }
          .civilMobileTabs button { min-height: 34px; color: #31566d; background: #eef4f7; border: 1px solid #dce6ee; border-radius: 8px; font-size: 12px; cursor: pointer; }
          .civilMobileTabs button.active { background: #176b7e; color: #fff; border-color: #176b7e; }
          .civilCompactMaps { grid-template-columns: 1fr; }
          .civilCompactMapCard.mobileInactive { display: none; }
          .civilCompactMapVisual { height: 170px; }
        }
            `}</style>
    </article>
  );
}
function HomeLowerSection({
  yearStats = [],
}) {
  const router = useRouter();
  const [annualViewportWidth, setAnnualViewportWidth] = useState(1280);
  useEffect(() => {
    const updateWidth = () => setAnnualViewportWidth(window.innerWidth);
    updateWidth();
    window.addEventListener("resize", updateWidth, { passive: true });
    return () => window.removeEventListener("resize", updateWidth);
  }, []);
  const annualIsMobile = annualViewportWidth <= 720;
  const annualIsVeryNarrow = annualViewportWidth <= 430;
  const annualChartHeight = annualIsMobile
    ? annualIsVeryNarrow
      ? 340
      : 346
    : 398;
  const years = Array.isArray(yearStats) ? yearStats.slice(0, 6) : [];
  // Solo dati realmente registrati dalla stazione.
  // Gli anni incompleti restano nelle card ma non entrano nei confronti annuali.
  const comparisonYears = Array.isArray(yearStats)
    ? yearStats
        .filter((row) => row?.complete)
        .sort((a, b) => Number(a?.year) - Number(b?.year))
    : [];
  const parameterConfigs = [
    {
      key: "temperature",
      label: "Temperature",
      icon: "temperature",
      accent: "#f97316",
      indicators: [
        {
          key: "tmaxMean",
          field: "tmaxMean",
          label: "Media delle massime (°C)",
          title: "Temperatura massima media annua",
          description: "Media delle temperature massime giornaliere di ciascun anno.",
          unit: "°C",
          decimals: 1,
          percentDelta: false,
        },
        {
          key: "tmean",
          field: "tmean",
          label: "Temperatura media (°C)",
          title: "Temperatura media annua",
          description: "Media delle temperature medie giornaliere di ciascun anno.",
          unit: "°C",
          decimals: 1,
          percentDelta: false,
        },
        {
          key: "tminMean",
          field: "tminMean",
          label: "Media delle minime (°C)",
          title: "Temperatura minima media annua",
          description: "Media delle temperature minime giornaliere di ciascun anno.",
          unit: "°C",
          decimals: 1,
          percentDelta: false,
        },
        { key: "tmeanHighest", field: "tmeanHighest", label: "Temperatura media giornaliera più alta (°C)", unit: "°C", decimals: 1 },
        { key: "tminHighest", field: "tminHighest", label: "Temperatura minima giornaliera più alta (°C)", unit: "°C", decimals: 1 },
        {
          key: "tmax",
          field: "tmax",
          label: "Massima assoluta (°C)",
          title: "Temperatura massima assoluta per anno",
          description: "Temperatura più elevata registrata dalla stazione in ciascun anno.",
          unit: "°C",
          decimals: 1,
          percentDelta: false,
        },
        {
          key: "tmin",
          field: "tmin",
          label: "Minima assoluta (°C)",
          title: "Temperatura minima assoluta per anno",
          description: "Temperatura più bassa registrata dalla stazione in ciascun anno.",
          unit: "°C",
          decimals: 1,
          percentDelta: false,
        },
        {
          key: "summerDays25",
          field: "summerDays25",
          label: "Giorni con Tmax ≥ 25 °C",
          title: "Giorni annui con Tmax ≥ 25 °C",
          description: "Numero di giorni con temperatura massima almeno pari a 25 °C.",
          unit: "giorni",
          decimals: 0,
          percentDelta: true,
        },
        {
          key: "hotDays30",
          field: "hotDays30",
          label: "Giorni con Tmax ≥ 30 °C",
          title: "Giorni annui con Tmax ≥ 30 °C",
          description: "Numero di giorni con temperatura massima almeno pari a 30 °C.",
          unit: "giorni",
          decimals: 0,
          percentDelta: true,
        },
        {
          key: "hotDays35",
          field: "hotDays35",
          label: "Giorni con Tmax ≥ 35 °C",
          title: "Giorni annui con Tmax ≥ 35 °C",
          description: "Numero di giorni con temperatura massima almeno pari a 35 °C.",
          unit: "giorni",
          decimals: 0,
          percentDelta: true,
        },
        {
          key: "hotDays40",
          field: "hotDays40",
          label: "Giorni con Tmax ≥ 40 °C",
          title: "Giorni annui con Tmax ≥ 40 °C",
          description: "Numero di giorni con temperatura massima almeno pari a 40 °C.",
          unit: "giorni",
          decimals: 0,
          percentDelta: true,
        },
        {
          key: "tropicalNights20",
          field: "tropicalNights20",
          label: "Notti tropicali · Tmin ≥ 20 °C",
          title: "Notti tropicali per anno",
          description: "Numero di giorni con temperatura minima almeno pari a 20 °C.",
          unit: "giorni",
          decimals: 0,
          percentDelta: true,
        },
        {
          key: "veryWarmNights25",
          field: "veryWarmNights25",
          label: "Notti molto calde · Tmin ≥ 25 °C",
          title: "Notti molto calde per anno",
          description: "Numero di giorni con temperatura minima almeno pari a 25 °C.",
          unit: "giorni",
          decimals: 0,
          percentDelta: true,
        },
        {
          key: "frostDays0",
          field: "frostDays0",
          label: "Giorni di gelo · Tmin ≤ 0 °C",
          title: "Giorni di gelo per anno",
          description: "Numero di giorni con temperatura minima pari o inferiore a 0 °C.",
          unit: "giorni",
          decimals: 0,
          percentDelta: true,
        },
      ],
    },
    {
      key: "rain",
      label: "Precipitazioni",
      icon: "rain",
      accent: "#1677ff",
      indicators: [
        {
          key: "rain",
          field: "rain",
          label: "Precipitazione totale (mm)",
          title: "Precipitazioni totali annue",
          description: "Totale di precipitazione accumulato in ciascun anno.",
          unit: "mm",
          decimals: 1,
          percentDelta: true,
        },
        {
          key: "rainyDays",
          field: "rainyDays",
          label: "Giorni piovosi ≥ 1 mm",
          title: "Giorni piovosi annui",
          description: "Numero di giorni dell’anno con almeno 1 mm di precipitazione.",
          unit: "giorni",
          decimals: 0,
          percentDelta: true,
        },
        {
          key: "rainDays5",
          field: "rainDays5",
          label: "Giorni ≥ 5 mm",
          title: "Giorni annui con precipitazione ≥ 5 mm",
          description: "Numero di giorni dell’anno con almeno 5 mm di precipitazione.",
          unit: "giorni",
          decimals: 0,
          percentDelta: true,
        },
        {
          key: "rainDays10",
          field: "rainDays10",
          label: "Giorni ≥ 10 mm",
          title: "Giorni annui con precipitazione ≥ 10 mm",
          description: "Numero di giorni dell’anno con almeno 10 mm di precipitazione.",
          unit: "giorni",
          decimals: 0,
          percentDelta: true,
        },
        {
          key: "rainDays20",
          field: "rainDays20",
          label: "Giorni ≥ 20 mm",
          title: "Giorni annui con precipitazione ≥ 20 mm",
          description: "Numero di giorni dell’anno con almeno 20 mm di precipitazione.",
          unit: "giorni",
          decimals: 0,
          percentDelta: true,
        },
        {
          key: "rainDays30",
          field: "rainDays30",
          label: "Giorni ≥ 30 mm",
          title: "Giorni annui con precipitazione ≥ 30 mm",
          description: "Numero di giorni dell’anno con almeno 30 mm di precipitazione.",
          unit: "giorni",
          decimals: 0,
          percentDelta: true,
        },
        {
          key: "rainDays50",
          field: "rainDays50",
          label: "Giorni ≥ 50 mm",
          title: "Giorni annui con precipitazione ≥ 50 mm",
          description: "Numero di giorni dell’anno con almeno 50 mm di precipitazione.",
          unit: "giorni",
          decimals: 0,
          percentDelta: true,
        },
        {
          key: "rainDays100",
          field: "rainDays100",
          label: "Giorni ≥ 100 mm",
          title: "Giorni annui con precipitazione ≥ 100 mm",
          description: "Numero di giorni dell’anno con almeno 100 mm di precipitazione.",
          unit: "giorni",
          decimals: 0,
          percentDelta: true,
        },
        {
          key: "rainMax24h",
          field: "rainMax24h",
          label: "Massimo giornaliero (mm)",
          title: "Massima precipitazione giornaliera per anno",
          description: "Massimo accumulo registrato dalla stazione in un singolo giorno.",
          unit: "mm",
          decimals: 1,
          percentDelta: true,
        },
        {
          key: "rainRateMax",
          field: "rainRateMax",
          label: "Rateo massimo di pioggia (mm/h)",
          title: "Rateo massimo di precipitazione annuale",
          description: "Massimo rateo di precipitazione registrato in mm/h durante l'anno.",
          unit: "mm/h",
          decimals: 1,
          percentDelta: false,
        },
        {
          key: "dryDays1",
          field: "dryDays1",
          label: "Giorni secchi · < 1 mm",
          title: "Numero di giorni secchi per anno",
          description: "Numero di giorni con precipitazione inferiore a 1 mm.",
          unit: "giorni",
          decimals: 0,
          percentDelta: true,
        },
        {
          key: "drySpellMax",
          field: "drySpellMax",
          label: "Periodo secco più lungo",
          title: "Massima durata del periodo secco",
          description: "Numero massimo di giorni consecutivi con precipitazione inferiore a 1 mm.",
          unit: "giorni",
          decimals: 0,
          percentDelta: true,
        },
        {
          key: "wetSpellMax",
          field: "wetSpellMax",
          label: "Periodo piovoso più lungo",
          title: "Massima durata del periodo piovoso",
          description: "Numero massimo di giorni consecutivi con precipitazione almeno pari a 1 mm.",
          unit: "giorni",
          decimals: 0,
          percentDelta: true,
        },
      ],
    },
    {
      key: "humidity",
      label: "Umidità",
      icon: "humidity",
      accent: "#0891b2",
      indicators: [
        {
          key: "humidityMean",
          field: "humidityMean",
          label: "Umidità media annua (%)",
          title: "Umidità relativa media annua",
          description: "Media annuale dell’umidità relativa.",
          unit: "%",
          decimals: 1,
          percentDelta: true,
        },
        {
          key: "humidityMinMean",
          field: "humidityMinMean",
          label: "Umidità minima media (%)",
          title: "Umidità minima media annua",
          description: "Media annuale dei valori minimi giornalieri di umidità relativa.",
          unit: "%",
          decimals: 1,
          percentDelta: true,
        },
        {
          key: "humidityMaxMean",
          field: "humidityMaxMean",
          label: "Umidità massima media (%)",
          title: "Umidità massima media annua",
          description: "Media annuale dei valori massimi giornalieri di umidità relativa.",
          unit: "%",
          decimals: 1,
          percentDelta: true,
        },
        { key: "humidityMax", field: "humidityMax", label: "Massima assoluta (%)", unit: "%", decimals: 1 },
        { key: "humidityMin", field: "humidityMin", label: "Minima assoluta (%)", unit: "%", decimals: 1 },
        { key: "humidityMinHighest", field: "humidityMinHighest", label: "Più alta tra le minime (%)", unit: "%", decimals: 1 },
        { key: "humidityMaxLowest", field: "humidityMaxLowest", label: "Più bassa tra le massime (%)", unit: "%", decimals: 1 },
      ],
    },
    {
      key: "wind",
      label: "Vento",
      icon: "wind",
      accent: "#7c3aed",
      indicators: [
        {
          key: "windMean",
          field: "windMean",
          label: "Velocità media annua (km/h)",
          title: "Velocità media annua del vento",
          description: "Media annuale della velocità del vento. Le raffiche non sono incluse.",
          unit: "km/h",
          decimals: 1,
          percentDelta: true,
        },
        {
          key: "windMaxMean",
          field: "windMaxMean",
          label: "Massimo vento medio (km/h)",
          title: "Massimo vento medio per anno",
          description: "Massimo valore disponibile della velocità media del vento, senza raffiche.",
          unit: "km/h",
          decimals: 1,
          percentDelta: true,
        },
        {
          key: "gustMean",
          field: "gustMean",
          label: "Media delle raffiche (km/h)",
          title: "Raffica media annua",
          description: "Media annuale delle raffiche disponibili nella serie della stazione.",
          unit: "km/h",
          decimals: 1,
          percentDelta: true,
        },
        {
          key: "gustMax",
          field: "gustMax",
          label: "Raffica massima (km/h)",
          title: "Raffica massima assoluta per anno",
          description: "Raffica più intensa registrata dalla stazione in ciascun anno.",
          unit: "km/h",
          decimals: 1,
          percentDelta: true,
        },
      ],
    },
    {
      key: "pressure",
      label: "Pressione",
      icon: "pressure",
      accent: "#2563eb",
      indicators: [
        {
          key: "pressureMean",
          field: "pressureMean",
          label: "Pressione media annua (hPa)",
          title: "Pressione media annua al livello del mare",
          description: "Media annuale della pressione ridotta al livello del mare.",
          unit: "hPa",
          decimals: 1,
          percentDelta: false,
        },
        {
          key: "pressureMax",
          field: "pressureMax",
          label: "Pressione massima (hPa)",
          title: "Pressione massima annuale al livello del mare",
          description: "Massimo valore annuale della pressione ridotta al livello del mare.",
          unit: "hPa",
          decimals: 1,
          percentDelta: false,
        },
        {
          key: "pressureMin",
          field: "pressureMin",
          label: "Pressione minima (hPa)",
          title: "Pressione minima annuale al livello del mare",
          description: "Minimo valore annuale della pressione ridotta al livello del mare.",
          unit: "hPa",
          decimals: 1,
          percentDelta: false,
        },
        { key: "pressureMaxLowest", field: "pressureMaxLowest", label: "Più bassa tra le massime (hPa)", unit: "hPa", decimals: 1 },
        { key: "pressureMinHighest", field: "pressureMinHighest", label: "Più alta tra le minime (hPa)", unit: "hPa", decimals: 1 },
      ],
    },
    {
      key: "solar",
      label: "Radiazione",
      icon: "solar",
      accent: "#d97706",
      indicators: [
        { key: "solarDailyMaxMean", field: "solarDailyMaxMean", label: "Media massimi giornalieri (W/m²)", unit: "W/m²", decimals: 0 },
        { key: "solarMeanPos", field: "solarMeanPos", label: "Media con radiazione positiva (W/m²)", unit: "W/m²", decimals: 0 },
        { key: "solarMax", field: "solarMax", label: "Massimo assoluto (W/m²)", unit: "W/m²", decimals: 0 },
      ],
    },
    {
      key: "uv",
      label: "Indice UV",
      icon: "uv",
      accent: "#8b5cf6",
      indicators: [
        { key: "uvDailyMaxMean", field: "uvDailyMaxMean", label: "Media massimi giornalieri UV", unit: "", decimals: 1 },
        { key: "uvMeanPos", field: "uvMeanPos", label: "Media UV positivo", unit: "", decimals: 1 },
        { key: "uvMax", field: "uvMax", label: "Massimo UV annuale", unit: "", decimals: 1 },
      ],
    },
  ];
  const annualGroupsByParameter = {
    temperature: [
      { key: "temp-averages", label: "Medie (massime, media, minime)", title: "Temperature medie annuali", description: "Media annuale delle temperature massime, medie e minime giornaliere.", fields: ["tmaxMean", "tmean", "tminMean"], names: ["Massime", "Media", "Minime"], colors: ["#f97316", "#475569", "#60a5fa"], kind: "line", completeOnly: true },
      { key: "temp-extremes-high", label: "Estremi delle massime", title: "Estremi delle temperature massime", description: "Tmax giornaliera più alta e più bassa registrata in ciascun anno.", fields: ["tmax", "tmaxLowest"], names: ["Massima più alta", "Massima più bassa"], colors: ["#ef4444", "#f97316"], kind: "line" },
      { key: "temp-extremes-mean", label: "Estremi delle medie giornaliere", title: "Estremi delle temperature medie giornaliere", description: "Temperatura media giornaliera più alta e più bassa in ciascun anno.", fields: ["tmeanHighest", "tmeanLowest"], names: ["Media più alta", "Media più bassa"], colors: ["#475569", "#94a3b8"], kind: "line" },
      { key: "temp-extremes-low", label: "Estremi delle minime", title: "Estremi delle temperature minime", description: "Tmin giornaliera più alta e più bassa registrata in ciascun anno.", fields: ["tminHighest", "tmin"], names: ["Minima più alta", "Minima più bassa"], colors: ["#38bdf8", "#57529a"], kind: "line" },
      { key: "temp-hot-days", label: "Giorni caldi per fascia", title: "Giornate con Tmax ≥30 °C", description: "Classi non sovrapposte a partire da 30 °C: ogni giorno è contato una sola volta.", fields: ["hotDays30", "hotDays35", "hotDays40"], names: ["30–34 °C", "35–39 °C", "≥40 °C"], colors: ["#f59e0b", "#f97316", "#ef4444"], kind: "stacked-thresholds" },
      { key: "temp-warm-nights", label: "Notti calde per fascia", title: "Notti tropicali e molto calde", description: "Fasce di temperatura minima non sovrapposte.", fields: ["tropicalNights20", "veryWarmNights25"], names: ["20–24 °C", "≥25 °C"], colors: ["#60a5fa", "#7c3aed"], kind: "stacked-thresholds" },
      { key: "temp-frost", label: "Giornate di gelo", title: "Giornate di gelo", description: "Numero di giornate con temperatura minima ≤0 °C.", fields: ["frostDays0"], names: ["Tmin ≤0 °C"], colors: ["#2563eb"], kind: "bar" },
    ],
    rain: [
      { key: "rain-total", label: "Precipitazione totale", title: "Precipitazioni totali annue", description: "Accumulo annuale della stazione, comprensivo delle correzioni mensili.", fields: ["rain"], names: ["Precipitazioni"], colors: ["#0284c7"], kind: "bar" },
      { key: "rain-classes", label: "Giorni piovosi per fascia", title: "Giornate piovose per intensità", description: "Fasce giornaliere non sovrapposte, da 1 mm in su.", fields: ["rainyDays", "rainDays5", "rainDays10", "rainDays20", "rainDays30", "rainDays50", "rainDays100"], names: ["1–4,9 mm", "5–9,9 mm", "10–19,9 mm", "20–29,9 mm", "30–49,9 mm", "50–99,9 mm", "≥100 mm"], colors: ["#7dd3fc", "#38bdf8", "#0284c7", "#2563eb", "#1d4ed8", "#1e40af", "#581c87"], kind: "stacked-thresholds" },
      { key: "rain-maximum", label: "Massima pioggia giornaliera", title: "Massima precipitazione giornaliera annuale", description: "Massimo accumulo registrato in una singola giornata di ciascun anno.", fields: ["rainMax24h"], names: ["Pioggia giornaliera massima"], colors: ["#0369a1"], kind: "line" },
      { key: "rain-rate-maximum", label: "Rateo massimo di pioggia", title: "Massimo rateo di precipitazione annuale", description: "Picco annuale del rateo di pioggia registrato in mm/h.", fields: ["rainRateMax"], names: ["Rateo massimo"], colors: ["#7c3aed"], kind: "line" },
      { key: "rain-dry", label: "Giornate secche", title: "Giornate secche annue", description: "Giornate con meno di 1 mm di precipitazione.", fields: ["dryDays1"], names: ["Giornate <1 mm"], colors: ["#d97706"], kind: "bar" },
      { key: "rain-spells", label: "Periodi secchi e piovosi", title: "Massima durata dei periodi secchi e piovosi", description: "Massimo numero di giorni consecutivi per ciascuna tipologia.", fields: ["drySpellMax", "wetSpellMax"], names: ["Periodo secco", "Periodo piovoso"], colors: ["#eab308", "#0284c7"], kind: "bar-group" },
    ],
    humidity: [
      { key: "humidity-averages", label: "Medie (massime, media, minime)", title: "Umidità relativa media annuale", description: "Confronto tra media dei massimi, umidità media e media dei minimi giornalieri.", fields: ["humidityMaxMean", "humidityMean", "humidityMinMean"], names: ["Massime", "Media", "Minime"], colors: ["#22d3ee", "#0f766e", "#93c5fd"], completeOnly: true, kind: "line" },
      { key: "humidity-extremes-high", label: "Estremi delle massime", title: "Estremi delle massime di umidità relativa", description: "Più alta e più bassa tra le massime giornaliere di umidità.", fields: ["humidityMax", "humidityMaxLowest"], names: ["Massima più alta", "Massima più bassa"], colors: ["#06b6d4", "#67e8f9"], kind: "line" },
      { key: "humidity-extremes-low", label: "Estremi delle minime", title: "Estremi delle minime di umidità relativa", description: "Più alta e più bassa tra le minime giornaliere di umidità.", fields: ["humidityMinHighest", "humidityMin"], names: ["Minima più alta", "Minima più bassa"], colors: ["#2563eb", "#7c3aed"], kind: "line" },
    ],
    wind: [
      { key: "wind-averages", label: "Velocità e raffiche medie", title: "Velocità e raffiche medie annuali", description: "Medie annuali del vento e delle raffiche osservate.", fields: ["windMean", "gustMean"], names: ["Vento medio", "Raffiche medie"], colors: ["#7c3aed", "#a78bfa"], completeOnly: true, kind: "line" },
      { key: "wind-extremes-speed", label: "Estremi del vento", title: "Estremi delle velocità massime del vento", description: "Più alta e più bassa tra le velocità massime giornaliere, escluse le raffiche.", fields: ["windMaxMean", "windMaxLowest"], names: ["Vento massimo più alto", "Vento massimo più basso"], colors: ["#7c3aed", "#a78bfa"], kind: "line" },
      { key: "wind-extremes-gust", label: "Estremi delle raffiche", title: "Estremi delle raffiche annuali", description: "Più alta e più bassa tra le raffiche massime giornaliere.", fields: ["gustMax", "gustMaxLowest"], names: ["Raffica più alta", "Raffica più bassa"], colors: ["#ef4444", "#f97316"], kind: "line" },
    ],
    pressure: [
      { key: "pressure-mean", label: "Pressione media", title: "Pressione media annuale", description: "Media annuale della pressione atmosferica al livello del mare.", fields: ["pressureMean"], names: ["Pressione media"], colors: ["#2563eb"], completeOnly: true, kind: "line" },
      { key: "pressure-extremes-high", label: "Estremi delle massime", title: "Estremi delle pressioni massime", description: "Più alta e più bassa tra le pressioni massime giornaliere.", fields: ["pressureMax", "pressureMaxLowest"], names: ["Massima più alta", "Massima più bassa"], colors: ["#ef4444", "#f97316"], kind: "line" },
      { key: "pressure-extremes-low", label: "Estremi delle minime", title: "Estremi delle pressioni minime", description: "Più alta e più bassa tra le pressioni minime giornaliere.", fields: ["pressureMinHighest", "pressureMin"], names: ["Minima più alta", "Minima più bassa"], colors: ["#38bdf8", "#57529a"], kind: "line" },
    ],
    solar: [
      { key: "solar-averages", label: "Medie diurne e massime", title: "Radiazione solare annuale", description: "Media dei valori positivi e media dei massimi giornalieri, in W/m²: non è energia solare cumulata.", fields: ["solarDailyMaxMean", "solarMeanPos"], names: ["Massimi giornalieri", "Valori positivi"], colors: ["#f59e0b", "#fbbf24"], completeOnly: true, kind: "line" },
      { key: "solar-extreme", label: "Estremi annuali", title: "Estremi della radiazione solare", description: "Massimo e minimo dei picchi diurni giornalieri positivi osservati nell’anno.", fields: ["solarMax", "solarMaxLowest"], names: ["Picco più alto", "Picco più basso"], colors: ["#ff5353", "#57529a"], pointOnly: [0,1], kind: "line" },
    ],
    uv: [
      { key: "uv-averages", label: "Medie UV e massime", title: "Indice UV medio annuale", description: "Media dei valori UV positivi e media dei massimi giornalieri.", fields: ["uvDailyMaxMean", "uvMeanPos"], names: ["Massimi giornalieri", "Valori positivi"], colors: ["#8b5cf6", "#c4b5fd"], completeOnly: true, kind: "line" },
      { key: "uv-extreme", label: "Estremi UV annuali", title: "Picchi UV annuali", description: "Massimo e minimo dei picchi UV positivi giornalieri osservati nell’anno.", fields: ["uvMax", "uvMaxLowest"], names: ["Picco più alto", "Picco più basso"], colors: ["#ff5353", "#57529a"], pointOnly: [0,1], kind: "line" },
    ],
  };
  const annualColours = ["#f97316", "#0ea5e9", "#8b5cf6", "#dc2626", "#16a34a", "#d97706", "#475569"];
  const annualLabelOverrides = { "temp-averages": "Temperatura media", "temp-extremes-high": "Estremi delle massime", "temp-extremes-mean": "Estremi delle medie", "temp-extremes-low": "Estremi delle minime" };
  const annualParameterRows = (parameter, group = null) => (group?.completeOnly ? comparisonYears : yearStats).filter((row) => {
    if (parameter.key !== "solar" && parameter.key !== "uv") return true;
    const count = n(parameter.key === "solar" ? row?.solarDays : row?.uvDays);
    return Number.isFinite(count) && count > 0 && (!group?.completeOnly || count >= row.ndays * 0.7);
  });
  const groupHasData = (group, parameter) => {
    const rows = annualParameterRows(parameter, group);
    return rows.some((row) => group.fields.some((field) => Number.isFinite(n(row?.[field]))));
  };
  const parameterHasData = (parameter) =>
    (annualGroupsByParameter[parameter.key] || []).some((group) => groupHasData(group, parameter));
  const firstAvailableParameter = parameterConfigs.find(parameterHasData)?.key || "temperature";
  const [annualParameter, setAnnualParameter] = useState(firstAvailableParameter);
  const selectedParameter = parameterConfigs.find((parameter) => parameter.key === annualParameter) || parameterConfigs[0];
  const selectedGroups = (annualGroupsByParameter[selectedParameter.key] || []).filter((group) => groupHasData(group, selectedParameter));
  const firstAvailableGroup = selectedGroups[0] || annualGroupsByParameter[selectedParameter.key]?.[0];
  const [annualIndicator, setAnnualIndicator] = useState(firstAvailableGroup?.key || "temp-averages");
  useEffect(() => {
    const parameter = parameterConfigs.find((entry) => entry.key === annualParameter) || parameterConfigs[0];
    const groups = (annualGroupsByParameter[parameter.key] || []).filter((group) => groupHasData(group, parameter));
    if (groups.some((group) => group.key === annualIndicator)) return;
    if (groups[0]) setAnnualIndicator(groups[0].key);
  }, [annualParameter, annualIndicator, yearStats]);
  const selectedGroup = selectedGroups.find((group) => group.key === annualIndicator) || firstAvailableGroup;
  const selectedIndicator = selectedParameter.indicators.find((indicator) => indicator.field === selectedGroup?.fields?.[0]) || selectedParameter.indicators[0];
  const indicatorOptions = selectedGroups.map((group) => ({ key: group.key, label: group.label }));
  const parameterSelectOptions = parameterConfigs.filter(parameterHasData).map((parameter) => ({ key: parameter.key, label: parameter.label }));
  const formatAnnualValue = (value, indicator = selectedIndicator) => {
    const numeric = n(value);
    if (!Number.isFinite(numeric)) return "—";
    const formatted = numeric.toFixed(indicator.decimals ?? 1);
    return indicator.unit ? `${formatted} ${indicator.unit}` : formatted;
  };
  const annualComparisonRows = annualParameterRows(selectedParameter, selectedGroup);
  const annualSeriesRows = annualComparisonRows.map((row) => ({ ...row, value: n(row?.[selectedIndicator.field]) }));
  const chartRows = annualSeriesRows.filter((row) => (selectedGroup?.kind === "stacked-thresholds" ? selectedGroup.fields.every((field) => Number.isFinite(n(row?.[field]))) : selectedGroup?.fields?.some((field) => Number.isFinite(n(row?.[field]))))).sort((a,b) => Number(a.year) - Number(b.year));
  const validRows = chartRows.filter((row) => row.complete && Number.isFinite(row.value));
  const periodMean = validRows.length ? avgFinite(validRows.map((row) => row.value)) : NaN;
  const annualMinRow = validRows.length ? validRows.reduce((best, row) => row.value < best.value ? row : best, validRows[0]) : null;
  const annualMaxRow = validRows.length ? validRows.reduce((best, row) => row.value > best.value ? row : best, validRows[0]) : null;
  const periodStart = validRows[0]?.year || "—";
  const periodEnd = validRows[validRows.length - 1]?.year || "—";
  const periodLabel = periodStart === periodEnd ? String(periodStart) : `${periodStart}–${periodEnd}`;
  const stacked = selectedGroup?.kind === "stacked-thresholds";
  const bars = ["bar", "bar-group", "stacked-thresholds"].includes(selectedGroup?.kind);
  const groupUnits = selectedGroup?.fields?.map((field) => selectedParameter.indicators.find((indicator) => indicator.field === field)?.unit || "") || [];
  const seriesNames = selectedGroup?.names || [];
  const chartStart = chartRows[0]?.year || periodStart;
  const chartEnd = chartRows[chartRows.length - 1]?.year || periodEnd;
  const chartPeriodLabel = chartStart === chartEnd ? String(chartStart) : `${chartStart}–${chartEnd}`;
  const annualChartData = chartRows.map((row) => ({ year: String(row.year), ...Object.fromEntries((selectedGroup?.fields || []).map((field, index) => {
    const rawValue = n(row[field]);
    const nextValue = stacked && index < selectedGroup.fields.length - 1 ? n(row[selectedGroup.fields[index + 1]]) : NaN;
    const value = stacked && Number.isFinite(nextValue) ? Math.max(0, rawValue - nextValue) : rawValue;
    return [seriesNames[index], Number.isFinite(value) ? value : null];
  })) }));
  const chartIsAvailable = annualChartData.length > 0;
  const summarySeriesLabel = stacked ? selectedIndicator.label : (seriesNames[0] || selectedIndicator.label);
  const annualPlotColors = selectedGroup?.colors || [selectedParameter.accent];
  const annualLegend = [...seriesNames, ...(!bars && seriesNames.length === 1 && Number.isFinite(periodMean) ? [`Media ${periodLabel}`] : [])];
  const annualChartOption = chartIsAvailable ? {
    animation: true,
    animationDuration: 250,
    animationDurationUpdate: 250,
    title: {
      text: `${selectedGroup.title} (${chartPeriodLabel})`,
      subtext: selectedGroup.description,
      left: "center",
      top: annualIsMobile ? 9 : 20,
      itemGap: 5,
      textStyle: { fontSize: annualIsMobile ? 12 : 17, fontWeight: 800, lineHeight: annualIsMobile ? 16 : 22, color: "#0f172a" },
      subtextStyle: { fontSize: annualIsMobile ? 7.5 : 10, fontWeight: 650, color: "#64748b", width: annualIsMobile ? annualViewportWidth - 98 : undefined, overflow: "truncate" },
    },
    toolbox: { ...makeChartToolbox({filename: `meteo-collinas-annuale-${annualParameter}-${annualIndicator}`, isMobile: annualIsMobile}), left: "auto", right: annualIsMobile ? 8 : 12, top: annualIsMobile ? 48 : 53 },
    dataZoom: makePeriodDataZoom(),
    color: annualPlotColors,
    grid: annualIsMobile ? { left: 44, right: 12, top: 113, bottom: 82, containLabel: false, show: true, borderWidth: 0, backgroundColor: "rgba(248,250,252,.52)" } : { left: 60, right: 22, top: 120, bottom: 78, containLabel: false, show: true, borderWidth: 0, backgroundColor: "rgba(248,250,252,.52)" },
    tooltip: {
      trigger: "axis", triggerOn: "mousemove|click", confine: true,
      backgroundColor: "rgba(255,255,255,.98)", borderColor: "#dbe3ec", borderWidth: 1,
      padding: [9,11], axisPointer: {type: "none"},
      textStyle: {color: "#0f172a", fontSize: annualIsMobile ? 9 : 11, fontWeight: 650},
      formatter: (params) => {
        const list = Array.isArray(params) ? params : [];
        const year = String(list[0]?.axisValue ?? "");
        const rendered = list.filter((entry) => seriesNames.includes(entry.seriesName)).map((entry) => `<span style="color:${entry.color};">●</span> ${entry.seriesName}: <b>${formatAnnualValue(entry.value)}</b>`);
        const row = chartRows.find((item) => String(item.year) === year);
        const coverage = selectedParameter.key === "uv" ? n(row?.uvDays) : selectedParameter.key === "solar" ? n(row?.solarDays) : NaN;
        const coverageText = Number.isFinite(coverage) ? `<br/><span style="color:#64748b;">${coverage} giorni con dati disponibili${row?.ndays && coverage < row.ndays * 0.7 ? " (copertura parziale)" : ""}</span>` : "";
        const partialText = row && !row.complete ? `<br/><span style="color:#b45309;">Anno parziale: ${row.ndays} giorni osservati</span>` : "";
        return `<b>${year}</b><br/>${rendered.join("<br/>")}${coverageText}${partialText}`;
      },
    },
    legend: { type: "scroll", show: true, left: "center", right: 4, bottom: annualIsMobile ? 4 : 10, itemWidth: annualIsMobile ? 13 : 17, itemHeight: 8, itemGap: annualIsMobile ? 9 : 15, pageIconSize: 9, textStyle: {color: "#52637d", fontSize: annualIsMobile ? 8 : 10, fontWeight: 750}, data: annualLegend },
    xAxis: { type: "category", boundaryGap: bars, data: annualChartData.map((row) => row.year), axisTick: {show: false}, axisLine: {lineStyle: {color: "#cbd5e1", width: 1}}, axisLabel: {color: "#64748b", fontSize: annualIsMobile ? 9 : 10, interval: 0, formatter: (value, index) => {
      if (annualIsMobile && validRows.length > 8) return index === validRows.length - 1 || Number(value) % 2 === 0 ? value : "";
      return value;
    }}, splitLine: {show: true, lineStyle: {color: "rgba(148,163,184,.10)"}} },
    yAxis: { type: "value", name: groupUnits[0] || "", nameLocation: "middle", nameGap: annualIsMobile ? 32 : 42, nameTextStyle: {color: "#64748b", fontSize: annualIsMobile ? 9 : 10}, scale: !bars && ["temperature", "pressure", "humidity"].includes(selectedParameter.key), min: bars || ["giorni", "mm", "km/h", "%", "W/m²"].includes(groupUnits[0]) ? 0 : undefined, axisLine: {show: false}, axisTick: {show: false}, splitLine: {lineStyle: {color: "rgba(148,163,184,.18)", type: "dashed"}}, axisLabel: {color: "#64748b", fontSize: annualIsMobile ? 9 : 10} },
    series: [
      ...seriesNames.map((name, index) => ({
        name,
        type: bars ? "bar" : (selectedGroup?.pointOnly || []).includes(index) ? "scatter" : "line",
        data: annualChartData.map((row) => row[name]),
        ...(bars ? {barMaxWidth: annualIsMobile ? 23 : 36, stack: stacked ? "classi" : undefined, itemStyle: {color: annualPlotColors[index % annualPlotColors.length], opacity: 1, borderRadius: stacked && index < seriesNames.length - 1 ? 0 : [3,3,0,0]}} : {showSymbol: true, symbol: "circle", symbolSize: annualIsMobile ? ((selectedGroup?.pointOnly || []).includes(index) ? 7 : 5) : ((selectedGroup?.pointOnly || []).includes(index) ? 9 : 7), smooth: false, connectNulls: false, lineStyle: {width: 2.6, color: annualPlotColors[index % annualPlotColors.length]}, itemStyle: {color: annualPlotColors[index % annualPlotColors.length], borderColor: "#fff", borderWidth: 1.5}, ...(!selectedGroup?.pointOnly?.length && seriesNames.length <= 3 ? {areaStyle: {color: annualPlotColors[index % annualPlotColors.length], opacity: seriesNames.length === 1 ? 0.13 : 0.045}} : {})}),
        emphasis: {focus: "none", scale: false}, blur: {lineStyle: {opacity: 1}, itemStyle: {opacity: 1}}, z: 4,
      })),
      ...(!bars && seriesNames.length === 1 && Number.isFinite(periodMean) ? [{name: `Media ${periodLabel}`, type: "line", data: annualChartData.map(() => periodMean), symbol: "none", silent: true, lineStyle: {color: "#64748b", width: 1.5, type: "dashed"}, z: 3}] : []),
    ],
  } : null;
  const chooseParameter = (key) => {
    const next = parameterConfigs.find((parameter) => parameter.key === key) || parameterConfigs[0];
    if (!parameterHasData(next)) return;
    setAnnualParameter(next.key);
    const nextGroup = (annualGroupsByParameter[next.key] || []).find((group) => groupHasData(group, next));
    if (nextGroup) setAnnualIndicator(nextGroup.key);
  };
  return (
    <section
      className="homeLower"
      aria-label="Dati annuali e stazione meteorologica"
    >
      <article className="lowerPanel annualSection">
        <div className="annualHeader annualHeaderCentered">
          <h2>Dati Annuali</h2>
          <p>
            Consulta e confronta i dati meteorologici degli anni passati.
          </p>
        </div>
        {annualIsMobile && (
          <div className="annualMobileToolbar">
            <div className="parameterMobileControl">
              <span>Parametro</span>
              <CustomSelect
                value={annualParameter}
                options={parameterSelectOptions}
                onChange={chooseParameter}
                ariaLabel="Seleziona parametro annuale"
              />
            </div>
            <div className="indicatorControl">
              <span>Indicatore</span>
              <CustomSelect
                value={annualIndicator}
                options={indicatorOptions}
                onChange={setAnnualIndicator}
                ariaLabel="Seleziona indicatore annuale"
              />
            </div>
          </div>
        )}
        <div className="annualConceptGrid">
          <nav className="annualParameterPanel" aria-label="Parametri meteorologici annuali">
            <div className="annualPanelEyebrow">PARAMETRI</div>
            <div className="parameterTabs" role="tablist" aria-label="Parametro dei dati annuali">
              {parameterConfigs.map((parameter) => {
                const available = parameterHasData(parameter);
                const active = parameter.key === annualParameter;
                return (
                  <button
                    key={parameter.key}
                    type="button"
                    className={`parameterTab ${active ? "active" : ""}`}
                    onClick={() => chooseParameter(parameter.key)}
                    disabled={!available}
                    aria-pressed={active}
                    title={available ? parameter.label : `${parameter.label}: dati non disponibili`}
                  >
                    <span className="parameterTabIcon"><SummaryParameterIcon type={parameter.icon} /></span>
                    <span>{parameter.label}</span>
                    <span className="annualParamArrow" aria-hidden="true">›</span>
                  </button>
                );
              })}
            </div>
          </nav>
          <div className="annualChartCard annualConceptChart">
            <div className="annualChartWrap">
              {annualChartOption ? (
                <ResponsivePeriodEChart
                  option={annualChartOption}
                  height={annualChartHeight}
                  chartKey={`annual-${annualParameter}-${annualIndicator}-${annualIsMobile ? "mobile" : "desktop"}`}
                />
              ) : (
                <div className="annualChartMessage">Dati annuali non ancora disponibili per questo indicatore.</div>
              )}
            </div>
          </div>
          <aside className="annualInsightPanel" aria-label="Riepilogo statistico annuale">
            <div className="indicatorControl annualInsightIndicator">
              <span>INDICATORE</span>
              <CustomSelect
                value={annualIndicator}
                options={indicatorOptions}
                onChange={setAnnualIndicator}
                ariaLabel="Seleziona indicatore annuale"
              />
            </div>
            <div className="annualInsightHead">
              <span>PANORAMICA PERIODO</span>
              <small>{periodLabel} · anni completi</small>
              <small className="annualSummaryReference">Riferimento: {summarySeriesLabel}</small>
            </div>
            <div className="annualPeriodGrid">
              <div className="annualPeriodTile">
                <span>Media del periodo</span>
                <strong>{formatAnnualValue(periodMean)}</strong>
                <small>{validRows.length} {validRows.length === 1 ? "anno" : "anni"}</small>
              </div>
              <div className="annualPeriodTile">
                <span>Valore massimo</span>
                <strong>{formatAnnualValue(annualMaxRow?.value)}</strong>
                <small>{annualMaxRow?.year || "—"}</small>
              </div>
              <div className="annualPeriodTile">
                <span>Valore minimo</span>
                <strong>{formatAnnualValue(annualMinRow?.value)}</strong>
                <small>{annualMinRow?.year || "—"}</small>
              </div>
            </div>
            <div className="annualInsightNote">
              <span aria-hidden="true">ⓘ</span>
              <p>
                {validRows.length > 1
                  ? stacked
                    ? `Nel periodo ${periodStart}–${periodEnd}, i giorni sono ripartiti in classi non sovrapposte. Il riepilogo si riferisce al totale dei giorni dalla soglia più bassa.`
                    : `Il riepilogo confronta gli anni completi dal ${periodStart} al ${periodEnd}. Nel grafico degli estremi compaiono anche gli anni parziali, esclusi dalle statistiche.`
                  : "Il riepilogo usa solo anni completi con dati sufficienti. Gli anni parziali restano consultabili nell’archivio."}
              </p>
            </div>
          </aside>
        </div>
        <div className="annualSelectYears" aria-label="Seleziona anno dell’archivio meteo">
          <div className="annualSelectYearsHead">
            <div>
              <h3>Seleziona anno</h3>
              <p>Apri la pagina dedicata ai dati meteorologici dell’anno scelto.</p>
            </div>
            <span>{years.length} {years.length === 1 ? "anno disponibile" : "anni disponibili"}</span>
          </div>
          <div className="yearCards annualYearCardsEmbedded">
            {years.map((item) => (
              <button
                type="button"
                className="yearCard yearCardLink"
                key={item.year}
                onClick={() => router.push(`/anni/${item.year}`)}
                aria-label={`Apri la pagina meteorologica dell’anno ${item.year}`}
              >
                <div className="yearCardTop">
                  <div className="yearTitleRow">
                    <strong>{item.year}</strong>
                    <span className="yearPageArrow" aria-hidden="true">→</span>
                  </div>
                  <span>{Number.isFinite(n(item.ndays)) ? `${item.ndays} giorni` : "—"}</span>
                </div>
                <div className="yearMetric temperatureMetric">
                  <i aria-hidden="true">↕</i>
                  <span><b>{fmt(item.tmean, 1)} °C</b><small>Temp. media</small></span>
                </div>
                <div className="yearMetric rainMetric">
                  <i aria-hidden="true">◆</i>
                  <span><b>{fmt(item.rain, 1)} mm</b><small>Prec. totale</small></span>
                </div>
                {Number.isFinite(n(item.hotDays30)) && (
                  <div className="yearMetric warmMetric">
                    <i aria-hidden="true">☀</i>
                    <span><b>{Math.round(n(item.hotDays30))} giorni</b><small>Tmax ≥ 30 °C</small></span>
                  </div>
                )}
              </button>
            ))}
          </div>
        </div>
      </article>
      <article className="lowerPanel stationSection">
        <div className="stationIntro">
          <span className="stationBigIcon" aria-hidden="true">⌖</span>
          <div>
            <h2>La stazione meteo</h2>
            <h3>Collinas (SU) · stazione meteorologica automatica</h3>
            <p>
              La stazione meteorologica di Collinas raccoglie dati meteo in modo
              continuo dal 2021. Le osservazioni vengono utilizzate per il monitoraggio
              locale, l&apos;archivio meteorologico e l&apos;analisi climatica del territorio.
            </p>
            <div className="stationBadges">
              <span><i className="onlineDot" /> Attiva dal 2021</span>
              <span>⌖ Collinas (SU)</span>
              <span>290 m s.l.m.</span>
              <span>WeatherLink Live</span>
            </div>
          </div>
        </div>
        <div className="stationSensors">
          <h3>Sensori della stazione</h3>
          <div className="stationSensorGrid">
            <div><i>↕</i><span>Temperatura aria</span></div>
            <div><i>P</i><span>Pressione atmosferica</span></div>
            <div><i>◆</i><span>Umidità relativa</span></div>
            <div><i>☼</i><span>Radiazione solare</span></div>
            <div><i>☂</i><span>Precipitazioni</span></div>
            <div><i>➤</i><span>Velocità e direzione vento</span></div>
            <div><i>UV</i><span>Indice UV</span></div>
          </div>
        </div>
      </article>
      <style jsx>{`
        .homeLower {
          margin: 26px auto 0;
          display: grid;
          gap: 16px;
        }
        .lowerPanel {
          min-width: 0;
          border: 1px solid #e1e8f0;
          border-radius: 22px;
          background: rgba(255, 255, 255, 0.98);
          box-shadow: 0 8px 28px rgba(15, 23, 42, 0.045);
        }
        .archiveSection,
        .annualSection {
          padding: 14px;
        }
        .lowerPanelHead {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
        }
        .annualHeaderCentered {
          display: grid;
          justify-items: center;
          gap: 4px;
          text-align: center;
        }
        .annualHeaderCentered h2,
        .annualHeaderCentered p {
          margin: 0;
        }
        .annualHeaderCentered h2 {
          color: #0b1f45;
          font-size: 25px;
          line-height: 1.05;
          font-weight: 950;
          letter-spacing: -0.03em;
        }
        .annualHeaderCentered p {
          max-width: 760px;
          color: #64748b;
          font-size: 9.5px;
          line-height: 1.35;
          font-weight: 650;
        }
        .lowerTitle {
          min-width: 0;
          display: flex;
          align-items: center;
          gap: 13px;
        }
        .lowerIcon {
          flex: 0 0 auto;
          width: 50px;
          height: 50px;
          display: grid;
          place-items: center;
          border-radius: 16px;
          background: #eaf3ff;
          color: #126be8;
          font-size: 23px;
          font-weight: 950;
        }
        .trendIcon {
          font-size: 27px;
        }
        .lowerTitle h2,
        .lowerTitle p,
        .annualChartHead h3,
        .annualChartHead p,
        .stationIntro h2,
        .stationIntro h3,
        .stationIntro p,
        .stationSensors h3 {
          margin: 0;
        }
        .lowerTitle h2,
        .stationIntro h2 {
          font-size: 24px;
          line-height: 1.05;
          font-weight: 950;
          letter-spacing: -0.03em;
          color: #0f172a;
        }
        .lowerTitle p {
          margin-top: 3px;
          font-size: 10.5px;
          color: #64748b;
        }
        .yearCards {
          margin-top: 15px;
          display: grid;
          grid-template-columns: repeat(6, minmax(0, 1fr));
          gap: 10px;
        }
        .annualYearCardsEmbedded {
          margin-top: 0;
          padding: 14px;
          border-top: 1px solid #e6edf5;
          background: linear-gradient(
            180deg,
            rgba(248, 250, 252, 0.45) 0%,
            #ffffff 100%
          );
        }
        .yearCard {
          position: relative;
          min-width: 0;
          min-height: 116px;
          padding: 12px 13px;
          border: 1px solid #dce6f1;
          border-radius: 15px;
          background: linear-gradient(180deg, #ffffff 0%, #fbfdff 100%);
          color: #0f172a;
          transition:
            transform 120ms ease,
            border-color 120ms ease,
            box-shadow 120ms ease;
        }
        .yearCard:first-child {
          border-color: #82b6ff;
          box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.05);
        }
        .yearCard:hover {
          transform: translateY(-2px);
          border-color: #b5cce9;
          box-shadow: 0 8px 18px rgba(15, 23, 42, 0.055);
        }
        .yearCardTop {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          margin-bottom: 10px;
        }
        .yearTitleRow {
          min-width: 0;
          display: flex;
          align-items: center;
          gap: 7px;
        }
        .yearTitleRow strong {
          font-size: 21px;
          line-height: 1;
          font-weight: 950;
          letter-spacing: -0.025em;
        }
        .yearPageLink {
          width: 28px;
          height: 28px;
          padding: 0;
          display: inline-grid;
          place-items: center;
          border: 0;
          border-radius: 8px;
          background: transparent;
          color: #1677ff;
          font: inherit;
          font-size: 20px;
          font-weight: 950;
          line-height: 1;
          cursor: pointer;
          transition: background 120ms ease, transform 120ms ease;
        }
        .yearPageLink:hover {
          background: #edf5ff;
          transform: translateX(2px);
        }
        .yearPageLink:focus-visible {
          outline: 2px solid rgba(22, 119, 255, 0.28);
          outline-offset: 2px;
        }
        .yearCardTop > span {
          padding: 4px 7px;
          border: 1px solid #e5eaf0;
          border-radius: 999px;
          background: #f8fafc;
          color: #64748b;
          font-size: 8px;
          font-weight: 850;
          white-space: nowrap;
        }
        .yearMetric {
          display: grid;
          grid-template-columns: 20px minmax(0, 1fr);
          align-items: center;
          gap: 7px;
          margin-top: 5px;
        }
        .yearMetric i {
          font-size: 12px;
          font-style: normal;
          font-weight: 950;
          text-align: center;
        }
        .temperatureMetric i {
          color: #2563eb;
        }
        .rainMetric i {
          color: #0b77df;
        }
        .yearMetric > span {
          min-width: 0;
          display: grid;
          gap: 1px;
        }
        .yearMetric b {
          overflow: hidden;
          font-size: 10px;
          font-weight: 950;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .yearMetric small {
          font-size: 8.5px;
          color: #64748b;
        }
        .annualSection {
          overflow: visible;
        }
        .annualToolbar {
          margin-top: 16px;
          display: grid;
          grid-template-columns: minmax(0, 1fr) 330px;
          align-items: center;
          gap: 12px;
        }
        .parameterTabs {
          min-width: 0;
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 8px;
        }
        .parameterTab {
          min-height: 40px;
          padding: 0 20px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 9px;
          border: 1px solid #e1e8f0;
          border-radius: 999px;
          background: #f8fafc;
          color: #334155;
          font-family: inherit;
          font-size: 10.5px;
          font-weight: 850;
          cursor: pointer;
          transition:
            border-color 120ms ease,
            background 120ms ease,
            color 120ms ease,
            transform 120ms ease;
        }
        .parameterTab:hover:not(:disabled) {
          transform: translateY(-1px);
          border-color: #bfd2e8;
          background: #f3f8ff;
        }
        .parameterTab.active {
          border-color: #1677ff;
          background: #1677ff;
          color: #ffffff;
          box-shadow: 0 6px 15px rgba(22, 119, 255, 0.18);
        }
        .parameterTab:disabled {
          opacity: 0.42;
          cursor: not-allowed;
        }
        .parameterTabIcon {
          width: 18px;
          height: 18px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
        }
        .parameterTabIcon :global(svg) {
          width: 17px;
          height: 17px;
          fill: none;
          stroke: currentColor;
          stroke-width: 1.8;
          stroke-linecap: round;
          stroke-linejoin: round;
        }
        .indicatorControl {
          min-width: 0;
          display: grid;
          grid-template-columns: auto minmax(0, 1fr);
          align-items: center;
          gap: 10px;
        }
        .indicatorControl > span {
          font-size: 9.5px;
          font-weight: 900;
          color: #64748b;
        }
        .indicatorControl :global(.customSelect .selectButton) {
          min-height: 40px;
          border-radius: 11px;
          padding: 8px 34px 8px 12px;
          justify-content: flex-start;
          font-size: 10.5px;
          text-align: left;
        }
        .indicatorControl :global(.customSelect .selectedValue) {
          text-align: left;
        }
        .annualChartCard {
          position: relative;
          margin-top: 14px;
          overflow: hidden;
          border: 1px solid #dce5ef;
          border-radius: 18px;
          background: #ffffff;
          box-shadow: 0 8px 24px rgba(15, 23, 42, 0.045);
        }
        .annualChartWrap {
          position: relative;
          z-index: 1;
          width: 100%;
          min-width: 0;
          min-height: 0;
          padding: 0;
          box-sizing: border-box;
          overflow: hidden;
          background: linear-gradient(180deg, #ffffff 0%, #fbfdff 100%);
        }
        .annualChartMessage {
          min-height: 300px;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 20px;
          color: #64748b;
          font-size: 11px;
          font-weight: 800;
          text-align: center;
        }
        .annualConceptGrid {
          display: grid;
          grid-template-columns: 194px minmax(0, 1fr) 262px;
          align-items: stretch;
          gap: 12px;
          margin-top: 16px;
        }
        .annualParameterPanel,
        .annualInsightPanel {
          min-width: 0;
          padding: 12px;
          border: 1px solid #dce6f3;
          border-radius: 17px;
          background: #fff;
        }
        .annualPanelEyebrow,
        .annualInsightHead > span,
        .annualInsightIndicator > span {
          font-size: 9px;
          font-weight: 950;
          letter-spacing: 0.06em;
          color: #2563eb;
        }
        .annualParameterPanel .parameterTabs {
          display: grid;
          grid-template-columns: minmax(0, 1fr);
          align-content: start;
          gap: 8px;
          margin-top: 12px;
        }
        .annualParameterPanel .parameterTab {
          width: 100%;
          min-width: 0;
          min-height: 47px;
          padding: 0 11px;
          justify-content: flex-start;
          gap: 9px;
          border-radius: 12px;
          font-size: 11px;
          text-align: left;
        }
        .annualParamArrow {
          margin-left: auto;
          font-size: 17px;
          opacity: 0;
        }
        .annualParameterPanel .parameterTab.active .annualParamArrow {
          opacity: 1;
        }
        .annualConceptGrid .annualChartCard {
          margin-top: 0;
          min-width: 0;
        }
        .annualConceptChart .annualChartWrap {
          padding-top: 6px;
        }
        .annualInsightPanel {
          display: flex;
          flex-direction: column;
          gap: 13px;
        }
        .annualInsightIndicator {
          display: grid;
          grid-template-columns: minmax(0, 1fr);
          width: 100%;
          gap: 8px;
          justify-items: center;
        }
        .annualInsightIndicator > span {
          width: 100%;
          text-align: center;
        }
        .annualInsightIndicator :global(.customSelect) {
          width: 100%;
        }
        .annualInsightHead {
          display: grid;
          gap: 5px;
          justify-items: center;
          text-align: center;
        }
        .annualInsightHead small {
          font-size: 9px;
          font-weight: 650;
          color: #64748b;
        }
        .annualSummaryReference {
          max-width: 100%;
          overflow-wrap: anywhere;
        }
        .annualPeriodGrid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 9px;
        }
        .annualPeriodTile {
          min-width: 0;
          min-height: 90px;
          padding: 11px 8px;
          display: grid;
          align-content: center;
          justify-items: center;
          gap: 6px;
          border: 1px solid #e1eaf5;
          border-radius: 13px;
          text-align: center;
        }
        .annualPeriodTile:first-child {
          grid-column: 1 / -1;
          min-height: 76px;
        }
        .annualPeriodTile span {
          color: #64748b;
          font-size: 9px;
          font-weight: 800;
        }
        .annualPeriodTile strong {
          overflow-wrap: anywhere;
          color: #0b1f45;
          font-size: 17px;
          line-height: 1.12;
          font-weight: 950;
        }
        .annualPeriodTile strong.positive,
        .annualPeriodTile strong.negative { color: #2563eb; }
        .annualPeriodTile small {
          color: #64748b;
          font-size: 9px;
          font-weight: 750;
        }
        .annualInsightNote {
          margin-top: auto;
          display: flex;
          gap: 8px;
          padding: 11px;
          border-radius: 12px;
          background: #eff6ff;
          color: #475e80;
        }
        .annualInsightNote span {
          color: #1d74ea;
          font-size: 17px;
          font-weight: 900;
        }
        .annualInsightNote p {
          margin: 0;
          font-size: 9px;
          font-weight: 650;
          line-height: 1.55;
        }
        .annualMobileToolbar { display: none; }
        .annualSelectYears {
          margin-top: 13px;
          overflow: hidden;
          border: 1px solid #dde7f2;
          border-radius: 18px;
          background: #ffffff;
        }
        .annualSelectYearsHead {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 12px;
          padding: 14px 15px 0;
        }
        .annualSelectYearsHead h3 {
          margin: 0;
          color: #0b1f45;
          font-size: 15px;
          font-weight: 950;
        }
        .annualSelectYearsHead p {
          margin: 3px 0 0;
          color: #64748b;
          font-size: 9.5px;
        }
        .annualSelectYearsHead > span {
          flex: 0 0 auto;
          color: #64748b;
          font-size: 9px;
          font-weight: 750;
        }
        .annualSelectYears .annualYearCardsEmbedded {
          border-top: 0;
          background: transparent;
        }
        .annualSelectYears .yearCardLink {
          width: 100%;
          height: 100%;
          cursor: pointer;
          text-align: left;
          font: inherit;
        }
        .annualSelectYears .yearCardLink:focus-visible {
          outline: 2px solid #2374f4;
          outline-offset: 2px;
        }
        .yearPageArrow {
          color: #1677ff;
          font-size: 20px;
          font-weight: 850;
        }
        .warmMetric i { color: #f5a600; }
        .stationSection {
          padding: 14px;
          display: grid;
          grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr);
          gap: 22px;
        }
        .stationIntro {
          min-width: 0;
          display: grid;
          grid-template-columns: 86px minmax(0, 1fr);
          align-items: center;
          gap: 12px;
          padding-right: 22px;
          border-right: 1px solid #e8edf3;
        }
        .stationBigIcon {
          width: 78px;
          height: 78px;
          display: grid;
          place-items: center;
          border-radius: 22px;
          background: #eaf3ff;
          color: #126be8;
          font-size: 37px;
          font-weight: 950;
        }
        .stationIntro h3 {
          margin-top: 3px;
          font-size: 11px;
          font-weight: 800;
          color: #64748b;
        }
        .stationIntro p {
          margin-top: 7px;
          max-width: 680px;
          font-size: 10px;
          line-height: 1.45;
          color: #526276;
        }
        .stationBadges {
          margin-top: 9px;
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
        }
        .stationBadges span {
          min-height: 27px;
          padding: 0 9px;
          display: inline-flex;
          align-items: center;
          gap: 6px;
          border: 1px solid #e4eaf1;
          border-radius: 999px;
          background: #f8fafc;
          color: #526276;
          font-size: 8.5px;
          font-weight: 800;
        }
        .onlineDot {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background: #16a34a;
          box-shadow: 0 0 0 3px rgba(22, 163, 74, 0.1);
        }
        .stationSensors {
          min-width: 0;
        }
        .stationSensors h3 {
          margin-bottom: 9px;
          font-size: 11px;
          font-weight: 900;
          color: #334155;
        }
        .stationSensorGrid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 7px;
        }
        .stationSensorGrid div {
          min-width: 0;
          min-height: 34px;
          padding: 0 10px;
          display: flex;
          align-items: center;
          gap: 8px;
          border: 1px solid #e6ebf1;
          border-radius: 10px;
          background: #fbfcfe;
        }
        .stationSensorGrid i {
          min-width: 20px;
          color: #126be8;
          font-size: 10px;
          font-style: normal;
          font-weight: 950;
          text-align: center;
        }
        .stationSensorGrid span {
          min-width: 0;
          overflow: hidden;
          color: #475569;
          font-size: 9.5px;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        @media (max-width: 1180px) {
          .annualConceptGrid {
            grid-template-columns: 170px minmax(0, 1fr);
          }
          .annualInsightPanel {
            grid-column: 1 / -1;
          }
          .annualPeriodGrid {
            grid-template-columns: repeat(4, minmax(0, 1fr));
          }
          .annualInsightNote { margin-top: 0; }
          .yearCards {
            grid-template-columns: repeat(3, minmax(0, 1fr));
          }
          .annualYearCardsEmbedded {
            padding: 12px;
          }
          .annualToolbar {
            grid-template-columns: 1fr;
          }
          .annualYearRail {
            grid-template-columns: repeat(3, minmax(0, 1fr));
            gap: 10px;
          }
          .indicatorControl {
            width: min(430px, 100%);
            justify-self: end;
          }
          .stationSection {
            grid-template-columns: 1fr;
          }
          .stationIntro {
            padding-right: 0;
            padding-bottom: 16px;
            border-right: 0;
            border-bottom: 1px solid #e8edf3;
          }
        }
        @media (max-width: 760px) {
          .annualConceptGrid {
            grid-template-columns: minmax(0, 1fr);
          }
          .annualInsightPanel { grid-column: auto; }
          .annualPeriodGrid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
          .annualSelectYearsHead { flex-wrap: wrap; }
          .homeLower {
            margin-top: 18px;
            gap: 12px;
          }
          .archiveSection,
          .annualSection,
          .stationSection {
            padding: 14px;
            border-radius: 18px;
          }
          .lowerTitle {
            align-items: flex-start;
          }
          .lowerTitle h2,
          .stationIntro h2 {
            font-size: 19px;
          }
          .annualHeaderCentered h2 {
            font-size: 24px;
          }
          .annualHeaderCentered p {
            max-width: 360px;
            font-size: 9px;
          }
          .annualHeaderCentered p {
            max-width: 330px;
            font-size: 8.5px;
          }
          .lowerIcon {
            width: 42px;
            height: 42px;
            border-radius: 13px;
            font-size: 20px;
          }
          .annualToolbar {
            margin-top: 14px;
            gap: 12px;
          }
          .parameterTabs {
            width: 100%;
            display: flex;
            flex-wrap: nowrap;
            gap: 7px;
            overflow-x: auto;
            padding-bottom: 3px;
            scrollbar-width: none;
          }
          .parameterTabs::-webkit-scrollbar {
            display: none;
          }
          .parameterTab {
            flex: 0 0 auto;
            min-width: max-content;
            padding: 0 13px;
          }
          .indicatorControl {
            width: 100%;
            grid-template-columns: 1fr;
            justify-self: stretch;
            gap: 4px;
          }
          .annualChartCard {
            width: auto;
            max-width: 100%;
            margin-top: 12px;
            border-radius: 13px;
          }
          .annualChartWrap {
            min-height: 0;
            padding: 0;
            overflow: hidden;
          }
        }
        @media (max-width: 720px) {
          .annualParameterPanel { display: none; }
          .annualMobileToolbar {
            display: grid;
            grid-template-columns: minmax(0, 1fr);
            gap: 10px;
            margin-top: 14px;
          }
          .annualMobileToolbar .parameterMobileControl,
          .annualMobileToolbar .indicatorControl {
            min-width: 0;
            width: 100%;
            display: grid;
            gap: 5px;
          }
          .annualMobileToolbar .parameterMobileControl > span,
          .annualMobileToolbar .indicatorControl > span {
            color: #64748b;
            font-size: 9px;
            font-weight: 900;
          }
          .annualInsightIndicator { display: none; }
          .annualConceptGrid { margin-top: 12px; }
          .annualInsightPanel { gap: 9px; }
          .annualPeriodTile { min-height: 75px; }
          .annualSelectYearsHead > span { display: none; }
        }
        @media (max-width: 560px) {
          .annualSelectYears .yearCards {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
          .annualYearCardsEmbedded {
            padding: 10px;
          }
          .annualYearRail {
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 8px;
            padding: 10px;
          }
          .annualYearMiniCard {
            padding: 10px;
            border-radius: 14px;
            gap: 7px;
          }
          .annualYearMiniTop strong {
            font-size: 16px;
          }
          .annualYearMiniArrow {
            font-size: 16px;
          }
          .annualYearMiniBadge {
            min-height: 22px;
            padding: 0 8px;
            font-size: 9px;
          }
          .annualYearMiniStats {
            grid-template-columns: 1fr;
            gap: 6px;
          }
          .annualYearMiniStat b {
            font-size: 11px;
          }
          .yearCard {
            min-height: 108px;
            padding: 10px;
          }
          .yearTitleRow strong {
            font-size: 16px;
          }
          .yearPageLink {
            width: 24px;
            height: 24px;
            font-size: 16px;
          }
          .yearCardTop > span {
            font-size: 7px;
          }
          .stationIntro {
            grid-template-columns: 1fr;
            justify-items: center;
            text-align: center;
          }
          .stationIntro p {
            text-align: left;
          }
          .stationBadges {
            justify-content: center;
          }
          .stationSensorGrid {
            grid-template-columns: 1fr;
          }
        }
      `}</style>
    </section>
  );
}
const FORECAST_LATITUDE = 39.6413;
const FORECAST_LONGITUDE = 8.8399;
const FORECAST_TIMEZONE = "Europe/Rome";
const FORECAST_REFRESH_MS = 60 * 60 * 1000;
const FORECAST_CACHE_KEY = "meteo-collinas:forecast-cache-v27-ensemble-02mm";
const FORECAST_BANDS = [
  { key: "night", label: "Notte", timeLabel: "00–06", start: 0, end: 6, night: true },
  { key: "morning", label: "Mattino", timeLabel: "06–12", start: 6, end: 12, night: false },
  { key: "afternoon", label: "Pomeriggio", timeLabel: "12–18", start: 12, end: 18, night: false },
  { key: "evening", label: "Sera", timeLabel: "18–24", start: 18, end: 24, night: true },
];
function percentileFinite(values, percentile) {
  const sorted = (Array.isArray(values) ? values : [])
    .map((value) => n(value))
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  if (!sorted.length) return null;
  if (sorted.length === 1) return sorted[0];
  const position = clamp01(percentile) * (sorted.length - 1);
  const lowerIndex = Math.floor(position);
  const upperIndex = Math.ceil(position);
  const fraction = position - lowerIndex;
  if (lowerIndex === upperIndex) return sorted[lowerIndex];
  return (
    sorted[lowerIndex] +
    (sorted[upperIndex] - sorted[lowerIndex]) * fraction
  );
}
function integerForecastRange(values, fallbackValue = null) {
  const low = percentileFinite(values, 0.4);
  const high = percentileFinite(values, 0.6);
  const reliabilityLow = percentileFinite(values, 0.2);
  const reliabilityHigh = percentileFinite(values, 0.8);
  if (Number.isFinite(low) && Number.isFinite(high)) {
    return {
      low: Math.floor(low),
      high: Math.ceil(high),
      reliabilityLow: Number.isFinite(reliabilityLow)
        ? reliabilityLow
        : low,
      reliabilityHigh: Number.isFinite(reliabilityHigh)
        ? reliabilityHigh
        : high,
      ensemble: true,
    };
  }
  const fallback = n(fallbackValue);
  if (!Number.isFinite(fallback)) return null;
  return {
    low: Math.floor(fallback),
    high: Math.ceil(fallback),
    reliabilityLow: fallback,
    reliabilityHigh: fallback,
    ensemble: false,
  };
}
function consensusForecastRange(
  ensembleValues,
  deterministicValues = [],
  fallbackValue = null,
) {
  const ensemble = (Array.isArray(ensembleValues) ? ensembleValues : [])
    .map((value) => n(value))
    .filter(Number.isFinite);
  const deterministic = (Array.isArray(deterministicValues)
    ? deterministicValues
    : []
  )
    .map((value) => n(value))
    .filter(Number.isFinite);
  if (ensemble.length) {
    const combined = [...ensemble, ...deterministic];
    const low = percentileFinite(combined, 0.4);
    const high = percentileFinite(combined, 0.6);
    const reliabilityLow = percentileFinite(combined, 0.2);
    const reliabilityHigh = percentileFinite(combined, 0.8);
    if (Number.isFinite(low) && Number.isFinite(high)) {
      return {
        low: Math.floor(low),
        high: Math.ceil(high),
        reliabilityLow: Number.isFinite(reliabilityLow)
          ? reliabilityLow
          : low,
        reliabilityHigh: Number.isFinite(reliabilityHigh)
          ? reliabilityHigh
          : high,
        ensemble: true,
      };
    }
  }
  if (deterministic.length) {
    const minimum = Math.min(...deterministic);
    const maximum = Math.max(...deterministic);
    return {
      low: Math.floor(minimum),
      high: Math.ceil(maximum),
      reliabilityLow: minimum,
      reliabilityHigh: maximum,
      ensemble: false,
    };
  }
  return integerForecastRange([], fallbackValue);
}
function consensusPeriodTemperatureRange(
  ensembleMinimums,
  ensembleMaximums,
  deterministicMinimums = [],
  deterministicMaximums = [],
) {
  const memberMinimums = (Array.isArray(ensembleMinimums)
    ? ensembleMinimums
    : []
  )
    .map((value) => n(value))
    .filter(Number.isFinite);
  const memberMaximums = (Array.isArray(ensembleMaximums)
    ? ensembleMaximums
    : []
  )
    .map((value) => n(value))
    .filter(Number.isFinite);
  const modelMinimums = (Array.isArray(deterministicMinimums)
    ? deterministicMinimums
    : []
  )
    .map((value) => n(value))
    .filter(Number.isFinite);
  const modelMaximums = (Array.isArray(deterministicMaximums)
    ? deterministicMaximums
    : []
  )
    .map((value) => n(value))
    .filter(Number.isFinite);
  if (memberMinimums.length && memberMaximums.length) {
    const minimumDistribution = [...memberMinimums, ...modelMinimums];
    const maximumDistribution = [...memberMaximums, ...modelMaximums];
    const low = percentileFinite(minimumDistribution, 0.4);
    const high = percentileFinite(maximumDistribution, 0.6);
    const reliabilityLow = percentileFinite(minimumDistribution, 0.2);
    const reliabilityHigh = percentileFinite(maximumDistribution, 0.8);
    if (Number.isFinite(low) && Number.isFinite(high)) {
      return {
        low: Math.floor(Math.min(low, high)),
        high: Math.ceil(Math.max(low, high)),
        reliabilityLow: Number.isFinite(reliabilityLow)
          ? reliabilityLow
          : low,
        reliabilityHigh: Number.isFinite(reliabilityHigh)
          ? reliabilityHigh
          : high,
        ensemble: true,
      };
    }
  }
  if (modelMinimums.length && modelMaximums.length) {
    const minimum = Math.min(...modelMinimums);
    const maximum = Math.max(...modelMaximums);
    return {
      low: Math.floor(minimum),
      high: Math.ceil(maximum),
      reliabilityLow: minimum,
      reliabilityHigh: maximum,
      ensemble: false,
    };
  }
  return null;
}
function formatForecastRange(range) {
  if (!range) return "—";
  if (range.low === range.high) return `${range.low} °C`;
  return `${range.low}–${range.high} °C`;
}
function humidexFromTemperatureAndDewPoint(temperatureC, dewPointC) {
  const temperature = n(temperatureC);
  const dewPoint = n(dewPointC);
  if (!Number.isFinite(temperature) || !Number.isFinite(dewPoint)) return null;
  const vapourPressure =
    6.11 *
    Math.exp(
      5417.753 *
        (1 / 273.16 - 1 / (273.15 + dewPoint)),
    );
  const humidex = temperature + 0.5555 * (vapourPressure - 10);
  return Number.isFinite(humidex) ? humidex : null;
}
function humidexAttention(value) {
  const humidex = n(value);
  if (!Number.isFinite(humidex) || humidex < 35) return null;
  if (humidex >= 46) {
    return {
      tone: "danger",
      label: "⚠",
      title: "Humidex molto elevato: condizioni di caldo potenzialmente pericolose.",
    };
  }
  if (humidex >= 40) {
    return {
      tone: "high",
      label: "⚠",
      title: "Humidex elevato: forte disagio da caldo.",
    };
  }
  return {
    tone: "attention",
    label: "⚠",
    title: "Humidex alto: possibile disagio da caldo.",
  };
}
function temperatureTone(value) {
  const t = n(value);
  if (!Number.isFinite(t)) return "#0f172a";
  if (t >= 41) return "#ec4899";
  if (t >= 38) return "#d946ef";
  if (t >= 35) return "#9f1239";
  if (t >= 32) return "#dc2626";
  if (t >= 28) return "#ef4444";
  if (t >= 24) return "#f97316";
  if (t >= 20) return "#d97706";
  if (t >= 16) return "#ca8a04";
  if (t >= 12) return "#16a34a";
  if (t >= 8) return "#06b6d4";
  if (t >= 4) return "#0ea5e9";
  if (t >= 0) return "#2563eb";
  if (t >= -5) return "#1e3a8a";
  if (t >= -10) return "#7c3aed";
  if (t >= -15) return "#5b21b6";
  return "#3b0764";
}
function temperatureRangeTone(range) {
  if (!range) return "#0f172a";
  const high = n(range?.high);
  const low = n(range?.low);
  if (Number.isFinite(low) && Number.isFinite(high)) {
    return temperatureTone((low + high) / 2);
  }
  if (Number.isFinite(high)) return temperatureTone(high);
  if (Number.isFinite(low)) return temperatureTone(low);
  return "#0f172a";
}
const FORECAST_MIN_TEMP_COLOR = "#4f46e5";
function overviewWeatherForDay(day) {
  if (!day?.available) return { kind: "cloud", label: "Dati non disponibili", night: false };
  const periods = Array.isArray(day?.periods) ? day.periods : [];
  const byKey = Object.fromEntries(
    periods.map((period) => [period.key, period]),
  );
  const precipitationPeriod = periods.find((period) =>
    ["storm", "snow", "rain", "showers"].includes(period?.weather?.kind),
  );
  const representative =
    precipitationPeriod ||
    byKey.afternoon ||
    byKey.morning ||
    byKey.evening ||
    periods[0] ||
    null;
  return representative
    ? {
        kind: representative.weather?.kind || "sun",
        label: representative.weather?.label || "Sereno",
        night: Boolean(representative.night),
      }
    : {
        kind: "sun",
        label: "Sereno",
        night: false,
      };
}
function formatRainRange(values, fallbackValue = null) {
  const low = percentileFinite(values, 0.2);
  const high = percentileFinite(values, 0.8);
  if (Number.isFinite(low) && Number.isFinite(high)) {
    if (high < 0.2) return "0 mm";
    if (high < 1) return "<1 mm";
    const lowRounded = Math.max(0, Math.floor(low));
    const highRounded = Math.max(lowRounded, Math.ceil(high));
    return lowRounded === highRounded
      ? `${highRounded} mm`
      : `${lowRounded}–${highRounded} mm`;
  }
  const fallback = n(fallbackValue);
  if (!Number.isFinite(fallback) || fallback < 0.2) return "0 mm";
  if (fallback < 1) return "<1 mm";
  return `${Math.round(fallback)} mm`;
}
function ensembleMemberKeys(hourly, variable) {
  if (!hourly || typeof hourly !== "object") return [];
  const escaped = variable.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`^${escaped}(?:_member_?\\d+)?$`);
  return Object.keys(hourly).filter(
    (key) => pattern.test(key) && Array.isArray(hourly[key]),
  );
}
function forecastDateLabel(iso, index) {
  if (index === 0) return "Oggi";
  if (index === 1) return "Domani";
  if (index === 2) return "Dopodomani";
  const date = isoToLocalDate(iso);
  if (!date) return iso;
  return WEEKDAYS_IT[date.getDay()];
}
function forecastCompactDate(iso) {
  const date = isoToLocalDate(iso);
  if (!date) return iso;
  return `${date.getDate()} ${MONTHS_IT_LOWER[date.getMonth()]}`;
}
function windCardinal16(value) {
  const direction = n(value);
  if (!Number.isFinite(direction)) return "—";
  const labels = [
    "N",
    "NNE",
    "NE",
    "ENE",
    "E",
    "ESE",
    "SE",
    "SSE",
    "S",
    "SSW",
    "SW",
    "WSW",
    "W",
    "WNW",
    "NW",
    "NNW",
  ];
  const normalized = ((direction % 360) + 360) % 360;
  return labels[Math.round(normalized / 22.5) % 16];
}
function windArrowRotation(value) {
  const direction = n(value);
  if (!Number.isFinite(direction)) return 0;
  const normalized = ((direction % 360) + 360) % 360;
  return normalized + 90;
}
function weatherMetaFromHourly({
  codes = [],
  cloudCover = [],
  rainProbability = 0,
  precipitation = 0,
}) {
  const validCodes = codes.map((value) => n(value)).filter(Number.isFinite);
  const validCloud = cloudCover
    .map((value) => n(value))
    .filter(Number.isFinite);
  const countCodes = (accepted) =>
    validCodes.filter((value) => accepted.includes(value)).length;
  const stormCount = countCodes([95, 96, 99]);
  const snowCount = countCodes([71, 73, 75, 77, 85, 86]);
  const rainCount = countCodes([
    51,
    53,
    55,
    56,
    57,
    61,
    63,
    65,
    66,
    67,
    80,
    81,
    82,
  ]);
  const fogCount = countCodes([45, 48]);
  if (stormCount > 0 && (rainProbability >= 25 || precipitation >= 0.1)) {
    return { kind: "storm", label: "Possibili temporali" };
  }
  if (snowCount > 0) {
    return { kind: "snow", label: "Possibili nevicate" };
  }
  const rainCodeThreshold = Math.max(1, Math.ceil(validCodes.length * 0.25));
  if (
    (rainCount >= rainCodeThreshold &&
      (rainProbability >= 25 || precipitation >= 0.1)) ||
    (rainProbability >= 50 && precipitation >= 0.1)
  ) {
    return {
      kind: rainProbability >= 60 ? "rain" : "showers",
      label: rainProbability >= 60 ? "Pioggia probabile" : "Possibili rovesci",
    };
  }
  if (fogCount >= Math.max(1, Math.ceil(validCodes.length / 3))) {
    return { kind: "fog", label: "Nebbia o foschia" };
  }
  const cloudMean = avgFinite(validCloud);
  const cloudHighFraction = validCloud.length
    ? validCloud.filter((value) => value >= 70).length / validCloud.length
    : 0;
  if (Number.isFinite(cloudMean)) {
    if (cloudMean < 20) return { kind: "sun", label: "Sereno" };
    if (cloudMean < 42) return { kind: "partly", label: "Poco nuvoloso" };
    if (cloudMean < 68 || cloudHighFraction < 0.5) {
      return { kind: "partly", label: "Parzialmente nuvoloso" };
    }
    return { kind: "cloud", label: "Nuvoloso" };
  }
  const cloudCodeCount = countCodes([3]);
  const partlyCodeCount = countCodes([1, 2]);
  if (cloudCodeCount > validCodes.length / 2) {
    return { kind: "cloud", label: "Nuvoloso" };
  }
  if (partlyCodeCount > 0) {
    return { kind: "partly", label: "Poco nuvoloso" };
  }
  return { kind: "sun", label: "Sereno" };
}
function WeatherForecastIcon({ kind, night = false }) {
  const moon = (
    <path
      d="M60 8c-13 4-21 17-18 31 3 15 17 25 32 22 4-1 8-2 11-5-6 12-19 20-33 20-20 0-36-16-36-36C16 22 29 7 47 4c5-1 9 0 13 1Z"
      fill="#f8fafc"
      stroke="#64748b"
      strokeWidth="3"
      strokeLinejoin="round"
    />
  );
  const sun = (
    <g>
      <g stroke="#f59e0b" strokeWidth="4" strokeLinecap="round">
        <path d="M48 3v10" />
        <path d="M48 69v10" />
        <path d="M9 41h10" />
        <path d="M77 41h10" />
        <path d="m20 13 7 7" />
        <path d="m69 62 7 7" />
        <path d="m20 69 7-7" />
        <path d="m69 20 7-7" />
      </g>
      <circle
        cx="48"
        cy="41"
        r="21"
        fill="#fbbf24"
        stroke="#f59e0b"
        strokeWidth="3"
      />
    </g>
  );
  const cloud = (
    <path
      d="M27 62h40c10 0 18-7 18-16s-7-16-17-16h-1C64 19 55 12 44 12c-13 0-24 10-25 23C10 36 4 42 4 50c0 7 6 12 13 12h10Z"
      fill="#dbe5ef"
      stroke="#64748b"
      strokeWidth="3"
      strokeLinejoin="round"
    />
  );
  const skyBody = night ? moon : sun;
  if (kind === "sun") {
    return (
      <svg viewBox="0 0 96 82" aria-hidden="true">
        {skyBody}
      </svg>
    );
  }
  if (kind === "cloud") {
    return (
      <svg viewBox="0 0 96 82" aria-hidden="true">
        {night && <g transform="translate(-8 -8) scale(.72)">{moon}</g>}
        {cloud}
      </svg>
    );
  }
  if (kind === "fog") {
    return (
      <svg viewBox="0 0 96 92" aria-hidden="true">
        {night && <g transform="translate(-8 -8) scale(.72)">{moon}</g>}
        {cloud}
        <g stroke="#94a3b8" strokeWidth="4" strokeLinecap="round">
          <path d="M18 70h55" />
          <path d="M27 81h49" />
        </g>
      </svg>
    );
  }
  if (kind === "snow") {
    return (
      <svg viewBox="0 0 96 100" aria-hidden="true">
        {night && <g transform="translate(-8 -8) scale(.72)">{moon}</g>}
        {cloud}
        <g fill="#38bdf8" fontSize="23" fontWeight="900">
          <text x="20" y="94">✣</text>
          <text x="48" y="94">✣</text>
        </g>
      </svg>
    );
  }
  if (kind === "storm") {
    return (
      <svg viewBox="0 0 96 100" aria-hidden="true">
        {night && <g transform="translate(-8 -8) scale(.72)">{moon}</g>}
        {cloud}
        <path
          d="M48 61 35 82h13l-4 13 19-25H51l5-9Z"
          fill="#facc15"
          stroke="#d97706"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path d="M24 69 20 82" stroke="#38bdf8" strokeWidth="4" strokeLinecap="round" />
        <path d="M72 69 68 82" stroke="#38bdf8" strokeWidth="4" strokeLinecap="round" />
      </svg>
    );
  }
  if (kind === "rain" || kind === "showers") {
    return (
      <svg viewBox="0 0 96 100" aria-hidden="true">
        {night ? (
          <g transform="translate(-8 -8) scale(.72)">{moon}</g>
        ) : (
          kind === "showers" && (
            <circle
              cx="27"
              cy="25"
              r="16"
              fill="#fbbf24"
              stroke="#f59e0b"
              strokeWidth="3"
            />
          )
        )}
        {cloud}
        <g stroke="#0ea5e9" strokeWidth="4" strokeLinecap="round">
          <path d="M25 69 20 84" />
          <path d="M49 69 44 84" />
          <path d="M73 69 68 84" />
        </g>
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 96 82" aria-hidden="true">
      <g transform="translate(-5 -5) scale(.76)">{skyBody}</g>
      {cloud}
    </svg>
  );
}
function hourlyIndexesForDate(times, iso) {
  const out = [];
  for (let index = 0; index < times.length; index += 1) {
    if (String(times[index]).slice(0, 10) === iso) out.push(index);
  }
  return out;
}
function bandIndexesFromTimes(times, iso, band) {
  return hourlyIndexesForDate(times, iso).filter((index) => {
    const hour = Number(String(times[index]).slice(11, 13));
    return Number.isFinite(hour) && hour >= band.start && hour < band.end;
  });
}
function ensembleRainStats(hourlyEnsemble, precipitationKeys, indexes) {
  if (!precipitationKeys.length || !indexes.length) {
    return { probability: null, totals: [] };
  }
  let maximumProbability = 0;
  for (const index of indexes) {
    let validMembers = 0;
    let wetMembers = 0;
    for (const key of precipitationKeys) {
      const value = n(hourlyEnsemble?.[key]?.[index]);
      if (!Number.isFinite(value)) continue;
      validMembers += 1;
      if (value >= 0.2) wetMembers += 1;
    }
    if (validMembers) {
      maximumProbability = Math.max(
        maximumProbability,
        Math.round((wetMembers / validMembers) * 100),
      );
    }
  }
  const totals = [];
  for (const key of precipitationKeys) {
    const values = indexes
      .map((index) => n(hourlyEnsemble?.[key]?.[index]))
      .filter(Number.isFinite);
    if (values.length) {
      totals.push(values.reduce((sum, value) => sum + value, 0));
    }
  }
  return {
    probability: totals.length ? maximumProbability : null,
    totals,
  };
}
function deterministicHourlySeries(hourly, variable) {
  if (!hourly || typeof hourly !== "object") return [];
  if (Array.isArray(hourly?.[variable])) {
    return hourly[variable];
  }
  const prefixedKey = Object.keys(hourly).find(
    (key) => key.startsWith(`${variable}_`) && Array.isArray(hourly[key]),
  );
  return prefixedKey ? hourly[prefixedKey] : [];
}
function summarizeDeterministicIndexes(hourly, indexes) {
  const temperatureValues = [];
  const humidityValues = [];
  const codes = [];
  const cloudCover = [];
  const pressureValues = [];
  const radiationValues = [];
  const uvValues = [];
  const dewPointValues = [];
  const humidexValues = [];
  const precipitationValues = [];
  const windSpeedValues = [];
  const gustValues = [];
  let directionSin = 0;
  let directionCos = 0;
  let directionWeight = 0;
  let availableHourCount = 0;
  const temperatureSeries = deterministicHourlySeries(hourly, "temperature_2m");
  const humiditySeries = deterministicHourlySeries(hourly, "relative_humidity_2m");
  const dewPointSeries = deterministicHourlySeries(hourly, "dew_point_2m");
  for (const index of Array.isArray(indexes) ? indexes : []) {
    const temperature = n(temperatureSeries[index]);
    const humidity = n(humiditySeries[index]);
    const dewPoint = n(dewPointSeries[index]);
    const code = n(hourly?.weather_code?.[index]);
    const cloud = n(hourly?.cloud_cover?.[index]);
    const pressure = n(hourly?.pressure_msl?.[index]);
    const radiation = n(hourly?.shortwave_radiation?.[index]);
    const uvIndex = n(hourly?.uv_index?.[index]);
    const precipitation = n(hourly?.precipitation?.[index]);
    const windSpeed = n(hourly?.wind_speed_10m?.[index]);
    const gust = n(hourly?.wind_gusts_10m?.[index]);
    const direction = n(hourly?.wind_direction_10m?.[index]);
    const hourAvailable = [
      temperature,
      humidity,
      code,
      cloud,
      pressure,
      radiation,
      uvIndex,
      dewPoint,
      precipitation,
      windSpeed,
      gust,
      direction,
    ].some(Number.isFinite);
    if (hourAvailable) availableHourCount += 1;
    if (Number.isFinite(temperature)) temperatureValues.push(temperature);
    if (Number.isFinite(humidity)) humidityValues.push(humidity);
    if (Number.isFinite(code)) codes.push(code);
    if (Number.isFinite(cloud)) cloudCover.push(cloud);
    if (Number.isFinite(pressure)) pressureValues.push(pressure);
    if (Number.isFinite(radiation)) radiationValues.push(Math.max(0, radiation));
    if (Number.isFinite(uvIndex)) uvValues.push(Math.max(0, uvIndex));
    if (Number.isFinite(dewPoint)) dewPointValues.push(dewPoint);
    const humidex = humidexFromTemperatureAndDewPoint(temperature, dewPoint);
    if (Number.isFinite(n(humidex))) humidexValues.push(n(humidex));
    if (Number.isFinite(precipitation)) {
      precipitationValues.push(Math.max(0, precipitation));
    }
    if (Number.isFinite(windSpeed)) windSpeedValues.push(windSpeed);
    if (Number.isFinite(gust)) gustValues.push(gust);
    if (Number.isFinite(direction)) {
      const radians = (direction * Math.PI) / 180;
      const weight = Number.isFinite(windSpeed) && windSpeed > 0 ? windSpeed : 1;
      directionSin += Math.sin(radians) * weight;
      directionCos += Math.cos(radians) * weight;
      directionWeight += weight;
    }
  }
  const countCodes = (accepted) =>
    codes.filter((value) => accepted.includes(value)).length;
  const stormCount = countCodes([95, 96, 99]);
  const snowCount = countCodes([71, 73, 75, 77, 85, 86]);
  const rainCount = countCodes([
    51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82,
  ]);
  const fogCount = countCodes([45, 48]);
  const precipitationTotal = precipitationValues.reduce(
    (sum, value) => sum + value,
    0,
  );
  const rainCodeThreshold = Math.max(1, Math.ceil(codes.length * 0.25));
  return {
    available: availableHourCount > 0,
    availableHourCount,
    temperatureValues,
    humidityValues,
    codes,
    cloudCover,
    pressureValues,
    radiationValues,
    uvValues,
    dewPointValues,
    humidexValues,
    precipitationValues,
    precipitationTotal,
    windSpeedValues,
    gustValues,
    temperatureMin: temperatureValues.length
      ? Math.min(...temperatureValues)
      : null,
    temperatureMax: temperatureValues.length
      ? Math.max(...temperatureValues)
      : null,
    humidityMean: humidityValues.length ? avgFinite(humidityValues) : null,
    windSpeedMean: windSpeedValues.length ? avgFinite(windSpeedValues) : null,
    windSpeedMax: windSpeedValues.length ? Math.max(...windSpeedValues) : null,
    gustMax: gustValues.length ? Math.max(...gustValues) : null,
    cloudMean: avgFinite(cloudCover),
    pressureMean: avgFinite(pressureValues),
    radiationMean: avgFinite(radiationValues),
    uvMean: avgFinite(uvValues),
    humidexMax: humidexValues.length ? Math.max(...humidexValues) : null,
    cloudHighFraction: cloudCover.length
      ? cloudCover.filter((value) => value >= 70).length / cloudCover.length
      : null,
    stormVote: stormCount > 0,
    snowVote: snowCount > 0,
    rainVote:
      rainCount >= rainCodeThreshold || precipitationTotal >= 0.1,
    fogVote: fogCount >= Math.max(1, Math.ceil(codes.length / 3)),
    directionSin,
    directionCos,
    directionWeight,
  };
}
function summarizeDeterministicBand(hourly, times, iso, band) {
  const indexes = bandIndexesFromTimes(times, iso, band);
  return summarizeDeterministicIndexes(hourly, indexes);
}
function summarizeDeterministicDay(hourly, times, iso) {
  const indexes = hourlyIndexesForDate(times, iso);
  return summarizeDeterministicIndexes(hourly, indexes);
}
function cloudCategoryFromSummary(summary) {
  if (Number.isFinite(summary?.cloudMean)) {
    if (summary.cloudMean < 20) return 0;
    if (summary.cloudMean < 42) return 1;
    if (summary.cloudMean < 68 || summary.cloudHighFraction < 0.5) return 2;
    return 3;
  }
  const fallback = weatherMetaFromHourly({
    codes: summary?.codes || [],
    cloudCover: summary?.cloudCover || [],
    rainProbability: 0,
    precipitation: 0,
  });
  if (fallback.kind === "sun") return 0;
  if (fallback.kind === "partly") return 1;
  return 3;
}
function consensusWeatherMeta(modelSummaries, rainProbability) {
  const models = (Array.isArray(modelSummaries) ? modelSummaries : []).filter(
    (summary) => summary?.available,
  );
  if (!models.length) return { kind: "sun", label: "Sereno" };
  if (models.length === 1) {
    const only = models[0];
    return weatherMetaFromHourly({
      codes: only.codes,
      cloudCover: only.cloudCover,
      rainProbability,
      precipitation: only.precipitationTotal,
    });
  }
  const stormVotes = models.filter((summary) => summary.stormVote).length;
  const snowVotes = models.filter((summary) => summary.snowVote).length;
  const rainVotes = models.filter((summary) => summary.rainVote).length;
  const fogVotes = models.filter((summary) => summary.fogVote).length;
  const maximumPrecipitation = Math.max(
    ...models.map((summary) => summary.precipitationTotal || 0),
  );
  if (
    stormVotes === models.length ||
    (stormVotes >= 1 && rainProbability >= 45 && maximumPrecipitation >= 0.1)
  ) {
    return { kind: "storm", label: "Possibili temporali" };
  }
  if (snowVotes === models.length || (snowVotes >= 1 && rainProbability >= 50)) {
    return { kind: "snow", label: "Possibili nevicate" };
  }
  if (
    (rainVotes === models.length && rainProbability >= 20) ||
    (rainVotes >= 1 && rainProbability >= 45) ||
    (rainProbability >= 70 && maximumPrecipitation >= 0.1)
  ) {
    return {
      kind: rainProbability >= 65 ? "rain" : "showers",
      label: rainProbability >= 65 ? "Pioggia probabile" : "Possibili rovesci",
    };
  }
  if (fogVotes === models.length) {
    return { kind: "fog", label: "Nebbia o foschia" };
  }
  const categories = models.map(cloudCategoryFromSummary);
  const cloudMeans = models
    .map((summary) => summary.cloudMean)
    .filter(Number.isFinite);
  const categorySpread = Math.max(...categories) - Math.min(...categories);
  const cloudSpread = cloudMeans.length > 1
    ? Math.max(...cloudMeans) - Math.min(...cloudMeans)
    : 0;
  if (categorySpread >= 2 || cloudSpread >= 45) {
    return { kind: "partly", label: "Variabile" };
  }
  const categoryMean = avgFinite(categories);
  if (categoryMean < 0.5) return { kind: "sun", label: "Sereno" };
  if (categoryMean < 1.5) {
    return { kind: "partly", label: "Poco nuvoloso" };
  }
  if (categoryMean < 2.5) {
    return { kind: "partly", label: "Parzialmente nuvoloso" };
  }
  return { kind: "cloud", label: "Nuvoloso" };
}
function consensusDirectionFromSummaries(modelSummaries) {
  const summaries = (Array.isArray(modelSummaries) ? modelSummaries : []).filter(
    (summary) => summary?.available && summary.directionWeight > 0,
  );
  if (!summaries.length) return null;
  const sin = summaries.reduce(
    (sum, summary) => sum + summary.directionSin,
    0,
  );
  const cos = summaries.reduce(
    (sum, summary) => sum + summary.directionCos,
    0,
  );
  if (Math.abs(sin) < 1e-9 && Math.abs(cos) < 1e-9) return null;
  let degrees = (Math.atan2(sin, cos) * 180) / Math.PI;
  if (degrees < 0) degrees += 360;
  return degrees;
}
function consensusAverage(values) {
  const valid = (Array.isArray(values) ? values : [])
    .map((value) => n(value))
    .filter(Number.isFinite);
  return valid.length ? avgFinite(valid) : null;
}
function isForecastBandPast(iso, band) {
  const now = new Date();
  const todayISO = dateToISO(now);
  if (iso < todayISO) return true;
  if (iso > todayISO) return false;
  return now.getHours() >= band.end;
}
function formatForecastHourlyRain(value) {
  const rain = n(value);
  if (!Number.isFinite(rain)) return "—";
  if (rain < 0.05) return "0 mm";
  if (rain < 1) return `${rain.toFixed(1)} mm`;
  if (rain < 10) return `${rain.toFixed(1)} mm`;
  return `${Math.round(rain)} mm`;
}
function forecastAvailableHours(model, iso) {
  const hourly = model?.hourly;
  const times = Array.isArray(hourly?.time) ? hourly.time : [];
  if (!times.length) return 0;
  const indexes = hourlyIndexesForDate(times, iso);
  const temperatures = deterministicHourlySeries(hourly, "temperature_2m");
  return indexes.filter((index) => Number.isFinite(n(temperatures[index]))).length;
}
function forecastFieldAvailableHours(model, iso, variable) {
  const hourly = model?.hourly;
  const times = Array.isArray(hourly?.time) ? hourly.time : [];
  const series = deterministicHourlySeries(hourly, variable);
  if (!times.length || !series.length) return 0;
  return hourlyIndexesForDate(times, iso).filter((index) => Number.isFinite(n(series[index]))).length;
}
function forecastAromeQuality(model, iso) {
  const available = forecastAvailableHours(model, iso);
  if (!available) return -1;
  const pressure = forecastFieldAvailableHours(model, iso, "pressure_msl");
  const clouds = forecastFieldAvailableHours(model, iso, "cloud_cover");
  const rain = forecastFieldAvailableHours(model, iso, "precipitation");
  const humidity = forecastFieldAvailableHours(model, iso, "relative_humidity_2m");
  return available * 5 + Math.min(available, pressure) * 4 + Math.min(available, clouds) * 4 + Math.min(available, rain) + Math.min(available, humidity);
}
function forecastProbability(hourly, indexes) {
  const probability = deterministicHourlySeries(hourly, "precipitation_probability");
  const values = indexes.map((index) => n(probability[index])).filter(Number.isFinite);
  return values.length ? Math.round(Math.max(...values)) : null;
}
function ensembleProbabilityForPeriod(ensembleForecast, timestamps) {
  const hourly = ensembleForecast?.hourly || {};
  const times = Array.isArray(hourly.time) ? hourly.time : [];
  const keys = ensembleMemberKeys(hourly, "precipitation");
  const members = keys.some((key) => key !== "precipitation")
    ? keys.filter((key) => key !== "precipitation")
    : keys;
  if (!times.length || !members.length || !timestamps.length) return null;
  const desired = new Set(timestamps.map((timestamp) => String(timestamp).slice(0, 16)));
  const indexes = [];
  for (let index = 0; index < times.length; index += 1) {
    if (desired.has(String(times[index]).slice(0, 16))) indexes.push(index);
  }
  if (!indexes.length) return null;
  let validMembers = 0;
  let wetMembers = 0;
  for (const member of members) {
    let total = 0;
    let valid = 0;
    for (const index of indexes) {
      const value = n(hourly[member]?.[index]);
      if (!Number.isFinite(value)) continue;
      valid += 1;
      total += Math.max(0, value);
    }
    if (!valid) continue;
    validMembers += 1;
    if (total >= 0.2) wetMembers += 1;
  }
  return validMembers ? Math.round((wetMembers / validMembers) * 100) : null;
}
function ensembleForDay(dayIndex, iso, ecmwfEnsemble) {
  if (dayIndex < 3) return null;
  const timestamps = Array.from({ length: 24 }, (_, hour) => `${iso}T${pad2(hour)}:00`);
  return Number.isFinite(ensembleProbabilityForPeriod(ecmwfEnsemble, timestamps))
    ? ecmwfEnsemble
    : null;
}
function forecastDeterministicRange(low, high) {
  const minimum = n(low);
  const maximum = n(high);
  if (!Number.isFinite(minimum) || !Number.isFinite(maximum)) return null;
  return {
    low: minimum === maximum ? Math.round(minimum) : Math.floor(Math.min(minimum, maximum)),
    high: minimum === maximum ? Math.round(maximum) : Math.ceil(Math.max(minimum, maximum)),
    reliabilityLow: minimum,
    reliabilityHigh: maximum,
    ensemble: false,
  };
}
function buildHourlyForecastForDay({ iso, modelForecast, ensembleForecast }) {
  const hourly = modelForecast?.hourly || {};
  const times = Array.isArray(hourly.time) ? hourly.time : [];
  const indices = new Map(times.map((time, index) => [String(time), index]));
  const now = new Date();
  const todayISO = dateToISO(now);
  const points = [];
  for (let hour = 0; hour < 24; hour += 1) {
    const time = `${iso}T${pad2(hour)}:00`;
    const index = indices.get(time);
    const summary = Number.isInteger(index)
      ? summarizeDeterministicIndexes(hourly, [index])
      : null;
    const valid = Boolean(summary?.available);
    const read = (field) => Number.isInteger(index) ? n(hourly?.[field]?.[index]) : NaN;
    const temperature = read("temperature_2m");
    const precipitation = read("precipitation");
    const rainProbability = ensembleProbabilityForPeriod(ensembleForecast, [time]);
    const windDirectionDegrees = read("wind_direction_10m");
    const isDayValue = read("is_day");
    const night = Number.isFinite(isDayValue) ? isDayValue < 0.5 : hour < 7 || hour >= 19;
    const weather = valid
      ? consensusWeatherMeta([summary], 0)
      : { kind: "cloud", label: "Dato non disponibile" };
    points.push({
      time,
      hour,
      timeLabel: `${pad2(hour)}:00`,
      weather,
      night,
      temperature: Number.isFinite(temperature) ? round1(temperature) : null,
      precipitation: Number.isFinite(precipitation) ? Math.max(0, round1(precipitation)) : null,
      rainProbability,
      windDirection: windCardinal16(windDirectionDegrees),
      windDirectionDegrees: Number.isFinite(windDirectionDegrees) ? windDirectionDegrees : null,
      windSpeed: Number.isFinite(read("wind_speed_10m")) ? round1(read("wind_speed_10m")) : null,
      windGust: Number.isFinite(read("wind_gusts_10m")) ? round1(read("wind_gusts_10m")) : null,
      humidity: Number.isFinite(read("relative_humidity_2m")) ? Math.round(read("relative_humidity_2m")) : null,
      cloudCover: Number.isFinite(read("cloud_cover")) ? Math.round(read("cloud_cover")) : null,
      pressureMsl: Number.isFinite(read("pressure_msl")) ? Math.round(read("pressure_msl")) : null,
      shortwaveRadiation: Number.isFinite(read("shortwave_radiation")) ? Math.round(read("shortwave_radiation")) : null,
      uvIndex: Number.isFinite(read("uv_index")) ? round1(read("uv_index")) : null,
      past: iso < todayISO || (iso === todayISO && hour < now.getHours()),
    });
  }
  return points;
}
function buildShortForecast(aromeHd, aromeStandard, iconModel, ecmwfModel, ecmwfEnsemble) {
  const todayISO = dateToISO(new Date());
  return Array.from({ length: FORECAST_DAYS }, (_, dayIndex) => {
    const iso = addDaysISO(todayISO, dayIndex);
    const sources = dayIndex < 2
      ? [aromeHd, aromeStandard]
      : dayIndex === 2
        ? [iconModel]
        : [ecmwfModel];
    const chosen = dayIndex < 2
      ? sources.reduce((best, candidate) => {
          const candidateHours = forecastAvailableHours(candidate, iso);
          const bestHours = forecastAvailableHours(best, iso);
          if (!candidateHours) return best;
          if (!bestHours) return candidate;
          if (candidateHours < bestHours * 0.75) return best;
          if (bestHours < candidateHours * 0.75) return candidate;
          return forecastAromeQuality(candidate, iso) > forecastAromeQuality(best, iso)
            ? candidate
            : best;
        }, null)
      : sources.reduce((best, candidate) =>
          forecastAvailableHours(candidate, iso) > forecastAvailableHours(best, iso)
            ? candidate
            : best,
        null);
    const modelLabel = dayIndex < 2 ? "AROME" : dayIndex === 2 ? "ICON-2I" : "ECMWF IFS HRES";
    const available = forecastAvailableHours(chosen, iso) > 0;
    const ensembleForecast = available ? ensembleForDay(dayIndex, iso, ecmwfEnsemble) : null;
    const hourlyData = chosen?.hourly || {};
    const times = Array.isArray(hourlyData.time) ? hourlyData.time : [];
    const dayIndexes = hourlyIndexesForDate(times, iso);
    const summary = summarizeDeterministicIndexes(hourlyData, dayIndexes);
    const hourly = available ? buildHourlyForecastForDay({ iso, modelForecast: chosen, ensembleForecast }) : [];
    const periods = available ? FORECAST_BANDS.map((band) => {
      const indexes = bandIndexesFromTimes(times, iso, band);
      const bandSummary = summarizeDeterministicIndexes(hourlyData, indexes);
      const rainProbability = ensembleProbabilityForPeriod(
        ensembleForecast,
        indexes.map((index) => times[index]),
      );
      const direction = consensusDirectionFromSummaries([bandSummary]);
      const precipitation = bandSummary.precipitationValues.length
        ? bandSummary.precipitationTotal
        : null;
      return {
        ...band,
        weather: bandSummary.available
          ? consensusWeatherMeta([bandSummary], 0)
          : { kind: "cloud", label: "Dato non disponibile" },
        temperatureRange: forecastDeterministicRange(bandSummary.temperatureMin, bandSummary.temperatureMax),
        rainProbability,
        rainRange: Number.isFinite(n(precipitation)) ? formatRainRange([], precipitation) : "—",
        windDirection: windCardinal16(direction),
        windDirectionDegrees: Number.isFinite(n(direction)) ? direction : null,
        windSpeed: bandSummary.windSpeedMean,
        windGust: bandSummary.gustMax,
        cloudCover: Number.isFinite(bandSummary.cloudMean) ? Math.round(bandSummary.cloudMean) : null,
        pressureMsl: Number.isFinite(bandSummary.pressureMean) ? Math.round(bandSummary.pressureMean) : null,
        shortwaveRadiation: Number.isFinite(bandSummary.radiationMean) ? Math.round(bandSummary.radiationMean) : null,
        humidex: Number.isFinite(bandSummary.humidexMax) ? Math.round(bandSummary.humidexMax) : null,
        past: isForecastBandPast(iso, band),
      };
    }) : [];
    const daily = chosen?.daily || {};
    const dailyIndex = Array.isArray(daily.time) ? daily.time.indexOf(iso) : -1;
    const dailyMax = dailyIndex >= 0 ? n(daily.temperature_2m_max?.[dailyIndex]) : NaN;
    const dailyMin = dailyIndex >= 0 ? n(daily.temperature_2m_min?.[dailyIndex]) : NaN;
    const temperatureMaximum = Number.isFinite(summary.temperatureMax) ? summary.temperatureMax : dailyMax;
    const temperatureMinimum = Number.isFinite(summary.temperatureMin) ? summary.temperatureMin : dailyMin;
    const rainProbability = ensembleProbabilityForPeriod(
      ensembleForecast,
      Array.from({ length: 24 }, (_, hour) => `${iso}T${pad2(hour)}:00`),
    );
    const precipitation = summary.precipitationValues.length ? summary.precipitationTotal : null;
    return {
      iso,
      dayIndex,
      title: forecastDateLabel(iso, dayIndex),
      dateLabel: forecastCompactDate(iso),
      modelLabel,
      available,
      maxRange: forecastDeterministicRange(temperatureMaximum, temperatureMaximum),
      minRange: forecastDeterministicRange(temperatureMinimum, temperatureMinimum),
      rainProbability,
      rainRange: Number.isFinite(n(precipitation)) ? formatRainRange([], precipitation) : "—",
      periods,
      hourly,
    };
  });
}
const FORECAST_DAYS = 7;
const FORECAST_ICON_MODEL = "italia_meteo_arpae_icon_2i";
const FORECAST_AROME_MODEL = "meteofrance_arome_france_hd";
const FORECAST_AROME_STANDARD_MODEL = "meteofrance_arome_france";
const FORECAST_ECMWF_MODEL = "ecmwf_ifs";
const FORECAST_ECMWF_ENSEMBLE = "ecmwf_ifs025_ensemble";
const DETERMINISTIC_HOURLY_FIELDS = [
  "temperature_2m",
  "relative_humidity_2m",
  "precipitation",
  "weather_code",
  "cloud_cover",
  "pressure_msl",
  "shortwave_radiation",
  "dew_point_2m",
  "wind_speed_10m",
  "wind_direction_10m",
  "wind_gusts_10m",
  "is_day",
];
const DETERMINISTIC_DAILY_FIELDS = [
  "temperature_2m_max",
  "temperature_2m_min",
  "precipitation_sum",
  "wind_speed_10m_max",
  "wind_gusts_10m_max",
  "wind_direction_10m_dominant",
];
function modelSpecificSeries(container, variable, modelSlug) {
  if (!container || typeof container !== "object") return [];
  const modelKey = `${variable}_${modelSlug}`;
  if (Array.isArray(container[modelKey])) return container[modelKey];
  if (Array.isArray(container[variable])) return container[variable];
  const candidates = Object.keys(container).filter(
    (key) =>
      key.startsWith(`${variable}_`) &&
      Array.isArray(container[key]),
  );
  const modelCandidate = candidates.find((key) => key.endsWith(modelSlug));
  if (modelCandidate) return container[modelCandidate];
  return candidates.length === 1 ? container[candidates[0]] : [];
}
function extractModelForecast(payload, modelSlug) {
  if (!payload) return null;
  if (Array.isArray(payload)) {
    const named = payload.find(
      (entry) => String(entry?.model || "") === modelSlug,
    );
    if (named) return named;
    const expectedIndex =
      modelSlug === FORECAST_ICON_MODEL ? 0 : 1;
    return payload.length === 1 ? payload[0] : payload[expectedIndex] || null;
  }
  const hourlySource = payload?.hourly || {};
  const dailySource = payload?.daily || {};
  const hourly = {
    time: Array.isArray(hourlySource.time) ? hourlySource.time : [],
  };
  const daily = {
    time: Array.isArray(dailySource.time) ? dailySource.time : [],
  };
  for (const field of DETERMINISTIC_HOURLY_FIELDS) {
    const values = modelSpecificSeries(hourlySource, field, modelSlug);
    if (values.length) hourly[field] = values;
  }
  for (const field of DETERMINISTIC_DAILY_FIELDS) {
    const values = modelSpecificSeries(dailySource, field, modelSlug);
    if (values.length) daily[field] = values;
  }
  return {
    ...payload,
    hourly,
    daily,
  };
}
function attachIconProbabilityForecast(iconForecast, probabilityPayload) {
  if (!iconForecast || !probabilityPayload) return iconForecast;
  const hourly = { ...(iconForecast.hourly || {}) };
  const daily = { ...(iconForecast.daily || {}) };
  const hourlyProbability = deterministicHourlySeries(
    probabilityPayload?.hourly,
    "precipitation_probability",
  );
  const dailyProbability = deterministicHourlySeries(
    probabilityPayload?.daily,
    "precipitation_probability_max",
  );
  if (hourlyProbability.length) {
    hourly.precipitation_probability = hourlyProbability;
  }
  if (dailyProbability.length) {
    daily.precipitation_probability_max = dailyProbability;
  }
  return {
    ...iconForecast,
    hourly,
    daily,
  };
}
function readForecastCache() {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(FORECAST_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const forecast = Array.isArray(parsed?.forecast) ? parsed.forecast : [];
    const updatedAt = Number(parsed?.updatedAt);
    if (!forecast.length || !Number.isFinite(updatedAt)) return null;
    return {
      forecast,
      updatedAt,
    };
  } catch {
    return null;
  }
}
function writeForecastCache(forecast, updatedAt) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      FORECAST_CACHE_KEY,
      JSON.stringify({
        forecast,
        updatedAt,
      }),
    );
  } catch {
  }
}
function ForecastSection() {
  const [forecast, setForecast] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [updatedAt, setUpdatedAt] = useState(null);
  const [activeDayIndex, setActiveDayIndex] = useState(0);
  const [forecastResolution, setForecastResolution] = useState("trihourly");
  const forecastDayTabsRef = useRef(null);
  const [forecastTabsPosition, setForecastTabsPosition] = useState({ atStart: true, atEnd: false });
  const updateForecastTabsPosition = () => {
    const element = forecastDayTabsRef.current;
    if (!element) return;
    const next = {
      atStart: element.scrollLeft <= 3,
      atEnd: element.scrollLeft + element.clientWidth >= element.scrollWidth - 3,
    };
    setForecastTabsPosition((previous) => previous.atStart === next.atStart && previous.atEnd === next.atEnd ? previous : next);
  };
  const scrollForecastTabs = (direction) => {
    const element = forecastDayTabsRef.current;
    if (!element) return;
    element.scrollBy({ left: direction * element.clientWidth, behavior: "smooth" });
  };
  useEffect(() => {
    const frame = requestAnimationFrame(updateForecastTabsPosition);
    window.addEventListener("resize", updateForecastTabsPosition);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", updateForecastTabsPosition);
    };
  }, [forecast.length]);
  useEffect(() => {
    let alive = true;
    let timer = null;
    let requestInFlight = false;
    let lastConsultationAt = null;
    setForecast([]);
    setLoading(true);
    setError("");
    const scheduleNextUpdate = (lastConsultation = lastConsultationAt) => {
      if (!alive) return;
      if (timer) {
        window.clearTimeout(timer);
        timer = null;
      }
      const last = Number(lastConsultation);
      const elapsed = Number.isFinite(last)
        ? Math.max(0, Date.now() - last)
        : FORECAST_REFRESH_MS;
      const delay = Math.max(1000, FORECAST_REFRESH_MS - elapsed);
      timer = window.setTimeout(async () => {
        const nextConsultation = await loadForecast();
        scheduleNextUpdate(
          Number.isFinite(nextConsultation) ? nextConsultation : Date.now(),
        );
      }, delay);
    };
    const loadForecast = async () => {
      if (requestInFlight) return lastConsultationAt;
      requestInFlight = true;
      try {
        setError("");
        const makeModelUrl = (model, days, hourlyFields, dailyFields, endpoint = "https://api.open-meteo.com/v1/forecast", includeModel = true) => {
          const params = {
            latitude: String(FORECAST_LATITUDE),
            longitude: String(FORECAST_LONGITUDE),
            timezone: FORECAST_TIMEZONE,
            forecast_days: String(days),
            cell_selection: "land",
            hourly: hourlyFields.join(","),
          };
          if (includeModel) params.models = model;
          if (dailyFields.length) params.daily = dailyFields.join(",");
          const url = new URL(endpoint);
          url.search = new URLSearchParams(params).toString();
          return url.toString();
        };
        const fetchModel = async (model, days) => {
          const ecmwf = model === FORECAST_ECMWF_MODEL;
          const arome = model === FORECAST_AROME_MODEL || model === FORECAST_AROME_STANDARD_MODEL;
          const core = [
            "temperature_2m", "precipitation", "weather_code", "cloud_cover",
            "relative_humidity_2m", "pressure_msl", "wind_speed_10m",
            "wind_direction_10m", "wind_gusts_10m", "is_day",
          ];
          const minimal = ["temperature_2m", "precipitation", "weather_code", "cloud_cover", "is_day"];
          const aromeCore = [
            "temperature_2m", "precipitation", "cloud_cover", "pressure_msl",
            "relative_humidity_2m", "wind_speed_10m", "wind_direction_10m",
            "wind_gusts_10m",
          ];
          const aromeEssentials = ["temperature_2m", "precipitation", "cloud_cover", "pressure_msl"];
          const attempts = [
            ["https://api.open-meteo.com/v1/forecast", DETERMINISTIC_HOURLY_FIELDS, DETERMINISTIC_DAILY_FIELDS, true],
            ["https://api.open-meteo.com/v1/forecast", core, [], true],
          ];
          if (arome) {
            attempts.push(
              ["https://api.open-meteo.com/v1/meteofrance", aromeCore, [], true],
              ["https://api.open-meteo.com/v1/forecast", aromeEssentials, [], true],
              ["https://api.open-meteo.com/v1/meteofrance", aromeEssentials, [], true],
              ["https://api.open-meteo.com/v1/forecast", minimal, [], true],
            );
          } else {
            attempts.push(["https://api.open-meteo.com/v1/forecast", minimal, [], true]);
          }
          if (ecmwf) {
            attempts.push(
              ["https://api.open-meteo.com/v1/ecmwf", core, [], true],
              ["https://api.open-meteo.com/v1/ecmwf", minimal, [], false],
            );
          }
          const targetDate = addDaysISO(dateToISO(new Date()), ecmwf ? 3 : model === FORECAST_ICON_MODEL ? 2 : 0);
          let bestArome = null;
          let bestAromeScore = -1;
          for (const [endpoint, hourlyFields, dailyFields, includeModel] of attempts) {
            try {
              const response = await fetch(makeModelUrl(model, days, hourlyFields, dailyFields, endpoint, includeModel), { cache: "no-store" });
              if (!response.ok) continue;
              const result = extractModelForecast(await response.json(), model);
              const hours = forecastAvailableHours(result, targetDate);
              if (!hours) continue;
              if (!arome) return result;
              const score = forecastAromeQuality(result, targetDate);
              if (score > bestAromeScore) {
                bestArome = result;
                bestAromeScore = score;
              }
              const pressureHours = forecastFieldAvailableHours(result, targetDate, "pressure_msl");
              const cloudHours = forecastFieldAvailableHours(result, targetDate, "cloud_cover");
              if (pressureHours >= Math.ceil(hours * 0.75) && cloudHours >= Math.ceil(hours * 0.75)) break;
            } catch {}
          }
          return bestArome;
        };
        const [aromeHd, aromeStandard, iconModel, ecmwfModel] = await Promise.all([
          fetchModel(FORECAST_AROME_MODEL, 2),
          fetchModel(FORECAST_AROME_STANDARD_MODEL, 2),
          fetchModel(FORECAST_ICON_MODEL, 3),
          fetchModel(FORECAST_ECMWF_MODEL, FORECAST_DAYS),
        ]);
        const fetchEnsemble = async (model, days) => {
          const url = new URL("https://ensemble-api.open-meteo.com/v1/ensemble");
          url.search = new URLSearchParams({
            latitude: String(FORECAST_LATITUDE),
            longitude: String(FORECAST_LONGITUDE),
            models: model,
            timezone: FORECAST_TIMEZONE,
            forecast_days: String(days),
            cell_selection: "land",
            hourly: "precipitation",
          }).toString();
          try {
            const response = await fetch(url.toString(), { cache: "no-store" });
            return response.ok ? await response.json() : null;
          } catch {
            return null;
          }
        };
        const ecmwfEnsemble = await fetchEnsemble(FORECAST_ECMWF_ENSEMBLE, FORECAST_DAYS);
        const built = buildShortForecast(
          aromeHd,
          aromeStandard,
          iconModel,
          ecmwfModel,
          ecmwfEnsemble,
        );
        if (!built.some((day) => day.available)) {
          throw new Error("Le previsioni dei modelli richiesti non sono disponibili per Collinas.");
        }
        const consultationTime = Date.now();
        lastConsultationAt = consultationTime;
        if (alive) {
          setForecast(built);
          setUpdatedAt(new Date(consultationTime));
          setLoading(false);
          writeForecastCache(built, consultationTime);
        }
        return consultationTime;
      } catch (loadError) {
        if (alive) {
          setError(
            loadError?.message ||
              "Non è stato possibile caricare le previsioni a breve termine.",
          );
          setLoading(false);
        }
        return null;
      } finally {
        requestInFlight = false;
      }
    };
    const refreshIfDue = async () => {
      if (!alive) return;
      const last = Number(lastConsultationAt);
      const refreshDue =
        !Number.isFinite(last) || Date.now() - last >= FORECAST_REFRESH_MS;
      if (!refreshDue) {
        scheduleNextUpdate(last);
        return;
      }
      const consultationTime = await loadForecast();
      if (!alive) return;
      scheduleNextUpdate(
        Number.isFinite(consultationTime) ? consultationTime : Date.now(),
      );
    };
    const cached = readForecastCache();
    if (cached) {
      lastConsultationAt = cached.updatedAt;
      setForecast(cached.forecast);
      setUpdatedAt(new Date(cached.updatedAt));
      setLoading(false);
      refreshIfDue();
    } else {
      refreshIfDue();
    }
    const handleFocus = () => {
      refreshIfDue();
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        refreshIfDue();
      }
    };
    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      alive = false;
      if (timer) window.clearTimeout(timer);
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener(
        "visibilitychange",
        handleVisibilityChange,
      );
    };
  }, []);
  const updatedLabel = updatedAt
    ? `Dati aggiornati alle ${updatedAt.toLocaleTimeString("it-IT", {
        hour: "2-digit",
        minute: "2-digit",
      })}`
    : "Aggiornamento in corso";
  const safeActiveDayIndex = Math.min(
    Math.max(0, activeDayIndex),
    Math.max(0, forecast.length - 1),
  );
  const selectedDay = forecast[safeActiveDayIndex] || null;
  const selectedHourly = Array.isArray(selectedDay?.hourly)
    ? selectedDay.hourly
    : [];
  const selectedWeather = selectedDay
    ? overviewWeatherForDay(selectedDay)
    : null;
  const detailedRows = useMemo(() => {
    if (!selectedHourly.length) return [];
    if (forecastResolution === "hourly") {
      return selectedHourly.map((point) => ({
        ...point,
        slotLabel: point.timeLabel,
      }));
    }
    const rows = [];
    for (let index = 0; index < selectedHourly.length; index += 3) {
      const slice = selectedHourly.slice(index, index + 3);
      if (!slice.length) continue;
      const first = slice[0];
      const startHour = Number.isFinite(n(first.hour)) ? n(first.hour) : null;
      const endHour = Number.isFinite(startHour)
        ? Math.min(24, startHour + slice.length)
        : null;
      let directionSin = 0;
      let directionCos = 0;
      let directionWeight = 0;
      for (const point of slice) {
        const degrees = n(point.windDirectionDegrees);
        const speed = n(point.windSpeed);
        if (!Number.isFinite(degrees)) continue;
        const radians = (degrees * Math.PI) / 180;
        const weight = Number.isFinite(speed) && speed > 0 ? speed : 1;
        directionSin += Math.sin(radians) * weight;
        directionCos += Math.cos(radians) * weight;
        directionWeight += weight;
      }
      const directionDegrees = directionWeight
        ? ((Math.atan2(directionSin / directionWeight, directionCos / directionWeight) * 180) / Math.PI + 360) % 360
        : null;
      const representative =
        slice.find((point) => n(point.precipitation) > 0 || n(point.rainProbability) > 0) ||
        slice[Math.floor(slice.length / 2)] ||
        first;
      rows.push({
        ...representative,
        slotLabel:
          Number.isFinite(startHour) && Number.isFinite(endHour)
            ? `${pad2(startHour)}–${pad2(endHour)}`
            : first.timeLabel,
        temperature: avgFinite(slice.map((point) => point.temperature)),
        precipitation: sumFinite(slice.map((point) => point.precipitation)),
        rainProbability: maxFinite(slice.map((point) => point.rainProbability)),
        windSpeed: avgFinite(slice.map((point) => point.windSpeed)),
        windGust: maxFinite(slice.map((point) => point.windGust)),
        windDirectionDegrees: directionDegrees,
        windDirection: windCardinal16(directionDegrees),
        humidity: avgFinite(slice.map((point) => point.humidity)),
        pressureMsl: avgFinite(slice.map((point) => point.pressureMsl)),
        cloudCover: avgFinite(slice.map((point) => point.cloudCover)),
        shortwaveRadiation: avgFinite(slice.map((point) => point.shortwaveRadiation)),
        uvIndex: avgFinite(slice.map((point) => point.uvIndex)),
        past: slice.every((point) => point.past),
      });
    }
    return rows;
  }, [forecastResolution, selectedHourly]);
  return (
    <section className="forecastSection" aria-label="Previsioni per Collinas">
      <div className="forecastHeader">
        <h2>Previsioni</h2>
        <p>Previsioni per i prossimi 7 giorni</p>
        <div className="forecastUpdate">{updatedLabel}</div>
      </div>
      {loading && !forecast.length && (
        <div className="forecastMessage">Caricamento delle previsioni…</div>
      )}
      {!loading && error && !forecast.length && (
        <div className="forecastMessage">{error}</div>
      )}
      {forecast.length > 0 && selectedDay && selectedWeather && (
        <div className="forecastContent">
          <div className="dayTabsShell">
          <div
            ref={forecastDayTabsRef}
            className="dayTabs"
            role="tablist"
            aria-label="Seleziona il giorno della previsione"
            onScroll={updateForecastTabsPosition}
          >
            {forecast.map((day, index) => {
              const overview = overviewWeatherForDay(day);
              const isActive = index === safeActiveDayIndex;
              return (
                <button
                  key={day.iso}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className={`dayTab ${isActive ? "active" : ""}`}
                  onClick={() => setActiveDayIndex(index)}
                >
                  <span className="dayTabContent">
                    <span className="dayTabTop">
                      <span className="dayTabDate">{day.dateLabel}</span>
                    </span>
                    <span className="dayTabPrimary">
                      <span className="dayTabIcon">
                        {day.available ? <WeatherForecastIcon kind={overview.kind} night={overview.night} /> : <span aria-label="Previsione non disponibile">—</span>}
                      </span>
                      <span className="dayTabTemps">
                        <strong style={{ color: temperatureRangeTone(day.maxRange) }}>
                          {formatForecastRange(day.maxRange)}
                        </strong>
                        <strong style={{ color: FORECAST_MIN_TEMP_COLOR }}>
                          {formatForecastRange(day.minRange)}
                        </strong>
                      </span>
                    </span>
                    <span className="dayTabRain">
                      <span className="dayTabRainMetric">
                        <b>Pioggia</b>
                        <strong>{day.rainRange}</strong>
                      </span>
                      <span className="dayTabRainMetric" title={day.dayIndex < 3 ? "Probabilità non disponibile dal modello deterministico: occorre un ensemble dello stesso sistema previsionale." : "Probabilità di almeno 0,2 mm nella giornata stimata dall'ensemble ECMWF; può differire dall'accumulo previsto dal modello deterministico."}>
                        <b>Prob. pioggia</b>
                        <strong>
                          {Number.isFinite(n(day.rainProbability))
                            ? `${Math.round(n(day.rainProbability))}%`
                            : "—"}
                        </strong>
                      </span>
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
          <div className="dayTabsArrows">
            <button type="button" className="dayTabsArrow" aria-label="Scorri ai giorni precedenti" disabled={forecastTabsPosition.atStart} onClick={() => scrollForecastTabs(-1)}>‹</button>
            <button type="button" className="dayTabsArrow" aria-label="Scorri ai giorni successivi" disabled={forecastTabsPosition.atEnd} onClick={() => scrollForecastTabs(1)}>›</button>
          </div>
          </div>
          <article className="detailedForecastCard" role="tabpanel">
            <div className="detailedForecastHead">
              <div className="detailedForecastTitleBlock">
                <strong>Previsione oraria dettagliata</strong>
                <span>{selectedDay.dateLabel}</span>
              </div>
              <div className="detailedForecastControls">
                <div
                  className="forecastResolutionToggle"
                  role="tablist"
                  aria-label="Seleziona il dettaglio temporale della previsione"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={forecastResolution === "hourly"}
                    className={`resolutionButton ${forecastResolution === "hourly" ? "active" : ""}`}
                    onClick={() => setForecastResolution("hourly")}
                  >
                    Orarie
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={forecastResolution === "trihourly"}
                    className={`resolutionButton ${forecastResolution === "trihourly" ? "active" : ""}`}
                    onClick={() => setForecastResolution("trihourly")}
                  >
                    Triorarie
                  </button>
                </div>
                <small>
                  {forecastResolution === "hourly"
                    ? "Tutte le ore del giorno"
                    : "Fasce aggregate di 3 ore"}
                </small>
              </div>
            </div>
            {!selectedHourly.length ? (
              <div className="forecastMessage">Previsioni non disponibili per questa giornata.</div>
            ) : (
            <div className="detailedForecastTableWrap">
              <table className="detailedForecastTable">
                <thead>
                  <tr>
                    <th>{forecastResolution === "hourly" ? "Ora" : "Fascia"}</th>
                    <th>Meteo</th>
                    <th>Temp.</th>
                    <th>Pioggia</th>
                    <th>Prob.</th>
                    <th>Vento</th>
                    <th>Raffica</th>
                    <th>Umidità</th>
                    <th>Pressione</th>
                    <th>Nuvolosità</th>
                  </tr>
                </thead>
                <tbody>
                  {detailedRows.map((point, index) => (
                    <tr
                      className={point.past ? "isPast" : ""}
                      key={`detail-${point.time || `${selectedDay.iso}-${index}`}-${forecastResolution}`}
                    >
                      <td className="detailHour">{point.slotLabel}</td>
                      <td className="detailWeather">
                        <span className="detailWeatherIcon">
                          <WeatherForecastIcon
                            kind={point.weather?.kind || "sun"}
                            night={point.night}
                          />
                        </span>
                        <span>{point.weather?.label || "—"}</span>
                      </td>
                      <td>
                        <strong style={{ color: temperatureTone(point.temperature) }}>
                          {Number.isFinite(n(point.temperature))
                            ? `${fmt(point.temperature, 1)} °C`
                            : "—"}
                        </strong>
                      </td>
                      <td>{formatForecastHourlyRain(point.precipitation)}</td>
                      <td>
                        {Number.isFinite(n(point.rainProbability))
                          ? `${Math.round(n(point.rainProbability))}%`
                          : "—"}
                      </td>
                      <td className="detailWindCell">
                        {Number.isFinite(n(point.windSpeed)) ? (
                          <div className="detailWindValue">
                            <span>{Math.round(n(point.windSpeed))} km/h</span>
                            {Number.isFinite(n(point.windDirectionDegrees)) ? (
                              <span className="detailWindDirection">
                                <i
                                  className="detailWindArrow"
                                  style={{
                                    transform: `rotate(${windArrowRotation(
                                      point.windDirectionDegrees,
                                    )}deg)`,
                                  }}
                                  aria-hidden="true"
                                >
                                  ➤
                                </i>
                                <b>{point.windDirection || "—"}</b>
                              </span>
                            ) : null}
                          </div>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td>
                        {Number.isFinite(n(point.windGust))
                          ? `${Math.round(n(point.windGust))} km/h`
                          : "—"}
                      </td>
                      <td>
                        {Number.isFinite(n(point.humidity))
                          ? `${Math.round(n(point.humidity))}%`
                          : "—"}
                      </td>
                      <td>
                        {Number.isFinite(n(point.pressureMsl))
                          ? `${Math.round(n(point.pressureMsl))} hPa`
                          : "—"}
                      </td>
                      <td>
                        {Number.isFinite(n(point.cloudCover))
                          ? `${Math.round(n(point.cloudCover))}%`
                          : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            )}
          </article>
        </div>
      )}
      <a className="forecastFooterLink" href="/grafici-previsione">
        <span>Vedi previsioni grafiche dettagliate</span>
        <span aria-hidden="true">→</span>
      </a>
      <style jsx>{`
        .forecastSection {
          margin: 18px auto 0;
          border: 1px solid #e1e8f0;
          border-radius: 22px;
          overflow: hidden;
          background: #ffffff;
          box-shadow: 0 10px 28px rgba(15, 23, 42, 0.045);
        }
        .forecastHeader {
          padding: 14px 18px 12px;
          display: grid;
          justify-items: center;
          gap: 3px;
          border-bottom: 1px solid #eef2f6;
          background: linear-gradient(180deg, #ffffff, #fbfdff);
          text-align: center;
        }
        .forecastHeader h2 {
          margin: 0;
          color: #0b1f45;
          font-size: 27px;
          font-weight: 950;
          letter-spacing: -0.035em;
        }
        .forecastHeader p {
          margin: 0;
          color: #64748b;
          font-size: 11px;
          font-weight: 700;
        }
        .forecastHeader p strong {
          color: #0f172a;
          font-weight: 900;
        }
        .forecastUpdate {
          margin-top: 2px;
          color: #6d7f9d;
          font-size: 9px;
          font-weight: 850;
          letter-spacing: 0.04em;
          text-transform: uppercase;
        }
        .forecastMessage {
          min-height: 150px;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 20px;
          color: #64748b;
          font-size: 12px;
          font-weight: 800;
          text-align: center;
        }
        .forecastContent {
          padding: 8px 10px 10px;
          display: grid;
          gap: 9px;
        }
        .dayTabsShell {
          min-width: 0;
        }
        .dayTabsArrows {
          display: none;
        }
        .dayTabs {
          display: grid;
          grid-template-columns: repeat(7, minmax(0, 1fr));
          gap: 7px;
          overflow-x: visible;
          padding: 2px 1px 5px;
        }
        .dayTab {
          scroll-snap-align: start;
          position: relative;
          min-width: 0;
          min-height: 112px;
          padding: 0;
          border: 1px solid #dbe5f0;
          border-radius: 13px;
          background: linear-gradient(180deg, #ffffff 0%, #f8fbff 100%);
          color: #0f172a;
          font: inherit;
          cursor: pointer;
          overflow: hidden;
          box-shadow: 0 8px 24px rgba(15, 23, 42, 0.035);
          transition: transform 140ms ease, border-color 140ms ease, box-shadow 140ms ease, background 140ms ease;
        }
        .dayTab::before {
          content: "";
          position: absolute;
          inset: 0 auto auto 0;
          width: 100%;
          height: 3px;
          background: linear-gradient(90deg, rgba(22, 119, 255, 0.05), rgba(22, 119, 255, 0));
        }
        .dayTab:hover {
          transform: translateY(-2px);
          border-color: #c5d7ea;
          box-shadow: 0 14px 28px rgba(15, 23, 42, 0.06);
        }
        .dayTab.active {
          border-color: #1687ff;
          background: linear-gradient(180deg, #ffffff 0%, #f4f9ff 100%);
          box-shadow: 0 0 0 2px rgba(22, 135, 255, 0.1), 0 14px 30px rgba(22, 119, 255, 0.08);
        }
        .dayTab.active::before {
          background: linear-gradient(90deg, #1687ff, #5aa9ff);
        }
        .dayTabContent {
          min-width: 0;
          min-height: 112px;
          padding: 8px 7px;
          display: grid;
          grid-template-rows: auto 1fr auto;
          gap: 4px;
          text-align: left;
        }
        .dayTabTop {
          display: flex;
          align-items: center;
          justify-content: space-between;
        }
        .dayTabDate {
          overflow: hidden;
          color: #0b1f45;
          font-size: 13px;
          font-weight: 950;
          text-overflow: ellipsis;
          white-space: nowrap;
          letter-spacing: -0.02em;
        }
        .dayTabPrimary {
          display: grid;
          grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
          align-items: center;
          gap: 2px;
        }
        .dayTabIcon {
          width: 46px;
          height: 42px;
          display: grid;
          place-items: center;
          border-radius: 10px;
          background: linear-gradient(180deg, #fffaf0, #fff7e6);
        }
        .dayTabIcon :global(svg) {
          width: 40px;
          height: 36px;
        }
        .dayTabTemps {
          min-width: 0;
          display: flex;
          flex-direction: column;
          align-items: flex-end;
          justify-content: center;
          gap: 1px;
          font-size: 16px;
          font-weight: 950;
          letter-spacing: -0.025em;
          white-space: nowrap;
          line-height: 1.15;
        }
        .dayTabRain {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 4px;
          min-width: 0;
        }
        .dayTabRainMetric {
          min-width: 0;
          padding: 5px 2px;
          display: grid;
          gap: 2px;
          justify-items: center;
          border: 1px solid #e0ecf9;
          border-radius: 10px;
          background: #f0f7ff;
          text-align: center;
          line-height: 1.1;
        }
        .dayTabRainMetric b {
          color: #597392;
          font-size: 8px;
          font-weight: 850;
          white-space: nowrap;
        }
        .dayTabRainMetric strong {
          color: #0b77df;
          font-size: 11px;
          font-weight: 950;
          white-space: nowrap;
        }
        .detailedForecastCard {
          min-width: 0;
          border: 1px solid #dfe7f0;
          border-radius: 20px;
          background: #ffffff;
          padding: 10px 12px 12px;
          box-shadow: 0 10px 28px rgba(15, 23, 42, 0.035);
        }
        .detailedForecastHead {
          position: relative;
          min-height: 46px;
          padding: 0 2px 6px;
          display: flex;
          align-items: flex-start;
          justify-content: flex-end;
        }
        .detailedForecastTitleBlock {
          position: absolute;
          top: 0;
          left: 50%;
          transform: translateX(-50%);
          min-width: 0;
          display: grid;
          justify-items: center;
          gap: 1px;
          text-align: center;
          pointer-events: none;
        }
        .detailedForecastHead strong {
          color: #0b2454;
          font-size: 16px;
          font-weight: 900;
          line-height: 1.1;
        }
        .detailedForecastHead span,
        .detailedForecastHead small {
          color: #71829c;
          font-size: 10.5px;
          font-weight: 750;
          line-height: 1.15;
        }
        .detailedForecastControls {
          position: relative;
          z-index: 1;
          display: grid;
          justify-items: end;
          gap: 3px;
        }
        .forecastResolutionToggle {
          display: inline-flex;
          align-items: center;
          padding: 2px;
          border: 1px solid #dfe7f0;
          border-radius: 999px;
          background: #f8fbff;
          gap: 2px;
        }
        .resolutionButton {
          min-width: 106px;
          min-height: 34px;
          padding: 0 14px;
          border: 0;
          border-radius: 999px;
          background: transparent;
          color: #5c708f;
          font: inherit;
          font-size: 11px;
          font-weight: 850;
          cursor: pointer;
          transition: background 120ms ease, color 120ms ease, box-shadow 120ms ease;
        }
        .resolutionButton.active {
          background: linear-gradient(180deg, #1677ff 0%, #2f8cff 100%);
          color: #ffffff;
          box-shadow: 0 8px 18px rgba(22, 119, 255, 0.18);
        }
        .detailedForecastTableWrap {
          max-height: 520px;
          overflow: auto;
          border: 1px solid #e5ebf2;
          border-radius: 16px;
          scrollbar-width: thin;
        }
        .detailedForecastTable {
          width: 100%;
          min-width: 1050px;
          border-collapse: separate;
          border-spacing: 0;
          background: #ffffff;
          color: #0f172a;
          font-size: 12px;
        }
        .detailedForecastTable th,
        .detailedForecastTable td {
          padding: 9px 12px;
          border-right: 1px solid #edf1f5;
          border-bottom: 1px solid #edf1f5;
          text-align: center;
          white-space: nowrap;
          vertical-align: middle;
          line-height: 1.15;
        }
        .detailedForecastTable td {
          font-weight: 650;
        }
        .detailedForecastTable th:last-child,
        .detailedForecastTable td:last-child {
          border-right: 0;
        }
        .detailedForecastTable tbody tr:last-child td {
          border-bottom: 0;
        }
        .detailedForecastTable thead th {
          position: sticky;
          top: 0;
          z-index: 4;
          background: #f5f9ff;
          color: #536987;
          font-size: 10px;
          font-weight: 900;
          text-transform: uppercase;
          letter-spacing: 0.03em;
        }
        .detailedForecastTable thead th:first-child,
        .detailedForecastTable tbody td:first-child {
          position: sticky;
          left: 0;
          z-index: 3;
        }
        .detailedForecastTable thead th:first-child {
          z-index: 5;
          background: #eef5ff;
        }
        .detailedForecastTable tbody td:first-child {
          background: #fbfdff;
        }
        .detailedForecastTable tbody tr:hover td {
          background: #f9fbff;
        }
        .detailedForecastTable tbody tr:hover td:first-child {
          background: #f3f8ff;
        }
        .detailedForecastTable tbody tr.isPast {
          opacity: 0.5;
        }
        .detailHour {
          color: #0b2454;
          font-size: 13px;
          font-weight: 900;
        }
        .detailWeather {
          min-width: 210px;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          text-align: center;
          font-size: 12px;
          font-weight: 750;
        }
        .detailWeatherIcon {
          width: 34px;
          height: 31px;
          flex: 0 0 auto;
          display: block;
        }
        .detailWeatherIcon :global(svg) {
          width: 100%;
          height: 100%;
        }
        .detailedForecastTable td strong {
          font-size: 13px;
          font-weight: 950;
        }
        .detailWindCell {
          white-space: nowrap;
        }
        .detailWindValue {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 7px;
          width: 100%;
        }
        .detailWindDirection {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          color: #536987;
          font-size: 10px;
          font-weight: 850;
        }
        .detailWindDirection b {
          color: #536987;
          font-size: 10px;
          font-weight: 900;
        }
        .detailWindArrow {
          display: inline-block;
          color: #1677ff;
          font-size: 11px;
          font-style: normal;
          line-height: 1;
          transform-origin: center;
        }
        .forecastFooterLink {
          min-height: 42px;
          padding: 0 18px;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 10px;
          border-top: 1px solid #eef2f6;
          background: linear-gradient(180deg, #fbfdff, #f7faff);
          color: #0b2454;
          font-size: 10.5px;
          font-weight: 900;
          text-decoration: none;
        }
        .forecastFooterLink:hover {
          color: #1677ff;
        }
        .forecastFooterLink span:last-child {
          color: #1677ff;
          font-size: 16px;
        }
        @media (max-width: 1120px) {
          .dayTabs {
            grid-template-columns: none;
            grid-auto-flow: column;
            grid-auto-columns: 154px;
            overflow-x: auto;
            overscroll-behavior-inline: contain;
            scroll-snap-type: x proximity;
            scrollbar-width: thin;
          }
        }
        @media (max-width: 900px) {
          .forecastContent {
            gap: 10px;
          }
          .detailedForecastHead {
            min-height: 0;
            padding-bottom: 6px;
            flex-direction: column;
            align-items: stretch;
            gap: 6px;
          }
          .detailedForecastTitleBlock {
            position: static;
            transform: none;
          }
          .detailedForecastControls {
            justify-items: stretch;
          }
          .forecastResolutionToggle {
            width: 100%;
            justify-content: stretch;
          }
          .resolutionButton {
            flex: 1 1 0;
            min-width: 0;
            min-height: 32px;
          }
          .detailedForecastTable {
            min-width: 980px;
            font-size: 11px;
          }
          .detailedForecastTable th,
          .detailedForecastTable td {
            padding: 8px 10px;
          }
          .detailedForecastTable thead th {
            font-size: 10px;
          }
          .forecastFooterLink {
            min-height: 40px;
            font-size: 9.5px;
          }
        }
        @media (max-width: 700px) {
          .forecastSection { margin-top: 11px; border-radius: 15px; }
          .forecastHeader { padding: 9px 7px 8px; }
          .forecastHeader h2 { font-size: 19px; }
          .forecastHeader p { max-width: 330px; font-size: 8px; line-height: 1.2; }
          .forecastUpdate { font-size: 7px; }
          .forecastContent { padding: 6px 5px; gap: 6px; }
          .dayTabsShell { display: grid; grid-template-columns: minmax(0, 1fr) 25px; gap: 4px; align-items: center; min-width: 0; }
          .dayTabs { display: flex; gap: 5px; overflow-x: auto; overscroll-behavior-x: contain; scroll-snap-type: x mandatory; padding: 2px 1px 3px; scrollbar-width: none; min-width: 0; }
          .dayTabs::-webkit-scrollbar { display: none; }
          .dayTabsArrows { display: flex; flex-direction: column; gap: 5px; align-items: center; justify-content: center; }
          .dayTabsArrow { display: grid; place-items: center; width: 25px; height: 31px; padding: 0; border: 1px solid #c9dcf4; border-radius: 9px; background: #eaf3ff; color: #1166cc; font-size: 24px; font-weight: 800; line-height: 1; cursor: pointer; }
          .dayTabsArrow:disabled { opacity: 0.26; cursor: default; }
          .dayTab { flex: 0 0 calc((100% - 10px) / 3); min-height: 88px; border-radius: 10px; scroll-snap-align: start; box-shadow: none; }
          .dayTabContent { min-height: 88px; padding: 5px 4px; gap: 2px; }
          .dayTabDate { font-size: 10px; }
          .dayTabPrimary { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 1px; }
          .dayTabIcon { width: 29px; height: 28px; border-radius: 7px; }
          .dayTabIcon :global(svg) { width: 26px; height: 25px; }
          .dayTabTemps { font-size: 12px; line-height: 1.04; letter-spacing: -0.025em; }
          .dayTabRain { gap: 3px; }
          .dayTabRainMetric { padding: 3px 0; border-radius: 6px; gap: 1px; }
          .dayTabRainMetric b { font-size: 6.3px; letter-spacing: -0.025em; }
          .dayTabRainMetric strong { font-size: 9px; }
          .detailedForecastCard {
            padding: 8px 8px 8px;
            border-radius: 15px;
          }
          .detailedForecastHead {
            gap: 5px;
            padding-bottom: 5px;
          }
          .detailedForecastHead strong {
            font-size: 13px;
          }
          .detailedForecastHead span,
          .detailedForecastHead small {
            font-size: 8.5px;
          }
          .resolutionButton {
            min-height: 28px;
            font-size: 9.5px;
          }
          .detailedForecastTableWrap {
            max-height: 390px;
            border-radius: 12px;
          }
          .detailedForecastTable {
            min-width: 835px;
            font-size: 9.5px;
          }
          .detailedForecastTable th,
          .detailedForecastTable td {
            padding: 5px 6px;
          }
          .detailedForecastTable thead th {
            font-size: 8.5px;
          }
          .detailHour {
            font-size: 10px;
          }
          .detailWeather {
            min-width: 150px;
            gap: 5px;
            font-size: 10px;
          }
          .detailWeatherIcon {
            width: 24px;
            height: 22px;
          }
          .detailedForecastTable td strong {
            font-size: 10.5px;
          }
        }
        @media (max-width: 390px) {
          .forecastHeader h2 {
            font-size: 20px;
          }
          .dayTab { flex-basis: calc((100% - 10px) / 3); min-height: 88px; }
          .dayTabContent { min-height: 88px; padding: 5px 3px; }
          .dayTabDate { font-size: 9px; }
          .dayTabTemps { font-size: 11px; }
          .dayTabRainMetric b { font-size: 5.8px; }
          .dayTabRainMetric strong { font-size: 8.5px; }
          .resolutionButton {
            min-height: 27px;
            font-size: 9px;
          }
          .detailedForecastTableWrap {
            max-height: 360px;
          }
          .detailedForecastTable {
            min-width: 900px;
            font-size: 9px;
          }
          .detailedForecastTable th,
          .detailedForecastTable td {
            padding: 4px 5px;
          }
          .detailedForecastTable thead th {
            font-size: 8px;
          }
          .detailHour {
            font-size: 9.5px;
          }
          .detailWeather {
            min-width: 142px;
            font-size: 9.5px;
          }
          .detailWeatherIcon {
            width: 22px;
            height: 20px;
          }
          .detailedForecastTable td strong {
            font-size: 10px;
          }
        }
        .forecastSection { margin: 18px 0 0; border: none; border-top: 1px solid #dfe5e7; border-radius: 0; box-shadow: none; }
        .forecastHeader { background: #fff; padding: 13px 0 10px; justify-items: start; text-align: left; }
        .forecastHeader h2 { font-size: 23px; font-weight: 750; color: #12243a; letter-spacing: -.025em; }
        @media (max-width: 600px) { .forecastSection { margin: 14px 0 0; } .forecastHeader h2 { font-size: 19px; } }
      `}</style>
    </section>
  );
}
function CustomSelect({ value, options = [], onChange, ariaLabel, variant = "light" }) {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef(null);
  const selectedLabel =
    options.find((option) => option.key === value)?.label || "";
  useEffect(() => {
    if (!open) return undefined;
    const closeFromOutside = (event) => {
      if (!wrapperRef.current?.contains(event.target)) {
        setOpen(false);
      }
    };
    const closeWithEscape = (event) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", closeFromOutside);
    document.addEventListener("touchstart", closeFromOutside, {
      passive: true,
    });
    document.addEventListener("keydown", closeWithEscape);
    return () => {
      document.removeEventListener("mousedown", closeFromOutside);
      document.removeEventListener("touchstart", closeFromOutside);
      document.removeEventListener("keydown", closeWithEscape);
    };
  }, [open]);
  const choose = (nextValue) => {
    onChange(nextValue);
    setOpen(false);
  };
  return (
    <div
      ref={wrapperRef}
      className={`customSelect ${variant === "dark" ? "dark" : ""} ${open ? "isOpen" : ""}`}
    >
      <button
        type="button"
        className="selectButton"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <span className="selectedValue">{selectedLabel}</span>
        <span className="chevron" aria-hidden="true">
         ⌄
        </span>
      </button>
      {open && (
        <div className="options" role="listbox" aria-label={ariaLabel}>
          {options.map((option) => {
            const active = option.key === value;
            return (
              <button
                key={option.key}
                type="button"
                role="option"
                aria-selected={active}
                className={`option ${active ? "active" : ""}`}
                onClick={() => choose(option.key)}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      )}
      <style jsx>{`
        .customSelect {
          position: relative;
          width: 100%;
        }
        .customSelect.isOpen {
          z-index: 3000;
        }
        .selectButton {
          position: relative;
          width: 100%;
          min-height: 42px;
          display: flex;
          align-items: center;
          justify-content: center;
          border: 1px solid #dde2e8;
          border-radius: 13px;
          padding: 10px 42px;
          background: #fff;
          color: #0f172a;
          font-size: 12px;
          font-weight: 900;
          line-height: 1.2;
          text-align: center;
          outline: none;
          cursor: pointer;
        }
        .selectButton:hover {
          border-color: #c4ccd6;
        }
        .dark .selectButton {
          min-height: 36px;
          border-color: rgba(255, 255, 255, 0.22);
          border-radius: 10px;
          padding: 7px 12px;
          background: rgba(255, 255, 255, 0.11);
          color: #ffffff;
          font-size: 11px;
          box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06);
          backdrop-filter: blur(8px);
        }
        .dark .selectButton:hover {
          border-color: rgba(255, 255, 255, 0.34);
          background: rgba(255, 255, 255, 0.16);
        }
        .dark .selectButton:focus-visible,
        .dark.isOpen .selectButton {
          border-color: rgba(255, 255, 255, 0.48);
          background: rgba(255, 255, 255, 0.18);
          box-shadow: 0 0 0 3px rgba(255, 255, 255, 0.08);
        }
        .dark .chevron {
          display: none;
        }
        .selectButton:focus-visible,
        .isOpen .selectButton {
          border-color: #aab5c3;
          box-shadow: 0 0 0 3px rgba(15, 23, 42, 0.06);
        }
        .selectedValue {
          width: 100%;
          display: block;
          overflow: hidden;
          text-align: center;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .chevron {
          position: absolute;
          right: 14px;
          top: 50%;
          transform: translateY(-54%);
          color: #0f172a;
          font-size: 16px;
          font-weight: 900;
          line-height: 1;
          pointer-events: none;
          transition: transform 140ms ease;
        }
        .isOpen .chevron {
          transform: translateY(-46%) rotate(180deg);
        }
        .options {
          position: absolute;
          z-index: 2000;
          top: calc(100% + 4px);
          left: 0;
          right: 0;
          max-height: 270px;
          overflow-y: auto;
          border: 1px solid #b8c0ca;
          border-radius: 10px;
          background: #fff;
          box-shadow: 0 12px 28px rgba(15, 23, 42, 0.16);
        }
        .option {
          width: 100%;
          min-height: 34px;
          display: flex;
          align-items: center;
          justify-content: center;
          border: 0;
          border-bottom: 1px solid #eef1f4;
          padding: 7px 10px;
          background: #fff;
          color: #0f172a;
          font-family: inherit;
          font-size: 12px;
          font-weight: 500;
          line-height: 1.25;
          text-align: center;
          cursor: pointer;
        }
        .option:last-child {
          border-bottom: 0;
        }
        .option:hover,
        .option:focus-visible {
          background: #eef4ff;
          outline: none;
        }
        .option.active {
          background: #2563eb;
          color: #fff;
          font-weight: 700;
        }
        @media (max-width: 720px) {
          .selectButton {
            min-height: 40px;
            padding-left: 30px;
            padding-right: 30px;
            font-size: 10.5px;
          }
          .dark .selectButton {
            min-height: 32px;
            padding: 5px 8px;
            border-radius: 9px;
            font-size: 9.5px;
          }
          .selectedValue {
            min-width: 0;
          }
          .chevron {
            right: 10px;
          }
          .options {
            max-height: 220px;
          }
          .option {
            min-height: 34px;
            padding: 8px 9px;
            font-size: 10.5px;
          }
        }
      `}</style>
    </div>
  );
}
function localDayIndex(timestamp, startISO) {
  const d = new Date(timestamp);
  const start = isoToLocalDate(startISO, 0);
  if (!start) return null;
  const dayUTC = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const startUTC = Date.UTC(
    start.getFullYear(),
    start.getMonth(),
    start.getDate(),
  );
  return Math.round((dayUTC - startUTC) / 86400000);
}
function relativeTimeKey(timestamp, startISO, mode) {
  const d = new Date(timestamp);
  const hh = pad2(d.getHours());
  const mm = pad2(d.getMinutes());
  if (mode === "day") return `${hh}:${mm}`;
  if (mode === "week") {
    const dayIndex = localDayIndex(timestamp, startISO);
    return Number.isFinite(dayIndex) ? `${dayIndex}|${hh}:${mm}` : null;
  }
  return `${pad2(d.getDate())}|${hh}:${mm}`;
}
function seriesValues(pairs) {
  return (Array.isArray(pairs) ? pairs : [])
    .map((point) => ({
      timestamp: Number(point?.[0]),
      value: n(point?.[1]),
    }))
    .filter(
      (point) =>
        Number.isFinite(point.timestamp) && Number.isFinite(point.value),
    );
}
function seriesStats(pairs) {
  const values = seriesValues(pairs);
  if (!values.length) {
    return {
      min: null,
      minTimestamp: null,
      max: null,
      maxTimestamp: null,
      mean: null,
    };
  }
  let minPoint = values[0];
  let maxPoint = values[0];
  let total = 0;
  for (const point of values) {
    total += point.value;
    if (point.value < minPoint.value) minPoint = point;
    if (point.value > maxPoint.value) maxPoint = point;
  }
  return {
    min: minPoint.value,
    minTimestamp: minPoint.timestamp,
    max: maxPoint.value,
    maxTimestamp: maxPoint.timestamp,
    mean: total / values.length,
  };
}
function formatSummaryTimestamp(timestamp, mode) {
  if (!Number.isFinite(Number(timestamp))) return "—";
  const d = new Date(Number(timestamp));
  const hh = pad2(d.getHours());
  const mm = pad2(d.getMinutes());
  if (mode === "day") return `${hh}:${mm}`;
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)} ${hh}:${mm}`;
}
function deltaMetaForGroup(groupKey) {
  if (groupKey === "rain") {
    return {
      field: "rainCum",
      label: "precipitazione cumulata",
      shortLabel: "Precipitazioni",
      differenceTitle: "Differenza di precipitazione cumulata",
      unit: "mm",
      positiveColor: "#0284c7",
      negativeColor: "#d97706",
      positiveText: "Più pioggia",
      negativeText: "Meno pioggia",
    };
  }
  if (groupKey === "rh") {
    return {
      field: "rh",
      label: "umidità",
      shortLabel: "Umidità",
      differenceTitle: "Differenza di umidità",
      unit: "%",
      positiveColor: "#0891b2",
      negativeColor: "#d97706",
      positiveText: "Più umido",
      negativeText: "Meno umido",
    };
  }
  if (groupKey === "wind") {
    return {
      field: "wind",
      label: "vento medio",
      shortLabel: "Vento medio",
      differenceTitle: "Differenza del vento medio",
      unit: "km/h",
      positiveColor: "#7c3aed",
      negativeColor: "#64748b",
      positiveText: "Più vento",
      negativeText: "Meno vento",
    };
  }
  if (groupKey === "press") {
    return {
      field: "press",
      label: "pressione",
      shortLabel: "Pressione",
      differenceTitle: "Differenza di pressione",
      unit: "hPa",
      positiveColor: "#dc2626",
      negativeColor: "#2563eb",
      positiveText: "Pressione più alta",
      negativeText: "Pressione più bassa",
    };
  }
  if (groupKey === "uv") {
    return {
      field: "uv",
      label: "indice UV",
      shortLabel: "Indice UV",
      differenceTitle: "Differenza dell’indice UV",
      unit: "UV",
      positiveColor: "#f59e0b",
      negativeColor: "#64748b",
      positiveText: "UV più alto",
      negativeText: "UV più basso",
    };
  }
  if (groupKey === "solar") {
    return {
      field: "solar",
      label: "radiazione solare",
      shortLabel: "Radiazione solare",
      differenceTitle: "Differenza della radiazione solare",
      unit: "W/m²",
      positiveColor: "#ea580c",
      negativeColor: "#64748b",
      positiveText: "Più radiazione",
      negativeText: "Meno radiazione",
    };
  }
  return {
    field: "temp",
    label: "temperatura",
    shortLabel: "Temperatura",
    differenceTitle: "Differenza di temperatura",
    unit: "°C",
    positiveColor: "#dc2626",
    negativeColor: "#2563eb",
    positiveText: "Più caldo",
    negativeText: "Più freddo",
  };
}
function makeDeltaSeries({
  currentPairs,
  comparisonPairs,
  currentStartISO,
  comparisonStartISO,
  mode,
}) {
  const comparisonMap = new Map();
  for (const point of Array.isArray(comparisonPairs) ? comparisonPairs : []) {
    const timestamp = Number(point?.[0]);
    const value = n(point?.[1]);
    const key = relativeTimeKey(timestamp, comparisonStartISO, mode);
    if (key && Number.isFinite(value)) comparisonMap.set(key, value);
  }
  return (Array.isArray(currentPairs) ? currentPairs : []).map((point) => {
    const timestamp = Number(point?.[0]);
    const currentValue = n(point?.[1]);
    const key = relativeTimeKey(timestamp, currentStartISO, mode);
    const comparisonValue = key ? n(comparisonMap.get(key)) : NaN;
    if (
      !Number.isFinite(timestamp) ||
      !Number.isFinite(currentValue) ||
      !Number.isFinite(comparisonValue)
    ) {
      return [timestamp, null];
    }
    return [timestamp, round1(currentValue - comparisonValue)];
  });
}
function movingAveragePairs(pairs, windowMinutes) {
  const source = Array.isArray(pairs) ? pairs : [];
  const windowMs = Number(windowMinutes) * 60 * 1000;
  if (!Number.isFinite(windowMs) || windowMs <= 0) return source;
  const halfWindow = windowMs / 2;
  const valid = source
    .map((point) => [Number(point?.[0]), n(point?.[1])])
    .filter(
      (point) =>
        Number.isFinite(point[0]) &&
        Number.isFinite(point[1]),
    );
  return source.map((point) => {
    const timestamp = Number(point?.[0]);
    const value = n(point?.[1]);
    if (!Number.isFinite(timestamp) || !Number.isFinite(value)) {
      return [timestamp, null];
    }
    let sum = 0;
    let count = 0;
    for (const candidate of valid) {
      if (Math.abs(candidate[0] - timestamp) <= halfWindow) {
        sum += candidate[1];
        count += 1;
      }
    }
    return [timestamp, count ? round1(sum / count) : null];
  });
}
function anomalyWindowBounds(currentData, currentBounds, mode) {
  const rollingStart = n(currentData?.windowStartTimestamp);
  const rollingEnd = n(currentData?.latestTimestamp);
  const start =
    mode === "day"
      ? isoToLocalDate(currentBounds?.startISO, 0)?.getTime()
      : Number.isFinite(rollingStart)
        ? rollingStart
        : isoToLocalDate(currentBounds?.startISO, 0)?.getTime();
  const end =
    mode === "day"
      ? (isoToLocalDate(addDaysISO(currentBounds?.endISO, 1), 0)?.getTime() ?? 0) - 1
      : Number.isFinite(rollingEnd)
        ? rollingEnd
        : (isoToLocalDate(addDaysISO(currentBounds?.endISO, 1), 0)?.getTime() ?? 0) - 1;
  return { start, end };
}
function makePeriodAnomalySeries({
  currentData,
  climatologyData,
  currentBounds,
  mode,
  field,
}) {
  if (
    !currentData ||
    !climatologyData ||
    !currentBounds?.startISO ||
    !field
  ) {
    return { series: [], start: null, end: null };
  }
  const raw = makeDeltaSeries({
    currentPairs: currentData?.[field],
    comparisonPairs: climatologyData?.[field],
    currentStartISO: currentBounds.startISO,
    comparisonStartISO: currentBounds.startISO,
    mode,
  });
  const { start, end } = anomalyWindowBounds(
    currentData,
    currentBounds,
    mode,
  );
  const trimmed = trimTrailingNullPoints(raw);
  const filtered =
    Number.isFinite(start) && Number.isFinite(end)
      ? trimmed.filter((point) => {
          const timestamp = Number(point?.[0]);
          return (
            Number.isFinite(timestamp) &&
            timestamp >= start &&
            timestamp <= end
          );
        })
      : trimmed;
  const series =
    mode === "week"
      ? movingAveragePairs(filtered, 60)
      : mode === "month"
        ? movingAveragePairs(filtered, 180)
        : filtered;
  return { series, start, end };
}
function climatologyReferenceLabel(climatologyData) {
  const reference = String(climatologyData?.referencePeriod || "").trim();
  if (reference) {
    return `Climatologia ${reference.replace("-", "–")}`;
  }
  const years = (Array.isArray(climatologyData?.years)
    ? climatologyData.years
    : []
  )
    .map((year) => Number(year))
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  if (!years.length) return "Media storica";
  if (years.length === 1) return `Media storica ${years[0]}`;
  return `Media storica ${years[0]}–${years[years.length - 1]}`;
}
function anomalyIconType(groupKey) {
  if (groupKey === "temp") return "temperature";
  if (groupKey === "rh") return "humidity";
  if (groupKey === "press") return "pressure";
  return groupKey;
}
function splitDeltaSeriesBySign(pairs) {
  const positive = [];
  const negative = [];
  let previousValid = null;
  for (const point of Array.isArray(pairs) ? pairs : []) {
    const timestamp = Number(point?.[0]);
    const value = n(point?.[1]);
    if (!Number.isFinite(timestamp) || !Number.isFinite(value)) {
      positive.push([timestamp, null]);
      negative.push([timestamp, null]);
      previousValid = null;
      continue;
    }
    if (
      previousValid &&
      previousValid.value !== 0 &&
      value !== 0 &&
      Math.sign(previousValid.value) !== Math.sign(value)
    ) {
      const fraction =
        (0 - previousValid.value) / (value - previousValid.value);
      const zeroTimestamp =
        previousValid.timestamp +
        fraction * (timestamp - previousValid.timestamp);
      positive.push([zeroTimestamp, 0]);
      negative.push([zeroTimestamp, 0]);
    }
    positive.push([timestamp, value >= 0 ? value : null]);
    negative.push([timestamp, value <= 0 ? value : null]);
    previousValid = { timestamp, value };
  }
  return { positive, negative };
}
function deltaStatsFromSeries(pairs) {
  const values = seriesValues(pairs);
  if (!values.length) {
    return {
      count: 0,
      mean: null,
      max: null,
      maxTimestamp: null,
      min: null,
      minTimestamp: null,
      last: null,
      lastTimestamp: null,
      abovePercent: null,
      belowPercent: null,
    };
  }
  let total = 0;
  let aboveCount = 0;
  let belowCount = 0;
  let maxPoint = values[0];
  let minPoint = values[0];
  for (const point of values) {
    total += point.value;
    if (point.value > 0) aboveCount += 1;
    if (point.value < 0) belowCount += 1;
    if (point.value > maxPoint.value) maxPoint = point;
    if (point.value < minPoint.value) minPoint = point;
  }
  const signedCount = aboveCount + belowCount;
  const lastPoint = values[values.length - 1];
  return {
    count: values.length,
    mean: total / values.length,
    max: maxPoint.value,
    maxTimestamp: maxPoint.timestamp,
    min: minPoint.value,
    minTimestamp: minPoint.timestamp,
    last: lastPoint.value,
    lastTimestamp: lastPoint.timestamp,
    abovePercent: signedCount ? (aboveCount / signedCount) * 100 : 0,
    belowPercent: signedCount ? (belowCount / signedCount) * 100 : 0,
  };
}
function formatSignedDelta(value, unit) {
  const vv = n(value);
  if (!Number.isFinite(vv)) return "—";
  const sign = vv > 0 ? "+" : "";
  return `${sign}${vv.toFixed(1)} ${unit}`;
}
function deltaTone(value) {
  const vv = n(value);
  if (!Number.isFinite(vv) || vv === 0) return "neutral";
  return vv > 0 ? "positive" : "negative";
}
function meanSeriesInWindow(pairs, start, end) {
  const values = (Array.isArray(pairs) ? pairs : [])
    .filter((point) => {
      const timestamp = Number(point?.[0]);
      const value = n(point?.[1]);
      return (
        Number.isFinite(timestamp) &&
        Number.isFinite(value) &&
        (!Number.isFinite(start) || timestamp >= start) &&
        (!Number.isFinite(end) || timestamp <= end)
      );
    })
    .map((point) => n(point?.[1]));
  return values.length ? avgFinite(values) : null;
}
function estimateThermalPercentile({
  currentData,
  climatologyData,
  start,
  end,
  field = "temp",
}) {
  const observedPairs = Array.isArray(currentData?.[field]) ? currentData[field] : [];
  const keys = ["P10", "P25", "P75", "P90"];
  const climateMaps = keys.map((suffix) => new Map(
    (Array.isArray(climatologyData?.[`${field}${suffix}`])
      ? climatologyData[`${field}${suffix}`] : [])
      .map((point) => [Number(point?.[0]), n(point?.[1])])
      .filter(([timestamp, value]) => Number.isFinite(timestamp) && Number.isFinite(value))
  ));
  const aligned = observedPairs.map((point) => {
    const timestamp = Number(point?.[0]);
    const value = n(point?.[1]);
    if (!Number.isFinite(timestamp) || !Number.isFinite(value)) return null;
    if (Number.isFinite(start) && timestamp < start) return null;
    if (Number.isFinite(end) && timestamp > end) return null;
    const climates = climateMaps.map((map) => map.get(timestamp));
    if (!climates.every(Number.isFinite)) return null;
    return [value, ...climates];
  }).filter(Boolean);
  if (!aligned.length) return null;
  const observed = avgFinite(aligned.map((row) => row[0]));
  const [p10, p25, p75, p90] = [1, 2, 3, 4].map((index) =>
    avgFinite(aligned.map((row) => row[index]))
  );
  if (![observed, p10, p25, p75, p90].every(Number.isFinite)) return null;
  const anchors = [
    { percentile: 10, value: p10 },
    { percentile: 25, value: p25 },
    { percentile: 75, value: p75 },
    { percentile: 90, value: p90 },
  ];
  const interpolate = (lower, upper) => {
    const span = upper.value - lower.value;
    if (!Number.isFinite(span) || Math.abs(span) < 0.001) return (lower.percentile + upper.percentile) / 2;
    return lower.percentile + ((observed - lower.value) / span) * (upper.percentile - lower.percentile);
  };
  let percentile;
  if (observed <= p25) percentile = interpolate(anchors[0], anchors[1]);
  else if (observed <= p75) percentile = interpolate(anchors[1], anchors[2]);
  else percentile = interpolate(anchors[2], anchors[3]);
  return Math.max(0, Math.min(100, percentile));
}
function thermalPercentileLabel(percentile) {
  const value = n(percentile);
  if (!Number.isFinite(value)) return "";
  const rank = Math.max(0, Math.min(100, Math.round(value)));
  if (rank >= 91) return "Eccezionalmente caldo";
  if (rank >= 71) return "Molto sopra la norma";
  if (rank >= 56) return "Sopra la norma";
  if (rank >= 45) return "Nella norma";
  if (rank >= 30) return "Sotto la norma";
  if (rank >= 10) return "Molto sotto la norma";
  return "Eccezionalmente freddo";
}
function percentileLabelForParameter(groupKey, percentile) {
  const value = n(percentile);
  if (!Number.isFinite(value)) return "";
  const rank = Math.max(0, Math.min(100, Math.round(value)));
  if (groupKey === "temp") return thermalPercentileLabel(rank);
  if (rank >= 10 && rank <= 29) return "Molto sotto la norma";
  if (rank >= 30 && rank <= 44) return "Sotto la norma";
  if (rank >= 45 && rank <= 55) return "Nella norma";
  if (rank >= 56 && rank <= 70) return "Sopra la norma";
  if (rank >= 71 && rank <= 90) return "Molto sopra la norma";
  if (rank <= 9) {
    if (groupKey === "rain") return "Eccezionalmente secco";
    if (groupKey === "rh") return "Umidità eccezionalmente bassa";
    if (groupKey === "wind") return "Vento eccezionalmente debole";
    if (groupKey === "press") return "Pressione eccezionalmente bassa";
    return "Eccezionalmente sotto la norma";
  }
  if (groupKey === "rain") return "Eccezionalmente piovoso";
  if (groupKey === "rh") return "Umidità eccezionalmente alta";
  if (groupKey === "wind") return "Vento eccezionalmente forte";
  if (groupKey === "press") return "Pressione eccezionalmente alta";
  return "Eccezionalmente sopra la norma";
}
function symmetricAxisFromPairs(pairs) {
  const values = seriesValues(pairs).map((point) => Math.abs(point.value));
  const maxAbs = values.length ? Math.max(...values) : 0;
  if (!Number.isFinite(maxAbs) || maxAbs <= 0) {
    return { min: -1, max: 1, interval: 0.5 };
  }
  const interval = niceStep(maxAbs * 2, 6);
  const limit = Math.max(interval, Math.ceil(maxAbs / interval) * interval);
  return { min: -limit, max: limit, interval };
}
const intradayJsonCache = new Map();
async function fetchIntradayJson(
  dISO,
  forceRefresh = false,
  refreshToken = "",
) {
  if (!forceRefresh && intradayJsonCache.has(dISO)) {
    return intradayJsonCache.get(dISO);
  }
  const cacheBuster = forceRefresh
    ? `?v=${encodeURIComponent(String(refreshToken || Date.now()))}`
    : "";
  const request = fetch(
    `https://raw.githubusercontent.com/max-collinas1/climate-collinas1/main/public/data/intraday/${encodeURIComponent(dISO)}.json${cacheBuster}`,
    {
      cache: "no-store",
    },
  )
    .then(async (res) => {
      if (!res.ok) return null;
      const arr = await res.json();
      return Array.isArray(arr) ? arr : null;
    })
    .catch(() => null);
  if (!forceRefresh) intradayJsonCache.set(dISO, request);
  const result = await request;
  if (!result && !forceRefresh) {
    intradayJsonCache.delete(dISO);
  }
  return result;
}
function latestIntradayTimestamp(rows) {
  let latest = null;
  for (const row of Array.isArray(rows) ? rows : []) {
    const value = String(row?.t || "");
    const match = value.match(
      /^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})$/,
    );
    if (!match) continue;
    const timestamp = new Date(
      Number(match[1]),
      Number(match[2]) - 1,
      Number(match[3]),
      Number(match[4]),
      Number(match[5]),
      0,
      0,
    ).getTime();
    if (
      Number.isFinite(timestamp) &&
      (!Number.isFinite(latest) || timestamp > latest)
    ) {
      latest = timestamp;
    }
  }
  return Number.isFinite(latest) ? latest : null;
}
function rollingWindowDurationMs(mode) {
  if (mode === "week") return 7 * 24 * 60 * 60 * 1000;
  if (mode === "month") return 30 * 24 * 60 * 60 * 1000;
  return null;
}
async function loadIntradayPeriod({
  startISO,
  endISO,
  mode,
  availableDates,
  dailyRainByDate,
  refreshToken = "",
  forceRefreshEndDate = false,
}) {
  const datesSet = new Set(availableDates);
  const allPeriodDates = dateRangeISO(startISO, endISO);
  const datesToFetch = allPeriodDates.filter((iso) => datesSet.has(iso));
  const stepMinutes = mode === "month" ? 60 : 15;
  const timeline = makePeriodTimeline(startISO, endISO, stepMinutes);
  if (!timeline.length || !datesToFetch.length) {
    throw new Error("Non sono presenti dati intraday nel periodo selezionato.");
  }
  const buckets = new Map();
  for (const timestamp of timeline) {
    buckets.set(timestamp, {
      temp_sum: 0,
      temp_cnt: 0,
      rh_sum: 0,
      rh_cnt: 0,
      press_sum: 0,
      press_cnt: 0,
      wind_sum: 0,
      wind_cnt: 0,
      uv_sum: 0,
      uv_cnt: 0,
      solar_sum: 0,
      solar_cnt: 0,
      gust_max: -Infinity,
      rain_rate_max: -Infinity,
      dir_sin: 0,
      dir_cos: 0,
      dir_cnt: 0,
      observed: false,
    });
  }
  const dailyRainMap = new Map();
  let loadedDays = 0;
  let latestObservedTimestamp = null;
  const latestAvailableDate = availableDates[availableDates.length - 1];
  const futureToleranceMs = 5 * 60 * 1000;
  await Promise.all(
    datesToFetch.map(async (dISO) => {
      try {
        const shouldForceRefresh =
          dISO === latestAvailableDate ||
          (forceRefreshEndDate && dISO === endISO);
        const arr = await fetchIntradayJson(
          dISO,
          shouldForceRefresh,
          refreshToken,
        );
        if (!Array.isArray(arr)) return;
        loadedDays += 1;
        const bucketTotals = new Map();
        for (const r of arr) {
          const tt = r?.t ? String(r.t) : "";
          const match = tt.match(
            /^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})$/,
          );
          if (!match) continue;
          const y = Number(match[1]);
          const mo = Number(match[2]);
          const da = Number(match[3]);
          const hh = Number(match[4]);
          const mi = Number(match[5]);
          const recordDate = new Date(y, mo - 1, da, hh, mi, 0, 0);
          const recordTimestamp = recordDate.getTime();
          if (
            dISO === latestAvailableDate &&
            recordTimestamp > Date.now() + futureToleranceMs
          ) {
            continue;
          }
          const bucketDate = new Date(recordDate);
          if (mode === "day" || mode === "week") {
            bucketDate.setMinutes(Math.floor(mi / 15) * 15, 0, 0);
          } else if (stepMinutes > 60) {
            const minutesFromMidnight = hh * 60 + mi;
            const roundedMinutes =
              Math.floor(minutesFromMidnight / stepMinutes) * stepMinutes;
            bucketDate.setHours(0, 0, 0, 0);
            bucketDate.setMinutes(roundedMinutes, 0, 0);
          } else {
            bucketDate.setMinutes(0, 0, 0);
          }
          const bucketTimestamp = bucketDate.getTime();
          const bucket = buckets.get(bucketTimestamp);
          if (!bucket) continue;
          bucket.observed = true;
          if (
            !Number.isFinite(latestObservedTimestamp) ||
            bucketTimestamp > latestObservedTimestamp
          ) {
            latestObservedTimestamp = bucketTimestamp;
          }
          const addMean = (keyBase, value) => {
            const vv = n(value);
            if (!Number.isFinite(vv)) return;
            bucket[`${keyBase}_sum`] += vv;
            bucket[`${keyBase}_cnt`] += 1;
          };
          addMean("temp", r?.temp_c);
          addMean("rh", r?.rh_pct);
          addMean("press", r?.press_hpa);
          addMean("wind", r?.wind_kmh);
          addMean("uv", r?.uv);
          addMean("solar", r?.solar_wm2);
          const gust = n(r?.gust_kmh);
          if (Number.isFinite(gust)) {
            bucket.gust_max = Math.max(bucket.gust_max, gust);
          }
          const rate = n(r?.rain_rate_mmph);
          if (Number.isFinite(rate)) {
            bucket.rain_rate_max = Math.max(bucket.rain_rate_max, rate);
          }
          const rain = n(r?.rain_15m_mm);
          if (Number.isFinite(rain)) {
            bucketTotals.set(
              bucketTimestamp,
              (bucketTotals.get(bucketTimestamp) || 0) + rain,
            );
          }
          const direction = n(r?.wind_dir_deg);
          if (Number.isFinite(direction)) {
            const radians = (direction * Math.PI) / 180;
            bucket.dir_cos += Math.cos(radians);
            bucket.dir_sin += Math.sin(radians);
            bucket.dir_cnt += 1;
          }
        }
        dailyRainMap.set(dISO, bucketTotals);
      } catch {
      }
    }),
  );
  if (!loadedDays) {
    throw new Error("Non è stato possibile leggere i dati intraday del periodo.");
  }
  const adjustedRain = new Map();
  for (const dISO of datesToFetch) {
    const bucketTotals = dailyRainMap.get(dISO) || new Map();
    const rawTotal = Array.from(bucketTotals.values()).reduce(
      (acc, value) => acc + value,
      0,
    );
    const dailyValue = n(dailyRainByDate?.[dISO]);
    const isLatestDay = dISO === latestAvailableDate;
    const staleZero = isLatestDay && dailyValue === 0 && rawTotal > 0;
    const targetTotal =
      Number.isFinite(dailyValue) && !staleZero ? dailyValue : rawTotal;
    if (rawTotal > 0) {
      const ratio = targetTotal / rawTotal;
      for (const [timestamp, value] of bucketTotals.entries()) {
        adjustedRain.set(timestamp, value * ratio);
      }
    }
  }
  const mean = (sumValue, countValue) =>
    countValue > 0 ? sumValue / countValue : null;
  const temp = [];
  const rh = [];
  const press = [];
  const wind = [];
  const gust = [];
  const dirMean = [];
  const rainH = [];
  const rainRate = [];
  const rainCum = [];
  const uv = [];
  const solar = [];
  let cumulativeRain = 0;
  for (const timestamp of timeline) {
    const bucket = buckets.get(timestamp);
    const observed = Boolean(bucket?.observed);
    const tempValue = mean(bucket.temp_sum, bucket.temp_cnt);
    const rhValue = mean(bucket.rh_sum, bucket.rh_cnt);
    const pressValue = mean(bucket.press_sum, bucket.press_cnt);
    const windValue = mean(bucket.wind_sum, bucket.wind_cnt);
    const uvValue = mean(bucket.uv_sum, bucket.uv_cnt);
    const solarValue = mean(bucket.solar_sum, bucket.solar_cnt);
    const gustValue = Number.isFinite(bucket.gust_max)
      ? bucket.gust_max
      : null;
    let directionValue = null;
    if (bucket.dir_cnt > 0) {
      const radians = Math.atan2(
        bucket.dir_sin / bucket.dir_cnt,
        bucket.dir_cos / bucket.dir_cnt,
      );
      directionValue = (radians * 180) / Math.PI;
      if (directionValue < 0) directionValue += 360;
    }
    const rainValue = Number(adjustedRain.get(timestamp) || 0);
    if (observed) cumulativeRain += rainValue;
    temp.push([timestamp, tempValue === null ? null : round1(tempValue)]);
    rh.push([timestamp, rhValue === null ? null : round1(rhValue)]);
    press.push([timestamp, pressValue === null ? null : round1(pressValue)]);
    wind.push([timestamp, windValue === null ? null : round1(windValue)]);
    gust.push([timestamp, gustValue === null ? null : round1(gustValue)]);
    dirMean.push([
      timestamp,
      directionValue === null ? null : round1(directionValue),
    ]);
    rainH.push([timestamp, observed ? round1(rainValue) : null]);
    rainRate.push([
      timestamp,
      observed && Number.isFinite(bucket.rain_rate_max)
        ? round1(bucket.rain_rate_max)
        : null,
    ]);
    rainCum.push([timestamp, observed ? round1(cumulativeRain) : null]);
    uv.push([timestamp, uvValue === null ? null : round1(uvValue)]);
    solar.push([timestamp, solarValue === null ? null : round1(solarValue)]);
  }
  const durationMs = rollingWindowDurationMs(mode);
  const exactEndTimestamp = Number.isFinite(latestObservedTimestamp)
    ? latestObservedTimestamp
    : null;
  const exactStartTimestamp =
    Number.isFinite(durationMs) && Number.isFinite(exactEndTimestamp)
      ? exactEndTimestamp - durationMs
      : null;
  const trimPairs = (pairs) => {
    if (!Number.isFinite(exactStartTimestamp) || !Number.isFinite(exactEndTimestamp)) {
      return pairs;
    }
    return pairs.filter((point) => {
      const timestamp = Number(point?.[0]);
      return (
        Number.isFinite(timestamp) &&
        timestamp >= exactStartTimestamp &&
        timestamp <= exactEndTimestamp
      );
    });
  };
  const trimmedRainH = trimPairs(rainH);
  let rollingRainTotal = 0;
  const trimmedRainCum = trimmedRainH.map((point) => {
    const timestamp = Number(point?.[0]);
    const value = n(point?.[1]);
    if (Number.isFinite(value)) rollingRainTotal += value;
    return [
      timestamp,
      Number.isFinite(value) ? round1(rollingRainTotal) : null,
    ];
  });
  return {
    temp: trimPairs(temp),
    rh: trimPairs(rh),
    press: trimPairs(press),
    wind: trimPairs(wind),
    gust: trimPairs(gust),
    dirMean: trimPairs(dirMean),
    rainH: trimmedRainH,
    rainRate: trimPairs(rainRate),
    rainCum: trimmedRainCum,
    rainTotal: round1(rollingRainTotal),
    uv: trimPairs(uv),
    solar: trimPairs(solar),
    loadedDays,
    requestedDays: datesToFetch.length,
    latestTimestamp: exactEndTimestamp,
    windowStartTimestamp: exactStartTimestamp,
  };
}
// -----------------------------------------------------------------------------
// Climatologia pluviometrica 1991–2020 di Collinas.
//
// Per il grafico "Oggi" NON viene mostrato alcun riferimento climatologico,
// perché la ricostruzione storica è giornaliera e non intragiornaliera.
//
// Per "Ultimi 7 giorni" e "Ultimi 30 giorni" vengono invece costruite,
// usando i 30 anni giornalieri ricostruiti:
//   - media climatologica cumulata;
//   - fascia centrale 50% (P25–P75);
//   - fascia centrale 80% (P10–P90).
//
// Il file atteso è:
// /public/climatologia/precipitazioni/daily-history.json
// -----------------------------------------------------------------------------
let precipitationHistoryCache = null;
let precipitationHistoryPromise = null;
async function loadFixedPrecipitationHistory() {
  if (precipitationHistoryCache) {
    return precipitationHistoryCache;
  }
  if (precipitationHistoryPromise) {
    return precipitationHistoryPromise;
  }
  precipitationHistoryPromise = fetch(
    "/climatologia/precipitazioni/daily-history.json",
    { cache: "force-cache" },
  )
    .then(async (response) => {
      if (!response.ok) {
        throw new Error(
          "Serie pluviometrica climatica 1991–2020 non disponibile sul sito.",
        );
      }
      const payload = await response.json();
      const years = payload?.years;
      if (!years || typeof years !== "object" || Array.isArray(years)) {
        throw new Error(
          "Formato non valido della serie pluviometrica climatica.",
        );
      }
      precipitationHistoryCache = payload;
      return payload;
    })
    .finally(() => {
      precipitationHistoryPromise = null;
    });
  return precipitationHistoryPromise;
}
function historicalPrecipitationValue(
  years,
  syntheticYear,
  monthDay,
) {
  const yearData = years?.[String(syntheticYear)];
  if (!yearData) return null;
  const direct = n(yearData?.[monthDay]);
  if (Number.isFinite(direct)) return direct;
  // Gestione del 29 febbraio quando il corrispondente anno storico
  // non è bisestile: media semplice tra 28/02 e 01/03.
  if (monthDay === "02-29") {
    const feb28 = n(yearData?.["02-28"]);
    const mar01 = n(yearData?.["03-01"]);
    if (Number.isFinite(feb28) && Number.isFinite(mar01)) {
      return (feb28 + mar01) / 2;
    }
  }
  return null;
}
function historicalPrecipitationBetween({
  years,
  baseYear,
  actualPeriodStart,
  startTimestamp,
  endTimestamp,
}) {
  let cursor = Number(startTimestamp);
  const end = Number(endTimestamp);
  const periodStart = new Date(Number(actualPeriodStart));
  if (
    !Number.isFinite(cursor) ||
    !Number.isFinite(end) ||
    !Number.isFinite(periodStart.getTime()) ||
    end <= cursor
  ) {
    return null;
  }
  let total = 0;
  let safety = 0;
  while (cursor < end && safety < 64) {
    const d = new Date(cursor);
    const dayStart = new Date(
      d.getFullYear(),
      d.getMonth(),
      d.getDate(),
      0,
      0,
      0,
      0,
    );
    const nextDay = new Date(
      d.getFullYear(),
      d.getMonth(),
      d.getDate() + 1,
      0,
      0,
      0,
      0,
    );
    const segmentEnd = Math.min(end, nextDay.getTime());
    const dayDuration = nextDay.getTime() - dayStart.getTime();
    const yearOffset =
      d.getFullYear() - periodStart.getFullYear();
    const syntheticYear =
      Number(baseYear) + yearOffset;
    const monthDay =
      `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
    const dailyRain = historicalPrecipitationValue(
      years,
      syntheticYear,
      monthDay,
    );
    if (!Number.isFinite(dailyRain) || dayDuration <= 0) {
      return null;
    }
    // La ricostruzione storica è giornaliera.
    // Per il SOLO disegno della cumulata il totale del giorno viene
    // distribuito linearmente nelle 24 ore: così la curva è progressiva
    // e non presenta scalini artificiali.
    const fraction = Math.max(
      0,
      Math.min(
        1,
        (segmentEnd - cursor) / dayDuration,
      ),
    );
    total += dailyRain * fraction;
    cursor = segmentEnd;
    safety += 1;
  }
  return total;
}
function makePrecipitationPeriodClimatology({
  historyPayload,
  currentPairs,
  mode,
}) {
  if (!["week", "month"].includes(mode)) return null;
  const years = historyPayload?.years;
  if (!years || typeof years !== "object") return null;
  const points = (Array.isArray(currentPairs) ? currentPairs : [])
    .map((point) => [Number(point?.[0]), n(point?.[1])])
    .filter((point) => Number.isFinite(point[0]))
    .sort((a, b) => a[0] - b[0]);
  if (points.length < 2) return null;
  const actualPeriodStart = points[0][0];
  const baseYears = Object.keys(years)
    .map((year) => Number(year))
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  if (!baseYears.length) return null;
  const trajectories = [];
  for (const baseYear of baseYears) {
    const series = [];
    let cumulative = 0;
    let valid = true;
    let previousTimestamp = points[0][0];
    series.push([previousTimestamp, 0]);
    for (let i = 1; i < points.length; i += 1) {
      const timestamp = points[i][0];
      const increment = historicalPrecipitationBetween({
        years,
        baseYear,
        actualPeriodStart,
        startTimestamp: previousTimestamp,
        endTimestamp: timestamp,
      });
      if (!Number.isFinite(increment)) {
        valid = false;
        break;
      }
      cumulative += increment;
      series.push([timestamp, cumulative]);
      previousTimestamp = timestamp;
    }
    if (valid && series.length === points.length) {
      trajectories.push(series);
    }
  }
  if (!trajectories.length) return null;
  const mean = [];
  const p10 = [];
  const p20 = [];
  const p70 = [];
  const p90 = [];
  for (let i = 0; i < points.length; i += 1) {
    const timestamp = points[i][0];
    const values = trajectories
      .map((series) => n(series?.[i]?.[1]))
      .filter(Number.isFinite);
    if (!values.length) {
      mean.push([timestamp, null]);
      p10.push([timestamp, null]);
      p20.push([timestamp, null]);
      p70.push([timestamp, null]);
      p90.push([timestamp, null]);
      continue;
    }
    mean.push([
      timestamp,
      round1(avgFinite(values)),
    ]);
    p10.push([
      timestamp,
      round1(percentileFinite(values, 0.10)),
    ]);
    p20.push([
      timestamp,
      round1(percentileFinite(values, 0.20)),
    ]);
    p70.push([
      timestamp,
      round1(percentileFinite(values, 0.70)),
    ]);
    p90.push([
      timestamp,
      round1(percentileFinite(values, 0.90)),
    ]);
  }
  const finalTotals = trajectories
    .map((series) =>
      n(series?.[series.length - 1]?.[1]),
    )
    .filter(Number.isFinite);
  return {
    rainCum: mean,
    rainCumP10: p10,
    rainCumP20: p20,
    rainCumP70: p70,
    rainCumP90: p90,
    finalTotals,
    periodCount: trajectories.length,
    years: baseYears,
    referencePeriod:
      String(historyPayload?.referencePeriod || "1991-2020"),
    source: "fixed-precipitation-history",
  };
}
const FIXED_CLIMATOLOGY_CONFIG = {
  temp: {
    folder: "temperatura",
    field: "temp",
    label: "termica",
    source: "fixed-temperature-climatology",
  },
  rh: {
    folder: "umidita",
    field: "rh",
    label: "dell’umidità",
    source: "fixed-humidity-climatology",
  },
  wind: {
    folder: "vento",
    field: "wind",
    label: "del vento",
    source: "fixed-wind-climatology",
  },
  press: {
    folder: "pressione",
    field: "press",
    label: "della pressione",
    source: "fixed-pressure-climatology",
  },
};
async function loadFixedScalarClimatologyPeriod(groupKey, currentPairs) {
  const config = FIXED_CLIMATOLOGY_CONFIG[groupKey];
  const points = Array.isArray(currentPairs) ? currentPairs : [];
  if (!config) {
    throw new Error("Parametro climatologico non supportato.");
  }
  if (!points.length) {
    throw new Error(
      `Nessun dato disponibile per il confronto con la climatologia ${config.label}.`,
    );
  }
  const response = await fetch(
    `/climatologia/${config.folder}/intraday-climatology.json`,
    { cache: "force-cache" },
  );
  if (!response.ok) {
    throw new Error(
      `Climatologia ${config.label} 1991–2020 non disponibile sul sito.`,
    );
  }
  const payload = await response.json();
  const valueAt = (timestamp, key) => {
    const d = new Date(Number(timestamp));
    if (!Number.isFinite(d.getTime())) return null;
    const mmdd = `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
    const slot = d.getHours() * 4 + Math.floor(d.getMinutes() / 15);
    const values = payload?.[mmdd]?.[key];
    const value = n(Array.isArray(values) ? values[slot] : null);
    return Number.isFinite(value) ? value : null;
  };
  const toPairs = (key) =>
    points.map((point) => {
      const timestamp = Number(point?.[0]);
      return [timestamp, valueAt(timestamp, key)];
    });
  return {
    [config.field]: toPairs("n"),
    [`${config.field}P10`]: toPairs("p10"),
    [`${config.field}P25`]: toPairs("p25"),
    [`${config.field}P75`]: toPairs("p75"),
    [`${config.field}P90`]: toPairs("p90"),
    sampleCounts: {
      [config.field]: points.map((point) => [Number(point?.[0]), 30]),
    },
    periodCount: 30,
    years: ["1991–2020"],
    referencePeriod: "1991-2020",
    source: config.source,
  };
}
function fixedClimateSeries(climatologyData, field) {
  const read = (suffix = "") => {
    const values = climatologyData?.[`${field}${suffix}`];
    return Array.isArray(values) ? values : [];
  };
  const mean = read();
  const p10 = read("P10");
  const p25 = read("P25");
  const p75 = read("P75");
  const p90 = read("P90");
  const hasFinite = (pairs) =>
    pairs.some((point) => Number.isFinite(n(point?.[1])));
  const bandDelta = (lowerPairs, upperPairs) =>
    lowerPairs.map((point, index) => {
      const timestamp = Number(point?.[0]);
      const lower = n(point?.[1]);
      const upper = n(upperPairs?.[index]?.[1]);
      if (
        !Number.isFinite(timestamp) ||
        !Number.isFinite(lower) ||
        !Number.isFinite(upper)
      ) {
        return [timestamp, null];
      }
      return [timestamp, Math.max(0, upper - lower)];
    });
  const meanAvailable = hasFinite(mean);
  const band50Available = hasFinite(p25) && hasFinite(p75);
  const band80Available = hasFinite(p10) && hasFinite(p90);
  return {
    mean,
    p10,
    p25,
    p75,
    p90,
    meanAvailable,
    band50Available,
    band80Available,
    band50Delta: band50Available ? bandDelta(p25, p75) : [],
    band80Delta: band80Available ? bandDelta(p10, p90) : [],
  };
}
function fixedClimateBandSeries({
  climate,
  stackPrefix,
  yAxisIndex = 0,
  band50Label = "Fascia 50%",
  band80Label = "Fascia 80%",
}) {
  const series = [];
  if (climate.band80Available) {
    series.push(
      {
        name: `__${stackPrefix}-p10-base`,
        type: "line",
        data: trimTrailingNullPoints(climate.p10),
        yAxisIndex,
        stack: `${stackPrefix}-band-80`,
        showSymbol: false,
        connectNulls: false,
        smooth: false,
        silent: true,
        tooltip: { show: false },
        lineStyle: { width: 0, opacity: 0 },
        areaStyle: { opacity: 0 },
        itemStyle: { opacity: 0 },
        emphasis: { disabled: true },
        z: 0,
      },
      {
        name: band80Label,
        type: "line",
        data: trimTrailingNullPoints(climate.band80Delta),
        yAxisIndex,
        stack: `${stackPrefix}-band-80`,
        showSymbol: false,
        connectNulls: false,
        smooth: false,
        silent: true,
        tooltip: { show: false },
        lineStyle: { width: 0, opacity: 0 },
        areaStyle: {
          color: "rgba(148, 163, 184, 0.16)",
          opacity: 1,
        },
        itemStyle: { color: "rgba(148, 163, 184, 0.20)" },
        emphasis: { disabled: true },
        z: 0,
      },
    );
  }
  if (climate.band50Available) {
    series.push(
      {
        name: `__${stackPrefix}-p25-base`,
        type: "line",
        data: trimTrailingNullPoints(climate.p25),
        yAxisIndex,
        stack: `${stackPrefix}-band-50`,
        showSymbol: false,
        connectNulls: false,
        smooth: false,
        silent: true,
        tooltip: { show: false },
        lineStyle: { width: 0, opacity: 0 },
        areaStyle: { opacity: 0 },
        itemStyle: { opacity: 0 },
        emphasis: { disabled: true },
        z: 1,
      },
      {
        name: band50Label,
        type: "line",
        data: trimTrailingNullPoints(climate.band50Delta),
        yAxisIndex,
        stack: `${stackPrefix}-band-50`,
        showSymbol: false,
        connectNulls: false,
        smooth: false,
        silent: true,
        tooltip: { show: false },
        lineStyle: { width: 0, opacity: 0 },
        areaStyle: {
          color: "rgba(71, 85, 105, 0.24)",
          opacity: 1,
        },
        itemStyle: { color: "rgba(71, 85, 105, 0.30)" },
        emphasis: { disabled: true },
        z: 1,
      },
    );
  }
  return series;
}
function SummaryParameterIcon({ type }) {
  if (type === "temperature") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M10 14.6V5a2 2 0 1 1 4 0v9.6a4.5 4.5 0 1 1-4 0Z" />
        <path d="M12 8v8" />
      </svg>
    );
  }
  if (type === "humidity") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 3.2S6.7 9.1 6.7 14a5.3 5.3 0 0 0 10.6 0C17.3 9.1 12 3.2 12 3.2Z" />
      </svg>
    );
  }
  if (type === "rain") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M7.2 15.2h9.3a3.5 3.5 0 0 0 .3-7A5 5 0 0 0 7.3 7a4.1 4.1 0 0 0-.1 8.2Z" />
        <path d="m8.5 18-1 2M12.5 18l-1 2M16.5 18l-1 2" />
      </svg>
    );
  }
  if (type === "wind") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M3 8h10.5a2.5 2.5 0 1 0-2.3-3.4" />
        <path d="M3 12h15a2.5 2.5 0 1 1-2.3 3.4" />
        <path d="M3 16h7" />
      </svg>
    );
  }
  if (type === "pressure") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M5 17a7 7 0 1 1 14 0" />
        <path d="m12 12 4-3" />
        <path d="M7 18h10" />
      </svg>
    );
  }
  if (type === "uv") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="7" />
        <path d="M9 10v4M12 10v4l2-4v4" />
      </svg>
    );
  }
  if (type === "solar") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="5" />
      <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4" />
      <path d="M9.2 12.2h5.6" />
    </svg>
  );
}
function PeriodSummary({ data, mode, selectedGroup, onSelect }) {
  const groupForKey = { temperature: "temp", humidity: "rh", rain: "rain", wind: "wind", pressure: "press", solar: "solar", uv: "uv" };
  const activeKey = { temp: "temperature", rh: "humidity", rain: "rain", wind: "wind", press: "pressure", solar: "solar", uv: "uv" }[selectedGroup] || "temperature";
  const items = useMemo(() => {
    if (!data) return [];
    const tempStats = seriesStats(data.temp);
    const rhStats = seriesStats(data.rh);
    const rainStats = seriesStats(data.rainRate);
    const windStats = seriesStats(data.wind);
    const gustStats = seriesStats(data.gust);
    const pressStats = seriesStats(data.press);
    const solarStats = seriesStats(data.solar);
    const uvStats = seriesStats(data.uv);
    const metric = (label, value, detail = "") => ({
      label,
      value,
      detail,
    });
    return [
      {
        key: "temperature",
        label: "Temperatura",
        mainLabel: "Media",
        value: `${fmt(tempStats.mean, 1)} °C`,
        metrics: [
          metric(
            "Min",
            `${fmt(tempStats.min, 1)} °C`,
            formatSummaryTimestamp(tempStats.minTimestamp, mode),
          ),
          metric(
            "Max",
            `${fmt(tempStats.max, 1)} °C`,
            formatSummaryTimestamp(tempStats.maxTimestamp, mode),
          ),
        ],
      },
      {
        key: "humidity",
        label: "Umidità",
        mainLabel: "Media",
        value: `${fmt(rhStats.mean, 1)} %`,
        metrics: [
          metric("Min", `${fmt(rhStats.min, 1)} %`, formatSummaryTimestamp(rhStats.minTimestamp, mode)),
          metric("Max", `${fmt(rhStats.max, 1)} %`, formatSummaryTimestamp(rhStats.maxTimestamp, mode)),
        ],
      },
      {
        key: "rain",
        label: "Precipitazioni",
        mainLabel: "Totale",
        value: `${fmt(data.rainTotal, 1)} mm`,
        metrics: [
          metric(
            "Rateo max",
            `${fmt(rainStats.max, 1)} mm/h`,
            formatSummaryTimestamp(rainStats.maxTimestamp, mode),
          ),
        ],
      },
      {
        key: "wind",
        label: "Vento",
        mainLabel: "Media",
        value: `${fmt(windStats.mean, 1)} km/h`,
        metrics: [
          metric(
            "Max",
            `${fmt(windStats.max, 1)} km/h`,
            formatSummaryTimestamp(windStats.maxTimestamp, mode),
          ),
          metric(
            "Raffica",
            `${fmt(gustStats.max, 1)} km/h`,
            formatSummaryTimestamp(gustStats.maxTimestamp, mode),
          ),
        ],
      },
      {
        key: "pressure",
        label: "Pressione",
        mainLabel: "Media",
        value: `${fmt(pressStats.mean, 1)} hPa`,
        metrics: [
          metric("Min", `${fmt(pressStats.min, 1)} hPa`, formatSummaryTimestamp(pressStats.minTimestamp, mode)),
          metric("Max", `${fmt(pressStats.max, 1)} hPa`, formatSummaryTimestamp(pressStats.maxTimestamp, mode)),
        ],
      },
      {
        key: "solar",
        label: "Rad. solare",
        mainLabel: "Media",
        value: `${fmt(solarStats.mean, 0)} W/m²`,
        metrics: [
          metric(
            "Max",
            `${fmt(solarStats.max, 0)} W/m²`,
            formatSummaryTimestamp(solarStats.maxTimestamp, mode),
          ),
        ],
      },
      {
        key: "uv",
        label: "Indice UV",
        mainLabel: "Media",
        value: fmt(uvStats.mean, 1),
        metrics: [
          metric(
            "Max",
            fmt(uvStats.max, 1),
            formatSummaryTimestamp(uvStats.maxTimestamp, mode),
          ),
        ],
      },
    ];
  }, [data, mode]);
  if (!items.length) return null;
  return (
    <section className="summarySection" aria-label="Riepilogo del periodo">
      <div className="summaryGrid">
        {items.map((item) => (
          <button type="button" className={`summaryCell ${item.key}${item.key === activeKey ? " activeSummary" : ""}`} key={item.key} aria-pressed={item.key === activeKey} aria-label={`Mostra il grafico: ${item.label}`} onClick={() => onSelect?.(groupForKey[item.key])}>
            <span className="summaryCore">
              <span className="summaryLabel"><span className="summaryIcon"><SummaryParameterIcon type={item.key} /></span><span>{item.label}<small>{item.mainLabel}</small></span></span>
              <span className="summaryValueRow"><strong>{item.value}</strong></span>
            </span>
            {item.description ? <span className="summaryDescription">{item.description}</span> : null}
            {item.metrics.length > 0 && (
              <span className={`summaryMetrics ${item.metrics.length === 1 ? "oneMetric" : ""}`}>
                {item.metrics.map((entry) => (
                  <span className="summaryMetric" key={`${item.key}-${entry.label}`}><span>{entry.label}</span><b>{entry.value}</b>{entry.detail ? <small>{entry.detail}</small> : null}</span>
                ))}
              </span>
            )}
          </button>
        ))}
      </div>
      <style jsx>{`
        .summarySection { padding: 12px 0 11px; background: transparent; }
        .summaryGrid { display: grid; grid-template-columns: repeat(7,minmax(0,1fr)); gap: 7px; }
        .summaryCell { --accent: #52718d; --tint: #e7eef5; min-width: 0; display: flex; flex-direction: column; gap: 8px; padding: 10px 9px; border: 1px solid #e4ebf1; border-radius: 12px; background: #f6f8fb; color: #193047; text-align: left; font: inherit; cursor: pointer; transition: background .15s, border-color .15s; }
        .summaryCell:hover { background: #eaf1f5; }
        .summaryCell.activeSummary { background: linear-gradient(140deg,#16344f,#23576e); color: #fff; border-color: #254f66; box-shadow: 0 4px 12px rgba(27,65,91,.16); }
        .summaryCell:focus-visible { outline: 2px solid #147d89; outline-offset: 2px; }
        .summaryCell.temperature { --accent: #ac573a; --tint: #fbe4d9; }
        .summaryCell.humidity { --accent: #137e83; --tint: #d9efed; }
        .summaryCell.rain { --accent: #286da9; --tint: #dbeafa; }
        .summaryCell.wind { --accent: #7058a2; --tint: #e8e2f5; }
        .summaryCell.pressure { --accent: #3e6e9a; --tint: #dce8f4; }
        .summaryCell.solar { --accent: #92610b; --tint: #fff0cf; }
        .summaryCell.uv { --accent: #7455a0; --tint: #ede3f7; }
        .summaryCore { min-width: 0; display: grid; gap: 6px; width: 100%; }
        .summaryLabel { min-height: 27px; display: flex; align-items: center; gap: 5px; min-width: 0; color: #314b61; font-size: 11px; font-weight: 650; line-height: 1.1; }
        .summaryLabel small { display: block; font-size: 9px; font-weight: 450; color: #5c7184; margin-top: 3px; }
        .summaryIcon { display: inline-flex; align-items: center; justify-content: center; color: var(--accent); background: var(--tint); flex: 0 0 25px; width: 25px; height: 25px; border-radius: 8px; }
        .summaryIcon :global(svg) { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
        .summaryValueRow { min-width: 0; display: grid; font-variant-numeric: tabular-nums; }
        .summaryValueRow strong { color: #152e45; font-size: clamp(17px,1.55vw,21px); font-weight: 730; line-height: 1.12; letter-spacing: -.045em; }
        .summaryMetrics { width: 100%; margin-top: auto; display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 4px; padding-top: 7px; border-top: 1px solid #dce4ec; }
        .summaryMetrics.oneMetric { grid-template-columns: 1fr; }
        .summaryMetric { min-width: 0; display: grid; align-content: start; gap: 3px; font-variant-numeric: tabular-nums; }
        .summaryMetric span { color: #536a80; font-size: 10px; line-height: 1.1; }
        .summaryMetric b { color: var(--accent); font-size: 11px; font-weight: 700; line-height: 1.16; overflow-wrap: anywhere; }
        .summaryMetric small { color: #63778a; font-size: 10px; line-height: 1.15; overflow-wrap: anywhere; }
        .summaryCell.activeSummary .summaryLabel, .summaryCell.activeSummary .summaryValueRow strong, .summaryCell.activeSummary .summaryMetric b { color: #fff; }
        .summaryCell.activeSummary .summaryLabel small, .summaryCell.activeSummary .summaryMetric small, .summaryCell.activeSummary .summaryMetric span { color: #c6dce9; }
        .summaryCell.activeSummary .summaryMetrics { border-color: rgba(215,237,251,.23); }
        .summaryDescription { color: #63778a; font-size: 11px; }
        @media (max-width: 1150px) { .summaryGrid { grid-template-columns: repeat(7,minmax(143px,1fr)); overflow-x: auto; padding: 2px 1px 5px; scrollbar-width: thin; scroll-snap-type: x proximity; } .summaryCell { scroll-snap-align: start; } }
        @media (max-width: 720px) { .summarySection { padding: 9px 0 8px; } .summaryGrid { grid-template-columns: repeat(7,minmax(142px,1fr)); gap: 5px; } .summaryCell { padding: 8px; } }
      `}</style>
    </section>
  );
}
function ResponsivePeriodEChart({ option, height, chartKey }) {
  const chartRef = useRef(null);
  const shellRef = useRef(null);
  useEffect(() => {
    let frame = null;
    const timers = [];
    const resizeChart = () => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const shell = shellRef.current;
        const chart = chartRef.current?.getEchartsInstance?.();
        if (!shell || !chart) return;
        const width = Math.floor(shell.getBoundingClientRect().width);
        if (!Number.isFinite(width) || width <= 0) return;
        chart.resize({
          width,
          height,
          silent: true,
        });
      });
    };
    resizeChart();
    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(resizeChart);
      if (shellRef.current) observer.observe(shellRef.current);
      timers.push(
        window.setTimeout(resizeChart, 60),
        window.setTimeout(resizeChart, 220),
        window.setTimeout(resizeChart, 600),
      );
      window.addEventListener("resize", resizeChart, { passive: true });
      window.addEventListener("orientationchange", resizeChart, { passive: true });
      return () => {
        observer.disconnect();
        timers.forEach((timer) => window.clearTimeout(timer));
        window.removeEventListener("resize", resizeChart);
        window.removeEventListener("orientationchange", resizeChart);
        if (frame !== null) cancelAnimationFrame(frame);
      };
    }
    timers.push(
      window.setTimeout(resizeChart, 60),
      window.setTimeout(resizeChart, 220),
      window.setTimeout(resizeChart, 600),
    );
    window.addEventListener("resize", resizeChart, { passive: true });
    window.addEventListener("orientationchange", resizeChart, { passive: true });
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      window.removeEventListener("resize", resizeChart);
      window.removeEventListener("orientationchange", resizeChart);
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [chartKey, height, option]);
  return (
    <div
      ref={shellRef}
      className="responsiveEChartShell"
      style={{ width: "100%", minWidth: 0, overflow: "hidden" }}
    >
      <ReactECharts
        key={chartKey}
        ref={chartRef}
        option={option}
        style={{
          height,
          width: "100%",
          minWidth: 0,
          maxWidth: "100%",
        }}
        notMerge={true}
        lazyUpdate={true}
      />
    </div>
  );
}
function ClimatologyChart({
  mode,
  groupKey,
  currentData,
  climatologyData,
  currentBounds,
  loading,
  error,
  isMobile,
  isVeryNarrow,
  chartHeight,
}) {
  const meta = useMemo(() => deltaMetaForGroup(groupKey), [groupKey]);
  const prepared = useMemo(
    () =>
      makePeriodAnomalySeries({
        currentData,
        climatologyData,
        currentBounds,
        mode,
        field: meta.field,
      }),
    [
      climatologyData,
      currentBounds,
      currentData,
      meta.field,
      mode,
    ],
  );
  const plotAnomalySeries = prepared.series;
  const chartReferenceStart = prepared.start;
  const chartReferenceEnd = prepared.end;
  const validAnomalyCount = useMemo(
    () => seriesValues(plotAnomalySeries).length,
    [plotAnomalySeries],
  );
  const splitSeries = useMemo(
    () => splitDeltaSeriesBySign(plotAnomalySeries),
    [plotAnomalySeries],
  );
  const anomalyTitle =
    mode === "week"
      ? "Anomalia ultimi 7 giorni"
      : mode === "month"
        ? "Anomalia ultimi 30 giorni"
        : "Anomalia giornaliera";
  const chartDateReference = formatChartDateReference(
    mode,
    chartReferenceStart,
    chartReferenceEnd,
    currentBounds?.endISO,
  );
  const option = useMemo(() => {
    if (!validAnomalyCount) return null;
    const axis = symmetricAxisFromPairs(plotAnomalySeries);
    const dayBoundaryMarkLine = makeDailyBoundaryMarkLine(
      mode,
      chartReferenceStart,
      chartReferenceEnd,
    );
    const boundaryData = Array.isArray(dayBoundaryMarkLine?.data)
      ? dayBoundaryMarkLine.data
      : [];
    return {
      animation: true,
      animationDuration: 250,
      animationDurationUpdate: 250,
      title: {
        text: anomalyTitle,
        subtext: mode === "day" ? "" : chartDateReference,
        left: "center",
        top: isMobile ? 5 : 10,
        itemGap: isMobile ? 3 : 4,
        textStyle: {
          fontSize: isVeryNarrow ? 12.5 : isMobile ? 13.5 : 18,
          fontWeight: 800,
          lineHeight: isMobile ? 20 : 22,
          color: "#0f172a",
        },
        subtextStyle: {
          fontSize: isMobile ? 8 : 10,
          fontWeight: 650,
          color: "#64748b",
        },
      },
      toolbox: makeChartToolbox({
        filename: `meteo-collinas-anomalia-${mode}-${groupKey}`,
        isMobile,
      }),
      dataZoom: makePeriodDataZoom(),
      grid: isMobile
        ? {
            left: isVeryNarrow ? 41 : 45,
            right: 11,
            top: 62,
            bottom: 62,
            containLabel: false,
            show: true,
            borderWidth: 0,
            backgroundColor: "rgba(248, 250, 252, 0.52)",
          }
        : {
            left: 68,
            right: 30,
            top: 80,
            bottom: ["temp", "rh", "wind"].includes(groupKey) ? 88 : 82,
            show: true,
            borderWidth: 0,
            backgroundColor: "rgba(248, 250, 252, 0.52)",
          },
      tooltip: {
        trigger: "axis",
        triggerOn: "mousemove|click",
        confine: true,
        backgroundColor: "rgba(255, 255, 255, 0.98)",
        borderColor: "#dbe3ec",
        borderWidth: 1,
        padding: [9, 11],
        extraCssText:
          "border-radius:10px;box-shadow:0 10px 28px rgba(15,23,42,.12);",
        textStyle: {
          color: "#0f172a",
          fontSize: 11,
          fontWeight: 650,
        },
        axisPointer: {
          type: "line",
          snap: true,
          label: { show: false },
          lineStyle: {
            type: "dashed",
            width: 1.2,
            color: "rgba(100, 116, 139, 0.55)",
          },
        },
        formatter: (params) => {
          const axisTimestamp = Number(
            params?.[0]?.axisValue ?? params?.[0]?.data?.[0],
          );
          const validPoints = seriesValues(plotAnomalySeries);
          if (!validPoints.length) return "";
          let selectedPoint = validPoints[0];
          if (Number.isFinite(axisTimestamp)) {
            let bestDistance = Infinity;
            for (const point of validPoints) {
              const distance = Math.abs(point.timestamp - axisTimestamp);
              if (distance < bestDistance) {
                bestDistance = distance;
                selectedPoint = point;
              }
            }
          }
          const value = selectedPoint.value;
          const time = formatSummaryTimestamp(selectedPoint.timestamp, mode);
          const markerColor =
            value > 0
              ? meta.positiveColor
              : value < 0
                ? meta.negativeColor
                : "rgba(15, 23, 42, 0.55)";
          return (
            `${time}<br/>` +
            `<span style="display:inline-block;margin-right:6px;border-radius:50%;width:9px;height:9px;background:${markerColor};"></span>` +
            `Scarto dalla climatologia: ${formatSignedDelta(value, meta.unit)}`
          );
        },
      },
      xAxis: {
        type: "time",
        min: chartReferenceStart,
        max: chartReferenceEnd,
        splitNumber:
          mode === "day"
            ? 8
            : mode === "week"
              ? 7
              : mode === "month"
                ? 10
                : undefined,
        axisLine: {
          show: true,
          lineStyle: {
            color: "#cbd5e1",
            width: 1,
          },
        },
        axisTick: { show: false },
        splitLine: { show: false },
        axisLabel: {
          hideOverlap: true,
          fontSize: isMobile ? 8 : 11,
          fontWeight: 650,
          color: "#64748b",
          margin: isMobile ? 8 : 10,
          formatter:
            mode === "day"
              ? "{HH}:{mm}"
              : {
                  year: "{dd}/{MM}",
                  month: "{dd}/{MM}",
                  day: "{dd}/{MM}",
                  hour: "{HH}:{mm}",
                  minute: "{HH}:{mm}",
                  second: "{HH}:{mm}",
                  millisecond: "{HH}:{mm}",
                  none: "{dd}/{MM}",
                },
        },
      },
      yAxis: {
        type: "value",
        name: `Δ ${meta.unit}`,
        nameLocation: isMobile ? "end" : "middle",
        nameRotate: isMobile ? 0 : 90,
        nameGap: isMobile ? 10 : 42,
        min: axis.min,
        max: axis.max,
        interval: axis.interval,
        nameTextStyle: {
          fontSize: isMobile ? 7.5 : 11,
          fontWeight: 700,
          color: "#64748b",
          ...(isMobile ? { align: "center" } : {}),
        },
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          fontSize: isMobile ? 8 : 11,
          fontWeight: 650,
          color: "#64748b",
          formatter: (value) => {
            const vv = Number(value);
            return `${vv > 0 ? "+" : ""}${vv.toFixed(1)}`;
          },
        },
        splitLine: {
          show: true,
          lineStyle: {
            color: "rgba(148, 163, 184, 0.24)",
            type: "dashed",
            width: 1,
          },
        },
        splitNumber: 6,
      },
      series: [
        {
          name: "Sopra climatologia",
          type: "line",
          data: splitSeries.positive,
          showSymbol: false,
          connectNulls: false,
          smooth: false,
          sampling: "lttb",
          lineStyle: {
            width: 2.3,
            color: meta.positiveColor,
          },
          itemStyle: {
            color: meta.positiveColor,
          },
          emphasis: {
            focus: "series",
          },
          markLine: {
            silent: true,
            symbol: "none",
            label: { show: false },
            data: [
              {
                yAxis: 0,
                lineStyle: {
                  width: 1.2,
                  type: "dashed",
                  color: "rgba(15, 23, 42, 0.42)",
                },
              },
              ...boundaryData.map((item) => ({
                ...item,
                lineStyle: {
                  color: "rgba(148, 163, 184, 0.18)",
                  width: 1,
                  type: "solid",
                },
              })),
            ],
          },
        },
        {
          name: "Sotto climatologia",
          type: "line",
          data: splitSeries.negative,
          showSymbol: false,
          connectNulls: false,
          smooth: false,
          sampling: "lttb",
          lineStyle: {
            width: 2.3,
            color: meta.negativeColor,
          },
          itemStyle: {
            color: meta.negativeColor,
          },
          emphasis: {
            focus: "series",
          },
        },
      ],
    };
  }, [
    anomalyTitle,
    chartDateReference,
    chartReferenceEnd,
    chartReferenceStart,
    groupKey,
    isMobile,
    isVeryNarrow,
    meta.negativeColor,
    meta.positiveColor,
    meta.unit,
    mode,
    plotAnomalySeries,
    splitSeries.negative,
    splitSeries.positive,
    validAnomalyCount,
  ]);
  return (
    <div className="chartArea">
      {loading && <div className="msg">Calcolo scarto climatologico…</div>}
      {!loading && error && <div className="msg">{error}</div>}
      {!loading && !error && !validAnomalyCount && (
        <div className="msg">
          Non ci sono intervalli sufficienti per calcolare lo scarto.
        </div>
      )}
      {!loading && !error && option && (
        <ResponsivePeriodEChart
          option={option}
          height={chartHeight}
          chartKey={`anomaly-${mode}-${groupKey}-${isMobile ? "mobile" : "desktop"}`}
        />
      )}
      <style jsx>{`
        .chartArea {
          position: relative;
          z-index: 1;
          width: 100%;
          max-width: 100%;
          min-width: 0;
          min-height: 0;
          padding: 0;
          box-sizing: border-box;
          overflow: hidden;
          background: linear-gradient(180deg, #ffffff 0%, #fbfdff 100%);
        }
        .responsiveEChartShell {
          width: 100%;
          max-width: 100%;
          min-width: 0;
          overflow: hidden;
        }
        .msg {
          min-height: 390px;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 20px;
          text-align: center;
          font-size: 12px;
          color: rgba(15, 23, 42, 0.66);
          font-weight: 850;
        }
        @media (max-width: 720px) {
          .chartArea {
            min-height: 0;
            padding: 0;
            overflow: hidden;
          }
          .msg {
            min-height: 225px;
          }
        }
      `}</style>
    </div>
  );
}
function AnomalySummaryPanel({
  mode,
  groupKey,
  currentData,
  climatologyData,
  currentBounds,
}) {
  const referenceLabel = climatologyReferenceLabel(climatologyData);
  const iconType = anomalyIconType(groupKey);
  const meta = deltaMetaForGroup(groupKey);
  const prepared = makePeriodAnomalySeries({
    currentData,
    climatologyData,
    currentBounds,
    mode,
    field: meta.field,
  });
  const baseStats = deltaStatsFromSeries(prepared.series);
  const lastFiniteValue = (pairs) => {
    const values = seriesValues(pairs);
    return values.length ? n(values[values.length - 1]?.value) : NaN;
  };
  const observedTotal = groupKey === "rain" ? lastFiniteValue(currentData?.rainCum) : null;
  const climateTotal = groupKey === "rain" ? lastFiniteValue(climatologyData?.rainCum) : null;
  const cumulativeAnomaly = Number.isFinite(observedTotal) && Number.isFinite(climateTotal)
    ? observedTotal - climateTotal
    : null;
  const stats = groupKey === "rain" && Number.isFinite(cumulativeAnomaly) && baseStats.count
    ? {
        ...baseStats,
        mean: cumulativeAnomaly,
        min: Math.min(baseStats.min, cumulativeAnomaly),
        max: Math.max(baseStats.max, cumulativeAnomaly),
      }
    : baseStats;
  if (!stats.count) return null;
  const scaleMin = Math.min(0, n(stats.min));
  const scaleMax = Math.max(0, n(stats.max));
  const scaleRange = scaleMax - scaleMin || 1;
  const clampPercent = (value) =>
    Math.max(0, Math.min(100, ((value - scaleMin) / scaleRange) * 100));
  const zeroPosition = clampPercent(0);
  const meanPosition = clampPercent(n(stats.mean));
  const minPosition = clampPercent(n(stats.min));
  const maxPosition = clampPercent(n(stats.max));
  const allPositive = n(stats.min) >= 0 && n(stats.max) > 0;
  const allNegative = n(stats.max) <= 0 && n(stats.min) < 0;
  const oneSided = allPositive || allNegative;
  const zeroLabelTooClose =
    oneSided ||
    Math.abs(zeroPosition - minPosition) < 14 ||
    Math.abs(maxPosition - zeroPosition) < 14;
  const staggerExtremeLabels =
    oneSided && Math.abs(maxPosition - minPosition) < 22;
  const labelStyleForPosition = (position) => {
    const safePosition = Math.max(0, Math.min(100, Number(position) || 0));
    if (safePosition <= 8) {
      return {
        left: `${safePosition}%`,
        transform: "translateX(0)",
        justifyItems: "start",
      };
    }
    if (safePosition >= 92) {
      return {
        left: `${safePosition}%`,
        transform: "translateX(-100%)",
        justifyItems: "end",
      };
    }
    return {
      left: `${safePosition}%`,
      transform: "translateX(-50%)",
      justifyItems: "center",
    };
  };
  const above = Math.round(n(stats.abovePercent));
  const below = Math.round(n(stats.belowPercent));
  const percentile = groupKey === "rain"
    ? (() => {
        const totals = (Array.isArray(climatologyData?.finalTotals)
          ? climatologyData.finalTotals : [])
          .map(n)
          .filter(Number.isFinite);
        if (!totals.length || !Number.isFinite(observedTotal)) return null;
        const below = totals.filter((value) => value < observedTotal).length;
        const equal = totals.filter((value) => value === observedTotal).length;
        return (100 * (below + 0.5 * equal)) / totals.length;
      })()
    : estimateThermalPercentile({
        currentData,
        climatologyData,
        start: prepared.start,
        end: prepared.end,
        field: meta.field,
      });
  const percentileRounded = Number.isFinite(percentile)
    ? Math.max(0, Math.min(100, Math.round(percentile)))
    : null;
  const percentileText = percentileLabelForParameter(groupKey, percentileRounded);
  const percentileTone = percentileText === "Nella norma" ? "normal" : percentileRounded < 50 ? "below" : "above";
  return (
    <section
      className={`anomalySummary ${deltaTone(stats.mean)}`}
      aria-label={`Riepilogo anomalia ${meta.label}`}
      style={{
        "--positive": meta.positiveColor,
        "--negative": meta.negativeColor,
        "--zero-position": `${zeroPosition}%`,
        "--mean-position": `${meanPosition}%`,
        "--min-position": `${minPosition}%`,
        "--max-position": `${maxPosition}%`,
        "--above": `${Number.isFinite(above) ? above : 0}%`,
        "--below": `${Number.isFinite(below) ? below : 0}%`,
        "--thermal-percentile": `${Number.isFinite(percentileRounded) ? percentileRounded : 50}%`,
      }}
    >
      <div className="anomalyIntro">
        <span className="anomalyIcon" aria-hidden="true">
          <SummaryParameterIcon type={iconType} />
        </span>
        <div className="anomalyIntroText">
          <span>Anomalia {meta.label}</span>
          <strong>{referenceLabel}</strong>
        </div>
      </div>
      <div className="anomalyCenter">
        <div className="anomalyTiles">
          <div className="anomalyTile low">
            <span className="anomalyTileHeading"><i aria-hidden="true" />Scarto minimo</span>
            <strong>{formatSignedDelta(stats.min, meta.unit)}</strong>
          </div>
          <div className="anomalyTile average">
            <span className="anomalyTileHeading"><i aria-hidden="true" />{groupKey === "rain" ? "Anomalia cumulata" : "Anomalia media"}</span>
            <strong>{formatSignedDelta(stats.mean, meta.unit)}</strong>
          </div>
          <div className="anomalyTile high">
            <span className="anomalyTileHeading"><i aria-hidden="true" />Scarto massimo</span>
            <strong>{formatSignedDelta(stats.max, meta.unit)}</strong>
          </div>
        </div>
        <div className="anomalyBarBlock">
          <div className="scaleTrack" aria-label={`Intervallo delle anomalie da ${formatSignedDelta(stats.min, meta.unit)} a ${formatSignedDelta(stats.max, meta.unit)}`}>
            <span className="zeroMarker" aria-hidden="true" />
            <span className="meanMarker" aria-hidden="true" />
            <span className="minDot" aria-hidden="true" />
            <span className="maxDot" aria-hidden="true" />
          </div>
          <div className="scaleLabels">
            <div className="minLabel">
              <strong>{formatSignedDelta(stats.min, meta.unit)}</strong>
              <span>Scarto minimo</span>
            </div>
            {!zeroLabelTooClose ? (
              <div className="zeroLabel" style={labelStyleForPosition(zeroPosition)}>
                <strong>0 {meta.unit}</strong>
                <span>Media climatica</span>
              </div>
            ) : null}
            <div className="maxLabel">
              <strong>{formatSignedDelta(stats.max, meta.unit)}</strong>
              <span>Scarto massimo</span>
            </div>
          </div>
        </div>
      </div>
      {Number.isFinite(percentileRounded) ? (
        <div className="thermalPercentile">
          <div className={`thermalPercentileValue ${percentileTone}`}>
            <strong>{percentileText}</strong>
            <span>{percentileRounded}° percentile</span>
          </div>
          <div className="thermalPercentileTrack" aria-hidden="true"><i /></div>
          <div className="thermalPercentileScale" aria-hidden="true">
            <span>0</span>
            <span>50</span>
            <span>100</span>
          </div>
        </div>
      ) : (
        <div className="anomalyTime">
          <div className="timeMetric above">
            <strong>{Number.isFinite(above) ? `${above}%` : "—"}</strong>
            <span>Tempo sopra climatologia</span>
            <i><b /></i>
          </div>
          <div className="timeMetric below">
            <strong>{Number.isFinite(below) ? `${below}%` : "—"}</strong>
            <span>Tempo sotto climatologia</span>
            <i><b /></i>
          </div>
        </div>
      )}
      <style jsx>{`
        .anomalySummary {
          margin: -6px 20px 14px;
          padding: 13px 17px;
          display: grid;
          grid-template-columns: minmax(275px, 1.05fr) minmax(370px, 2.3fr) minmax(200px, 0.94fr);
          gap: 20px;
          align-items: center;
          min-width: 0;
          border: 1px solid #dce5ef;
          border-left: 4px solid var(--positive);
          border-radius: 17px;
          background: linear-gradient(180deg, #fff, #fcfdff);
          box-shadow: 0 6px 18px rgba(15, 23, 42, 0.035);
        }
        .anomalySummary.negative { border-left-color: var(--negative); }
        .anomalyIntro {
          display: flex;
          align-items: center;
          gap: 11px;
          min-width: 0;
          min-height: 106px;
          padding-right: 15px;
          border-right: 1px solid #e3e9f2;
        }
        .anomalyIcon {
          width: 44px;
          height: 44px;
          flex: 0 0 44px;
          display: grid;
          place-items: center;
          border-radius: 13px;
          background: color-mix(in srgb, var(--positive) 10%, white);
          color: var(--positive);
        }
        .negative .anomalyIcon {
          background: color-mix(in srgb, var(--negative) 10%, white);
          color: var(--negative);
        }
        .anomalyIcon :global(svg) {
          width: 24px;
          height: 24px;
          fill: none;
          stroke: currentColor;
          stroke-width: 1.8;
          stroke-linecap: round;
          stroke-linejoin: round;
        }
        .anomalyIntroText { display: grid; gap: 5px; min-width: 0; }
        .anomalyIntroText span {
          color: #65758e;
          font-size: 10px;
          font-weight: 900;
          line-height: 1.3;
          letter-spacing: 0.04em;
          text-transform: uppercase;
        }
        .anomalyIntroText strong {
          color: #0b2454;
          font-size: 14px;
          font-weight: 900;
          line-height: 1.3;
          white-space: nowrap;
        }
        .anomalyCenter { display: grid; align-content: center; gap: 15px; min-width: 0; }
        .anomalyTiles {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 10px;
          min-width: 0;
        }
        .anomalyTile {
          display: grid;
          align-content: center;
          justify-items: center;
          gap: 6px;
          min-width: 0;
          min-height: 60px;
          padding: 8px 5px;
          border-radius: 11px;
          text-align: center;
        }
        .anomalyTile.low { background: #eff5ff; color: var(--negative); }
        .anomalyTile.average { background: #fff0f0; color: var(--positive); }
        .negative .anomalyTile.average { background: #eff5ff; color: var(--negative); }
        .anomalyTile.high { background: #fff1f1; color: var(--positive); }
        .anomalyTileHeading {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
          min-width: 0;
          color: #61728d;
          font-size: 9px;
          font-weight: 850;
          line-height: 1.2;
          text-transform: uppercase;
          letter-spacing: 0.025em;
        }
        .anomalyTileHeading i {
          display: inline-block;
          flex: 0 0 9px;
          width: 9px;
          height: 9px;
          border-radius: 50%;
          background: currentColor;
          color: inherit;
          opacity: 0.85;
        }
        .anomalyTile.low .anomalyTileHeading i { background: var(--negative); }
        .anomalyTile.average .anomalyTileHeading i { background: var(--positive); }
        .negative .anomalyTile.average .anomalyTileHeading i { background: var(--negative); }
        .anomalyTile.high .anomalyTileHeading i { background: var(--positive); }
        .anomalyTile strong {
          display: block;
          max-width: 100%;
          overflow: hidden;
          font-size: 19px;
          font-weight: 950;
          line-height: 1.1;
          white-space: nowrap;
          text-overflow: ellipsis;
        }
        .anomalyBarBlock { min-width: 0; padding: 2px 5px 0; }
        .scaleTrack {
          position: relative;
          height: 11px;
          border-radius: 999px;
          background: linear-gradient(90deg, var(--negative) 0%, #dbeafe var(--zero-position), #fee2e2 var(--zero-position), var(--positive) 100%);
          box-shadow: inset 0 1px 2px rgba(15, 23, 42, 0.12);
        }
        .zeroMarker {
          position: absolute;
          left: var(--zero-position);
          top: -8px;
          z-index: 2;
          width: 2px;
          height: 27px;
          border-radius: 999px;
          background: #334155;
          transform: translateX(-50%);
        }
        .meanMarker, .minDot, .maxDot {
          position: absolute;
          top: 50%;
          border-radius: 50%;
          transform: translate(-50%, -50%);
        }
        .meanMarker {
          left: var(--mean-position);
          z-index: 3;
          width: 17px;
          height: 17px;
          border: 3px solid #fff;
          background: var(--positive);
          box-shadow: 0 0 0 1px rgba(15, 23, 42, 0.15);
        }
        .negative .meanMarker { background: var(--negative); }
        .minDot, .maxDot { width: 14px; height: 14px; z-index: 1; }
        .minDot { left: var(--min-position); border: 2px solid #bfdbfe; background: var(--negative); }
        .maxDot { left: var(--max-position); border: 2px solid #fecaca; background: var(--positive); }
        .scaleLabels { position: relative; display: flex; justify-content: space-between; min-height: 30px; margin-top: 9px; }
        .scaleLabels > div { display: grid; align-content: start; gap: 2px; min-width: 0; }
        .scaleLabels strong { color: #0f172a; font-size: 12px; font-weight: 950; line-height: 1.1; white-space: nowrap; }
        .scaleLabels span { color: #718199; font-size: 8px; font-weight: 850; line-height: 1.15; text-transform: uppercase; white-space: nowrap; }
        .scaleLabels .minLabel { text-align: left; }
        .scaleLabels .maxLabel { text-align: right; }
        .scaleLabels .zeroLabel { position: absolute; top: 0; text-align: center; }
        .thermalPercentile {
          display: grid;
          align-content: center;
          gap: 9px;
          min-width: 0;
          min-height: 106px;
          padding-left: 18px;
          border-left: 1px solid #e3e9f2;
        }
        .thermalPercentileValue { display: flex; flex-direction: column; align-items: center; gap: 6px; min-width: 0; text-align: center; }
        .thermalPercentileValue strong { color: #0b2454; font-size: 19px; font-weight: 950; line-height: 1.18; }
        .thermalPercentileValue.below strong { color: var(--negative); }
        .thermalPercentileValue.above strong { color: var(--positive); }
        .thermalPercentileValue span {
          color: #64748b;
          font-size: 11px;
          font-weight: 800;
          line-height: 1.15;
        }
        .thermalPercentileTrack {
          position: relative;
          height: 8px;
          border-radius: 999px;
          background: linear-gradient(90deg, #3b82f6 0%, #bfdbfe 20%, #e2e8f0 50%, #fecaca 80%, #ef4444 100%);
          box-shadow: inset 0 0 0 1px rgba(148, 163, 184, 0.2);
        }
        .thermalPercentileTrack i {
          position: absolute;
          left: var(--thermal-percentile);
          top: 50%;
          width: 14px;
          height: 14px;
          border: 3px solid #fff;
          border-radius: 50%;
          background: #0f172a;
          box-shadow: 0 0 0 1px rgba(15, 23, 42, 0.22);
          transform: translate(-50%, -50%);
        }
        .thermalPercentileScale { display: flex; justify-content: space-between; color: #94a3b8; font-size: 8px; font-weight: 850; }
        .anomalyTime {
          display: grid;
          align-content: center;
          gap: 11px;
          min-width: 0;
          min-height: 106px;
          padding-left: 18px;
          border-left: 1px solid #e3e9f2;
        }
        .timeMetric { display: grid; grid-template-columns: 40px minmax(0, 1fr); gap: 3px 8px; align-items: center; }
        .timeMetric strong { grid-row: 1 / span 2; font-size: 18px; font-weight: 950; line-height: 1; text-align: right; }
        .timeMetric span { color: #64748b; font-size: 9px; font-weight: 900; line-height: 1.15; text-transform: uppercase; }
        .timeMetric i { height: 6px; overflow: hidden; border-radius: 99px; background: #e9eef4; }
        .timeMetric b { display: block; height: 100%; border-radius: inherit; }
        .timeMetric.above strong { color: var(--positive); }
        .timeMetric.above b { width: var(--above); background: var(--positive); }
        .timeMetric.below strong { color: var(--negative); }
        .timeMetric.below b { width: var(--below); background: var(--negative); }
        @media (max-width: 1160px) {
          .anomalySummary { grid-template-columns: minmax(250px, 1fr) minmax(320px, 2.2fr) minmax(175px, 0.95fr); gap: 12px; padding: 12px; }
          .anomalyIntro { gap: 8px; padding-right: 8px; }
          .anomalyIcon { width: 36px; height: 36px; flex-basis: 36px; }
          .anomalyIntroText strong { font-size: 12px; }
          .anomalyTile { padding: 7px 4px; }
          .anomalyTile strong { font-size: 16px; }
          .anomalyTileHeading { font-size: 8px; }
          .thermalPercentile, .anomalyTime { padding-left: 11px; }
          .thermalPercentileValue strong { font-size: 17px; }
          .thermalPercentileValue span { font-size: 10px; }
        }
        @media (max-width: 910px) {
          .anomalySummary { grid-template-columns: minmax(0, 1fr) 185px; grid-template-areas: "intro percentile" "center center"; gap: 10px 12px; }
          .anomalyIntro { grid-area: intro; min-height: 0; border-right: 0; padding-right: 0; }
          .anomalyCenter { grid-area: center; gap: 12px; }
          .thermalPercentile, .anomalyTime { grid-area: percentile; min-height: 0; }
        }
        @media (max-width: 760px) {
          .anomalySummary { margin: -2px 8px 7px; padding: 8px; border-radius: 12px; grid-template-columns: minmax(0, 1fr) minmax(118px, 0.85fr); grid-template-areas: "intro percentile" "center center"; gap: 7px 8px; align-items: center; }
          .anomalyIntro { grid-area: intro; gap: 6px; padding-right: 0; min-height: 0; border-right: 0; }
          .anomalyIcon { width: 26px; height: 26px; flex-basis: 26px; border-radius: 8px; }
          .anomalyIcon :global(svg) { width: 15px; height: 15px; }
          .anomalyIntroText { gap: 2px; }
          .anomalyIntroText span { font-size: 8px; }
          .anomalyIntroText strong { font-size: 9px; white-space: normal; line-height: 1.15; }
          .anomalyCenter { grid-area: center; gap: 6px; }
          .anomalyTiles { gap: 4px; }
          .anomalyTile { min-height: 35px; gap: 3px; border-radius: 7px; padding: 4px 2px; }
          .anomalyTileHeading { font-size: 6.3px; gap: 2px; }
          .anomalyTileHeading i { flex-basis: 5px; width: 5px; height: 5px; }
          .anomalyTile strong { font-size: 12px; }
          .anomalyBarBlock { padding: 2px 3px 0; }
          .scaleTrack { height: 7px; }
          .zeroMarker { top: -5px; height: 17px; }
          .meanMarker { width: 12px; height: 12px; border-width: 2px; }
          .minDot, .maxDot { width: 10px; height: 10px; }
          .scaleLabels { min-height: 20px; margin-top: 6px; }
          .scaleLabels strong { font-size: 11px; }
          .scaleLabels span { font-size: 7px; }
          .thermalPercentile { grid-area: percentile; display: flex; align-items: center; justify-content: center; min-height: 0; border-left: 1px solid #e3e9f2; border-top: 0; padding: 0 0 0 8px; }
          .thermalPercentileValue { align-items: center; justify-content: center; text-align: center; }
          .thermalPercentileValue strong { font-size: 15px; }
          .thermalPercentileValue span, .thermalPercentileTrack, .thermalPercentileScale { display: none; }
          .anomalyTime { grid-area: percentile; grid-template-columns: minmax(0, 1fr); border-left: 1px solid #e3e9f2; border-top: 0; padding: 0 0 0 7px; min-height: 0; gap: 6px; }
          .timeMetric { grid-template-columns: 30px minmax(0, 1fr); gap: 2px 4px; }
          .timeMetric strong { font-size: 13px; }
          .timeMetric span { font-size: 6px; }
        }
        @media (max-width: 430px) {
          .anomalyIntroText span { font-size: 7px; }
          .anomalyIntroText strong { font-size: 8px; }
          .anomalyTileHeading { font-size: 5.5px; }
          .anomalyTile strong { font-size: 10.5px; }
          .scaleLabels strong { font-size: 10px; }
          .scaleLabels span { font-size: 6.5px; }
          .thermalPercentileValue strong { font-size: 14px; }
        }
      `}</style>
    </section>
  );
}
function PeriodChart({ intradayDates = [], dailyRainByDate = {} }) {
  const GROUPS = useMemo(
    () => [
      { key: "temp", label: "Temperatura" },
      { key: "rain", label: "Precipitazioni" },
      { key: "rh", label: "Umidità" },
      { key: "wind", label: "Vento" },
      { key: "press", label: "Pressione" },
      { key: "uv", label: "Indice UV" },
      { key: "solar", label: "Radiazione solare" },
    ],
    [],
  );
  const PERIODS = useMemo(
    () => [
      { key: "day", label: "Oggi" },
      { key: "week", label: "Ultimi 7 giorni" },
      { key: "month", label: "Ultimi 30 giorni" },
    ],
    [],
  );
  const availableDates = useMemo(
    () =>
      Array.from(
        new Set(
          (Array.isArray(intradayDates) ? intradayDates : []).filter((iso) =>
            /^\d{4}-\d{2}-\d{2}$/.test(String(iso)),
          ),
        ),
      ).sort(),
    [intradayDates],
  );
  const [mode, setMode] = useState("day");
  const [groupKey, setGroupKey] = useState("temp");
  const [chartView, setChartView] = useState("observed");
  const [selectedDate, setSelectedDate] = useState(
    availableDates.length ? availableDates[availableDates.length - 1] : null,
  );
  const [refreshTick, setRefreshTick] = useState(0);
  const [loading, setLoading] = useState(false);
  const [climatologyLoading, setClimatologyLoading] = useState(false);
  const [err, setErr] = useState("");
  const [climatologyError, setClimatologyError] = useState("");
  const [data, setData] = useState(null);
  const [climatologyData, setClimatologyData] = useState(null);
  const [precipHistoryData, setPrecipHistoryData] = useState(null);
  const [precipHistoryLoading, setPrecipHistoryLoading] = useState(false);
  const [precipHistoryError, setPrecipHistoryError] = useState("");
  const [viewportWidth, setViewportWidth] = useState(1280);
  const currentPeriodKeyRef = useRef("");
  const latestDataTimestampRef = useRef(null);
  useEffect(() => {
    const updateViewportWidth = () => setViewportWidth(window.innerWidth);
    updateViewportWidth();
    window.addEventListener("resize", updateViewportWidth, { passive: true });
    return () => window.removeEventListener("resize", updateViewportWidth);
  }, []);
  useEffect(() => {
    if (!availableDates.length) {
      setSelectedDate(null);
      return;
    }
    setSelectedDate((current) => {
      if (current && availableDates.includes(current)) return current;
      return availableDates[availableDates.length - 1];
    });
  }, [availableDates]);
  const bounds = useMemo(
    () => getPeriodBounds(mode, selectedDate),
    [mode, selectedDate],
  );
  const periodTitle = useMemo(() => {
    if (mode === "week") return "Grafico ultimi 7 giorni";
    if (mode === "month") return "Grafico ultimi 30 giorni";
    return "Grafico giornaliero";
  }, [mode]);
  const periodLabel = useMemo(
    () => formatPeriodLabel(mode, selectedDate),
    [mode, selectedDate],
  );
  const isMobileChart = viewportWidth <= 720;
  const isVeryNarrowChart = viewportWidth <= 430;
  const latestAvailableDate = availableDates.length
    ? availableDates[availableDates.length - 1]
    : null;
  useEffect(() => {
    if (
      mode !== "day" ||
      !latestAvailableDate ||
      selectedDate !== latestAvailableDate
    ) {
      return undefined;
    }
    let alive = true;
    let checking = false;
    const checkForNewObservation = async () => {
      if (!alive || checking || document.visibilityState !== "visible") {
        return;
      }
      checking = true;
      try {
        const rows = await fetchIntradayJson(
          latestAvailableDate,
          true,
          `live-check-${Date.now()}`,
        );
        const latestTimestamp = latestIntradayTimestamp(rows);
        const currentTimestamp = Number(latestDataTimestampRef.current);
        if (
          Number.isFinite(latestTimestamp) &&
          Number.isFinite(currentTimestamp) &&
          latestTimestamp > currentTimestamp
        ) {
          setRefreshTick((value) => value + 1);
        }
      } finally {
        checking = false;
      }
    };
    const handleFocus = () => {
      checkForNewObservation();
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        checkForNewObservation();
      }
    };
    const timer = window.setInterval(
      checkForNewObservation,
      60 * 1000,
    );
    window.addEventListener("focus", handleFocus);
    document.addEventListener(
      "visibilitychange",
      handleVisibilityChange,
    );
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener(
        "visibilitychange",
        handleVisibilityChange,
      );
    };
  }, [latestAvailableDate, mode, selectedDate]);
  const showRealtimePulse =
    mode === "day" && selectedDate === latestAvailableDate;
  const fixedClimatologyConfig =
    FIXED_CLIMATOLOGY_CONFIG[groupKey] || null;
  const supportsFixedClimatology =
    !!fixedClimatologyConfig &&
    ["day", "week", "month"].includes(mode);
  const supportsRainClimatology =
    groupKey === "rain" &&
    ["week", "month"].includes(mode);
  const supportsClimatology =
    supportsFixedClimatology ||
    supportsRainClimatology;
  useEffect(() => {
    if (!supportsClimatology && chartView !== "observed") {
      setChartView("observed");
    }
  }, [chartView, supportsClimatology]);
  const changeMode = (nextMode) => {
    setMode(nextMode);
    if (nextMode === "day" && latestAvailableDate) {
      setSelectedDate(latestAvailableDate);
      setRefreshTick((value) => value + 1);
    }
  };
  useEffect(() => {
    let alive = true;
    async function run() {
      const requestKey = `${mode}:${bounds.startISO}:${bounds.endISO}`;
      const silentRefresh =
        currentPeriodKeyRef.current === requestKey &&
        Number(refreshTick) > 0;
      if (!silentRefresh) {
        setErr("");
        setData(null);
      }
      if (!selectedDate || !bounds.startISO || !bounds.endISO) {
        setLoading(false);
        setErr("Nessun file intraday disponibile.");
        return;
      }
      if (!silentRefresh) setLoading(true);
      try {
        const result = await loadIntradayPeriod({
          startISO: bounds.startISO,
          endISO: bounds.endISO,
          mode,
          availableDates,
          dailyRainByDate,
          refreshToken: `current-${refreshTick}-${Date.now()}`,
        });
        if (alive) {
          setData(result);
          currentPeriodKeyRef.current = requestKey;
          if (
            mode === "day" &&
            selectedDate === latestAvailableDate &&
            Number.isFinite(Number(result?.latestTimestamp))
          ) {
            latestDataTimestampRef.current = Number(result.latestTimestamp);
          }
        }
      } catch (error) {
        if (alive && !silentRefresh) {
          setErr(
            error?.message ||
              "Errore nel caricamento o nella lettura dei JSON intraday.",
          );
        }
      } finally {
        if (alive && !silentRefresh) setLoading(false);
      }
    }
    run();
    return () => {
      alive = false;
    };
  }, [
    availableDates,
    bounds.endISO,
    bounds.startISO,
    dailyRainByDate,
    latestAvailableDate,
    mode,
    refreshTick,
    selectedDate,
  ]);
  useEffect(() => {
    let alive = true;
    const config = fixedClimatologyConfig;
    const currentPairs = config ? data?.[config.field] : null;
    if (
      !supportsFixedClimatology ||
      !config ||
      !selectedDate ||
      !bounds.startISO ||
      !bounds.endISO ||
      !Array.isArray(currentPairs) ||
      !currentPairs.length
    ) {
      setClimatologyError("");
      setClimatologyData(null);
      setClimatologyLoading(false);
      return () => {
        alive = false;
      };
    }
    async function runClimatology() {
      setClimatologyError("");
      setClimatologyData(null);
      setClimatologyLoading(true);
      try {
        const result = await loadFixedScalarClimatologyPeriod(
          groupKey,
          currentPairs,
        );
        if (alive) {
          setClimatologyData(result);
        }
      } catch (error) {
        if (alive) {
          setClimatologyError(
            error?.message ||
              `Non è stato possibile caricare la climatologia ${config.label}.`,
          );
        }
      } finally {
        if (alive) {
          setClimatologyLoading(false);
        }
      }
    }
    runClimatology();
    return () => {
      alive = false;
    };
  }, [
    bounds.endISO,
    bounds.startISO,
    data,
    fixedClimatologyConfig,
    groupKey,
    mode,
    selectedDate,
    supportsFixedClimatology,
  ]);
  useEffect(() => {
    let alive = true;
    if (!supportsRainClimatology) {
      setPrecipHistoryError("");
      setPrecipHistoryLoading(false);
      return () => {
        alive = false;
      };
    }
    async function runPrecipitationHistory() {
      setPrecipHistoryError("");
      setPrecipHistoryLoading(true);
      try {
        const result = await loadFixedPrecipitationHistory();
        if (alive) {
          setPrecipHistoryData(result);
        }
      } catch (error) {
        if (alive) {
          setPrecipHistoryData(null);
          setPrecipHistoryError(
            error?.message ||
              "Non è stato possibile caricare la climatologia pluviometrica.",
          );
        }
      } finally {
        if (alive) {
          setPrecipHistoryLoading(false);
        }
      }
    }
    runPrecipitationHistory();
    return () => {
      alive = false;
    };
  }, [supportsRainClimatology]);
  const rainClimatologyData = useMemo(
    () =>
      supportsRainClimatology
        ? makePrecipitationPeriodClimatology({
            historyPayload: precipHistoryData,
            currentPairs: data?.rainCum,
            mode,
          })
        : null,
    [
      data?.rainCum,
      mode,
      precipHistoryData,
      supportsRainClimatology,
    ],
  );
  const activeClimatologyData =
    groupKey === "rain"
      ? rainClimatologyData
      : climatologyData;
  const activeClimatologyLoading =
    groupKey === "rain"
      ? precipHistoryLoading
      : climatologyLoading;
  const activeClimatologyError =
    groupKey === "rain"
      ? precipHistoryError
      : climatologyError;
  const parameterOptions = GROUPS;
  const option = useMemo(() => {
    if (!data) return null;
    const baseLegend = isMobileChart
      ? {
          bottom: 4,
          left: "center",
          orient: "horizontal",
          width: isVeryNarrowChart ? 270 : 295,
          itemGap: 6,
          itemWidth: 11,
          itemHeight: 5,
          formatter: (name) => {
            if (name === "20°–70° percentile") return "P20–P70";
            if (name === "10°–90° percentile") return "P10–P90";
            if (name === "Media climatica 1991–2020") return "Media climatica";
            return name;
          },
          textStyle: {
            fontSize: 7.7,
            fontWeight: 750,
            color: "#475569",
          },
        }
      : {
          bottom: 10,
          left: "center",
          orient: "horizontal",
          itemGap: 18,
          itemWidth: 18,
          itemHeight: 9,
          textStyle: {
            fontSize: 11.5,
            fontWeight: 750,
            color: "#475569",
          },
        };
    const desktopGridBase = {
      left: 68,
      right: 30,
      top: 62,
      bottom: 74,
      show: true,
      borderWidth: 0,
      backgroundColor: "#f9fbfd",
    };
    // Tutti i parametri usano la stessa area grafica:
    // stessa altezza, stessi margini e stessa posizione su mobile.
    const mobileStandardGrid = {
      left: isVeryNarrowChart ? 41 : 45,
      right: 11,
      top: 53,
      bottom: 71,
      containLabel: false,
    };
    const gridNoLegend = isMobileChart
      ? mobileStandardGrid
      : desktopGridBase;
    const gridWithLegend = isMobileChart
      ? mobileStandardGrid
      : desktopGridBase;
    const toolboxZoom = makeChartToolbox({
      filename: `meteo-collinas-${mode}-${groupKey}`,
      isMobile: isMobileChart,
    });
    const rollingEnd = n(data?.latestTimestamp);
    const rollingStart = n(data?.windowStartTimestamp);
    const chartReferenceStart = Number.isFinite(rollingStart)
      ? rollingStart
      : isoToLocalDate(bounds.startISO, 0)?.getTime();
    const chartReferenceEnd = mode === "day"
      ? (isoToLocalDate(addDaysISO(bounds.endISO, 1), 0)?.getTime() ?? 0) - 1
      : Number.isFinite(rollingEnd)
        ? rollingEnd
        : isoToLocalDate(addDaysISO(bounds.endISO, 1), 0)?.getTime();
    const chartDateReference = formatChartDateReference(
      mode,
      chartReferenceStart,
      chartReferenceEnd,
      selectedDate,
    );
    const chartTitle = (text) => ({
      text,
      subtext: mode === "day" ? "" : chartDateReference,
      left: "center",
      top: isMobileChart ? 5 : 10,
      itemGap: isMobileChart ? 3 : 4,
      textStyle: {
        fontSize: isVeryNarrowChart ? 12.5 : isMobileChart ? 13.5 : 18,
        fontWeight: 700,
        lineHeight: isMobileChart ? 20 : 22,
        color: "#17364b",
      },
      subtextStyle: {
        fontSize: isMobileChart ? 8 : 10,
        fontWeight: 650,
        color: "#64748b",
      },
    });
    const xAxis = {
      type: "time",
      min:
        Number.isFinite(rollingStart)
          ? rollingStart
          : isoToLocalDate(bounds.startISO, 0)?.getTime(),
      max:
        mode === "day"
          ? (isoToLocalDate(addDaysISO(bounds.endISO, 1), 0)?.getTime() ?? 0) - 1
          : Number.isFinite(rollingEnd)
            ? rollingEnd
            : isoToLocalDate(addDaysISO(bounds.endISO, 1), 0)?.getTime(),
      splitNumber:
        mode === "day" ? 8 : mode === "week" ? 7 : mode === "month" ? 10 : undefined,
      axisLine: {
        show: true,
        lineStyle: { color: "#cbd5e1", width: 1 },
      },
      axisTick: { show: false },
      splitLine: { show: false },
      axisLabel: {
        hideOverlap: true,
        fontSize: isMobileChart ? 8 : 11,
        fontWeight: 650,
        color: "#64748b",
        margin: isMobileChart ? 8 : 10,
        formatter:
          mode === "day"
            ? "{HH}:{mm}"
            : {
                year: "{dd}/{MM}",
                month: "{dd}/{MM}",
                day: "{dd}/{MM}",
                hour: "{HH}:{mm}",
                minute: "{HH}:{mm}",
                second: "{HH}:{mm}",
                millisecond: "{HH}:{mm}",
                none: "{dd}/{MM}",
              },
      },
    };
    const dayBoundaryMarkLine = makeDailyBoundaryMarkLine(
      mode,
      xAxis.min,
      xAxis.max,
    );
    const hoverAxisPointer = {
      type: "line",
      snap: true,
      label: { show: false },
      lineStyle: {
        type: "dashed",
        width: 1.2,
        color: "rgba(100, 116, 139, 0.55)",
      },
    };
    const chartPairs = (pairs) => trimTrailingNullPoints(pairs);
    const tooltipCommon = {
      trigger: "axis",
      triggerOn: "mousemove|click",
      confine: true,
      backgroundColor: "rgba(255, 255, 255, 0.98)",
      borderColor: "#dbe3ec",
      borderWidth: 1,
      padding: [9, 11],
      extraCssText:
        "border-radius:10px;box-shadow:0 10px 28px rgba(15,23,42,.12);",
      textStyle: {
        color: "#0f172a",
        fontSize: 11,
        fontWeight: 650,
      },
      axisPointer: hoverAxisPointer,
      valueFormatter: (value) => {
        if (value === null || value === undefined) return "—";
        const vv = Number(value);
        return Number.isFinite(vv) ? vv.toFixed(1) : "—";
      },
    };
    const leftAxis = (name, extra = {}) => ({
      type: "value",
      name,
      nameLocation: isMobileChart ? "end" : "middle",
      nameRotate: isMobileChart ? 0 : 90,
      nameGap: isMobileChart ? 10 : 42,
      nameTextStyle: {
        fontSize: isMobileChart ? 7.5 : 11,
        fontWeight: 700,
        color: "#64748b",
        ...(isMobileChart ? { align: "center" } : {}),
      },
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: {
        fontSize: isMobileChart ? 8 : 11,
        fontWeight: 650,
        color: "#64748b",
        formatter: (value) => Number(value).toFixed(1),
      },
      splitLine: {
        show: true,
        lineStyle: {
          color: "rgba(130, 155, 175, 0.19)",
          type: "solid",
          width: 1,
        },
      },
      splitNumber: 6,
      ...extra,
    });
    const rightAxis = (name, extra = {}) => ({
      type: "value",
      name,
      position: "right",
      nameLocation: isMobileChart ? "end" : "middle",
      nameRotate: isMobileChart ? 0 : -90,
      nameGap: isMobileChart ? 10 : 42,
      nameTextStyle: {
        fontSize: isMobileChart ? 7.5 : 11,
        fontWeight: 700,
        color: "#64748b",
        ...(isMobileChart ? { align: "center" } : {}),
      },
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: {
        fontSize: isMobileChart ? 8 : 11,
        fontWeight: 650,
        color: "#64748b",
        formatter: (value) => Number(value).toFixed(1),
      },
      splitLine: { show: false },
      splitNumber: 6,
      ...extra,
    });
    const minMaxFrom = (pairs) => {
      const values = seriesValues(pairs).map((point) => point.value);
      if (!values.length) return null;
      return { min: Math.min(...values), max: Math.max(...values) };
    };
    const common = {
      animation: true,
      animationDuration: 250,
      animationDurationUpdate: 250,
      toolbox: toolboxZoom,
      dataZoom: isMobileChart ? [] : makePeriodDataZoom(),
      xAxis,
    };
    if (groupKey === "temp") {
      const climateMean = Array.isArray(climatologyData?.temp)
        ? climatologyData.temp
        : [];
      const climateP10 = Array.isArray(climatologyData?.tempP10)
        ? climatologyData.tempP10
        : [];
      const climateP25 = Array.isArray(climatologyData?.tempP25)
        ? climatologyData.tempP25
        : [];
      const climateP75 = Array.isArray(climatologyData?.tempP75)
        ? climatologyData.tempP75
        : [];
      const climateP90 = Array.isArray(climatologyData?.tempP90)
        ? climatologyData.tempP90
        : [];
      const climateMeanAvailable = climateMean.some((point) =>
        Number.isFinite(n(point?.[1])),
      );
      const climateBand50Available =
        climateP25.some((point) => Number.isFinite(n(point?.[1]))) &&
        climateP75.some((point) => Number.isFinite(n(point?.[1])));
      const climateBand80Available =
        climateP10.some((point) => Number.isFinite(n(point?.[1]))) &&
        climateP90.some((point) => Number.isFinite(n(point?.[1])));
      const climateBand50Delta = climateP25.map((point, index) => {
        const timestamp = Number(point?.[0]);
        const lower = n(point?.[1]);
        const upper = n(climateP75?.[index]?.[1]);
        if (
          !Number.isFinite(timestamp) ||
          !Number.isFinite(lower) ||
          !Number.isFinite(upper)
        ) {
          return [timestamp, null];
        }
        return [timestamp, Math.max(0, upper - lower)];
      });
      const climateBand80Delta = climateP10.map((point, index) => {
        const timestamp = Number(point?.[0]);
        const lower = n(point?.[1]);
        const upper = n(climateP90?.[index]?.[1]);
        if (
          !Number.isFinite(timestamp) ||
          !Number.isFinite(lower) ||
          !Number.isFinite(upper)
        ) {
          return [timestamp, null];
        }
        return [timestamp, Math.max(0, upper - lower)];
      });
      const axisPairs = [
        ...(Array.isArray(data.temp) ? data.temp : []),
        ...(climateMeanAvailable ? climateMean : []),
        ...(climateBand80Available ? climateP10 : []),
        ...(climateBand80Available ? climateP90 : []),
      ];
      const mm = minMaxFrom(axisPairs) || { min: 0, max: 1 };
      const axis = axisNice(mm.min - 1, mm.max + 1, 6);
      const pulseTemp = showRealtimePulse
        ? makeRealtimePulseSeries(
            data.temp,
            data.latestTimestamp,
            0,
            "Temperatura osservata",
          )
        : null;
      const meanLegendLabel = "Media climatica 1991–2020";
      const band50LegendLabel = "20°–70° percentile";
      const band80LegendLabel = "10°–90° percentile";
      const tempLegend = isMobileChart
        ? [
            {
              ...baseLegend,
              left: "center",
              right: "auto",
              bottom: 29,
              width: isVeryNarrowChart ? 290 : 312,
              itemGap: 7,
              itemWidth: 12,
              itemHeight: 6,
              textStyle: {
                ...baseLegend.textStyle,
                fontSize: isVeryNarrowChart ? 7.4 : 7.8,
              },
              formatter: (name) => {
                if (name === "Temperatura osservata") return "Temperatura";
                if (name === meanLegendLabel) return "Media";
                return name;
              },
              data: [
                "Temperatura osservata",
                ...(climateMeanAvailable ? [meanLegendLabel] : []),
              ],
            },
            {
              ...baseLegend,
              left: "center",
              right: "auto",
              bottom: 8,
              width: isVeryNarrowChart ? 290 : 312,
              itemGap: 7,
              itemWidth: 12,
              itemHeight: 6,
              textStyle: {
                ...baseLegend.textStyle,
                fontSize: isVeryNarrowChart ? 7.4 : 7.8,
              },
              formatter: (name) => {
                if (name === band50LegendLabel) return "P20–P70";
                if (name === band80LegendLabel) return "P10–P90";
                return name;
              },
              data: [
                ...(climateBand50Available
                  ? [{ name: band50LegendLabel, icon: "roundRect" }]
                  : []),
                ...(climateBand80Available
                  ? [{ name: band80LegendLabel, icon: "roundRect" }]
                  : []),
              ],
            },
          ]
        : {
            ...baseLegend,
            itemGap: 18,
            data: [
              "Temperatura osservata",
              ...(climateMeanAvailable ? [meanLegendLabel] : []),
              ...(climateBand50Available
                ? [{ name: band50LegendLabel, icon: "roundRect" }]
                : []),
              ...(climateBand80Available
                ? [{ name: band80LegendLabel, icon: "roundRect" }]
                : []),
            ],
          };
      const tempGrid = isMobileChart
        ? mobileStandardGrid
        : { ...gridWithLegend, bottom: 88 };
      return {
        ...common,
        title: chartTitle("Temperatura"),
        grid: tempGrid,
        tooltip: {
          ...tooltipCommon,
          formatter: (params) => {
            const validParams = (Array.isArray(params) ? params : []).filter(
              (item) => {
                const name = String(item?.seriesName || "");
                return (
                  !name.startsWith("__") &&
                  name !== band50LegendLabel &&
                  name !== band80LegendLabel &&
                  Number.isFinite(n(item?.data?.[1]))
                );
              },
            );
            const timestamp = Number(
              (Array.isArray(params) ? params : [])
                .map((item) => Number(item?.data?.[0]))
                .find(Number.isFinite),
            );
            if (!validParams.length && !Number.isFinite(timestamp)) return "";
            const time = Number.isFinite(timestamp)
              ? formatSummaryTimestamp(timestamp, mode)
              : "";
            const lines = time ? [time] : [];
            const findParam = (seriesName) =>
              validParams.find(
                (item) => item?.seriesName === seriesName,
              );
            // Ordine intenzionale del tooltip:
            // 1. dato osservato
            // 2. riferimento climatico
            // 3. fasce climatiche
            const observedItem = findParam("Temperatura osservata");
            const meanItem = findParam(meanLegendLabel);
            for (const item of [observedItem, meanItem]) {
              if (!item) continue;
              const value = n(item?.data?.[1]);
              if (!Number.isFinite(value)) continue;
              lines.push(
                `${item.marker}${item.seriesName}: ${value.toFixed(1)} °C`,
              );
            }
            const findBandValues = (lowerPairs, upperPairs) => {
              if (!Number.isFinite(timestamp)) return null;
              const index = lowerPairs.findIndex(
                (point) => Number(point?.[0]) === timestamp,
              );
              if (index < 0) return null;
              const lower = n(lowerPairs?.[index]?.[1]);
              const upper = n(upperPairs?.[index]?.[1]);
              if (!Number.isFinite(lower) || !Number.isFinite(upper)) {
                return null;
              }
              return { lower, upper };
            };
            if (climateBand50Available) {
              const band = findBandValues(climateP25, climateP75);
              if (band) {
                lines.push(
                  `<span style="display:inline-block;margin-right:6px;border-radius:2px;width:10px;height:7px;background:rgba(71,85,105,.28);"></span>` +
                    `20°–70° percentile: ${band.lower.toFixed(1)}–${band.upper.toFixed(1)} °C`,
                );
              }
            }
            if (climateBand80Available) {
              const band = findBandValues(climateP10, climateP90);
              if (band) {
                lines.push(
                  `<span style="display:inline-block;margin-right:6px;border-radius:2px;width:10px;height:7px;background:rgba(148,163,184,.18);"></span>` +
                    `10°–90° percentile: ${band.lower.toFixed(1)}–${band.upper.toFixed(1)} °C`,
                );
              }
            }
            return lines.join("<br/>");
          },
        },
        legend: tempLegend,
        yAxis: leftAxis("°C", {
          min: axis.min,
          max: axis.max,
          interval: axis.interval,
        }),
        series: [
          ...(climateBand80Available
            ? [
                {
                  name: "__Fascia P10 base",
                  type: "line",
                  data: chartPairs(climateP10),
                  stack: "climatology-band-80",
                  showSymbol: false,
                  connectNulls: false,
                  smooth: false,
                  silent: true,
                  tooltip: { show: false },
                  lineStyle: { width: 0, opacity: 0 },
                  areaStyle: { opacity: 0 },
                  itemStyle: { opacity: 0 },
                  emphasis: { disabled: true },
                  z: 0,
                },
                {
                  name: band80LegendLabel,
                  type: "line",
                  data: chartPairs(climateBand80Delta),
                  stack: "climatology-band-80",
                  showSymbol: false,
                  connectNulls: false,
                  smooth: false,
                  silent: true,
                  tooltip: { show: false },
                  lineStyle: { width: 0, opacity: 0 },
                  areaStyle: {
                    color: "rgba(102, 156, 194, 0.13)",
                    opacity: 1,
                  },
                  itemStyle: { color: "rgba(102, 156, 194, 0.19)" },
                  emphasis: { disabled: true },
                  z: 0,
                },
              ]
            : []),
          ...(climateBand50Available
            ? [
                {
                  name: "__Fascia P25 base",
                  type: "line",
                  data: chartPairs(climateP25),
                  stack: "climatology-band-50",
                  showSymbol: false,
                  connectNulls: false,
                  smooth: false,
                  silent: true,
                  tooltip: { show: false },
                  lineStyle: { width: 0, opacity: 0 },
                  areaStyle: { opacity: 0 },
                  itemStyle: { opacity: 0 },
                  emphasis: { disabled: true },
                  z: 1,
                },
                {
                  name: band50LegendLabel,
                  type: "line",
                  data: chartPairs(climateBand50Delta),
                  stack: "climatology-band-50",
                  showSymbol: false,
                  connectNulls: false,
                  smooth: false,
                  silent: true,
                  tooltip: { show: false },
                  lineStyle: { width: 0, opacity: 0 },
                  areaStyle: {
                    color: "rgba(53, 117, 165, 0.18)",
                    opacity: 1,
                  },
                  itemStyle: { color: "rgba(53, 117, 165, 0.24)" },
                  emphasis: { disabled: true },
                  z: 1,
                },
              ]
            : []),
          ...(climateMeanAvailable
            ? [
                {
                  name: meanLegendLabel,
                  type: "line",
                  data: chartPairs(climateMean),
                  showSymbol: false,
                  connectNulls: false,
                  smooth: false,
                  sampling: "lttb",
                  lineStyle: {
                    width: 2.0,
                    color: "#64748b",
                    type: "dashed",
                    opacity: 0.95,
                  },
                  itemStyle: { color: "#64748b" },
                  emphasis: { focus: "series" },
                  z: 3,
                },
              ]
            : []),
          {
            name: "Temperatura osservata",
            type: "line",
            data: chartPairs(data.temp),
            showSymbol: false,
            connectNulls: false,
            smooth: false,
            sampling: "lttb",
            lineStyle: { width: 2.8, color: "#df7449" },
            itemStyle: { color: "#df7449" },
            emphasis: { focus: "series" },
            z: 5,
            ...(dayBoundaryMarkLine ? { markLine: dayBoundaryMarkLine } : {}),
          },
          ...(pulseTemp ? [pulseTemp] : []),
        ],
      };
    }
    if (groupKey === "rain") {
      const rainStepLabel =
        mode === "day" || mode === "week"
          ? "Pioggia 15 min (mm)"
          : "Pioggia oraria (mm)";
      const rainAxisLabel =
        mode === "day" || mode === "week"
          ? "mm/15m"
          : "mm/h";
      const climateMean = Array.isArray(
        rainClimatologyData?.rainCum,
      )
        ? rainClimatologyData.rainCum
        : [];
      const climateP10 = Array.isArray(rainClimatologyData?.rainCumP10)
        ? rainClimatologyData.rainCumP10
        : [];
      const climateP20 = Array.isArray(rainClimatologyData?.rainCumP20)
        ? rainClimatologyData.rainCumP20
        : [];
      const climateP70 = Array.isArray(rainClimatologyData?.rainCumP70)
        ? rainClimatologyData.rainCumP70
        : [];
      const climateP90 = Array.isArray(rainClimatologyData?.rainCumP90)
        ? rainClimatologyData.rainCumP90
        : [];
      const showRainClimate =
        mode !== "day" &&
        !!rainClimatologyData;
      const climateMeanAvailable =
        showRainClimate &&
        climateMean.some((point) =>
          Number.isFinite(n(point?.[1])),
        );
      const climateBand50Available =
        showRainClimate &&
        climateP20.some((point) =>
          Number.isFinite(n(point?.[1])),
        ) &&
        climateP70.some((point) =>
          Number.isFinite(n(point?.[1])),
        );
      const climateBand80Available =
        showRainClimate &&
        climateP10.some((point) =>
          Number.isFinite(n(point?.[1])),
        ) &&
        climateP90.some((point) =>
          Number.isFinite(n(point?.[1])),
        );
      const climateBand50Delta =
        climateBand50Available
          ? climateP70.map((point, index) => {
              const timestamp = Number(point?.[0]);
              const upper = n(point?.[1]);
              const lower = n(climateP20?.[index]?.[1]);
              return [
                timestamp,
                Number.isFinite(upper) &&
                Number.isFinite(lower)
                  ? Math.max(0, upper - lower)
                  : null,
              ];
            })
          : [];
      const climateBand80Delta =
        climateBand80Available
          ? climateP90.map((point, index) => {
              const timestamp = Number(point?.[0]);
              const upper = n(point?.[1]);
              const lower = n(climateP10?.[index]?.[1]);
              return [
                timestamp,
                Number.isFinite(upper) &&
                Number.isFinite(lower)
                  ? Math.max(0, upper - lower)
                  : null,
              ];
            })
          : [];
      const meanLegendLabel = "Media climatica 1991–2020";
      const band50LegendLabel = "20°–70° percentile";
      const band80LegendLabel = "10°–90° percentile";
      const pulseRain = showRealtimePulse
        ? makeRealtimePulseSeries(
            data.rainH,
            data.latestTimestamp,
            0,
            rainStepLabel,
          )
        : null;
      const pulseCum = showRealtimePulse
        ? makeRealtimePulseSeries(
            data.rainCum,
            data.latestTimestamp,
            1,
            "Cumulata osservata (mm)",
          )
        : null;
      const legendData = [
        rainStepLabel,
        "Cumulata osservata (mm)",
        ...(climateMeanAvailable
          ? [meanLegendLabel]
          : []),
        ...(climateBand50Available
          ? [band50LegendLabel]
          : []),
        ...(climateBand80Available
          ? [band80LegendLabel]
          : []),
      ];
      const rainLegend = isMobileChart
        ? {
            ...baseLegend,
            bottom: 7,
            width: isVeryNarrowChart ? 318 : 348,
            itemGap: 7,
            itemWidth: 12,
            itemHeight: 6,
            textStyle: {
              ...baseLegend.textStyle,
              fontSize: isVeryNarrowChart ? 7.6 : 8,
            },
            formatter: (name) => {
              if (name === rainStepLabel) {
                return mode === "month"
                  ? "Pioggia oraria"
                  : "Pioggia 15 min";
              }
              if (name === "Cumulata osservata (mm)") {
                return "Cumulata";
              }
              if (name === meanLegendLabel) {
                return "Media 1991–2020";
              }
              if (name === band50LegendLabel) return "P20–P70";
              if (name === band80LegendLabel) return "P10–P90";
              return name;
            },
            data: legendData,
          }
        : {
            ...baseLegend,
            data: legendData,
          };
      return {
        ...common,
        title: chartTitle("Precipitazioni"),
        grid: gridWithLegend,
        tooltip: {
          ...tooltipCommon,
          formatter: (params) => {
            const validParams = (Array.isArray(params) ? params : [])
              .filter(
                (item) =>
                  Number.isFinite(n(item?.data?.[1])) &&
                  !String(item?.seriesName || "").startsWith("__"),
              );
            if (!validParams.length) return "";
            const timestamp =
              Number(validParams[0]?.data?.[0]);
            const time = Number.isFinite(timestamp)
              ? formatSummaryTimestamp(timestamp, mode)
              : "";
            const lines = time ? [time] : [];
            const findParam = (seriesName) =>
              validParams.find(
                (item) => item?.seriesName === seriesName,
              );
            // Prima sempre i dati realmente rilevati.
            const observedStepItem = findParam(rainStepLabel);
            const observedCumItem = findParam(
              "Cumulata osservata (mm)",
            );
            const climateMeanItem = findParam(
              meanLegendLabel,
            );
            for (const item of [
              observedStepItem,
              observedCumItem,
              climateMeanItem,
            ]) {
              if (!item) continue;
              const value = n(item?.data?.[1]);
              if (!Number.isFinite(value)) continue;
              lines.push(
                `${item.marker}${item.seriesName}: ${value.toFixed(1)} mm`,
              );
            }
            // Nel giornaliero nessun dato climatologico:
            // la climatologia disponibile è giornaliera, non intragiornaliera.
            if (mode !== "day" && Number.isFinite(timestamp)) {
              const findValue = (pairs) => {
                const point = (Array.isArray(pairs) ? pairs : [])
                  .find(
                    (candidate) =>
                      Number(candidate?.[0]) === timestamp,
                  );
                const value = n(point?.[1]);
                return Number.isFinite(value) ? value : null;
              };
              const p20 = findValue(climateP20);
              const p70 = findValue(climateP70);
              const p10 = findValue(climateP10);
              const p90 = findValue(climateP90);
              if (
                climateBand50Available &&
                Number.isFinite(p20) &&
                Number.isFinite(p70)
              ) {
                lines.push(
                  `<span style="display:inline-block;margin-right:6px;border-radius:2px;width:10px;height:7px;background:rgba(71,85,105,.28);"></span>` +
                    `20°–70° percentile: ${p20.toFixed(1)}–${p70.toFixed(1)} mm`,
                );
              }
              if (
                climateBand80Available &&
                Number.isFinite(p10) &&
                Number.isFinite(p90)
              ) {
                lines.push(
                  `<span style="display:inline-block;margin-right:6px;border-radius:2px;width:10px;height:7px;background:rgba(148,163,184,.18);"></span>` +
                    `10°–90° percentile: ${p10.toFixed(1)}–${p90.toFixed(1)} mm`,
                );
              }
            }
            return lines.join("<br/>");
          },
        },
        legend: rainLegend,
        yAxis: [
          leftAxis(rainAxisLabel),
          rightAxis("mm cum."),
        ],
        series: [
          {
            name: rainStepLabel,
            type: "bar",
            data: chartPairs(data.rainH),
            yAxisIndex: 0,
            barMaxWidth: mode === "day" ? 12 : 10,
            itemStyle: {
              color: "#38bdf8",
              borderRadius: [3, 3, 0, 0],
            },
            ...(dayBoundaryMarkLine
              ? { markLine: dayBoundaryMarkLine }
              : {}),
            z: 5,
          },
          ...(climateBand80Available
            ? [
                {
                  name: "__Pioggia P10 base",
                  type: "line",
                  data: chartPairs(climateP10),
                  yAxisIndex: 1,
                  stack: "rain-band-80",
                  showSymbol: false,
                  connectNulls: false,
                  smooth: false,
                  silent: true,
                  tooltip: { show: false },
                  lineStyle: {
                    width: 0,
                    opacity: 0,
                  },
                  areaStyle: {
                    opacity: 0,
                  },
                  itemStyle: {
                    opacity: 0,
                  },
                  emphasis: {
                    disabled: true,
                  },
                  z: 0,
                },
                {
                  name: band80LegendLabel,
                  type: "line",
                  data: chartPairs(climateBand80Delta),
                  yAxisIndex: 1,
                  stack: "rain-band-80",
                  showSymbol: false,
                  connectNulls: false,
                  smooth: false,
                  silent: true,
                  tooltip: { show: false },
                  lineStyle: {
                    width: 0,
                    opacity: 0,
                  },
                  areaStyle: {
                    color: "rgba(102, 156, 194, 0.13)",
                    opacity: 1,
                  },
                  itemStyle: {
                    color: "rgba(102, 156, 194, 0.19)",
                  },
                  emphasis: {
                    disabled: true,
                  },
                  z: 0,
                },
              ]
            : []),
          ...(climateBand50Available
            ? [
                {
                  name: "__Pioggia P20 base",
                  type: "line",
                  data: chartPairs(climateP20),
                  yAxisIndex: 1,
                  stack: "rain-band-50",
                  showSymbol: false,
                  connectNulls: false,
                  smooth: false,
                  silent: true,
                  tooltip: { show: false },
                  lineStyle: {
                    width: 0,
                    opacity: 0,
                  },
                  areaStyle: {
                    opacity: 0,
                  },
                  itemStyle: {
                    opacity: 0,
                  },
                  emphasis: {
                    disabled: true,
                  },
                  z: 1,
                },
                {
                  name: band50LegendLabel,
                  type: "line",
                  data: chartPairs(climateBand50Delta),
                  yAxisIndex: 1,
                  stack: "rain-band-50",
                  showSymbol: false,
                  connectNulls: false,
                  smooth: false,
                  silent: true,
                  tooltip: { show: false },
                  lineStyle: {
                    width: 0,
                    opacity: 0,
                  },
                  areaStyle: {
                    color: "rgba(53, 117, 165, 0.18)",
                    opacity: 1,
                  },
                  itemStyle: {
                    color: "rgba(53, 117, 165, 0.24)",
                  },
                  emphasis: {
                    disabled: true,
                  },
                  z: 1,
                },
              ]
            : []),
          ...(climateMeanAvailable
            ? [
                {
                  name: meanLegendLabel,
                  type: "line",
                  data: chartPairs(climateMean),
                  yAxisIndex: 1,
                  showSymbol: false,
                  connectNulls: false,
                  smooth: false,
                  sampling: "lttb",
                  lineStyle: {
                    width: 2.1,
                    color: "#64748b",
                    type: "dashed",
                    opacity: 0.95,
                  },
                  itemStyle: {
                    color: "#64748b",
                  },
                  emphasis: {
                    focus: "series",
                  },
                  z: 3,
                },
              ]
            : []),
          {
            name: "Cumulata osservata (mm)",
            type: "line",
            data: chartPairs(data.rainCum),
            yAxisIndex: 1,
            showSymbol: false,
            connectNulls: false,
            smooth: false,
            sampling: "lttb",
            lineStyle: {
              width: 2.4,
              color: "#2563eb",
            },
            itemStyle: {
              color: "#2563eb",
            },
            emphasis: {
              focus: "series",
            },
            z: 6,
          },
          ...(pulseRain ? [pulseRain] : []),
          ...(pulseCum ? [pulseCum] : []),
        ],
      };
    }
    if (groupKey === "rh") {
      const climate = fixedClimateSeries(
        climatologyData,
        "rh",
      );
      const meanLegendLabel = "Media climatica 1991–2020";
      const band50LegendLabel = "20°–70° percentile";
      const band80LegendLabel = "10°–90° percentile";
      const pulse = showRealtimePulse
        ? makeRealtimePulseSeries(
            data.rh,
            data.latestTimestamp,
            0,
            "Umidità osservata",
          )
        : null;
      const humidityLegend = isMobileChart
        ? [
            {
              ...baseLegend,
              left: "center",
              right: "auto",
              bottom: 29,
              width: isVeryNarrowChart ? 290 : 312,
              itemGap: 7,
              itemWidth: 12,
              itemHeight: 6,
              textStyle: {
                ...baseLegend.textStyle,
                fontSize: isVeryNarrowChart ? 7.4 : 7.8,
              },
              formatter: (name) => {
                if (name === "Umidità osservata") return "Umidità";
                if (name === meanLegendLabel) return "Media";
                return name;
              },
              data: [
                "Umidità osservata",
                ...(climate.meanAvailable ? [meanLegendLabel] : []),
              ],
            },
            {
              ...baseLegend,
              left: "center",
              right: "auto",
              bottom: 8,
              width: isVeryNarrowChart ? 290 : 312,
              itemGap: 7,
              itemWidth: 12,
              itemHeight: 6,
              textStyle: {
                ...baseLegend.textStyle,
                fontSize: isVeryNarrowChart ? 7.4 : 7.8,
              },
              data: [
                ...(climate.band50Available
                  ? [{ name: band50LegendLabel, icon: "roundRect" }]
                  : []),
                ...(climate.band80Available
                  ? [{ name: band80LegendLabel, icon: "roundRect" }]
                  : []),
              ],
            },
          ]
        : {
            ...baseLegend,
            itemGap: 18,
            data: [
              "Umidità osservata",
              ...(climate.meanAvailable ? [meanLegendLabel] : []),
              ...(climate.band50Available
                ? [{ name: band50LegendLabel, icon: "roundRect" }]
                : []),
              ...(climate.band80Available
                ? [{ name: band80LegendLabel, icon: "roundRect" }]
                : []),
            ],
          };
      const humidityGrid = isMobileChart
        ? mobileStandardGrid
        : { ...gridWithLegend, bottom: 88 };
      return {
        ...common,
        title: chartTitle("Umidità"),
        grid: humidityGrid,
        tooltip: {
          ...tooltipCommon,
          formatter: (params) => {
            const allParams = Array.isArray(params) ? params : [];
            const timestamp = Number(
              allParams
                .map((item) => Number(item?.data?.[0]))
                .find(Number.isFinite),
            );
            if (!Number.isFinite(timestamp)) return "";
            const time = formatSummaryTimestamp(timestamp, mode);
            const lines = time ? [time] : [];
            const findValue = (seriesName) => {
              const item = allParams.find(
                (candidate) =>
                  candidate?.seriesName === seriesName &&
                  Number.isFinite(n(candidate?.data?.[1])),
              );
              if (!item) return null;
              return {
                marker: item.marker,
                value: n(item.data[1]),
              };
            };
            const observed = findValue("Umidità osservata");
            const mean = findValue(meanLegendLabel);
            if (observed) {
              lines.push(
                `${observed.marker}Umidità osservata: ${observed.value.toFixed(1)}%`,
              );
            }
            if (mean) {
              lines.push(
                `${mean.marker}Media climatica 1991–2020: ${mean.value.toFixed(1)}%`,
              );
            }
            const bandAt = (lowerPairs, upperPairs) => {
              const index = lowerPairs.findIndex(
                (point) => Number(point?.[0]) === timestamp,
              );
              if (index < 0) return null;
              const lower = n(lowerPairs?.[index]?.[1]);
              const upper = n(upperPairs?.[index]?.[1]);
              return Number.isFinite(lower) && Number.isFinite(upper)
                ? { lower, upper }
                : null;
            };
            if (climate.band50Available) {
              const band = bandAt(climate.p25, climate.p75);
              if (band) {
                lines.push(
                  `<span style="display:inline-block;margin-right:6px;border-radius:2px;width:10px;height:7px;background:rgba(71,85,105,.28);"></span>` +
                    `20°–70° percentile: ${band.lower.toFixed(1)}–${band.upper.toFixed(1)}%`,
                );
              }
            }
            if (climate.band80Available) {
              const band = bandAt(climate.p10, climate.p90);
              if (band) {
                lines.push(
                  `<span style="display:inline-block;margin-right:6px;border-radius:2px;width:10px;height:7px;background:rgba(148,163,184,.18);"></span>` +
                    `10°–90° percentile: ${band.lower.toFixed(1)}–${band.upper.toFixed(1)}%`,
                );
              }
            }
            return lines.join("<br/>");
          },
        },
        legend: humidityLegend,
        yAxis: leftAxis("% RH", { min: 0, max: 100 }),
        series: [
          ...fixedClimateBandSeries({
            climate,
            stackPrefix: "humidity-climatology",
            band50Label: band50LegendLabel,
            band80Label: band80LegendLabel,
          }),
          ...(climate.meanAvailable
            ? [
                {
                  name: meanLegendLabel,
                  type: "line",
                  data: chartPairs(climate.mean),
                  showSymbol: false,
                  connectNulls: false,
                  smooth: false,
                  sampling: "lttb",
                  lineStyle: {
                    width: 2.0,
                    color: "#64748b",
                    type: "dashed",
                    opacity: 0.95,
                  },
                  itemStyle: { color: "#64748b" },
                  emphasis: { focus: "series" },
                  z: 3,
                },
              ]
            : []),
          {
            name: "Umidità osservata",
            type: "line",
            data: chartPairs(data.rh),
            showSymbol: false,
            connectNulls: false,
            smooth: false,
            sampling: "lttb",
            lineStyle: { width: 2.5, color: "#06b6d4" },
            itemStyle: { color: "#06b6d4" },
            emphasis: { focus: "series" },
            z: 5,
            ...(dayBoundaryMarkLine
              ? { markLine: dayBoundaryMarkLine }
              : {}),
          },
          ...(pulse ? [pulse] : []),
        ],
      };
    }
    if (groupKey === "wind") {
      const climate = fixedClimateSeries(
        climatologyData,
        "wind",
      );
      const meanLegendLabel = "Media climatica 1991–2020";
      const band50LegendLabel = "20°–70° percentile";
      const band80LegendLabel = "10°–90° percentile";
      const pulseWind = showRealtimePulse
        ? makeRealtimePulseSeries(
            data.wind,
            data.latestTimestamp,
            0,
            "Vento medio (km/h)",
          )
        : null;
      const pulseGust = showRealtimePulse
        ? makeRealtimePulseSeries(
            data.gust,
            data.latestTimestamp,
            0,
            "Raffiche (km/h)",
          )
        : null;
      const pulseDir = showRealtimePulse
        ? makeRealtimePulseSeries(
            data.dirMean,
            data.latestTimestamp,
            1,
            "Direzione",
          )
        : null;
      const windLegend = isMobileChart
        ? [
            {
              ...baseLegend,
              left: "center",
              right: "auto",
              bottom: 29,
              width: isVeryNarrowChart ? 326 : 352,
              itemGap: 8,
              itemWidth: 12,
              itemHeight: 7,
              textStyle: {
                ...baseLegend.textStyle,
                fontSize: isVeryNarrowChart ? 7.4 : 8,
              },
              formatter: (name) => {
                if (name === "Vento medio (km/h)") return "Vento";
                if (name === "Raffiche (km/h)") return "Raffiche";
                if (name === "Direzione") return "Dir.";
                if (name === meanLegendLabel) return "Media";
                return name;
              },
              data: [
                "Vento medio (km/h)",
                "Raffiche (km/h)",
                "Direzione",
                ...(climate.meanAvailable ? [meanLegendLabel] : []),
              ],
            },
            {
              ...baseLegend,
              left: "center",
              right: "auto",
              bottom: 8,
              width: isVeryNarrowChart ? 290 : 312,
              itemGap: 7,
              itemWidth: 12,
              itemHeight: 6,
              textStyle: {
                ...baseLegend.textStyle,
                fontSize: isVeryNarrowChart ? 7.4 : 7.8,
              },
              data: [
                ...(climate.band50Available
                  ? [{ name: band50LegendLabel, icon: "roundRect" }]
                  : []),
                ...(climate.band80Available
                  ? [{ name: band80LegendLabel, icon: "roundRect" }]
                  : []),
              ],
            },
          ]
        : {
            ...baseLegend,
            itemGap: 15,
            data: [
              "Vento medio (km/h)",
              "Raffiche (km/h)",
              "Direzione",
              ...(climate.meanAvailable ? [meanLegendLabel] : []),
              ...(climate.band50Available
                ? [{ name: band50LegendLabel, icon: "roundRect" }]
                : []),
              ...(climate.band80Available
                ? [{ name: band80LegendLabel, icon: "roundRect" }]
                : []),
            ],
          };
      const windGrid = isMobileChart
        ? mobileStandardGrid
        : { ...gridWithLegend, bottom: 88 };
      return {
        ...common,
        title: chartTitle(
          isMobileChart
            ? "Vento, raffiche e direzione"
            : "Vento medio, raffiche e direzione",
        ),
        grid: windGrid,
        tooltip: {
          trigger: "axis",
          triggerOn: "mousemove|click",
          confine: true,
          axisPointer: hoverAxisPointer,
          formatter: (params) => {
            const allParams = Array.isArray(params) ? params : [];
            const timestamp = Number(
              allParams
                .map((item) => Number(item?.data?.[0]))
                .find(Number.isFinite),
            );
            if (!Number.isFinite(timestamp)) return "";
            const time = formatSummaryTimestamp(timestamp, mode);
            const lines = time ? [time] : [];
            const findValue = (seriesName) => {
              const item = allParams.find(
                (candidate) =>
                  candidate?.seriesName === seriesName &&
                  Number.isFinite(n(candidate?.data?.[1])),
              );
              if (!item) return null;
              return {
                marker: item.marker,
                value: n(item.data[1]),
              };
            };
            const observedWind = findValue("Vento medio (km/h)");
            const gust = findValue("Raffiche (km/h)");
            const direction = findValue("Direzione");
            const mean = findValue(meanLegendLabel);
            if (observedWind) {
              lines.push(
                `${observedWind.marker}Vento medio osservato: ${observedWind.value.toFixed(1)} km/h`,
              );
            }
            if (gust) {
              lines.push(
                `${gust.marker}Raffiche: ${gust.value.toFixed(1)} km/h`,
              );
            }
            if (direction) {
              lines.push(
                `${direction.marker}Direzione: ${degToCardinal8(direction.value)}`,
              );
            }
            if (mean) {
              lines.push(
                `${mean.marker}Media climatica 1991–2020: ${mean.value.toFixed(1)} km/h`,
              );
            }
            const bandAt = (lowerPairs, upperPairs) => {
              const index = lowerPairs.findIndex(
                (point) => Number(point?.[0]) === timestamp,
              );
              if (index < 0) return null;
              const lower = n(lowerPairs?.[index]?.[1]);
              const upper = n(upperPairs?.[index]?.[1]);
              return Number.isFinite(lower) && Number.isFinite(upper)
                ? { lower, upper }
                : null;
            };
            if (climate.band50Available) {
              const band = bandAt(climate.p25, climate.p75);
              if (band) {
                lines.push(
                  `<span style="display:inline-block;margin-right:6px;border-radius:2px;width:10px;height:7px;background:rgba(71,85,105,.28);"></span>` +
                    `20°–70° percentile: ${band.lower.toFixed(1)}–${band.upper.toFixed(1)} km/h`,
                );
              }
            }
            if (climate.band80Available) {
              const band = bandAt(climate.p10, climate.p90);
              if (band) {
                lines.push(
                  `<span style="display:inline-block;margin-right:6px;border-radius:2px;width:10px;height:7px;background:rgba(148,163,184,.18);"></span>` +
                    `10°–90° percentile: ${band.lower.toFixed(1)}–${band.upper.toFixed(1)} km/h`,
                );
              }
            }
            return lines.join("<br/>");
          },
        },
        legend: windLegend,
        yAxis: [
          leftAxis("km/h"),
          {
            ...rightAxis("Dir"),
            min: 0,
            max: 360,
            interval: 45,
            axisLabel: {
              fontSize: isMobileChart ? 10 : 12,
              formatter: (value) => degToCardinal8(value),
            },
          },
        ],
        series: [
          ...fixedClimateBandSeries({
            climate,
            stackPrefix: "wind-climatology",
            yAxisIndex: 0,
            band50Label: band50LegendLabel,
            band80Label: band80LegendLabel,
          }),
          ...(climate.meanAvailable
            ? [
                {
                  name: meanLegendLabel,
                  type: "line",
                  data: chartPairs(climate.mean),
                  yAxisIndex: 0,
                  showSymbol: false,
                  connectNulls: false,
                  smooth: false,
                  sampling: "lttb",
                  lineStyle: {
                    width: 2.0,
                    color: "#64748b",
                    type: "dashed",
                    opacity: 0.95,
                  },
                  itemStyle: { color: "#64748b" },
                  emphasis: { focus: "series" },
                  z: 3,
                },
              ]
            : []),
          {
            name: "Vento medio (km/h)",
            type: "line",
            data: chartPairs(data.wind),
            showSymbol: false,
            connectNulls: false,
            smooth: false,
            sampling: "lttb",
            yAxisIndex: 0,
            lineStyle: { width: 2.5, color: "#8b5cf6" },
            itemStyle: { color: "#8b5cf6" },
            emphasis: { focus: "series" },
            z: 5,
            ...(dayBoundaryMarkLine
              ? { markLine: dayBoundaryMarkLine }
              : {}),
          },
          {
            name: "Raffiche (km/h)",
            type: "line",
            data: chartPairs(data.gust),
            showSymbol: false,
            connectNulls: false,
            smooth: false,
            sampling: "lttb",
            yAxisIndex: 0,
            lineStyle: { width: 2.1, color: "#f59e0b" },
            itemStyle: { color: "#f59e0b" },
            emphasis: { focus: "series" },
            z: 5,
          },
          {
            name: "Direzione",
            type: "scatter",
            data: chartPairs(data.dirMean),
            yAxisIndex: 1,
            symbolSize: 5,
            itemStyle: { color: "#334155" },
            z: 6,
          },
          ...(pulseWind ? [pulseWind] : []),
          ...(pulseGust ? [pulseGust] : []),
          ...(pulseDir ? [pulseDir] : []),
        ],
      };
    }
    if (groupKey === "press") {
      const climate = fixedClimateSeries(climatologyData, "press");
      const meanLabel = "Media climatica 1991–2020";
      const band50Label = "25°–75° percentile";
      const band80Label = "10°–90° percentile";
      const mm = minMaxFrom(data.press) || { min: 1010, max: 1020 };
      const climateValues = [...climate.p10, ...climate.p90]
        .map((point) => n(point?.[1]))
        .filter(Number.isFinite);
      const axis = axisNice(
        Math.min(mm.min, ...(climateValues.length ? climateValues : [mm.min])) - 1,
        Math.max(mm.max, ...(climateValues.length ? climateValues : [mm.max])) + 1,
        6,
      );
      const legendData = [
        "Pressione osservata (hPa)",
        ...(climate.meanAvailable ? [meanLabel] : []),
        ...(climate.band50Available ? [band50Label] : []),
        ...(climate.band80Available ? [band80Label] : []),
      ];
      const pulse = showRealtimePulse
        ? makeRealtimePulseSeries(data.press, data.latestTimestamp, 0, "Pressione osservata (hPa)")
        : null;
      return {
        ...common,
        title: chartTitle("Pressione"),
        grid: climate.meanAvailable ? gridWithLegend : gridNoLegend,
        legend: climate.meanAvailable ? { ...baseLegend, data: legendData } : undefined,
        tooltip: tooltipCommon,
        yAxis: leftAxis("hPa", {
          min: axis.min,
          max: axis.max,
          interval: axis.interval,
        }),
        series: [
          ...fixedClimateBandSeries({
            climate,
            stackPrefix: "press",
            band50Label,
            band80Label,
          }),
          ...(climate.meanAvailable
            ? [{
                name: meanLabel,
                type: "line",
                data: chartPairs(climate.mean),
                showSymbol: false,
                connectNulls: false,
                smooth: false,
                sampling: "lttb",
                lineStyle: { width: 2, color: "#64748b", type: "dashed", opacity: 0.95 },
                itemStyle: { color: "#64748b" },
                emphasis: { focus: "series" },
                z: 3,
              }]
            : []),
          {
            name: "Pressione osservata (hPa)",
            type: "line",
            data: chartPairs(data.press),
            showSymbol: false,
            connectNulls: false,
            smooth: false,
            sampling: "lttb",
            lineStyle: { width: 2.3, color: "#2563eb" },
            itemStyle: { color: "#2563eb" },
            emphasis: { focus: "series" },
            z: 5,
            ...(dayBoundaryMarkLine ? { markLine: dayBoundaryMarkLine } : {}),
          },
          ...(pulse ? [pulse] : []),
        ],
      };
    }
    if (groupKey === "uv") {
      const pulse = showRealtimePulse
        ? makeRealtimePulseSeries(
            data.uv,
            data.latestTimestamp,
            0,
            "Indice UV",
          )
        : null;
      return {
        ...common,
        title: chartTitle("Indice UV"),
        grid: gridNoLegend,
        tooltip: tooltipCommon,
        yAxis: leftAxis("UV", { min: 0 }),
        series: [
          {
            name: "Indice UV",
            type: "line",
            data: chartPairs(data.uv),
            showSymbol: false,
            connectNulls: false,
            smooth: false,
            sampling: "lttb",
            lineStyle: { width: 2.3, color: "#7c3aed" },
            itemStyle: { color: "#7c3aed" },
            emphasis: { focus: "series" },
            ...(dayBoundaryMarkLine ? { markLine: dayBoundaryMarkLine } : {}),
          },
          ...(pulse ? [pulse] : []),
        ],
      };
    }
    const pulse = showRealtimePulse
      ? makeRealtimePulseSeries(
          data.solar,
          data.latestTimestamp,
          0,
          "Radiazione solare (W/m²)",
        )
      : null;
    return {
      ...common,
      title: chartTitle("Radiazione solare"),
      grid: gridNoLegend,
      tooltip: tooltipCommon,
      yAxis: leftAxis("W/m²", { min: 0 }),
      series: [
        {
          name: "Radiazione solare (W/m²)",
          type: "line",
          data: chartPairs(data.solar),
          showSymbol: false,
          connectNulls: false,
          smooth: false,
          sampling: "lttb",
          lineStyle: { width: 2.3, color: "#f59e0b" },
            itemStyle: { color: "#f59e0b" },
            emphasis: { focus: "series" },
          ...(dayBoundaryMarkLine ? { markLine: dayBoundaryMarkLine } : {}),
        },
        ...(pulse ? [pulse] : []),
      ],
    };
  }, [
    bounds.endISO,
    bounds.startISO,
    climatologyData,
    data,
    groupKey,
    isMobileChart,
    isVeryNarrowChart,
    mode,
    rainClimatologyData,
    showRealtimePulse,
  ]);
  // Altezza identica per qualunque parametro selezionato.
  const chartHeight = isMobileChart
    ? (isVeryNarrowChart ? 252 : 258)
    : 345;
  return (
    <div className="periodCard" aria-label={periodTitle}>
      <div className="dataHeader">
        <div className="dataHeading"><h2>Archivio</h2><span className="archiveSource">{periodLabel}</span></div>
        <div className="dateNavigator">
          <div className="navControl navControlLeft">
            <CustomSelect value={mode} options={PERIODS} onChange={changeMode} ariaLabel="Seleziona il periodo dei dati" variant="light" />
          </div>
          {(loading || err || !data) && <div className="navControl navControlFallback"><CustomSelect value={groupKey} options={parameterOptions} onChange={setGroupKey} ariaLabel="Seleziona parametro" variant="light" /></div>}
        </div>
      </div>
      {!loading && !err && data && (
        <PeriodSummary data={data} mode={mode} selectedGroup={groupKey} onSelect={setGroupKey} />
      )}
      <section
        className="chartPanel"
        aria-label={chartView === "anomaly" ? "Anomalia climatica" : "Andamento del periodo"}
      >
        {supportsClimatology && (
          <div className="chartViewToggle" role="group" aria-label="Vista del grafico">
            <button type="button" className={`anomalyToggle ${chartView === "observed" ? "active" : ""}`} aria-pressed={chartView === "observed"} onClick={() => setChartView("observed")}>Misure</button>
            <button type="button" className={`anomalyToggle ${chartView === "anomaly" ? "active" : ""}`} aria-pressed={chartView === "anomaly"} onClick={() => setChartView("anomaly")}>Anomalia</button>
          </div>
        )}
        {chartView === "anomaly" ? (
          <ClimatologyChart
            mode={mode}
            groupKey={groupKey}
            currentData={data}
            climatologyData={activeClimatologyData}
            currentBounds={bounds}
            loading={loading || activeClimatologyLoading}
            error={activeClimatologyError}
            isMobile={isMobileChart}
            isVeryNarrow={isVeryNarrowChart}
            chartHeight={chartHeight}
          />
        ) : (
          <div className="chartArea">
            {loading && <div className="msg">Caricamento del grafico…</div>}
            {!loading && err && <div className="msg">{err}</div>}
            {!loading && !err && option && (
              <ResponsivePeriodEChart
                option={option}
                height={chartHeight}
                chartKey={`period-${mode}-${groupKey}-${isMobileChart ? "mobile" : "desktop"}-${activeClimatologyData ? "clim" : "base"}`}
              />
            )}
            {!loading &&
              !err &&
              supportsClimatology &&
              activeClimatologyLoading && (
                <div className="climatologyStatus">Caricamento climatologia…</div>
              )}
          </div>
        )}
      </section>
      {supportsRainClimatology &&
        !loading &&
        !err &&
        precipHistoryError && (
          <div
            style={{
              margin: "-8px 20px 14px",
              fontSize: "10px",
              fontWeight: 750,
              color: "#64748b",
              textAlign: "center",
            }}
          >
            {precipHistoryError}
          </div>
        )}
      {supportsClimatology &&
        !loading &&
        !err &&
        data &&
        activeClimatologyData &&
        !activeClimatologyError && (
          <AnomalySummaryPanel
            mode={mode}
            groupKey={groupKey}
            currentData={data}
            climatologyData={activeClimatologyData}
            currentBounds={bounds}
          />
        )}
      <style jsx>{`
        .periodCard {
          border: 1px solid #dbe5ef;
          border-radius: 24px;
          background: #fff;
          box-shadow: 0 12px 34px rgba(15, 23, 42, 0.075);
          overflow: hidden;
        }
        .dataHeader {
          padding: 16px 24px 14px;
          display: grid;
          justify-items: center;
          gap: 0;
          border-bottom: 1px solid #e7edf4;
          background:
            radial-gradient(480px 110px at 50% -55%, rgba(37, 99, 235, 0.09), transparent 72%),
            linear-gradient(180deg, #ffffff, #fbfdff);
          text-align: center;
        }
        .dataHeader h2 {
          margin: 0;
          font-size: 24px;
          font-weight: 950;
          line-height: 1.08;
          letter-spacing: -0.025em;
          color: #0b1f45;
        }
        .dateNavigator {
          position: relative;
          z-index: 100;
          min-height: 84px;
          padding: 11px 20px;
          display: grid;
          grid-template-columns: 220px minmax(0, 1fr) 220px;
          align-items: center;
          gap: 12px;
          background:
            radial-gradient(520px 120px at 50% -35%, rgba(55, 145, 255, 0.45), transparent 70%),
            linear-gradient(100deg, #0758c9, #06439a 58%, #06377c);
          color: #fff;
        }
        .navControl {
          min-width: 0;
          display: grid;
          gap: 5px;
          position: relative;
          z-index: 2;
        }
        .navControlLeft {
          grid-column: 1;
          justify-self: start;
          width: 190px;
        }
        .navControlRight {
          grid-column: 3;
          justify-self: end;
          width: 220px;
        }
        .navControlLabel {
          font-size: 7.5px;
          font-weight: 950;
          color: rgba(255, 255, 255, 0.72);
          text-transform: uppercase;
          letter-spacing: 0.075em;
          text-align: center;
        }
        .dateNavigatorCenter {
          position: absolute;
          left: 50%;
          top: 50%;
          transform: translate(-50%, -50%);
          min-width: 0;
          display: flex;
          align-items: center;
          justify-content: center;
          z-index: 1;
        }
        .dateText {
          min-width: 270px;
          display: grid;
          justify-items: center;
          text-align: center;
        }
        .dateText strong {
          font-size: 13px;
          font-weight: 950;
          text-transform: capitalize;
        }
        .chartPanel {
          position: relative;
          z-index: 1;
          margin: 0 20px 18px;
          overflow: hidden;
          border: 1px solid #dce5ef;
          border-radius: 18px;
          background: #fff;
          box-shadow: 0 8px 24px rgba(15, 23, 42, 0.045);
        }
        .chartViewToggle {
          position: absolute;
          right: 14px;
          top: 13px;
          z-index: 20;
        }
        .anomalyToggle {
          min-width: 108px;
          min-height: 32px;
          padding: 6px 14px;
          border: 1px solid #d7e0ea;
          border-radius: 10px;
          background: #ffffff;
          color: #0f172a;
          font: inherit;
          font-size: 10px;
          font-weight: 900;
          line-height: 1;
          cursor: pointer;
          box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
          transition:
            border-color 120ms ease,
            background 120ms ease,
            color 120ms ease,
            box-shadow 120ms ease;
        }
        .anomalyToggle:hover {
          border-color: #9db9dc;
          background: #f8fbff;
        }
        .anomalyToggle:focus-visible {
          outline: none;
          border-color: #6ea5ea;
          box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.1);
        }
        .anomalyToggle.active {
          border-color: #70a7ef;
          background: #eaf3ff;
          color: #0b5ed7;
          box-shadow:
            inset 0 0 0 1px rgba(37, 99, 235, 0.04),
            0 1px 2px rgba(15, 23, 42, 0.03);
        }
        .chartArea {
          position: relative;
          z-index: 1;
          width: 100%;
          min-width: 0;
          min-height: 0;
          padding: 0;
          box-sizing: border-box;
          background: linear-gradient(180deg, #ffffff 0%, #fbfdff 100%);
        }
        .climatologyStatus {
          position: absolute;
          right: 120px;
          top: 14px;
          z-index: 12;
          padding: 5px 8px;
          border: 1px solid #e2e8f0;
          border-radius: 8px;
          background: rgba(255, 255, 255, 0.92);
          color: #64748b;
          font-size: 8px;
          font-weight: 850;
          pointer-events: none;
        }
        .msg {
          min-height: 390px;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 20px;
          text-align: center;
          font-size: 12px;
          color: rgba(15, 23, 42, 0.66);
          font-weight: 850;
        }
        @media (max-width: 1050px) and (min-width: 721px) {
          .dateNavigator {
            grid-template-columns: 180px minmax(0, 1fr) 210px;
            gap: 10px;
            padding-left: 14px;
            padding-right: 14px;
          }
          .navControlLeft { width: 170px; }
          .navControlRight { width: 205px; }
          .dateNavigatorCenter {
            justify-content: center;
          }
          .dateText {
            min-width: 0;
          }
        }
        @media (max-width: 720px) {
          .periodCard {
            border-radius: 17px;
          }
          .dataHeader {
            padding: 11px 10px 10px;
          }
          .dataHeader h2 {
            font-size: 19px;
          }
          .dateNavigator {
            min-height: 0;
            padding: 9px 10px 10px;
            grid-template-columns: minmax(92px, 0.78fr) minmax(0, 1.45fr);
            grid-template-rows: auto auto;
            align-items: end;
            gap: 8px 10px;
          }
          .dateNavigatorCenter {
            position: static;
            transform: none;
            grid-column: 1 / -1;
            grid-row: 1;
            width: 100%;
            display: flex;
            justify-content: center;
          }
          .navControlLeft {
            grid-column: 1;
            grid-row: 2;
            width: 100%;
            justify-self: stretch;
          }
          .navControlRight {
            grid-column: 2;
            grid-row: 2;
            width: 100%;
            justify-self: stretch;
          }
          .navControl {
            gap: 3px;
          }
          .navControlLabel {
            font-size: 6.5px;
            letter-spacing: 0.055em;
          }
          .dateText {
            min-width: 0;
          }
          .dateText strong {
            font-size: 12.5px;
            line-height: 1.1;
          }
          .chartPanel {
            width: auto;
            max-width: calc(100% - 16px);
            margin: 0 8px 10px;
            border-radius: 13px;
          }
          .chartViewToggle {
            right: 6px;
            top: 8px;
          }
          .anomalyToggle {
            min-width: 66px;
            min-height: 22px;
            padding: 3px 5px;
            border-radius: 7px;
            font-size: 7.6px;
          }
          .climatologyStatus {
            right: 8px;
            top: 8px;
            font-size: 7.5px;
          }
          .chartArea {
            min-height: 0;
            padding: 0;
            overflow: hidden;
          }
          .msg {
            min-height: 225px;
          }
        }
        @media (max-width: 390px) {
          .dateNavigator {
            grid-template-columns: 90px minmax(0, 1fr);
            gap: 7px;
          }
          .dateText strong {
            font-size: 11.5px;
          }
          .anomalyToggle {
            min-width: 62px;
            padding-left: 3px;
            padding-right: 3px;
            font-size: 7.2px;
          }
        }
        .periodCard { border: 1px solid #e0e8f0; border-radius: 19px; background: #fff; box-shadow: 0 6px 22px rgba(24,56,83,.06); overflow: visible; padding: 18px; }
        .dataHeader { display: flex; align-items: center; justify-content: space-between; gap: 12px; background: none; border: none; padding: 0; text-align: left; }
        .dataHeading { min-width: 0; display: grid; gap: 4px; }
        .dataHeader h2 { font-size: 23px; font-weight: 730; color: #162e45; letter-spacing: -.035em; }
        .archiveSource { font-size: 12px; color: #5e7387; font-weight: 500; }
        .dateNavigator { background: none; color: #162e45; display: flex; align-items: center; gap: 7px; min-height: 0; padding: 0; flex-shrink: 0; }
        .navControlLeft, .navControlFallback { width: 150px; }
        .dateNavigator :global(.selectButton) { min-height: 37px; border-color: #dae5ef; border-radius: 10px; background: #f2f6fa; color: #25445c; font-size: 12px; font-weight: 650; padding: 8px 27px 8px 10px; }
        .dateNavigator :global(.option.active) { background: #176f81; }
        .chartPanel { margin: 0; max-width: 100%; border: 1px solid #e0e8ef; border-radius: 12px; box-shadow: none; background: #fff; }
        .chartViewToggle { position: relative; top: auto; right: auto; display: flex; justify-content: flex-end; padding: 9px 11px 0; gap: 3px; z-index: 3; }
        .anomalyToggle { min-width: 75px; min-height: 28px; padding: 5px 12px; background: #eff4f7; border: 1px solid #e1e9ef; border-radius: 7px; color: #526d80; box-shadow: none; font-size: 11px; font-weight: 650; }
        .anomalyToggle.active { border-color: #1b6e82; background: #1b6e82; color: #fff; box-shadow: none; }
        .chartArea { background: #fff; }
        @media (max-width: 720px) { .chartViewToggle { padding: 6px 7px 0; } .anomalyToggle { min-width: 59px; min-height: 25px; padding: 4px 8px; font-size: 10px; } }
        @media (max-width: 720px) {
          .periodCard { border-radius: 16px; padding: 13px 10px; }
          .dataHeader h2 { font-size: 19px; }
          .archiveSource { font-size: 11px; }
          .dataHeader { gap: 7px; flex-wrap: wrap; }
          .navControlLeft { width: 115px; }
          .navControlFallback { width: 130px; }
          .dateNavigator { margin-left: auto; }
          .dateNavigator :global(.selectButton) { font-size: 11px; min-height: 34px; }
        }
      `}</style>
    </div>
  );
}