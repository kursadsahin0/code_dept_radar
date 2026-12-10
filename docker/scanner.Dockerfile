# Analysis sandbox image (SANDBOX_MODE=container). It holds one self-contained bundle and a Node.js
# runtime, nothing else: no application code, no node_modules, no secrets, no shell tools needed.
#
#   cd apps/web && npm run sandbox:image          # builds the bundle, then this image
#
# The worker starts a container per analysis with --network none, a read-only root file system,
# no capabilities, the non-root user below and only the archive folder mounted (see runner.ts).
FROM node:24-alpine

RUN addgroup -S -g 10001 cdr && adduser -S -D -u 10001 -G cdr cdr

COPY dist/sandbox/analysis-child.mjs /app/analysis-child.mjs

USER 10001:10001
WORKDIR /app
ENTRYPOINT []
