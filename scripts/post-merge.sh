#!/bin/bash
set -e
npm install
npx drizzle-kit push --force

echo "--- Running typecheck ---"
npm run check

echo "--- Running tests ---"
npm test
