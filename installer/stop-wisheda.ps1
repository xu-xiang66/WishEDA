$ErrorActionPreference = 'SilentlyContinue'
$targets = Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object {
  $_.CommandLine -and $_.CommandLine -like '*wisheda.mjs*' -and $_.CommandLine -like '*viewer*'
}
if (-not $targets) {
  Write-Host "没有发现正在运行的 WishEDA 服务。"
  exit 0
}
foreach ($p in $targets) {
  Write-Host "停止 PID $($p.ProcessId)"
  Stop-Process -Id $p.ProcessId -Force
}
Write-Host "已停止。"
