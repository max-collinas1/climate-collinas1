import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");
const DATA_DIR = path.join(ROOT, "public", "data");
const JSON_OUT = path.join(DATA_DIR, "protezione-civile.json");
const TODAY_IMG_OUT = path.join(DATA_DIR, "protezione-civile-oggi.jpg");
const TOMORROW_IMG_OUT = path.join(DATA_DIR, "protezione-civile-domani.jpg");
const OFFICIAL_URL = "https://www.sardegnaambiente.it/protezionecivile/";
const MAPS_URL =
  "https://www.sardegnaambiente.it/index.php?xsl=2685&s=20&v=9&c=12428&nodesc=3&n=9&bx=2&idr=1&dx=2&rl=1";
const BULLETINS_URL =
  "https://www.sardegnaambiente.it/index.php?xsl=2273&s=20&v=9&nodesc=1&c=7092";
const ZONE_CODE = "SARD-C";
const ZONE_NAME = "Bacini Montevecchio-Pischilappiu";
const HEADERS = {
  "user-agent": "MeteoCollinas/1.0 (+weather station website)",
  accept: "text/html,application/xhtml+xml,image/avif,image/webp,image/*,*/*",
};
const LEVEL_SCORE = {
  unknown: -1,
  green: 0,
  yellow: 1,
  orange: 2,
  red: 3,
};
const LEVEL_LABEL = {
  green: "Nessuna criticità",
  yellow: "Allerta gialla",
  orange: "Allerta arancione",
  red: "Allerta rossa",
  unknown: "Stato non disponibile",
};
function decodeHtml(value = "") {
  return String(value)
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&agrave;/g, "à")
    .replace(/&egrave;/g, "è")
    .replace(/&igrave;/g, "ì")
    .replace(/&ograve;/g, "ò")
    .replace(/&ugrave;/g, "ù");
}
function stripTags(value = "") {
  return decodeHtml(String(value).replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}
function absoluteUrl(base, href) {
  try {
    return new URL(href, base).toString();
  } catch {
    return null;
  }
}
async function fetchResponse(url, accept = HEADERS.accept) {
  const response = await fetch(url, {
    headers: {
      ...HEADERS,
      accept,
    },
    redirect: "follow",
    cache: "no-store",
    signal: AbortSignal.timeout(25000),
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} - ${url}`);
  }
  return response;
}
function findImage(html, marker, baseUrl) {
  const tags = html.match(/<img\b[^>]*>/gi) || [];
  for (const tag of tags) {
    if (!tag.toLowerCase().includes(marker.toLowerCase())) continue;
    const srcMatch = tag.match(/\bsrc\s*=\s*["']([^"']+)["']/i);
    if (!srcMatch) continue;
    const url = absoluteUrl(baseUrl, decodeHtml(srcMatch[1]));
    if (!url) continue;
    const index = html.indexOf(tag);
    const before = html.slice(Math.max(0, index - 1600), index);
    const dateMatches = Array.from(
      stripTags(before).matchAll(/\b(\d{2}[./-]\d{2}[./-]\d{4})\b/g),
    );
    const date = dateMatches.length
      ? dateMatches[dateMatches.length - 1][1].replace(/[./]/g, "-")
      : null;
    return {
      remoteUrl: url,
      date,
    };
  }
  return null;
}
function findCriticalityDocuments(html, baseUrl) {
  const documents = new Map();
  for (const match of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const title = stripTags(match[2]);
    const url = absoluteUrl(baseUrl, decodeHtml(match[1]));
    if (!url || !/\.pdf(?:$|[?#])/i.test(url)) continue;
    if (!/(?:bollettino|avviso)\s+(?:di\s+)?criticit|\bBCR[_-]|\bAVV[_-]/i.test(title+' '+url)) continue;
    const dateMatch = (title+' '+decodeURIComponent(url)).match(/(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
    if (!dateMatch) continue;
    const date = `${dateMatch[3]}-${dateMatch[2].padStart(2,'0')}-${dateMatch[1].padStart(2,'0')}`;
    documents.set(url,{title:title||'Bollettino di criticità',url:url.replace(/^http:/i,'https:'),date,type:/avviso/i.test(title)?'alert':'bulletin'});
  }
  return [...documents.values()].sort((a,b)=>b.date.localeCompare(a.date));
}
function validAdvisory(a, now=Date.now()) {
  return !!a && ['green','yellow','orange','red'].includes(a.level) && Date.parse(a.validFrom)<=now && now<Date.parse(a.validTo)+60000;
}
function chooseAdvisory(candidates, previous, now=Date.now()) {
  const valid=candidates.filter(a=>validAdvisory(a,now));
  if(valid.length){
    const newest=valid.map(a=>a.date||'').sort().at(-1);
    const current=valid.filter(a=>(a.date||'')===newest);
    current.sort((a,b)=>LEVEL_SCORE[b.level]-LEVEL_SCORE[a.level]);
    if(validAdvisory(previous,now)&&(previous.date||'')>newest)return previous;
    return current[0];
  }
  return validAdvisory(previous,now)?previous:null;
}
function parseDateTimeItalian(day, month, year, hour, minute) {
  const y = Number(year);
  const m = Number(month);
  const d = Number(day);
  const hh = Number(hour);
  const mm = Number(minute);
  if (
    !Number.isInteger(y) ||
    !Number.isInteger(m) ||
    !Number.isInteger(d) ||
    !Number.isInteger(hh) ||
    !Number.isInteger(mm) ||
    m < 1 ||
    m > 12 ||
    d < 1 ||
    d > 31 ||
    hh < 0 ||
    hh > 23 ||
    mm < 0 ||
    mm > 59
  ) {
    return null;
  }
  const localAsUtc = Date.UTC(y, m - 1, d, hh, mm, 0, 0);
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Rome",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const offsetMs = (timestamp) => {
    const parts = formatter.formatToParts(new Date(timestamp));
    const get = (type) =>
      Number(parts.find((part) => part.type === type)?.value);
    return (
      Date.UTC(
        get("year"),
        get("month") - 1,
        get("day"),
        get("hour"),
        get("minute"),
        get("second"),
        0,
      ) - timestamp
    );
  };
  let utcTimestamp = localAsUtc - offsetMs(localAsUtc);
  utcTimestamp = localAsUtc - offsetMs(utcTimestamp);
  const result = new Date(utcTimestamp);
  return Number.isFinite(result.getTime()) ? result.toISOString() : null;
}
function normalizeCriticalityText(value = "") {
  return String(value || "")
    .normalize("NFKC")
    .replace(/\u0000/g, "")
    .replace(/[’‘]/g, "'")
    .replace(/\r/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
function extractNamedDateTime(text, label) {
  const pattern = new RegExp(
    `${label}\\s*[:\-]?\\s*(\\d{1,2})[./-](\\d{1,2})[./-](\\d{4})\\s*(?:alle?\\s+ore\\s*)?(\\d{1,2})[:.](\\d{2})`,
    "i",
  );
  const match = pattern.exec(normalizeCriticalityText(text));
  if (!match) return null;
  return parseDateTimeItalian(
    match[1],
    match[2],
    match[3],
    match[4],
    match[5],
  );
}
function extractBulletinValidity(text = "") {
  const normalized = normalizeCriticalityText(text);
  const validFrom = extractNamedDateTime(
    normalized,
    "Inizio\\s+validit(?:à|a)",
  );
  const validTo = extractNamedDateTime(
    normalized,
    "Fine\\s+validit(?:à|a)",
  );
  const alertFrom = extractNamedDateTime(
    normalized,
    "Inizio\\s+(?:validit(?:à|a)\\s+)?avviso",
  );
  const alertTo = extractNamedDateTime(
    normalized,
    "Fine\\s+(?:validit(?:à|a)\\s+)?avviso",
  );
  if (validFrom && validTo) {
    return { validFrom, validTo, alertFrom, alertTo };
  }
  const pair = /Inizio\s+validit(?:à|a)\s*[:\-]?\s*(\d{1,2})[./-](\d{1,2})[./-](\d{4})\s*(\d{1,2})[:.](\d{2})[\s\S]{0,180}?Fine\s+validit(?:à|a)\s*[:\-]?\s*(\d{1,2})[./-](\d{1,2})[./-](\d{4})\s*(\d{1,2})[:.](\d{2})/i.exec(
    normalized,
  );
  if (!pair) {
    return { validFrom, validTo, alertFrom, alertTo };
  }
  return {
    validFrom:
      validFrom ||
      parseDateTimeItalian(pair[1], pair[2], pair[3], pair[4], pair[5]),
    validTo:
      validTo ||
      parseDateTimeItalian(pair[6], pair[7], pair[8], pair[9], pair[10]),
    alertFrom,
    alertTo,
  };
}
function parsePpm(buffer) {
  let index = 0;
  const skipWhitespaceAndComments = () => {
    while (index < buffer.length) {
      const value = buffer[index];
      if (value === 35) {
        while (index < buffer.length && buffer[index] !== 10) index += 1;
        continue;
      }
      if (value === 9 || value === 10 || value === 13 || value === 32) {
        index += 1;
        continue;
      }
      break;
    }
  };
  const readToken = () => {
    skipWhitespaceAndComments();
    const start = index;
    while (index < buffer.length) {
      const value = buffer[index];
      if (
        value === 9 ||
        value === 10 ||
        value === 13 ||
        value === 32 ||
        value === 35
      ) {
        break;
      }
      index += 1;
    }
    return buffer.subarray(start, index).toString("ascii");
  };
  const magic = readToken();
  const width = Number(readToken());
  const height = Number(readToken());
  const maxValue = Number(readToken());
  if (magic !== "P6" || !width || !height || maxValue !== 255) {
    throw new Error("Formato PPM non riconosciuto");
  }
  skipWhitespaceAndComments();
  const pixels = buffer.subarray(index);
  const expected = width * height * 3;
  if (pixels.length < expected) {
    throw new Error("Immagine PPM incompleta");
  }
  return {
    width,
    height,
    pixels: pixels.subarray(0, expected),
  };
}
function parseBboxXml(xml = "") {
  const pageMatch = String(xml).match(
    /<page\b[^>]*width="([\d.]+)"[^>]*height="([\d.]+)"/i,
  );
  if (!pageMatch) {
    throw new Error("Dimensioni pagina PDF non trovate");
  }
  const words = [];
  const wordRegex =
    /<word\b[^>]*xMin="([\d.]+)"[^>]*yMin="([\d.]+)"[^>]*xMax="([\d.]+)"[^>]*yMax="([\d.]+)"[^>]*>([\s\S]*?)<\/word>/gi;
  let match;
  while ((match = wordRegex.exec(xml))) {
    words.push({
      xMin: Number(match[1]),
      yMin: Number(match[2]),
      xMax: Number(match[3]),
      yMax: Number(match[4]),
      text: decodeHtml(match[5]).replace(/<[^>]+>/g, "").trim(),
    });
  }
  return {
    width: Number(pageMatch[1]),
    height: Number(pageMatch[2]),
    words,
  };
}
function normalizeWord(value = "") {
  return String(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’']/g, "")
    .trim()
    .toLowerCase();
}
function wordCenterY(word) {
  return (word.yMin + word.yMax) / 2;
}
function officialPixelLevel(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const saturation = max - min;
  if (saturation < 45 || max < 70) return null;
  if (r >= 150 && g <= 115 && b <= 115 && r >= g * 1.45) {
    return "red";
  }
  if (
    r >= 170 &&
    g >= 65 &&
    g <= 185 &&
    b <= 115 &&
    r >= g * 1.15
  ) {
    return "orange";
  }
  if (
    r >= 170 &&
    g >= 145 &&
    b <= 125 &&
    Math.abs(r - g) <= 115
  ) {
    return "yellow";
  }
  if (
    g >= 70 &&
    g >= r * 1.25 &&
    g >= b * 1.25 &&
    r <= 135 &&
    b <= 135
  ) {
    return "green";
  }
  return null;
}
function levelFromCounts(counts, minimum = 1) {
  if ((counts.red || 0) >= minimum) return "red";
  if ((counts.orange || 0) >= minimum) return "orange";
  if ((counts.yellow || 0) >= minimum) return "yellow";
  if ((counts.green || 0) >= minimum) return "green";
  return "unknown";
}
function scanRiskCellColors(image, page, xStartPt, xEndPt, yTopPt, yBottomPt) {
  const scaleX = image.width / page.width;
  const scaleY = image.height / page.height;
  const x0 = Math.max(0, Math.floor(xStartPt * scaleX));
  const x1 = Math.min(image.width - 1, Math.ceil(xEndPt * scaleX));
  const y0 = Math.max(0, Math.floor(yTopPt * scaleY));
  const y1 = Math.min(image.height - 1, Math.ceil(yBottomPt * scaleY));
  const counts = { green: 0, yellow: 0, orange: 0, red: 0 };
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const offset = (y * image.width + x) * 3;
      const level = officialPixelLevel(
        image.pixels[offset],
        image.pixels[offset + 1],
        image.pixels[offset + 2],
      );
      if (level) counts[level] += 1;
    }
  }
  const area = Math.max(1, (x1 - x0 + 1) * (y1 - y0 + 1));
  const minimum = Math.max(18, Math.floor(area * 0.008));
  return {
    level: levelFromCounts(counts, minimum),
    counts,
  };
}
function extractZoneRiskLevels(page,image,zoneCode=ZONE_CODE){
  const ratio=image.width/image.height;
  if(Math.abs(ratio-page.width/page.height)>0.01){
    if(Math.abs(ratio-page.height/page.width)>0.01)throw Error("Dimensioni PDF incoerenti");
    page={...page,width:page.height,height:page.width};
  }
  const byY=(a,b)=>wordCenterY(a)-wordCenterY(b);
  const zones=page.words.filter(w=>/^sard-[a-g]$/.test(normalizeWord(w.text))&&w.xMin<page.width*.23).sort(byY);
  if(zones.map(w=>normalizeWord(w.text)).join()!=="sard-a,sard-b,sard-c,sard-d,sard-e,sard-f,sard-g")throw Error("Zone non identificabili");
  const idx=zones.findIndex(w=>normalizeWord(w.text)===normalizeWord(zoneCode));
  if(idx<0)throw Error("Zona assente");
  const zone=zones[idx];
  const words=page.words.filter(w=>w.xMin>zone.xMax&&w.xMax<page.width*.29);
  const labels=["idrogeologico","idraulico","temporali"].map(name=>{
    const candidates=words.filter(w=>normalizeWord(w.text)===name).sort(byY);
    if(candidates.length!==zones.length)throw Error("Righe ambigue: "+name);
    return wordCenterY(candidates[idx]);
  });
  const [a,b,c]=labels, gap=b-a;
  if(gap<5||gap>25||Math.abs(c-b-gap)>2||Math.abs(wordCenterY(zone)-b)>gap*2)throw Error("Righe non allineate");
  const trend=page.words.find(w=>normalizeWord(w.text)==="tendenza"&&w.xMin>page.width*.4&&wordCenterY(w)<wordCenterY(zones[0]));
  if(!trend)throw Error("Intestazione assente");
  const cols=page.words.filter(w=>w.xMin>zone.xMax&&w.xMax<trend.xMin&&Math.abs(wordCenterY(w)-wordCenterY(trend))<3&&/^(?:[01]?\d|2[0-3])$/.test(w.text)).map(w=>(w.xMin+w.xMax)/2).sort((a,b)=>a-b);
  if(cols.length<3)throw Error("Orari assenti");
  const step=(cols.at(-1)-cols[0])/(cols.length-1);
  if(step<10||cols.some((x,i)=>Math.abs(x-cols[0]-i*step)>step*.15))throw Error("Colonne irregolari");
  const levels=labels.map(y=>maxLevel(cols.map(x=>{
    const top=y-gap*.22,bottom=y+gap*.22,left=x+step*.1,right=x+step*.9;
    const sample=scanRiskCellColors(image,page,left,right,top,bottom);
    const area=(right-left)*(bottom-top)*image.width*image.height/(page.width*page.height);
    return sample.level==="green"&&sample.counts.green<area*.80?"unknown":sample.level;
  })));
  return {hydrogeological:levels[0],hydraulic:levels[1],thunderstorms:levels[2]};
}
function maxLevel(levels = []) {
  const normalized = levels.map((level) =>
    Object.prototype.hasOwnProperty.call(LEVEL_SCORE, level) ? level : "unknown",
  );
  for (const level of ["red", "orange", "yellow"]) {
    if (normalized.includes(level)) return level;
  }
  if (normalized.length && normalized.every((level) => level === "green")) {
    return "green";
  }
  return "unknown";
}
function riskNamesFromLevels(levels) {
  const names = [];
  if ((LEVEL_SCORE[levels.hydrogeological] ?? -1) > 0) {
    names.push("Rischio idrogeologico");
  }
  if ((LEVEL_SCORE[levels.hydraulic] ?? -1) > 0) {
    names.push("Rischio idraulico");
  }
  if ((LEVEL_SCORE[levels.thunderstorms] ?? -1) > 0) {
    names.push("Temporali");
  }
  return names;
}
async function analyzeCriticalityPdf(document) {
  const url = document?.url;
  if (!url) throw new Error("URL del bollettino non disponibile");
  const response = await fetchResponse(url, "application/pdf,*/*;q=0.8");
  const bytes = Buffer.from(await response.arrayBuffer());
  const finalUrl = response.url || url;
  const tempDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "meteo-collinas-criticita-"),
  );
  const pdfPath = path.join(tempDir, "bollettino.pdf");
  const ppmPrefix = path.join(tempDir, "pagina");
  const ppmPath = `${ppmPrefix}.ppm`;
  let normalizedText = "";
  let validity = {
    validFrom: null,
    validTo: null,
    alertFrom: null,
    alertTo: null,
  };
  let riskLevels = {
    hydrogeological: "unknown",
    hydraulic: "unknown",
    thunderstorms: "unknown",
  };
  try {
    await fs.writeFile(pdfPath, bytes);
    try {
      const { stdout: text } = await execFileAsync(
        "pdftotext",
        ["-layout", "-enc", "UTF-8", pdfPath, "-"],
        { maxBuffer: 20 * 1024 * 1024 },
      );
      normalizedText = normalizeCriticalityText(text);
      validity = extractBulletinValidity(normalizedText);
    } catch (error) {
      console.warn("Testo del bollettino non estraibile:", error.message);
      normalizedText = normalizeCriticalityText(bytes.toString("latin1"));
      validity = extractBulletinValidity(normalizedText);
    }
    try {
      const { stdout: bboxXml } = await execFileAsync(
        "pdftotext",
        ["-f","1","-l","1","-bbox-layout", pdfPath, "-"],
        { maxBuffer: 20 * 1024 * 1024 },
      );
      await execFileAsync(
        "pdftoppm",
        ["-f", "1", "-l", "1", "-singlefile", "-r", "110", pdfPath, ppmPrefix],
        { maxBuffer: 20 * 1024 * 1024 },
      );
      const image = parsePpm(await fs.readFile(ppmPath));
      const page = parseBboxXml(String(bboxXml || ""));
      riskLevels = extractZoneRiskLevels(page, image, ZONE_CODE);
    } catch (error) {
      console.warn("Colori del bollettino non estraibili:", error.message);
    }
    const allUnknown = Object.values(riskLevels).every(
      (level) => level === "unknown",
    );
    const knownLevels = Object.values(riskLevels).filter((level) =>
      ["green", "yellow", "orange", "red"].includes(level),
    );
    const level = maxLevel(Object.values(riskLevels));
    const useAlertValidity =
      level !== "green" &&
      level !== "unknown" &&
      validity.alertFrom &&
      validity.alertTo;
    return {
      sourceUrl: finalUrl,
      text: normalizedText,
      level,
      label: LEVEL_LABEL[level] || LEVEL_LABEL.unknown,
      validFrom: useAlertValidity ? validity.alertFrom : validity.validFrom,
      validTo: useAlertValidity ? validity.alertTo : validity.validTo,
      bulletinValidFrom: validity.validFrom,
      bulletinValidTo: validity.validTo,
      alertValidFrom: validity.alertFrom,
      alertValidTo: validity.alertTo,
      riskLevels,
      risks: riskNamesFromLevels(riskLevels),
    };
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
}
function buildUnknownAdvisory(document = null) {
  return {
    title: document?.title || "Bollettino di criticità non disponibile",
    url: document?.url || BULLETINS_URL,
    date: document?.date || null,
    level: "unknown",
    label: LEVEL_LABEL.unknown,
    validFrom: null,
    validTo: null,
    riskLevels: {
      hydrogeological: "unknown",
      hydraulic: "unknown",
      thunderstorms: "unknown",
    },
    risks: [],
    riskHydrogeological: null,
    riskHydraulic: null,
    riskThunderstorms: null,
    appliesToZone: null,
    detailSourceUrl: document?.url || BULLETINS_URL,
  };
}
function buildAdvisory(document, analysis) {
  const validToMs = Date.parse(analysis.validTo || "");
  const expired = Number.isFinite(validToMs) && Date.now() >= validToMs + 60000;
  if (expired || (analysis.level==="green" && !(Date.parse(analysis.validFrom)<=Date.now() && Number.isFinite(validToMs)))) {
    return buildUnknownAdvisory(document);
  }
  const levels = analysis.riskLevels;
  return {
    title: document.title,
    url: analysis.sourceUrl || document.url,
    date: document.date,
    level: analysis.level,
    label: analysis.label,
    validFrom: analysis.validFrom,
    validTo: analysis.validTo,
    bulletinValidFrom: analysis.bulletinValidFrom,
    bulletinValidTo: analysis.bulletinValidTo,
    alertValidFrom: analysis.alertValidFrom,
    alertValidTo: analysis.alertValidTo,
    riskLevels: levels,
    risks: analysis.risks,
    riskHydrogeological:
      (LEVEL_SCORE[levels.hydrogeological] ?? -1) > 0 ? true : false,
    riskHydraulic:
      (LEVEL_SCORE[levels.hydraulic] ?? -1) > 0 ? true : false,
    riskThunderstorms:
      (LEVEL_SCORE[levels.thunderstorms] ?? -1) > 0 ? true : false,
    appliesToZone: true,
    detailSourceUrl: analysis.sourceUrl || document.url,
  };
}
async function downloadImage(remoteUrl, destination) {
  const response = await fetchResponse(
    remoteUrl,
    "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8",
  );
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length < 1000) {
    throw new Error(`Immagine troppo piccola: ${remoteUrl}`);
  }
  try {
    const previousBytes = await fs.readFile(destination);
    if (previousBytes.equals(bytes)) return false;
  } catch {}
  await fs.writeFile(destination, bytes);
  return true;
}
async function readPrevious() {
  try {
    return JSON.parse(await fs.readFile(JSON_OUT, "utf8"));
  } catch {
    return null;
  }
}
function stablePayloadForComparison(value) {
  if (!value || typeof value !== "object") return null;
  const copy = JSON.parse(JSON.stringify(value));
  delete copy.updatedAt;
  delete copy.checkedAt;
  delete copy.advisoryVerifiedAt;
  return copy;
}
function sameMeaningfulPayload(a, b) {
  return (
    JSON.stringify(stablePayloadForComparison(a)) ===
    JSON.stringify(stablePayloadForComparison(b))
  );
}
function romeDateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Rome",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type) => parts.find((part) => part.type === type)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}
function addDaysToDateKey(dateKey, days) {
  const match = String(dateKey || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const date = new Date(
    Date.UTC(
      Number(match[1]),
      Number(match[2]) - 1,
      Number(match[3]) + Number(days || 0),
      12,
      0,
      0,
    ),
  );
  return date.toISOString().slice(0, 10);
}
function officialDateToKey(value) {
  const text = String(value || "").trim();
  let match = text.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (match) return `${match[3]}-${match[2]}-${match[1]}`;
  match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? text : null;
}
function keyToItalianDate(value) {
  const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? `${match[3]}-${match[2]}-${match[1]}` : null;
}
function reconcileOfficialMaps(todaySource, tomorrowSource) {
  const currentKey = romeDateKey();
  const nextKey = addDaysToDateKey(currentKey, 1);
  const todaySourceKey = officialDateToKey(todaySource?.date);
  const tomorrowSourceKey = officialDateToKey(tomorrowSource?.date);
  if (todaySourceKey === currentKey) {
    return {
      today: {
        ...todaySource,
        date: keyToItalianDate(currentKey),
        pending: false,
        rolledFromPreviousBulletin: false,
      },
      tomorrow:
        tomorrowSourceKey === nextKey
          ? {
              ...tomorrowSource,
              date: keyToItalianDate(nextKey),
              pending: false,
              rolledFromPreviousBulletin: false,
            }
          : {
              remoteUrl: null,
              date: keyToItalianDate(nextKey),
              pending: true,
              rolledFromPreviousBulletin: false,
              note: "In attesa della mappa di domani dal nuovo bollettino della Protezione Civile.",
            },
      sourceState: "current",
    };
  }
  if (tomorrowSourceKey === currentKey) {
    return {
      today: {
        ...tomorrowSource,
        date: keyToItalianDate(currentKey),
        pending: false,
        rolledFromPreviousBulletin: true,
        note: "Mappa odierna ricavata dalla previsione per il giorno successivo del bollettino precedente.",
      },
      tomorrow: {
        remoteUrl: null,
        date: keyToItalianDate(nextKey),
        pending: true,
        rolledFromPreviousBulletin: false,
        note: "In attesa del bollettino odierno, normalmente pubblicato nel pomeriggio.",
      },
      sourceState: "waiting-new-bulletin",
    };
  }
  return {
    today: {
      remoteUrl: null,
      date: keyToItalianDate(currentKey),
      pending: true,
      rolledFromPreviousBulletin: false,
      note: "La mappa odierna non è ancora disponibile dalla fonte ufficiale.",
    },
    tomorrow: {
      remoteUrl: null,
      date: keyToItalianDate(nextKey),
      pending: true,
      rolledFromPreviousBulletin: false,
      note: "La mappa di domani non è ancora disponibile dalla fonte ufficiale.",
    },
    sourceState: "stale",
  };
}
async function main() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const previous = await readPrevious();
  let mapsResponse;
  let mapsHtml;
  try {
    mapsResponse = await fetchResponse(MAPS_URL);
    mapsHtml = await mapsResponse.text();
  } catch (error) {
    console.error("Impossibile leggere la pagina ufficiale delle mappe:", error.message);
    if (previous) return;
    process.exitCode = 1;
    return;
  }
  const sourceToday = findImage(
    mapsHtml,
    "sito_oggi_230_120.jpg",
    mapsResponse.url,
  );
  const sourceTomorrow = findImage(
    mapsHtml,
    "sito_domani_230_120.jpg",
    mapsResponse.url,
  );
  if (!sourceToday?.remoteUrl || !sourceTomorrow?.remoteUrl) {
    console.error("Le mappe ufficiali oggi/domani non sono state trovate.");
    if (previous) return;
    process.exitCode = 1;
    return;
  }
  const reconciled = reconcileOfficialMaps(sourceToday, sourceTomorrow);
  let bulletinDocument = null;
  const candidates = [];
  const documents = new Map();
  for (const [html,url] of [[mapsHtml,mapsResponse.url]]) {
    for(const doc of findCriticalityDocuments(html,url)) documents.set(doc.url,doc);
  }
  for(const url of [BULLETINS_URL,OFFICIAL_URL]) {
    try {
      const response=await fetchResponse(url);
      for(const doc of findCriticalityDocuments(await response.text(),response.url)) documents.set(doc.url,doc);
    } catch(error){console.warn('Fonte bollettini non leggibile:',error.message);}
  }
  const old=previous?.advisory;
  if(old?.url && old?.date && /\.pdf(?:$|[?#])/i.test(old.url)) documents.set(old.url,{title:old.title,url:old.url,date:old.date});
  const cutoff=addDaysToDateKey(romeDateKey(),-3);
  for(const doc of [...documents.values()].filter(d=>d.date>=cutoff).sort((a,b)=>b.date.localeCompare(a.date)).slice(0,12)){
    bulletinDocument=bulletinDocument||doc;
    try {
      const analysis=await analyzeCriticalityPdf(doc);
      const result=buildAdvisory(doc,analysis);
      if(validAdvisory(result)) candidates.push(result);
      console.log('Documento:',doc.date,doc.url,result.level,result.validFrom,result.validTo);
    } catch(error){console.warn('Documento non analizzabile:',doc.url,error.message);}
  }
  const selected=chooseAdvisory(candidates,old);
  const advisory=selected && (!bulletinDocument || (selected.date||'')>=bulletinDocument.date || selected.level!=='green') ? selected : buildUnknownAdvisory(bulletinDocument);
  const advisorySourceState=candidates.includes(advisory)?'verified':validAdvisory(advisory)?'retained-valid':'unverified';
  console.log('Stato verifica bollettino:',advisorySourceState);
  let todayImageChanged = false;
  let tomorrowImageChanged = false;
  if (reconciled.today?.remoteUrl) {
    todayImageChanged = await downloadImage(
      reconciled.today.remoteUrl,
      TODAY_IMG_OUT,
    );
  }
  if (reconciled.tomorrow?.remoteUrl) {
    tomorrowImageChanged = await downloadImage(
      reconciled.tomorrow.remoteUrl,
      TOMORROW_IMG_OUT,
    );
  }
  const payload = {
    zoneCode: ZONE_CODE,
    zoneName: ZONE_NAME,
    updatedAt: previous?.updatedAt || null,
    checkedAt: new Date().toISOString(),
    sourceUrl: MAPS_URL,
    bulletinSourceUrl: BULLETINS_URL,
    automatic: true,
    method: "official-maps-and-criticality-bulletin",
    sourceState: reconciled.sourceState,
    sourceDates: {
      officialToday: sourceToday.date || null,
      officialTomorrow: sourceTomorrow.date || null,
    },
    today: {
      ...reconciled.today,
      mapUrl: reconciled.today?.remoteUrl
        ? "/data/protezione-civile-oggi.jpg"
        : null,
      sourceImage: reconciled.today?.remoteUrl || null,
    },
    tomorrow: {
      ...reconciled.tomorrow,
      mapUrl: reconciled.tomorrow?.remoteUrl
        ? "/data/protezione-civile-domani.jpg"
        : null,
      sourceImage: reconciled.tomorrow?.remoteUrl || null,
    },
    advisory,
    advisorySourceState,
    advisoryVerifiedAt: advisorySourceState==='verified'?new Date().toISOString():previous?.advisoryVerifiedAt||null,
  };
  const meaningfulChanged =
    todayImageChanged ||
    tomorrowImageChanged ||
    !previous ||
    !sameMeaningfulPayload(previous, payload);
  if (meaningfulChanged) {
    payload.updatedAt = payload.checkedAt;
  }
  await fs.writeFile(
    JSON_OUT,
    `${JSON.stringify(payload, null, 2)}\n`,
    "utf8",
  );
  console.log(
    meaningfulChanged
      ? "Protezione Civile aggiornata."
      : "Controllo Protezione Civile eseguito: nessuna variazione reale.",
  );
  console.log("Oggi:", payload.today.date || "—");
  console.log("Domani:", payload.tomorrow.date || "—");
  console.log("Criticità SARD-C:", payload.advisory.level);
  console.log("Idrogeologico:", payload.advisory.riskLevels.hydrogeological);
  console.log("Idraulico:", payload.advisory.riskLevels.hydraulic);
  console.log("Temporali:", payload.advisory.riskLevels.thunderstorms);
}
await main();