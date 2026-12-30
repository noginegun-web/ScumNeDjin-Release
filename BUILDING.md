# Building ScumNeDjin

The [Windows build instructions](BUILD.md) describe how to turn this source tree
into an installable kit. Follow [README.md](README.md) to install that kit.

For local checks, run `python -I -B scripts/check-source.py` with Python 3.11+
and Node.js. Then run `dotnet build Sources/src/ScumWarden.Server/ScumWarden.Server.csproj -c Release`
with the .NET 8 SDK. To run the native tests, open an x64 MSVC developer prompt
on Windows with PowerShell 7.2+, `pefile==2024.8.26` and `lupa==2.8` installed.
Run `python -I -B scripts/test-native.py`.
It downloads the pinned MinHook sources into temporary storage and checks all
14 files against the lock. These checks do not start SCUM or test gameplay.

Keep the kit file list in `SOURCE-FILES.json` separate from repository-only
files. Before submitting changes, read [CONTRIBUTING.md](CONTRIBUTING.md).
