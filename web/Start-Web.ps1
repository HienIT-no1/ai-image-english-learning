param(
    [int]$Port = 3000,
    [switch]$Production,
    [switch]$WebOnly,
    [string]$BackendDirectory = ''
)

$ErrorActionPreference = 'Stop'
$webDirectory = $PSScriptRoot
if (-not $BackendDirectory) {
    $projectRoot = Split-Path $webDirectory -Parent
    $BackendDirectory = Join-Path $projectRoot 'backend'
}

$nodeCommand = Get-Command node -ErrorAction SilentlyContinue
$nodeExecutable = if ($nodeCommand) { $nodeCommand.Source } else { $null }
if (-not $nodeExecutable) {
    $runtimeDirectories = Get-ChildItem -LiteralPath (Join-Path $env:ProgramFiles 'WindowsApps') -Directory -Filter 'OpenAI.CodexPrimaryRuntime*' -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending
    foreach ($runtimeDirectory in $runtimeDirectories) {
        $candidate = Join-Path $runtimeDirectory.FullName 'dependencies\node\bin\node.exe'
        if (Test-Path -LiteralPath $candidate) { $nodeExecutable = $candidate; break }
    }
}
if (-not $nodeExecutable) { throw 'Node.js 20.9+ is required. Install Node.js, reopen PowerShell, and run this script again.' }
$nextCommand = Join-Path $webDirectory 'node_modules\next\dist\bin\next'
if (-not (Test-Path -LiteralPath $nextCommand)) { throw 'Dependencies are missing. Run pnpm install in this folder first.' }

$startedBackend = $null
Push-Location -LiteralPath $webDirectory
try {
    if (-not $WebOnly) {
        $backendReady = $false
        try { $backendReady = (Invoke-WebRequest -Uri 'http://127.0.0.1:8000/health' -UseBasicParsing -TimeoutSec 2).StatusCode -eq 200 } catch { }
        if (-not $backendReady) {
            $pythonExecutable = Join-Path $BackendDirectory '.venv\Scripts\python.exe'
            if (-not (Test-Path -LiteralPath $pythonExecutable)) { throw 'Backend venv not found. Pass -BackendDirectory with the backend path, or use -WebOnly for a backend already configured in .env.local.' }
            $runtimeLogs = Join-Path $webDirectory '.runtime'
            New-Item -ItemType Directory -Path $runtimeLogs -Force | Out-Null
            $startedBackend = Start-Process -FilePath $pythonExecutable -ArgumentList @('-B','-m','uvicorn','main:app','--host','127.0.0.1','--port','8000') -WorkingDirectory $BackendDirectory -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $runtimeLogs 'backend.stdout.log') -RedirectStandardError (Join-Path $runtimeLogs 'backend.stderr.log')
            for ($attempt=0; $attempt -lt 40; $attempt++) {
                Start-Sleep -Milliseconds 500
                try { $backendReady = (Invoke-WebRequest -Uri 'http://127.0.0.1:8000/health' -UseBasicParsing -TimeoutSec 1).StatusCode -eq 200 } catch { }
                if ($backendReady -or $startedBackend.HasExited) { break }
            }
            if (-not $backendReady) { throw 'Backend did not start. See .runtime/backend.stderr.log; no migrations or seed scripts were run.' }
        }
    }
    Write-Host "LensLearn Web: http://127.0.0.1:$Port" -ForegroundColor Cyan
    Write-Host 'Press Ctrl+C to stop the web server.'
    if ($Production) {
        if (-not (Test-Path -LiteralPath '.next\BUILD_ID')) {
            & $nodeExecutable $nextCommand build --webpack
            if ($LASTEXITCODE -ne 0) { throw 'Production build failed.' }
        }
        & $nodeExecutable $nextCommand start --hostname 127.0.0.1 --port $Port
    } else {
        & $nodeExecutable $nextCommand dev --webpack --hostname 127.0.0.1 --port $Port
    }
} finally {
    if ($startedBackend -and -not $startedBackend.HasExited) { Stop-Process -Id $startedBackend.Id -ErrorAction SilentlyContinue }
    Pop-Location
}
