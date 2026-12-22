# Ryuu Capital: build the site and the terminal into one folder and publish it to Cloudflare Pages.
#
#   .\deploy.ps1                 build, then publish to https://<project>.pages.dev
#   .\deploy.ps1 -BuildOnly      build only (out\ holds what would be published)
#   .\deploy.ps1 -Project name   another Cloudflare Pages project name (default ryuu-capital)
#
# The first publish asks you to sign in to Cloudflare in your browser (wrangler login) and creates the project.
# Layout:  /            the Ryuu Capital site (site\)
#          /terminal/   the Liquidity Terminal (the app's dist\, built with .env's switches)
param([switch]$BuildOnly, [string]$Project = 'ryuu-capital')
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

Write-Host '> Refreshing the wallet cohorts (Hyperliquid public leaderboard)...'
node scripts/ryuu-cohorts.mjs
Write-Host '> Refreshing the released US figures (BLS public data)...'
node scripts/ryuu-macro.mjs
if ($LASTEXITCODE -ne 0) { Write-Warning 'Cohorts not refreshed; the last wallet list goes out.' }

Write-Host '> Building the terminal...'
$env:HLM_SOURCEMAP = 'off'
npm run build:site
if ($LASTEXITCODE -ne 0) { throw 'The terminal build failed.' }

Write-Host '> Assembling out\ ...'
if (Test-Path out) { Remove-Item out -Recurse -Force }
New-Item -ItemType Directory out | Out-Null
Copy-Item site\* out -Recurse
New-Item -ItemType Directory out\terminal | Out-Null
Copy-Item dist\* out\terminal -Recurse
# Draft and preview files never go out.
Get-ChildItem out -Recurse -Filter 'email-preview.html' | Remove-Item -Force
# Directive 21 §7: minify the site's scripts and styles, strip internal comments, refuse source maps and internal files.
node scripts/ryuu-harden.mjs
if ($LASTEXITCODE -ne 0) { throw 'Hardening failed: nothing published.' }

# 2026-12-21: which files need no access check (they then do not count as function requests).
node scripts/ryuu-routes.mjs out
if ($LASTEXITCODE -ne 0) { throw 'The file list for Cloudflare could not be made: nothing published.' }

$files = (Get-ChildItem out -Recurse -File).Count
Write-Host "> out\ holds $files files."
if ($BuildOnly) { Write-Host '> Build only: nothing published.'; return }

Write-Host "> Publishing to Cloudflare Pages project '$Project'..."
# npm and wrangler print warnings on stderr, which Windows PowerShell would treat as errors: run them through cmd and judge them by their
# exit codes only. The first run opens a Cloudflare sign-in in the browser.
$ErrorActionPreference = 'Continue'
$wrangler = 'npx --yes wrangler@4.13.2'
$list = cmd /c "$wrangler pages project list 2>nul" | Out-String
if ($LASTEXITCODE -ne 0) {
  Write-Host '> Signing in to Cloudflare (approve it in the browser)...'
  cmd /c "$wrangler login"
  if ($LASTEXITCODE -ne 0) { throw 'Cloudflare sign-in did not finish.' }
  $list = cmd /c "$wrangler pages project list 2>nul" | Out-String
}
if ($list -notmatch "(?m)(^|[^a-z0-9-])$([regex]::Escape($Project))([^a-z0-9-]|$)") {
  Write-Host "> Creating the project '$Project'..."
  cmd /c "$wrangler pages project create $Project --production-branch main"
  if ($LASTEXITCODE -ne 0) { throw "Could not create the project '$Project' (the name may be taken: run with -Project another-name)." }
}
cmd /c "$wrangler pages deploy out --project-name $Project --branch main --commit-dirty=true"
if ($LASTEXITCODE -ne 0) { throw 'Publishing failed: see the messages above.' }
Write-Host '> Published.'
