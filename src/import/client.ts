/** Main-thread side of the import worker, with a synchronous fallback when workers are unavailable. */
import type { ImportOptions, ImportResult } from './types';
import { ImportError } from './types';
import type { WorkerRequest, WorkerResponse } from './worker';
import { makeImportWorker } from './make-worker';

type Pending = { resolve: (r: ImportResult) => void; reject: (e: ImportError) => void };

export class ImportClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, Pending>();
  /**
   * What the fallback reads again if the worker fails (or could not start, for example from a
   * file:// page in some browsers). A picked file is kept as its File handle, not as a copy of its
   * bytes, so a large file does not sit in memory twice.
   */
  private fallbackLast: { file?: File; bytes?: Uint8Array; name?: string; text?: string } = {};

  constructor() {
    try {
      this.worker = makeImportWorker();
      this.worker.onmessage = (ev: MessageEvent<WorkerResponse>) => {
        const msg = ev.data;
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        if (msg.ok) p.resolve(msg.result);
        else p.reject(new ImportError(msg.code, msg.params));
      };
      this.worker.onerror = () => {
        // Worker failed to load: reject everything pending and use the fallback from now on.
        for (const [, p] of this.pending) p.reject(new ImportError('errUnexpected', { detail: 'worker' }));
        this.pending.clear();
        this.worker = null;
      };
    } catch {
      this.worker = null;
    }
  }

  importFile(file: File, options: ImportOptions): Promise<ImportResult> {
    return file.arrayBuffer().then((buf) => this.send({ id: 0, type: 'file', bytes: buf, name: file.name, options }, [buf], { file, name: file.name }));
  }

  importBytes(bytes: ArrayBuffer, name: string, options: ImportOptions): Promise<ImportResult> {
    return this.send({ id: 0, type: 'file', bytes, name, options }, [bytes]);
  }

  importText(text: string, options: ImportOptions): Promise<ImportResult> {
    return this.send({ id: 0, type: 'text', text, options });
  }

  reimport(options: ImportOptions): Promise<ImportResult> {
    return this.send({ id: 0, type: 'reimport', options });
  }

  private send(req: WorkerRequest, transfer: Transferable[] = [], source?: { file: File; name: string }): Promise<ImportResult> {
    if (!this.worker) return this.fallback(req);
    const id = this.nextId++;
    req.id = id;
    return new Promise<ImportResult>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      // Remember the source for the fallback in case the worker dies mid-way.
      if (source) this.fallbackLast = source;
      else if (req.type === 'file') this.fallbackLast = { bytes: new Uint8Array(req.bytes.slice(0)), name: req.name };
      if (req.type === 'text') this.fallbackLast = { text: req.text };
      this.worker!.postMessage(req, transfer);
    }).catch((e: ImportError) => {
      if (e.code === 'errUnexpected' && e.params.detail === 'worker') return this.fallback({ ...req, type: 'reimport' });
      throw e;
    });
  }

  private async fallback(req: WorkerRequest): Promise<ImportResult> {
    const { importBytes, importText } = await import('./importer');
    if (req.type === 'file') this.fallbackLast = { bytes: new Uint8Array(req.bytes), name: req.name };
    if (req.type === 'text') this.fallbackLast = { text: req.text };
    // Let the browser paint the "reading…" state before the synchronous work.
    await new Promise((r) => setTimeout(r, 30));
    const l = this.fallbackLast;
    if (l.file) return importBytes(new Uint8Array(await l.file.arrayBuffer()), l.file.name, req.options);
    if (l.bytes && l.name !== undefined) return importBytes(l.bytes, l.name, req.options);
    if (l.text !== undefined) return importText(l.text, req.options);
    throw new ImportError('errNoData');
  }
}
