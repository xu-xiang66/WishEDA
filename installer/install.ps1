param(
  [string]$InstallDir = (Join-Path ([Environment]::GetFolderPath('Desktop')) 'WishEDA'),
  [switch]$NoShortcut,
  [switch]$NoLaunch,
  [switch]$SkipDeps
)

$ErrorActionPreference = 'Stop'
$Source = Split-Path -Parent $PSScriptRoot
$Desktop = [Environment]::GetFolderPath('Desktop')
$Log = Join-Path $env:TEMP 'WishEDA-install.log'

function Write-Step([string]$Text) {
  Write-Host ""
  Write-Host "== $Text ==" -ForegroundColor Cyan
}

function Write-Log([string]$Text) {
  $line = "[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] $Text"
  Add-Content -LiteralPath $Log -Value $line -Encoding UTF8
}

try {
  Write-Step "WishEDA v0.17.0 安装"
  Write-Host "安装目录：$InstallDir"
  Write-Host "临时日志：$Log"
  Write-Log "install start source=$Source target=$InstallDir"

  Write-Step "1/5 检查 Node.js"
  $node = Get-Command node -ErrorAction SilentlyContinue
  if (-not $node) {
    throw "没有找到 Node.js。请先安装 Node.js 20+（https://nodejs.org/zh-cn/download），再重新运行本安装脚本。"
  }
  $nodeVersion = (& $node.Source -v).Trim()
  Write-Host "Node：$($node.Source) $nodeVersion"
  $major = 0
  if ($nodeVersion -match '^v(\d+)') { $major = [int]$Matches[1] }
  if ($major -lt 20) {
    Write-Warning "当前 Node 版本低于 20，可能无法运行。建议升级到 Node 20 LTS 或更高。"
  }

  Write-Step "2/5 复制程序到桌面"
  if (-not (Test-Path -LiteralPath $InstallDir)) {
    New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
  }
  if ((Resolve-Path -LiteralPath $Source).Path -eq (Resolve-Path -LiteralPath $InstallDir).Path) {
    throw "安装源和安装目录相同，请在解压目录中运行 installer/install.ps1。"
  }

  $roboArgs = @(
    $Source, $InstallDir, '/E', '/NFL', '/NDL', '/NJH', '/NJS', '/NP',
    '/XD', '.git', 'dist', 'reports', 'work', '.wisheda',
    '/XF', '*.mp4'
  )
  & robocopy.exe @roboArgs | Out-Null
  $copyCode = $LASTEXITCODE
  Write-Log "robocopy exit=$copyCode"
  if ($copyCode -ge 8) {
    throw "复制失败（robocopy 退出码 $copyCode）。请检查磁盘空间和权限。"
  }
  Write-Host "程序已复制。"

  # 样板交付包需要这份 EDA 落位证据；reports 目录整体不复制，只带这一份。
  $evidenceSource = Join-Path $Source 'reports\eda-placement.json'
  if (Test-Path -LiteralPath $evidenceSource) {
    $evidenceDir = Join-Path $InstallDir 'reports'
    New-Item -ItemType Directory -Force -Path $evidenceDir | Out-Null
    Copy-Item -LiteralPath $evidenceSource -Destination (Join-Path $evidenceDir 'eda-placement.json') -Force
    Write-Log "evidence copied"
  } else {
    Write-Warning "安装包缺少 reports/eda-placement.json，完整样板会显示 blocked。"
  }

  Write-Step "3/5 准备运行依赖"
  $hasDeps = (Test-Path -LiteralPath (Join-Path $InstallDir 'node_modules\fflate')) -and
             (Test-Path -LiteralPath (Join-Path $InstallDir 'node_modules\manifold-3d'))
  if ($SkipDeps) {
    Write-Host "已跳过依赖检查。"
  } elseif ($hasDeps) {
    Write-Host "安装包已内置运行依赖，跳过 npm 下载。"
  } else {
    Write-Host "安装包未内置依赖，正在执行 npm ci --omit=dev（需要网络）..."
    Push-Location $InstallDir
    try {
      & npm.cmd ci --omit=dev --no-audit --no-fund
      if ($LASTEXITCODE -ne 0) {
        Write-Warning "npm ci 失败，尝试 npm install --omit=dev ..."
        & npm.cmd install --omit=dev --no-audit --no-fund
        if ($LASTEXITCODE -ne 0) { throw "npm 依赖安装失败，请检查网络后重试。" }
      }
    } finally {
      Pop-Location
    }
  }

  Write-Step "4/5 创建桌面快捷方式"
  if (-not $NoShortcut) {
    $shortcutPath = Join-Path $Desktop 'WishEDA.lnk'
    $ws = New-Object -ComObject WScript.Shell
    $sc = $ws.CreateShortcut($shortcutPath)
    $sc.TargetPath = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $sc.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$InstallDir\installer\start-wisheda.ps1`""
    $sc.WorkingDirectory = $InstallDir
    $sc.IconLocation = (Join-Path $env:SystemRoot 'System32\shell32.dll') + ',21'
    $sc.Description = 'WishEDA - 许愿式硬件设计'
    $sc.Save()
    Write-Host "快捷方式：$shortcutPath"
    Write-Log "shortcut=$shortcutPath"
  }

  Write-Step "5/5 完成"
  Write-Host "安装完成。双击桌面 WishEDA 即可启动。" -ForegroundColor Green
  Write-Host "第一次会看到欢迎页 → API 选填 → 打招呼 → 导览 → 说目标。"
  Write-Log "install done"

  if (-not $NoLaunch) {
    Start-Process -FilePath 'powershell.exe' -ArgumentList @(
      '-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden',
      '-File', (Join-Path $InstallDir 'installer\start-wisheda.ps1')
    ) -WorkingDirectory $InstallDir
  }
} catch {
  Write-Host ""
  Write-Host "安装失败：$($_.Exception.Message)" -ForegroundColor Red
  Write-Log "install failed: $($_.Exception.Message)"
  Write-Host "日志：$Log"
  exit 1
}


