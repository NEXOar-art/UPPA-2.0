import { GpsWeatherData, WeatherConditionKey } from '../types';

const CLIENT_WEATHER_CACHE_TTL_MS = 60 * 1000;
const clientWeatherCache = new Map<string, { expiresAt: number; data: Omit<GpsWeatherData, 'source'> }>();

function classifyClientWmoWeather(
  weatherCode: number,
  isDay: boolean,
  rainProbability: number,
  precipitationMm: number
): {
  conditionKey: WeatherConditionKey;
  conditionLabel: string;
  isRaining: boolean;
  willRainSoon: boolean;
  isHighRainRisk: boolean;
} {
  const isStormCode = weatherCode >= 95;
  const isHeavyRainCode =
    (weatherCode >= 61 && weatherCode <= 67) || (weatherCode >= 80 && weatherCode <= 82);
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

export async function fetchWeatherByGps(
  lat: number,
  lng: number,
  source: 'gps' | 'corridor',
  force = false
): Promise<GpsWeatherData | null> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  const gridLat = (Math.round(lat * 200) / 200).toFixed(3);
  const gridLng = (Math.round(lng * 200) / 200).toFixed(3);
  const cacheKey = `v3:${gridLat},${gridLng}`;
  const cached = clientWeatherCache.get(cacheKey);
  if (!force && cached && cached.expiresAt > Date.now()) {
    return { ...cached.data, source };
  }

  // 1. Intentar proxy propio /api/weather primero
  try {
    const res = await fetch(
      `/api/weather?lat=${encodeURIComponent(lat.toFixed(4))}&lng=${encodeURIComponent(lng.toFixed(4))}${
        force ? '&force=1' : ''
      }`
    );
    if (res.ok) {
      const json = (await res.json()) as { ok?: boolean; data?: Omit<GpsWeatherData, 'source'> };
      if (json?.ok && json.data && Number.isFinite(json.data.temperatureC)) {
        clientWeatherCache.set(cacheKey, {
          expiresAt: Date.now() + CLIENT_WEATHER_CACHE_TTL_MS,
          data: json.data,
        });
        return { ...json.data, source };
      }
    }
  } catch {
    // Fallback directo a Open-Meteo si el proxy no está disponible
  }

  // 2. Fallback directo a Open-Meteo API
  try {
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

    const res = await fetch(url.toString());
    if (!res.ok) return null;

    const raw = (await res.json()) as any;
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

    const classified = classifyClientWmoWeather(weatherCode, isDay, rainProbability, precipitationMm);

    const data: Omit<GpsWeatherData, 'source'> = {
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

    clientWeatherCache.set(cacheKey, {
      expiresAt: Date.now() + CLIENT_WEATHER_CACHE_TTL_MS,
      data,
    });

    return { ...data, source };
  } catch {
    return null;
  }
}
