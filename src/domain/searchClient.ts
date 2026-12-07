import {
  generateLayout,
  type GenerateOptions,
  type GenerateResult,
} from './generate';
import type { SearchProgress, SearchProgressHandler } from './searchProgress';
import type {
  SearchWorkerRequest,
  SearchWorkerResponse,
} from './search.worker';

export type SearchOptions = Omit<GenerateOptions, 'onProgress'>;

/**
 * Запускает реальный поиск в Web Worker и стримит снимки состояния.
 * Если Worker недоступен (старый браузер, тестовая среда), считает
 * синхронно — результат тот же, но без промежуточных кадров.
 */
export function runSearch(
  options: SearchOptions,
  onProgress?: SearchProgressHandler,
): Promise<GenerateResult> {
  if (typeof Worker === 'undefined') {
    return Promise.resolve(generateLayout({ ...options, onProgress }));
  }

  return new Promise<GenerateResult>((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./search.worker.ts', import.meta.url), {
        type: 'module',
      });
    } catch {
      resolve(generateLayout({ ...options, onProgress }));
      return;
    }

    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      worker.terminate();
    };

    worker.onmessage = (event: MessageEvent<SearchWorkerResponse>) => {
      const message = event.data;
      if (message.type === 'progress') {
        onProgress?.(message.progress as SearchProgress);
        return;
      }
      finish();
      if (message.type === 'result') resolve(message.result);
      else reject(new Error(message.message));
    };

    worker.onerror = () => {
      finish();
      // Если воркер не завёлся, приложение всё равно должно собрать трек.
      try {
        resolve(generateLayout({ ...options, onProgress }));
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    };

    const request: SearchWorkerRequest = { options };
    worker.postMessage(request);
  });
}
