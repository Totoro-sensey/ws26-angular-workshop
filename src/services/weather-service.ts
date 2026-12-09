import { isPlatformBrowser } from '@angular/common';
import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { inject, Injectable, OnDestroy, PLATFORM_ID, signal } from '@angular/core';
import { Observable, Subscription, forkJoin, interval, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';

export interface GeoPlace {
  id: number;
  name: string;
  country: string;
  countryCode: string;
  admin1: string | null;
  latitude: number;
  longitude: number;
  population: number;
  featureCode: string;
}

export interface DayForecast {
  date: string;
  weatherCode: number;
  label: string;
  tempMax: number;
  tempMin: number;
  precipitationProbability: number | null;
  precipitationMm: number | null;
}

export interface WeatherSnapshot {
  status: 'ready' | 'error';
  fetchedAt: string | null;
  timezone: string | null;
  days: DayForecast[];
  error: string | null;
}

interface GeoResult {
  id: number;
  name: string;
  country?: string;
  country_code?: string;
  admin1?: string;
  latitude: number;
  longitude: number;
  population?: number;
  feature_code?: string;
}

interface GeoResponse {
  results?: GeoResult[];
}

interface ForecastResponse {
  timezone?: string;
  daily?: {
    time?: string[];
    weather_code?: number[];
    temperature_2m_max?: number[];
    temperature_2m_min?: number[];
    precipitation_probability_max?: (number | null)[];
    precipitation_sum?: (number | null)[];
  };
}

interface TrackedPlace {
  latitude: number;
  longitude: number;
  startDate: string;
  endDate: string;
}

const GEOCODING_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const SEASONAL_URL = 'https://seasonal-api.open-meteo.com/v1/seasonal';
const ARCHIVE_URL = 'https://archive-api.open-meteo.com/v1/archive';
const HOUR_MS = 60 * 60 * 1000;

@Injectable({
  providedIn: 'root',
})
export class WeatherService implements OnDestroy {
  private http = inject(HttpClient);
  private platformId = inject(PLATFORM_ID);
  private readonly snapshots = signal<Record<string, WeatherSnapshot>>({});
  private readonly tracked = new Map<string, TrackedPlace>();
  private readonly requestIds = new Map<string, number>();
  private refreshSub: Subscription | null = null;

  constructor() {
    if (!isPlatformBrowser(this.platformId)) {
      return;
    }
    this.refreshSub = interval(HOUR_MS).subscribe(() => this.refreshTracked());
  }

  ngOnDestroy(): void {
    this.refreshSub?.unsubscribe();
  }

  searchCities(name: string, countryCode: string): Observable<GeoPlace[]> {
    return this.search(name).pipe(
      map((results) =>
        results
          .filter((place) => place.countryCode === countryCode && place.featureCode !== 'PCLI')
          .sort((left, right) => right.population - left.population)
          .slice(0, 8),
      ),
    );
  }

  geocodeCountry(name: string, countryCode: string): Observable<GeoPlace | null> {
    return this.search(name).pipe(
      map((results) => {
        return (
          results.find((place) => place.featureCode === 'PCLI' && place.countryCode === countryCode) ??
          results.find((place) => place.countryCode === countryCode) ??
          null
        );
      }),
    );
  }

  watch(latitude: number, longitude: number, startDate: string, endDate: string): void {
    if (!startDate || !endDate) {
      return;
    }
    const place = { latitude, longitude, startDate, endDate };
    const key = this.key(place);
    const known = this.tracked.has(key);
    this.tracked.set(key, place);
    const current = this.snapshots()[key];
    if (!known || !current || this.isStale(current)) {
      this.fetch(place);
    }
  }

  snapshot(latitude: number, longitude: number, startDate: string, endDate: string): WeatherSnapshot | undefined {
    return this.snapshots()[this.key({ latitude, longitude, startDate, endDate })];
  }

  private search(name: string): Observable<GeoPlace[]> {
    const params = new HttpParams().set('name', name).set('count', '20').set('language', 'en').set('format', 'json');
    return this.http.get<GeoResponse>(GEOCODING_URL, { params }).pipe(
      map((response) => (response.results ?? []).map(toGeoPlace)),
      catchError(() => of([])),
    );
  }

  private refreshTracked(): void {
    for (const place of this.tracked.values()) {
      this.fetch(place);
    }
  }

  private fetch(place: TrackedPlace): void {
    const key = this.key(place);
    const requestId = (this.requestIds.get(key) ?? 0) + 1;
    this.requestIds.set(key, requestId);

    this.requestDaily(FORECAST_URL, place, 'probability').subscribe({
      next: (response) => {
        if (this.requestIds.get(key) !== requestId) {
          return;
        }
        this.save(key, requestId, toDays(response, 'probability', place.startDate, place.endDate));
      },
      error: (error: HttpErrorResponse) => {
        if (this.requestIds.get(key) !== requestId) {
          return;
        }
        const allowed = readAllowedRange(error);
        if (!allowed) {
          this.save(key, requestId, [], 'Weather forecast is unavailable for these dates.');
          return;
        }
        this.fetchOutsideForecast(place, allowed, key, requestId);
      },
    });
  }

  private fetchOutsideForecast(
    place: TrackedPlace,
    allowed: { from: string; to: string },
    key: string,
    requestId: number,
  ): void {
    const requests: Observable<DayForecast[]>[] = [];
    const insideStart = maxDate(place.startDate, allowed.from);
    const insideEnd = minDate(place.endDate, allowed.to);
    if (insideStart <= insideEnd) {
      requests.push(this.dailySlice(FORECAST_URL, place, insideStart, insideEnd, 'probability'));
    }
    if (place.startDate < allowed.from) {
      const pastEnd = minDate(place.endDate, addDays(allowed.from, -1));
      if (place.startDate <= pastEnd) {
        requests.push(this.dailySlice(ARCHIVE_URL, place, place.startDate, pastEnd, 'sum'));
      }
    }
    if (place.endDate > allowed.to) {
      const futureStart = maxDate(place.startDate, addDays(allowed.to, 1));
      if (futureStart <= place.endDate) {
        requests.push(this.dailySlice(SEASONAL_URL, place, futureStart, place.endDate, 'sum'));
      }
    }

    if (requests.length === 0) {
      this.save(key, requestId, [], 'Weather forecast is unavailable for these dates.');
      return;
    }

    forkJoin(requests).subscribe((parts) => {
      const days = parts.flat().sort((left, right) => left.date.localeCompare(right.date));
      this.save(
        key,
        requestId,
        days,
        days.length === 0 ? 'Weather forecast is unavailable for these dates.' : null,
      );
    });
  }

  private dailySlice(
    url: string,
    place: TrackedPlace,
    startDate: string,
    endDate: string,
    precipitation: 'probability' | 'sum',
  ): Observable<DayForecast[]> {
    return this.requestDaily(url, { ...place, startDate, endDate }, precipitation).pipe(
      map((response) => toDays(response, precipitation, startDate, endDate)),
      catchError(() => of([])),
    );
  }

  private requestDaily(
    url: string,
    place: TrackedPlace,
    precipitation: 'probability' | 'sum',
  ): Observable<ForecastResponse> {
    const daily =
      precipitation === 'probability'
        ? 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max'
        : 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum';
    const params = new HttpParams()
      .set('latitude', String(place.latitude))
      .set('longitude', String(place.longitude))
      .set('daily', daily)
      .set('timezone', 'auto')
      .set('start_date', place.startDate)
      .set('end_date', place.endDate);

    return this.http.get<ForecastResponse>(url, { params });
  }

  private save(key: string, requestId: number, days: DayForecast[], error: string | null = null): void {
    if (this.requestIds.get(key) !== requestId) {
      return;
    }
    this.snapshots.update((current) => ({
      ...current,
      [key]: {
        status: error ? 'error' : 'ready',
        fetchedAt: new Date().toISOString(),
        timezone: null,
        days,
        error,
      },
    }));
  }

  private isStale(snapshot: WeatherSnapshot): boolean {
    if (!snapshot.fetchedAt) {
      return true;
    }
    return Date.now() - Date.parse(snapshot.fetchedAt) >= HOUR_MS;
  }

  private key(place: TrackedPlace): string {
    return `${place.latitude.toFixed(4)},${place.longitude.toFixed(4)}|${place.startDate}|${place.endDate}`;
  }
}

function toGeoPlace(result: GeoResult): GeoPlace {
  return {
    id: result.id,
    name: result.name,
    country: result.country ?? '',
    countryCode: result.country_code ?? '',
    admin1: result.admin1 ?? null,
    latitude: result.latitude,
    longitude: result.longitude,
    population: result.population ?? 0,
    featureCode: result.feature_code ?? '',
  };
}

function toDays(
  response: ForecastResponse,
  precipitation: 'probability' | 'sum',
  startDate: string,
  endDate: string,
): DayForecast[] {
  const times = response.daily?.time ?? [];
  return times.flatMap((date, index) => {
    if (date < startDate || date > endDate) {
      return [];
    }
    const weatherCode = response.daily?.weather_code?.[index] ?? 0;
    return [
      {
        date,
        weatherCode,
        label: weatherLabel(weatherCode),
        tempMax: response.daily?.temperature_2m_max?.[index] ?? 0,
        tempMin: response.daily?.temperature_2m_min?.[index] ?? 0,
        precipitationProbability:
          precipitation === 'probability' ? (response.daily?.precipitation_probability_max?.[index] ?? null) : null,
        precipitationMm: precipitation === 'sum' ? (response.daily?.precipitation_sum?.[index] ?? null) : null,
      },
    ];
  });
}

function readAllowedRange(error: HttpErrorResponse): { from: string; to: string } | null {
  const body = error.error as { reason?: unknown } | null;
  const reason = typeof body?.reason === 'string' ? body.reason : '';
  const match = reason.match(/from (\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2})/);
  if (!match) {
    return null;
  }
  return { from: match[1], to: match[2] };
}

function addDays(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  date.setDate(date.getDate() + days);
  const nextMonth = String(date.getMonth() + 1).padStart(2, '0');
  const nextDay = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${nextMonth}-${nextDay}`;
}

function minDate(left: string, right: string): string {
  return left < right ? left : right;
}

function maxDate(left: string, right: string): string {
  return left > right ? left : right;
}

export function weatherLabel(code: number): string {
  if (code === 0) return 'Clear';
  if (code === 1) return 'Mainly clear';
  if (code === 2) return 'Partly cloudy';
  if (code === 3) return 'Overcast';
  if (code === 45 || code === 48) return 'Fog';
  if (code === 51 || code === 53 || code === 55) return 'Drizzle';
  if (code === 56 || code === 57) return 'Freezing drizzle';
  if (code === 61 || code === 63 || code === 65) return 'Rain';
  if (code === 66 || code === 67) return 'Freezing rain';
  if (code === 71 || code === 73 || code === 75) return 'Snow';
  if (code === 77) return 'Snow grains';
  if (code === 80 || code === 81 || code === 82) return 'Rain showers';
  if (code === 85 || code === 86) return 'Snow showers';
  if (code === 95) return 'Thunderstorm';
  if (code === 96 || code === 99) return 'Thunderstorm with hail';
  return 'Unknown';
}
