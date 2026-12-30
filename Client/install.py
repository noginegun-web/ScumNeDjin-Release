"""Install the reviewed SCUM directory. Inspection is the default, with no writes."""
from __future__ import annotations

import argparse
from contextlib import contextmanager
import getpass
import hashlib
import io
import json
import os
from pathlib import Path, PurePosixPath
import re
import secrets
import shutil
import stat
import sys
import time

BASE = Path(__file__).resolve().parent
sys.path.insert(0, str(BASE))
import panel
import secureftp

APP = "SCUM/ScumNeDjin/"
WIN = "SCUM/Binaries/Win64/"
MODS = WIN + "Mods/"
MOD = MODS + "ScumNeDjinBridge/"
GUARD = MODS + "MidwayVehicleContainer/"
RECOVERY = MODS + "MidwayVehicleRecovery/"
ACTIVE = MOD + "enabled.txt"
CONFIG = "SCUM/Saved/ScumNeDjin/configs/"
MAILBOX = MOD + "scripts/config_mailbox.lua"
RUNTIME_DIR = "Optional/UE4SS-4.0.0"
RUNTIME_ENTRY = "dwmapi.dll"
SERVER_SHA256 = "fc5f704c0ebf4fcb02e186360482f7c9ed4de7c253c847c74e1e0748970d6ed5"
SERVER_SIZE = 130812416
UE4SS_SIZE = 20713984
MINHOOK_LICENSE = "d5c2224982b0b95a16b098a561335fa93f3eaf4d0aa964b7843edb986df78dc8"
# A manifest can describe the old Lua-only package or this complete, pinned set.
# Activation and consent files are created on the destination, never imported.
NATIVE_SHA256 = {
    MOD + "native/balance-stock.dll": "5ee91f8d2edfb89b6aa93dc61ae3872d3807e137e7ff3b3eece55e4dd2fa4711",
    MOD + "native/loot-stock.dll": "d37ae817291a601c0dc0070fc5bf153971c4fced58215f0acc6038e52f2b9054",
    MOD + "native/garage-stock.dll": "e488b30842f586b6975cb64d9c7d38738ecc23e33d5ef148b9d2eb98d90afce1",
    MOD + "native/LICENSE-MINHOOK.txt": MINHOOK_LICENSE,
    MOD + "native/ScumAnimalHunt.dll": "f76b6a45daecb77e2f611f419bba4b887c357aaf8d0d6bd0b950ba0ff2b67513",
    RECOVERY + "native/vehicle_recovery.dll": "3c8238dd6c2dd7000e75a53743408a8ab5a2e1044db71d33e267c42cdae9988f",
    RECOVERY + "scripts/main.lua": "a06840d2385097893c2f8f29c85b97227642acafd34d99859a40b58459ad10f4",
    RECOVERY + "LICENSE-MINHOOK.txt": MINHOOK_LICENSE,
    GUARD + "vehicle_container_r1.dll": "0eca54e9753b9a264665081f988326f14e73d395f46b6dbf5135ea7e88af996e",
    GUARD + "LICENSE-MINHOOK.txt": MINHOOK_LICENSE,
    GUARD + "scripts/main.lua": "b9a3abe618f03691032fa7527a0b5fc57c71db4f5ded8fd9e9c4f9719cd80baa",
}
# Independent of files.json. A modified manifest must never authorize a loader.
RUNTIME_SHA256 = {
    "ue4ss/LICENSE": "99e1d8f8b7cb68e8b2313380ae3b0c8115e39dfbc443fcf21fd67ab74ce1d57e",
    "ue4ss/UE4SS.dll": "3843d81a8280096b0de3c750eebf15507e374c250dc551cbf07e7be7acc1e2ba",
    "ue4ss/UE4SS-settings.ini": "12e34ca0830f42ecbb88466a6f70064109718d7b336dd2c6c02d25cfc66f505d",
    "ue4ss/Mods/mods.txt": hashlib.sha256(b"ScumNeDjinBridge : 1\r\n").hexdigest(),
    RUNTIME_ENTRY: "21fafb3e49958e2b16721d57d5c1af3efcaaae6d91a430bb6124a67e80f5fb42",
}
RUNTIME_CONFLICTS = panel.LOADER_FILES | {
    "mods.txt", "plugins", "winhttp.dll", "dinput8.dll", "winmm.dll", "dxgi.dll",
    "xinput1_3.dll", "xinput1_4.dll", "dsound.dll", "dllmods", "ue4ss_signatures",
}
REQUIRED = {
    APP + "ScumWarden.Server.exe", APP + "e_sqlite3.dll", APP + "modules.json",
    APP + "Start-Local.cmd", APP + "wwwroot/index.html", APP + "wwwroot/panel-assets/app.js",
    APP + "wwwroot/panel-assets/host-start.js", ACTIVE, MOD + "scripts/main.lua",
    MOD + "scripts/bot_shop_json.lua", WIN + "nedjin_bridge/README.txt",
}
ASSET = re.compile(r"(?:[a-zA-Z0-9_-]+/)*[a-zA-Z0-9_-][a-zA-Z0-9._-]*"
                   r"\.(?:js|css|json|svg|png|jpg|jpeg|webp|gif|ico|woff2?)")
RESERVED = re.compile(r"(?i)(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)")
BLOCK = 128 * 1024


def allowed(name):
    if not isinstance(name, str) or len(name) > 240 or ".." in name:
        return False
    if any(RESERVED.match(part) for part in name.split("/")):
        return False
    return (name in REQUIRED or name in NATIVE_SHA256 or
            (name.startswith(CONFIG) and re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*\.json", name[len(CONFIG):])) or
            (name.startswith(APP + "wwwroot/") and ASSET.fullmatch(name[len(APP + "wwwroot/"):])) or
            (name.startswith(MOD) and re.fullmatch(r"scripts/[a-zA-Z0-9_-]+\.lua", name[len(MOD):])))


def safe_source(path):
    if panel.unsafe_path(path) or not path.is_file() or path.stat().st_nlink != 1:
        raise panel.Problem("В комплекте обнаружена ссылка или неподходящий файл.")


def checksum(stream, limit):
    digest = hashlib.sha256()
    count = 0
    while block := stream.read(BLOCK):
        count += len(block)
        if count > limit:
            raise panel.Problem("Полученный файл больше ожидаемого.")
        digest.update(block)
    if count != limit:
        raise panel.Problem("Размер полученного файла отличается от ожидаемого.")
    return digest.hexdigest()


def has_native(plan):
    entries = [(name, digest) for name, _, digest, _ in plan if name in NATIVE_SHA256]
    if entries and (len(entries) != len(NATIVE_SHA256) or dict(entries) != NATIVE_SHA256):
        raise panel.Problem("Неполный комплект гаража и защиты контейнеров или неподтверждённый SHA-256.")
    return bool(entries)


def checked_tree(folder, tree, hashes):
    parents = {p.as_posix() for name in hashes for p in PurePosixPath(name).parents}
    found = set()

    def check(directory):
        if not directory.is_dir() or panel.unsafe_path(directory):
            raise panel.Problem("Отсутствует обычная папка комплекта " + tree.name + ".")
        for path in directory.iterdir():
            name = path.relative_to(folder).as_posix()
            if name in parents:
                check(path)
            elif name in hashes:
                safe_source(path)
                found.add(name)
            else:
                raise panel.Problem("В папке " + tree.name + " есть файлы или папки вне разрешённого списка.")

    check(tree)
    if found != set(hashes):
        raise panel.Problem("Неполный комплект в папке " + tree.name + ".")
    for name in sorted(found, key=lambda n: (n in (ACTIVE, RUNTIME_ENTRY), n)):
        path = folder / name
        size = path.stat().st_size
        with path.open("rb") as stream:
            digest = checksum(stream, size)
        if digest != hashes[name].lower():
            raise panel.Problem("Ошибка SHA-256 в комплекте: " + name)
        yield name, path, digest, size


def inspect_bundle(folder, *, game_only=False, open_runtime=False):
    folder = Path(folder).absolute()
    manifest = folder / "files.json"
    safe_source(manifest)
    if manifest.stat().st_size > 2 * 1024 * 1024:
        raise panel.Problem("Слишком большой список файлов.")
    hashes = json.loads(manifest.read_text("utf-8-sig"), object_pairs_hook=panel.unique)
    required = {name for name in REQUIRED if not game_only or not name.startswith(APP)}
    if (not isinstance(hashes, dict) or not required <= hashes.keys() or len(hashes) > 4096 or
            len({name.casefold() for name in hashes}) != len(hashes)):
        raise panel.Problem("В files.json неполный или неоднозначный список файлов.")
    if game_only and (MAILBOX not in hashes or not any(name.startswith(CONFIG) for name in hashes)):
        raise panel.Problem("Для режима --game-only нужны config_mailbox.lua и стартовые настройки.")
    for name, value in hashes.items():
        if not allowed(name) or not isinstance(value, str) or not re.fullmatch("[0-9a-fA-F]{64}", value):
            raise panel.Problem("Недопустимый путь или SHA-256 в files.json.")
    plan = [entry for entry in checked_tree(folder, folder / "SCUM", hashes)
            if not (game_only and entry[0].startswith(APP))]
    if open_runtime:
        runtime = folder / RUNTIME_DIR
        plan.extend((WIN + name, path, digest, size)
                    for name, path, digest, size in checked_tree(runtime, runtime, RUNTIME_SHA256))
    if has_native(plan):
        # Stage the entire runtime before either mod is enabled. The loader
        # entry point remains last on a clean server.
        plan.sort(key=lambda row: {ACTIVE: 1, WIN + RUNTIME_ENTRY: 2}.get(row[0], 0))
    return plan


class Local:
    def __init__(self, path):
        self.root = Path(path).absolute()
        if ".." in self.root.parts or not self.root.is_dir() or panel.unsafe_path(self.root):
            raise panel.Problem("Укажите обычную локальную папку SCUM.")

    def listing(self, path):
        return panel.index(panel.local_list(path))

    def mkdir(self, path):
        if panel.unsafe_path(path.parent):
            raise panel.Problem("Обнаружена ссылка в папке установки.")
        path.mkdir()

    def upload(self, path, source):
        if panel.unsafe_path(path.parent):
            raise panel.Problem("Обнаружена ссылка в папке установки.")
        with path.open("xb") as target:
            shutil.copyfileobj(source, target, BLOCK)

    def verify(self, path, size):
        safe_source(path)
        with path.open("rb") as stream:
            return checksum(stream, size)


class Ftps:
    def __init__(self, ftp, root):
        self.ftp, self.root = ftp, root

    def listing(self, path):
        # NLST cannot establish whether a component is a directory or a link.
        rows = panel.ftp_list(self.ftp, path)
        if any(kind == "unknown" for _, kind in rows):
            raise panel.Problem("Хостинг не подтверждает типы файлов через MLSD.")
        return panel.index(rows)

    def mkdir(self, path):
        self.ftp.mkd(str(path))

    def upload(self, path, source):
        # FTPS lacks a portable create-only flag. Require a second fresh listing.
        if path.name.casefold() in self.listing(path.parent):
            raise panel.Problem("Во время загрузки появился другой файл. Установка прервана.")
        self.ftp.storbinary("STOR " + str(path), source, blocksize=BLOCK)

    def verify(self, path, size):
        result = hashlib.sha256()
        count = 0

        def consume(block):
            nonlocal count
            count += len(block)
            if count > size:
                raise panel.Problem("Хостинг вернул файл больше ожидаемого.")
            result.update(block)

        self.ftp.retrbinary("RETR " + str(path), consume, blocksize=BLOCK)
        if count != size:
            raise panel.Problem("Хостинг вернул файл другого размера.")
        return result.hexdigest()


class Sftp:
    def __init__(self, client, root):
        self.client, self.root = client, root
        for path in [*reversed(root.parents), root]:
            if not stat.S_ISDIR(client.lstat(str(path)).st_mode or 0):
                raise panel.Problem("SFTP не подтвердил обычную папку SCUM.")

    def listing(self, path):
        def rows():
            for item in self.client.listdir_iter(str(path), read_aheads=1):
                mode = item.st_mode or 0
                kind = "dir" if stat.S_ISDIR(mode) else "file" if stat.S_ISREG(mode) else "other"
                yield item.filename, kind
        return panel.index(rows())

    def mkdir(self, path):
        self.client.mkdir(str(path))

    def upload(self, path, source):
        with self.client.open(str(path), "wx") as target:
            target.set_pipelined(True)
            shutil.copyfileobj(source, target, BLOCK)

    def verify(self, path, size):
        attrs = self.client.lstat(str(path))
        if not stat.S_ISREG(attrs.st_mode or 0) or attrs.st_size != size:
            raise panel.Problem("SFTP не подтвердил тип и размер файла.")
        with self.client.open(str(path), "rb") as stream:
            return checksum(stream, size)


@contextmanager
def remote(args, password):
    root = PurePosixPath(args.root)
    port = args.port if args.port is not None else (22 if args.protocol == "sftp" else 21)
    if (root.anchor != "/" or ".." in root.parts or "\\" in args.root or
            not 0 < port <= 65535 or not args.host or not args.user or not password or
            any(c in args.host for c in "/\\@ ") or
            any(ord(c) < 32 or ord(c) == 127 for c in args.root + args.host + args.user + password)):
        raise panel.Problem("Проверьте адрес хостинга и абсолютный путь к папке SCUM.")
    if args.protocol == "ftps":
        client = secureftp.factory(args.ca, timeout=15, local_ip=getattr(args, "local_ip", ""))
        try:
            client.connect(args.host, port)
            client.login(args.user, password, secure=True)
            client.prot_p()
            yield Ftps(client, root)
        finally:
            client.close()
    elif args.protocol == "sftp" and args.known_hosts:
        try:
            import paramiko
        except ImportError:
            raise panel.Problem("Для SFTP нужен Paramiko в этом окружении Python.") from None
        with paramiko.SSHClient() as ssh:
            ssh.load_host_keys(str(args.known_hosts))
            ssh.set_missing_host_key_policy(paramiko.RejectPolicy())
            ssh.connect(args.host, port=port, username=args.user, password=password, timeout=15,
                        auth_timeout=15, banner_timeout=15, channel_timeout=15,
                        allow_agent=False, look_for_keys=False)
            with ssh.open_sftp() as sftp:
                channel = sftp.get_channel()
                channel.settimeout(15)
                yield Sftp(sftp, root)
                if not channel.closed:
                    channel.shutdown_write()
                    until = time.monotonic() + 0.5
                    while not channel.closed and time.monotonic() < until:
                        time.sleep(0.01)
    else:
        raise panel.Problem("Используйте FTPS или SFTP с проверенными ключами сервера.")


def check_runtime_conflicts(binaries, *, staged=False):
    for key in binaries:
        if staged and key in ("ue4ss", "nedjin_bridge"):
            continue
        if key in RUNTIME_CONFLICTS or key.startswith("ue4ss") or key.endswith(".asi"):
            raise panel.Problem("В Win64 найден возможный загрузчик или папка модов (" + key +
                                "). Для установки UE4SS нужна чистая папка сервера.")


def preflight(target, *, open_runtime=False, native=False):
    """Return the existing Mods directory, or None if it must be created."""
    _, existing = _destination(target, open_runtime, native)
    return existing


def _destination(target, open_runtime, native):
    def expect(rows, name, kind="dir"):
        if rows.get(name.casefold()) != (name, kind):
            raise panel.Problem("Не подтверждён путь или тип объекта " + name + ".")

    def clear(rows, *names):
        for name in names:
            if name.casefold() in rows:
                raise panel.Problem("Обнаружен существующий " + name + ". Установка остановлена.")

    def existing_mods(parent, rows):
        if "mods" not in rows:
            return None
        name, kind = rows["mods"]
        if not name.isascii() or kind != "dir":
            raise panel.Problem("Не подтверждена обычная папка Mods.")
        directory = parent / name
        installed = target.listing(directory)
        clear(installed, "ScumNeDjinBridge")
        if native:
            clear(installed, "MidwayVehicleContainer", "MidwayVehicleRecovery")
        return directory

    root = target.root
    base = target.listing(root)
    expect(base, "Binaries")
    expect(base, "Saved")
    clear(base, "ScumNeDjin")
    clear(target.listing(root / "Saved"), "ScumNeDjin")
    expect(target.listing(root / "Binaries"), "Win64")
    win = root / "Binaries" / "Win64"
    binaries = target.listing(win)
    expect(binaries, "SCUMServer.exe", "file")
    clear(binaries, "ScumNeDjin", "nedjin_bridge", "ScumNeDjinBridge")
    if native:
        clear(binaries, "MidwayVehicleContainer", "MidwayVehicleRecovery")
        if target.verify(win / "SCUMServer.exe", SERVER_SIZE) != SERVER_SHA256:
            raise panel.Problem("SCUMServer.exe не совпадает с проверенным образом для гаража и защиты контейнеров.")
    if open_runtime:
        check_runtime_conflicts(binaries)
        return win / "ue4ss" / "Mods", None
    direct = existing_mods(win, binaries)
    nested, other, location = None, {}, None
    if "ue4ss" in binaries:
        name, kind = binaries["ue4ss"]
        if not name.isascii() or kind != "dir":
            raise panel.Problem("Проверьте каталог UE4SS.")
        location = win / name
        other = target.listing(location)
        nested = existing_mods(location, other)
        if nested is not None and "ue4ss.dll" in other:
            dll, kind = other["ue4ss.dll"]
            if not dll.isascii() or kind != "file":
                raise panel.Problem("В папке UE4SS вместо UE4SS.dll обнаружена ссылка или каталог.")
            if direct is not None:
                raise panel.Problem("Найдены две папки модов, Win64/Mods и Win64/ue4ss/Mods. "
                                    "Уточните у хостера, какую папку использует загрузчик. Записи не было.")
            if not native:
                return nested, nested
    if native:
        if direct is not None and nested is not None:
            raise panel.Problem("Обнаружены две папки модов, Win64/Mods и Win64/ue4ss/Mods.")
        loaders = [(directory, files["ue4ss.dll"]) for directory, files in ((win, binaries), (location, other))
                   if "ue4ss.dll" in files]
        if len(loaders) != 1:
            raise panel.Problem("Нужна единственная открытая UE4SS 4.0.0. Для чистого сервера выберите --open-runtime.")
        parent, (name, kind) = loaders[0]
        if (kind != "file" or not name.isascii() or
                target.verify(parent / name, UE4SS_SIZE) != RUNTIME_SHA256["ue4ss/UE4SS.dll"]):
            raise panel.Problem("Не подтверждён файл установленной UE4SS.dll версии 4.0.0.")
        existing = direct or nested
        if existing and existing.parent != parent:
            raise panel.Problem("Папка Mods и UE4SS.dll находятся в разных каталогах. Уточните путь у хостера.")
        return existing or parent / "Mods", existing
    return direct or win / "Mods", direct


def native_markers(mods):
    timestamp = int(time.time())
    if not 1798063080 <= timestamp <= 4102444800:
        raise panel.Problem("Проверьте системное время для согласия на защиту контейнеров.")
    guard = mods / "MidwayVehicleContainer"
    return (
        (mods / "MidwayVehicleRecovery/config.txt", b"ENABLE_VEHICLE_RECOVERY=1\n"),
        (mods / "ScumNeDjinBridge/native/garage.enabled", b"GARAGE-STOCK-1\n"),
        (guard / "guard.flag", f"I_ACCEPT_CONTAINER_GUARD_STOCK_FC5F704C {timestamp}\n".encode("ascii")),
        (guard / "enabled.txt", b""),
    )


def activate_native(target, markers, known, report):
    for path, _ in markers:
        if path.parent not in known or path.name.casefold() in target.listing(path.parent):
            raise panel.Problem("Путь активации модуля занят или не подтверждён. Перезапись запрещена.")
    for path, content in markers:
        if path.name.casefold() in target.listing(path.parent):
            raise panel.Problem("При установке появился чужой файл активации. Перезапись запрещена.")
        target.upload(path, io.BytesIO(content))
        if (target.listing(path.parent).get(path.name.casefold()) != (path.name, "file") or
                target.verify(path, len(content)) != hashlib.sha256(content).hexdigest()):
            raise panel.Problem("Не удалось подтвердить записанный файл " + path.name)
        report("Проверен файл активации " + path.relative_to(target.root).as_posix())


def install(target, plan, *, write=False, report=print, open_runtime=False):
    plan = list(plan)
    native = has_native(plan)
    if open_runtime or native or write:
        # A GUI confirmation may be separated from inspection by several minutes.
        # Revalidate the complete source tree, including exact order and fixed hashes.
        marker = next((path for name, path, _, _ in plan if name == ACTIVE), None)
        if marker is None or len(marker.parents) < len(PurePosixPath(ACTIVE).parts):
            raise panel.Problem("В комплекте отсутствует мод ScumNeDjinBridge.")
        folder = marker.parents[len(PurePosixPath(ACTIVE).parts) - 1]
        game_only = not any(name.startswith(APP) for name, *_ in plan)
        if plan != inspect_bundle(folder, game_only=game_only, open_runtime=open_runtime):
            raise panel.Problem("Изменился состав установки. Записи не было.")
    elif any(not allowed(name) for name, *_ in plan):
        raise panel.Problem("Недопустимый путь для записи. Установка UE4SS требует --open-runtime.")
    if native:
        report("Проверяю SCUMServer.exe и UE4SS для шести библиотек. Ключ --install подтверждает установку "
               "гаража, защиты контейнеров, восстановления транспорта, чтения сохранения и охоты. "
               "События охоты включаются отдельно в настройках.")
    mods, existing = _destination(target, open_runtime, native)
    root = target.root
    win = root / "Binaries" / "Win64"
    markers = native_markers(mods) if native else ()
    total = sum(size for _, _, _, size in plan)
    report(f"Проверено файлов комплекта: {len(plan)}. Объём: {total:,} байт.")
    if open_runtime:
        report("Проверен UE4SS 4.0.0 для Windows. Устанавливайте только с разрешения хостера.")
    report("Мод устанавливается в SCUM/" + mods.relative_to(root).as_posix() + "/ScumNeDjinBridge.")
    if not write:
        report("Структура SCUM проверена. Записи не было. Права на запуск и состояние игры не проверяются.")
        return
    known = {root, root / "Binaries", root / "Saved", win}
    if native and not open_runtime:
        known.add(mods.parent)
    if existing is not None:
        known.update((existing.parent, existing))
    production = any(name == MOD + "scripts/operator.lua" for name, *_ in plan)
    for index, (name, source, digest, size) in enumerate(plan, 1):
        if name.startswith(MODS):
            path = mods / name[len(MODS):]
        else:
            path = root.joinpath(*PurePosixPath(name).parts[1:])
        destination = "SCUM/" + path.relative_to(root).as_posix()
        for directory in reversed(path.parents):
            if directory in known or root not in directory.parents:
                continue
            if directory.name.casefold() in target.listing(directory.parent):
                raise panel.Problem("Папка назначения уже существует. Проверьте незавершённую установку.")
            target.mkdir(directory)
            if target.listing(directory):
                raise panel.Problem("Новая папка неожиданно содержит файлы.")
            known.add(directory)
        if path.parent not in known:
            raise panel.Problem("Не подтверждена папка назначения.")
        if production and name == ACTIVE:
            # Create these once, before the activation marker or loader is written.
            # No permission to spawn external processes is needed inside the game.
            runtime = root / "Saved" / "ScumNeDjin"
            bridge = mods / "ScumNeDjinBridge"
            for subdir in (runtime / "state", runtime / "state/configs", runtime / "lang",
                           runtime / "logs", bridge / "state", bridge / "state/animal-hunt",
                           bridge / "state/animal-hunt/receipts"):
                if subdir.parent not in known or subdir.name.casefold() in target.listing(subdir.parent):
                    raise panel.Problem("Каталог состояния уже занят или не подтверждён.")
                target.mkdir(subdir)
                if target.listing(subdir):
                    raise panel.Problem("Неожиданные файлы в новом каталоге состояния.")
                known.add(subdir)
            identity = runtime / "state/installation.id"
            data = secrets.token_hex(16).encode("ascii")
            target.upload(identity, io.BytesIO(data))
            if target.verify(identity, len(data)) != hashlib.sha256(data).hexdigest():
                raise panel.Problem("Не удалось подтвердить идентификатор установки.")
        if native and name == ACTIVE:
            if path.name.casefold() in target.listing(path.parent):
                raise panel.Problem("Появился чужой файл активации основного модуля.")
            activate_native(target, markers, known, report)
        listing = target.listing(path.parent)
        if open_runtime and name == WIN + RUNTIME_ENTRY:
            check_runtime_conflicts(listing, staged=True)
        if path.name.casefold() in listing:
            raise panel.Problem("Путь уже занят. Перезапись запрещена.")
        safe_source(source)
        report(f"[{index}/{len(plan)}] {destination}")
        with source.open("rb") as stream:
            if checksum(stream, size) != digest:
                raise panel.Problem("Комплект изменился после проверки.")
            stream.seek(0)
            target.upload(path, stream)
        if target.verify(path, size) != digest:
            raise panel.Problem("Не совпала сумма SHA-256 после записи " + destination)
        report(f"[{index}/{len(plan)}] SHA-256 совпал")
    if native:
        report("Перед запуском дождитесь следующей секунды на часах сервера. "
               "Время guard.flag и время его записи должны быть раньше запуска процесса.")
    report("Все файлы перечитаны и проверены. Запуск панели и работа моста в игре ещё не проверены.")


def main():
    cli = argparse.ArgumentParser(description="Первая установка ScumNeDjin на чистый сервер SCUM.",
                                  allow_abbrev=False)
    sub = cli.add_subparsers(dest="protocol", required=True)
    for mode in ("local", "ftps", "sftp"):
        command = sub.add_parser(mode, allow_abbrev=False)
        if mode != "local":
            command.add_argument("host")
            command.add_argument("--user", required=True)
            command.add_argument("--port", type=int)
            if mode == "sftp":
                command.add_argument("--known-hosts", type=Path, required=True)
            else:
                command.add_argument("--ca", type=Path)
        command.add_argument("root", help="Папка SCUM, в которой находятся Binaries и Saved.")
        command.add_argument("--game-only", action="store_true",
                             help="Только мод, канал связи и настройки, без отдельной программы на сервере.")
        command.add_argument("--open-runtime", action="store_true",
                             help="Добавить UE4SS 4.0.0 на чистый сервер Windows с разрешения хостера.")
        command.add_argument("--install", action="store_true",
                             help="Сервер остановлен, хостер разрешил установку. Подтверждаю запись файлов "
                                  "и согласие владельца на включение модулей гаража, защиты транспорта и "
                                  "чтения сохранений, если они входят в комплект.")
    args = cli.parse_args()
    try:
        plan = inspect_bundle(BASE.parent, game_only=args.game_only, open_runtime=args.open_runtime)
        if args.install:
            print("Установка на остановленный сервер. Не изменяйте файлы параллельно.", flush=True)
        if args.protocol == "local":
            install(Local(args.root), plan, write=args.install, open_runtime=args.open_runtime)
        else:
            if not sys.stdin.isatty():
                raise panel.Problem("Пароль вводится только через терминал.")
            with remote(args, getpass.getpass("Пароль доступа к файлам хостинга: ")) as target:
                install(target, plan, write=args.install, open_runtime=args.open_runtime)
    except (Exception, KeyboardInterrupt) as error:
        print(str(error) if isinstance(error, panel.Problem) else
              "Операция остановлена. Проверьте комплект, путь и права доступа.", file=sys.stderr)
        if args.install:
            print("Не запускайте сервер после неполной установки. Ничего не удалено. "
                  "Сверьте последний шаг и files.json, восстановите исходное состояние из копии "
                  "через панель хостинга. Не повторяйте загрузку поверх файлов.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
