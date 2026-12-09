import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, effect, inject, input, untracked } from '@angular/core';
import { TripPlace } from '../../services/trip-service';
import { WeatherService } from '../../services/weather-service';

@Component({
  selector: 'app-trip-weather',
  templateUrl: './trip-weather.html',
  styleUrl: './trip-weather.css',
  imports: [DatePipe, DecimalPipe],
})
export class TripWeather {
  private weatherService = inject(WeatherService);

  place = input.required<TripPlace>();
  startDate = input.required<string>();
  endDate = input.required<string>();
  compact = input(false);

  forecast = computed(() =>
    this.weatherService.snapshot(this.place().latitude, this.place().longitude, this.startDate(), this.endDate()),
  );

  constructor() {
    effect(() => {
      const place = this.place();
      const startDate = this.startDate();
      const endDate = this.endDate();
      untracked(() => this.weatherService.watch(place.latitude, place.longitude, startDate, endDate));
    });
  }
}
