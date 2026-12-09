$files = @('installer/install.ps1', 'installer/start-wisheda.ps1', 'installer/stop-wisheda.ps1')
$failed = $false
foreach ($file in $files) {
  $tokens = $null
  $errors = $null
  [System.Management.Automation.Language.Parser]::ParseFile((Resolve-Path $file), [ref]$tokens, [ref]$errors) | Out-Null
  if ($errors.Count -gt 0) {
    $failed = $true
    Write-Host "$file :"
    $errors | ForEach-Object { Write-Host "  $($_.Message)" }
  } else {
    Write-Host "$file : ok"
  }
}
if ($failed) { exit 1 }
