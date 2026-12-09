import { Injectable, signal } from '@angular/core';

export interface TripPlace {
  country: string;
  countryCode: string;
  city: string | null;
  latitude: number;
  longitude: number;
}

export interface Trip {
  id: number;
  name: string;
  description: string;
  startDate: string;
  endDate: string;
  place: TripPlace | null;
}

export function formatPlace(place: TripPlace): string {
  return place.city ? `${place.city}, ${place.country}` : place.country;
}

const STORAGE_KEY = 'trips';

@Injectable({
  providedIn: 'root',
})
export class TripService {
  readonly trips = signal<Trip[]>(this.readTrips());

  getTrips(): Trip[] {
    return this.trips();
  }

  getTrip(id: Trip['id']): Trip | undefined {
    return this.getTrips().find((trip) => trip.id === id);
  }

  addTrip(trip: Omit<Trip, 'id'>): void {
    const nextId = this.getTrips().reduce((max, item) => Math.max(max, item.id), 0) + 1;
    this.trips.update((current) => [...current, { ...trip, id: nextId }]);
    this.persist();
  }

  removeTrip(id: Trip['id']): void {
    this.trips.update((current) => current.filter((trip) => trip.id !== id));
    this.persist();
  }

  private readTrips(): Trip[] {
    if (typeof localStorage === 'undefined') {
      return [];
    }

    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === null) {
      localStorage.setItem(STORAGE_KEY, '[]');
      return [];
    }

    try {
      const parsed: unknown = JSON.parse(stored);
      if (!Array.isArray(parsed)) {
        return [];
      }
      return parsed.flatMap((item) => {
        const trip = readTrip(item);
        return trip ? [trip] : [];
      });
    } catch {
      return [];
    }
  }

  private persist(): void {
    if (typeof localStorage === 'undefined') {
      return;
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(this.trips()));
  }
}

function readTrip(value: unknown): Trip | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const trip = value as Partial<Trip> & { date?: unknown };
  const startDate = typeof trip.startDate === 'string' ? trip.startDate : typeof trip.date === 'string' ? trip.date : null;
  const endDate = typeof trip.endDate === 'string' ? trip.endDate : startDate;
  if (
    typeof trip.id !== 'number' ||
    typeof trip.name !== 'string' ||
    typeof trip.description !== 'string' ||
    !startDate ||
    !endDate
  ) {
    return null;
  }
  return {
    id: trip.id,
    name: trip.name,
    description: trip.description,
    startDate,
    endDate,
    place: readPlace(trip.place),
  };
}

function readPlace(value: unknown): TripPlace | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const place = value as Partial<TripPlace>;
  if (
    typeof place.country !== 'string' ||
    typeof place.countryCode !== 'string' ||
    typeof place.latitude !== 'number' ||
    typeof place.longitude !== 'number' ||
    (place.city != null && typeof place.city !== 'string')
  ) {
    return null;
  }
  return {
    country: place.country,
    countryCode: place.countryCode,
    city: typeof place.city === 'string' ? place.city : null,
    latitude: place.latitude,
    longitude: place.longitude,
  };
}
