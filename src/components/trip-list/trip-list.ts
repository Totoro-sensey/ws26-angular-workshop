import { Component, inject, OnInit } from '@angular/core';
import { TripListItem } from '../trip-list-item/trip-list-item';
import { TripService } from '../../services/trip-service';

@Component({
  selector: 'app-trip-list',
  templateUrl: './trip-list.html',
  styleUrl: './trip-list.css',
  imports: [TripListItem],
})
export class TripList implements OnInit {
  tripService = inject(TripService);
  now: string;

  constructor() {
    this.now = '2026-11-16';
  }

  ngOnInit() {
    this.now = new Date().toISOString();
  }

  onShowDate() {
    console.log('event was fired from child');
  }
}
