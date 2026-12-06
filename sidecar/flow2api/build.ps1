# Build the flow2api sidecar (onedir) into dist-sidecar/flow2api for the Traktiva installer.
# Usage (PowerShell 5.1 or 7):  ./sidecar/flow2api/build.ps1 [-Src C:\BOT\flow2api]
# Needs the flow2api source with its own venv (Python 3.11) and PyInstaller in that venv.
# New PC: git clone https://github.com/TheSmallHanCat/flow2api.git <dir>
#         uv venv --python 3.11 <dir>\.venv
#         uv pip install --python <dir>\.venv\Scripts\python.exe -r <dir>\requirements.txt pyinstaller
# After rebuilding, restart the dev server: the running engine keeps its files locked.
param([string]$Src = $(if ($env:FLOW2API_SRC) { $env:FLOW2API_SRC } else { "C:\BOT\flow2api" }))
$ErrorActionPreference = "Stop"

$root = Resolve-Path "$PSScriptRoot\..\.."
$python = Join-Path $Src ".venv\Scripts\python.exe"
if (-not (Test-Path $python)) { throw "flow2api venv tidak ditemukan: $python" }
$out = Join-Path $root "dist-sidecar"
$work = Join-Path $root "build\flow2api"

# Traktiva's patches on top of upstream flow2api (Omni 360p aliases, ...): applied to the source once, skipped when
# already there. A patch that no longer applies (upstream changed) stops the build.
# (-q: "not applied yet" would go to stderr, which Windows PowerShell 5.1 turns into a build-stopping error)
foreach ($patch in Get-ChildItem "$PSScriptRoot\patches" -Filter *.patch -ErrorAction SilentlyContinue) {
  git -C $Src apply --check --reverse -q $patch.FullName
  if ($LASTEXITCODE -eq 0) { Write-Host "patch sudah terpasang: $($patch.Name)"; continue }
  git -C $Src apply --whitespace=nowarn $patch.FullName
  if ($LASTEXITCODE -ne 0) { throw "Patch $($patch.Name) gagal dipasang ke $Src (flow2api upstream berubah?)" }
  Write-Host "patch dipasang: $($patch.Name)"
}

# mypyc-compiled packages (tomli, ...) load a hash-named top-level module PyInstaller cannot see
$mypyc = Get-ChildItem (Join-Path $Src ".venv\Lib\site-packages") -Filter "*__mypyc*.pyd" | ForEach-Object { "--hidden-import", ($_.Name -split "\.")[0] }

Push-Location $Src
try {
  & $python -m PyInstaller "$PSScriptRoot\entry.py" `
    --name flow2api --onedir --noconfirm --clean --console `
    --distpath $out --workpath $work --specpath $work `
    --paths $Src `
    --collect-submodules src `
    --collect-submodules uvicorn `
    --collect-all curl_cffi `
    --collect-all tomli `
    --collect-all playwright `
    --collect-submodules nodriver `
    --add-data "$Src\static;static" `
    --add-data "$Src\config\setting_example.toml;config" `
    --add-data "$Src\LICENSE;." `
    @mypyc
  if ($LASTEXITCODE -ne 0) { throw "PyInstaller gagal ($LASTEXITCODE)" }
} finally { Pop-Location }

# Playwright's own Chromium (~740 MB) is not needed: the captcha browser is the PC's Chrome (BROWSER_EXECUTABLE_PATH)
$browsers = Join-Path $out "flow2api\_internal\playwright\driver\package\.local-browsers"
if (Test-Path $browsers) { Remove-Item $browsers -Recurse -Force }

# version stamp: Traktiva re-copies the bundle into the user's data folder when this changes
$commit = (git -C $Src rev-parse --short HEAD 2>$null)
if (-not $commit) { $commit = "local" }
"$commit-$(Get-Date -Format yyyyMMddHHmmss)" | Set-Content -NoNewline -Encoding ascii (Join-Path $out "flow2api\VERSION")
Write-Host "OK -> $out\flow2api"
