#!/usr/bin/env bash
# Run from a dedicated checkout. Persistent data and credentials live outside release files.
set -euo pipefail
cd /opt/semanote/source
exec 9>/opt/semanote/deploy.lock
flock -n 9 || { echo 'Another deployment is running'; exit 1; }
revision="${1:?Expected develop commit SHA}"
[[ "$revision" =~ ^[a-f0-9]{40}$ ]] || exit 2
timeout 120 git fetch origin develop
git merge-base --is-ancestor "$revision" origin/develop
[[ -z "$(git status --porcelain)" ]] || { echo 'Deployment checkout is dirty'; exit 3; }
git checkout --detach "$revision"
if [[ ! -d /opt/semanote/runtime ]]; then install -d -o 10001 -g 10001 -m 700 /opt/semanote/runtime; fi
[[ "$(stat -c %u /opt/semanote/runtime)" == 10001 ]] || { echo 'Runtime directory ownership needs inspection'; exit 4; }
compose=(docker compose --env-file /opt/semanote/environment -f deploy/compose.yaml)
previous="$(docker inspect semanote-web-1 --format '{{.Config.Image}}' 2>/dev/null || true)"
export SEMANOTE_IMAGE_TAG="$revision"
"${compose[@]}" build web
# Back up before additive schema initialization; a code rollback never drops tables.
mkdir -p /opt/semanote/backups
if "${compose[@]}" ps --status running database --quiet | grep -q .; then
  "${compose[@]}" exec -T database sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" mysqldump -u"$MYSQL_USER" --single-transaction --no-tablespaces "$MYSQL_DATABASE"' | gzip > "/opt/semanote/backups/before-$revision.sql.gz"
fi
"${compose[@]}" up -d --no-build
for attempt in {1..60}; do
  if curl --fail --silent http://127.0.0.1:8090/api/v1/health >/dev/null; then echo "Deployed $revision"; exit 0; fi
  sleep 2
done
if [[ "$previous" == semanote:* ]]; then
  export SEMANOTE_IMAGE_TAG="${previous#semanote:}"
  "${compose[@]}" up -d --no-build web
fi
echo 'Health check failed; restored previous application image when available'
exit 1
