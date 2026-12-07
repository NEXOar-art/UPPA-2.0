import 'dotenv/config';
import express, { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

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
  vehicleModel?: string;
  seats?: number;
  safetyIndex?: number;
  zone?: string;
}

interface MobilityInsightRequestBody {
  corridorTitle?: string;
  recentMessages?: ChatMessageInput[];
  activeEvents?: ActiveEventInput[];
  providersSummary?: {
    totalActive?: number;
    availableCount?: number;
    autoCount?: number;
    motoCount?: number;
    sampleProviders?: ProviderSampleInput[];
  };
  sharedRideSummary?: {
    activeViajantesCount?: number;
    openSharedRequestsCount?: number;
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

interface WeatherCacheEntry {
  expiresAt: number;
  payload: {
    temperatureC: number;
    apparentTemperatureC: number;
    rainProbability: number;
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

const WEATHER_CACHE_TTL_MS = 5 * 60 * 1000;
const weatherResponseCache = new Map<string, WeatherCacheEntry>();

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

    const cacheKey = `${lat.toFixed(2)},${lng.toFixed(2)}`;
    const cached = weatherResponseCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.json({ ok: true, data: cached.payload, cached: true });
      return;
    }

    try {
      const url = new URL('https://api.open-meteo.com/v1/forecast');
      url.searchParams.set('latitude', lat.toFixed(4));
      url.searchParams.set('longitude', lng.toFixed(4));
      url.searchParams.set('current', 'temperature_2m,apparent_temperature,is_day,precipitation,rain,weather_code');
      url.searchParams.set('hourly', 'precipitation_probability,precipitation,weather_code');
      url.searchParams.set('forecast_hours', '4');
      url.searchParams.set('timezone', 'auto');

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const upstream = await fetch(url.toString(), {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      clearTimeout(timeout);

      if (!upstream.ok) {
        res.status(502).json({ ok: false, message: 'No se pudo consultar el servicio climático.' });
        return;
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

      const temperatureC = Math.round(Number(current.temperature_2m ?? 20));
      const apparentTemperatureC = Math.round(Number(current.apparent_temperature ?? temperatureC));
      const isDay = Number(current.is_day ?? 1) === 1;
      const weatherCode = Number(current.weather_code ?? 0);
      const precipitationMm = Math.max(
        Number(current.precipitation ?? 0),
        Number(current.rain ?? 0),
        hourlyPrecip[0] ?? 0
      );
      const maxRainProb = hourlyProbs.length > 0 ? Math.round(Math.max(...hourlyProbs)) : 0;
      const rainProbability = Math.max(
        0,
        Math.min(100, precipitationMm > 0.1 ? Math.max(maxRainProb, 80) : maxRainProb)
      );

      const classified = classifyWmoWeather(weatherCode, isDay, rainProbability, precipitationMm);

      const payload = {
        temperatureC,
        apparentTemperatureC,
        rainProbability,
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

      weatherResponseCache.set(cacheKey, {
        expiresAt: Date.now() + WEATHER_CACHE_TTL_MS,
        payload,
      });

      res.json({ ok: true, data: payload, cached: false });
    } catch (err: any) {
      res.status(502).json({
        ok: false,
        message: err?.message || 'Error consultando el clima por GPS.',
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
    const providers = body.providersSummary || {};
    const shared = body.sharedRideSummary || {};

    const sampleText = Array.isArray(providers.sampleProviders) && providers.sampleProviders.length > 0
      ? providers.sampleProviders
          .slice(0, 4)
          .map(
            (p) =>
              `- ${p.name || 'Prestador'} (${p.vehicleType === 'moto' ? 'Moto' : 'Auto'} ${p.vehicleModel || ''}, ${p.seats || (p.vehicleType === 'moto' ? 1 : 4)} plazas, ${p.safetyIndex ?? 95}% seguridad, zona ${p.zone || corridorTitle})`
          )
          .join('\n')
      : 'Sin prestadores habilitados libres en este instante.';

    const messagesText =
      recentMessages.length > 0
        ? recentMessages
            .map((m) => `- [${m.ageLabel || 'reciente'}] (${m.role || 'pasajero'}) ${m.author || 'Vecino'}: "${String(m.text || '').slice(0, 220)}"`)
            .join('\n')
        : 'Sin mensajes recientes en el chat.';

    const eventsText =
      activeEvents.length > 0
        ? activeEvents
            .map((e) => `- ${e.type || 'evento'}: ${e.title || ''}${e.streetAddress ? ` en ${e.streetAddress}` : ''}`)
            .join('\n')
        : 'Sin incidentes activos en el mapa.';

    const prompt = [
      `Corredor analizado: ${corridorTitle}`,
      `Mensajes recientes del chat comunitario:\n${messagesText}`,
      `Eventos activos en el mapa:\n${eventsText}`,
      `Registro en tiempo real de prestadores habilitados:`,
      `- Total habilitados en servicio: ${Number(providers.totalActive || 0)}`,
      `- Disponibles (desocupados) ahora: ${Number(providers.availableCount || 0)} (${Number(providers.autoCount || 0)} autos, ${Number(providers.motoCount || 0)} motos)`,
      `Detalle de prestadores disponibles:\n${sampleText}`,
      `Ecosistema de Viaje Compartido en vivo:`,
      `- Viajes programados de Viajantes activos: ${Number(shared.activeViajantesCount || 0)}`,
      `- Solicitudes de Pasajeros abiertas en Viaje Compartido: ${Number(shared.openSharedRequestsCount || 0)}`,
    ].join('\n\n');

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction:
            'Eres UPPA IA, el copiloto de seguridad y movilidad en español rioplatense para pasajeros de colectivos en Zárate, Campana, Escobar, Luján y Once. Analizá el sentimiento y la situación operativa real a partir de los mensajes del chat y eventos: detectá especialmente si reportan que el vehículo/colectivo está dañado/averiado, va a llegar muy tarde a la parada, o por algún inconveniente no puede hacer o completar el recorrido. Respondé con empatía y claridad para que el usuario se sienta seguro y acompañado en todo momento. Si detectás un problema o demora, informá de manera precisa con los datos reales recibidos si hay prestadores habilitados disponibles (auto/moto) como transporte alternativo, y explicá que puede generar su viaje como Pasajero y sumarle un Viaje Compartido con un Viajante para dividir y reducir la tarifa. Nunca inventes nombres de choferes ni cantidades que no figuren en los datos reales.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              severity: {
                type: Type.STRING,
                enum: ['critical', 'alert', 'positive', 'neutral'],
                description: 'Nivel de alerta detectado en el chat comunitario.',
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
                description: 'Tipo específico de inconveniente del colectivo detectado en el chat.',
              },
              bannerSummary: {
                type: Type.STRING,
                description:
                  'Frase corta (máximo 150 caracteres) para el banner deslizante IA combinando el estado del chat, disponibilidad real de prestadores y ahorro con Viaje Compartido.',
              },
              safetyRecommendation: {
                type: Type.STRING,
                description:
                  'Consejo empático y de seguridad (1-2 oraciones) para acompañar al usuario y darle tranquilidad.',
              },
              combinedPlanTip: {
                type: Type.STRING,
                description:
                  'Explicación concreta de cómo generar un viaje de Pasajero con los prestadores registrados disponibles y sumarle un Viaje Compartido con Viajante para reducir la tarifa.',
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

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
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
