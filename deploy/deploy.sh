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
# The deployment gateway starts this file from the previous checkout. Once
# checkout succeeds, use the release logic belonging to the exact requested SHA.
# The inherited descriptor keeps the same deployment lock across exec.
exec bash deploy/release.sh "$revision"
