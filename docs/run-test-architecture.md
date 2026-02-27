# Run, Test y Arquitectura

## 1) Como correr la app

### Desarrollo (recomendado)

Trabajando en la carpeta `frontend`:

```bash
npm install
npm run dev
```

Que ocurre al arrancar:
1. `predev` ejecuta `npm run engine:up`
2. Docker Compose levanta el servicio `engine` en `localhost:9000`
3. Vite levanta el frontend
4. El frontend consume Stockfish por proxy `/engine` (configurado en `frontend/vite.config.ts`)

### Control manual del engine

Desde `frontend`:

```bash
npm run engine:up
npm run engine:down
```

## 2) Como correr en modo build

Desde `frontend`:

```bash
npm run build
npm run preview
```

Para produccion, usar variable de entorno:

```env
VITE_STOCKFISH_URL=http://localhost:9000
```

## 3) Como testear

Desde `frontend`:

```bash
npm run lint
npm run test
```

Cobertura actual de tests unitarios:
- `src/lib/pgnImport.test.ts`: parsing de PGN
- `src/lib/pgnExport.test.ts`: exportacion a PGN
- `src/lib/lichessExplorer.test.ts`: integracion y merge de datos del Explorer

Adicionalmente, ejecutar QA manual con:
- `docs/qa-regression-checklist.md`

## 4) Arquitectura (alto nivel)

## 4.1 Frontend

Estructura principal:
- `src/pages/`
  - `TrainerPage.tsx`: flujo principal de entrenamiento
  - `StudiesPage.tsx`: gestion de estudios (crear/importar/exportar/borrar)
- `src/components/`
  - `ChessBoard.tsx`: tablero, controles de entrenamiento y acciones de usuario
  - `BookSelector.tsx`: selector accesible de estudio
  - `Modal.tsx`: modal compartido con foco controlado
- `src/hooks/`
  - `useTrainerGame.ts`: estado base de partida y movimientos
  - `useMassMode.ts`: logica de modo masa/explorer
  - `useEngineEval.ts`: evaluacion con Stockfish
  - `useBooks.ts` y `useSelectedBook.ts`: carga y seleccion persistida de estudios
- `src/lib/`
  - `db.ts`: persistencia local con Dexie
  - `pgnImport.ts` / `pgnExport.ts`: IO de estudios en PGN
  - `stockfishClient.ts`: cliente HTTP de engine
  - `lichessExplorer.ts`: consumo de Explorer para enriquecer estudios

## 4.2 Flujo de datos

Entrenamiento:
1. `TrainerPage` obtiene libros (`useBooks`) y seleccion (`useSelectedBook`)
2. `ChessBoard` usa hooks de juego/evaluacion
3. Movimientos se validan contra libro y estado de `chess.js`
4. Evaluacion opcional llega desde `stockfishClient` -> wrapper HTTP

Estudios:
1. `StudiesPage` abre modales controlados para crear/importar/borrar
2. Importacion PGN parsea con `pgnImport` (y opcionalmente enriquece con `lichessExplorer`)
3. Datos se guardan/leen desde Dexie (`db.ts`)
4. Exportacion genera PGN con `pgnExport`

## 4.3 Dependencias externas

- Wrapper HTTP Stockfish en `http://localhost:9000`
- API Lichess Explorer (`https://explorer.lichess.ovh`)

## 5) Notas operativas

- Si el engine no responde, revisar primero `docker ps` y healthcheck del servicio.
- En desarrollo, el proxy de Vite evita CORS usando la ruta `/engine`.
- Para release, adjuntar evidencias de `lint`, `test` y checklist QA manual completado.
