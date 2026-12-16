import { createClient } from '@redis/client';

import type { RedisLike } from './redis-cache-layer.js';

export interface RedisConnection {
  client: RedisLike;
  close(): Promise<void>;
}

/** Tempo máximo para abrir a conexão (cada tentativa). */
const CONNECT_TIMEOUT_MS = 2_000;
/** Teto do intervalo entre tentativas de reconexão. */
const MAX_RECONNECT_DELAY_MS = 5_000;

/**
 * Cliente Redis da L1 (D4 do plano). Só este arquivo importa `@redis/client`.
 * - `disableOfflineQueue`: com o cliente desconectado o comando falha na hora,
 *   em vez de esperar na fila (a busca segue pela L2).
 * - reconecta sozinho com backoff até 5 s;
 * - conecta em segundo plano: a API sobe sem o Redis (RNF7).
 */
export function connectRedis(
  url: string,
  onError: (error: unknown) => void,
): RedisConnection {
  const client = createClient({
    url,
    disableOfflineQueue: true,
    socket: {
      connectTimeout: CONNECT_TIMEOUT_MS,
      reconnectStrategy: (retries: number) =>
        Math.min(200 * 2 ** Math.min(retries, 5), MAX_RECONNECT_DELAY_MS),
    },
  });
  // Sem listener de `error` o EventEmitter derruba o processo.
  client.on('error', onError);
  client.connect().catch(onError);

  return {
    client: {
      get: (key) => client.get(key),
      set: (key, value, options) => client.set(key, value, options),
      unlink: (keys) => client.unlink(keys),
      scanIterator: (options) => client.scanIterator(options),
      ping: () => client.ping(),
    },
    close: async () => {
      if (client.isOpen) {
        await client.close();
      } else {
        client.destroy();
      }
    },
  };
}
