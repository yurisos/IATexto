# build_backend.ps1 -- gera o executável do backend (iatexto-api) com o PyInstaller.
#
# Uso (de qualquer pasta):
#   .\iatexto\packaging\build_backend.ps1              # confere e gera
#   .\iatexto\packaging\build_backend.ps1 -CheckOnly   # só confere o ambiente
#
# Pré-requisitos:
#   - ambiente virtual em iatexto\.venv com o pacote instalado
#     (pip install -e .) e o pyinstaller;
#   - torch na variante CPU, na versão fixada no pyproject.toml
#     (pip install torch==<versão> --index-url https://download.pytorch.org/whl/cpu).
#
# Saída: iatexto\packaging\dist\iatexto-api\, com o iatexto-api.exe, o torch
# fora do congelado (torch-cpu\), versoes-python.txt, a lista exata dos
# pacotes Python usados no build, e licencas-python\, as licenças deles.
#
# O visualizador do pacote de resultados (iatexto\src\iatexto\api\static\
# standalone\) é gerado a partir do frontend, que tem licença própria; o
# executável empacota o que estiver nessa pasta no momento do build.

[CmdletBinding()]
param(
    [switch]$CheckOnly
)

$ErrorActionPreference = 'Stop'

$BackendDir  = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$VenvDir     = Join-Path $BackendDir ".venv\Scripts"
$PyExe       = Join-Path $VenvDir "python.exe"
$Pyinstaller = Join-Path $VenvDir "pyinstaller.exe"
$Pyproject   = Join-Path $BackendDir "pyproject.toml"
$DistDir     = Join-Path $BackendDir "packaging\dist"
$WorkDir     = Join-Path $BackendDir "packaging\build"
$BundleDir   = Join-Path $DistDir "iatexto-api"

# Mensagens no mesmo formato do restante do build.
function Write-Info($Msg) { Write-Host "    $Msg" -ForegroundColor Gray }
function Die($Msg)        { Write-Host "    X $Msg" -ForegroundColor Red; exit 1 }

# Chama um executável que escreve progresso no stderr sem que o PowerShell
# 5.1 trate cada linha como erro; devolve as linhas e o código de saída.
function Invoke-NativeCapture {
    param(
        [Parameter(Mandatory)][string]$ExePath,
        [Parameter(Mandatory)][string[]]$ArgList
    )
    $prevEAP = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        $output = & $ExePath @ArgList 2>&1 | ForEach-Object { "$_" }
        return @{ Output = $output; ExitCode = $LASTEXITCODE }
    } finally {
        $ErrorActionPreference = $prevEAP
    }
}

# Confere o ambiente virtual, o PyInstaller e a versão do torch. O torch
# embarcado é a variante CPU da versão fixada; a variante CUDA que o app
# baixa para a GPU tem a mesma versão, e outra versão quebraria essa troca.
function Test-Environment {
    if (-not (Test-Path $PyExe)) {
        Die "Ambiente virtual ausente em $PyExe. Rode 'cd iatexto; python -m venv .venv; .\.venv\Scripts\pip install -e .'."
    }
    if (-not (Test-Path $Pyinstaller)) {
        Die "pyinstaller.exe ausente em $Pyinstaller. Rode '.\.venv\Scripts\pip install pyinstaller'."
    }
    $raw = Get-Content $Pyproject -Raw
    if ($raw -notmatch '"torch==([^"]+)"') { Die "Não achei a versão fixa do torch (torch==X) em $Pyproject." }
    $torchPin = $Matches[1]
    $res = Invoke-NativeCapture -ExePath $PyExe -ArgList @("-c", "import torch; print(torch.__version__ if torch.version.cuda is None else 'cuda')")
    $torchVenv = "$($res.Output | Select-Object -Last 1)".Trim()
    if ($res.ExitCode -ne 0 -or $torchVenv -ne "$torchPin+cpu") {
        Die ("O ambiente tem torch '$torchVenv', esperado '$torchPin+cpu'. Rode " +
             "'.\.venv\Scripts\pip install torch==$torchPin --index-url https://download.pytorch.org/whl/cpu'.")
    }
    Write-Info "torch $torchVenv (fixado no pyproject.toml)"
}

# Roda o PyInstaller a partir de uma pasta limpa, para nenhum arquivo de um
# build anterior entrar no novo.
function Invoke-Build {
    if (Test-Path $WorkDir) { Remove-Item -Recurse -Force $WorkDir }
    if (Test-Path $DistDir) { Remove-Item -Recurse -Force $DistDir }
    Write-Info "limpei packaging\{build,dist}"
    Push-Location $BackendDir
    try {
        $res = Invoke-NativeCapture -ExePath $Pyinstaller -ArgList @(
            "packaging\iatexto-api.spec", "--noconfirm",
            "--distpath", $DistDir, "--workpath", $WorkDir
        )
    } finally {
        Pop-Location
    }
    if ($res.ExitCode -ne 0) {
        if ($res.Output) { $res.Output | Select-Object -Last 40 | ForEach-Object { Write-Info $_ } }
        Die "PyInstaller falhou (saída $($res.ExitCode))."
    }
    if ($res.Output) { $res.Output | Select-Object -Last 6 | ForEach-Object { Write-Info $_ } }
}

# Confere o resultado: executável presente e torch só em torch-cpu\.
function Test-Bundle {
    if (-not (Test-Path (Join-Path $BundleDir "iatexto-api.exe"))) { Die "Bundle sem o iatexto-api.exe em $BundleDir." }
    if (-not (Test-Path (Join-Path $BundleDir "torch-cpu\torch"))) { Die "Bundle sem o torch-cpu\torch (ver o bloco do PyTorch no spec)." }
    if (Test-Path (Join-Path $BundleDir "_internal\torch")) { Die "O torch entrou no _internal; ele deveria estar só em torch-cpu\." }
    $bundleSize = (Get-ChildItem $BundleDir -Recurse -File | Measure-Object Length -Sum).Sum / 1MB
    $torchSize = (Get-ChildItem (Join-Path $BundleDir "torch-cpu") -Recurse -File | Measure-Object Length -Sum).Sum / 1MB
    Write-Info ("tamanho do bundle: {0:N1} MB (torch-cpu: {1:N1} MB)" -f $bundleSize, $torchSize)
}

# Grava no bundle as versões exatas dos pacotes Python usados no build.
function Write-Versions {
    $res = Invoke-NativeCapture -ExePath $PyExe -ArgList @("-m", "pip", "freeze", "--exclude-editable")
    if ($res.ExitCode -ne 0) { Die "pip freeze falhou (saída $($res.ExitCode))." }
    $destino = Join-Path $BundleDir "versoes-python.txt"
    [System.IO.File]::WriteAllLines($destino, [string[]]$res.Output, (New-Object System.Text.UTF8Encoding $false))
    Write-Info "versões dos pacotes: $destino"
}

# Reúne no bundle as licenças das bibliotecas Python embarcadas.
function Write-Licenses {
    $res = Invoke-NativeCapture -ExePath $PyExe -ArgList @(
        (Join-Path $PSScriptRoot "licencas_terceiros.py"), (Join-Path $BundleDir "licencas-python")
    )
    if ($res.ExitCode -ne 0) { Die "A coleta das licenças falhou: $($res.Output | Select-Object -Last 3)" }
    Write-Info "licenças: $($res.Output | Select-Object -Last 1)"
}

Test-Environment
if ($CheckOnly) { exit 0 }
Invoke-Build
Test-Bundle
Write-Versions
Write-Licenses
exit 0
