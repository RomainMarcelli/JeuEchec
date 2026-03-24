import { EngineRequest, EngineResult } from "@/lib/types";

const ENGINE_DEBUG = process.env.NEXT_PUBLIC_ENGINE_DEBUG === "1";

// Request object queued in a single-threaded UCI pipeline.
interface QueuedJob {
  id: string;
  request: EngineRequest;
  resolve: (value: EngineResult) => void;
  reject: (reason: unknown) => void;
}

interface ActiveJobState {
  id: string;
  timeout: ReturnType<typeof setTimeout>;
  latestScoreCp: number;
  latestMate: number | null;
  latestPv: string[];
}

interface CacheEntry {
  expiresAt: number;
  value: EngineResult;
}

interface StockfishClientOptions {
  name: string;
  cacheTtlMs: number;
}

function extractLine(payload: unknown): string {
  if (typeof payload === "string") {
    return payload;
  }
  if (payload && typeof payload === "object" && "data" in payload) {
    const value = (payload as { data: unknown }).data;
    return typeof value === "string" ? value : "";
  }
  return "";
}

function splitEngineLines(raw: string): string[] {
  return raw
    .split(/\r?\n/g)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function parseInfoLine(line: string): { scoreCp: number; mate: number | null; pv: string[] } | null {
  const scoreMatch = line.match(/score (cp|mate) (-?\d+)/);
  if (!scoreMatch) {
    return null;
  }

  const scoreType = scoreMatch[1];
  const score = Number(scoreMatch[2]);
  const pvMatch = line.match(/\spv\s(.+)$/);
  const pv = pvMatch ? pvMatch[1].trim().split(/\s+/) : [];

  if (scoreType === "mate") {
    return {
      scoreCp: score > 0 ? 10000 : -10000,
      mate: score,
      pv
    };
  }

  return {
    scoreCp: score,
    mate: null,
    pv
  };
}

function buildCacheKey(request: EngineRequest): string {
  const safe = {
    fen: request.fen,
    depth: request.depth ?? 12,
    movetime: request.movetime ?? 350,
    multipv: request.multipv ?? 1,
    skillLevel: request.skillLevel ?? 15,
    elo: request.elo ?? 0
  };
  return JSON.stringify(safe);
}

class StockfishClient {
  private worker: Worker | null = null;
  private readonly queue: QueuedJob[] = [];
  private active: ActiveJobState | null = null;
  private jobResolvers = new Map<string, { resolve: (value: EngineResult) => void; reject: (reason: unknown) => void }>();
  private readonly cache = new Map<string, CacheEntry>();
  private warmupStarted = false;

  private readonly workerPath = process.env.NEXT_PUBLIC_STOCKFISH_WORKER_PATH ?? "/stockfish/stockfish.js";
  private readonly wasmPath = process.env.NEXT_PUBLIC_STOCKFISH_WASM_PATH ?? "/stockfish/stockfish.wasm";

  constructor(private readonly options: StockfishClientOptions) {}

  private sendCommand(command: string): void {
    const worker = this.getWorker();
    worker.postMessage(command);
  }

  private handleEngineLine(line: string): void {
    if (!this.active || !line) {
      return;
    }

    if (line.startsWith("info")) {
      const parsed = parseInfoLine(line);
      if (parsed) {
        this.active.latestScoreCp = parsed.scoreCp;
        this.active.latestMate = parsed.mate;
        this.active.latestPv = parsed.pv;
      }
      return;
    }

    if (line.startsWith("bestmove")) {
      const bestMove = line.split(/\s+/)[1] ?? "";
      const activeJob = this.active;
      this.active = null;
      clearTimeout(activeJob.timeout);

      const resolver = this.jobResolvers.get(activeJob.id);
      if (!resolver) {
        this.processQueue();
        return;
      }

      this.jobResolvers.delete(activeJob.id);
      resolver.resolve({
        bestMove,
        scoreCp: activeJob.latestScoreCp,
        mate: activeJob.latestMate,
        pv: activeJob.latestPv
      });
      if (ENGINE_DEBUG) {
        console.info(`[SF:${this.options.name}] bestmove`, {
          id: activeJob.id,
          bestMove,
          scoreCp: activeJob.latestScoreCp,
          mate: activeJob.latestMate
        });
      }

      this.processQueue();
    }
  }

  private rejectActive(error: unknown): void {
    if (!this.active) {
      return;
    }
    const activeJob = this.active;
    this.active = null;
    clearTimeout(activeJob.timeout);

    const resolver = this.jobResolvers.get(activeJob.id);
    if (resolver) {
      this.jobResolvers.delete(activeJob.id);
      resolver.reject(error);
    }
    if (ENGINE_DEBUG) {
      console.warn(`[SF:${this.options.name}] job rejected`, {
        id: activeJob.id,
        error: error instanceof Error ? error.message : String(error)
      });
    }
    this.processQueue();
  }

  private configureAndStartJob(job: QueuedJob): void {
    const depth = Math.max(6, Math.min(24, job.request.depth ?? 12));
    const movetime = Math.max(60, Math.min(2500, job.request.movetime ?? 350));
    const multipv = Math.max(1, Math.min(3, job.request.multipv ?? 1));
    const skill = Math.max(0, Math.min(20, job.request.skillLevel ?? 15));

    const timeout = setTimeout(() => {
      this.rejectActive(new Error("Stockfish timeout."));
    }, Math.max(5000, movetime * 25));

    this.active = {
      id: job.id,
      timeout,
      latestScoreCp: 0,
      latestMate: null,
      latestPv: []
    };
    if (ENGINE_DEBUG) {
      console.info(`[SF:${this.options.name}] job start`, {
        id: job.id,
        depth,
        movetime,
        multipv,
        skill,
        elo: job.request.elo ?? null
      });
    }

    // Run a complete UCI analysis cycle per request to keep results deterministic.
    this.sendCommand("uci");
    this.sendCommand("setoption name UCI_LimitStrength value true");
    this.sendCommand(`setoption name Skill Level value ${skill}`);
    this.sendCommand(`setoption name MultiPV value ${multipv}`);

    if (job.request.elo && job.request.elo >= 1320 && job.request.elo <= 3190) {
      this.sendCommand(`setoption name UCI_Elo value ${job.request.elo}`);
    }

    this.sendCommand("isready");
    this.sendCommand("ucinewgame");
    this.sendCommand(`position fen ${job.request.fen}`);
    this.sendCommand(`go movetime ${movetime} depth ${depth}`);
  }

  private processQueue(): void {
    if (this.active || !this.queue.length) {
      return;
    }
    const nextJob = this.queue.shift();
    if (!nextJob) {
      return;
    }
    this.configureAndStartJob(nextJob);
  }

  private getWorker(): Worker {
    if (typeof window === "undefined") {
      throw new Error("Stockfish is only available in the browser.");
    }

    if (this.worker) {
      return this.worker;
    }

    // Stockfish.js already implements a UCI worker interface.
    const workerUrl = `${this.workerPath}#${encodeURIComponent(this.wasmPath)}`;
    const worker = new Worker(workerUrl);
    worker.onmessage = (event: MessageEvent<unknown>) => {
      const lines = splitEngineLines(extractLine(event.data));
      for (const line of lines) {
        this.handleEngineLine(line);
      }
    };
    worker.onerror = () => {
      this.rejectActive(new Error("Stockfish worker error."));
    };

    this.worker = worker;
    return worker;
  }

  prewarm(): void {
    if (typeof window === "undefined" || this.warmupStarted) {
      return;
    }
    this.warmupStarted = true;
    try {
      this.getWorker();
      this.sendCommand("uci");
      this.sendCommand("isready");
      if (ENGINE_DEBUG) {
        console.info(`[SF:${this.options.name}] prewarm done`);
      }
    } catch {
      // Keep app usable even if prewarm fails.
    }
  }

  private getCached(request: EngineRequest): EngineResult | null {
    const key = buildCacheKey(request);
    const entry = this.cache.get(key);
    if (!entry) {
      return null;
    }
    if (entry.expiresAt < Date.now()) {
      this.cache.delete(key);
      return null;
    }
    return entry.value;
  }

  private setCached(request: EngineRequest, value: EngineResult): void {
    const key = buildCacheKey(request);
    this.cache.set(key, {
      expiresAt: Date.now() + this.options.cacheTtlMs,
      value
    });

    if (this.cache.size > 500) {
      const oldest = this.cache.keys().next();
      if (!oldest.done) {
        this.cache.delete(oldest.value);
      }
    }
  }

  async analyzePosition(request: EngineRequest): Promise<EngineResult> {
    this.prewarm();

    const cached = this.getCached(request);
    if (cached) {
      return cached;
    }

    this.getWorker();
    const id = crypto.randomUUID();

    const result = await new Promise<EngineResult>((resolve, reject) => {
      const job: QueuedJob = {
        id,
        request,
        resolve,
        reject
      };
      this.queue.push(job);
      this.jobResolvers.set(id, { resolve, reject });
      this.processQueue();
    });

    this.setCached(request, result);
    return result;
  }

  clearCache(): void {
    this.cache.clear();
  }

  stopCurrentSearch(): void {
    if (!this.worker) {
      return;
    }
    try {
      this.worker.postMessage("stop");
      if (ENGINE_DEBUG) {
        console.info(`[SF:${this.options.name}] stop command sent`);
      }
    } catch {
      // noop
    }
    this.rejectActive(new Error("Stockfish search interrupted."));
  }

  dispose(): void {
    if (this.active) {
      clearTimeout(this.active.timeout);
      this.active = null;
    }
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    for (const [id, resolver] of this.jobResolvers) {
      resolver.reject(new Error("Stockfish client disposed."));
      this.jobResolvers.delete(id);
    }
    this.cache.clear();
    this.queue.length = 0;
  }
}

export const liveEvalStockfishClient = new StockfishClient({
  name: "live",
  cacheTtlMs: 2_500
});

export const analysisStockfishClient = new StockfishClient({
  name: "analysis",
  cacheTtlMs: 60_000
});

// Backward-compatible export used by existing modules.
export const stockfishClient = analysisStockfishClient;
