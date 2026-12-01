param([switch]$NoOpen,[ValidateRange(1024,65535)][int]$Port=8787)
$ErrorActionPreference='Stop'
$collectionRoot=$PSScriptRoot
$baseUrl="http://127.0.0.1:$Port"
$loginUrl="http://localhost:$Port/#/login"
$pythonExe=(Get-Command python -ErrorAction Stop).Source
$aiPaths=Join-Path $collectionRoot 'ai-paths.json'
if (Test-Path -LiteralPath $aiPaths) {
    $aiPython=(Get-Content -LiteralPath $aiPaths -Raw | ConvertFrom-Json).python
    if ($aiPython -and (Test-Path -LiteralPath $aiPython -PathType Leaf)) { $pythonExe=$aiPython }
}
if(Test-Path -LiteralPath (Join-Path $collectionRoot 'Open Local AI.ps1')){& (Join-Path $collectionRoot 'Open Local AI.ps1')}
$ready=$false
$expectedDatabase=[IO.Path]::GetFullPath((Join-Path $collectionRoot 'data\collection.sqlite3'))
try {$health=Invoke-RestMethod "$baseUrl/health" -TimeoutSec 3;$ready=$health.app -eq 'linguakids-offline-collection' -and [IO.Path]::GetFullPath($health.database) -eq $expectedDatabase} catch {}
if(-not $ready){
    if(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue){throw "Port $Port is already in use. Choose a different local port."}
    $arguments='-u "{0}" --data "{1}" --web "{2}" --port {3}' -f (Join-Path $collectionRoot 'offline_collection_server.py'),(Join-Path $collectionRoot 'data'),(Join-Path $collectionRoot 'web'),$Port
    $aiConfig=Join-Path $collectionRoot 'private-ai.json'
    if(Test-Path -LiteralPath $aiConfig){$arguments+=' --ai-config "'+$aiConfig+'"'}
    $serverProcess=Start-Process -FilePath $pythonExe -ArgumentList $arguments -WorkingDirectory $collectionRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $collectionRoot 'server.log') -RedirectStandardError (Join-Path $collectionRoot 'server-error.log')
    $serverProcess.Id | Set-Content -LiteralPath (Join-Path $collectionRoot 'server.pid')
    $deadline=(Get-Date).AddSeconds(90)
    while((Get-Date) -lt $deadline){
        Start-Sleep -Milliseconds 400
        try {
            $health=Invoke-RestMethod "$baseUrl/health" -TimeoutSec 2
            if($health.app -eq 'linguakids-offline-collection' -and [IO.Path]::GetFullPath($health.database) -eq $expectedDatabase){$ready=$true;break}
        } catch {}
        if($serverProcess.HasExited){break}
    }
}
if(-not $ready){throw 'The local collection did not start. Check server-error.log. Your data folder was not removed.'}
Write-Host "Offline collection ready: $loginUrl"
Write-Host ('Database and audio: '+(Join-Path $collectionRoot 'data'))
if(-not $NoOpen){Start-Process $loginUrl}
