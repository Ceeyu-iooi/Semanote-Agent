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
reuse_uie=false
min_disk=4194304
if [[ -f deploy/compose.uie.yaml ]]; then
  uie=true
  compose+=(-f deploy/compose.uie.yaml)
  # The previous run built and verified these exact bits before its live probe
  # failed. Reuse only if both source tree and locally tagged image agree.
  reuse_sha=2f27d98ca075c633ed1c5893f4f79fad22fc5e53
  reuse_id="$(docker image inspect "semanote-uie:$reuse_sha" --format '{{.Id}}' 2>/dev/null || true)"
  if [[ "$(git rev-parse "$revision:tools/uie")" == "$(git rev-parse "$reuse_sha:tools/uie")" &&
        "$reuse_id" == sha256:d1516788eba44a0e9575dc019e7221ead63d6cdb89519b57dcbdfe6e82c41b08 ]]; then
    reuse_uie=true
    min_disk=2097152
  fi
  # Fail before touching the running deployment if the optional worker is too large.
  free_kib="$(awk '/^MemAvailable:/ {print $2; exit}' /proc/meminfo)"
  docker_dir="$(docker info --format '{{.DockerRootDir}}')"
  disk_kib="$(df -Pk "$docker_dir" | awk 'NR==2 {print $4}')"
  if [[ "$(uname -m)" != x86_64 || ! "$free_kib" =~ ^[0-9]+$ || ! "$disk_kib" =~ ^[0-9]+$ ]] ||
     (( free_kib < 1048576 || disk_kib < min_disk )); then
    echo 'UIE preflight needs x86-64, 1 GiB available RAM and sufficient Docker disk; current release left unchanged'
    exit 5
  fi
  echo 'UIE production preflight passed'
fi
"${compose[@]}" config --quiet
"${compose[@]}" build web
if "$uie"; then
  if "$reuse_uie"; then
    docker tag "semanote-uie:$reuse_sha" "semanote-uie:$revision"
    echo 'Reused verified UIE image from the previous build'
  else
    "${compose[@]}" build uie
  fi
fi

report_uie() {
  local container="$1"
  docker inspect "$container" --format 'UIE container: status={{.State.Status}} exit={{.State.ExitCode}} oom={{.State.OOMKilled}} restarts={{.RestartCount}}' || true
  # Emit only startup categories and state, not paths, environment, or arbitrary logs.
  docker logs --tail 50 "$container" 2>&1 | awk '
    /^UIE Mini loopback worker ready$/ {print; next}
    /Read-only file system/ {print "UIE startup: read-only filesystem"}
    /Permission denied/ {print "UIE startup: permission denied"}
    /cannot open shared object file/ {print "UIE startup: shared library missing"}
    /No space left on device/ {print "UIE startup: disk or tmpfs full"}
    /^([[:alnum:]_.]+Error|[[:alnum:]_.]+Exception):/ {split($0,a,":"); print "UIE startup exception: " a[1]}
  ' || true
}

preflight_uie_runtime() {
  local smoke_worker="" smoke_probe="semanote-uie-probe-${revision:0:12}" result=1
  # There are no app env variables, ingress ports, volumes, or production data.
  # Capture the container ID we own; never remove an unverified name.
  if ! smoke_worker="$(docker run -d --network none --read-only --init       --cpus 1.25 --memory 1152m --memory-swap 1152m --tmpfs /tmp:rw,size=100m,mode=1777       --cap-drop ALL --security-opt no-new-privileges "semanote-uie:$revision")"; then
    echo 'UIE isolated worker could not start; current release left unchanged'
    return 1
  fi
  if timeout 165 docker run --rm --name "$smoke_probe" --label "semanote.uie-probe=$revision"       --network "container:$smoke_worker" --read-only --cap-drop ALL --security-opt no-new-privileges       --env SEMANOTE_UIE_HINTS=1 --entrypoint node "semanote:$revision" /app/agent/verifyUieWorker.mjs --wait; then
    result=0
  fi
  report_uie "$smoke_worker"
  if [[ "$(docker inspect "$smoke_probe" --format '{{index .Config.Labels "semanote.uie-probe"}}' 2>/dev/null || true)" == "$revision" ]]; then
    docker rm -f "$smoke_probe" >/dev/null || true
  fi
  docker rm -f "$smoke_worker" >/dev/null || return 1
  if ((result)); then
    echo 'UIE isolated probe failed before Web cutover; current release left unchanged'
    return 1
  fi
  echo 'UIE isolated preflight passed before Web cutover'
}
if "$uie"; then preflight_uie_runtime; fi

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
    if timeout 165 "${compose[@]}" exec -T web node /app/agent/verifyUieWorker.mjs --wait &&
       [[ "$(docker inspect semanote-uie-1 --format '{{.State.OOMKilled}} {{.RestartCount}}')" == 'false 0' ]]; then
      echo "UIE Mini ready on private loopback for $revision"
      echo "Deployed $revision"
      exit 0
    fi
  fi
  report_uie semanote-uie-1
  echo 'UIE did not pass the production probe; restoring the previous web image'
  restore_web || true
  exit 1
fi
echo "Deployed $revision"
