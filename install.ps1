# Installs crossgrade for this user on Windows:
#   1. the `crossgrade` command (npm global link to this folder, so edits here take effect at once)
#   2. the crossgrade skill for Claude Code, Codex and Gemini CLI
# Re-run any time; it overwrites the skill copies. Uninstall: .\install.ps1 -Uninstall
param([switch]$Uninstall)
$ErrorActionPreference = 'Stop'
$repo = $PSScriptRoot
$skillSrc = Join-Path $repo 'skill\crossgrade'
$targets = @(
  @{ name = 'Claude Code'; dir = Join-Path $HOME '.claude\skills' },
  @{ name = 'Codex';       dir = Join-Path $HOME '.codex\skills' },
  @{ name = 'Gemini CLI';  dir = Join-Path $HOME '.gemini\skills' }
)

if ($Uninstall) {
  npm uninstall -g crossgrade | Out-Null
  foreach ($t in $targets) {
    $d = Join-Path $t.dir 'crossgrade'
    if (Test-Path $d) { Remove-Item -Recurse -Force $d; Write-Host "removed skill from $($t.name)" }
  }
  Write-Host 'crossgrade uninstalled. Project .crossgrade folders were left alone.'
  exit 0
}

$nodeVersion = (node --version) -replace '^v', ''
if ([int]($nodeVersion.Split('.')[0]) -lt 18) { throw "Node 18 or newer is required (found $nodeVersion)" }

Write-Host 'Linking the crossgrade command...'
Push-Location $repo
try { npm install -g . --no-fund --no-audit | Out-Null } finally { Pop-Location }

foreach ($t in $targets) {
  $parent = Split-Path $t.dir -Parent
  if (-not (Test-Path $parent)) { Write-Host "skip $($t.name): $parent not found (not installed?)"; continue }
  New-Item -ItemType Directory -Force $t.dir | Out-Null
  $dest = Join-Path $t.dir 'crossgrade'
  if (Test-Path $dest) { Remove-Item -Recurse -Force $dest }
  Copy-Item -Recurse $skillSrc $dest
  Write-Host "installed skill for $($t.name): $dest"
}

Write-Host ''
crossgrade doctor
Write-Host ''
Write-Host 'Done. In any project, ask your AI: "make a rubric for this task with crossgrade" or type /crossgrade in Claude Code.'
