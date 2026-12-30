from ftplib import error_perm
from pathlib import PurePosixPath
import os
import stat
LIMIT=4096
LOADER_FILES = {"version.dll", "dwmapi.dll", "ue4ss.dll", "ue4ss", "mods",
                ".scum-nedjin-install-in-progress", "scumnedjin"}
class Problem(Exception):
    """Only these messages are safe for console output."""

def unique(pairs):
    data = {}
    for key, value in pairs:
        if key in data:
            raise Problem("Повторяющееся поле в JSON.")
        data[key] = value
    return data

def unsafe_path(path):
    for part in (path, *path.parents):
        info = part.lstat()
        if stat.S_ISLNK(info.st_mode) or getattr(info, "st_file_attributes", 0) & 0x400:
            return True
    return False

def index(rows):
    names = {}
    for name, kind in rows:
        key = name.casefold()
        if name in (".", ".."):
            continue
        if not key or "/" in key or "\\" in key or any(ord(c) < 32 for c in key):
            raise Problem("Неоднозначное имя в списке файлов.")
        if len(names) >= LIMIT or key in names:
            raise Problem("Слишком большой или неоднозначный список файлов.")
        names[key] = (name, kind)
    return names

def local_list(path):
    if unsafe_path(path):
        raise Problem("Проверка каталогов по ссылке запрещена.")
    with os.scandir(path) as entries:
        for entry in entries:
            info = entry.stat(follow_symlinks=False)
            mode = info.st_mode
            kind = "dir" if stat.S_ISDIR(mode) else "file" if stat.S_ISREG(mode) else "other"
            if getattr(info, "st_file_attributes", 0) & 0x400:
                kind = "other"
            yield entry.name, kind

def ftp_list(client, path):
    try:
        def parse(line):
            facts, sep, name = line.partition(" ")
            if not sep or len(rows) >= LIMIT:
                raise Problem("Не удалось разобрать список FTP.")
            attrs = dict(pair.split("=", 1) for pair in facts.lower().split(";") if "=" in pair)
            kind = attrs.get("type", "unknown")
            if kind not in ("cdir", "pdir"):
                rows.append((name, kind))
        rows = []
        client.retrlines("MLSD " + str(path), parse)
        return rows
    except error_perm as error:
        if str(error)[:3] not in ("500", "501", "502", "504"):
            raise
    # NLST does not attest file type, so the result always needs manual review.
    rows = []
    def add(line):
        if len(rows) >= LIMIT:
            raise Problem("Превышен размер списка FTP.")
        rows.append((PurePosixPath(line).name, "unknown"))
    client.retrlines("NLST " + str(path), add)
    return rows
