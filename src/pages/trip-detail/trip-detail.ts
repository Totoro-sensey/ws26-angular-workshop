import { DatePipe } from '@angular/common';
import { Component, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TripWeather } from '../../components/trip-weather/trip-weather';
import { Trip, TripService, formatPlace } from '../../services/trip-service';

@Component({
  selector: 'page-trip-detail',
  templateUrl: './trip-detail.html',
  styleUrl: './trip-detail.css',
  imports: [RouterLink, DatePipe, TripWeather],
})
export class TripDetailPage implements OnInit {
  private tripService = inject(TripService);
  private activatedRoute = inject(ActivatedRoute);
  trip = signal<Trip | undefined>(undefined);

  ngOnInit() {
    this.activatedRoute.params.subscribe((params) => {
      const tripId = Number(params['id'] ?? -1);
      this.trip.set(this.tripService.getTrip(tripId));
    });
  }

  formatPlace = formatPlace;
}
