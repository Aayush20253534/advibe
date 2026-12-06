# Standalone background worker. Do not deploy this image as the API web service.
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates clamav ffmpeg openssl && \
    rm -rf /var/lib/apt/lists/*
WORKDIR /srv/creative
COPY package*.json ./
COPY prisma/schema.prisma ./prisma/schema.prisma
RUN npm ci --no-audit --no-fund && npm exec -- prisma generate && \
    install -d -o node -g node /var/lib/creative-signatures
COPY tsconfig.json ./
COPY scripts/process-creatives.ts ./scripts/process-creatives.ts
COPY src ./src
COPY ops/creative-worker/run.sh ./run.sh
USER node
ENTRYPOINT ["/bin/sh","/srv/creative/run.sh"]
