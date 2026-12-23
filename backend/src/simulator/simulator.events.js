import {
  EventEmitter,
} from 'node:events';

export const simulatorEvents =
  new EventEmitter();

export function publishBall(event) {
  if (!event || event.type !== 'ball') {
    return;
  }

  // Notify subscribers only after the
  // database transaction has committed.
  for (
    const listener of
    simulatorEvents.rawListeners('ball')
  ) {
    try {
      Promise.resolve(
        listener.call(simulatorEvents, event)
      ).catch((error) => {
        console.error(
          'Ball subscriber error:',
          error.message
        );
      });
    } catch (error) {
      console.error(
        'Ball subscriber error:',
        error.message
      );
    }
  }
}