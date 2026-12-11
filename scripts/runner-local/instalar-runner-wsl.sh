#!/usr/bin/env bash
set -euo pipefail

REPO_URL="${REPO_URL:?defina REPO_URL, ex.: https://github.com/dono/repo}"
RUNNER_TOKEN="${RUNNER_TOKEN:?defina RUNNER_TOKEN (token de registro do runner)}"
RUNNER_NAME="${RUNNER_NAME:-$(hostname)-wsl}"
RUNNER_DIR="${RUNNER_DIR:-$HOME/actions-runner}"
RUNNER_VERSION="${RUNNER_VERSION:-}"

if [[ "$(id -u)" -eq 0 ]]; then
  echo "Rode como o usuário normal do WSL (o script usa sudo quando precisa)." >&2
  exit 1
fi

echo "== Pacotes básicos"
sudo apt-get update -y
sudo apt-get install -y git curl jq unzip zip ca-certificates gnupg build-essential

echo "== Docker"
if docker info >/dev/null 2>&1; then
  echo "Docker já responde (Docker Desktop com integração WSL ou Docker Engine)."
else
  sudo apt-get install -y docker.io docker-buildx
  sudo usermod -aG docker "$USER"
  sudo service docker start || sudo systemctl start docker
fi

echo "== Google Chrome (audit:ui e Playwright)"
if ! command -v google-chrome >/dev/null 2>&1; then
  curl -fsSL -o /tmp/google-chrome.deb https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb
  sudo apt-get install -y /tmp/google-chrome.deb
fi

echo "== Azure CLI (deploy da API)"
if ! command -v az >/dev/null 2>&1; then
  curl -fsSL https://aka.ms/InstallAzureCLIDeb | sudo bash
fi

echo "== Runner do GitHub Actions"
if [[ -z "$RUNNER_VERSION" ]]; then
  RUNNER_VERSION="$(curl -fsSL https://api.github.com/repos/actions/runner/releases/latest | jq -r .tag_name | sed 's/^v//')"
fi
mkdir -p "$RUNNER_DIR"
cd "$RUNNER_DIR"
if [[ ! -x ./config.sh ]]; then
  curl -fsSL -o runner.tar.gz \
    "https://github.com/actions/runner/releases/download/v${RUNNER_VERSION}/actions-runner-linux-x64-${RUNNER_VERSION}.tar.gz"
  tar xzf runner.tar.gz
  rm runner.tar.gz
  sudo ./bin/installdependencies.sh
fi
./config.sh --unattended --replace \
  --url "$REPO_URL" \
  --token "$RUNNER_TOKEN" \
  --name "$RUNNER_NAME" \
  --labels wsl,covenant \
  --work _work

echo "== Pronto. Para ligar o runner: $RUNNER_DIR/run.sh"
