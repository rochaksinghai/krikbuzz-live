import { env } from '../config/env.js';

import {
  simulateNextBall,
} from './simulator.service.js';

const POLL_INTERVAL_MS = 100;

export function createSimulatorScheduler({
  matchId = env.DEMO_MATCH_ID,
  simulate = simulateNextBall,
  onBall = () => {},
  onError = (error) => {
    console.error(
      'Simulator error:',
      error.code || error.message
    );
  },
} = {}) {
  let running = false;
  let timer = null;
  let inFlight = null;

  function scheduleNext() {
    if (!running) {
      return;
    }

    timer = setTimeout(
      tick,
      POLL_INTERVAL_MS
    );
  }

  async function tick() {
    if (!running || inFlight) {
      return;
    }

    inFlight = Promise.resolve()
      .then(async () => {
        const event = await simulate(
          matchId
        );

        if (event) {
          await onBall(event);
        }
      });

    try {
      await inFlight;
    } catch (error) {
      onError(error);
    } finally {
      inFlight = null;

      scheduleNext();
    }
  }

  function start() {
    if (running) {
      return false;
    }

    running = true;

    void tick();

    return true;
  }

  async function stop() {
    running = false;

    if (timer) {
      clearTimeout(timer);
      timer = null;
    }

    if (inFlight) {
      try {
        await inFlight;
      } catch {
        // The running tick handles the error.
      }
    }
  }

  function isRunning() {
    return running;
  }

  return {
    start,
    stop,
    isRunning,
  };
}