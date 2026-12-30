"""Bounded reads of SCUM journals over the current hosting connection."""
from datetime import datetime, timedelta, timezone
import ftplib
from ipaddress import ip_address
from pathlib import PurePosixPath
import re
import stat
import time
import unicodedata

from hosting import Problem


_TAIL = 192 * 1024
_GROWTH = 16 * 1024
_FILE = re.compile(r"chat_([0-9]{14})\.log")
_LOGIN_FILE = re.compile(r"login_([0-9]{14})\.log")
_VEHICLE_FILE = re.compile(r"vehicle_destruction_([0-9]{14})\.log")
_LINE = re.compile(
    r"(?:(?P<stamp>[0-9]{4}\.[0-9]{2}\.[0-9]{2}-[0-9]{2}\.[0-9]{2}\.[0-9]{2}):\s*)?"
    r"'(?P<actor>[^']{1,256})'\s+'(?P<channel>[^:']{1,40}):(?P<message>.+)'")
_PRIVATE = re.compile(
    r"[/!#]\s*(?:pm|pmhistory|r|reply|whisper|tell|msg|w|лс|ответ|login|register|auth)\b|"
    r"\b(?:pass(?:wd|phrase)?|pwd|пасс|secret|token|api[_ -]?key|authorization|bearer|pin|пин)\b|"
    r"(?:://[^/\s]+:[^/\s]*@)|password|парол|(?:pass|pwd|secret|token|pin)\s*[:=]", re.I)


def _directory(cwd):
    folder = PurePosixPath(cwd)
    if (folder.anchor != "/" or ".." in folder.parts or "\\" in cwd
            or any(ord(c) < 32 or ord(c) == 127 for c in cwd)
            or tuple(part.lower() for part in folder.parts[-3:]) != ("binaries", "win64", "nedjin_bridge")):
        raise ValueError
    return folder.parents[2] / "Saved" / "SaveFiles" / "Logs"


def _journal_names(names, pattern):
    chosen = set()
    for name in names:
        match = pattern.fullmatch(name)
        if not match or name in chosen:
            continue
        try:
            stamp = datetime.strptime(match[1], "%Y%m%d%H%M%S")
        except ValueError:
            continue
        if stamp.strftime("%Y%m%d%H%M%S") == match[1]:
            chosen.add(name)
    if not chosen:
        kind = {_FILE: "чата", _LOGIN_FILE: "входов", _VEHICLE_FILE: "транспорта"}[pattern]
        raise Problem(503, f"Файл журнала {kind} SCUM пока недоступен.")
    return sorted(chosen, reverse=True)


def _offset(size):
    if type(size) is not int or size < 0:
        raise ValueError
    # Keep UTF-16 code units aligned even during a split server write.
    return (max(0, size - _TAIL) + 1) & ~1


def _ftp_names(client, directory):
    try:
        for name, facts in client.mlsd(directory):
            if facts.get("type", "").lower() == "file":
                yield name
    except ftplib.error_perm as error:
        if str(error)[:3] not in {"500", "501", "502", "504"}:
            raise
        # Older FTPS hosts can return either basenames or complete paths.
        for name in client.nlst(directory):
            yield name.removeprefix(directory + "/")


def _ftps(client, path):
    client.voidcmd("TYPE I")
    size = client.size(path)
    offset = _offset(size)
    data = bytearray()

    def collect(block):
        if len(data) + len(block) > _TAIL + _GROWTH:
            raise ValueError
        data.extend(block)

    if size:
        # Never retry a failed REST as an unbounded download.
        client.retrbinary("RETR " + path, collect, blocksize=8192, rest=offset or None)
    if len(data) < size - offset:
        raise ValueError
    return bytes(data), offset


def _journals(client, pattern):
    if hasattr(client, "journal_names"):
        return PurePosixPath(), _journal_names(client.journal_names(), pattern), type(client).journal_tail
    if hasattr(client, "retrbinary"):
        directory = _directory(client.pwd())
        return directory, _journal_names(_ftp_names(client, str(directory)), pattern), _ftps
    directory = _directory(client.getcwd())
    for parent in (directory.parents[1], directory.parent, directory):
        if not stat.S_ISDIR(client.lstat(str(parent)).st_mode or 0):
            raise ValueError
    names = (entry.filename for entry in client.listdir_attr(str(directory))
             if stat.S_ISREG(entry.st_mode or 0))
    return directory, _journal_names(names, pattern), _sftp


def _sftp(client, path):
    attrs = client.lstat(path)
    if not stat.S_ISREG(attrs.st_mode or 0):
        raise ValueError
    offset = _offset(attrs.st_size)
    if not attrs.st_size:
        return b"", 0
    with client.open(path, "rb") as stream:
        stream.seek(offset)
        data = stream.read(attrs.st_size - offset)
    if len(data) != attrs.st_size - offset:
        raise ValueError
    return data, offset


def _lines(raw, offset):
    encoding = "utf-16-le" if raw.startswith(b"\xff\xfe") or b"\n\x00" in raw or b"'\x00" in raw else "utf-8"
    lines = raw.decode(encoding, errors="replace").split("\n")
    # Never parse the first fragment of a cut line as an independent record.
    return lines[1:] if offset else lines


def _safe(value):
    cleaned = unicodedata.normalize("NFKC", value)
    return (not any(unicodedata.category(c) in {"Cf", "Cc"} for c in cleaned)
            and not _PRIVATE.search(cleaned))


def _parse(line):
    if len(line) > 4096 or "\ufffd" in line:
        return
    found = _LINE.fullmatch(line.strip().lstrip("\ufeff"))
    if not found:
        return
    stamp = found["stamp"]
    if stamp:
        try:
            # The log has no zone suffix. Interpret the server clock as UTC.
            stamp = datetime.strptime(stamp, "%Y.%m.%d-%H.%M.%S").isoformat() + "Z"
        except ValueError:
            return
    actor = found["actor"].strip()
    prefix, _, rest = actor.partition(" ")
    try:
        ip_address(prefix)
    except ValueError:
        pass
    else:
        actor = rest.strip()
    steam, sep, name = actor.partition(":")
    if not sep:
        steam, name = "", actor
    elif not re.fullmatch(r"[0-9]{16,20}", steam.strip()):
        return
    name = re.sub(r"\([0-9]+\)$", "", name.strip()).strip()
    channel = found["channel"].strip()
    message = found["message"].strip()
    if (not name or not message or not _safe(message) or not _safe(name) or
            not re.fullmatch(r"(?:global|local|squad|admin|server|system|world)(?: ?chat)?", channel, re.I)):
        return
    return {"name": name, "steamId": steam.strip(), "channel": channel, "message": message,
            "timestampUtc": stamp or "", "source": "scum"}


def chat(transport, limit):
    """Return newest public records first. The caller serializes access to transport."""
    if type(limit) is not int or not 1 <= limit <= 5000:
        raise Problem(400, "Укажите число сообщений от 1 до 5000.")
    try:
        client = transport.client
        directory, names, reader = _journals(client, _FILE)
        raw, offset = reader(client, str(directory / names[0]))
        rows = []
        for line in reversed(_lines(raw, offset)):
            item = _parse(line)
            if item:
                rows.append(item)
                if len(rows) >= limit:
                    break
        return rows
    except Problem:
        raise
    except Exception:
        raise Problem(503, "Не удалось прочитать журнал чата SCUM. Проверьте доступ к Saved/SaveFiles/Logs.") from None


_STAMP = "%Y.%m.%d-%H.%M.%S"
_LOGIN = re.compile(
    r"(?P<stamp>[0-9]{4}\.[0-9]{2}\.[0-9]{2}-[0-9]{2}\.[0-9]{2}\.[0-9]{2}):\s*"
    r"'(?:[^\s']{1,90}\s+)?(?P<steam>765611[0-9]{11})\s*:\s*(?P<name>[^']{1,200})'\s+"
    r"(?P<state>logged in|logged out|connected|disconnected)(?=$|[\s.,:])", re.I)
_NETWORK = re.compile(r"(?:[0-9]{1,3}\.){3}[0-9]{1,3}|(?:[0-9a-f]{0,4}:){2,}", re.I)
_SOURCE = "server-log"
_MAX_FILES = 32
_MAX_BYTES = 2 * 1024 * 1024


def _iso(stamp):
    return stamp.strftime("%Y-%m-%dT%H:%M:%SZ")


def _utcnow():
    return datetime.now(timezone.utc)


def _connection(line):
    if len(line) > 4096 or "\ufffd" in line:
        return
    found = _LOGIN.match(line.strip().lstrip("\ufeff"))
    if not found:
        return
    try:
        at = datetime.strptime(found["stamp"], _STAMP)
    except ValueError:
        return
    name = found["name"].strip()
    profile = re.search(r"\(([0-9]{1,19})\)$", name)
    if profile:
        name = name[:profile.start()].strip()
    if not name or not _safe(name) or _NETWORK.search(name):
        name = found["steam"]
    row = dict(at=_iso(at), type="login" if found["state"].lower() in ("logged in", "connected") else "logout",
               steamId=found["steam"], name=name)
    if profile and int(profile[1]) > 0:
        row["profileId"] = profile[1]
    return row


def _count(value, maximum):
    if not isinstance(value, str) or not re.fullmatch(r"[0-9]{1,4}", value) or not 1 <= int(value) <= maximum:
        raise Problem(400, "Проверьте размер страницы.")
    return int(value)


def _window(query):
    try:
        values = []
        for field in ("from", "until"):
            raw = query[field]
            if not isinstance(raw, str) or not re.fullmatch(
                    r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.000)?Z", raw):
                raise ValueError
            values.append(datetime.fromisoformat(raw[:-1] + "+00:00"))
        start, stop = values
        now = _utcnow()
        # A browser's local day can straddle two UTC dates or a DST transition.
        if (not timedelta(0) < stop - start <= timedelta(hours=26)
                or start < now - timedelta(days=16) or stop > now + timedelta(hours=26)):
            raise ValueError
        return start, stop
    except (ValueError, KeyError):
        raise Problem(400, "Выберите день за последние две недели.") from None


def _batches(client, directory, names, reader, deadline):
    consumed = 0
    for index, name in enumerate(names):
        if (index >= _MAX_FILES or consumed + _TAIL + _GROWTH > _MAX_BYTES
                or (index and time.monotonic() > deadline)):
            break
        raw, offset = reader(client, str(directory / name))
        consumed += len(raw)
        yield name, offset, _lines(raw, offset)


def _scan(transport, window=None, *, latest_only=False):
    """Inspect only login journals. Avoid passing raw lines or network addresses to the UI."""
    deadline = time.monotonic() + 5
    try:
        client = transport.client
        directory, names, reader = _journals(client, _LOGIN_FILE)
        if latest_only:
            names = names[:1]
        partial = False
        if window:
            start, stop = window
            begin, end = _iso(start), _iso(stop)
            # SCUM opens a new file on startup. A server started the preceding
            # day can continue appending to that same file after midnight.
            first = start.strftime("login_%Y%m%d%H%M%S.log")
            after = stop.strftime("login_%Y%m%d%H%M%S.log")
            names = [name for name in names if name < after]
            names = [name for name in names if name >= first] + [n for n in names if n < first][:1]
            # A window predating the oldest retained journal has no proof of
            # coverage. Do not silently report that period as zero connections.
            partial = not names or names[-1] > first
        events = {}
        files_read = 0
        for _, offset, lines in _batches(client, directory, names, reader, deadline):
            files_read += 1
            partial |= bool(offset)
            for line in reversed(lines):
                event = _connection(line)
                if event is None:
                    if re.search(r"\b(?:logged in|logged out|connected|disconnected)\b", line, re.I):
                        partial = True
                    continue
                if window and not begin <= event["at"] < end:
                    continue
                # Preserve reverse file order for events sharing the same second.
                key = event["steamId"], event["at"], event["type"]
                events.setdefault(key, event)
        return sorted(events.values(), key=lambda row: row["at"], reverse=True), partial or files_read < len(names)
    except Problem:
        raise
    except Exception:
        raise Problem(503, "Не удалось прочитать журнал входов. Проверьте доступ к Saved/SaveFiles/Logs.") from None


def connections(transport, query):
    limit = _count(query.get("limit", "500"), 5000)
    window = _window(query)
    events, partial = _scan(transport, window)
    logins = sum(e["type"] == "login" for e in events)
    return dict(events=events[:limit], players=len({e["steamId"] for e in events}), source=_SOURCE,
                logins=logins, logouts=len(events) - logins, partial=partial, truncated=len(events) > limit,
                message="Входы и выходы по журналам SCUM. Время журнала принято за UTC.")


def _profiles(events):
    rows = {}
    for event in events:
        steam = event["steamId"]
        if steam not in rows:
            row = dict(steamId=steam, name=event["name"], lastSeen=event["at"], lastEvent=event["type"],
                       source=_SOURCE, runtimeReady=False, runtimeConfirmed=False)
            if event.get("profileId"):
                row["profileId"] = event["profileId"]
            rows[steam] = row
        field = "lastLoginUtc" if event["type"] == "login" else "lastLogoutUtc"
        rows[steam].setdefault(field, event["at"])
    return list(rows.values())


def _result(rows, partial, message, **extra):
    return dict(players=rows, count=len(rows), source=_SOURCE, liveQueryOk=False, runtimeReady=False,
                runtimeConfirmed=False, partial=partial, message=message, **extra)


def recent(transport):
    """Last unmatched logins in the current journal are only read-only hints."""
    events, partial = _scan(transport, latest_only=True)
    rows = [row for row in _profiles(events) if row["lastEvent"] == "login"]
    return _result(rows, partial, "Последние входы без записи о выходе. Присутствие в игре не подтверждено.")


class Directory:
    """One bounded page snapshot per operator connection. No addresses or raw log lines."""
    def __init__(self):
        self.snapshot = None

    def page(self, transport, query):
        size = _count(query.get("pageSize", "500"), 500)
        cursor = query.get("afterProfileId", "0")
        if not isinstance(cursor, str) or not re.fullmatch(r"0|765611[0-9]{11}", cursor):
            raise Problem(400, "Некорректная страница архива.")
        if cursor == "0":
            self.snapshot = None
            events, partial = _scan(transport)
            rows = _profiles(events)
            offset = 0
        else:
            if not self.snapshot or time.monotonic() > self.snapshot[0] or cursor != self.snapshot[1]:
                raise Problem(409, "Архив изменился. Обновите список игроков.")
            _, _, rows, partial, offset = self.snapshot
        page = rows[offset:offset + size]
        offset += len(page)
        more = offset < len(rows)
        # The panel treats the cursor as opaque. An account survives character
        # changes. Never invent SCUM profile IDs for players without a profile.
        cursor = page[-1]["steamId"] if more else ""
        self.snapshot = (time.monotonic() + 120, cursor, rows, partial, offset) if more else None
        return _result(page, partial, "Игроки по доступным журналам входов и выходов. Онлайн не подтверждён.",
                       total=len(rows), hasMore=more, nextAfterProfileId=cursor)


# The SaveFiles destruction log reports both outcomes and supporting facts.
# Discard the owner field during parsing. No account data enters the result.
_NUMBER = r"[+-]?(?:[0-9]{1,14}(?:\.[0-9]{0,16})?|\.[0-9]{1,16})(?:[Ee][+-]?[0-9]{1,3})?"
_VEHICLE = re.compile(
    r"(?P<stamp>20[0-9]{2}\.[0-9]{2}\.[0-9]{2}-[0-9]{2}\.[0-9]{2}\.[0-9]{2}):\s*"
    r"\[(?P<event>[A-Za-z ]{1,48})\]\s+(?P<asset>[A-Za-z0-9_-]{1,512})\.\s+"
    r"VehicleId:\s*(?P<entity>[1-9][0-9]{0,14})\.\s+Owner:\s*\S.{0,255}?\.\s+Location:\s*"
    + r"\s+".join(f"{axis}=({_NUMBER})" for axis in "XYZ"))
_VEHICLE_FACTS = {
    "DestroyWithExplosion": "exploded", "Exploded": "exploded",
    "Destroyed": "destroyed", "Entity destroyed": "destroyed", "Sold": "sold",
    "Disappeared": "disappeared", "VehicleInactiveTimerReached": "inactive",
    "ForbiddenZoneTimerExpired": "forbidden", "Failed to spawn": "spawn-failed",
}
_CATEGORIES = ("deleted", "destroyed", "sold", "disappeared")


def _stock_sector(x, y):
    # Stock map projection, then the 5x5 grid used by the panel.
    west, east = 619646.5625, -905369.6875
    north, south = 619659.75, -904357.625
    if not (east <= x <= west and south <= y <= north):
        return ""
    col = min(4, int(round(1 - (x - east) / (west - east), 6) * 5))
    row = min(4, int(round(1 - (y - south) / (north - south), 6) * 5))
    return "DCBAZ"[row] + str(4 - col)


def _vehicle_event(line):
    line = line.lstrip("\ufeff").strip()
    if len(line) > 4096 or any(c in line for c in ("\x00", "\ufffd", "\r", "\n")):
        return
    match = _VEHICLE.fullmatch(line)
    if not match or match["event"] not in _VEHICLE_FACTS:
        return
    try:
        at = int(datetime.strptime(match["stamp"], _STAMP).replace(tzinfo=timezone.utc).timestamp())
    except ValueError:
        return
    xyz = tuple(float(value) for value in match.groups()[-3:])
    if not all(-10_000_000 <= value <= 10_000_000 for value in xyz):
        return
    asset = match["asset"]
    if len(asset) > 96 or re.search(r"[0-9]{15}", asset):
        asset = ""
    return at, match["entity"], asset, xyz, _VEHICLE_FACTS[match["event"]]


def _vehicle_row(key, facts, filename):
    at, entity, asset, (x, y, z) = key
    reason = ""
    if "sold" in facts and facts.intersection({"destroyed", "exploded", "inactive", "forbidden"}):
        return  # Contradictory claims about the same entity at the same instant.
    if "exploded" in facts or "destroyed" in facts:
        kind = "destroyed"
        if "exploded" in facts:
            reason = "exploded"
    elif "sold" in facts:
        kind = "sold"
    elif "disappeared" in facts:
        kind = "disappeared"
        direct = facts.intersection({"inactive", "forbidden", "spawn-failed"})
        if asset and direct in ({"inactive"}, {"forbidden"}):
            kind = "deleted"
            reason = "inactive-timer" if "inactive" in direct else "forbidden-zone-timer"
    else:
        # A timer or a failed spawn alone does not establish a loss.
        return
    cause = {"inactive-timer": "inactive", "forbidden-zone-timer": "forbidden"}.get(
        reason, "sold" if kind == "sold" else "unknown")
    analysis = dict(outcome="exploded" if reason == "exploded" else kind, cause=cause,
                    confidence="unknown" if cause == "unknown" else "confirmed", partial=True,
                    evidence=[dict(kind=fact, deltaSeconds=0) for fact in sorted(facts)])
    return dict(at=at, entityId=entity, kind=kind, reason=reason, asset=asset, source=filename,
                position=True, x=x, y=y, z=z, sector=_stock_sector(x, y), analysis=analysis)


def _vehicle_rows(transport, now):
    deadline = time.monotonic() + 5
    oldest = now - timedelta(days=15)
    begin, end = int(oldest.timestamp()), int(now.timestamp())
    groups = {}
    try:
        client = transport.client
        directory, names, reader = _journals(client, _VEHICLE_FILE)
        threshold = oldest.strftime("vehicle_destruction_%Y%m%d%H%M%S.log")
        # Include the rotation in progress when the time window started.
        names = [name for name in names if name >= threshold] + [n for n in names if n < threshold][:1]
        for filename, _, lines in _batches(client, directory, names, reader, deadline):
            for line in reversed(lines):
                event = _vehicle_event(line)
                if event and begin <= event[0] <= end:
                    # Never match by proximity. Keep entity, timestamp, model
                    # and all three coordinates identical across matching facts.
                    facts, _ = groups.setdefault(event[:4], (set(), filename))
                    facts.add(event[4])
    except Problem:
        raise
    except Exception:
        raise Problem(503, "Не удалось прочитать журнал транспорта SCUM.") from None
    rows = (_vehicle_row(key, *data) for key, data in groups.items())
    return sorted((row for row in rows if row), key=lambda row: row["at"], reverse=True)


class VehicleJournal:
    """Short-lived sanitized snapshot for paging and filtering one hosting connection."""
    def __init__(self):
        self.snapshot = None

    def page(self, transport, query):
        category, sector = query.get("category") or "all", query.get("sector", "")
        offset, limit = query.get("offset", "0"), _count(query.get("limit", "100"), 200)
        term = query.get("q", "")
        if (not set(query) <= {"category", "sector", "offset", "limit", "q"}
                or not all(isinstance(s, str) for s in (category, sector, offset, term))
                or not re.fullmatch(r"[0-9]{1,5}", offset) or int(offset) > 10000
                or (sector and not re.fullmatch(r"[DCBAZ][0-4]", sector))
                or len(term) > 100 or (term and not term.isprintable())):
            raise Problem(400, "Проверьте параметры журнала транспорта.")
        if category in ("missing", "reappeared", "recovered", "recovery", "stolen"):
            raise Problem(501, "Эти события нельзя установить по журналу уничтожения транспорта.")
        if category not in ("all", *_CATEGORIES):
            raise Problem(400, "Неизвестный тип события транспорта.")
        offset, term = int(offset), term.strip().casefold()
        if not self.snapshot or time.monotonic() >= self.snapshot[0]:
            self.snapshot = None
            now = _utcnow()
            rows = _vehicle_rows(transport, now)
            self.snapshot = time.monotonic() + 15, int(now.timestamp()), rows
        _, checked_at, rows = self.snapshot
        counts = dict.fromkeys(_CATEGORIES, 0)
        matched = []
        for row in rows:
            if sector and row["sector"] != sector:
                continue
            if term and term not in row["entityId"] and term not in row["asset"].casefold():
                continue
            counts[row["kind"]] += 1
            if category in ("all", row["kind"]):
                matched.append(row)
        return dict(schemaVersion=1, rows=matched[offset:offset+limit], offset=offset, limit=limit,
                    counts=counts, total=len(matched), source="vehicle_destruction", checkedAt=checked_at,
                    partial=True, loading=False, snapshotAvailable=False, mainLogAvailable=False,
                    recoveryAvailable=False, message="Только доступные записи SCUM за последние 15 дней.")
