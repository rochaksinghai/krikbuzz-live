import {
  EventEmitter,
} from 'node:events';

export const chatEvents =
  new EventEmitter();

export function publishChat(event) {
  if (event?.type !== 'chat') return;

  for (const listener of chatEvents.rawListeners('chat')) {
    try {
      Promise.resolve(
        listener.call(chatEvents, event)
      ).catch(() => {
        console.error('Chat subscriber failed');
      });
    } catch {
      console.error('Chat subscriber failed');
    }
  }
}
