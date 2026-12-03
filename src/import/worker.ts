/// <reference lib="webworker" />
/**
 * Runs the importer off the main thread so large files never freeze the interface.
 * Keeps the last file's bytes, so changing a setting re-reads without asking for the file again.
 */
import { importBytes, importText } from './importer';
import { ImportError, type ImportOptions, type ImportResult } from './types';

export type WorkerRequest =
  | { id: number; type: 'file'; bytes: ArrayBuffer; name: string; options: ImportOptions }
  | { id: number; type: 'text'; text: string; options: ImportOptions }
  | { id: number; type: 'reimport'; options: ImportOptions };

export type WorkerResponse =
  | { id: number; ok: true; result: ImportResult }
  | { id: number; ok: false; code: string; params: Record<string, string | number> };

let last: { kind: 'file'; bytes: Uint8Array; name: string } | { kind: 'text'; text: string } | null = null;

function run(req: WorkerRequest): ImportResult {
  if (req.type === 'file') last = { kind: 'file', bytes: new Uint8Array(req.bytes), name: req.name };
  if (req.type === 'text') last = { kind: 'text', text: req.text };
  if (!last) throw new ImportError('errNoData');
  const opts: ImportOptions = req.options;
  return last.kind === 'file' ? importBytes(last.bytes, last.name, opts) : importText(last.text, opts);
}

self.onmessage = (ev: MessageEvent<WorkerRequest>) => {
  const req = ev.data;
  let res: WorkerResponse;
  try {
    const result = run(req);
    res = { id: req.id, ok: true, result };
    const transfer = result.table.columns.map((c) => c.values.buffer as ArrayBuffer);
    transfer.push(result.sourceRows.buffer as ArrayBuffer);
    (self as unknown as DedicatedWorkerGlobalScope).postMessage(res, transfer);
    return;
  } catch (e) {
    const err = e instanceof ImportError ? e : new ImportError('errUnexpected', { detail: String(e) });
    res = { id: req.id, ok: false, code: err.code, params: err.params };
  }
  (self as unknown as DedicatedWorkerGlobalScope).postMessage(res);
};
