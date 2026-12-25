#!/usr/bin/env bash
set -euo pipefail

# Scans only the pushed/PR commit range with Gitleaks so secrets added and removed
# within the same push/PR are still caught, falling back to --no-git when no valid
# ancestor SHA is available (e.g. workflow_dispatch, new branch or force-push).

WORKSPACE_DIR="${WORKSPACE_DIR:-$PWD}"
GITLEAKS_IMAGE="${GITLEAKS_IMAGE:-ghcr.io/gitleaks/gitleaks:v8.21.2@sha256:0e99e8821643ea5b235718642b93bb32486af9c8162c8b8731f7cbdc951a7f46}"
EVENT_NAME="${GITLEAKS_EVENT_NAME:-}"
BEFORE_SHA="${GITLEAKS_BEFORE:-}"
AFTER_SHA="${GITLEAKS_AFTER:-}"
NULL_SHA_REGEX='^0{40}$'
SHA_REGEX='^[0-9a-f]{40}$'

run_gitleaks() {
  docker run --rm -v "${WORKSPACE_DIR}:/repo:ro" \
    -e GIT_CONFIG_COUNT=1 \
    -e GIT_CONFIG_KEY_0=safe.directory \
    -e GIT_CONFIG_VALUE_0=/repo \
    "${GITLEAKS_IMAGE}" detect \
    --source=/repo "$@" --redact --verbose
}

is_valid_range_sha() {
  local sha="$1"
  [[ "${sha}" =~ ${SHA_REGEX} && ! "${sha}" =~ ${NULL_SHA_REGEX} ]]
}

if [[ ("${EVENT_NAME}" == "push" || "${EVENT_NAME}" == "pull_request") ]] &&
  is_valid_range_sha "${BEFORE_SHA}" &&
  is_valid_range_sha "${AFTER_SHA}"; then
  if ! git -C "${WORKSPACE_DIR}" cat-file -e "${BEFORE_SHA}^{commit}" 2>/dev/null; then
    echo "[gitleaks] Fetching deeper history to locate ${BEFORE_SHA}..."
    git -C "${WORKSPACE_DIR}" fetch --no-tags --deepen=200 origin 2>/dev/null || true
  fi
  if git -C "${WORKSPACE_DIR}" cat-file -e "${BEFORE_SHA}^{commit}" 2>/dev/null &&
    git -C "${WORKSPACE_DIR}" cat-file -e "${AFTER_SHA}^{commit}" 2>/dev/null; then
    COMMIT_COUNT="$(git -C "${WORKSPACE_DIR}" rev-list --count "${BEFORE_SHA}..${AFTER_SHA}" 2>/dev/null || echo '')"
    if [[ -n "${COMMIT_COUNT}" ]]; then
      echo "[gitleaks] Scanning commit range ${BEFORE_SHA}..${AFTER_SHA} (${COMMIT_COUNT} commit(s))."
      run_gitleaks --log-opts="${BEFORE_SHA}..${AFTER_SHA}"
      exit 0
    fi
  fi
  echo "[gitleaks] Range ${BEFORE_SHA}..${AFTER_SHA} unavailable in local history; falling back to --no-git."
else
  echo "[gitleaks] No commit range for event '${EVENT_NAME}'; scanning working tree (--no-git)."
fi

run_gitleaks --no-git
