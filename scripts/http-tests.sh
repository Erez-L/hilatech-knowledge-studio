#!/usr/bin/env bash
# Runs the HTTP test suite against a real server: Next.js (production build),
# the ingestion worker, PostgreSQL + pgvector and Redis. The AI providers are
# the deterministic TEST DOUBLES (APP_ENV=test), so this proves authentication,
# authorization, the API and the pipeline plumbing — not answer quality.
#
#   bash scripts/dev-services.sh start && bash scripts/http-tests.sh [--no-build]
set -euo pipefail
cd "$(dirname "$0")/.."
PORT="${HTTP_TEST_PORT:-3200}"
WORK="$(mktemp -d /tmp/hks-http-XXXXXX)"

export APP_ENV=test
export APP_BASE_URL="http://localhost:$PORT"
export DATABASE_URL="${TEST_DATABASE_URL:-postgres://hks_app:hks_app_dev@localhost:5432/hks_test}"
export DATABASE_MIGRATION_URL="${TEST_DATABASE_MIGRATION_URL:-postgres://hks_owner:hks_owner_dev@localhost:5432/hks_test}"
export OPERATOR_DATABASE_URL="${TEST_OPERATOR_DATABASE_URL:-postgres://hks_operator:hks_operator_dev@localhost:5432/hks_test}"
export HTTP_TEST_OPERATOR_KEY="http-test-operator-key-not-used-anywhere-else"
OPERATOR_KEY_SHA256="$(printf %s "$HTTP_TEST_OPERATOR_KEY" | sha256sum | cut -d' ' -f1)"
export OPERATOR_KEY_SHA256
export REDIS_URL="${TEST_REDIS_URL:-redis://localhost:6380/2}"
export AUTH_SECRET="http-test-secret-not-used-anywhere-else-0123456789"
export MAIL_TRANSPORT=file MAIL_OUTBOX_FILE="$WORK/outbox.jsonl"
export STORAGE_DRIVER=local STORAGE_LOCAL_DIR="$WORK/storage"
export LLM_PROVIDER=deterministic EMBEDDINGS_PROVIDER=deterministic
export RAG_MIN_SIMILARITY=0.05 RAG_EVIDENCE_MIN_SIMILARITY=0.12
export CHUNK_TARGET_CHARS=500 CHUNK_MAX_CHARS=800 CHUNK_OVERLAP_CHARS=100
export UPLOAD_MAX_BYTES=$((2 * 1024 * 1024))
export LIMIT_QUESTIONS_PER_MINUTE="${LIMIT_QUESTIONS_PER_MINUTE:-8}" LIMIT_AUTH_ATTEMPTS_PER_MINUTE="${LIMIT_AUTH_ATTEMPTS_PER_MINUTE:-8}" LIMIT_UPLOADS_PER_MINUTE=30
export DEMO_ENABLED=true LIMIT_DEMO_QUESTIONS_PER_SESSION="${LIMIT_DEMO_QUESTIONS_PER_SESSION:-3}" LIMIT_DEMO_QUESTIONS_PER_MINUTE="${LIMIT_DEMO_QUESTIONS_PER_MINUTE:-6}" LIMIT_DEMO_QUESTIONS_PER_DAY="${LIMIT_DEMO_QUESTIONS_PER_DAY:-14}"
export TRUSTED_PROXY_HOPS=1 LEADS_STORE=postgres LOG_LEVEL="${LOG_LEVEL:-warn}"
export HTTP_TEST_WORK="$WORK"

stop_processes() {
  # pnpm starts node as a child; killing the pnpm wrapper alone leaves it running.
  pkill -f "next start --port $PORT" 2>/dev/null || true
  pkill -f "next start --port $((PORT + 1))" 2>/dev/null || true
  pkill -f "apps/worker/node_modules/.*tsx.*src/main.ts" 2>/dev/null || true
  pkill -f "tsx src/main.ts" 2>/dev/null || true
  pkill -f "tsx/dist/.*src/main.ts" 2>/dev/null || true
  for pid in $(pgrep -f "next-server" 2>/dev/null); do
    grep -qzxE "PORT=($PORT|$((PORT + 1)))" "/proc/$pid/environ" 2>/dev/null && kill "$pid" 2>/dev/null || true
  done
}
cleanup() {
  [ -n "${WEB_PID:-}" ] && kill "$WEB_PID" 2>/dev/null || true
  [ -n "${LEGAL_PID:-}" ] && kill "$LEGAL_PID" 2>/dev/null || true
  [ -n "${WORKER_PID:-}" ] && kill "$WORKER_PID" 2>/dev/null || true
  stop_processes
  wait 2>/dev/null || true
  [ "${KEEP_WORK:-}" = 1 ] || rm -rf "$WORK"
}
trap cleanup EXIT

stop_processes # leftovers from an interrupted run would steal queue jobs
redis-cli -u "$REDIS_URL" flushdb >/dev/null
pnpm exec tsx scripts/reset-test-database.mts
pnpm exec tsx scripts/seed-demo.mts | tail -1 # the public demo tenant: twelve fictional documents, test-double embeddings
[ "${1:-}" = "--no-build" ] || pnpm --filter @hilatech-ks/web build >/dev/null

PORT="$PORT" pnpm --filter @hilatech-ks/web exec next start --port "$PORT" >"$WORK/web.log" 2>&1 &
WEB_PID=$!
pnpm --filter @hilatech-ks/worker start >"$WORK/worker.log" 2>&1 &
WORKER_PID=$!

# A second web server on the same database, with the terms and the privacy policy switched on
# (apps/web/test/http/legal.test.ts). The first one runs as every deployment does by default: without them.
LEGAL_PORT=$((PORT + 1))
export HTTP_TEST_LEGAL_URL="http://localhost:$LEGAL_PORT"
mkdir -p "$WORK/legal"
printf '# תנאי שימוש\n\n## 1. השירות\n\nטקסט **לבדיקה** בלבד.\n' >"$WORK/legal/terms.md"
printf '# מדיניות פרטיות\n\n## 1. המידע\n\n| המידע | כמה זמן |\n| --- | --- |\n| בדיקה | 30 יום |\n' >"$WORK/legal/privacy.md"
APP_BASE_URL="$HTTP_TEST_LEGAL_URL" LEGAL_PAGES=true RETENTION_ENABLED=true LEGAL_DIR="$WORK/legal" LEGAL_VERSION=test-1 PORT="$LEGAL_PORT" \
  pnpm --filter @hilatech-ks/web exec next start --port "$LEGAL_PORT" >"$WORK/web-legal.log" 2>&1 &
LEGAL_PID=$!
for port in "$PORT" "$LEGAL_PORT"; do
  for _ in $(seq 1 60); do curl -sf -o /dev/null "http://localhost:$port/en" && break; sleep 0.5; done
done

set +e
# RUN replaces the default runner (used by scripts/ui-checks.sh for the browser checks).
${RUN:-pnpm exec vitest run --config vitest.http.config.mts}
STATUS=$?
set -e
if [ $STATUS -ne 0 ]; then echo "--- web log (tail)"; tail -30 "$WORK/web.log"; tail -30 "$WORK/web-legal.log"; echo "--- worker log (tail)"; tail -15 "$WORK/worker.log"; fi
exit $STATUS
