#!/usr/bin/env bash
# Turns on the operator API for one operator key. Run on the host, in /opt/knowledge-studio:
#   ./operator-role.sh <sha256 of the operator's key>
# then ./deploy.sh <the tag that is running>, so the migrate job gives the role its rights
# (packages/database/operator-access.sql) and ks-web reads its new settings.
#
# It creates the database role hks_operator, or gives it a new password when it exists, and writes
# operator.env (mode 600), which only ks-web reads. The password is generated here and never printed.
# To turn the API off again: remove operator.env and run ./deploy.sh <tag>. The role can stay; with no
# operator.env nothing knows its password.
set -euo pipefail
cd "$(dirname "$0")"

HASH="${1:-}"
[[ "$HASH" =~ ^[0-9a-f]{64}$ ]] || {
  echo "usage: ./operator-role.sh <sha256 of the operator's key, 64 lowercase hex characters>" >&2
  echo "Give the hash, not the key: the key belongs on the operator's side only." >&2
  exit 1
}
PASSWORD="$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')"
[ "${#PASSWORD}" -eq 64 ] || { echo "no random password could be made" >&2; exit 1; }

# The password goes through standard input, so it is in no process list.
docker compose -f docker-compose.prod.yml --env-file .env exec -T ks-postgres psql -q -v ON_ERROR_STOP=1 -U postgres -d hks <<SQL
DO \$\$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'hks_operator') THEN CREATE ROLE hks_operator; END IF;
END \$\$;
ALTER ROLE hks_operator LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD '${PASSWORD}';
SQL

umask 077
printf 'OPERATOR_KEY_SHA256=%s\nOPERATOR_DATABASE_URL=postgres://hks_operator:%s@ks-postgres:5432/hks\n' "$HASH" "$PASSWORD" >operator.env.new
mv operator.env.new operator.env
echo "operator.env written. Next: ./deploy.sh <the tag that is running>"
