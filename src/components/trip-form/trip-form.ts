import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { form, FormField, required } from '@angular/forms/signals';
import { Subject, of } from 'rxjs';
import { debounceTime, distinctUntilChanged, map, switchMap } from 'rxjs/operators';
import { COUNTRIES } from '../../data/countries';
import { Trip, TripPlace, TripService, formatPlace } from '../../services/trip-service';
import { GeoPlace, WeatherService } from '../../services/weather-service';

@Component({
  selector: 'app-trip-form',
  templateUrl: './trip-form.html',
  styleUrl: './trip-form.css',
  imports: [FormField],
})
export class TripForm {
  private tripService = inject(TripService);
  private weatherService = inject(WeatherService);
  private router = inject(Router);
  private destroyRef = inject(DestroyRef);
  private citySearch = new Subject<string>();

  readonly countries = COUNTRIES;
  readonly countryCode = signal('');
  readonly cityQuery = signal('');
  readonly cityOptions = signal<GeoPlace[]>([]);
  readonly chosenCity = signal<GeoPlace | null>(null);
  readonly countryPlace = signal<TripPlace | null>(null);
  readonly place = signal<TripPlace | null>(null);
  readonly placeError = signal('');
  readonly lookingUp = signal(false);

  readonly cityChoices = computed(() => {
    const chosen = this.chosenCity();
    const options = this.cityOptions();
    if (chosen && !options.some((city) => city.id === chosen.id)) {
      return [chosen, ...options];
    }
    return options;
  });

  readonly dateError = signal('');
  tripModel = signal<Omit<Trip, 'id' | 'place'>>({
    name: '',
    description: '',
    startDate: '',
    endDate: '',
  });
  tripForm = form(this.tripModel, (schemaPath) => {
    required(schemaPath.name, { message: 'Required' });
    required(schemaPath.startDate, { message: 'Required' });
    required(schemaPath.endDate, { message: 'Required' });
  });

  constructor() {
    this.citySearch
      .pipe(
        debounceTime(300),
        map((query) => query.trim()),
        distinctUntilChanged(),
        switchMap((query) => {
          const countryCode = this.countryCode();
          if (!countryCode || query.length < 2) {
            return of<GeoPlace[]>([]);
          }
          return this.weatherService.searchCities(query, countryCode);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((results) => this.cityOptions.set(results));
  }

  onCountry(event: Event): void {
    const code = (event.target as HTMLSelectElement).value;
    this.countryCode.set(code);
    this.cityQuery.set('');
    this.cityOptions.set([]);
    this.chosenCity.set(null);
    this.place.set(null);
    this.countryPlace.set(null);
    this.placeError.set('');

    const country = this.countries.find((item) => item.code === code);
    if (!country) {
      return;
    }

    this.lookingUp.set(true);
    this.weatherService.geocodeCountry(country.name, country.code).subscribe((result) => {
      this.lookingUp.set(false);
      if (!result) {
        this.placeError.set('Could not find this country.');
        return;
      }
      const place = toPlace(result, null);
      this.countryPlace.set(place);
      if (!this.chosenCity()) {
        this.place.set(place);
      }
    });
  }

  onCityQuery(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.cityQuery.set(value);
    this.citySearch.next(value);
  }

  onCity(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    if (!value) {
      this.chosenCity.set(null);
      this.place.set(this.countryPlace());
      return;
    }
    const city = this.cityChoices().find((item) => item.id === Number(value));
    if (!city) {
      return;
    }
    this.chosenCity.set(city);
    this.place.set(toPlace(city, city.name));
    this.placeError.set('');
  }

  onCityKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      event.preventDefault();
    }
  }

  placeLabel(): string {
    const place = this.place();
    return place ? formatPlace(place) : '';
  }

  onSubmit($event: Event) {
    $event.preventDefault();
    const place = this.place();
    const { startDate, endDate } = this.tripModel();
    if (!place) {
      this.placeError.set('Pick a country.');
    }
    if (startDate && endDate && endDate < startDate) {
      this.dateError.set('End date must be on or after the start date.');
    } else {
      this.dateError.set('');
    }
    if (this.tripForm().invalid() || !place || !startDate || !endDate || endDate < startDate) {
      return;
    }
    this.tripService.addTrip({ ...this.tripModel(), place });
    void this.router.navigateByUrl('/');
  }

  tripRange(): string {
    const start = this.tripForm.startDate().value();
    const end = this.tripForm.endDate().value();
    if (!start || !end) {
      return '';
    }
    return start === end ? start : `${start} – ${end}`;
  }
}

function toPlace(result: GeoPlace, city: string | null): TripPlace {
  return {
    country: result.country || result.name,
    countryCode: result.countryCode,
    city,
    latitude: result.latitude,
    longitude: result.longitude,
  };
}
