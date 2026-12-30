# Third-party notices

This repository contains project source code and configuration templates. It
does not bundle a UE4SS binary. A separately published host package may include
an unmodified UE4SS binary together with its MIT license and notice.

The managed project restores `Microsoft.Data.Sqlite` version `8.0.8` through
NuGet. Its package license and transitive dependency notices apply to the
restored artifacts. Any release that bundles a native SQLite component must
record its exact source, version and license before publication.

Game names and game-related content belong to their respective owners. They are
not licensed by this repository.

# Сторонние компоненты

В готовом комплекте в Optional находятся двоичные файлы [UE4SS 4.0.0](https://github.com/UE4SS-RE/RE-UE4SS/releases/tag/v4.0.0) и лицензия MIT. В исходниках сохранены настройки и лицензия в Optional/UE4SS-4.0.0/ue4ss/LICENSE. Настройки изменены для выделенного сервера. Список модов составлен для этой установки.

Серверное приложение использует .NET 8 и ASP.NET Core. Уведомления и лицензии находятся в Notices. Пакеты [Microsoft.Data.Sqlite](https://www.nuget.org/packages/Microsoft.Data.Sqlite/8.0.8) и [Microsoft.Data.Sqlite.Core](https://www.nuget.org/packages/Microsoft.Data.Sqlite.Core/8.0.8) версии 8.0.8 используют MIT.

SQLitePCLRaw.core, SQLitePCLRaw.bundle_e_sqlite3, SQLitePCLRaw.provider.e_sqlite3 и [SQLitePCLRaw.lib.e_sqlite3](https://www.nuget.org/packages/SQLitePCLRaw.lib.e_sqlite3/2.1.6) версии 2.1.6 распространяются на условиях Apache-2.0. Copyright 2014–2023 SourceGear, LLC. Текст лицензии находится в Notices/Apache-2.0.txt.

Гараж, защита при удалении транспорта, восстановление машин и охота используют [MinHook 1.3.4](https://github.com/TsudaKageyu/minhook/tree/c3fcafdc10146beb5919319d0683e44e3c30d537). В комплекте с готовыми DLL рядом с каждой библиотекой находится LICENSE-MINHOOK.txt с условиями MinHook и HDE. При передаче сохраните эти лицензии. Сама игра, сервер SCUM и права на их содержимое в поставку не входят.
