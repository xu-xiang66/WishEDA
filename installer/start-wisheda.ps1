$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$Port = 4173
$Url = "http://127.0.0.1:$Port/"
$Log = Join-Path $env:TEMP 'WishEDA-viewer.log'

function Test-Viewer {
  try {
    $r = Invoke-WebRequest -UseBasicParsing -Uri "${Url}health" -TimeoutSec 1
    return $r.StatusCode -eq 200
  } catch {
    return $false
  }
}

try {
  if (Test-Viewer) {
    Start-Process $Url
    exit 0
  }

  $node = Get-Command node -ErrorAction Stop
  $args = @('bin/wisheda.mjs', 'viewer', '--port', "$Port")
  Start-Process -FilePath $node.Source -ArgumentList $args -WorkingDirectory $Root -WindowStyle Hidden
  Start-Sleep -Seconds 2

  for ($i = 0; $i -lt 20; $i++) {
    if (Test-Viewer) {
      Start-Process $Url
      exit 0
    }
    Start-Sleep -Milliseconds 500
  }

  Add-Content -LiteralPath $Log -Value "[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] 服务未在 10 秒内就绪" -Encoding UTF8
  Write-Host "WishEDA 服务没有启动成功。请打开 PowerShell 手动运行："
  Write-Host "  cd `"$Root`""
  Write-Host "  node bin/wisheda.mjs viewer --port $Port"
  Pause
} catch {
  Add-Content -LiteralPath $Log -Value "[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] $($_.Exception.Message)" -Encoding UTF8
  Write-Host "启动失败：$($_.Exception.Message)"
  Write-Host "请确认 Node.js 已安装，并且端口 $Port 没有被占用。"
  Pause
}
