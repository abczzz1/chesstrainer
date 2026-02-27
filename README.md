# ChessTrainer

App web para entrenar aperturas de ajedrez con libros PGN, apoyo opcional de Lichess Explorer y evaluacion de Stockfish via wrapper HTTP.

## Estado de arquitectura

Flujo activo:

`frontend (React + Vite) -> wrapper HTTP Stockfish (http://localhost:9000)`

El backend Node historico esta deprecado y archivado en `backend/legacy/`.

## Quick start (desarrollo)

Prerequisitos:
- Node.js 18+
- npm 10+
- Docker Desktop (para levantar el servicio `engine`)

Desde la carpeta `frontend`:

```bash
npm install
npm run dev
```

Notas:
- `npm run dev` ejecuta `predev`, que levanta `engine` automaticamente con Docker Compose.
- URL local esperada de Vite: se muestra en consola al arrancar (normalmente `http://localhost:5173`).

## Comandos utiles (desde `frontend`)

```bash
npm run engine:up
npm run engine:down
npm run lint
npm run test
npm run build
npm run preview
```

## Variables de entorno

En produccion, define `VITE_STOCKFISH_URL` para apuntar al wrapper:

```env
VITE_STOCKFISH_URL=http://localhost:9000
```

En desarrollo, el cliente usa `'/engine'` y Vite hace proxy a `http://localhost:9000`.

## Documentacion

- Guia completa de ejecucion/test/arquitectura: `docs/run-test-architecture.md`
- QA manual y regresion: `docs/qa-regression-checklist.md`
- Plan Dia 10 hardening/release: `docs/day10-hardening-release-plan.md`
- Release notes de cierre Dia 10: `docs/release-notes-day10.md`
- Plantilla de release notes: `docs/release-notes-template.md`
- Historial de cambios: `CHANGELOG.md`
