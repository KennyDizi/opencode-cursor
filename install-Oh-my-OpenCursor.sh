#!/usr/bin/env bash
# =============================================================================
# opencode-cursor — Local Build Pipeline
# =============================================================================
# End-to-end build, check, and test pipeline for the opencode-cursor-auth plugin.
#
# Usage:
#   ./install-Oh-my-OpenCursor.sh [options]
#
# Options:
#   --skip-install     Skip dependency installation
#   --skip-tests       Skip test execution
#   --skip-build       Skip the production build step
#   --ci               Non-interactive CI mode (no emojis, exit on first failure)
#   --steps <list>     Run only the specified comma-separated steps
#   --rslib            Use Rslib instead of tsc for the build step
#   --steps <list>     Run only the specified comma-separated steps
#                        (install, typecheck, lint, format, unit, integration,
#                         smoke, build)
#   -h, --help         Show this help message
#
# Requirements:
#   bun (https://bun.sh) — preferred runtime
#   Node.js >= 18 — fallback if bun is unavailable
# =============================================================================

set -euo pipefail

# --- Colour & formatting -------------------------------------------------------
if [[ -t 1 ]] && command -v tput > /dev/null 2>&1 && [[ $(tput colors 2>/dev/null || echo 0) -ge 2 ]]; then
  RED=$'\033[0;31m'; GREEN=$'\033[0;32m'; YELLOW=$'\033[0;33m'
  BLUE=$'\033[0;34m'; DIM=$'\033[2m'; BOLD=$'\033[1m'; RESET=$'\033[0m'
else
  RED=""; GREEN=""; YELLOW=""; BLUE=""; DIM=""; BOLD=""; RESET=""
fi

CI_MODE="${CI_MODE:-0}"
SKIP_INSTALL=0
SKIP_TESTS=0
SKIP_BUILD=0
STEPS=""
HELP=0
RSLIB=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --skip-install)  SKIP_INSTALL=1; shift ;;
    --skip-tests)    SKIP_TESTS=1;  shift ;;
    --skip-build)     SKIP_BUILD=1;  shift ;;
    --ci)             CI_MODE=1;     shift ;;
    --steps)          STEPS="$2";    shift 2 ;;
    --rslib)          RSLIB=1;      shift ;;
    -h|--help)       HELP=1;       shift ;;
    *) echo "Unknown option: $1" >&2; exit 1 ;;
  esac
done

# --- Helper functions --------------------------------------------------------
info()    { echo "${BLUE}[info]${RESET}  $*"; }
warn()    { echo "${YELLOW}[warn]${RESET}  $*"; }
error()   { echo "${RED}[FAIL]${RESET}  $*" >&2; }
success() { echo "${GREEN}[ OK ]${RESET}  $*"; }
section() { echo ""; echo "${BOLD}── $* ──${RESET}"; }

die()     { error "$*"; exit 1; }

has_command() { command -v "$1" > /dev/null 2>&1; }

run_step() {
  local label="$1"; shift
  local cmd="$*"
  if [[ -n "$STEPS" ]]; then
    local found=0
    for s in $(echo "$STEPS" | tr ',' ' '); do
      [[ "$s" == "$label" ]] && found=1
    done
    [[ "$found" == "0" ]] && return 0
  fi
  section "$label"
  if [[ "$CI_MODE" == "1" ]]; then
    info "Running: $cmd"
  fi
  ( set -x; eval "$cmd" ) || die "[$label] failed (exit $?)"
  success "$label complete"
}

# --- Prerequisite checks ------------------------------------------------------
section "Prerequisites"

# bun
if has_command bun; then
  success "bun $(bun --version | head -1)"
  RUNTIME="bun"
elif has_command npm; then
  warn "bun not found — falling back to npm"
  RUNTIME="npm"
elif has_command node; then
  warn "neither bun nor npm found — node only"
  RUNTIME="node"
else
  die "Node.js, npm, or bun is required. Install from https://nodejs.org"
fi

# git
if has_command git; then
  success "git $(git --version | cut -d' ' -f3)"
else
  warn "git not found — some checks will be skipped"
fi

# node version
if has_command node; then
  NODE_VER=$(node -v | tr -d 'v')
  NODE_MAJOR=$(echo "$NODE_VER" | cut -d. -f1)
  if [[ "$NODE_MAJOR" -lt 18 ]]; then
    die "Node.js >= 18 required (found $NODE_VER)"
  fi
  success "Node.js $NODE_VER"
fi

# --- Repository ---------------------------------------------------------------
REPO_ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
cd "$REPO_ROOT"
success "Repository: $REPO_ROOT"

# Uncommitted changes warning
if has_command git && [[ -n "$(git status --porcelain 2>/dev/null)" ]]; then
  warn "Uncommitted changes detected — pipeline will proceed but build output may be dirty"
  git status --short | head -10 | while IFS= read -r line; do
    echo "        $line"
  done
fi

# --- Dependency installation --------------------------------------------------
if [[ "$SKIP_INSTALL" == "0" ]]; then
  run_step "install" "${RUNTIME} install"
else
  info "Skipping installation (--skip-install)"
fi

# --- TypeScript type check ---------------------------------------------------
run_step "typecheck" "${RUNTIME} run typecheck"

# --- Lint --------------------------------------------------------------------
run_step "lint" "${RUNTIME} run lint"

# --- Format check ------------------------------------------------------------
run_step "format" "${RUNTIME} run format:check"

# --- Tests -------------------------------------------------------------------
if [[ "$SKIP_TESTS" == "0" ]]; then
  run_step "unit"        "${RUNTIME} test --timeout=60000 test/unit/"
  run_step "integration" "${RUNTIME} test --timeout=60000 test/integration/"
  run_step "smoke"      "${RUNTIME} test/smoke.ts"
else
  info "Skipping tests (--skip-tests)"
fi

# --- Production build --------------------------------------------------------
if [[ "$SKIP_BUILD" == "0" ]]; then
  if [[ "$RSLIB" == "1" ]]; then
    run_step "build" "${RUNTIME} run build:rslib"
  else
    run_step "build" "${RUNTIME} run build"
  fi

  # Verify dist output
  if [[ ! -f "dist/cursor-plugin.js" ]]; then
    die "Build produced no dist/cursor-plugin.js"
  fi
  if [[ ! -f "dist/h2-bridge.mjs" ]]; then
    die "Build produced no dist/h2-bridge.mjs"
  fi
  success "dist/cursor-plugin.js  ($(wc -c < dist/cursor-plugin.js | tr -d ' ') bytes)"
  success "dist/h2-bridge.mjs  ($(wc -c < dist/h2-bridge.mjs | tr -d ' ') bytes)"
else
  info "Skipping build (--skip-build)"
fi

# --- CI Actions simulation ---------------------------------------------------
if has_command git && [[ "$CI_MODE" == "1" ]]; then
  section "CI Checks"

  # Check for TypeScript incremental build info
  # Check for TypeScript incremental build info (tsc only)
  if [[ "$RSLIB" == "0" && -f "dist/.tsbuildinfo" ]]; then
    success "incremental build cache present"
  elif [[ "$RSLIB" == "1" ]]; then
    info "rslib build — .tsbuildinfo not expected"
  fi

  # Verify no unexpected files in dist
  UNEXPECTED=$(find dist -maxdepth 1 -type f ! -name "*.js" ! -name "*.d.ts" ! -name "*.mjs" ! -name ".tsbuildinfo" | wc -l)
  if [[ "$UNEXPECTED" -gt 0 ]]; then
    warn "Unexpected files in dist/:"
    find dist -maxdepth 1 -type f ! -name "*.js" ! -name "*.d.ts" ! -name "*.mjs" ! -name ".tsbuildinfo" | while read -r f; do echo "  $f"; done
  else
    success "dist/ contents look clean"
  fi

  # Verify gitignore covers dist/
  if has_command git && grep -q "^dist/$" "$REPO_ROOT/.gitignore" 2>/dev/null; then
    success ".gitignore covers dist/"
  else
    warn ".gitignore does not list dist/ — compiled output may be committed"
  fi
fi

# --- Final report ------------------------------------------------------------
echo ""
echo "${BOLD}════════════════════════════════════════════════════════════════${RESET}"
success "Pipeline complete — all checks passed"
echo "${DIM}  Project : $(basename "$REPO_ROOT")${RESET}"
echo "${DIM}  Runtime : $RUNTIME${RESET}"
echo "${DIM}  Branch  : $(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo 'n/a')${RESET}"
echo "${DIM}  Commit  : $(git rev-parse --short HEAD 2>/dev/null || echo 'n/a')${RESET}"
echo "${BOLD}════════════════════════════════════════════════════════════════${RESET}"
