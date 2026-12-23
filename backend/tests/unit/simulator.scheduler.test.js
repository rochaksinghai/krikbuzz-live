import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
  afterEach,
} from 'vitest';

import {
  createSimulatorScheduler,
} from '../../src/simulator/simulator.scheduler.js';

describe('Automatic simulator scheduler', () => {
  let scheduler;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(async () => {
    if (scheduler) {
      await scheduler.stop();
      scheduler = null;
    }

    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it('starts the scheduler', async () => {
    const simulate = vi.fn()
      .mockResolvedValue(null);

    scheduler = createSimulatorScheduler({
      simulate,
    });

    expect(scheduler.start()).toBe(true);

    expect(scheduler.isRunning()).toBe(true);

    await vi.advanceTimersByTimeAsync(0);

    expect(simulate)
      .toHaveBeenCalledTimes(1);
  });

  it('prevents duplicate scheduler starts', async () => {
    scheduler = createSimulatorScheduler({
      simulate: vi.fn()
        .mockResolvedValue(null),
    });

    expect(scheduler.start()).toBe(true);
    expect(scheduler.start()).toBe(false);

    await vi.advanceTimersByTimeAsync(0);
  });

  it('publishes a committed ball event', async () => {
    const event = {
      type: 'ball',
      matchId: 'demo',
      seq: 1,
    };

    const onBall = vi.fn();

    scheduler = createSimulatorScheduler({
      simulate: vi.fn()
        .mockResolvedValue(event),

      onBall,
    });

    scheduler.start();

    await vi.advanceTimersByTimeAsync(0);

    expect(onBall)
      .toHaveBeenCalledWith(event);
  });

  it('does not publish skipped deliveries', async () => {
    const onBall = vi.fn();

    scheduler = createSimulatorScheduler({
      simulate: vi.fn()
        .mockResolvedValue(null),

      onBall,
    });

    scheduler.start();

    await vi.advanceTimersByTimeAsync(0);

    expect(onBall)
      .not.toHaveBeenCalled();
  });

  it('polls repeatedly while running', async () => {
    const simulate = vi.fn()
      .mockResolvedValue(null);

    scheduler = createSimulatorScheduler({
      simulate,
    });

    scheduler.start();

    await vi.advanceTimersByTimeAsync(350);

    expect(simulate)
      .toHaveBeenCalledTimes(4);
  });

  it('does not overlap simulation requests', async () => {
    let resolveSimulation;

    const simulate = vi.fn()
      .mockImplementation(
        () => new Promise((resolve) => {
          resolveSimulation = resolve;
        })
      );

    scheduler = createSimulatorScheduler({
      simulate,
    });

    scheduler.start();

    await vi.advanceTimersByTimeAsync(500);

    expect(simulate)
      .toHaveBeenCalledTimes(1);

    resolveSimulation(null);

    await vi.advanceTimersByTimeAsync(0);
  });

  it('recovers after simulation errors', async () => {
    const simulate = vi.fn()
      .mockRejectedValueOnce(
        new Error('Temporary failure')
      )
      .mockResolvedValue(null);

    const onError = vi.fn();

    scheduler = createSimulatorScheduler({
      simulate,
      onError,
    });

    scheduler.start();

    await vi.advanceTimersByTimeAsync(250);

    expect(onError)
      .toHaveBeenCalledTimes(1);

    expect(simulate.mock.calls.length)
      .toBeGreaterThan(1);
  });

  it('stops polling when stopped', async () => {
    const simulate = vi.fn()
      .mockResolvedValue(null);

    scheduler = createSimulatorScheduler({
      simulate,
    });

    scheduler.start();

    await vi.advanceTimersByTimeAsync(0);

    await scheduler.stop();

    const calls = simulate.mock.calls.length;

    await vi.advanceTimersByTimeAsync(1000);

    expect(scheduler.isRunning()).toBe(false);

    expect(simulate)
      .toHaveBeenCalledTimes(calls);
  });
});