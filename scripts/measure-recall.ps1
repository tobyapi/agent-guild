# Run from a fresh PowerShell process. No automatic retry and no overwrite.
param(
    [Parameter(Mandatory)][string]$Dataset,
    [Parameter(Mandatory)][ValidatePattern('^[A-Fa-f0-9]{64}$')][string]$Sha256,
    [Parameter(Mandatory)][string]$ResultFile
)
$ErrorActionPreference = 'Stop'
$env:RECALL_INPUT = (Resolve-Path -LiteralPath $Dataset).ProviderPath
$env:RECALL_OUTPUT = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($ResultFile)
if (Test-Path -LiteralPath $env:RECALL_OUTPUT) { throw 'Result file already exists.' }
if ((Get-FileHash -LiteralPath $env:RECALL_INPUT -Algorithm SHA256).Hash -ne $Sha256) {
    throw 'Dataset SHA256 mismatch.'
}
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$env:CARGO_NET_OFFLINE = 'true'
cargo test --manifest-path src-tauri/Cargo.toml --release --lib infrastructure::sqlite::memory::recall::measure::measure_recall -- --exact --ignored --nocapture
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
if (!(Test-Path -LiteralPath $env:RECALL_OUTPUT -PathType Leaf)) { throw 'No result produced.' }
