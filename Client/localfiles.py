"""Local transport for Direct. The game owns all files except our pending request."""
import os
from pathlib import Path
import re
import stat

import panel


_COMMANDS = ("command.json", "managed-command.json")
_MAILBOX = {"heartbeat.json": 2048, "claimed.json": 65536, **dict.fromkeys(_COMMANDS, 65536),
            "result.json": 2 * 1024 * 1024, "managed-result.json": 2 * 1024 * 1024}
_TEMP = re.compile(r"[a-f0-9]{32}\.tmp")
_LOG = re.compile(r"(?:chat|login|vehicle_destruction)_[0-9]{14}\.log")


def _directory(path):
    if panel.unsafe_path(path):
        raise ValueError("Linked directory")
    info = path.lstat()
    if not stat.S_ISDIR(info.st_mode):
        raise ValueError("Expected a directory")
    return info.st_dev, info.st_ino


def _check(info):
    if (not stat.S_ISREG(info.st_mode) or info.st_nlink != 1
            or getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT):
        raise ValueError("Not a single regular file")


def _read(path, limit, *, journal=False):
    before = path.lstat()
    _check(before)
    size = before.st_size
    if not journal and size > limit:
        raise ValueError("Oversized mailbox file")
    # Keep UTF-16 code units aligned in a tail read.
    offset = (max(0, size - limit) + 1) & ~1
    flags = os.O_RDONLY | getattr(os, "O_BINARY", 0) | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0)
    with os.fdopen(os.open(path, flags), "rb") as stream:
        opened = os.fstat(stream.fileno())
        _check(opened)
        if not os.path.samestat(before, opened):
            raise ValueError("File replaced while opening")
        stream.seek(offset)
        data = stream.read(size - offset)
        after = os.fstat(stream.fileno())
        _check(after)
    if len(data) != size - offset or (not journal and
            (after.st_size != size or after.st_mtime_ns != before.st_mtime_ns)):
        raise ValueError("File changed during read")
    return data, offset


class LocalFiles:
    def __init__(self, root):
        root = Path(root)
        if (not root.is_absolute() or ".." in root.parts or root.anchor.startswith(("\\\\", "//"))
                or any(":" in p or p.endswith((" ", ".")) for p in root.parts[1:])):
            raise ValueError("Choose a local SCUM folder")
        self._mail = root / "Binaries" / "Win64" / "nedjin_bridge"
        self._logs = root / "Saved" / "SaveFiles" / "Logs"
        self._root_id = _directory(root)
        self._mail_id = _directory(self._mail)
        self._saved_id = _directory(root / "Saved")
        self._pending = {}

    @property
    def client(self):
        return self

    def _folder(self, *, logs=False):
        root = self._mail.parents[2]
        if _directory(root) != self._root_id:
            raise ValueError("SCUM directory replaced")
        if logs:
            if _directory(root / "Saved") != self._saved_id:
                raise ValueError("Save directory replaced")
            _directory(self._logs)
            return self._logs
        if _directory(self._mail) != self._mail_id:
            raise ValueError("Mailbox replaced")
        return self._mail

    def read(self, name, limit):
        if name not in _MAILBOX or type(limit) is not int or limit < 0:
            raise ValueError("Invalid mailbox request")
        path = self._folder() / name
        try:
            return _read(path, min(limit, _MAILBOX[name]))[0]
        except FileNotFoundError:
            return None

    def put(self, name, payload):
        if (not _TEMP.fullmatch(name) or not isinstance(payload, bytes)
                or not 0 < len(payload) <= _MAILBOX["command.json"]):
            raise ValueError("Invalid pending request")
        path = self._folder() / name
        with path.open("xb") as stream:
            created = os.fstat(stream.fileno())
            _check(created)
            stream.write(payload)
        self._pending[name] = created, payload

    def _owned(self, name):
        if name not in self._pending:
            raise ValueError("Not our pending request")
        created, payload = self._pending[name]
        path = self._folder() / name
        current = path.lstat()
        _check(current)
        if (not os.path.samestat(created, current) or current.st_size != len(payload)
                or _read(path, len(payload))[0] != payload):
            raise ValueError("Pending request changed")
        return path

    def rename(self, old, new):
        if new not in _COMMANDS:
            raise ValueError("Invalid mailbox destination")
        path = self._owned(old)
        dest = self._folder() / new
        # A second operator can publish between the busy check and this call.
        # Windows rename and POSIX link both fail if the destination exists.
        if os.name == "nt":
            path.rename(dest)
        else:
            os.link(path, dest, follow_symlinks=False)
            path.unlink()
        del self._pending[old]

    def delete(self, name):
        self._owned(name).unlink()
        del self._pending[name]

    def journal_names(self):
        with os.scandir(self._folder(logs=True)) as entries:
            for entry in entries:
                if _LOG.fullmatch(entry.name):
                    # Win32 directory enumeration does not supply a link count.
                    info = os.lstat(entry.path)
                    if stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and not (
                            getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT):
                        yield entry.name

    def journal_tail(self, name):
        from scum_logs import _TAIL
        if not _LOG.fullmatch(name):
            raise ValueError("Invalid SCUM journal")
        return _read(self._folder(logs=True) / name, _TAIL, journal=True)
