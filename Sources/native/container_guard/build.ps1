# Run from PowerShell 7 with MSVC x64 and a Windows 10 or later SDK.
[CmdletBinding(DefaultParameterSetName='Image')]
param(
    [Parameter(Mandatory)][string]$Vendor,
    [Parameter(Mandatory, ParameterSetName='Image')][string]$Image,
    [Parameter(Mandatory, ParameterSetName='Image')][string]$Loader,
    [Parameter(Mandatory, ParameterSetName='Image')][string]$OutDir,
    [switch]$R10,
    [Parameter(Mandatory, ParameterSetName='Test')][switch]$SelfTest,
    [Parameter(ParameterSetName='Test')][string]$RejectImage,
    [string]$VC=$env:VCToolsInstallDir,
    [string]$Kit="${env:ProgramFiles(x86)}\Windows Kits\10",
    [string]$Version
)
$ErrorActionPreference='Stop'
$mh=(Resolve-Path -LiteralPath $Vendor).Path
if (-not $VC) {
    $locator="${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
    $tools = & $locator -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
    if (-not $tools) { throw 'MSVC x64 tools not found' }
    $VC=(Get-ChildItem -LiteralPath "$tools\VC\Tools\MSVC" -Directory |
        Sort-Object {[version]$_.Name} -Descending | Select-Object -First 1).FullName
}
if (-not $Version) {
    $Version=(Get-ChildItem -LiteralPath "$Kit\Include" -Directory |
        Where-Object { $_.Name -match '^10\.0\.\d+\.\d+$' } |
        Sort-Object {[version]$_.Name} -Descending | Select-Object -First 1).Name
}
$options=@('--vendor',$mh)
if ($R10) { $options+='--r10' }
if ($SelfTest) {
    $options+='--self-test'
    if ($RejectImage) { $options+=@('--reject-image',(Resolve-Path -LiteralPath $RejectImage).Path) }
} else {
    $options+=@('--exe',(Resolve-Path -LiteralPath $Image).Path,'--loader',(Resolve-Path -LiteralPath $Loader).Path,'--out',$OutDir)
}
$bin="$VC\bin\Hostx64\x64"
foreach ($path in @("$bin\cl.exe","$VC\include\atomic","$Kit\Include\$Version\um\Windows.h",
                    "$Kit\Include\$Version\ucrt\stdio.h","$mh\include\MinHook.h","$mh\LICENSE.txt")) {
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "Missing $path" }
}
$saved=@($env:PATH,$env:INCLUDE,$env:LIB)
try {
    $env:PATH="$bin;$Kit\bin\$Version\x64;$env:SystemRoot\System32;"+$env:PATH
    $env:INCLUDE="$VC\include;$Kit\Include\$Version\ucrt;$Kit\Include\$Version\shared;$Kit\Include\$Version\um;$Kit\Include\$Version\winrt"
    $env:LIB="$VC\lib\x64;$Kit\Lib\$Version\ucrt\x64;$Kit\Lib\$Version\um\x64"
    python -I -B "$PSScriptRoot\build.py" @options
    if ($LASTEXITCODE) {throw 'Build or offline verification failed'}
} finally {
    $env:PATH,$env:INCLUDE,$env:LIB=$saved
}
