#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
# Run only in a clean test checkout, with no Next.js environment files.
for file in .env .env.production .env.local .env.production.local; do
  if test -f "$file"; then echo "Refusing to use $file"; exit 1; fi
done
node tests/observatorio/fixture.mjs &
db=$!
env -i PATH="$PATH" HOME="$HOME" AUTH_SECRET="$(openssl rand -hex 32)" \
  AUTH_URL=http://127.0.0.1:3219 SYNTHIA_OWNER_EMAIL=owner@example.test \
  SYNTHIA_PASSCODE=local-test-only SUPABASE_URL=http://127.0.0.1:3220 \
  SUPABASE_SERVICE_ROLE_KEY=local-fixture LITELLM_BASE_URL=http://127.0.0.1:3220 \
  LITELLM_MASTER_KEY=local-fixture ../../node_modules/.bin/next start -H 127.0.0.1 -p 3219 &
app=$!
trap 'kill "$app" "$db" 2>/dev/null || true' EXIT
sleep 4
kill -0 "$app" "$db"
python tests/observatorio/flow.py
