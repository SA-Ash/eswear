import { Global, Module } from "@nestjs/common";

/** "Now", injectable so Refill schedules can be tested with a fake clock. */
export interface Clock {
  now(): Date;
}

export const CLOCK = Symbol("CLOCK");

export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
}

/** Tests: `{ provide: CLOCK, useValue: new FakeClock(new Date("2026-11-01T00:00:00Z")) }`. */
export class FakeClock implements Clock {
  constructor(private current: Date) {}

  now(): Date {
    return new Date(this.current);
  }

  set(d: Date) {
    this.current = new Date(d);
  }

  advanceDays(days: number) {
    this.current = new Date(this.current.getTime() + days * 24 * 3600 * 1000);
  }
}

@Global()
@Module({ providers: [{ provide: CLOCK, useClass: SystemClock }], exports: [CLOCK] })
export class ClockModule {}
