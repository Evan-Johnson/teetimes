import type { Course } from '../courses';
import type { Env } from '../common';

export interface TeeTime {
  time: string; // HH:MM in the course's timezone
  price?: number;
  holes?: 9 | 18;
  spots: number;
  bookingUrl?: string;
}
export interface Connector {
  id: string;
  getTeeTimes(course: Course, date: string, env: Env): Promise<TeeTime[]>;
}
