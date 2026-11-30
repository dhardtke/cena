import type { WebSocketHandler } from 'bun';
import { attach, detach } from './hub.ts';

export function devWebSocket(webRoot: string): WebSocketHandler<undefined> {
  return {
    open: (ws): void => {
      attach(ws, webRoot);
    },
    close: (ws): void => {
      detach(ws);
    },
    message: (): void => {
      // Required by the type; the browser only listens, it never sends.
    },
  };
}
