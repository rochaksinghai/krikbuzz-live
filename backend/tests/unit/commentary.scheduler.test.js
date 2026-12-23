import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
  afterEach,
} from 'vitest';

import {
  createCommentaryWorker,
} from '../../src/ai/commentary.worker.js';

describe('Background commentary scheduler', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.clearAllTimers();

    vi.useRealTimers();
  });

  it('starts once and polls an empty queue', async () => {
    const processJob = vi.fn()
      .mockResolvedValue(null);

    const worker = createCommentaryWorker({
      processJob,
    });

    try {
      expect(worker.start()).toBe(true);

      expect(worker.start()).toBe(false);

      expect(worker.isRunning()).toBe(true);

      await vi.advanceTimersByTimeAsync(0);

      expect(processJob)
        .toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(1000);

      expect(processJob)
        .toHaveBeenCalledTimes(2);
    } finally {
      await worker.stop();
    }
  });

  it('publishes every completed batch event in order', async () => {
    const events = [1, 2, 3].map((seq) => ({
      type: 'commentary',

      matchId: 'demo',

      ballId: `ball-${seq}`,

      seq,

      commentary: 'Recorded delivery.',
    }));

    const processJob = vi.fn()
      .mockResolvedValueOnce({
        status: 'completed',
        events,
      })
      .mockResolvedValue(null);

    const onCommentary = vi.fn();

    const worker = createCommentaryWorker({
      processJob,

      onCommentary,

      minJobIntervalMs: 30000,
    });

    try {
      worker.start();

      await vi.advanceTimersByTimeAsync(0);

      expect(onCommentary.mock.calls)
        .toEqual(
          events.map((event) => [event])
        );

      await vi.advanceTimersByTimeAsync(29999);

      expect(processJob)
        .toHaveBeenCalledTimes(1);
    } finally {
      await worker.stop();
    }
  });

  it('publishes successful commentary events', async () => {
    const event = {
      type: 'commentary',
      matchId: 'demo',
      ballId: 'test-ball',
      seq: 1,
      commentary: 'Dot ball. Score: 0/0.',
    };

    const processJob = vi.fn()
      .mockResolvedValueOnce({
        status: 'completed',
        event,
      })
      .mockResolvedValue(null);

    const onCommentary = vi.fn();

    const worker = createCommentaryWorker({
      processJob,
      onCommentary,
    });

    try {
      worker.start();

      await vi.advanceTimersByTimeAsync(0);

      expect(onCommentary)
        .toHaveBeenCalledExactlyOnceWith(
          event
        );

      await vi.advanceTimersByTimeAsync(249);

      expect(processJob)
        .toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(1);

      expect(processJob)
        .toHaveBeenCalledTimes(2);
    } finally {
      await worker.stop();
    }
  });

  it.each([
    'pending',
    'failed',
  ])(
    'applies a cooldown for %s jobs',
    async (status) => {
      const processJob = vi.fn()
        .mockResolvedValueOnce({ status })
        .mockResolvedValue(null);

      const worker = createCommentaryWorker({
        processJob,
      });

      try {
        worker.start();

        await vi.advanceTimersByTimeAsync(0);

        expect(processJob)
          .toHaveBeenCalledTimes(1);

        await vi.advanceTimersByTimeAsync(29999);

        expect(processJob)
          .toHaveBeenCalledTimes(1);

        await vi.advanceTimersByTimeAsync(1);

        expect(processJob)
          .toHaveBeenCalledTimes(2);
      } finally {
        await worker.stop();
      }
    }
  );

  it('handles worker errors without stopping permanently', async () => {
    const failure = new Error(
      'Database temporarily unavailable'
    );

    const processJob = vi.fn()
      .mockRejectedValueOnce(failure)
      .mockResolvedValue(null);

    const onError = vi.fn();

    const worker = createCommentaryWorker({
      processJob,
      onError,
    });

    try {
      worker.start();

      await vi.advanceTimersByTimeAsync(0);

      expect(onError)
        .toHaveBeenCalledWith(failure);

      expect(worker.isRunning()).toBe(true);

      await vi.advanceTimersByTimeAsync(30000);

      expect(processJob)
        .toHaveBeenCalledTimes(2);
    } finally {
      await worker.stop();
    }
  });

  it('does not overlap in-flight jobs', async () => {
    let release;

    const gate = new Promise((resolve) => {
      release = resolve;
    });

    const processJob = vi.fn(
      async () => {
        await gate;

        return null;
      }
    );

    const worker = createCommentaryWorker({
      processJob,
    });

    try {
      worker.start();

      await vi.advanceTimersByTimeAsync(0);

      await vi.advanceTimersByTimeAsync(10000);

      expect(processJob)
        .toHaveBeenCalledTimes(1);
    } finally {
      release();

      await worker.stop();
    }
  });

  it('stops polling after shutdown', async () => {
    const processJob = vi.fn()
      .mockResolvedValue(null);

    const worker = createCommentaryWorker({
      processJob,
    });

    worker.start();

    await vi.advanceTimersByTimeAsync(0);

    await worker.stop();

    expect(worker.isRunning()).toBe(false);

    await vi.advanceTimersByTimeAsync(60000);

    expect(processJob)
      .toHaveBeenCalledTimes(1);
  });

  it.each([
    'completed',
    'superseded',
  ])(
    'respects configured interval after %s jobs',
    async (status) => {
      const processJob = vi.fn()
        .mockResolvedValueOnce({
          status,
          event: {
            type: 'commentary',
            matchId: 'demo',
          },
        })
        .mockResolvedValue(null);

      const worker = createCommentaryWorker({
        processJob,
        minJobIntervalMs: 30000,
      });

      try {
        worker.start();

        await vi.advanceTimersByTimeAsync(0);

        expect(processJob)
          .toHaveBeenCalledTimes(1);

        await vi.advanceTimersByTimeAsync(29999);

        expect(processJob)
          .toHaveBeenCalledTimes(1);

        await vi.advanceTimersByTimeAsync(1);

        expect(processJob)
          .toHaveBeenCalledTimes(2);
      } finally {
        await worker.stop();
      }
    }
  );

});
