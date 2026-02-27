# Backend (arquitectura real): wrapper-only

Este proyecto **ya no usa backend Node** para Stockfish.

Flujo activo:

`frontend -> wrapper HTTP de Stockfish (http://localhost:9000)`

## Estado del backend legado

- El backend Node antiguo quedó archivado en `backend/legacy/`:
  - `server.node-legacy.js`
  - `Dockerfile.node-legacy`
  - `package.node-legacy.json`
- `backend/server.js` y `backend/Dockerfile` actuales son solo marcadores deprecados para evitar uso accidental.

## Arranque del wrapper HTTP

Arranca **tu wrapper HTTP de Stockfish** en el puerto `9000`.

Ejemplo con Docker (reemplaza `<imagen-wrapper-http>` por la imagen que uses):

```powershell
docker run --rm -d --name stockfish-http -p 9000:9000 <imagen-wrapper-http>
```

Comprobar que está corriendo:

```powershell
docker ps --filter name=stockfish-http
```

## Verificación rápida del API

```powershell
# Salud
Invoke-RestMethod http://localhost:9000/health

# Evaluación: posición inicial a depth=12
Invoke-RestMethod "http://localhost:9000/eval?fen=rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR%20w%20KQkq%20-%200%201&depth=12"
```

Alternativa con curl:

```bash
curl http://localhost:9000/health
curl "http://localhost:9000/eval?fen=rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR%20w%20KQkq%20-%200%201&depth=12"
```

## Frontend

- Desarrollo: Vite proxya `"/engine" -> http://localhost:9000` (ver `frontend/vite.config.ts`).
- Producción: define `frontend/.env.production`:

```env
VITE_STOCKFISH_URL=http://localhost:9000
```

Si frontend y wrapper viven en orígenes distintos, el wrapper debe permitir CORS.

## Parar / limpiar

```powershell
docker stop stockfish-http
```

> Nota: con `--rm`, el contenedor se elimina automáticamente al parar.
