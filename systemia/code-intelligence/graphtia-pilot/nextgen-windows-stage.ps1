<#
Graphtia Explorer Windows host staging for NextGen.
Does not install or execute the EXE, change Windows/WSL settings,
register an MCP server, or index a workspace.
#>
[CmdletBinding()]
param(
    [ValidateSet('Probe','Stage')]
    [string]$Mode = 'Probe'
)
$ErrorActionPreference = 'Stop'
$ExpectedHash = '33aab5c061ea8a5f78d22d8d059f8d1504469ff4db96c39f7a2bfbc165c73199'
$Url = 'https://graphtia.com/api/releases/download/2d27d867-e5c1-47e3-96d6-1fa8799354b9'
$FileName = 'Graphtia-Explorer-Setup-0.1.101-build-9e6eeb2dea1b6867.exe'
$Folder = Join-Path $env:LOCALAPPDATA 'Evercraft\Engineering\GraphtiaPilot'
$Destination = Join-Path $Folder $FileName

Write-Output '=== GRAPHTIA NEXTGEN WINDOWS PILOT ==='
Write-Output "MODE=$Mode"
Write-Output "HOST=$env:COMPUTERNAME"
Write-Output "OS=$([System.Environment]::OSVersion.VersionString)"
Write-Output "DESTINATION=$Destination"
Write-Output "EXPECTED_SHA256=$ExpectedHash"
Write-Output 'SOURCE=https://graphtia.com/downloads'
Write-Output 'INSTALL_PERFORMED=FALSE'
Write-Output 'MCP_CONFIG_CHANGED=FALSE'
Write-Output 'PRODUCTION_MODIFIED=FALSE'

if ($Mode -eq 'Probe') {
    Write-Output 'DOWNLOAD_PERFORMED=FALSE'
    return
}

New-Item -ItemType Directory -Path $Folder -Force | Out-Null
$TempFile = Join-Path $Folder ('.download-' + [guid]::NewGuid().ToString('N') + '.exe')

try {
    Invoke-WebRequest -Uri $Url -OutFile $TempFile -MaximumRedirection 5 -UseBasicParsing
    $Hash = (Get-FileHash -LiteralPath $TempFile -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($Hash -ne $ExpectedHash) {
        throw "SHA256 mismatch. Actual: $Hash. Expected: $ExpectedHash"
    }
    Move-Item -LiteralPath $TempFile -Destination $Destination -Force
} finally {
    if (Test-Path -LiteralPath $TempFile) {
        Remove-Item -LiteralPath $TempFile -Force
    }
}

$Sig = Get-AuthenticodeSignature -LiteralPath $Destination
Write-Output "STAGED_EXE=$Destination"
Write-Output "SHA256_VERIFIED=$ExpectedHash"
Write-Output "AUTHENTICODE_STATUS=$($Sig.Status)"
if ($Sig.SignerCertificate) {
    Write-Output "SIGNER_SUBJECT=$($Sig.SignerCertificate.Subject)"
}
Write-Output 'INSTALL_PERFORMED=FALSE'
Write-Output 'MCP_CONFIG_CHANGED=FALSE'
Write-Output 'PRODUCTION_MODIFIED=FALSE'
Write-Output 'NEXT=Review signature, publisher and installer prompts manually. Do NOT index production or connect an agent yet.'
