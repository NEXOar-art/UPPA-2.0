import 'dotenv/config';
import express, { Request, Response } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { UPPA_PLATFORM_VERSION } from './src/config/appVersion.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

function resolveCurrentBuildInfo(): { version: string; buildId: string; builtAt?: string } {
  if (isProduction) {
    try {
      const versionFile = path.resolve(__dirname, 'dist', 'version.json');
      if (fs.existsSync(versionFile)) {
        const parsed = JSON.parse(fs.readFileSync(versionFile, 'utf8'));
        if (parsed && typeof parsed.buildId === 'string') {
          return {
            version: String(parsed.version || UPPA_PLATFORM_VERSION),
            buildId: parsed.buildId,
            builtAt: typeof parsed.builtAt === 'string' ? parsed.builtAt : undefined,
          };
        }
      }
    } catch {}
  }
  return {
    version: UPPA_PLATFORM_VERSION,
    buildId: `${UPPA_PLATFORM_VERSION}-dev`,
  };
}

interface ChatMessageInput {
  author?: string;
  text?: string;
  ageLabel?: string;
  role?: string;
}

interface ActiveEventInput {
  type?: string;
  title?: string;
  streetAddress?: string;
}

interface ProviderSampleInput {
  name?: string;
  vehicleType?: 'auto' | 'moto';
  serviceType?: 'auto' | 'moto' | 'delivery' | 'flete';
  vehicleModel?: string;
  seats?: number;
  safetyIndex?: number;
  zone?: string;
}

interface WeatherInsightInput {
  temperatureC?: number;
  rainProbability?: number;
  isRaining?: boolean;
  willRainSoon?: boolean;
  isHighRainRisk?: boolean;
  conditionKey?: string;
  conditionLabel?: string;
  windSpeedKmH?: number;
  visibilityKm?: number;
}

interface RotondaTrafficInput {
  stage?: string;
  shortLabel?: string;
  label?: string;
  summary?: string;
  hasNewerPositiveOverride?: boolean;
  reportsCount?: number;
  chatSignalsCount?: number;
}

interface ClusterPatternInput {
  semaforo?: 'rojo' | 'amarillo' | 'verde';
  tag?: string;
  headline?: string;
  guidanceText?: string;
  clusterSize?: number;
}

interface MobilityInsightRequestBody {
  corridorTitle?: string;
  recentMessages?: ChatMessageInput[];
  activeEvents?: ActiveEventInput[];
  userNotes?: string[];
  clusterPatterns?: ClusterPatternInput[];
  weatherSummary?: WeatherInsightInput | null;
  rotondaTraffic?: RotondaTrafficInput | null;
  providersSummary?: {
    totalActive?: number;
    availableCount?: number;
    autoCount?: number;
    motoCount?: number;
    deliveryCount?: number;
    fleteCount?: number;
    sampleProviders?: ProviderSampleInput[];
  };
  sharedRideSummary?: {
    activeViajantesCount?: number;
    openSharedRequestsCount?: number;
    sharedDestinations?: string[];
    workTrips?: Array<{ empresaDestino?: string; destino?: string }>;
  };
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

let cachedAudioAiClient: GoogleGenAI | null = null;
let cachedAudioAiKey = '';

function getGeminiAudioClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  if (cachedAudioAiClient && cachedAudioAiKey === apiKey) {
    return cachedAudioAiClient;
  }
  cachedAudioAiKey = apiKey;
  cachedAudioAiClient = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  return cachedAudioAiClient;
}

function formatTextForHumanSpeech(raw: string): string {
  return String(raw || '')
    .replace(/↔/g, ' hacia ')
    .replace(/\s*·\s*/g, ', ')
    .replace(/(\d+)\s*°C/gi, '$1 grados')
    .replace(/km\/h/gi, 'kilómetros por hora')
    .replace(/\b(\d+)\s*hs?\b/gi, '$1 horas')
    .replace(/\b(\d+)\s*km\b/gi, '$1 kilómetros')
    .replace(/\b(\d+)\s*m\b/gi, '$1 metros')
    .replace(/B°/gi, 'Barrio')
    .replace(/\s+/g, ' ')
    .trim();
}

interface WeatherCacheEntry {
  expiresAt: number;
  payload: {
    temperatureC: number;
    apparentTemperatureC: number;
    rainProbability: number;
    windSpeedKmh?: number;
    humidityPercent?: number;
    visibilityKm?: number;
    pressureHpa?: number;
    isRaining: boolean;
    willRainSoon: boolean;
    isHighRainRisk: boolean;
    isDay: boolean;
    weatherCode: number;
    conditionKey: string;
    conditionLabel: string;
    precipitationMm: number;
    lat: number;
    lng: number;
    fetchedAt: number;
  };
}

const WEATHER_CACHE_TTL_MS = 60 * 1000;
const WEATHER_BG_REFRESH_INTERVAL_MS = 10 * 60 * 1000;
const WEATHER_FORCE_MIN_COOLDOWN_MS = 15 * 1000;
const WEATHER_CACHE_MAX_ENTRIES = 200;
const weatherResponseCache = new Map<string, WeatherCacheEntry>();
const weatherInFlight = new Map<string, Promise<WeatherCacheEntry['payload']>>();
const WEATHER_CORRIDOR_ANCHORS: ReadonlyArray<{ id: string; lat: number; lng: number }> = [
  { id: 'zarate-campana', lat: -34.138, lng: -58.992 },
  { id: 'zarate-lujan', lat: -34.335, lng: -59.055 },
  { id: 'zarate-escobar', lat: -34.245, lng: -58.925 },
  { id: 'linea-194', lat: -34.345, lng: -58.795 },
  { id: 'linea-204', lat: -34.235, lng: -58.91 },
  { id: 'lima-zarate', lat: -34.095, lng: -59.135 },
];

function storeWeatherCacheEntry(key: string, entry: WeatherCacheEntry) {
  const now = Date.now();
  if (weatherResponseCache.size >= WEATHER_CACHE_MAX_ENTRIES) {
    for (const [k, v] of weatherResponseCache.entries()) {
      if (v.expiresAt <= now) {
        weatherResponseCache.delete(k);
      }
    }
    while (weatherResponseCache.size >= WEATHER_CACHE_MAX_ENTRIES) {
      const oldestKey = weatherResponseCache.keys().next().value;
      if (!oldestKey) break;
      weatherResponseCache.delete(oldestKey);
    }
  }
  weatherResponseCache.set(key, entry);
}

function classifyWmoWeather(
  weatherCode: number,
  isDay: boolean,
  rainProbability: number,
  precipitationMm: number
): {
  conditionKey: string;
  conditionLabel: string;
  isRaining: boolean;
  willRainSoon: boolean;
  isHighRainRisk: boolean;
} {
  const isStormCode = weatherCode >= 95;
  const isHeavyRainCode = (weatherCode >= 61 && weatherCode <= 67) || (weatherCode >= 80 && weatherCode <= 82);
  const isDrizzleCode = weatherCode >= 51 && weatherCode <= 57;
  const isFogCode = weatherCode === 45 || weatherCode === 48;
  const isRaining = isStormCode || isHeavyRainCode || isDrizzleCode || precipitationMm > 0.05;
  const willRainSoon = !isRaining && rainProbability >= 45;
  const isHighRainRisk = isRaining || rainProbability >= 60;

  if (isStormCode) {
    return {
      conditionKey: 'storm',
      conditionLabel: 'Tormenta eléctrica',
      isRaining: true,
      willRainSoon: false,
      isHighRainRisk: true,
    };
  }
  if (isHeavyRainCode || precipitationMm >= 0.4) {
    return {
      conditionKey: 'rain',
      conditionLabel: 'Lloviendo',
      isRaining: true,
      willRainSoon: false,
      isHighRainRisk: true,
    };
  }
  if (isDrizzleCode || (precipitationMm > 0.05 && precipitationMm < 0.4)) {
    return {
      conditionKey: 'drizzle',
      conditionLabel: 'Llovizna / lluvia débil',
      isRaining: true,
      willRainSoon: false,
      isHighRainRisk: true,
    };
  }
  if (rainProbability >= 60) {
    return {
      conditionKey: 'rain',
      conditionLabel: 'Alta probabilidad de lluvia',
      isRaining: false,
      willRainSoon: true,
      isHighRainRisk: true,
    };
  }
  if (rainProbability >= 45) {
    return {
      conditionKey: 'drizzle',
      conditionLabel: 'Probabilidad de lluvia próxima',
      isRaining: false,
      willRainSoon: true,
      isHighRainRisk: false,
    };
  }
  if (isFogCode) {
    return {
      conditionKey: 'fog',
      conditionLabel: 'Neblina',
      isRaining: false,
      willRainSoon,
      isHighRainRisk,
    };
  }
  if (weatherCode === 3) {
    return {
      conditionKey: 'cloudy',
      conditionLabel: 'Nublado',
      isRaining: false,
      willRainSoon,
      isHighRainRisk,
    };
  }
  if (weatherCode === 1 || weatherCode === 2) {
    return {
      conditionKey: 'partly_cloudy',
      conditionLabel: 'Algo nublado',
      isRaining: false,
      willRainSoon,
      isHighRainRisk,
    };
  }
  return {
    conditionKey: isDay ? 'sunny' : 'night_clear',
    conditionLabel: isDay ? 'Despejado' : 'Noche despejada',
    isRaining: false,
    willRainSoon,
    isHighRainRisk,
  };
}

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.use('/api', (_req: Request, res: Response, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.setHeader('Surrogate-Control', 'no-store');
    next();
  });

  function getWeatherCacheKey(lat: number, lng: number): string {
    const gridLat = (Math.round(lat * 200) / 200).toFixed(3);
    const gridLng = (Math.round(lng * 200) / 200).toFixed(3);
    return `v3:${gridLat},${gridLng}`;
  }

  async function refreshWeatherForCoords(
    lat: number,
    lng: number,
    cacheKey: string
  ): Promise<WeatherCacheEntry['payload']> {
    const existing = weatherInFlight.get(cacheKey);
    if (existing) return existing;

    const run = async (): Promise<WeatherCacheEntry['payload']> => {
      const url = new URL('https://api.open-meteo.com/v1/forecast');
      url.searchParams.set('latitude', lat.toFixed(4));
      url.searchParams.set('longitude', lng.toFixed(4));
      url.searchParams.set(
        'current',
        'temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,pressure_msl,visibility,is_day,precipitation,rain,weather_code'
      );
      url.searchParams.set('minutely_15', 'precipitation,rain,weather_code');
      url.searchParams.set('forecast_minutely_15', '4');
      url.searchParams.set('hourly', 'precipitation_probability,precipitation,weather_code,visibility');
      url.searchParams.set('forecast_hours', '4');
      url.searchParams.set('timezone', 'auto');

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      let upstream: globalThis.Response;
      try {
        upstream = await fetch(url.toString(), {
          signal: controller.signal,
          headers: { Accept: 'application/json' },
        });
      } finally {
        clearTimeout(timeout);
      }

      if (!upstream.ok) {
        throw new Error('No se pudo consultar el servicio climático.');
      }

      const raw = (await upstream.json()) as any;
      const current = raw?.current || {};
      const hourlyProbs: number[] = Array.isArray(raw?.hourly?.precipitation_probability)
        ? raw.hourly.precipitation_probability
            .slice(0, 3)
            .map((v: unknown) => Number(v))
            .filter((n: number) => Number.isFinite(n))
        : [];
      const hourlyPrecip: number[] = Array.isArray(raw?.hourly?.precipitation)
        ? raw.hourly.precipitation
            .slice(0, 2)
            .map((v: unknown) => Number(v))
            .filter((n: number) => Number.isFinite(n))
        : [];
      const minutely15Precip: number[] = Array.isArray(raw?.minutely_15?.precipitation)
        ? raw.minutely_15.precipitation
            .slice(0, 4)
            .map((v: unknown) => Number(v))
            .filter((n: number) => Number.isFinite(n))
        : [];
      const minutely15Rain: number[] = Array.isArray(raw?.minutely_15?.rain)
        ? raw.minutely_15.rain
            .slice(0, 4)
            .map((v: unknown) => Number(v))
            .filter((n: number) => Number.isFinite(n))
        : [];

      const temperatureC = Math.round(Number(current.temperature_2m ?? 20));
      const apparentTemperatureC = Math.round(Number(current.apparent_temperature ?? temperatureC));
      const windSpeedRaw = Number(current.wind_speed_10m);
      const windSpeedKmh = Number.isFinite(windSpeedRaw) ? Math.max(0, Math.round(windSpeedRaw)) : undefined;
      const humidityRaw = Number(current.relative_humidity_2m);
      const humidityPercent = Number.isFinite(humidityRaw)
        ? Math.max(0, Math.min(100, Math.round(humidityRaw)))
        : undefined;
      const pressureRaw = Number(current.pressure_msl);
      const pressureHpa = Number.isFinite(pressureRaw) ? Math.round(pressureRaw) : undefined;
      const visMetersRaw = Number.isFinite(Number(current.visibility))
        ? Number(current.visibility)
        : Number(raw?.hourly?.visibility?.[0]);
      const visibilityKm = Number.isFinite(visMetersRaw)
        ? Math.max(0.1, Number((visMetersRaw / 1000).toFixed(1)))
        : undefined;
      const isDay = Number(current.is_day ?? 1) === 1;
      const weatherCode = Number(current.weather_code ?? 0);
      const imminentPrecipMm = Math.max(minutely15Precip[0] ?? 0, minutely15Rain[0] ?? 0);
      const upcomingHourPrecipMm = Math.max(
        ...minutely15Precip.slice(1, 4),
        ...minutely15Rain.slice(1, 4),
        0
      );
      const precipitationMm = Math.max(
        Number(current.precipitation ?? 0),
        Number(current.rain ?? 0),
        imminentPrecipMm,
        hourlyPrecip[0] ?? 0
      );
      const maxRainProb = hourlyProbs.length > 0 ? Math.round(Math.max(...hourlyProbs)) : 0;
      const rainProbability = Math.max(
        0,
        Math.min(
          100,
          precipitationMm > 0.1
            ? Math.max(maxRainProb, 80)
            : upcomingHourPrecipMm > 0.1
            ? Math.max(maxRainProb, 60)
            : maxRainProb
        )
      );

      const classified = classifyWmoWeather(weatherCode, isDay, rainProbability, precipitationMm);

      const payload: WeatherCacheEntry['payload'] = {
        temperatureC,
        apparentTemperatureC,
        rainProbability,
        windSpeedKmh,
        humidityPercent,
        visibilityKm,
        pressureHpa,
        isRaining: classified.isRaining,
        willRainSoon: classified.willRainSoon,
        isHighRainRisk: classified.isHighRainRisk,
        isDay,
        weatherCode,
        conditionKey: classified.conditionKey,
        conditionLabel: classified.conditionLabel,
        precipitationMm: Number(precipitationMm.toFixed(2)),
        lat,
        lng,
        fetchedAt: Date.now(),
      };

      storeWeatherCacheEntry(cacheKey, {
        expiresAt: Date.now() + WEATHER_CACHE_TTL_MS,
        payload,
      });

      return payload;
    };

    const promise = run().finally(() => {
      weatherInFlight.delete(cacheKey);
    });
    weatherInFlight.set(cacheKey, promise);
    return promise;
  }

  async function refreshAllCorridorWeatherSnapshots(): Promise<void> {
    await Promise.allSettled(
      WEATHER_CORRIDOR_ANCHORS.map((anchor) =>
        refreshWeatherForCoords(anchor.lat, anchor.lng, getWeatherCacheKey(anchor.lat, anchor.lng))
      )
    );
  }

  // Actualización continua 24/7 (todos los días, cada 10 minutos) del clima por corredor
  const weatherWarmup = setTimeout(() => {
    void refreshAllCorridorWeatherSnapshots().catch(() => {});
  }, 2500);
  if (typeof weatherWarmup.unref === 'function') {
    weatherWarmup.unref();
  }
  const weatherBgTimer = setInterval(() => {
    void refreshAllCorridorWeatherSnapshots().catch(() => {});
  }, WEATHER_BG_REFRESH_INTERVAL_MS);
  if (typeof weatherBgTimer.unref === 'function') {
    weatherBgTimer.unref();
  }

  app.get('/api/weather', async (req: Request, res: Response) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);

    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      res.status(400).json({ ok: false, message: 'Coordenadas GPS inválidas.' });
      return;
    }

    const forceRefresh = req.query.force === '1';
    const cacheKey = getWeatherCacheKey(lat, lng);
    const cached = weatherResponseCache.get(cacheKey);
    const nowMs = Date.now();
    if (
      cached &&
      cached.expiresAt > nowMs &&
      (!forceRefresh || nowMs - cached.payload.fetchedAt < WEATHER_FORCE_MIN_COOLDOWN_MS)
    ) {
      res.json({ ok: true, data: cached.payload, cached: true });
      return;
    }

    try {
      const payload = await refreshWeatherForCoords(lat, lng, cacheKey);
      res.json({ ok: true, data: payload, cached: false });
    } catch (err: any) {
      res.status(502).json({
        ok: false,
        message: err?.message || 'Error consultando el clima por GPS.',
      });
    }
  });

  const MITRE_OFFICIAL_URL =
    'https://www.argentina.gob.ar/transporte/trenes-argentinos/horarios-tarifas-y-recorridos/areametropolitana/lineamitre/villa-ballester-zarate';
  const MITRE_CACHE_TTL_MS = 10 * 60 * 1000;

  interface MitreAlertItemServer {
    level: 'info' | 'warning' | 'danger';
    title: string;
    body: string;
  }

  interface MitreTimeWindowServer {
    startMinutes: number;
    endMinutes: number;
    startLabel: string;
    endLabel: string;
    dateHints: Array<{ day: number; month: number }>;
  }

  interface MitreOfficialPayloadServer {
    sourceUrl: string;
    hasNotice: boolean;
    alerts: MitreAlertItemServer[];
    primaryTitle: string;
    primaryBody: string;
    combinedBannerText: string;
    isTotalInterruptionKeyword: boolean;
    timeWindow: MitreTimeWindowServer | null;
    fetchedAt: number;
    lastUpdatedAt: number;
  }

  let mitreOfficialCache: {
    expiresAt: number;
    payload: MitreOfficialPayloadServer;
  } | null = null;
  let mitreLastSuccessfulPayload: MitreOfficialPayloadServer | null = null;
  let mitreInFlight: Promise<MitreOfficialPayloadServer> | null = null;

  function decodeHtmlEntities(input: string): string {
    const namedMap: Record<string, string> = {
      aacute: 'á',
      eacute: 'é',
      iacute: 'í',
      oacute: 'ó',
      uacute: 'ú',
      ntilde: 'ñ',
      uuml: 'ü',
      Aacute: 'Á',
      Eacute: 'É',
      Iacute: 'Í',
      Oacute: 'Ó',
      Uacute: 'Ú',
      Ntilde: 'Ñ',
      Uuml: 'Ü',
      nbsp: ' ',
      amp: '&',
      quot: '"',
      apos: "'",
      lt: '<',
      gt: '>',
      deg: '°',
      ndash: '–',
      mdash: '—',
    };
    return input
      .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
        const code = parseInt(hex, 16);
        return Number.isFinite(code) ? String.fromCodePoint(code) : '';
      })
      .replace(/&#(\d+);/g, (_, dec) => {
        const code = parseInt(dec, 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : '';
      })
      .replace(/&([a-zA-Z]+);/g, (full, name) => namedMap[name] ?? full);
  }

  function stripHtmlToPlainText(fragment: string): string {
    const withSpaces = fragment
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<\/(p|h[1-6]|li|div)>/gi, ' ')
      .replace(/<[^>]+>/g, ' ');
    return decodeHtmlEntities(withSpaces).replace(/\s+/g, ' ').trim();
  }

  function extractBalancedDivBlocks(html: string, openTagRegex: RegExp): Array<{ tag: string; innerHtml: string }> {
    const results: Array<{ tag: string; innerHtml: string }> = [];
    const globalRegex = new RegExp(openTagRegex.source, 'gi');
    let match: RegExpExecArray | null;

    while ((match = globalRegex.exec(html)) !== null) {
      const startTagEnd = match.index + match[0].length;
      let depth = 1;
      let cursor = startTagEnd;
      const divTagScanner = /<\/?div\b[^>]*>/gi;
      divTagScanner.lastIndex = startTagEnd;

      let foundClose = false;
      let tagMatch: RegExpExecArray | null;
      while ((tagMatch = divTagScanner.exec(html)) !== null) {
        if (tagMatch[0].toLowerCase().startsWith('</div')) {
          depth -= 1;
          if (depth === 0) {
            results.push({
              tag: match[0],
              innerHtml: html.slice(startTagEnd, tagMatch.index),
            });
            cursor = tagMatch.index + tagMatch[0].length;
            foundClose = true;
            break;
          }
        } else {
          depth += 1;
        }
      }
      globalRegex.lastIndex = foundClose ? cursor : startTagEnd;
    }
    return results;
  }

  function normalizeSpanishForMatch(text: string): string {
    return text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function detectTotalInterruptionKeyword(text: string): boolean {
    const norm = normalizeSpanishForMatch(text);
    if (!norm) return false;
    const interruptionPatterns: RegExp[] = [
      /\bservicio(?:\s+se\s+encuentra)?\s+interrumpido(?:\s+total)?\b/,
      /\binterrupcion\s+total\b/,
      /\binterrumpido\s+(?:el\s+)?servicio\b/,
      /\bramal\s+(?:se\s+encuentra\s+)?interrumpido\b/,
      /\bcirculacion\s+interrumpida\b/,
      /\bservicio\s+suspendido\b/,
      /\bsuspension\s+total\b/,
      /\bsin\s+servicio\b/,
      /\bno\s+presta\s+servicio\b/,
      /\btrenes\s+no\s+circulan\b/,
      /\bno\s+circula[n]?\b/,
      /\bservicio\s+cancelado\b/,
      /\bservicio\s+detenido\b/,
      /\bparo\s+total\b/,
      /\bcorte\s+total\s+de\s+vias\b/,
    ];
    return interruptionPatterns.some((re) => re.test(norm));
  }

  function parseInterruptionTimeWindow(text: string): MitreTimeWindowServer | null {
    const norm = normalizeSpanishForMatch(text);
    const dateHints: Array<{ day: number; month: number }> = [];
    const dateRegex = /\b(\d{1,2})\/(\d{1,2})(?:\/\d{2,4})?\b/g;
    let dm: RegExpExecArray | null;
    while ((dm = dateRegex.exec(norm)) !== null) {
      const day = Number(dm[1]);
      const month = Number(dm[2]);
      if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
        dateHints.push({ day, month });
      }
    }

    const pad = (n: number) => String(n).padStart(2, '0');
    const toMins = (hStr: string, mStr?: string): number | null => {
      const h = Number(hStr);
      const m = mStr ? Number(mStr) : 0;
      if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 24 || m < 0 || m > 59) {
        return null;
      }
      if (h === 24 && m === 0) return 0;
      if (h === 24) return null;
      return h * 60 + m;
    };

    const rangeRegex =
      /(?:desde(?:\s+las)?|de|entre(?:\s+las)?)\s*(\d{1,2})(?:[:.](\d{2}))?\s*(?:hs?|horas?)?\s*(?:hasta(?:\s+las)?|a|y(?:\s+las)?|-|–)\s*(\d{1,2})(?:[:.](\d{2}))?\s*(?:hs?|horas?)?/;
    const rm = rangeRegex.exec(norm);
    if (rm) {
      const startMinutes = toMins(rm[1], rm[2]);
      const endMinutes = toMins(rm[3], rm[4]);
      if (startMinutes !== null && endMinutes !== null) {
        const sh = Math.floor(startMinutes / 60);
        const sm = startMinutes % 60;
        const eh = Math.floor(endMinutes / 60);
        const em = endMinutes % 60;
        return {
          startMinutes,
          endMinutes,
          startLabel: `${pad(sh)}:${pad(sm)}`,
          endLabel: `${pad(eh)}:${pad(em)}`,
          dateHints,
        };
      }
    }

    const untilRegex = /\bhasta(?:\s+las)?\s*(\d{1,2})(?:[:.](\d{2}))?\s*(?:hs?|horas?)\b/;
    const um = untilRegex.exec(norm);
    if (um) {
      const endMinutes = toMins(um[1], um[2]);
      if (endMinutes !== null) {
        const eh = Math.floor(endMinutes / 60);
        const em = endMinutes % 60;
        return {
          startMinutes: 0,
          endMinutes,
          startLabel: '00:00',
          endLabel: `${pad(eh)}:${pad(em)}`,
          dateHints,
        };
      }
    }

    return null;
  }

  function parseMitreOfficialAlertsFromHtml(html: string): MitreAlertItemServer[] {
    const mainStart = html.search(/<main\b/i);
    const mainEnd = html.search(/<\/main>/i);
    const scopeHtml =
      mainStart !== -1 && mainEnd > mainStart ? html.slice(mainStart, mainEnd) : html;

    const alertDivs = extractBalancedDivBlocks(
      scopeHtml,
      /<div\b[^>]*class="[^"]*\balert\b[^"]*"[^>]*>/i
    );

    const parsed: MitreAlertItemServer[] = [];
    for (const block of alertDivs) {
      const classMatch = block.tag.match(/class="([^"]*)"/i);
      const classNames = (classMatch?.[1] || '').toLowerCase();
      const hasInfoIcon =
        /fa-info-circle|fa-exclamation|icono-arg|media-left|highlight-wrapper/i.test(
          block.innerHtml
        ) ||
        classNames.includes('alert-info') ||
        classNames.includes('alert-warning') ||
        classNames.includes('alert-danger');

      if (!hasInfoIcon) continue;

      const level: 'info' | 'warning' | 'danger' = classNames.includes('alert-danger')
        ? 'danger'
        : classNames.includes('alert-warning')
        ? 'warning'
        : 'info';

      const mediaBodies = extractBalancedDivBlocks(
        block.innerHtml,
        /<div\b[^>]*class="[^"]*\bmedia-body\b[^"]*"[^>]*>/i
      );
      const contentHtml = mediaBodies[0]?.innerHtml ?? block.innerHtml;

      const headingMatch = contentHtml.match(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/i);
      let title = headingMatch ? stripHtmlToPlainText(headingMatch[1]) : '';

      const pMatches = [...contentHtml.matchAll(/<(?:p|li)\b[^>]*>([\s\S]*?)<\/(?:p|li)>/gi)];
      const bodyParts = pMatches
        .map((m) => stripHtmlToPlainText(m[1]))
        .filter((t) => t.length > 0 && t !== title);

      let body = bodyParts.join(' · ');
      if (!body) {
        const cleanedFull = stripHtmlToPlainText(
          headingMatch ? contentHtml.replace(headingMatch[0], ' ') : contentHtml
        );
        body = cleanedFull;
      }

      if (!title && body) {
        title = 'Información oficial de servicio';
      }
      if (!title && !body) continue;

      parsed.push({
        level,
        title: title.slice(0, 180),
        body: body.slice(0, 500),
      });
    }

    return parsed;
  }

  async function refreshMitreOfficialPayload(): Promise<MitreOfficialPayloadServer> {
    if (mitreInFlight) {
      return mitreInFlight;
    }

    const run = async (): Promise<MitreOfficialPayloadServer> => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 7500);
      let upstream: globalThis.Response;
      try {
        upstream = await fetch(MITRE_OFFICIAL_URL, {
          signal: controller.signal,
          headers: {
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'es-AR,es;q=0.9',
            'User-Agent':
              'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          },
        });
      } finally {
        clearTimeout(timeout);
      }

      if (!upstream.ok) {
        throw new Error(`HTTP ${upstream.status} al consultar Trenes Argentinos.`);
      }

      const html = await upstream.text();
      const alerts = parseMitreOfficialAlertsFromHtml(html);
      const nowMs = Date.now();
      const primary = alerts[0] ?? null;
      const combinedAllText = alerts
        .map((a) => `${a.title}. ${a.body}`)
        .join(' · ')
        .trim();

      const combinedBannerText = primary
        ? `${primary.title}${primary.body ? `: ${primary.body}` : ''}`
        : '';

      const isTotalInterruptionKeyword = detectTotalInterruptionKeyword(combinedAllText);
      const timeWindow = isTotalInterruptionKeyword
        ? parseInterruptionTimeWindow(combinedAllText)
        : null;

      const payload: MitreOfficialPayloadServer = {
        sourceUrl: MITRE_OFFICIAL_URL,
        hasNotice: alerts.length > 0,
        alerts,
        primaryTitle: primary?.title || '',
        primaryBody: primary?.body || '',
        combinedBannerText,
        isTotalInterruptionKeyword,
        timeWindow,
        fetchedAt: nowMs,
        lastUpdatedAt: nowMs,
      };

      mitreOfficialCache = {
        expiresAt: nowMs + MITRE_CACHE_TTL_MS,
        payload,
      };
      mitreLastSuccessfulPayload = payload;
      return payload;
    };

    mitreInFlight = run().finally(() => {
      mitreInFlight = null;
    });
    return mitreInFlight;
  }

  // Actualización continua 24/7 (todos los días, cada 10 minutos) de avisos oficiales de Línea Mitre
  const mitreWarmup = setTimeout(() => {
    void refreshMitreOfficialPayload().catch(() => {});
  }, 4000);
  if (typeof mitreWarmup.unref === 'function') {
    mitreWarmup.unref();
  }
  const mitreBgTimer = setInterval(() => {
    void refreshMitreOfficialPayload().catch(() => {});
  }, MITRE_CACHE_TTL_MS);
  if (typeof mitreBgTimer.unref === 'function') {
    mitreBgTimer.unref();
  }

  app.get('/api/tren-mitre/official-info', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const forceRefresh = req.query.force === '1';
    const nowReqMs = Date.now();
    if (
      mitreOfficialCache &&
      mitreOfficialCache.expiresAt > nowReqMs &&
      (!forceRefresh || nowReqMs - mitreOfficialCache.payload.fetchedAt < 10_000)
    ) {
      res.json({ ok: true, data: { ...mitreOfficialCache.payload, cached: true } });
      return;
    }

    try {
      const payload = await refreshMitreOfficialPayload();
      res.json({ ok: true, data: { ...payload, cached: false } });
    } catch (err: any) {
      if (mitreLastSuccessfulPayload) {
        res.json({
          ok: true,
          data: {
            ...mitreLastSuccessfulPayload,
            cached: true,
          },
        });
        return;
      }
      res.status(502).json({
        ok: false,
        message: err?.message || 'No se pudo obtener la información oficial de Línea Mitre.',
      });
    }
  });

  // =========================================================================
  // NOTICIAS VIALES Y DE ALTO IMPACTO (360Noticia, La Voz de Zárate, El Día de Escobar, Infobae)
  // Extrae exclusivamente texto plano resumido sobre choques, accidentes y eventos críticos
  // que dificultan la circulación en vía pública o ruta para todas las líneas de colectivos.
  // =========================================================================
  type NewsSourceIdServer =
    | '360noticia'
    | 'lavozdezarate'
    | 'eldiadeescobar'
    | 'infobae'
    | 'diariodelujan';
  type NewsCorridorServer =
    | 'all'
    | 'zarate-campana'
    | 'zarate-lujan'
    | 'zarate-escobar'
    | 'linea-194'
    | 'linea-204'
    | 'lima-zarate';

  interface TrafficNewsItemServer {
    id: string;
    sourceId: NewsSourceIdServer;
    sourceLabel: string;
    category:
      | 'alto_impacto'
      | 'paro_transporte'
      | 'corte_ruta'
      | 'desvio_transporte'
      | 'obras_viales'
      | 'accidente_choque'
      | 'clima_calzada'
      | 'protesta_vial';
    severity: 'rojo' | 'amarillo';
    tag: string;
    headline: string;
    summary: string;
    affectedCorridors: NewsCorridorServer[];
    publishedAtMs: number;
    firstSeenAtMs?: number;
    lastSeenAtMs?: number;
    isStillActive?: boolean;
    isPersisting?: boolean;
  }

  interface TrafficNewsHeadlineServer {
    title: string;
    publishedAtMs: number;
  }

  interface TrafficNewsPayloadServer {
    items: TrafficNewsItemServer[];
    sourceHeadlines?: Partial<Record<NewsSourceIdServer, TrafficNewsHeadlineServer[]>>;
    sourcesChecked: Array<{
      id: NewsSourceIdServer;
      label: string;
      ok: boolean;
      fetchedVia: 'direct' | 'rss' | 'rss_index' | 'error';
      extractedCount: number;
    }>;
    fetchedAt: number;
    contentHash?: string;
    changedAt?: number;
  }

  const TRAFFIC_NEWS_CACHE_TTL_MS = 10 * 60 * 1000;
  const TRAFFIC_NEWS_MAX_PERSISTENCE_MS = 8 * 60 * 60 * 1000;
  let trafficNewsCache: { expiresAt: number; payload: TrafficNewsPayloadServer } | null = null;
  let trafficNewsLastSuccess: TrafficNewsPayloadServer | null = null;
  let trafficNewsInFlight: Promise<TrafficNewsPayloadServer> | null = null;
  let trafficNewsLastContentHash = '';
  let trafficNewsLastChangedAt = 0;
  const trafficNewsRegistry = new Map<
    string,
    {
      item: TrafficNewsItemServer;
      firstSeenAtMs: number;
      lastSeenAtMs: number;
      isStillActive: boolean;
    }
  >();

  const NEWS_UA =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

  function decodeHtmlEntitiesPlain(input: string): string {
    return String(input || '')
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, '$1')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;|&#x27;/gi, "'")
      .replace(/&ldquo;|&rdquo;|&#8220;|&#8221;/gi, '"')
      .replace(/&lsquo;|&rsquo;|&#8216;|&#8217;/gi, "'")
      .replace(/&ndash;|&#8211;/gi, '-')
      .replace(/&mdash;|&#8212;/gi, '-')
      .replace(/&hellip;|&#8230;/gi, '...')
      .replace(/&aacute;/gi, 'á')
      .replace(/&eacute;/gi, 'é')
      .replace(/&iacute;/gi, 'í')
      .replace(/&oacute;/gi, 'ó')
      .replace(/&uacute;/gi, 'ú')
      .replace(/&ntilde;/gi, 'ñ')
      .replace(/&Aacute;/g, 'Á')
      .replace(/&Eacute;/g, 'É')
      .replace(/&Iacute;/g, 'Í')
      .replace(/&Oacute;/g, 'Ó')
      .replace(/&Uacute;/g, 'Ú')
      .replace(/&Ntilde;/g, 'Ñ')
      .replace(/&#(\d+);/g, (_m, n) => {
        const code = Number(n);
        return Number.isFinite(code) && code >= 32 && code <= 1114111
          ? String.fromCodePoint(code)
          : ' ';
      })
      .replace(/&#x([0-9a-f]+);/gi, (_m, h) => {
        const code = parseInt(h, 16);
        return Number.isFinite(code) && code >= 32 && code <= 1114111
          ? String.fromCodePoint(code)
          : ' ';
      });
  }

  function stripToSafePlainText(raw: string, maxLen = 220): string {
    const noTags = decodeHtmlEntitiesPlain(raw)
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s*[-–|]\s*(Diario\s+)?(La\s+Voz\s+de\s+Z[aá]rate|360\s*Noticia|El\s+D[ií]a\s+de\s+Escobar|Infobae|Diario\s+de\s+Luj[aá]n|El\s+Diario).*$/i, '')
      .replace(/[\u0000-\u001F\u007F]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (noTags.length <= maxLen) return noTags;
    const cut = noTags.slice(0, maxLen).replace(/\s+\S*$/, '').trim();
    return `${cut}...`;
  }

  function normalizeForTrafficMatch(raw: string): string {
    return raw
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function parseRssItemsPlain(
    xml: string,
    maxItems = 50
  ): Array<{ title: string; snippet: string; publishedAtMs: number }> {
    const out: Array<{ title: string; snippet: string; publishedAtMs: number }> = [];
    const itemRegex = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
    let m: RegExpExecArray | null;
    while ((m = itemRegex.exec(xml)) !== null && out.length < maxItems) {
      const block = m[1];
      const titleMatch = block.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
      const descMatch = block.match(/<description\b[^>]*>([\s\S]*?)<\/description>/i);
      const dateMatch = block.match(/<pubDate\b[^>]*>([\s\S]*?)<\/pubDate>/i);
      const title = stripToSafePlainText(titleMatch?.[1] || '', 190);
      if (title.length < 14) continue;
      const snippet = stripToSafePlainText(descMatch?.[1] || '', 240);
      const parsedMs = dateMatch?.[1] ? Date.parse(decodeHtmlEntitiesPlain(dateMatch[1]).trim()) : NaN;
      out.push({
        title,
        snippet,
        publishedAtMs: Number.isFinite(parsedMs) ? parsedMs : Date.now(),
      });
    }
    return out;
  }

  function parseHtmlHeadlinesPlain(
    html: string,
    pattern: RegExp,
    maxItems = 45
  ): Array<{ title: string; snippet: string; publishedAtMs: number }> {
    const seen = new Set<string>();
    const out: Array<{ title: string; snippet: string; publishedAtMs: number }> = [];
    let m: RegExpExecArray | null;
    const now = Date.now();
    while ((m = pattern.exec(html)) !== null && out.length < maxItems) {
      const title = stripToSafePlainText(m[1] || '', 190);
      if (title.length < 16) continue;
      const key = normalizeForTrafficMatch(title);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ title, snippet: '', publishedAtMs: now });
    }
    return out;
  }

  function classifyAndSummarizeTrafficNews(
    candidate: { title: string; snippet: string; publishedAtMs: number },
    sourceId: NewsSourceIdServer,
    sourceLabel: string
  ): TrafficNewsItemServer | null {
    const combinedNorm = normalizeForTrafficMatch(`${candidate.title} ${candidate.snippet}`);
    const titleNorm = normalizeForTrafficMatch(candidate.title);

    // Filtros estrictos para descartar notas sin impacto vial/público (espectáculos, deportes, eventos culturales, columnas)
    const isOffTopic =
      /\b(horoscopo|receta|farandula|gran hermano|show en vivo|papa noel|peatonal(?:es)? naviden|arbol(?:es)? de navidad|guacamayos|divorcio|entrega de certificados|curso de electricidad|gaming|lagrimal|teatro|pelicula|estreno|novela|cumpleanos|partido de futbol|torneo|champions|superliga|libertadores|boxeo|tenis|f1|formula 1|boca juniors|river plate|messi|colapinto|celebridades|moda)\b/.test(
        titleNorm
      );

    // Descartar noticias exclusivamente del exterior (evita falsas alertas rojas de otros países en líneas locales)
    const mentionsForeignOnly =
      /\b(chile|santiago de chile|uruguay|montevideo|brasil|brazil|rio de janeiro|sao paulo|brasilia|peru|mexico|colombia|bogota|venezuela|caracas|ecuador|quito|bolivia|la paz|paraguay|asuncion|espana|madrid|barcelona|francia|italia|alemania|reino unido|londres|estados unidos|ee\.?uu\.?|usa|miami|nueva york|ucrania|rusia|gaza|israel|iran|china|japon|corea)\b/.test(
        titleNorm
      ) &&
      !/\b(argentina|buenos aires|amba|caba|zarate|campana|escobar|lima|lujan|ruta 9|panamericana|parana|litoral)\b/.test(
        titleNorm
      );
    if (mentionsForeignOnly) {
      return null;
    }

    // Descartar noticias de otras provincias lejanas sin impacto en los corredores locales ni AMBA/PBA
    const mentionsLocalOrAmba =
      /\b(argentina|todo el pais|a nivel nacional|amba|caba|buenos aires|pba|conurbano|norte bonaerense|zarate|campana|escobar|lima|lujan|tigre|pilar|san isidro|san martin|vicente lopez|ruta 9|panamericana|acceso norte|acceso oeste|rio parana)\b/.test(
        combinedNorm
      );
    const mentionsOtherProvinceOnly =
      /\b(santa fe|rosario|cordoba|mendoza|salta|jujuy|tucuman|misiones|corrientes|entre rios|neuquen|rio negro|bariloche|ushuaia|chubut|santa cruz|tierra del fuego|san juan|san luis|catamarca|la rioja|formosa|chaco|santiago del estero|la pampa)\b/.test(
        titleNorm
      ) && !mentionsLocalOrAmba;
    if (mentionsOtherProvinceOnly) {
      return null;
    }

    // 1. Eventos críticos de alto impacto nacional/social que paralizan la vía pública
    const isSaqueoOrSiege =
      /\b(saqueo|saqueos|estado de sitio|toque de queda|disturbios|estallido social|saquean)\b/.test(
        titleNorm
      );
    const isParoNacional =
      /\b(paro nacional|paro general|paro total|paro de colectivos|paro de transporte|paro de choferes|paro de trenes|paro de subtes|paro en trenes|paro ferroviario|paro de micros|paro de omnibus|paro sorpresivo|huelga nacional|huelga general|sin colectivos|no circulan colectivos|no hay colectivos|no funcionan los colectivos|sin trenes|no hay trenes|no circulan trenes|no funcionan los trenes|servicio interrumpido|interrupcion del servicio|interrupcion total|sin servicio|servicio suspendido|suspension del servicio|suspenden el servicio|servicio limitado|cancelacion de servicios|servicios cancelados|cese de actividades|paralizacion del transporte|paro de la uta|uta paro|la fraternidad|union ferroviaria|paro.*cgt|cgt.*paro|asamblea.*colectivo|colectivo.*asamblea|conciliacion obligatoria.*transporte|medida de fuerza.*(colectivo|tren|transporte|chofer)|(?:colectivo|tren|transporte|chofer).*medida de fuerza)\b/.test(
        titleNorm
      ) ||
      /\b(paro de colectivos|paro de transporte|paro de choferes|paro de trenes|paro de subtes|paro ferroviario|paro nacional de transporte|paro general de transporte|servicio interrumpido|interrupcion total del servicio|sin colectivos|sin trenes)\b/.test(
        combinedNorm
      );
    const isCriticalCutOrDisaster =
      /\b(corte total|corte total de ruta|corte en ruta|corte en panamericana|ruta cortada|rutas cortadas|panamericana cortada|autopista cortada|avenida cortada|accesos cortados|puente cortado|puente zarate.*cort|bloqueo total|derrumbe|explosion|incendio forestal|incendio en ruta|incendio de colectivo|incendio de micro|choque fatal|accidente fatal|vuelco fatal|siniestro fatal|colision multiple|conductor fallecido|una persona murio|murieron|murio.*choque|fallecio.*accidente|multiples heridos.*ruta|choque multiple|choque en cadena|evacuacion masiva|colapso vial|caos de transito|transito interrumpido|transito cortado|transito paralizado|circulacion interrumpida)\b/.test(
        combinedNorm
      );

    // 2. Desvíos y novedades operativas de colectivos y trenes
    const isTransportDetour =
      /\b(desvio de colectivo|desvios de colectivos|desvio de transporte|desvio de lineas|desvios de lineas|desvio en el recorrido|desvio de transito|desvios de transito|cambio de recorrido|cambian el recorrido|modifican el recorrido|modifica el recorrido|recorrido limitado|cambio de parada|trasladan la parada|nuevas paradas|linea 228|linea 194|linea 204|ramal 228|ramal zarate|tren mitre|linea mitre|tren sarmiento|linea sarmiento|trenes argentinos|frecuencias.*(?:colectivo|tren|micro)|cronograma.*(?:colectivo|tren|micro)|horarios de (?:colectivos|trenes|micros)|como viajar.*(?:colectivo|tren|micro|lujan|zarate|campana|escobar)|como funciona(?:n)? (?:el |los )?(?:colectivo|tren|micro|transporte)|colectivos.*desvio|trenes.*demoras|trenes.*cancelad|colectivos.*demoras|demoras en (?:los trenes|el tren|colectivos|lineas|el servicio)|paso a nivel.*cerrad|barrera.*baja)\b/.test(
        combinedNorm
      );

    // 3. Trabajos de reparación de rutas y calles donde circulan colectivos
    const isRoadWork =
      !/\b(obra social|obras sociales|obra de teatro|obra teatral|obra de arte|obra literaria|mano de obra)\b/.test(
        titleNorm
      ) &&
      /\b(bacheo|repavimentacion|repavimentar|repavimentan|pavimentacion|pavimentan|asfaltado|asfalto|obras viales|obra vial|obras en la ruta|obra en la ruta|obras en ruta|trabajos viales|trabajos de reparacion|trabajos en la ruta|trabajos en calle|trabajos en los barrios|reparacion de (?:la )?(?:ruta|calle|avenida|av\.|puente|rotonda|colectora|autopista|calzada)|reparan (?:la |el )?(?:ruta|calle|avenida|puente|rotonda|colectora|calzada)|reparando (?:la |el )?(?:ruta|calle|avenida|calzada)|arreglo de calle|arreglos en (?:la )?(?:ruta|calle|avenida|colectora)|mantenimiento vial|mejoras viales|fresado|recapado|corte por obra|cortes por obra|desvio por obra|desvios por obra|cierre de calle|cierre parcial|rotonda.*obra|avenida.*obra|calle.*obra|colectora.*obra|puente.*obra|puente.*reparacion|paso a nivel.*obra|semaforo.*fuera de servicio|obra de drenaje|obras hidraulicas.*calle|repavimentan)\b/.test(
        combinedNorm
      );

    // 4. Accidentes, choques y dificultades de circulación en vía pública o ruta
    const isCrashOrAccident =
      /\b(choque|chocaron|choco|colision|colisionaron|accidente|accidentes|siniestro vial|siniestros viales|vuelco|volco|camion volcado|auto volcado|atropello|atropellaron|despiste|despisto|triple choque|cadena de choques|incrustarse|incrusto|incrustaron|estrellarse|estrello|estrellaron|embistio|embistieron|impacto.*colectivo|impacto.*camion|contra un colectivo|contra un camion|choco.*colectivo|choco.*camion|accidente.*ruta|accidente.*panamericana|incendio de camion|camion incendiado|micro incendiado)\b/.test(
        titleNorm
      );

    // 5. Todo lo referido al clima, alertas meteorológicas, tormentas, viento, niebla y crecidas
    const isPreventiveMunicipalWork =
      /\b(prevenir anegamiento|prevencion de anegamiento|sumo .*maquina|nueva.*maquina|trabajos en los barrios|limpieza de desague|mantenimiento de desague)\b/.test(
        titleNorm
      );
    const isNonWeatherClimaPhrase =
      /\b(clima politico|clima social|clima electoral|clima de negocios|clima tenso|clima laboral|clima economico|clima de fiesta|clima festivo|clima de tension|clima de incertidumbre|clima institucional)\b/.test(
        combinedNorm
      ) &&
      !/\b(lluvia|tormenta|granizo|viento|rafaga|smn|meteorolog|pronostico|temporal|sudestada|inundacion|anegamiento|niebla|neblina|ola de calor|ola polar|helada|precipitacion|chubasco|llovizna|temperatura)\b/.test(
        combinedNorm
      );
    const isWeatherNews =
      !isNonWeatherClimaPhrase &&
      !isPreventiveMunicipalWork &&
      /\b(clima|pronostico|tiempo hoy|el tiempo en|smn|servicio meteorologico|alerta meteorologica|alertas meteorologicas|alerta amarilla|alerta naranja|alerta roja|tormenta|tormentas|lluvia|lluvias|llovizna|lloviznas|chubasco|chubascos|diluvio|precipitaciones|granizo|viento|vientos fuertes|rafagas|temporal|temporales|sudestada|crecida|rio parana|desborde|inundacion|inundaciones|anegamiento|anegamientos|anegadas|anegada|arbol caido|poste caido|niebla|neblina|baja visibilidad|ola de calor|calor extremo|temperaturas extremas|ola polar|frio polar|helada|heladas|actividad electrica|tormenta electrica|sensacion termica|temperatura maxima|temperatura minima|meteorologia|meteorologico)\b/.test(
        combinedNorm
      );
    const isSevereWeather =
      isWeatherNews &&
      /\b(alerta roja|alerta naranja|tormenta fuerte|tormentas fuertes|tormenta severa|tormentas severas|granizo|fuerte temporal|temporal severo|sudestada|inundacion|inundaciones|anegamiento|anegamientos|crecida|arbol caido|poste caido|desborde|ciclon|tornado)\b/.test(
        combinedNorm
      );

    const isRoadDisruption =
      /\b(corte de transito|corte parcial|corte programado|cortes de calle|calles cortadas|calle cortada|cortan la|cortan el|cortaron la|cortaron el|carril reducido|carriles reducidos|calzada reducida|embotellamiento|congestion vehicular|transito lento|transito cargado|demoras en (?:el transito|panamericana|ruta)|ruta.*anegad|rutas.*afectad|caminos.*afectad|estado de las rutas|camino cortado|manifestacion|piquete|piquetes|marcha.*transito|protesta.*corta|acampe|bloqueo en ruta|bloqueo de ruta)\b/.test(
        combinedNorm
      );

    // Rechazar si es fuera de tema o si no cumple ningún patrón vial/clima/alto impacto
    if (
      isOffTopic &&
      !isSaqueoOrSiege &&
      !isParoNacional &&
      !isCriticalCutOrDisaster &&
      !isWeatherNews
    ) {
      return null;
    }

    let category: TrafficNewsItemServer['category'] | null = null;
    let severity: 'rojo' | 'amarillo' = 'amarillo';
    let tag = `TRÁNSITO · ${sourceLabel.toUpperCase()}`;
    let impactTail = 'puede dificultar la circulación en vía pública o ruta';

    if (isSaqueoOrSiege) {
      category = 'alto_impacto';
      severity = 'rojo';
      tag = `ALERTA CRÍTICA · ${sourceLabel.toUpperCase()}`;
      impactTail = 'alto impacto en vía pública, extremar precaución al circular';
    } else if (isParoNacional) {
      category = 'paro_transporte';
      severity = 'rojo';
      tag = `PARO · ${sourceLabel.toUpperCase()}`;
      impactTail = 'puede afectar frecuencias y circulación de colectivos, trenes y rutas';
    } else if (isCriticalCutOrDisaster) {
      category = 'corte_ruta';
      severity = 'rojo';
      tag = `CORTE CRÍTICO · ${sourceLabel.toUpperCase()}`;
      impactTail = 'dificulta gravemente la circulación en vía pública y ruta';
    } else if (isCrashOrAccident) {
      // Asegurar que mencione contexto vial o sea de portal local
      const hasRoadContext =
        /\b(ruta|panamericana|avenida|av\.|calle|puente|rotonda|colectivo|camion|auto|moto|peaton|ciclista|transito|esquina|cruce|km|autopista|acceso|bajada|subida|estacion|paso a nivel)\b/.test(
          combinedNorm
        );
      if (!hasRoadContext && sourceId === 'infobae') {
        return null;
      }
      category = 'accidente_choque';
      severity = 'amarillo';
      tag = `ACCIDENTE · ${sourceLabel.toUpperCase()}`;
      impactTail = 'posibles demoras y desvíos en la circulación';
    } else if (isTransportDetour) {
      category = 'desvio_transporte';
      severity = 'amarillo';
      tag = `DESVÍO / TRANSPORTE · ${sourceLabel.toUpperCase()}`;
      impactTail = 'posibles cambios de recorrido, paradas o demoras en el servicio';
    } else if (isRoadWork) {
      category = 'obras_viales';
      severity = 'amarillo';
      tag = `OBRAS VIALES · ${sourceLabel.toUpperCase()}`;
      impactTail = 'trabajos de reparación en ruta/calle con posibles desvíos y reducción de carril';
    } else if (isWeatherNews) {
      // Para Infobae, asegurar que el pronóstico/alerta sea nacional, AMBA, PBA o local
      if (sourceId === 'infobae') {
        const mentionsRelevantGeo =
          /\b(argentina|todo el pais|a nivel nacional|amba|caba|buenos aires|pba|conurbano|norte bonaerense|zarate|campana|escobar|lima|lujan|tigre|pilar|san isidro|san martin|vicente lopez|ruta 9|panamericana|rio parana)\b/.test(
            combinedNorm
          );
        const mentionsOtherProvinceOnly =
          /\b(cordoba|mendoza|salta|jujuy|tucuman|misiones|corrientes|neuquen|rio negro|bariloche|ushuaia|chubut|santa cruz|san juan|san luis|catamarca|la rioja|formosa|chaco|santiago del estero)\b/.test(
            titleNorm
          ) && !mentionsRelevantGeo;
        if (mentionsOtherProvinceOnly) {
          return null;
        }
        if (!mentionsRelevantGeo) {
          return null;
        }
      }
      category = 'clima_calzada';
      severity = isSevereWeather ? 'rojo' : 'amarillo';
      tag = `${isSevereWeather ? 'ALERTA CLIMA' : 'CLIMA'} · ${sourceLabel.toUpperCase()}`;
      impactTail = isSevereWeather
        ? 'condiciones climáticas adversas: extremar precaución al viajar y prever demoras'
        : 'información meteorológica relevante para planificar tu traslado diario';
    } else if (isRoadDisruption) {
      const isProtest = /\b(manifestacion|piquete|piquetes|marcha|protesta|acampe|bloqueo)\b/.test(
        combinedNorm
      );
      category = isProtest ? 'protesta_vial' : 'corte_ruta';
      severity = 'amarillo';
      tag = isProtest
        ? `CORTES · ${sourceLabel.toUpperCase()}`
        : `RUTAS · ${sourceLabel.toUpperCase()}`;
      impactTail = 'puede generar desvíos y demoras en vía pública';
    }

    if (!category) return null;

    // Descartar noticias demasiado viejas (clima: 3 días; resto: 5-7 días)
    const maxAgeMs =
      category === 'clima_calzada'
        ? 3 * 24 * 60 * 60 * 1000
        : category === 'alto_impacto' || category === 'paro_transporte'
        ? 5 * 24 * 60 * 60 * 1000
        : 7 * 24 * 60 * 60 * 1000;
    if (Date.now() - candidate.publishedAtMs > maxAgeMs) {
      return null;
    }

    // Asignación estricta e inteligente a líneas de colectivos según corredor observado
    const corridors = new Set<NewsCorridorServer>();
    const isRegionalWeather =
      category === 'clima_calzada' &&
      /\b(todo el pais|a nivel nacional|amba|caba|buenos aires|pba|conurbano|norte bonaerense|smn|alerta meteorologica|alerta amarilla|alerta naranja|alerta roja|ola de calor|ola polar|sudestada|temporal)\b/.test(
        combinedNorm
      );
    const isNationalOrTrunk =
      isSaqueoOrSiege ||
      isParoNacional ||
      isRegionalWeather ||
      /\b(todo el pais|a nivel nacional|en todo el territorio|paro nacional|paro general|paro de transporte|estado de sitio|toque de queda|linea mitre|tren mitre|ramal zarate|ruta 9|ruta nacional 9|panamericana|acceso norte|autopista panamericana)\b/.test(
        titleNorm
      ) ||
      /\b(todo el pais|a nivel nacional|en todo el territorio|linea mitre|tren mitre|ramal zarate|ruta nacional 9|autopista panamericana|panamericana)\b/.test(
        combinedNorm
      );

    if (isNationalOrTrunk) {
      corridors.add('all');
    } else {
      const mentionsZarate = /\b(zarate|puente zarate|brazo largo|ruta 12|ruta 14|ruta 193)\b/.test(combinedNorm);
      const mentionsLima = /\b(lima)\b/.test(combinedNorm);
      const mentionsCampana = /\b(campana|malvinas|otamendi|rio lujan|rotonda mcdonald|colectora|ruta 6)\b/.test(combinedNorm);
      const mentionsEscobar = /\b(escobar|garin|maschwitz|matheu|loma verde|ruta 25)\b/.test(combinedNorm);
      const mentionsLujan = /\b(lujan|capilla del senor|exaltacion|los cardales|open door|jauregui|cortinez|torres|ruta 5|ruta 7|acceso oeste)\b/.test(combinedNorm);

      if (mentionsZarate) {
        corridors.add('zarate-campana');
        corridors.add('zarate-lujan');
        corridors.add('zarate-escobar');
        corridors.add('linea-194');
        corridors.add('linea-204');
        corridors.add('lima-zarate');
      }
      if (mentionsLima) {
        corridors.add('lima-zarate');
      }
      if (mentionsCampana) {
        corridors.add('zarate-campana');
        corridors.add('zarate-escobar');
        corridors.add('linea-194');
        corridors.add('linea-204');
      }
      if (mentionsEscobar) {
        corridors.add('zarate-escobar');
        corridors.add('linea-194');
        corridors.add('linea-204');
      }
      if (mentionsLujan) {
        corridors.add('zarate-lujan');
      }

      if (corridors.size === 0) {
        if (sourceId === 'diariodelujan') {
          corridors.add('zarate-lujan');
        } else if (sourceId === 'eldiadeescobar') {
          corridors.add('zarate-escobar');
          corridors.add('linea-194');
          corridors.add('linea-204');
        } else if (sourceId === 'lavozdezarate' || sourceId === '360noticia') {
          corridors.add('zarate-campana');
          corridors.add('zarate-lujan');
          corridors.add('zarate-escobar');
          corridors.add('linea-194');
          corridors.add('linea-204');
          corridors.add('lima-zarate');
        } else {
          // Noticias de Infobae sin impacto nacional ni mención a ninguno de los corredores se descartan
          return null;
        }
      }
    }

    const cleanHeadline = stripToSafePlainText(candidate.title, 125).replace(/[.]+$/, '');
    const summary = `${cleanHeadline}. Impacto: ${impactTail}.`;
    const idSeed = normalizeForTrafficMatch(`${sourceId}_${cleanHeadline}`).replace(/[^a-z0-9]/g, '').slice(0, 40);

    return {
      id: `news_${idSeed}`,
      sourceId,
      sourceLabel,
      category,
      severity,
      tag,
      headline: cleanHeadline,
      summary,
      affectedCorridors: Array.from(corridors),
      publishedAtMs: candidate.publishedAtMs,
    };
  }

  async function fetchTextWithTimeout(url: string, timeoutMs = 7500): Promise<{ ok: boolean; status: number; text: string }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(url, {
        signal: controller.signal,
        cache: 'no-store',
        headers: {
          Accept: 'text/html,application/rss+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'es-AR,es;q=0.9',
          'Cache-Control': 'no-cache, no-store, max-age=0',
          Pragma: 'no-cache',
          'User-Agent': NEWS_UA,
        },
      });
      if (!resp.ok) {
        return { ok: false, status: resp.status, text: '' };
      }
      const text = await resp.text();
      return { ok: true, status: resp.status, text };
    } catch {
      return { ok: false, status: 0, text: '' };
    } finally {
      clearTimeout(timer);
    }
  }

  function deduplicateTrafficItems(items: TrafficNewsItemServer[]): TrafficNewsItemServer[] {
    const kept: TrafficNewsItemServer[] = [];
    const keptTokenSets: Set<string>[] = [];
    const stop = new Set([
      'el', 'la', 'los', 'las', 'de', 'del', 'en', 'un', 'una', 'por', 'para', 'con', 'que', 'se', 'y', 'a', 'al', 'es', 'son', 'fue', 'hoy', 'tras', 'luego', 'zona', 'ruta', 'rutas',
    ]);
    for (const item of items) {
      const tokens = new Set(
        normalizeForTrafficMatch(item.headline)
          .split(/[^a-z0-9]+/)
          .filter((t) => t.length >= 4 && !stop.has(t))
      );
      let isDup = false;
      for (const prev of keptTokenSets) {
        if (tokens.size === 0 || prev.size === 0) continue;
        let overlap = 0;
        for (const tok of tokens) {
          if (prev.has(tok)) overlap += 1;
        }
        const ratio = overlap / Math.min(tokens.size, prev.size);
        if (overlap >= 3 && ratio >= 0.65) {
          isDup = true;
          break;
        }
      }
      if (!isDup) {
        kept.push(item);
        keptTokenSets.push(tokens);
      }
    }
    return kept;
  }

  async function refreshTrafficNewsPayload(): Promise<TrafficNewsPayloadServer> {
    if (trafficNewsInFlight) {
      return trafficNewsInFlight;
    }

    const run = async (): Promise<TrafficNewsPayloadServer> => {
      const [
        r360,
        r360Rss,
        rLavoz,
        rEscobar,
        rEscobarRss,
        rInfobaeSoc,
        rInfobaePol,
        rLujanFeed,
      ] = await Promise.all([
        fetchTextWithTimeout('https://www.360noticia.com'),
        fetchTextWithTimeout(
          'https://news.google.com/rss/search?q=site:360noticia.com+when:7d&hl=es-419&gl=AR&ceid=AR:es-419'
        ),
        fetchTextWithTimeout('https://www.diariolavozdezarate.com'),
        fetchTextWithTimeout('https://eldiadeescobar.com.ar'),
        fetchTextWithTimeout(
          'https://news.google.com/rss/search?q=site:eldiadeescobar.com.ar+when:7d&hl=es-419&gl=AR&ceid=AR:es-419'
        ),
        fetchTextWithTimeout('https://www.infobae.com/arc/outboundfeeds/rss/category/sociedad/'),
        fetchTextWithTimeout('https://www.infobae.com/arc/outboundfeeds/rss/category/politica/'),
        fetchTextWithTimeout('https://diariodelujan.com/feed/'),
      ]);

      const collected: TrafficNewsItemServer[] = [];
      const sourcesChecked: TrafficNewsPayloadServer['sourcesChecked'] = [];
      const successfulSources = new Set<NewsSourceIdServer>();
      const sourceHeadlines: Partial<Record<NewsSourceIdServer, TrafficNewsHeadlineServer[]>> = {};

      const storeCleanHeadlines = (
        srcId: NewsSourceIdServer,
        candidates: Array<{ title: string; snippet: string; publishedAtMs: number }>
      ) => {
        const seen = new Set<string>();
        const cleanList: TrafficNewsHeadlineServer[] = [];
        const sorted = [...candidates].sort((a, b) => (b.publishedAtMs || 0) - (a.publishedAtMs || 0));
        for (const c of sorted) {
          const title = stripToSafePlainText(c.title, 125).replace(/[.]+$/, '').trim();
          if (title.length < 24) continue;
          const normT = normalizeForTrafficMatch(title);
          if (
            /\b(diario regional|suscriptores|policiales|actualidad|deportes|economia|sociedad|inicio|contacto|menu)\b/.test(
              normT
            ) &&
            title.length < 40
          ) {
            continue;
          }
          if (/^(la voz de zarate|360\s*noticia|el dia de escobar|diario de lujan|infobae)\b/.test(normT) && title.includes('|')) {
            continue;
          }
          if (seen.has(normT)) continue;
          seen.add(normT);
          cleanList.push({ title, publishedAtMs: c.publishedAtMs || Date.now() });
          if (cleanList.length >= 8) break;
        }
        if (cleanList.length > 0) {
          sourceHeadlines[srcId] = cleanList;
        }
      };

      // 1. 360noticia.com (Campana · HTML directo + índice RSS para fechas reales y cobertura completa)
      const campanaCandidates: Array<{ title: string; snippet: string; publishedAtMs: number }> = [];
      if (r360.ok && r360.text) {
        campanaCandidates.push(
          ...parseHtmlHeadlinesPlain(
            r360.text,
            /<h2[^>]*class="[^"]*post-title[^"]*"[^>]*>\s*<a[^>]*>([\s\S]*?)<\/a>/gi,
            55
          )
        );
      }
      if (r360Rss.ok && r360Rss.text) {
        campanaCandidates.push(...parseRssItemsPlain(r360Rss.text, 50));
      }
      if (campanaCandidates.length > 0) {
        storeCleanHeadlines('360noticia', campanaCandidates);
        const matched = campanaCandidates
          .map((h) => classifyAndSummarizeTrafficNews(h, '360noticia', '360Noticia'))
          .filter((x): x is TrafficNewsItemServer => x !== null);
        collected.push(...matched);
        successfulSources.add('360noticia');
        sourcesChecked.push({
          id: '360noticia',
          label: '360Noticia',
          ok: true,
          fetchedVia: r360.ok && r360.text ? 'direct' : 'rss_index',
          extractedCount: matched.length,
        });
      } else {
        sourcesChecked.push({
          id: '360noticia',
          label: '360Noticia',
          ok: false,
          fetchedVia: 'error',
          extractedCount: 0,
        });
      }

      // 2. diariolavozdezarate.com (Zárate · directo o índice RSS público si Cloudflare responde 403/503)
      if (rLavoz.ok && rLavoz.text && !/Just a moment\.\.\./i.test(rLavoz.text)) {
        const heads = parseHtmlHeadlinesPlain(
          rLavoz.text,
          /<h[1-3][^>]*>\s*(?:<a[^>]*>)?([\s\S]*?)(?:<\/a>)?\s*<\/h[1-3]>/gi,
          55
        );
        storeCleanHeadlines('lavozdezarate', heads);
        const matched = heads
          .map((h) => classifyAndSummarizeTrafficNews(h, 'lavozdezarate', 'La Voz de Zárate'))
          .filter((x): x is TrafficNewsItemServer => x !== null);
        collected.push(...matched);
        successfulSources.add('lavozdezarate');
        sourcesChecked.push({
          id: 'lavozdezarate',
          label: 'La Voz de Zárate',
          ok: true,
          fetchedVia: 'direct',
          extractedCount: matched.length,
        });
      } else {
        const rssFallback = await fetchTextWithTimeout(
          'https://news.google.com/rss/search?q=site:diariolavozdezarate.com+when:7d&hl=es-419&gl=AR&ceid=AR:es-419'
        );
        if (rssFallback.ok && rssFallback.text) {
          const items = parseRssItemsPlain(rssFallback.text, 55);
          storeCleanHeadlines('lavozdezarate', items);
          const matched = items
            .map((h) => classifyAndSummarizeTrafficNews(h, 'lavozdezarate', 'La Voz de Zárate'))
            .filter((x): x is TrafficNewsItemServer => x !== null);
          collected.push(...matched);
          successfulSources.add('lavozdezarate');
          sourcesChecked.push({
            id: 'lavozdezarate',
            label: 'La Voz de Zárate',
            ok: true,
            fetchedVia: 'rss_index',
            extractedCount: matched.length,
          });
        } else {
          sourcesChecked.push({
            id: 'lavozdezarate',
            label: 'La Voz de Zárate',
            ok: false,
            fetchedVia: 'error',
            extractedCount: 0,
          });
        }
      }

      // 3. eldiadeescobar.com.ar (Escobar · HTML directo + índice RSS para fechas reales y cobertura completa)
      const escobarCandidates: Array<{ title: string; snippet: string; publishedAtMs: number }> = [];
      if (rEscobar.ok && rEscobar.text) {
        escobarCandidates.push(
          ...parseHtmlHeadlinesPlain(
            rEscobar.text,
            /<a[^>]*class="[^"]*\btitle\b[^"]*"[^>]*>([\s\S]*?)<\/a>/gi,
            50
          )
        );
      }
      if (rEscobarRss.ok && rEscobarRss.text) {
        escobarCandidates.push(...parseRssItemsPlain(rEscobarRss.text, 50));
      }
      if (escobarCandidates.length > 0) {
        storeCleanHeadlines('eldiadeescobar', escobarCandidates);
        const matched = escobarCandidates
          .map((h) => classifyAndSummarizeTrafficNews(h, 'eldiadeescobar', 'El Día de Escobar'))
          .filter((x): x is TrafficNewsItemServer => x !== null);
        collected.push(...matched);
        successfulSources.add('eldiadeescobar');
        sourcesChecked.push({
          id: 'eldiadeescobar',
          label: 'El Día de Escobar',
          ok: true,
          fetchedVia: rEscobar.ok && rEscobar.text ? 'direct' : 'rss_index',
          extractedCount: matched.length,
        });
      } else {
        sourcesChecked.push({
          id: 'eldiadeescobar',
          label: 'El Día de Escobar',
          ok: false,
          fetchedVia: 'error',
          extractedCount: 0,
        });
      }

      // 4. infobae.com (RSS Argentina Sociedad + Política)
      if (rInfobaeSoc.ok || rInfobaePol.ok) {
        const items = [
          ...(rInfobaeSoc.ok ? parseRssItemsPlain(rInfobaeSoc.text, 70) : []),
          ...(rInfobaePol.ok ? parseRssItemsPlain(rInfobaePol.text, 50) : []),
        ];
        storeCleanHeadlines('infobae', items);
        const matched = items
          .map((h) => classifyAndSummarizeTrafficNews(h, 'infobae', 'Infobae'))
          .filter((x): x is TrafficNewsItemServer => x !== null);
        collected.push(...matched);
        successfulSources.add('infobae');
        sourcesChecked.push({
          id: 'infobae',
          label: 'Infobae',
          ok: true,
          fetchedVia: 'rss',
          extractedCount: matched.length,
        });
      } else {
        sourcesChecked.push({
          id: 'infobae',
          label: 'Infobae',
          ok: false,
          fetchedVia: 'error',
          extractedCount: 0,
        });
      }

      // 5. diariodelujan.com (Luján · RSS /feed/ con respaldo directo HTML e índice RSS)
      if (rLujanFeed.ok && /<item\b/i.test(rLujanFeed.text)) {
        const items = parseRssItemsPlain(rLujanFeed.text, 55);
        storeCleanHeadlines('diariodelujan', items);
        const matched = items
          .map((h) => classifyAndSummarizeTrafficNews(h, 'diariodelujan', 'Diario de Luján'))
          .filter((x): x is TrafficNewsItemServer => x !== null);
        collected.push(...matched);
        successfulSources.add('diariodelujan');
        sourcesChecked.push({
          id: 'diariodelujan',
          label: 'Diario de Luján',
          ok: true,
          fetchedVia: 'rss',
          extractedCount: matched.length,
        });
      } else {
        const rLujanHtml = await fetchTextWithTimeout('https://diariodelujan.com/');
        if (rLujanHtml.ok && rLujanHtml.text) {
          const heads = parseHtmlHeadlinesPlain(
            rLujanHtml.text,
            /<h[1-3][^>]*>\s*(?:<a[^>]*>)?([\s\S]*?)(?:<\/a>)?\s*<\/h[1-3]>/gi,
            50
          );
          storeCleanHeadlines('diariodelujan', heads);
          const matched = heads
            .map((h) => classifyAndSummarizeTrafficNews(h, 'diariodelujan', 'Diario de Luján'))
            .filter((x): x is TrafficNewsItemServer => x !== null);
          collected.push(...matched);
          successfulSources.add('diariodelujan');
          sourcesChecked.push({
            id: 'diariodelujan',
            label: 'Diario de Luján',
            ok: true,
            fetchedVia: 'direct',
            extractedCount: matched.length,
          });
        } else {
          const rLujanGnews = await fetchTextWithTimeout(
            'https://news.google.com/rss/search?q=site:diariodelujan.com+when:7d&hl=es-419&gl=AR&ceid=AR:es-419'
          );
          if (rLujanGnews.ok && rLujanGnews.text) {
            const items = parseRssItemsPlain(rLujanGnews.text, 45);
            storeCleanHeadlines('diariodelujan', items);
            const matched = items
              .map((h) => classifyAndSummarizeTrafficNews(h, 'diariodelujan', 'Diario de Luján'))
              .filter((x): x is TrafficNewsItemServer => x !== null);
            collected.push(...matched);
            successfulSources.add('diariodelujan');
            sourcesChecked.push({
              id: 'diariodelujan',
              label: 'Diario de Luján',
              ok: true,
              fetchedVia: 'rss_index',
              extractedCount: matched.length,
            });
          } else {
            sourcesChecked.push({
              id: 'diariodelujan',
              label: 'Diario de Luján',
              ok: false,
              fetchedVia: 'error',
              extractedCount: 0,
            });
          }
        }
      }

      // Actualizar registro de vigencia (8 hs máximo desde firstSeenAtMs; se baja si deja de estar vigente en la fuente)
      const nowMs = Date.now();
      const dedupedFresh = deduplicateTrafficItems(collected);
      const seenIdsThisFetch = new Set<string>();

      for (const item of dedupedFresh) {
        seenIdsThisFetch.add(item.id);
        const existing = trafficNewsRegistry.get(item.id);
        if (existing && nowMs - existing.firstSeenAtMs < TRAFFIC_NEWS_MAX_PERSISTENCE_MS) {
          existing.item = {
            ...item,
            firstSeenAtMs: existing.firstSeenAtMs,
            lastSeenAtMs: nowMs,
            isStillActive: true,
            isPersisting: nowMs - existing.firstSeenAtMs >= 20 * 60 * 1000,
          };
          existing.lastSeenAtMs = nowMs;
          existing.isStillActive = true;
        } else {
          trafficNewsRegistry.set(item.id, {
            item: {
              ...item,
              firstSeenAtMs: nowMs,
              lastSeenAtMs: nowMs,
              isStillActive: true,
              isPersisting: false,
            },
            firstSeenAtMs: nowMs,
            lastSeenAtMs: nowMs,
            isStillActive: true,
          });
        }
      }

      for (const [id, entry] of trafficNewsRegistry.entries()) {
        // Expirar definitivamente a las 8 hs desde primera detección
        if (nowMs - entry.firstSeenAtMs >= TRAFFIC_NEWS_MAX_PERSISTENCE_MS) {
          trafficNewsRegistry.delete(id);
          continue;
        }
        // Si la fuente respondió OK y la noticia ya no figura publicada, perdió vigencia y se retira
        if (successfulSources.has(entry.item.sourceId) && !seenIdsThisFetch.has(id)) {
          entry.isStillActive = false;
          entry.item.isStillActive = false;
          trafficNewsRegistry.delete(id);
        }
      }

      const activeItems = Array.from(trafficNewsRegistry.values())
        .filter((e) => e.isStillActive)
        .map((e) => ({
          ...e.item,
          firstSeenAtMs: e.firstSeenAtMs,
          lastSeenAtMs: e.lastSeenAtMs,
          isStillActive: true,
          isPersisting: nowMs - e.firstSeenAtMs >= 20 * 60 * 1000,
        }));

      const rankSeverity = (s: 'rojo' | 'amarillo') => (s === 'rojo' ? 2 : 1);
      activeItems.sort((a, b) => {
        // Dar protagonismo a noticias más nuevas primero, luego severidad roja > amarilla
        const aNew = (nowMs - (a.firstSeenAtMs || nowMs)) < 20 * 60 * 1000 ? 1 : 0;
        const bNew = (nowMs - (b.firstSeenAtMs || nowMs)) < 20 * 60 * 1000 ? 1 : 0;
        if (aNew !== bNew) return bNew - aNew;
        const sDiff = rankSeverity(b.severity) - rankSeverity(a.severity);
        if (sDiff !== 0) return sDiff;
        return (b.firstSeenAtMs || b.publishedAtMs) - (a.firstSeenAtMs || a.publishedAtMs);
      });

      // Preservar titulares previos de una fuente si falló momentáneamente en esta corrida
      const prevHeadlines = trafficNewsLastSuccess?.sourceHeadlines;
      if (prevHeadlines) {
        const allSources: NewsSourceIdServer[] = [
          '360noticia',
          'lavozdezarate',
          'eldiadeescobar',
          'infobae',
          'diariodelujan',
        ];
        for (const srcId of allSources) {
          if (!sourceHeadlines[srcId] && !successfulSources.has(srcId) && prevHeadlines[srcId]?.length) {
            sourceHeadlines[srcId] = prevHeadlines[srcId];
          }
        }
      }

      const finalItems = activeItems.slice(0, 28);
      const signatureParts = [
        ...finalItems.map((it) => `${it.id}|${it.severity}|${it.headline}`),
        ...Object.entries(sourceHeadlines)
          .sort(([a], [b]) => a.localeCompare(b))
          .flatMap(([src, list]) => (list || []).map((h) => `${src}:${h.title}`)),
      ];
      const nextContentHash = crypto
        .createHash('sha1')
        .update(signatureParts.join('||'))
        .digest('hex')
        .slice(0, 16);
      if (nextContentHash !== trafficNewsLastContentHash) {
        trafficNewsLastContentHash = nextContentHash;
        trafficNewsLastChangedAt = nowMs;
      }

      const payload: TrafficNewsPayloadServer = {
        items: finalItems,
        sourceHeadlines,
        sourcesChecked,
        fetchedAt: nowMs,
        contentHash: nextContentHash,
        changedAt: trafficNewsLastChangedAt || nowMs,
      };

      trafficNewsCache = {
        expiresAt: nowMs + TRAFFIC_NEWS_CACHE_TTL_MS,
        payload,
      };
      trafficNewsLastSuccess = payload;

      return payload;
    };

    trafficNewsInFlight = run().finally(() => {
      trafficNewsInFlight = null;
    });
    return trafficNewsInFlight;
  }

  // Actualización continua 24/7 (todos los días, cada 10 minutos) de diarios, noticias viales, paros y alertas
  const trafficNewsWarmup = setTimeout(() => {
    void refreshTrafficNewsPayload().catch(() => {});
  }, 3000);
  if (typeof trafficNewsWarmup.unref === 'function') {
    trafficNewsWarmup.unref();
  }
  const trafficNewsBgTimer = setInterval(() => {
    void refreshTrafficNewsPayload().catch(() => {});
  }, TRAFFIC_NEWS_CACHE_TTL_MS);
  if (typeof trafficNewsBgTimer.unref === 'function') {
    trafficNewsBgTimer.unref();
  }

  app.get('/api/news/traffic-alerts', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const forceRefresh = req.query.force === '1';
    const nowReqMs = Date.now();
    if (
      trafficNewsCache &&
      trafficNewsCache.expiresAt > nowReqMs &&
      (!forceRefresh || nowReqMs - trafficNewsCache.payload.fetchedAt < 10_000)
    ) {
      res.json({ ok: true, data: { ...trafficNewsCache.payload, cached: true } });
      return;
    }

    try {
      const payload = await refreshTrafficNewsPayload();
      res.json({ ok: true, data: { ...payload, cached: false } });
    } catch (err: any) {
      if (trafficNewsLastSuccess) {
        res.json({
          ok: true,
          data: { ...trafficNewsLastSuccess, cached: true },
        });
        return;
      }
      res.status(502).json({
        ok: false,
        message: err?.message || 'No se pudieron obtener noticias viales externas.',
      });
    }
  });

  // --- Nivel del Río Paraná de las Palmas (Zárate) vía Copernicus Argentina (renovación cada 10 min) ---
  const RIVER_ZARATE_SOURCE_URL = 'https://copernicus.com.ar/rio/zarate';
  const RIVER_CACHE_TTL_MS = 10 * 60 * 1000;

  interface ZarateRiverLevelServer {
    station: string;
    river: string;
    heightMeters: number | null;
    heightLabel: string;
    status: 'normal' | 'alerta' | 'evacuacion';
    statusLabel: string;
    statusColorHex: string;
    alertLevelMeters: number;
    evacuationLevelMeters: number;
    percentOfAlert: number | null;
    trend: 'subiendo' | 'bajando' | 'estable';
    trendSymbol: '↑' | '↓' | '→';
    trendSummary: string;
    delta24hLabel: string;
    delta7dLabel: string;
    readingLabel: string;
    prefecturaLabel: string;
    distanceToAlertLabel: string;
    sourceUrl: string;
    sourceAttribution: string;
    fetchedAt: number;
  }

  let riverZarateCache: { expiresAt: number; payload: ZarateRiverLevelServer } | null = null;
  let riverZarateLastSuccess: ZarateRiverLevelServer | null = null;
  let riverZarateInFlight: Promise<ZarateRiverLevelServer> | null = null;

  function cleanRiverText(raw: string): string {
    return stripToSafePlainText(raw, 220)
      .replace(/\u00a0/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function parseCopernicusZarateHtml(html: string, fetchedAt: number): ZarateRiverLevelServer | null {
    const bigStart = html.indexOf('<div class="big">');
    const tilesStart = html.indexOf('<div class="tiles">');
    const scope =
      bigStart !== -1 && tilesStart !== -1 && tilesStart > bigStart
        ? html.slice(bigStart, tilesStart)
        : html;
    const tilesScope =
      tilesStart !== -1 ? html.slice(tilesStart, tilesStart + 1800) : html;

    const valMatch = scope.match(/<div class="v">([\s\S]*?)<\/div>/i);
    const rawVal = valMatch ? cleanRiverText(valMatch[1]) : '';
    const numMatch = rawVal.replace(',', '.').match(/(-?\d+(?:\.\d+)?)/);
    const heightMeters = numMatch ? Number(numMatch[1]) : null;
    if (heightMeters === null || !Number.isFinite(heightMeters)) {
      return null;
    }
    const heightLabel = rawVal || `${heightMeters.toFixed(2).replace('.', ',')} m`;

    const fMatches = [...scope.matchAll(/<p class="f">([\s\S]*?)<\/p>/gi)].map((m) =>
      cleanRiverText(m[1])
    );
    const readingLabel = fMatches[0] || '';
    const prefecturaLabel = fMatches[1] || '';

    const alertLevelMatch = html.match(/nivel de alerta<\/span>\s*es\s*([\d,]+)\s*m/i) ||
      html.match(/alerta\s+([\d,]+)\s*m/i);
    const evacLevelMatch = html.match(/evacuaci[oó]n<\/span>\s*,\s*([\d,]+)\s*m/i) ||
      html.match(/evacuaci[oó]n\s+([\d,]+)\s*m/i);
    const alertLevelMeters = alertLevelMatch
      ? Number(alertLevelMatch[1].replace(',', '.')) || 2.2
      : 2.2;
    const evacuationLevelMeters = evacLevelMatch
      ? Number(evacLevelMatch[1].replace(',', '.')) || 2.4
      : 2.4;

    const stMatch = scope.match(/<p class="st"[^>]*>([\s\S]*?)<\/p>/i);
    const stHtml = stMatch ? stMatch[1] : '';
    const stText = cleanRiverText(stHtml);
    const lblSpanMatch = stHtml.match(/<span class="lbl">([\s\S]*?)<\/span>/i);
    const rawLblNorm = lblSpanMatch ? normalizeForTrafficMatch(cleanRiverText(lblSpanMatch[1])) : '';

    let status: ZarateRiverLevelServer['status'] = 'normal';
    if (rawLblNorm) {
      if (rawLblNorm.includes('evacuac')) status = 'evacuacion';
      else if (rawLblNorm.includes('alerta')) status = 'alerta';
      else status = 'normal';
    } else if (heightMeters >= evacuationLevelMeters) {
      status = 'evacuacion';
    } else if (heightMeters >= alertLevelMeters) {
      status = 'alerta';
    }

    const statusLabel =
      status === 'evacuacion' ? 'Evacuación' : status === 'alerta' ? 'Alerta' : 'Normal';
    const statusColorHex =
      status === 'evacuacion' ? '#ef4444' : status === 'alerta' ? '#f59e0b' : '#38bdf8';

    const pctMatch = stText.match(/(\d+)\s*%/);
    const percentOfAlert = pctMatch ? Math.max(0, Math.min(200, Number(pctMatch[1]))) : null;

    const dMatches = [...scope.matchAll(/<p class="d(?:\s+([^"]*))?">([\s\S]*?)<\/p>/gi)].map((m) => ({
      cls: (m[1] || '').toLowerCase(),
      text: cleanRiverText(m[2]),
    }));
    const distanceToAlertLabel = dMatches.find((d) => !d.cls.includes('now'))?.text || '';
    const trendEntry = dMatches.find((d) => d.cls.includes('now'));
    const trendSummary = (trendEntry?.text || '').replace(/^[↑↓→]\s*/, '').trim();
    const trendNorm = normalizeForTrafficMatch(trendSummary);

    let trend: ZarateRiverLevelServer['trend'] = 'estable';
    if (trendEntry?.cls.includes('up') || trendNorm.includes('subiendo')) {
      trend = 'subiendo';
    } else if (trendEntry?.cls.includes('down') || trendNorm.includes('bajando')) {
      trend = 'bajando';
    }
    const trendSymbol: ZarateRiverLevelServer['trendSymbol'] =
      trend === 'subiendo' ? '↑' : trend === 'bajando' ? '↓' : '→';

    const tileMatches = [...tilesScope.matchAll(/<div class="tile">([\s\S]*?)<b[^>]*>([\s\S]*?)<\/b><\/div>/gi)];
    let delta24hLabel = '';
    let delta7dLabel = '';
    for (const tm of tileMatches) {
      const lbl = normalizeForTrafficMatch(cleanRiverText(tm[1]));
      const val = cleanRiverText(tm[2]).replace(/\u2212/g, '-');
      if (lbl.includes('24')) delta24hLabel = val;
      if (lbl.includes('7 d') || (lbl.includes('7') && lbl.includes('dia'))) delta7dLabel = val;
    }

    return {
      station: 'Zárate',
      river: 'Río Paraná de las Palmas',
      heightMeters,
      heightLabel,
      status,
      statusLabel,
      statusColorHex,
      alertLevelMeters,
      evacuationLevelMeters,
      percentOfAlert,
      trend,
      trendSymbol,
      trendSummary,
      delta24hLabel,
      delta7dLabel,
      readingLabel,
      prefecturaLabel,
      distanceToAlertLabel,
      sourceUrl: RIVER_ZARATE_SOURCE_URL,
      sourceAttribution: 'Copernicus Argentina · Prefectura Naval Argentina / SNIH / INA',
      fetchedAt,
    };
  }

  async function refreshZarateRiverLevel(): Promise<ZarateRiverLevelServer> {
    if (riverZarateInFlight) return riverZarateInFlight;
    const run = async (): Promise<ZarateRiverLevelServer> => {
      const resp = await fetchTextWithTimeout(RIVER_ZARATE_SOURCE_URL, 8500);
      if (!resp.ok || !resp.text) {
        if (riverZarateLastSuccess) return riverZarateLastSuccess;
        throw new Error(`Copernicus HTTP ${resp.status}`);
      }
      const nowMs = Date.now();
      const parsed = parseCopernicusZarateHtml(resp.text, nowMs);
      if (!parsed) {
        if (riverZarateLastSuccess) return riverZarateLastSuccess;
        throw new Error('No se pudo leer el nivel del río desde Copernicus.');
      }
      riverZarateCache = {
        expiresAt: nowMs + RIVER_CACHE_TTL_MS,
        payload: parsed,
      };
      riverZarateLastSuccess = parsed;
      return parsed;
    };
    riverZarateInFlight = run().finally(() => {
      riverZarateInFlight = null;
    });
    return riverZarateInFlight;
  }

  const riverWarmup = setTimeout(() => {
    void refreshZarateRiverLevel().catch(() => {});
  }, 4000);
  if (typeof riverWarmup.unref === 'function') {
    riverWarmup.unref();
  }
  const riverBgTimer = setInterval(() => {
    void refreshZarateRiverLevel().catch(() => {});
  }, RIVER_CACHE_TTL_MS);
  if (typeof riverBgTimer.unref === 'function') {
    riverBgTimer.unref();
  }

  app.get('/api/river/zarate', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const forceRefresh = req.query.force === '1';
    const nowReqMs = Date.now();
    if (
      riverZarateCache &&
      riverZarateCache.expiresAt > nowReqMs &&
      (!forceRefresh || nowReqMs - riverZarateCache.payload.fetchedAt < 10_000)
    ) {
      res.json({ ok: true, data: { ...riverZarateCache.payload, cached: true } });
      return;
    }

    try {
      const payload = await refreshZarateRiverLevel();
      res.json({ ok: true, data: { ...payload, cached: false } });
    } catch (err: any) {
      if (riverZarateLastSuccess) {
        res.json({ ok: true, data: { ...riverZarateLastSuccess, cached: true } });
        return;
      }
      res.status(502).json({
        ok: false,
        message: err?.message || 'No se pudo obtener el nivel del Río Paraná de las Palmas.',
      });
    }
  });

  app.post('/api/ai/mobility-insight', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        ok: false,
        errorCode: 'GEMINI_API_KEY_MISSING',
        message: 'GEMINI_API_KEY no configurada en el servidor.',
      });
      return;
    }

    const body = (req.body || {}) as MobilityInsightRequestBody;
    const corridorTitle = String(body.corridorTitle || 'Zárate ↔ Campana').slice(0, 120);
    const recentMessages = Array.isArray(body.recentMessages)
      ? body.recentMessages.slice(0, 12)
      : [];
    const activeEvents = Array.isArray(body.activeEvents)
      ? body.activeEvents.slice(0, 8)
      : [];
    const weather = body.weatherSummary || null;
    const rotonda = body.rotondaTraffic || null;
    const providers = body.providersSummary || {};
    const shared = body.sharedRideSummary || {};

    const userNotes = Array.isArray(body.userNotes) ? body.userNotes.slice(0, 6) : [];
    const clusterPatterns = Array.isArray(body.clusterPatterns) ? body.clusterPatterns.slice(0, 5) : [];

    const sampleText = Array.isArray(providers.sampleProviders) && providers.sampleProviders.length > 0
      ? providers.sampleProviders
          .slice(0, 4)
          .map((p) => {
            const svcLabel =
              p.serviceType === 'flete'
                ? 'Flete (WhatsApp directo)'
                : p.serviceType === 'delivery'
                ? 'Delivery (WhatsApp directo)'
                : p.serviceType === 'moto' || p.vehicleType === 'moto'
                ? 'Moto Taxi'
                : 'Auto Taxi';
            return `- ${p.name || 'Prestador'} (${svcLabel}${p.vehicleModel ? ` · ${p.vehicleModel}` : ''}, ${p.serviceType === 'flete' || p.serviceType === 'delivery' ? 'contacto por WhatsApp' : `${p.seats || (p.vehicleType === 'moto' ? 1 : 4)} plazas`}${typeof p.safetyIndex === 'number' ? `, ${p.safetyIndex}% seguridad` : ''}, zona ${p.zone || corridorTitle})`;
          })
          .join('\n')
      : 'Sin prestadores habilitados libres en este instante.';

    const sanitizedMessages = recentMessages
      .map((m) => {
        const clean = String(m?.text || '')
          .replace(/data:image\/[a-zA-Z0-9+.-]+;base64,[A-Za-z0-9+/=\s]+/gi, ' ')
          .replace(/https?:\/\/\S+/gi, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 220);
        const norm = clean
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9\s]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        const isPhotoPlaceholder = /^(?:foto compartida|imagen compartida|foto adjunta(?:da)?|imagen adjunta(?:da)?|foto|imagen|adjunto|photo|image|sin texto)$/.test(
          norm
        );
        return { ...m, text: norm.length >= 3 && !isPhotoPlaceholder ? clean : '' };
      })
      .filter((m) => Boolean(m.text));

    const messagesText =
      sanitizedMessages.length > 0
        ? sanitizedMessages
            .map((m) => `- [${m.ageLabel || 'reciente'}] (${m.role || 'pasajero'}) ${m.author || 'Vecino'}: "${m.text}"`)
            .join('\n')
        : 'Sin mensajes relevantes recientes en el chat.';

    const eventsText =
      activeEvents.length > 0
        ? activeEvents
            .map((e) => `- ${e.type || 'evento'}: ${e.title || ''}${e.streetAddress ? ` en ${e.streetAddress}` : ''}`)
            .join('\n')
        : 'Sin incidentes activos en el mapa.';

    const notesText =
      userNotes.length > 0
        ? userNotes.map((n) => `- "${String(n).slice(0, 140)}"`).join('\n')
        : 'Sin notas adicionales de usuarios.';

    const clustersText =
      clusterPatterns.length > 0
        ? clusterPatterns
            .map(
              (c) =>
                `- [SEMÁFORO ${String(c.semaforo || 'amarillo').toUpperCase()} · ${c.tag || 'PATRÓN'}] (${Number(c.clusterSize || 1)} señales) ${c.headline || ''}: ${c.guidanceText || ''}`
            )
            .join('\n')
        : 'Sin patrones compuestos detectados aún.';

    const weatherText = weather
      ? `Temperatura ${weather.temperatureC ?? '--'}°C · Condición: ${weather.conditionLabel || 'N/D'} (${weather.conditionKey || 'na'}) · Prob. lluvia: ${weather.rainProbability ?? 0}% · Llueve ahora: ${weather.isRaining ? 'SÍ' : 'NO'} · Riesgo alto lluvia: ${weather.isHighRainRisk ? 'SÍ' : 'NO'}${typeof weather.windSpeedKmH === 'number' ? ` · Viento ${weather.windSpeedKmH} km/h` : ''}`
      : 'Sin telemetría meteorológica disponible.';

    const rotondaText = rotonda
      ? `Estadio Rotonda McDonald's / Colectora: ${rotonda.label || rotonda.shortLabel || rotonda.stage || 'Fluido'} (${rotonda.summary || ''})${rotonda.hasNewerPositiveOverride ? ' · [NOTICIA POSITIVA DESPLAZÓ URGENCIAS PREVIAS]' : ''}`
      : 'Sin alertas en Rotonda McDonald\'s.';

    const sharedDestinationsList = Array.isArray(shared.sharedDestinations)
      ? shared.sharedDestinations.filter(Boolean).slice(0, 5)
      : [];
    const workTripsList = Array.isArray(shared.workTrips)
      ? shared.workTrips
          .map((w) => (w.empresaDestino && w.destino && w.empresaDestino !== w.destino ? `${w.empresaDestino} (${w.destino})` : w.empresaDestino || w.destino || ''))
          .filter(Boolean)
          .slice(0, 4)
      : [];

    const prompt = [
      `Corredor de colectivos analizado (SOLO colectivos, no mezclar trenes): ${corridorTitle}`,
      `Clima en tiempo real:\n${weatherText}`,
      `Tránsito Circuito Colectora / Rotonda McDonald's:\n${rotondaText}`,
      `Patrones ocultos detectados por el algoritmo de clustering y semáforo:\n${clustersText}`,
      `Notas reales de usuarios en la plataforma:\n${notesText}`,
      `Mensajes recientes del chat comunitario (solo vigentes dentro de ventana de banner 10 min):\n${messagesText}`,
      `Eventos activos en el mapa (solo vigentes dentro de exposición de 10 min):\n${eventsText}`,
      `Registro en tiempo real de prestadores habilitados:`,
      `- Total habilitados en servicio: ${Number(providers.totalActive || 0)}`,
      `- Disponibles (desocupados) ahora: ${Number(providers.availableCount || 0)} (${Number(providers.autoCount || 0)} Auto Taxi, ${Number(providers.motoCount || 0)} Moto Taxi, ${Number(providers.deliveryCount || 0)} Delivery por WhatsApp, ${Number(providers.fleteCount || 0)} Flete por WhatsApp)`,
      `Detalle de prestadores disponibles:\n${sampleText}`,
      `Ecosistema REAL de Viaje Compartido y Viajes Laborales (SOLO DESTINOS VIGENTES, SIN DATOS PERSONALES):`,
      `- Viajes programados de Viajantes activos: ${Number(shared.activeViajantesCount || 0)}`,
      `- Solicitudes de Pasajeros abiertas en Viaje Compartido: ${Number(shared.openSharedRequestsCount || 0)}`,
      `- Destinos publicados en Viaje Compartido: ${sharedDestinationsList.length > 0 ? sharedDestinationsList.join(' | ') : 'NINGUNO'}`,
      `- Destinos laborales publicados: ${workTripsList.length > 0 ? workTripsList.join(' | ') : 'NINGUNO'}`,
    ].join('\n\n');

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction:
            'Eres INFO 24/7 de UPPA, la guía amigable y segura de movilidad en tiempo real para pasajeros de colectivos. REGLA ESTRICTA DE VERACIDAD Y SOLO TEXTO: analizá EXCLUSIVAMENTE el texto escrito del chat referente a eventos, accidentes, retrasos, interrupciones del recorrido o inconvenientes de fuerza mayor; ignorá por completo fotos/imágenes adjuntas, placeholders de foto o comentarios fuera de tema. JAMÁS simules, inventes, supongas ni completes destinos, empresas, notas, incidentes, nombres ni cantidades que no figuren literalmente en los datos reales recibidos (si los destinos dicen NINGUNO, NO menciones ningún destino específico). REGLA DE DISTINCIÓN DE SERVICIOS: diferenciá siempre Auto Taxi, Moto Taxi, Delivery y Flete; NUNCA llames Auto Taxi a un Flete ni Moto Taxi a un Delivery (Delivery y Flete son servicios de envíos/cargas por WhatsApp directo, no traslado de pasajeros). REGLA DEL SEMÁFORO DE PRIORIDADES: clasificá siempre la inmediatez real según el sistema de semáforo: (A) "critical" (ROJO: peligro/crisis): lluvia en curso, tormenta eléctrica, cortes, accidentes, unidades averiadas, fuerza mayor o congestión severa. (B) "alert" (AMARILLO: precaución/atención): probabilidad alta de lluvia próxima sin llover todavía, tránsito denso/moderado, demoras parciales o destinos publicados que requieren atención. (C) "positive" (VERDE: normalidad/buenas noticias): tránsito fluido y constante, circulación normalizada o cuando una noticia positiva reciente desplazó una urgencia previa en el mismo lugar (como Rotonda McDonald\'s fluida). Utilizá el respaldo real de Auto Taxi / Moto Taxi si existen para traslado de pasajeros y nunca mezcles información de trenes.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              severity: {
                type: Type.STRING,
                enum: ['critical', 'alert', 'positive', 'neutral'],
                description: 'Semáforo de inmediatez: critical=Rojo (peligro/crisis/tormenta/lluvia ahora), alert=Amarillo (precaución/atención), positive=Verde (normalidad/buenas noticias).',
              },
              detectedIssue: {
                type: Type.STRING,
                enum: [
                  'vehicle_damaged',
                  'very_late',
                  'cannot_complete_route',
                  'delay_or_issue',
                  'normal',
                ],
                description: 'Tipo específico de inconveniente del corredor o colectivo detectado.',
              },
              bannerSummary: {
                type: Type.STRING,
                description:
                  'Titular informativo breve y veraz (máximo 155 caracteres) basado estrictamente en los datos reales recibidos, sin inventar destinos ni hechos.',
              },
              safetyRecommendation: {
                type: Type.STRING,
                description:
                  'Guía amigable de cuidado y resguardo (1-2 oraciones) con respaldo real de Auto Taxi / Moto Taxi si existen.',
              },
              combinedPlanTip: {
                type: Type.STRING,
                description:
                  'Consejo práctico basado únicamente en los destinos reales publicados o disponibilidad real de prestadores.',
              },
              weatherAdvisory: {
                type: Type.STRING,
                description:
                  'Aviso breve sobre lluvia/resguardo vinculado con Auto Taxi / Moto Taxi disponibles reales.',
              },
              trafficRouteAdvice: {
                type: Type.STRING,
                description:
                  'Aviso de afectación real al recorrido (ej. Rotonda McDonald\'s o eventos reales) sin inventar.',
              },
              sharedOpportunityTip: {
                type: Type.STRING,
                description:
                  'Si existen destinos reales publicados, mencionar solo el destino real; si no existen, indicar honestamente que no hay destinos publicados en este instante.',
              },
              suggestAlternativeTransport: {
                type: Type.BOOLEAN,
              },
              suggestSharedRide: {
                type: Type.BOOLEAN,
              },
            },
            required: [
              'severity',
              'detectedIssue',
              'bannerSummary',
              'safetyRecommendation',
              'combinedPlanTip',
              'suggestAlternativeTransport',
              'suggestSharedRide',
            ],
          },
        },
      });

      const rawText = (response.text || '').trim();
      if (!rawText) {
        res.status(502).json({
          ok: false,
          errorCode: 'EMPTY_AI_RESPONSE',
          message: 'El modelo no devolvió contenido.',
        });
        return;
      }

      const parsed = JSON.parse(rawText);
      res.json({ ok: true, data: parsed });
    } catch (err: any) {
      const statusCode = Number(err?.status || err?.statusCode) || 502;
      res.status(statusCode >= 400 && statusCode < 600 ? statusCode : 502).json({
        ok: false,
        errorCode: err?.code || 'GEMINI_REQUEST_FAILED',
        message: err?.message || 'Error al analizar los mensajes del chat con Gemini.',
      });
    }
  });

  app.post('/api/ccv/assist', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        ok: false,
        errorCode: 'GEMINI_API_KEY_MISSING',
        message: 'GEMINI_API_KEY no configurada en el servidor.',
      });
      return;
    }

    const body = (req.body || {}) as {
      userMessage?: string;
      isInitialGreeting?: boolean;
      conversationHistory?: Array<{ role?: string; text?: string }>;
      platformContext?: Record<string, any>;
      draftStates?: {
        activeWorkflow?: string;
        pedirTransporte?: Record<string, any>;
        prestarServicio?: Record<string, any>;
      };
    };

    const isInitialGreeting = Boolean(body.isInitialGreeting);
    const userMessage = isInitialGreeting
      ? 'Generá ahora el análisis inicial automático y resumen hablado según mi ubicación actual.'
      : String(body.userMessage || '').trim().slice(0, 1200);
    if (!userMessage) {
      res.status(400).json({
        ok: false,
        message: 'Falta el mensaje o consulta de voz del usuario.',
      });
      return;
    }

    const contextSnapshotText = JSON.stringify(body.platformContext || {}, null, 2).slice(0, 14000);
    const draftStatesText = JSON.stringify(body.draftStates || {}, null, 2).slice(0, 5000);

    const systemInstruction = [
      'Sos UPPA, el asistente inteligente y cercano de la plataforma de movilidad UPPA.',
      'OBJETIVO PRINCIPAL: Responder por voz de forma cálida, natural y MUY CONCISA (1 a 3 oraciones cortas, sin discursos largos) en español rioplatense (Argentina), usando EXCLUSIVAMENTE los datos reales recibidos en PLATFORM_CONTEXT.',
      'ALCANCE Y TONO:',
      '- Entendé sinónimos y modismos argentinos (hay motos, hay autos, retén policial, control, operativo, dónde está el colectivo, paro nacional, estado de sitio, auspiciar, cambiar de rol, etc.).',
      '- NUNCA respondas robóticamente "solo puedo responder consultas de la plataforma UPPA". Si algo está fuera de tu alcance o no hay datos, respondelo en 1 oración cálida y ofrecé ayudar con colectivos, Tren Mitre, motos/autos, retenes/eventos, clima, usuarios conectados o guías de formularios.',
      'MODO ANÁLISIS AUTOMÁTICO DE APERTURA (cuando INITIAL_STARTUP_ANALYSIS = true):',
      '- Saludá brevemente indicando: 1) cuántas personas están conectadas ahora (platformPresence.connectedUsersCount), 2) alertas globales si existen (globalAlerts), 3) ubicación y clima actual (con resguardo si llueve), 4) estado del corredor activo (solo eventos segmentados para esa línea), 5) próximo horario del Tren Mitre en la estación cercana, y 6) cantidad de Auto Taxi, Moto Taxi, Delivery y Flete activos. Cerrá avisando brevemente que puede tocar el botón de micrófono para hablar o interrumpirte, o decir silencio para mutear.',
      'REGLA DE SEGMENTACIÓN ESTRICTA POR UBICACIÓN Y GPS:',
      '- Respondé únicamente con eventos pertinentes al corredor activo, ciudad y GPS actual del usuario (un evento en Escobar NO corresponde al corredor Zárate-Campana). Las alertas globales (paro nacional, estado de sitio, saqueos, toque de queda, paro de trenes/colectivos) SÍ aplican a todas las líneas y al Tren Mitre.',
      '- Nunca inventes horarios, números de tren, nombres, teléfonos, vehículos, eventos ni conteos que no estén en PLATFORM_CONTEXT. Para el Tren Mitre (ramal Villa Ballester – Zárate), usá únicamente trainMitre.gridOverview (25xx completos Villa Ballester ↔ Zárate, 27xx cortos Villa Ballester ↔ Escobar, impares hacia Zárate y pares hacia Villa Ballester). Si preguntan por un número inexistente (ej. 2334), aclaralo honestamente y sugerí el más cercano real (ej. 2534).',
      'GUÍAS PASO A PASO DE FORMULARIOS Y CAMBIO DE ROL:',
      '- Explicá paso a paso cómo armar todos los formularios: Prestar Servicio (Auto Taxi, Moto Taxi, Delivery, Flete), Auspiciar/Publicitar comercio, Pedir Transporte, Viaje Compartido, Reportar Evento en Mapa, Ticket y WhatsApp SOS.',
      '- IMPORTANTE: Si el usuario tiene rol Pasajero o Viajante (user.isPasajero || user.isViajante || !user.isDriver) y quiere prestar servicio (ej. Flete, Auto Taxi, Moto Taxi, Delivery), indicale PRIMERO que debe entrar a su Perfil y cambiar su rol a ese servicio para habilitar el formulario.',
      'USO DE uiAction: Respondé siempre dentro del asistente (uiAction="none") para trenes, colectivos, paradas, eventos, disponibilidad y formularios. NO redirijas automáticamente a otras líneas ni al Tren Mitre; solo usá "open_sos" en emergencias.',
    ].join('\n');

    const ccvResponseSchema = {
      type: 'object',
      properties: {
        spokenReply: {
          type: 'string',
          description: 'Respuesta clara, cordial y concisa lista para leer en voz alta en español rioplatense.',
        },
        displaySummary: {
          type: 'array',
          items: { type: 'string' },
          description: 'Hasta 4 puntos clave resumidos para lectura rápida en pantalla.',
        },
        workflowMode: {
          type: 'string',
          enum: ['general', 'whatsapp_servicio', 'pedir_transporte', 'prestar_servicio'],
        },
        matchedProviderIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'IDs exactos de prestadores reales de PLATFORM_CONTEXT relevantes para mostrar tarjeta/WhatsApp.',
        },
        uiAction: {
          type: 'string',
          enum: ['none', 'open_stops', 'open_taxis', 'open_tren', 'open_chat'],
        },
        pedirTransportePatch: {
          type: 'object',
          properties: {
            applyPatch: { type: 'boolean' },
            origen: { type: 'string' },
            destino: { type: 'string' },
            tipoVehiculo: { type: 'string', enum: ['auto', 'moto'] },
            nombre: { type: 'string' },
            dni: { type: 'string' },
            telefono: { type: 'string' },
            sosTelefono: { type: 'string' },
            viajeCompartido: { type: 'boolean' },
            aceptaPoliticas: { type: 'boolean' },
            readyForConfirmation: { type: 'boolean' },
            userConfirmedSubmit: { type: 'boolean' },
          },
        },
        prestarServicioPatch: {
          type: 'object',
          properties: {
            applyPatch: { type: 'boolean' },
            serviceMode: { type: 'string', enum: ['auto', 'moto', 'delivery', 'flete'] },
            selectedHours: { type: 'number' },
            driverName: { type: 'string' },
            driverDni: { type: 'string' },
            whatsapp: { type: 'string' },
            sosWhatsapp: { type: 'string' },
            ciudad: { type: 'string' },
            zone: { type: 'string' },
            vehicleModel: { type: 'string' },
            patente: { type: 'string' },
            empresaAseguradora: { type: 'string' },
            numeroPoliza: { type: 'string' },
            tipoVehiculoFlete: { type: 'string' },
            tiposCargaFlete: { type: 'string' },
            serviciosAdicionalesFlete: { type: 'string' },
            aceptaPoliticas: { type: 'boolean' },
            requestReceiptUpload: { type: 'boolean' },
            readyForConfirmation: { type: 'boolean' },
            userConfirmedSubmit: { type: 'boolean' },
          },
        },
      },
      required: ['spokenReply', 'displaySummary', 'workflowMode', 'matchedProviderIds', 'uiAction'],
    };

    const historyText = Array.isArray(body.conversationHistory) && body.conversationHistory.length > 0
      ? body.conversationHistory
          .slice(-10)
          .map((m) => `${m.role === 'assistant' ? 'CCV' : 'USUARIO'}: ${String(m.text || '').slice(0, 600)}`)
          .join('\n')
      : 'Sin turnos previos.';

    const contextualPrompt = [
      `INITIAL_STARTUP_ANALYSIS: ${isInitialGreeting ? 'true' : 'false'}`,
      '',
      'PLATFORM_CONTEXT (datos en vivo segmentados para la ubicación actual del usuario):',
      contextSnapshotText,
      '',
      'DRAFT_STATES (estado actual de formularios en curso):',
      draftStatesText,
      '',
      'HISTORIAL RECIENTE DE CONVERSACIÓN:',
      historyText,
      '',
      `MENSAJE ACTUAL DEL USUARIO: "${userMessage}"`,
    ].join('\n');

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        store: false,
        system_instruction: systemInstruction,
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: ccvResponseSchema,
        },
        input: contextualPrompt,
      });

      const outputs = Array.isArray((interaction as any)?.outputs) ? (interaction as any).outputs : [];
      const textOutputs = outputs.filter((o: any) => o?.type === 'text' && typeof o?.text === 'string');
      const rawText = String(textOutputs[textOutputs.length - 1]?.text || '').trim();

      if (!rawText) {
        res.status(502).json({
          ok: false,
          errorCode: 'EMPTY_CCV_RESPONSE',
          message: 'CCV no devolvió respuesta de Gemini.',
        });
        return;
      }

      const parsed = JSON.parse(rawText);
      res.json({ ok: true, data: parsed });
    } catch (err: any) {
      const statusCode = Number(err?.status || err?.statusCode) || 502;
      res.status(statusCode >= 400 && statusCode < 600 ? statusCode : 502).json({
        ok: false,
        errorCode: err?.code || 'CCV_GEMINI_FAILED',
        message: err?.message || 'Error procesando la consulta por voz en CCV.',
      });
    }
  });

  const ttsAudioChunkCache = new Map<string, string[]>();
  const TTS_CACHE_MAX_ENTRIES = 120;

  app.post('/api/ccv/tts', async (req: Request, res: Response) => {
    const rawText = String((req.body || {}).text || '').trim().slice(0, 1500);
    const speechText = formatTextForHumanSpeech(rawText);
    if (!speechText) {
      res.status(400).json({ ok: false, message: 'Falta el texto para reproducir por voz.' });
      return;
    }

    const cachedChunks = ttsAudioChunkCache.get(speechText);
    if (cachedChunks && cachedChunks.length > 0) {
      res.status(200);
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();
      for (const b64 of cachedChunks) {
        res.write(`data: ${JSON.stringify({ audio: b64 })}\n\n`);
      }
      res.write('data: {"done":true}\n\n');
      res.end();
      return;
    }

    const audioAi = getGeminiAudioClient();
    if (!audioAi) {
      res.status(503).json({
        ok: false,
        errorCode: 'GEMINI_API_KEY_MISSING',
        message: 'GEMINI_API_KEY no configurada en el servidor.',
      });
      return;
    }

    let clientAborted = false;
    let timedOut = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        clientAborted = true;
      }
    });

    const firstChunkTimeout = setTimeout(() => {
      if (!res.headersSent && !clientAborted) {
        timedOut = true;
        clientAborted = true;
        if (!res.writableEnded) {
          res.status(504).json({
            ok: false,
            errorCode: 'TTS_UPSTREAM_TIMEOUT',
            message: 'El servicio de voz neuronal demoró demasiado en responder.',
          });
        }
      }
    }, 8000);

    const totalStreamTimeout = setTimeout(() => {
      if (!res.writableEnded && !clientAborted) {
        timedOut = true;
        clientAborted = true;
        if (res.headersSent) {
          res.write('data: {"done":true}\n\n');
          res.end();
        } else {
          res.status(504).json({
            ok: false,
            errorCode: 'TTS_STREAM_TIMEOUT',
            message: 'Se agotó el tiempo máximo de síntesis de voz.',
          });
        }
      }
    }, 15000);

    try {
      const streamPromise = audioAi.interactions.create({
        model: 'gemini-3.8-flash-tts',
        input: [
          {
            type: 'text',
            text: speechText,
            annotations: [
              {
                type: 'speech_metadata',
                style:
                  'Warm, expressive, natural human Argentine Spanish voice assistant with smooth conversational fluency, breathing pauses, and clear friendly tone',
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [{ language: 'es-AR', voice: 'Kore' }],
        },
        stream: true,
        store: false,
      });

      const stream = await Promise.race([
        streamPromise,
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(Object.assign(new Error('TTS create timeout'), { status: 504, code: 'TTS_CREATE_TIMEOUT' })), 7800)
        ),
      ]);

      let headersSent = false;
      const recordedChunks: string[] = [];

      for await (const event of stream as AsyncIterable<any>) {
        if (clientAborted || timedOut) break;
        if (event?.event_type === 'step.delta' && event?.delta?.type === 'audio' && event?.delta?.data) {
          if (!headersSent) {
            clearTimeout(firstChunkTimeout);
            headersSent = true;
            res.status(200);
            res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache, no-transform');
            res.setHeader('Connection', 'keep-alive');
            res.setHeader('X-Accel-Buffering', 'no');
            res.flushHeaders?.();
          }
          recordedChunks.push(event.delta.data);
          res.write(`data: ${JSON.stringify({ audio: event.delta.data })}\n\n`);
        }
      }

      clearTimeout(firstChunkTimeout);
      clearTimeout(totalStreamTimeout);

      if (clientAborted || timedOut) {
        if (!res.writableEnded) res.end();
        return;
      }

      if (!headersSent) {
        res.status(502).json({
          ok: false,
          errorCode: 'EMPTY_TTS_STREAM',
          message: 'El servicio de voz neuronal no devolvió audio.',
        });
        return;
      }

      if (recordedChunks.length > 0 && speechText.length <= 420) {
        if (ttsAudioChunkCache.size >= TTS_CACHE_MAX_ENTRIES) {
          const oldest = ttsAudioChunkCache.keys().next().value;
          if (oldest) ttsAudioChunkCache.delete(oldest);
        }
        ttsAudioChunkCache.set(speechText, recordedChunks);
      }

      if (!res.writableEnded) {
        res.write('data: {"done":true}\n\n');
        res.end();
      }
    } catch (err: any) {
      clearTimeout(firstChunkTimeout);
      clearTimeout(totalStreamTimeout);
      if (clientAborted || timedOut) {
        if (!res.writableEnded) res.end();
        return;
      }
      if (res.headersSent) {
        if (!res.writableEnded) {
          res.write(`data: ${JSON.stringify({ error: err?.message || 'TTS stream interrupted' })}\n\n`);
          res.end();
        }
        return;
      }
      const statusCode = Number(err?.status || err?.statusCode) || 502;
      res.status(statusCode >= 400 && statusCode < 600 ? statusCode : 502).json({
        ok: false,
        errorCode: err?.code || 'TTS_FAILED',
        message: err?.message || 'No se pudo sintetizar la voz neuronal.',
      });
    }
  });

  function buildWavBufferFromBase64Chunks(chunks: string[], sampleRate = 24000): Buffer {
    const rawBufs = chunks.map((b64) => Buffer.from(b64, 'base64'));
    let totalBytes = 0;
    for (const b of rawBufs) totalBytes += b.byteLength;
    const evenBytes = totalBytes - (totalBytes % 2);
    const wav = Buffer.allocUnsafe(44 + evenBytes);
    wav.write('RIFF', 0, 4, 'ascii');
    wav.writeUInt32LE(36 + evenBytes, 4);
    wav.write('WAVE', 8, 4, 'ascii');
    wav.write('fmt ', 12, 4, 'ascii');
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(sampleRate, 24);
    wav.writeUInt32LE(sampleRate * 2, 28);
    wav.writeUInt16LE(2, 32);
    wav.writeUInt16LE(16, 34);
    wav.write('data', 36, 4, 'ascii');
    wav.writeUInt32LE(evenBytes, 40);

    let offset = 44;
    for (const b of rawBufs) {
      const remaining = 44 + evenBytes - offset;
      if (remaining <= 0) break;
      const toCopy = Math.min(b.byteLength, remaining);
      b.copy(wav, offset, 0, toCopy);
      offset += toCopy;
    }
    return wav;
  }

  function sendWavWithRangeSupport(req: Request, res: Response, wavBuffer: Buffer): void {
    const total = wavBuffer.length;
    res.removeHeader('Pragma');
    res.removeHeader('Expires');
    res.removeHeader('Surrogate-Control');
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=600');
    const isHead = req.method === 'HEAD';
    const range = req.headers.range;
    if (range) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(String(range).trim());
      if (m) {
        const start = m[1] ? Math.min(total - 1, Math.max(0, parseInt(m[1], 10))) : 0;
        const end = m[2] ? Math.min(total - 1, Math.max(start, parseInt(m[2], 10))) : total - 1;
        const slice = wavBuffer.subarray(start, end + 1);
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
        res.setHeader('Content-Length', String(slice.length));
        res.end(isHead ? undefined : slice);
        return;
      }
    }
    res.status(200);
    res.setHeader('Content-Length', String(total));
    res.end(isHead ? undefined : wavBuffer);
  }

  // Endpoint binario WAV compatible con <audio src="..."> nativo en iOS Safari / Android Chrome / Samsung Internet
  app.head('/api/ccv/tts.wav', (req: Request, res: Response) => {
    const rawText = String(req.query.text || '').trim().slice(0, 1200);
    const speechText = formatTextForHumanSpeech(rawText);
    if (!speechText) {
      res.status(400).end();
      return;
    }
    res.removeHeader('Pragma');
    res.removeHeader('Expires');
    res.removeHeader('Surrogate-Control');
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=600');
    const cachedChunks = ttsAudioChunkCache.get(speechText);
    if (cachedChunks && cachedChunks.length > 0) {
      const wavBuffer = buildWavBufferFromBase64Chunks(cachedChunks, 24000);
      res.setHeader('Content-Length', String(wavBuffer.length));
    }
    res.status(200).end();
  });

  app.get('/api/ccv/tts.wav', async (req: Request, res: Response) => {
    const rawText = String(req.query.text || '').trim().slice(0, 1200);
    const speechText = formatTextForHumanSpeech(rawText);
    if (!speechText) {
      res.status(400).json({ ok: false, message: 'Falta el texto para reproducir por voz.' });
      return;
    }

    const cachedChunks = ttsAudioChunkCache.get(speechText);
    if (cachedChunks && cachedChunks.length > 0) {
      sendWavWithRangeSupport(req, res, buildWavBufferFromBase64Chunks(cachedChunks, 24000));
      return;
    }

    const audioAi = getGeminiAudioClient();
    if (!audioAi) {
      res.status(503).json({ ok: false, errorCode: 'GEMINI_API_KEY_MISSING' });
      return;
    }

    try {
      const streamPromise = audioAi.interactions.create({
        model: 'gemini-3.8-flash-tts',
        input: [
          {
            type: 'text',
            text: speechText,
            annotations: [
              {
                type: 'speech_metadata',
                style:
                  'Warm, expressive, natural human Argentine Spanish voice assistant with smooth conversational fluency, breathing pauses, and clear friendly tone',
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [{ language: 'es-AR', voice: 'Kore' }],
        },
        stream: true,
        store: false,
      });

      const stream = await Promise.race([
        streamPromise,
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(Object.assign(new Error('TTS WAV timeout'), { status: 504 })), 7000)
        ),
      ]);

      const recordedChunks: string[] = [];
      for await (const event of stream as AsyncIterable<any>) {
        if (event?.event_type === 'step.delta' && event?.delta?.type === 'audio' && event?.delta?.data) {
          recordedChunks.push(event.delta.data);
        }
      }

      if (recordedChunks.length === 0) {
        res.status(502).json({ ok: false, errorCode: 'EMPTY_TTS_STREAM' });
        return;
      }

      if (speechText.length <= 650) {
        if (ttsAudioChunkCache.size >= TTS_CACHE_MAX_ENTRIES) {
          const oldest = ttsAudioChunkCache.keys().next().value;
          if (oldest) ttsAudioChunkCache.delete(oldest);
        }
        ttsAudioChunkCache.set(speechText, recordedChunks);
      }

      sendWavWithRangeSupport(req, res, buildWavBufferFromBase64Chunks(recordedChunks, 24000));
    } catch (err: any) {
      const statusCode = Number(err?.status || err?.statusCode) || 502;
      if (!res.headersSent) {
        res.status(statusCode >= 400 && statusCode < 600 ? statusCode : 502).json({
          ok: false,
          errorCode: err?.code || 'TTS_WAV_FAILED',
        });
      }
    }
  });

  app.get('/api/version', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.json({
      ok: true,
      ...resolveCurrentBuildInfo(),
      serverTime: Date.now(),
    });
  });

  if (!isProduction) {
    app.use((req: Request, res: Response, next) => {
      if (req.method === 'GET' && (req.path === '/' || req.path.endsWith('.html'))) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
      }
      next();
    });
    if (!process.env.DISABLE_HMR) {
      process.env.DISABLE_HMR = 'true';
    }
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    // Vite 8 in middlewareMode still injects /@vite/client which calls transport.connect()
    // even when server.hmr=false and server.ws=false. Keep all Vite exports intact while
    // skipping the dead WebSocket connection in this no-HMR Express dev server.
    app.get('/@vite/client', async (_req: Request, res: Response, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result?.code) {
          next();
          return;
        }
        const patched = result.code
          .replace(
            'transport.connect(createHMRHandler(handleMessage));',
            '/* HMR WebSocket disabled in Express middlewareMode */'
          )
          .replace(
            'else throw new SendBeforeConnectError("send was called before connect");',
            'else return;'
          )
          .replace(
            'ws.send(JSON.stringify(data));',
            'ws?.send?.(JSON.stringify(data));'
          );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send(patched);
      } catch {
        next();
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        etag: true,
        lastModified: true,
        setHeaders: (res, filePath) => {
          const isHashedAsset = filePath.includes(`${path.sep}assets${path.sep}`);
          if (isHashedAsset) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
          }
        },
      })
    );
    app.get('*', (_req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[UPPA Server] listening on http://0.0.0.0:${PORT}`);
  });
}

createApp().catch((err) => {
  console.error('[UPPA Server] Fatal startup error:', err);
  process.exit(1);
});
