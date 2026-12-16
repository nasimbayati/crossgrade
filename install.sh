#!/usr/bin/env sh
# Installs crossgrade on macOS / Linux / WSL / Git Bash:
#   1. the `crossgrade` command (npm global link to this folder)
#   2. the crossgrade skill for Claude Code, Codex and Gemini CLI
# Uninstall: ./install.sh --uninstall
set -e
REPO="$(cd "$(dirname "$0")" && pwd)"
TARGETS="$HOME/.claude/skills $HOME/.codex/skills $HOME/.gemini/skills"

if [ "$1" = "--uninstall" ]; then
  npm uninstall -g crossgrade >/dev/null 2>&1 || true
  for d in $TARGETS; do rm -rf "$d/crossgrade"; done
  echo "crossgrade uninstalled. Project .crossgrade folders were left alone."
  exit 0
fi

major=$(node --version | sed 's/^v//; s/\..*//')
[ "$major" -ge 18 ] || { echo "Node 18 or newer is required"; exit 1; }

echo "Linking the crossgrade command..."
(cd "$REPO" && npm install -g . --no-fund --no-audit >/dev/null)

for d in $TARGETS; do
  parent=$(dirname "$d")
  if [ ! -d "$parent" ]; then echo "skip $parent (not installed?)"; continue; fi
  mkdir -p "$d"
  rm -rf "$d/crossgrade"
  cp -R "$REPO/skill/crossgrade" "$d/crossgrade"
  echo "installed skill: $d/crossgrade"
done

echo
crossgrade doctor
echo
echo 'Done. In any project, ask your AI: "make a rubric for this task with crossgrade" or type /crossgrade in Claude Code.'
