import {
  generateLayout,
  type GenerateOptions,
  type GenerateResult,
} from './generate';
import type { SearchProgress } from './searchProgress';

export interface SearchWorkerRequest {
  options: Omit<GenerateOptions, 'onProgress'>;
}

export type SearchWorkerResponse =
  | { type: 'progress'; progress: SearchProgress }
  | { type: 'result'; result: GenerateResult }
  | { type: 'error'; message: string };

// В воркере нет DOM, поэтому тип `self` сужаем вручную: так не нужно
// подключать lib webworker и конфликтовать с DOM-типами приложения.
const ctx = self as unknown as {
  onmessage: ((event: MessageEvent<SearchWorkerRequest>) => void) | null;
  postMessage: (message: SearchWorkerResponse) => void;
};

ctx.onmessage = (event) => {
  const { options } = event.data;
  try {
    const result = generateLayout({
      ...options,
      onProgress: (progress) => {
        ctx.postMessage({ type: 'progress', progress });
      },
    });
    ctx.postMessage({ type: 'result', result });
  } catch (error) {
    ctx.postMessage({
      type: 'error',
      message: error instanceof Error ? error.message : String(error),
    });
  }
};
