/** Starts the import worker as a separate file (the normal build). The single-file build swaps in make-worker-inline.ts. */
export function makeImportWorker(): Worker {
  return new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
}
