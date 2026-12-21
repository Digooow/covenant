#!/usr/bin/env bash
set -euo pipefail

RUNNER_USER="${RUNNER_USER:-${SUDO_USER:-$USER}}"

install_system() {
  local tmp_dir
  tmp_dir="$(mktemp -d)"
  trap 'rm -rf "$tmp_dir"' RETURN

  echo "== Pacotes básicos"
  apt-get update -y
  apt-get install -y git curl jq unzip zip ca-certificates gnupg build-essential libicu-dev libkrb5-3 zlib1g

  echo "== Node.js 22 (jobs que rodam node sem setup-node)"
  if ! node --version 2>/dev/null | grep -q '^v22\.'; then
    curl -fsSL --proto '=https' --tlsv1.2 -o "$tmp_dir/nodesource.sh" https://deb.nodesource.com/setup_22.x
    test -s "$tmp_dir/nodesource.sh"
    bash "$tmp_dir/nodesource.sh"
    apt-get install -y nodejs
  fi

  echo "== Docker"
  if docker info >/dev/null 2>&1; then
    echo "Docker já responde (Docker Desktop com integração WSL ou Docker Engine)."
  else
    apt-get install -y docker.io docker-buildx
    usermod -aG docker "$RUNNER_USER"
    if ! grep -q '^systemd=true' /etc/wsl.conf 2>/dev/null; then
      printf '[boot]\nsystemd=true\n' >>/etc/wsl.conf
      echo "systemd ligado no WSL: rode 'wsl --shutdown' no Windows antes de ligar o runner."
    fi
    systemctl enable docker 2>/dev/null || true
  fi

  echo "== Google Chrome (audit:ui e Playwright)"
  if ! command -v google-chrome >/dev/null 2>&1; then
    curl -fsSL --proto '=https' --tlsv1.2 -o "$tmp_dir/google-chrome.deb" \
      https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb
    apt-get install -y "$tmp_dir/google-chrome.deb"
  fi

  echo "== Azure CLI (deploy da API)"
  if ! command -v az >/dev/null 2>&1; then
    curl -fsSL --proto '=https' --tlsv1.2 -o "$tmp_dir/install-az.sh" https://aka.ms/InstallAzureCLIDeb
    test -s "$tmp_dir/install-az.sh"
    bash "$tmp_dir/install-az.sh"
  fi
  echo "== Sistema pronto. Agora rode este script como $RUNNER_USER (sem root)."
}

install_runner() {
  local repo_url="${REPO_URL:?defina REPO_URL, ex.: https://github.com/dono/repo}"
  local token="${RUNNER_TOKEN:?defina RUNNER_TOKEN (token de registro do runner)}"
  local name="${RUNNER_NAME:-$(hostname)-wsl}"
  local dir="${RUNNER_DIR:-$HOME/actions-runner}"
  local version="${RUNNER_VERSION:-}"
  for tool in git curl jq node docker google-chrome az; do
    command -v "$tool" >/dev/null 2>&1 || {
      echo "Falta $tool: rode antes 'wsl -u root -- bash $0'." >&2
      exit 1
    }
  done
  if [[ -z "$version" ]]; then
    version="$(curl -fsSL https://api.github.com/repos/actions/runner/releases/latest | jq -r .tag_name)"
    version="${version#v}"
  fi
  # Com a integração WSL do Docker Desktop, `az acr login` grava a credencial
  # no helper do Windows. Sem `credsStore` declarado, o buildx (driver
  # docker-container) faz o push sem credencial e o ACR responde 401.
  if command -v docker-credential-desktop.exe >/dev/null 2>&1 && [[ ! -f "$HOME/.docker/config.json" ]]; then
    mkdir -p "$HOME/.docker"
    printf '{\n  "credsStore": "desktop.exe"\n}\n' >"$HOME/.docker/config.json"
    chmod 600 "$HOME/.docker/config.json"
  fi
  mkdir -p "$dir"
  cd "$dir"
  if [[ ! -x ./config.sh ]]; then
    local archive="actions-runner-linux-x64-${version}.tar.gz"
    local expected_sha
    expected_sha="$(curl -fsSL --proto '=https' --tlsv1.2 "https://api.github.com/repos/actions/runner/releases/tags/v${version}" \
      | jq -r --arg name "$archive" '(.assets[] | select(.name == $name) | .digest // "") | sub("^sha256:"; "")')"
    if [[ ! "$expected_sha" =~ ^[0-9a-f]{64}$ ]]; then
      echo "Checksum SHA-256 inválido ou ausente para ${archive} na release v${version}." >&2
      exit 1
    fi
    curl -fsSL --proto '=https' --tlsv1.2 -o runner.tar.gz \
      "https://github.com/actions/runner/releases/download/v${version}/${archive}"
    printf '%s  runner.tar.gz\n' "$expected_sha" | sha256sum -c -
    tar xzf runner.tar.gz
    rm runner.tar.gz
  fi
  ./config.sh --unattended --replace \
    --url "$repo_url" \
    --token "$token" \
    --name "$name" \
    --labels wsl,covenant \
    --work _work
  echo "== Runner registrado. Para ligar: $dir/run.sh"
}

if [[ "$(id -u)" -eq 0 ]]; then
  install_system
else
  install_runner
fi
