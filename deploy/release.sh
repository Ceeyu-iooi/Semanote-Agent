#!/usr/bin/env bash
# Executed by deploy.sh after checking out the requested revision and locking.
set -euo pipefail
revision="${1:?Expected checked-out revision}"
[[ "$revision" =~ ^[a-f0-9]{40}$ && "$(git rev-parse HEAD)" == "$revision" ]] || exit 2
[[ "$PWD" == /opt/semanote/source ]] || exit 2
if [[ ! -d /opt/semanote/runtime ]]; then install -d -o 10001 -g 10001 -m 700 /opt/semanote/runtime; fi
[[ "$(stat -c %u /opt/semanote/runtime)" == 10001 ]] || { echo 'Runtime directory ownership needs inspection'; exit 4; }
base=(docker compose --env-file /opt/semanote/environment -f deploy/compose.yaml)
compose=("${base[@]}")
previous="$(docker inspect semanote-web-1 --format '{{.Config.Image}}' 2>/dev/null || true)"
export SEMANOTE_IMAGE_TAG="$revision"
uie=false
if [[ -f deploy/compose.uie.yaml ]]; then
  uie=true
  compose+=(-f deploy/compose.uie.yaml)
  # Fail before touching the running deployment if the optional worker is too large.
  free_kib="$(awk '/^MemAvailable:/ {print $2; exit}' /proc/meminfo)"
  docker_dir="$(docker info --format '{{.DockerRootDir}}')"
  disk_kib="$(df -Pk "$docker_dir" | awk 'NR==2 {print $4}')"
  if [[ "$(uname -m)" != x86_64 || ! "$free_kib" =~ ^[0-9]+$ || ! "$disk_kib" =~ ^[0-9]+$ ]] ||
     (( free_kib < 1048576 || disk_kib < 4194304 )); then
    echo 'UIE preflight needs x86-64, 1 GiB available RAM and 4 GiB Docker disk; current release left unchanged'
    exit 5
  fi
  echo 'UIE production preflight passed'
fi
"${compose[@]}" config --quiet
"${compose[@]}" build web
if "$uie"; then "${compose[@]}" build uie; fi

# Back up before additive schema initialization; a code rollback never drops tables.
mkdir -p /opt/semanote/backups
if "${compose[@]}" ps --status running database --quiet | grep -q .; then
  "${compose[@]}" exec -T database sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" mysqldump -u"$MYSQL_USER" --single-transaction --no-tablespaces "$MYSQL_DATABASE"' | gzip > "/opt/semanote/backups/before-$revision.sql.gz"
fi

stop_uie() {
  local owner
  owner="$(docker inspect semanote-uie-1 --format '{{index .Config.Labels "com.docker.compose.project"}} {{index .Config.Labels "com.docker.compose.service"}}' 2>/dev/null || true)"
  if [[ "$owner" == "semanote uie" ]]; then docker stop --time 5 semanote-uie-1 >/dev/null; fi
}
ready_web() {
  local attempt
  for attempt in {1..60}; do
    if curl --max-time 3 --fail --silent http://127.0.0.1:8090/api/v1/health >/dev/null; then return 0; fi
    sleep 2
  done
  return 1
}
restore_web() {
  stop_uie || true
  if [[ "$previous" == semanote:* ]]; then
    export SEMANOTE_IMAGE_TAG="${previous#semanote:}"
    if "${base[@]}" up -d --no-build web && ready_web; then
      echo 'Restored previous web image without optional UIE; health is ready'
      return 0
    fi
  fi
  echo 'Previous web image recovery could not be verified'
  return 1
}

stop_uie
if ! "${compose[@]}" up -d --no-build database web || ! ready_web; then
  restore_web || true
  exit 1
fi
if "$uie"; then
  if "${compose[@]}" up -d --no-build --no-deps --force-recreate uie; then
    for attempt in {1..24}; do
      if timeout 8 "${compose[@]}" exec -T web node /app/agent/verifyUieWorker.mjs; then
        if [[ "$(docker inspect semanote-uie-1 --format '{{.State.OOMKilled}} {{.RestartCount}}')" == 'false 0' ]]; then
          echo "UIE Mini ready on private loopback for $revision"
          echo "Deployed $revision"
          exit 0
        fi
      fi
      sleep 2
    done
  fi
  echo 'UIE did not pass the production probe; restoring the previous web image'
  restore_web || true
  exit 1
fi
echo "Deployed $revision"
