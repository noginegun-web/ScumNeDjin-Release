# PowerShell 7.2+, x64 MSVC and the Windows SDK. No network or running game required.
[CmdletBinding(DefaultParameterSetName='Package')]
param(
    [Parameter(Mandatory)][string]$MinHook,
    [Parameter(Mandatory, ParameterSetName='Check')][switch]$CheckOnly,
    [Parameter(Mandatory, ParameterSetName='Package')][string]$Output
)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
$MinHook=(Resolve-Path -LiteralPath $MinHook).Path
# Byte-exact upstream TsudaKageyu/minhook v1.3.4, including HDE and the license.
$files='include/MinHook.h','src/buffer.c','src/buffer.h','src/hook.c','src/trampoline.c',
       'src/trampoline.h','src/hde/hde64.c','src/hde/hde64.h','src/hde/table64.h',
       'src/hde/pstdint.h','src/hde/hde32.h','src/hde/hde32.c','src/hde/table32.h','LICENSE.txt'
$hashes=foreach($file in $files){
    (Get-FileHash -LiteralPath (Join-Path $MinHook $file) -Algorithm SHA256).Hash
}
$hash=[Security.Cryptography.SHA256]::HashData([Text.Encoding]::ASCII.GetBytes(($hashes -join '')))
if([Convert]::ToHexString($hash) -cne '857FF48B4A9EBFB0C8E6645AC35C5634D0182CC8773CC10767E429CE806C6995'){
    throw 'Expected unmodified MinHook 1.3.4 including original line endings and LICENSE.txt.'
}
if($CheckOnly -and !$env:AGENT_TEST_TEMP){throw 'Use an isolated test directory.'}
if(!$CheckOnly){
    $Output=[IO.Path]::GetFullPath($Output,$PWD.Path)
    if(Test-Path -LiteralPath $Output){throw 'Choose a new output directory.'}
}
if($env:VSCMD_ARG_TGT_ARCH -ne 'x64'){
    $vswhere=Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) 'Microsoft Visual Studio\Installer\vswhere.exe'
    $vs=& $vswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
    if(!$vs){throw 'Install x64 MSVC and the Windows SDK.'}
    # Configure x64 tools directly so a non-interactive shell does not depend
    # on the batch / AutoRun environment or a pre-existing Windows SDK path.
    $version=(Get-Content -LiteralPath (Join-Path $vs 'VC\Auxiliary\Build\Microsoft.VCToolsVersion.default.txt') -Raw).Trim()
    $msvc=Join-Path $vs "VC\Tools\MSVC\$version"
    $kits=(Get-ItemProperty -LiteralPath 'HKLM:\SOFTWARE\Microsoft\Windows Kits\Installed Roots' -Name KitsRoot10).KitsRoot10
    $sdk=Get-ChildItem -LiteralPath (Join-Path $kits 'Include') -Directory | Where-Object {
        $_.Name -match '^10\.0\.\d+\.0$' -and
        (Test-Path -LiteralPath (Join-Path $_.FullName 'ucrt\stddef.h')) -and
        (Test-Path -LiteralPath (Join-Path $kits "Lib\$($_.Name)\um\x64\bcrypt.lib"))
    } | Sort-Object {[version]$_.Name} -Descending | Select-Object -First 1 -ExpandProperty Name
    if(!$sdk){throw 'Windows SDK x64 not found.'}
    $env:PATH="$msvc\bin\Hostx64\x64;$kits\bin\$sdk\x64;$env:PATH"
    $env:INCLUDE="$msvc\include;$kits\Include\$sdk\ucrt;$kits\Include\$sdk\shared;$kits\Include\$sdk\um"
    $env:LIB="$msvc\lib\x64;$kits\Lib\$sdk\ucrt\x64;$kits\Lib\$sdk\um\x64"
}
$base=if($CheckOnly){$env:AGENT_TEST_TEMP}else{[IO.Path]::GetTempPath()}
$build=Join-Path $base ('animal-hunt-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $build | Out-Null
Push-Location -LiteralPath $build
try {
    $flags='/nologo','/O2','/MT','/GS','/guard:cf','/utf-8'
    $cpp='/std:c++20','/EHsc','/W4'
    $sources=foreach($file in 'src/buffer.c','src/hook.c','src/trampoline.c','src/hde/hde64.c'){Join-Path $MinHook $file}
    & cl.exe @flags /c @sources
    if($LASTEXITCODE){throw 'MinHook compilation failed.'}
    $libs='hook.obj','buffer.obj','trampoline.obj','hde64.obj','bcrypt.lib','psapi.lib'
    & cl.exe @flags @cpp /LD "/I$MinHook\include" (Join-Path $PSScriptRoot 'animal_hunt_native.cpp') @libs /link /OUT:ScumAnimalHunt.dll /INCREMENTAL:NO /GUARD:CF /DYNAMICBASE /NXCOMPAT /Brepro
    if($LASTEXITCODE){throw 'Observer compilation failed.'}
    & cl.exe @flags @cpp "/I$MinHook\include" (Join-Path $PSScriptRoot 'native_test.cpp') @libs /link /OUT:native_test.exe /INCREMENTAL:NO /Brepro
    if($LASTEXITCODE){throw 'Offline test compilation failed.'}
    & (Join-Path $build 'native_test.exe')
    if($LASTEXITCODE){throw 'Offline checks failed.'}
    $exports=& dumpbin.exe /nologo /exports ScumAnimalHunt.dll
    if($LASTEXITCODE){throw 'Export inspection failed.'}
    foreach($name in 'AnimalHuntWorker','AnimalHuntReady','AnimalHuntValidate','AnimalHuntConsume'){
        if(!($exports -cmatch ("\s"+$name+"\s*$"))){throw "Missing export $name"}
    }
    $deps=& dumpbin.exe /nologo /dependents ScumAnimalHunt.dll
    if($LASTEXITCODE -or ($deps -match '(?i)(minhook|msvcp|vcruntime|ue4ss|lua)[\w.-]*\.dll')){
        throw 'Unexpected dynamic dependency.'
    }
    Write-Output ('ScumAnimalHunt.dll SHA256 ' + (Get-FileHash -LiteralPath 'ScumAnimalHunt.dll' -Algorithm SHA256).Hash.ToLowerInvariant())
    if(!$CheckOnly){
        $native=Join-Path $Output 'ScumNeDjinBridge\native'
        New-Item -ItemType Directory -Path $native | Out-Null
        Copy-Item -LiteralPath (Join-Path $MinHook 'LICENSE.txt') -Destination (Join-Path $native 'LICENSE-MINHOOK.txt')
        Copy-Item -LiteralPath (Join-Path $build 'ScumAnimalHunt.dll') -Destination $native
    }
    Write-Output 'Offline x64 checks passed. Server not started.'
}finally{
    Pop-Location
}
foreach($leaf in 'animal_hunt_native.obj','animal_hunt_native.lib','animal_hunt_native.exp',
                 'native_test.obj','native_test.exe','native_test.lib','native_test.exp',
                 'ScumAnimalHunt.dll','ScumAnimalHunt.exp','ScumAnimalHunt.lib','buffer.obj','hook.obj','trampoline.obj','hde64.obj'){
    $file=Join-Path $build $leaf
    if(Test-Path -LiteralPath $file){Remove-Item -LiteralPath $file}
}
[IO.Directory]::Delete($build,$false)
