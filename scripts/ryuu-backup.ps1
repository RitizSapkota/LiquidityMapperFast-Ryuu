# Ryuu Capital (2026-12-21): a copy of the site's database (accounts, settings, saved work, chat) on this computer, one file per run.
#   .\scripts\ryuu-backup.ps1                 writes F:\Ryuu Capital\backups\ryuu-db-<date>.zip
#   .\scripts\ryuu-backup.ps1 -Database name  when the account has more than one D1 database
# Needs the Cloudflare sign-in deploy.ps1 uses. It reads only; nothing on the site changes, and older copies are never deleted.
# The file holds members' emails and password fingerprints: keep it off shared drives. It is encrypted to this Windows account (EFS) where
# the drive allows it, and the script says when it could not.
# To restore into a new, empty database: npx wrangler@4.13.2 d1 execute <new-database> --remote --file <the .sql inside the zip>
param([string]$Database = '', [string]$To = 'F:\Ryuu Capital\backups')
$ErrorActionPreference = 'Continue'
New-Item -ItemType Directory -Force $To | Out-Null
if (-not $Database) {
  $names = @((cmd /c "npx --yes wrangler@4.13.2 d1 list --json 2>nul" | Out-String | ConvertFrom-Json) | ForEach-Object { $_.name })
  if ($names.Count -ne 1) { Write-Host "BACKUP FAILED: name the database with -Database. Found: $($names -join ', ')"; exit 1 }
  $Database = $names[0]
}
$stamp = Get-Date -Format 'yyyy-MM-dd-HHmm'
$sql = Join-Path $To "ryuu-db-$stamp.sql"; $zip = Join-Path $To "ryuu-db-$stamp.zip"
cmd /c "npx --yes wrangler@4.13.2 d1 export $Database --remote --output `"$sql`""
if ($LASTEXITCODE -ne 0 -or -not (Test-Path $sql) -or (Get-Item $sql).Length -lt 1000 -or -not (Select-String -Path $sql -Pattern 'CREATE TABLE.*users' -Quiet)) {
  Write-Host 'BACKUP FAILED: no complete copy was written. See the messages above.'; exit 1
}
Compress-Archive -Path $sql -DestinationPath $zip -ErrorAction Stop
Remove-Item $sql   # the plain copy this run made
cmd /c "cipher /e `"$zip`" >nul 2>nul"
if (-not ((Get-Item $zip).Attributes -band [IO.FileAttributes]::Encrypted)) { Write-Host 'Note: this drive cannot encrypt the file. Keep the folder private.' }
Write-Host "Backup written: $zip ($([math]::Round((Get-Item $zip).Length / 1KB)) KB)"
