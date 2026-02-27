// const express = require('express');
// const { spawn } = require('child_process');

// const PORT = process.env.PORT ? Number(process.env.PORT) : 9000;
// const ENGINE_CMD = process.env.ENGINE_CMD || 'stockfish';
// const DEFAULT_DEPTH = process.env.DEFAULT_DEPTH ? Number(process.env.DEFAULT_DEPTH) : 14;
// const DEFAULT_THREADS = process.env.THREADS ? Number(process.env.THREADS) : 2;
// const MAX_DEPTH = 40;

// function lineSplitStream(stream, onLine) {
//   let buf = '';
//   stream.setEncoding('utf8');
//   stream.on('data', (chunk) => {
//     buf += chunk;
//     let idx;
//     while ((idx = buf.indexOf('\n')) >= 0) {
//       const line = buf.slice(0, idx).replace(/\r$/, '');
//       buf = buf.slice(idx + 1);
//       onLine(line);
//     }
//   });
// }

// class StockfishEngine {
//   constructor(cmd) {
//     this.cmd = cmd;
//     this.proc = null;
//     this.ready = false;
//     this.busy = false;
//     this.currentJob = null;
//     this.queue = [];
//     this.lastSeenDepth = 0;
//     this._start();
//   }

//   _start() {
//     this.proc = spawn(this.cmd, [], { stdio: ['pipe', 'pipe', 'pipe'] });
//     this.proc.on('error', (e) => {
//       console.error('Engine error:', e);
//     });
//     this.proc.on('exit', (code, signal) => {
//       console.error('Engine exited:', code, signal);
//       this.ready = false;
//       // Try to respawn engine after a short delay
//       setTimeout(() => this._start(), 500);
//     });

//     lineSplitStream(this.proc.stdout, (line) => this._onLine(line));
//     lineSplitStream(this.proc.stderr, (line) => console.error('[engine-stderr]', line));

//     this._send('uci');
//   }

//   _send(cmd) {
//     if (!this.proc) return;
//     // console.log('>engine', cmd);
//     this.proc.stdin.write(cmd + '\n');
//   }

//   _onLine(line) {
//     // console.log('<engine', line);
//     if (line === 'uciok') {
//       // Set default options
//       this._send(`setoption name Threads value ${DEFAULT_THREADS}`);
//       this._send('isready');
//       return;
//     }
//     if (line === 'readyok') {
//       this.ready = true;
//       this._drain();
//       return;
//     }

//     // Route info/bestmove to current job
//     const job = this.currentJob;
//     if (!job) return;

//     if (line.startsWith('info ')) {
//       const depthMatch = /\bdepth\s+(\d+)/.exec(line);
//       const scoreMatch = /\bscore\s+(cp|mate)\s+(-?\d+)/.exec(line);
//       if (depthMatch) this.lastSeenDepth = Number(depthMatch[1]);
//       if (scoreMatch) {
//         const type = scoreMatch[1];
//         const value = parseInt(scoreMatch[2], 10);
//         job.lastEval = { type, value, depth: this.lastSeenDepth };
//       }
//     }
//     if (line.startsWith('bestmove')) {
//       const ev = job.lastEval || null;
//       const resolve = job.resolve;
//       this.currentJob = null;
//       this.busy = false;
//       resolve(ev);
//       this._drain();
//     }
//   }

//   async evaluate({ fen, depth, movetime, threads, timeoutMs }) {
//     return new Promise((resolve, reject) => {
//       const job = {
//         fen,
//         depth,
//         movetime,
//         threads,
//         resolve,
//         reject,
//         lastEval: null,
//         timer: null,
//       };
//       const ttl = Math.max(1000, Math.min(20000, Number(timeoutMs || 7000)));
//       job.timer = setTimeout(() => {
//         if (this.currentJob === job) {
//           try { this._send('stop'); } catch {}
//           this.currentJob = null;
//           this.busy = false;
//           reject(new Error('timeout'));
//           this._drain();
//         } else {
//           // If still queued, remove it
//           const i = this.queue.indexOf(job);
//           if (i >= 0) this.queue.splice(i, 1);
//           reject(new Error('timeout'));
//         }
//       }, ttl);
//       this.queue.push(job);
//       this._drain();
//     });
//   }

//   _drain() {
//     if (this.busy) return;
//     if (!this.ready) return;
//     const job = this.queue.shift();
//     if (!job) return;
//     this.busy = true;
//     this.currentJob = job;
//     this.lastSeenDepth = 0;

//     // Prepare position and options
//     if (job.threads && Number.isFinite(job.threads)) {
//       const t = Math.max(1, Math.min(16, Number(job.threads)));
//       this._send(`setoption name Threads value ${t}`);
//     }
//     this._send('ucinewgame');
//     this._send(`position fen ${job.fen}`);

//     // Launch search
//     if (job.depth && Number.isFinite(job.depth)) {
//       const d = Math.max(1, Math.min(MAX_DEPTH, Number(job.depth)));
//       this._send(`go depth ${d}`);
//     } else if (job.movetime && Number.isFinite(job.movetime)) {
//       const mt = Math.max(100, Math.min(30000, Number(job.movetime)));
//       this._send(`go movetime ${mt}`);
//     } else {
//       this._send(`go depth ${DEFAULT_DEPTH}`);
//     }
//   }
// }

// const app = express();
// app.disable('x-powered-by');
// app.use((req, res, next) => {
//   res.setHeader('Access-Control-Allow-Origin', '*');
//   next();
// });

// const engine = new StockfishEngine(ENGINE_CMD);

// app.get('/health', (req, res) => {
//   res.json({ status: 'ok' });
// });

// app.get('/eval', async (req, res) => {
//   const fen = String(req.query.fen || '').trim();
//   if (!fen) return res.status(400).json({ error: 'Missing fen' });
//   const depth = req.query.depth ? Number(req.query.depth) : undefined;
//   const movetime = req.query.movetime ? Number(req.query.movetime) : undefined;
//   const threads = req.query.threads ? Number(req.query.threads) : undefined;
//   const timeoutMs = req.query.timeout ? Number(req.query.timeout) : undefined;

//   try {
//     const result = await engine.evaluate({ fen, depth, movetime, threads, timeoutMs });
//     if (!result) return res.json({});
//     if (result.type === 'cp') return res.json({ type: 'cp', value: result.value, depth: result.depth });
//     if (result.type === 'mate') return res.json({ type: 'mate', value: result.value, depth: result.depth });
//     return res.json({});
//   } catch (e) {
//     console.error('eval error', e);
//     return res.status(504).json({ error: 'Engine timeout' });
//   }
// });

// app.listen(PORT, () => {
//   console.log(`Stockfish HTTP listening on http://0.0.0.0:${PORT}`);
// });
