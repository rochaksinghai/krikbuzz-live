import { describe, it, expect } from 'vitest';

import {
  offsetBounds,
  combineClockBounds,
  upperLatencyMs,
} from '../../scripts/clock-calibration.js';

describe('Database clock calibration', () => {
  it('bounds clock offset using request and response timestamps', () => {
    const bounds = offsetBounds([
      {
        sentAt: 1000,
        receivedAt: 1080,
        remoteTime: 1140,
      },
      {
        sentAt: 1200,
        receivedAt: 1240,
        remoteTime: 1290,
      },
    ]);

    expect(bounds).toEqual({
      lower: 59,
      upper: 91,
    });
  });

  it('rejects inconsistent clock samples', () => {
    expect(() => offsetBounds([
      {
        sentAt: 1000,
        receivedAt: 1010,
        remoteTime: 1050,
      },
      {
        sentAt: 2000,
        receivedAt: 2010,
        remoteTime: 2200,
      },
    ])).toThrow();
  });

  it('accounts for measurement uncertainty', () => {
    const bounds = combineClockBounds(
      { lower: 90, upper: 120 },
      { lower: 95, upper: 125 }
    );

    expect(bounds).toEqual({
      lower: 85,
      upper: 130,
    });

    expect(
      upperLatencyMs(-67, bounds)
    ).toBe(63);
  });

  it('rejects excessive uncertainty', () => {
    expect(() => combineClockBounds(
      { lower: 0, upper: 400 },
      { lower: 0, upper: 400 }
    )).toThrow();
  });

  it('rejects impossible calibrated latency', () => {
    expect(() => upperLatencyMs(
      -500,
      { lower: 90, upper: 120 }
    )).toThrow();
  });

  it('rejects clock changes between samples', () => {
    expect(() => combineClockBounds(
      { lower: 0, upper: 20 },
      { lower: 100, upper: 120 }
    )).toThrow();
  });
});
