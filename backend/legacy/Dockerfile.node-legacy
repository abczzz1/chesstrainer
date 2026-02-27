# Build a small Node + Stockfish HTTP server
FROM node:20-bookworm-slim

# Install Stockfish engine
RUN apt-get update \
    && apt-get install -y --no-install-recommends stockfish ca-certificates \
    && rm -rf /var/lib/apt/lists/*
# Ensure stockfish is in PATH for the Node server (Debian installs it in /usr/games)
ENV PATH="/usr/games:${PATH}"

WORKDIR /app

# Copy only package manifest first, then install deps
COPY package.json ./
RUN npm install --only=production

# Copy server code
COPY server.js ./

ENV NODE_ENV=production \
    PORT=9000 \
    DEFAULT_DEPTH=14 \
    THREADS=2 \
    ENGINE_CMD=stockfish

EXPOSE 9000

CMD ["node", "server.js"]
