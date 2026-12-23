import { performance } from 'node:perf_hooks';

export function monotonicEpochMs() {
  return performance.timeOrigin + performance.now();
}

export function offsetBounds(samples) {
  if (!Array.isArray(samples) || samples.length === 0) {
    throw new Error('Clock calibration samples missing');
  }

  let lower = -Infinity;
  let upper = Infinity;

  for (const sample of samples) {
    const { sentAt, receivedAt, remoteTime } = sample;

    if (
      !Number.isFinite(sentAt) ||
      !Number.isFinite(receivedAt) ||
      !Number.isSafeInteger(remoteTime) ||
      receivedAt < sentAt
    ) {
      throw new Error('Invalid clock calibration sample');
    }

    lower = Math.max(
      lower,
      remoteTime - receivedAt - 1
    );

    upper = Math.min(
      upper,
      remoteTime - sentAt + 1
    );
  }

  if (lower > upper) {
    throw new Error('Clock calibration inconsistent');
  }

  return { lower, upper };
}

export async function calibrateClock(baseUrl) {
  const samples = [];

  for (let i = 0; i < 7; i++) {
    const sentAt = monotonicEpochMs();

    const response = await fetch(
      new URL('/api/health/clock', baseUrl),
      {
        cache: 'no-store',
        signal: AbortSignal.timeout(10000),
      }
    );

    if (!response.ok) {
      throw new Error(
        `Clock endpoint returned ${response.status}`
      );
    }

    const body = await response.json();
    const receivedAt = monotonicEpochMs();

    samples.push({
      sentAt,
      receivedAt,
      remoteTime: body.databaseTimeMs,
    });
  }

  return offsetBounds(samples);
}

export function combineClockBounds(before, after) {
  if (
    before.upper < after.lower - 5 ||
    after.upper < before.lower - 5
  ) {
    throw new Error(
      'Clock offset changed during measurement'
    );
  }

  const lower =
    Math.min(before.lower, after.lower) - 5;

  const upper =
    Math.max(before.upper, after.upper) + 5;

  if (upper - lower > 300) {
    throw new Error(
      'Clock uncertainty exceeds 300ms'
    );
  }

  return { lower, upper };
}

export function upperLatencyMs(rawLatency, bounds) {
  const upper = Math.ceil(
    rawLatency + bounds.upper
  );

  if (
    !Number.isFinite(rawLatency) ||
    !Number.isFinite(upper) ||
    upper < 0
  ) {
    throw new Error(
      'Invalid calibrated latency measurement'
    );
  }

  return upper;
}
