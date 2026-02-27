const msg = [
  'Deprecated: backend Node HTTP server is no longer part of the active architecture.',
  'Active flow: frontend -> Stockfish HTTP wrapper (wrapper-only).',
  'See backend/InstruccionesDocker.md for the current setup.',
  'Legacy archived files: backend/legacy/server.node-legacy.js and backend/legacy/Dockerfile.node-legacy.',
].join('\n');

console.error(msg);
process.exit(1);
