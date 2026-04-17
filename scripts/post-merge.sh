#!/bin/bash
set -e
npm install
npx drizzle-kit push --force

echo "--- Running typecheck ---"
npm run check

echo "--- Running fast tests (canonical + unit + server) ---"
npx vitest run \
  tests/delivery-gate.test.ts \
  tests/ades-gate.test.ts \
  server/__tests__/
