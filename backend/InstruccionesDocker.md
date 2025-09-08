La primera vez hay que crear la imagen. Esto se hace ejecutando en este directorio: 

docker build -t stockfish:latest .

## Arranque rápido

El contenedor lo tengo que ejecutar con el siguiente comando: (esto expone el puerto 9000 para que lo pueda usar en el frontend)

```powershell
docker run --rm -d --name stockfish-http -p 9000:9000 stockfish:latest
```

Comprobar que está corriendo:

```powershell
docker ps --filter name=stockfish-http

# Wrapper HTTP de Stockfish (sin backend Node)

El frontend consumirá directamente el wrapper en `http://localhost:9000`.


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

- Desarrollo: Vite ya proxya `"/engine" -> http://localhost:9000` (ver `frontend/vite.config.ts`).
- Producción: define `frontend/.env.production` con:

```env
VITE_STOCKFISH_URL=http://localhost:9000
```

Si el frontend y el wrapper viven en orígenes distintos, asegúrate de que el wrapper permita CORS.

## Parar / limpiar

```powershell
docker stop stockfish-http
```

> Nota: al usar `--rm`, el contenedor se eliminará automáticamente al parar.

## (Opcional) Construir la imagen local

Solo si quieres construir tu propia imagen del wrapper desde este repo. Si no la necesitas, puedes saltarte este paso.

```powershell
docker build -t stockfish:latest .
```

Si el `Dockerfile` espera archivos de un servidor Node (p. ej., `server.js`) y no los usas, no reconstruyas esa imagen.
