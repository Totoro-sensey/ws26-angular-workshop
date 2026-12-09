import { Component, computed, inject, input, output, Signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DatePipe } from '@angular/common';
import { TripWeather } from '../trip-weather/trip-weather';
import { Trip, TripService, formatPlace } from '../../services/trip-service';

@Component({
  selector: 'app-trip-list-item',
  templateUrl: './trip-list-item.html',
  styleUrl: './trip-list-item.css',
  imports: [RouterLink, DatePipe, TripWeather],
})
export class TripListItem {
  private tripService = inject(TripService);

  trip = input.required<Trip>();
  onShowDate = output<void>();
  isTripInPast: Signal<boolean> = computed(() => this.trip().endDate < todayIso());

  getTripLink(): string {
    return `/trip-detail/${this.trip().id}`;
  }

  showDate(trip: Trip): void {
    alert(trip.startDate === trip.endDate ? trip.startDate : `${trip.startDate} – ${trip.endDate}`);
    this.onShowDate.emit();
  }

  removeTrip(): void {
    this.tripService.removeTrip(this.trip().id);
  }

  formatPlace = formatPlace;
}

function todayIso(): string {
  const today = new Date();
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const day = String(today.getDate()).padStart(2, '0');
  return `${today.getFullYear()}-${month}-${day}`;
}
