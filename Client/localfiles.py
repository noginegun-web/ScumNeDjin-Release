"""Local transport for SCUM/Saved/ScumNeDjin/panel-link."""
import os
from pathlib import Path
import re
import stat

import panel
from hosting import REQUEST_LIMIT, RESPONSE_LIMIT


_TEMP = re.compile(r"[a-f0-9]{32}\.tmp")
_RESPONSE = re.compile(r"[a-f0-9]{32}\.response")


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


def _read(path, limit):
    before = path.lstat()
    _check(before)
    size = before.st_size
    if size > limit:
        raise ValueError("Oversized mailbox file")
    flags = os.O_RDONLY | getattr(os, "O_BINARY", 0) | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0)
    with os.fdopen(os.open(path, flags), "rb") as stream:
        opened = os.fstat(stream.fileno())
        _check(opened)
        if not os.path.samestat(before, opened):
            raise ValueError("File replaced while opening")
        data = stream.read(size)
        after = os.fstat(stream.fileno())
        _check(after)
    if len(data) != size or after.st_size != size or after.st_mtime_ns != before.st_mtime_ns:
        raise ValueError("File changed during read")
    return data, after


class LocalFiles:
    def __init__(self, root):
        root = Path(root)
        if (not root.is_absolute() or ".." in root.parts or root.anchor.startswith(("\\\\", "//"))
                or any(":" in p or p.endswith((" ", ".")) for p in root.parts[1:])):
            raise ValueError("Choose a local SCUM folder")
        self._mail = root / "Saved" / "ScumNeDjin" / "panel-link"
        self._root_id = _directory(root)
        self._mail_id = _directory(self._mail)
        self._pending = {}
        self._requests = set()
        self._responses = {}

    def _folder(self):
        if _directory(self._mail.parents[2]) != self._root_id:
            raise ValueError("SCUM directory replaced")
        if _directory(self._mail) != self._mail_id:
            raise ValueError("Mailbox replaced")
        return self._mail

    def read(self, name, limit):
        if type(limit) is not int or limit < 0:
            raise ValueError("Invalid mailbox request")
        key = name == "access.key"
        if not key and (not _RESPONSE.fullmatch(name) or name not in self._requests):
            raise ValueError("Unknown response")
        try:
            body, identity = _read(self._folder() / name, min(limit, 64 if key else RESPONSE_LIMIT))
        except FileNotFoundError:
            if key:
                raise
            self._folder()
            return None
        if not key:
            self._responses[name] = identity
        return body

    def put(self, name, payload):
        if (not _TEMP.fullmatch(name) or not isinstance(payload, bytes)
                or not 0 < len(payload) <= REQUEST_LIMIT):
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
        if not _TEMP.fullmatch(old) or new != old[:-4] + ".request":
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
        self._requests.add(old[:-4] + ".response")

    def delete(self, name):
        if name in self._pending:
            self._owned(name).unlink()
            del self._pending[name]
            return
        before = self._responses.get(name)
        if before is None:
            raise ValueError("Not a read response")
        path = self._folder() / name
        current = path.lstat()
        _check(current)
        if (not os.path.samestat(before, current) or current.st_size != before.st_size
                or current.st_mtime_ns != before.st_mtime_ns):
            raise ValueError("Response changed")
        path.unlink()
        self._requests.remove(name)
        del self._responses[name]
