import { useEffect, useRef, useState } from 'react';
import { CorridorId, GpsWeatherData } from '../types';
import { fetchWeatherByGps } from '../services/weatherService';
import { UserLocation, getDistanceMeters } from '../utils/geolocation';

const CORRIDOR_ANCHOR_COORDS: Record<CorridorId, { lat: number; lng: number }> = {
  'zarate-campana': { lat: -34.138, lng: -58.992 },
  'zarate-lujan': { lat: -34.335, lng: -59.055 },
  'zarate-escobar': { lat: -34.245, lng: -58.925 },
  'linea-194': { lat: -34.345, lng: -58.795 },
  'linea-204': { lat: -34.235, lng: -58.91 },
  'lima-zarate': { lat: -34.095, lng: -59.135 },
};

const WEATHER_REFRESH_INTERVAL_MS = 60 * 1000;
const WEATHER_GPS_MOVE_THRESHOLD_METERS = 500;

export function useGpsWeather(
  userLocation: UserLocation | null,
  activeCorridor: CorridorId = 'zarate-campana'
): GpsWeatherData | null {
  const [weather, setWeather] = useState<GpsWeatherData | null>(null);
  const lastFetchedRef = useRef<{
    lat: number;
    lng: number;
    source: 'gps' | 'corridor';
    at: number;
  } | null>(null);

  const hasGpsLocation = Boolean(
    userLocation &&
      !userLocation.isSimulated &&
      Number.isFinite(userLocation.lat) &&
      Number.isFinite(userLocation.lng)
  );

  const targetLat = hasGpsLocation
    ? userLocation!.lat
    : CORRIDOR_ANCHOR_COORDS[activeCorridor]?.lat ?? -34.0981;
  const targetLng = hasGpsLocation
    ? userLocation!.lng
    : CORRIDOR_ANCHOR_COORDS[activeCorridor]?.lng ?? -59.0286;
  const targetSource: 'gps' | 'corridor' = hasGpsLocation ? 'gps' : 'corridor';

  useEffect(() => {
    let cancelled = false;

    const loadWeather = async (force = false) => {
      const prev = lastFetchedRef.current;
      const now = Date.now();
      if (!force && prev) {
        const movedMeters = getDistanceMeters(prev.lat, prev.lng, targetLat, targetLng);
        const upgradedToGps = prev.source === 'corridor' && targetSource === 'gps';
        if (
          !upgradedToGps &&
          movedMeters < WEATHER_GPS_MOVE_THRESHOLD_METERS &&
          now - prev.at < WEATHER_REFRESH_INTERVAL_MS
        ) {
          return;
        }
      }

      const data = await fetchWeatherByGps(targetLat, targetLng, targetSource, force);
      if (!cancelled && data) {
        lastFetchedRef.current = {
          lat: targetLat,
          lng: targetLng,
          source: targetSource,
          at: Date.now(),
        };
        setWeather(data);
      }
    };

    void loadWeather(false);

    const onResume = () => {
      if (document.visibilityState === 'visible') {
        void loadWeather(false);
      }
    };
    window.addEventListener('focus', onResume);
    document.addEventListener('visibilitychange', onResume);

    const timer = window.setInterval(() => {
      void loadWeather(true);
    }, WEATHER_REFRESH_INTERVAL_MS);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', onResume);
      document.removeEventListener('visibilitychange', onResume);
    };
  }, [targetLat, targetLng, targetSource]);

  return weather;
}
