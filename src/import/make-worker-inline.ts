/** Single-file build: the worker's code is inside the page and starts from a blob, so it also works from a double-clicked file. */
import ImportWorker from './worker.ts?worker&inline';

export function makeImportWorker(): Worker {
  return new ImportWorker();
}
