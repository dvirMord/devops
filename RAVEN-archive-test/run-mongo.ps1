# Runs a script on the archive test DB: .\run-mongo.ps1 create-indexes.js
param([Parameter(Mandatory)][string]$Script)

$line = Get-Content "$PSScriptRoot\.env" | Where-Object { $_ -like 'ARCHIVE_MONGO_URL=*' }
if (-not $line) { Write-Error 'ARCHIVE_MONGO_URL is missing in .env'; exit 1 }

mongosh $line.Substring('ARCHIVE_MONGO_URL='.Length) --quiet --norc --file "$PSScriptRoot\mongo\$Script"
exit $LASTEXITCODE
