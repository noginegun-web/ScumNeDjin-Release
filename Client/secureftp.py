"""Explicit FTPS with TLS session reuse and optional, out-of-band leaf trust."""
import ftplib
import hmac
from ipaddress import IPv4Address
from pathlib import Path
import ssl
import time


def _leaf(path):
    data = path.read_bytes()
    if data.lstrip().startswith(b"-----BEGIN"):
        pem = data.decode("ascii").strip()
        if pem.count("-----BEGIN") != 1 or pem.count("-----END") != 1:
            raise ValueError("Для .cer нужен ровно один сертификат сервера.")
        data = ssl.PEM_cert_to_DER_cert(pem)
    # Reject trailing objects, even if OpenSSL would accept a bundle.
    if len(data) < 4 or data[0] != 0x30:
        raise ValueError("Ожидается сертификат .cer в формате DER или PEM.")
    length = data[1]
    offset = 2
    if length >= 128:
        count = length & 127
        if not 1 <= count <= 4 or not data[2]:
            raise ValueError("Неверная длина сертификата .cer.")
        offset += count
        length = int.from_bytes(data[2:offset], "big")
    if offset + length != len(data):
        raise ValueError("Для .cer нужен ровно один целый сертификат сервера.")
    return data


class _PrivateFTP(ftplib.FTP_TLS):
    def __init__(self, context, timeout, leaf):
        self._leaf = leaf
        super().__init__(context=context, timeout=timeout)

    def _verify(self, stream):
        if not isinstance(stream, ssl.SSLSocket):
            raise ssl.SSLError("Для FTPS требуется защищённое соединение.")
        if self._leaf is not None and not hmac.compare_digest(
                stream.getpeercert(binary_form=True), self._leaf):
            raise ssl.SSLCertVerificationError("Сертификат сервера не совпал с выбранным .cer.")
        # Also enforce validity on resumed sessions and long-running connections.
        cert = stream.getpeercert()
        if not (cert and ssl.cert_time_to_seconds(cert["notBefore"]) <= time.time()
                < ssl.cert_time_to_seconds(cert["notAfter"])):
            raise ssl.SSLCertVerificationError("Сертификат сервера сейчас недействителен.")

    def auth(self):
        try:
            self._prot_p = False
            reply = super().auth()
            self._verify(self.sock)
            return reply
        except BaseException:
            self.close()
            raise

    def putcmd(self, line):
        command = line.strip().upper().split()
        if command and command[0] in ("USER", "PASS", "ACCT"):
            self._verify(self.sock)
        if command and (command[0] == "CCC" or (command[0] == "PROT" and command != ["PROT", "P"])):
            raise ssl.SSLError("Отключение защиты FTPS запрещено.")
        return super().putcmd(line)

    def ntransfercmd(self, cmd, rest=None):
        self._verify(self.sock)
        if not self._prot_p:
            raise ssl.SSLError("Перед передачей выполните PROT P.")
        # FTPS starts data TLS after the preliminary reply (125/150).
        # Never pass the data socket to a reader or writer before verification.
        stream, size = ftplib.FTP.ntransfercmd(self, cmd, rest)
        try:
            stream = self.context.wrap_socket(stream, server_hostname=self.host,
                                              session=self.sock.session)
            self._verify(stream)
            return stream, size
        except BaseException:
            stream.close()
            self.close()
            raise


def source_address(value):
    if not value:
        return None
    address = IPv4Address(value)
    if address.is_unspecified or address.is_multicast or address.is_reserved:
        raise ValueError("Укажите IPv4 сетевого адаптера этого компьютера.")
    return str(address), 0


def factory(ca=None, timeout=12, *, local_ip=""):
    """Use normal hostname verification except for an explicitly trusted .cer leaf."""
    leaf = None
    if ca is not None and Path(ca).suffix.lower() == ".cer":
        leaf = _leaf(Path(ca))
        # Deliberately empty trust store. The exact leaf is the only anchor.
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        context.check_hostname = False
        context.verify_mode = ssl.CERT_REQUIRED
        context.verify_flags |= ssl.VERIFY_X509_PARTIAL_CHAIN
        context.load_verify_locations(cadata=leaf)
    else:
        context = ssl.create_default_context(cafile=ca)
    client = _PrivateFTP(context, timeout, leaf)
    # ftplib uses this binding on the control socket and every passive data socket.
    client.source_address = source_address(local_ip)
    return client
