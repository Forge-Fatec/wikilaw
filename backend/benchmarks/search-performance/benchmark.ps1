[CmdletBinding()]
param(
    [Parameter(Mandatory)] [uri] $BaseUrl,
    [Parameter(Mandatory)] [pscredential] $Credential,
    [Parameter(Mandatory)] [string] $OutputPath,
    [string] $BaselinePath,
    [ValidateRange(1, 1000)] [int] $Samples = 30,
    [ValidateRange(1, 100)] [int] $Warmup = 5,
    [ValidateRange(1, 60000)] [int] $MaxP95Ms
)

$ErrorActionPreference = 'Stop'
$api = $BaseUrl.AbsoluteUri.TrimEnd('/')
$casos = [ordered]@{
    'decisoes_seletiva' = 'decisoes?termo=negativa%C3%A7%C3%A3o%20decad%C3%AAncia&pagina=0&tamanho=100'
    'decisoes_ampla' = 'decisoes?termo=dano%20moral&pagina=1&tamanho=100'
    'decisoes_recorte' = 'decisoes?termo=dano&fonte=TJDFT&tribunal=TJDFT&dataDe=2022-01-01&dataAte=2025-12-31&pagina=0&tamanho=100'
    'decisoes_sem_termo' = 'decisoes?fonte=TJDFT&tribunal=TJDFT&dataDe=2022-01-01&dataAte=2025-12-31&pagina=0&tamanho=100'
    'precedentes' = 'precedentes?termo=imprescritibilidade&pagina=0&tamanho=100'
    'doutrina' = 'doutrina?termo=controle%20difuso&pagina=0&tamanho=100'
    'sem_resultados' = 'decisoes?termo=julgamentoinexistente&pagina=0&tamanho=100'
}

$csrf = Invoke-RestMethod "$api/api/auth/csrf" -SessionVariable sessao -TimeoutSec 30
$login = @{
    login = $Credential.UserName
    senha = $Credential.GetNetworkCredential().Password
} | ConvertTo-Json -Compress
Invoke-RestMethod "$api/api/auth/login" -Method Post -WebSession $sessao -ContentType 'application/json' `
    -Headers @{ 'X-XSRF-TOKEN' = $csrf.token } -Body $login -TimeoutSec 30 | Out-Null

function Get-Percentil([double[]] $Valores, [double] $Percentil) {
    $ordem = $Valores | Sort-Object
    $indice = [int][Math]::Ceiling($ordem.Count * $Percentil) - 1
    [Math]::Round($ordem[$indice], 2)
}

$medicoes = @{}
foreach ($nome in $casos.Keys) {
    $medicoes[$nome] = [System.Collections.Generic.List[double]]::new()
}
$assinaturas = @{}
$totais = @{}

for ($rodada = 0; $rodada -lt ($Warmup + $Samples); $rodada++) {
    foreach ($nome in $casos.Keys) {
        $cronometro = [Diagnostics.Stopwatch]::StartNew()
        $resposta = Invoke-WebRequest "$api/api/documentos/$($casos[$nome])" -WebSession $sessao -TimeoutSec 30
        $cronometro.Stop()
        $json = $resposta.Content | ConvertFrom-Json
        if ($null -eq $json.total -or $null -eq $json.itens) {
            throw "A consulta $nome não devolveu uma página de documentos."
        }
        $hash = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData(
            [Text.Encoding]::UTF8.GetBytes($resposta.Content)))
        if ($assinaturas.ContainsKey($nome) -and $assinaturas[$nome] -ne $hash) {
            throw "A resposta de $nome mudou durante a medição. Use um banco sem escritas concorrentes."
        }
        $assinaturas[$nome] = $hash
        $totais[$nome] = $json.total
        if ($rodada -ge $Warmup) {
            $medicoes[$nome].Add($cronometro.Elapsed.TotalMilliseconds)
        }
    }
}

$baseline = if ($BaselinePath) { Get-Content -LiteralPath $BaselinePath -Raw | ConvertFrom-Json -AsHashtable }
if ($baseline -and ($baseline.amostras -ne $Samples -or $baseline.aquecimento -ne $Warmup)) {
    throw 'Use o mesmo número de iterações da linha de base.'
}

$relatorio = [ordered]@{ amostras = $Samples; aquecimento = $Warmup; casos = [ordered]@{} }
$divergencias = @()
foreach ($nome in $casos.Keys) {
    $resultado = [ordered]@{
        consulta = $casos[$nome]
        total = $totais[$nome]
        sha256 = $assinaturas[$nome]
        p50Ms = Get-Percentil $medicoes[$nome].ToArray() 0.50
        p95Ms = Get-Percentil $medicoes[$nome].ToArray() 0.95
    }
    if ($baseline) {
        $antes = $baseline.casos[$nome]
        $resultado.respostaIgual = $antes.consulta -eq $resultado.consulta -and $antes.sha256 -eq $resultado.sha256
        $resultado.p95AntesMs = $antes.p95Ms
        if (-not $resultado.respostaIgual) { $divergencias += "$nome mudou a resposta" }
    }
    if ($PSBoundParameters.ContainsKey('MaxP95Ms') -and $resultado.p95Ms -gt $MaxP95Ms) {
        $divergencias += "$nome ultrapassou o p95 de ${MaxP95Ms}ms"
    }
    $relatorio.casos[$nome] = $resultado
}

$relatorio | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $OutputPath -Encoding utf8
$relatorio.casos.GetEnumerator() | ForEach-Object {
    [pscustomobject]@{
        Caso = $_.Key
        Total = $_.Value.total
        P50Ms = $_.Value.p50Ms
        P95Ms = $_.Value.p95Ms
        P95AntesMs = $_.Value.p95AntesMs
        RespostaIgual = $_.Value.respostaIgual
    }
} | Format-Table -AutoSize
if ($divergencias) { throw ($divergencias -join [Environment]::NewLine) }
