import {
  EventEmitter,
} from 'node:events';

export const commentaryEvents =
  new EventEmitter();

export function publishCommentary(event) {
  if (
    event?.type !== 'commentary' ||
    typeof event.matchId !== 'string' ||
    typeof event.ballId !== 'string' ||
    !Number.isInteger(event.seq) ||
    typeof event.commentary !== 'string'
  ) {
    return;
  }

  for (
    const listener of
    commentaryEvents.rawListeners('commentary')
  ) {
    try {
      Promise.resolve(
        listener.call(
          commentaryEvents,
          event
        )
      ).catch(() => {
        console.error(
          'Commentary subscriber failed'
        );
      });
    } catch {
      console.error(
        'Commentary subscriber failed'
      );
    }
  }
}
