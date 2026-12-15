# trocar-versao.ps1 — troca da versão do IATexto no Windows, com o app fechado.
#
# O atualizador (electron/atualizador.cjs) copia este script para a pasta
# de preparação, ao lado da pasta do app, e o lança destacado antes de
# fechar. Um programa não sobrescreve os próprios arquivos rodando: por
# isso a troca é feita aqui, depois que o app e o backend saíram.
#
# Passos, todos renomeações no mesmo disco (instantâneas, mesmo com GB):
#   1. espera o app (e o backend) saírem;
#   2. move ``userdata/`` da pasta atual para a pasta nova;
#   3. renomeia a pasta atual para a "versão anterior" (uma de mesmo nome
#      é apagada antes; a de outra versão, o app novo descarta depois);
#   4. renomeia a pasta nova para o caminho da atual (os atalhos seguem
#      valendo) e a abre;
#   5. espera a versão nova gravar a marca (backend respondeu). Se ela
#      sair sem a marca, desfaz tudo e reabre a versão anterior com
#      ``IATEXTO_ATUALIZACAO_FALHOU``.
# Uma falha em qualquer passo desfaz os anteriores.

param(
    [Parameter(Mandatory)][string]$Atual,
    [Parameter(Mandatory)][string]$Nova,
    [Parameter(Mandatory)][string]$Anterior,
    [Parameter(Mandatory)][string]$Exe,
    [Parameter(Mandatory)][int]$AppPid,
    [Parameter(Mandatory)][string]$Marca,
    [Parameter(Mandatory)][string]$Log,
    [Parameter(Mandatory)][string]$Versao,
    [string]$Backend = "iatexto-api"
)

$ErrorActionPreference = 'Stop'
$Tentativas = 60

# Linha com hora no log da troca.
function Write-Log([string]$Texto) {
    Add-Content -LiteralPath $Log -Encoding UTF8 -Value ("{0:yyyy-MM-dd HH:mm:ss} {1}" -f (Get-Date), $Texto)
}

# Move ou renomeia, tentando de novo por até um minuto: o Windows (ou o
# antivírus) pode segurar as DLLs do backend por um instante depois de
# fechar.
function Move-ComRepeticao([string]$De, [string]$Para) {
    for ($i = 1; $i -le $Tentativas; $i++) {
        try {
            Move-Item -LiteralPath $De -Destination $Para
            Write-Log "movido: $De -> $Para"
            return $true
        } catch {
            if ($i -eq $Tentativas) { Write-Log "falhou ao mover $De -> $Para : $($_.Exception.Message)" }
            Start-Sleep -Seconds 1
        }
    }
    return $false
}

# Apaga uma pasta, com as mesmas novas tentativas.
function Remove-ComRepeticao([string]$Pasta) {
    for ($i = 1; $i -le $Tentativas; $i++) {
        try {
            Remove-Item -LiteralPath $Pasta -Recurse -Force
            return $true
        } catch {
            Start-Sleep -Seconds 1
        }
    }
    return $false
}

# Espera os processos do backend que rodam de dentro de ``$Pasta`` saírem;
# passado o prazo, encerra os que sobraram (são do próprio app).
function Wait-Backend([string]$Pasta) {
    $prefixo = (Join-Path $Pasta "")
    $procs = @(Get-Process -Name $Backend -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith($prefixo, [StringComparison]::OrdinalIgnoreCase) })
    if ($procs.Count -eq 0) { return }
    $procs | Wait-Process -Timeout 30 -ErrorAction SilentlyContinue
    $procs | Where-Object { -not $_.HasExited } | Stop-Process -Force -ErrorAction SilentlyContinue
}

# Abre o exe de ``$Pasta`` com uma variável de ambiente e devolve o processo.
function Start-App([string]$Pasta, [string]$Variavel, [string]$Valor) {
    Remove-Item Env:IATEXTO_MARCA_ATUALIZACAO -ErrorAction SilentlyContinue
    Remove-Item Env:IATEXTO_ATUALIZACAO_FALHOU -ErrorAction SilentlyContinue
    Set-Item -Path "Env:$Variavel" -Value $Valor
    return Start-Process -FilePath (Join-Path $Pasta $Exe) -WorkingDirectory $Pasta -PassThru
}

# Desfaz os passos já feitos, na ordem inversa, e reabre a versão anterior.
function Undo-Troca([string[]]$Feitos) {
    Write-Log "desfazendo: $($Feitos -join ', ')"
    if ($Feitos -contains "nova") { [void](Move-ComRepeticao $Atual $Nova) }
    if ($Feitos -contains "anterior") { [void](Move-ComRepeticao $Anterior $Atual) }
    if ($Feitos -contains "dados") { [void](Move-ComRepeticao (Join-Path $Nova "userdata") (Join-Path $Atual "userdata")) }
    [void](Start-App $Atual "IATEXTO_ATUALIZACAO_FALHOU" $Versao)
    Write-Log "versão anterior reaberta"
    exit 1
}

Write-Log "troca para $Versao em $Atual"
Wait-Process -Id $AppPid -Timeout 120 -ErrorAction SilentlyContinue
if (Get-Process -Id $AppPid -ErrorAction SilentlyContinue) {
    Write-Log "o app não fechou em 2 minutos; nada foi trocado"
    exit 1
}
Wait-Backend $Atual

$feitos = @()
$dadosAtuais = Join-Path $Atual "userdata"
# Move-Item numa pasta que já existe põe uma DENTRO da outra: nunca
# juntar duas userdata (o app põe a do destino de lado antes).
if ((Test-Path -LiteralPath $dadosAtuais) -and (Test-Path -LiteralPath (Join-Path $Nova "userdata"))) {
    Write-Log "a pasta de destino já tem userdata; nada foi trocado"
    Undo-Troca $feitos
}
if (Test-Path -LiteralPath $dadosAtuais) {
    if (-not (Move-ComRepeticao $dadosAtuais (Join-Path $Nova "userdata"))) { Undo-Troca $feitos }
    $feitos += "dados"
}
if ((Test-Path -LiteralPath $Anterior) -and -not (Remove-ComRepeticao $Anterior)) {
    $Anterior = "$Anterior {0:yyyyMMdd-HHmmss}" -f (Get-Date)
}
if (-not (Move-ComRepeticao $Atual $Anterior)) { Undo-Troca $feitos }
$feitos += "anterior"
if (-not (Move-ComRepeticao $Nova $Atual)) { Undo-Troca $feitos }
$feitos += "nova"

$novo = Start-App $Atual "IATEXTO_MARCA_ATUALIZACAO" $Marca
Write-Log "versão nova aberta (pid $($novo.Id)); esperando a marca"
while (-not (Test-Path -LiteralPath $Marca)) {
    if ($novo.HasExited) {
        Write-Log "a versão nova fechou sem responder (saída $($novo.ExitCode))"
        Wait-Backend $Atual
        Undo-Troca $feitos
    }
    Start-Sleep -Seconds 1
}
Write-Log "versão nova respondeu; troca concluída"
exit 0
