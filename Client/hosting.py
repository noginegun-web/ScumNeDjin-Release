"""ScumNeDjin hosting client. Files are exchanged only over explicit FTPS or SFTP."""
from __future__ import annotations

import argparse
import base64
from contextlib import contextmanager
import ftplib
import getpass
import hashlib
import hmac
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import io
import json
from pathlib import Path, PurePosixPath
import re
import secrets
import stat
import sys
import threading
import time
from urllib.parse import unquote
import uuid
import webbrowser

BASE = Path(__file__).resolve().parent
sys.path.insert(0, str(BASE))
import secureftp
REQUEST_LIMIT = 2 * 1024 * 1024
RESPONSE_LIMIT = 12 * 1024 * 1024
WAIT_SECONDS = 60
TYPES = {".html": "text/html", ".js": "text/javascript", ".css": "text/css",
         ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png",
         ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp",
         ".gif": "image/gif", ".ico": "image/x-icon", ".woff2": "font/woff2",
         ".woff": "font/woff"}


class Problem(Exception):
    """Only these deliberately selected messages are safe for the browser."""

    def __init__(self, status, message, request_id=None):
        self.status = status
        self.request_id = request_id
        super().__init__(message)


def remote_folder(root):
    path = PurePosixPath(root)
    if (path.anchor != "/" or ".." in path.parts or "\\" in root or
            any(ord(c) < 32 or ord(c) == 127 for c in root)):
        raise ValueError("Invalid SCUM path")
    return str(path / "Saved" / "ScumNeDjin" / "panel-link")


class Ftps:
    def __init__(self, client):
        self.client = client

    def read(self, name, limit):
        result = bytearray()

        def append(chunk):
            if len(result) + len(chunk) > limit:
                raise ValueError("Oversized file")
            result.extend(chunk)

        try:
            self.client.retrbinary("RETR " + name, append, blocksize=65536)
        except ftplib.error_perm as error:
            if str(error).startswith("550") and not result:
                return None
            raise
        return bytes(result)

    def put(self, name, payload):
        self.client.storbinary("STOR " + name, io.BytesIO(payload), blocksize=65536)

    def rename(self, old, new):
        self.client.rename(old, new)

    def delete(self, name):
        self.client.delete(name)


class Sftp:
    def __init__(self, client):
        self.client = client

    def read(self, name, limit):
        try:
            attrs = self.client.lstat(name)
        except FileNotFoundError:
            return None
        if not stat.S_ISREG(attrs.st_mode or 0) or not 0 <= attrs.st_size <= limit:
            raise ValueError("Invalid remote file")
        with self.client.open(name, "rb") as stream:
            value = stream.read(limit + 1)
        if len(value) != attrs.st_size:
            raise ValueError("File changed during read")
        return value

    def put(self, name, payload):
        with self.client.open(name, "wx") as stream:
            stream.write(payload)

    def rename(self, old, new):
        self.client.rename(old, new)

    def delete(self, name):
        self.client.remove(name)


@contextmanager
def connect(protocol, host, port, user, password, root, known_hosts=None, ca=None, *, game_only=False, local_ip=""):
    folder = remote_folder(root)
    if game_only:
        folder = str(PurePosixPath(root) / "Binaries" / "Win64" / "nedjin_bridge")
    if (not host or not user or not password or not 0 < port <= 65535 or
            any(c in host for c in "/\\@ ") or
            any(ord(c) < 32 or ord(c) == 127 for c in host + user + password)):
        raise ValueError("Invalid connection parameters")
    if protocol == "ftps":
        ftp = secureftp.factory(ca, timeout=12, local_ip=local_ip)
        try:
            ftp.connect(host, port)
            ftp.login(user, password, secure=True)
            ftp.prot_p()
            ftp.cwd(folder)
            yield Ftps(ftp)
        finally:
            ftp.close()
    elif protocol == "sftp" and known_hosts:
        try:
            import paramiko
        except ImportError:
            raise Problem(503, "Для SFTP нужен Paramiko в этом окружении Python.") from None
        with paramiko.SSHClient() as ssh:
            ssh.load_host_keys(str(known_hosts))
            ssh.set_missing_host_key_policy(paramiko.RejectPolicy())
            ssh.connect(host, port=port, username=user, password=password, timeout=12,
                        auth_timeout=12, banner_timeout=12, channel_timeout=12,
                        allow_agent=False, look_for_keys=False)
            with ssh.open_sftp() as sftp:
                channel = sftp.get_channel()
                channel.settimeout(12)
                sftp.chdir(folder)
                yield Sftp(sftp)
                if not channel.closed:
                    channel.shutdown_write()
                    until = time.monotonic() + 0.5
                    while not channel.closed and time.monotonic() < until:
                        time.sleep(0.01)
    else:
        raise ValueError("Choose FTPS or SFTP with known_hosts")


def unique(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Duplicate response field")
        result[key] = value
    return result


def valid_path(path):
    return (len(path) <= 8192 and path.isascii() and
            not any(ord(c) < 32 or ord(c) == 127 for c in path) and
            re.fullmatch(r"/api/[a-zA-Z0-9_-]+(?:/[a-zA-Z0-9_-]+)*(?:\?[^\s#\\]*)?", path))


class Link:
    """Serialize each protocol operation, leaving the connection available between polls."""

    def __init__(self, transport, wait=WAIT_SECONDS):
        self.transport = transport
        self.lock = threading.Lock()
        self.wait = wait
        self.broken = False
        key = transport.read("access.key", 64)
        if not key or not re.fullmatch(rb"[0-9A-Fa-f]{64}", key):
            raise Problem(503, "В panel-link нет корректного access.key. Проверьте запуск компонента.")
        self.key = bytes.fromhex(key.decode("ascii"))

    def mac(self, *parts):
        message = "\n".join(map(str, parts)).encode("utf-8")
        return hmac.new(self.key, message, hashlib.sha256).hexdigest()

    def decode(self, raw, request_id):
        if len(raw) > RESPONSE_LIMIT:
            raise ValueError("Oversized reply")
        reply = json.loads(raw.decode("utf-8"), object_pairs_hook=unique)
        if not isinstance(reply, dict) or reply["id"] != request_id:
            raise ValueError("Mismatched reply")
        status, mime, body = reply["status"], reply["contentType"], reply["base64"]
        if (type(status) is not int or not 200 <= status <= 599 or
                not isinstance(mime, str) or not re.fullmatch(r"[ -~]{1,200}", mime) or
                not isinstance(body, str) or not isinstance(reply["mac"], str) or
                not hmac.compare_digest(self.mac(request_id, status, mime, body), reply["mac"])):
            raise ValueError("Unverified reply")
        return status, mime, base64.b64decode(body, validate=True)

    def call(self, method, path, body=""):
        if (method not in ("GET", "POST", "DELETE") or not valid_path(path) or not isinstance(body, str) or
                (method == "GET" and body)):
            raise Problem(400, "Недопустимый запрос.")
        request_id = uuid.uuid4().hex
        tmp, request, response = (request_id + suffix for suffix in (".tmp", ".request", ".response"))
        submitted = False
        deadline = time.monotonic() + self.wait
        try:
            with self.lock:
                if self.broken or time.monotonic() >= deadline:
                    raise Problem(503, "Запрос не отправлен. Подключитесь заново.")
                issued = int(time.time())
                payload = json.dumps(dict(id=request_id, issued=issued, method=method, path=path, body=body,
                                          mac=self.mac(request_id, issued, method, path, body)),
                                     ensure_ascii=False, separators=(",", ":")).encode("utf-8")
                if len(payload) > REQUEST_LIMIT:
                    raise Problem(413, "Запрос превышает 2 МиБ. Уменьшите объём данных.")
                self.transport.put(tmp, payload)
                if time.monotonic() >= deadline or abs(int(time.time()) - issued) > 120:
                    raise Problem(504, "Запрос не опубликован. Проверьте время на компьютере.")
                # A lost RNTO acknowledgement may mean the server already consumed the file.
                submitted = True
                self.transport.rename(tmp, request)
            delay = 0.12
            while time.monotonic() < deadline:
                with self.lock:
                    if self.broken:
                        break
                    raw = self.transport.read(response, RESPONSE_LIMIT)
                    if raw is not None:
                        verified = self.decode(raw, request_id)
                        try:
                            self.transport.delete(response)
                        except Exception:
                            # A validated result remains valid. Never repeat the original command.
                            self.broken = True
                            print("Ответ получен, но файл ответа не удалён. Подключитесь заново.", file=sys.stderr)
                        return verified
                time.sleep(min(delay, max(0, deadline - time.monotonic())))
                delay = min(1.0, delay * 1.5)
        except Problem:
            raise
        except Exception:
            self.broken = True
            if not submitted:
                raise Problem(503, "Запрос не отправлен. Проверьте подключение к хостингу.") from None
        raise Problem(504, "Результат не подтверждён. Проверьте состояние на сервере и журнал перед повтором.",
                      request_id)


def assets(folder):
    folder = Path(folder)
    if not (folder / "index.html").is_file() or not (folder / "panel-assets").is_dir():
        raise Problem(503, "Ожидается папка wwwroot с index.html и panel-assets.")
    public = {}
    for file in [folder / "index.html", *(folder / "panel-assets").rglob("*")]:
        if not file.is_file() or file.suffix.lower() not in TYPES:
            continue
        if file.resolve() != file.absolute() or file.stat().st_nlink != 1:
            raise Problem(503, "В wwwroot обнаружена ссылка. Используйте исходную сборку.")
        public["/" + file.relative_to(folder).as_posix()] = (file, TYPES[file.suffix.lower()])
    public["/"] = public["/index.html"]
    return public


class Request(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, status, mime, data):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "default-src 'self'; connect-src 'self'; "
                         "img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; "
                         "frame-ancestors 'none'; form-action 'none'; base-uri 'none'")
        self.end_headers()
        self.wfile.write(data)

    def dispatch(self):
        srv = self.server
        if (self.headers.get_all("Host") != [srv.address] or
                self.headers.get_all("Origin", [srv.origin]) != [srv.origin] or
                self.headers.get("Sec-Fetch-Site", "same-origin") not in ("none", "same-origin")):
            raise Problem(403, "Проверьте адрес панели.")
        if self.command == "GET" and not self.path.startswith("/api/"):
            asset = srv.assets.get(unquote(self.path.partition("?")[0]))
            if not asset:
                raise Problem(404, "Файл не найден.")
            file, mime = asset
            return 200, mime, file.read_bytes()
        keys = self.headers.get_all("X-API-KEY", [])
        if (len(keys) != 1 or not hmac.compare_digest(keys[0].encode(), srv.session.encode()) or
                (self.command != "GET" and self.headers.get("Origin") != srv.origin)):
            raise Problem(403, "Откройте панель через клиент хостинга.")
        lengths = self.headers.get_all("Content-Length", ["0"])
        if (self.headers.get_all("Transfer-Encoding") or len(lengths) != 1 or
                not re.fullmatch(r"[0-9]{1,9}", lengths[0])):
            raise Problem(400, "Неверная длина запроса.")
        size = int(lengths[0])
        if size > REQUEST_LIMIT:
            raise Problem(413, "Объём запроса превышает 2 МиБ.")
        if size and (self.command == "GET" or self.headers.get_content_type() != "application/json"):
            raise Problem(400, "Ожидается JSON.")
        raw = self.rfile.read(size) if size else b""
        if len(raw) != size:
            raise Problem(400, "Получены не все данные.")
        body = raw.decode("utf-8")
        if body:
            json.loads(body, object_pairs_hook=unique)
        return srv.link.call(self.command, self.path, body)

    def do_GET(self):
        try:
            result = self.dispatch()
        except Problem as error:
            result = error.status, "application/json; charset=utf-8", json.dumps(
                dict(ok=False, error=str(error), message=str(error), requestId=error.request_id), ensure_ascii=False).encode()
        except (ValueError, RecursionError, OSError):
            result = 400, "application/json", b'{"ok":false,"message":"Invalid request"}'
        try:
            self.reply(*result)
        except OSError:
            pass  # A browser timeout is never a reason to submit the command again.

    do_POST = do_GET
    do_DELETE = do_GET


def start(link, folder):
    public = assets(folder)
    server = ThreadingHTTPServer(("127.0.0.1", 0), Request)
    server.address = "127.0.0.1:" + str(server.server_port)
    server.origin = "http://" + server.address
    server.session = secrets.token_hex(32)
    server.link, server.assets = link, public
    return server


def main():
    parser = argparse.ArgumentParser(description="Панель ScumNeDjin на арендованном сервере")
    parser.add_argument("protocol", choices=("ftps", "sftp"))
    parser.add_argument("host")
    parser.add_argument("root", help="Абсолютный путь к папке SCUM на хостинге")
    parser.add_argument("--user", required=True)
    parser.add_argument("--game-only", action="store_true", help="Подключиться напрямую к моду SCUM")
    parser.add_argument("--port", type=int)
    parser.add_argument("--known-hosts", type=Path)
    parser.add_argument("--ca", type=Path, help="Корневой сертификат PEM или проверенный сертификат сервера .cer")
    args = parser.parse_args()
    if args.protocol == "sftp" and not args.known_hosts:
        parser.error("Укажите файл проверенных ключей --known-hosts.")
    if not sys.stdin.isatty():
        parser.error("Пароль вводится только через терминал.")
    port = args.port if args.port is not None else (22 if args.protocol == "sftp" else 21)
    folder = BASE.parent / "wwwroot"
    if not folder.is_dir():
        folder = BASE / "wwwroot"
    try:
        password = getpass.getpass("Пароль доступа к файлам хостинга: ")
        with connect(args.protocol, args.host, port, args.user, password,
                     args.root, args.known_hosts, args.ca, game_only=args.game_only) as remote:
            del password
            if args.game_only:
                sys.path.insert(0, str(BASE))
                sys.modules["hosting"] = sys.modules[__name__]
                from direct import Direct
                link = Direct(remote, BASE / "modules.json")
            else:
                link = Link(remote)
            with start(link, folder) as server:
                if not webbrowser.open(server.origin + "/#" + server.session):
                    raise Problem(503, "Не удалось открыть браузер по умолчанию.")
                print("Панель открыта на этом компьютере. Для выхода нажмите Ctrl+C.")
                try:
                    server.serve_forever()
                except KeyboardInterrupt:
                    pass
    except Problem as error:
        raise SystemExit(str(error)) from None
    except Exception:
        raise SystemExit("Нет подключения. Проверьте адрес, доступ, сертификат и путь к папке SCUM.") from None


if __name__ == "__main__":
    main()
