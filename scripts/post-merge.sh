#!/bin/bash
set -e
npm install
npx drizzle-kit push --force

echo "--- Running typecheck ---"
npm run check

echo "--- Running fast tests (unit + contracts) ---"
npx vitest run --config vitest.config.ts
