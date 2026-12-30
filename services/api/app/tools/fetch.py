"""Fetching addresses the user or the web gave us, without ever reaching inside our own network."""

from __future__ import annotations

import ipaddress
import socket
from collections.abc import Callable, Collection
from dataclasses import dataclass
from urllib.parse import urljoin, urlsplit, urlunsplit

import httpx

MAX_BYTES = 2_000_000
TIMEOUT = 10.0
MAX_REDIRECTS = 3
AGENT = "personal-assistant/1.0"  # says what it is instead of posing as a browser
Resolver = Callable[[str], list[str]]


class Blocked(Exception):
    """The address isn't one we may or can read. The message is safe to show."""


@dataclass(frozen=True, slots=True)
class Page:
    url: str
    content_type: str
    body: bytes
    charset: str

    @property
    def text(self) -> str:
        try:
            return self.body.decode(self.charset, "replace")
        except LookupError:
            return self.body.decode("utf-8", "replace")


def resolve(host: str) -> list[str]:
    try:
        found = socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)
    except OSError as exc:
        raise Blocked("That address doesn't exist.") from exc
    return [str(f[4][0]) for f in found]


def is_public(address: str) -> bool:
    ip = ipaddress.ip_address(address.split("%")[0])
    mapped = getattr(ip, "ipv4_mapped", None) or getattr(ip, "sixtofour", None)
    if mapped is not None:
        return is_public(str(mapped))
    if isinstance(ip, ipaddress.IPv6Address) and ip in ipaddress.ip_network("64:ff9b::/96"):
        return is_public(str(ipaddress.IPv4Address(int(ip) & 0xFFFFFFFF)))
    return ip.is_global and not ip.is_multicast


def check(url: str, resolver: Resolver = resolve) -> tuple[str, str]:
    """(host, a public address for it). Anything else is refused before a connection is made."""
    parts = urlsplit(url)
    if parts.scheme != "https" or not parts.hostname:
        raise Blocked("Only https links work here.")
    if parts.username or parts.password:
        raise Blocked("Links with a password in them aren't allowed.")
    try:
        port = parts.port
    except ValueError as exc:
        raise Blocked("That isn't a valid link.") from exc
    if port not in (None, 443):
        raise Blocked("Only standard https links work here.")
    host = parts.hostname
    addresses = resolver(host)
    if not addresses or not all(is_public(a) for a in addresses):
        raise Blocked("That address isn't on the public internet.")
    return host, addresses[0]


def get(
    url: str,
    types: Collection[str],
    *,
    resolver: Resolver = resolve,
    transport: httpx.BaseTransport | None = None,
    max_bytes: int = MAX_BYTES,
) -> Page:
    """https only, pinned to the checked address, 3 redirects, 2 MB, 10 seconds a step."""
    with httpx.Client(
        timeout=TIMEOUT, follow_redirects=False, transport=transport, trust_env=False
    ) as client:
        for _ in range(MAX_REDIRECTS + 1):
            host, address = check(url, resolver)
            parts = urlsplit(url)
            # Connect to the address that was checked, so a second lookup can't swap it.
            literal = f"[{address}]" if ":" in address else address
            target = urlunsplit(("https", literal, parts.path or "/", parts.query, ""))
            request = client.build_request(
                "GET",
                target,
                headers={"Host": host, "User-Agent": AGENT, "Accept": ", ".join(types)},
                extensions={"sni_hostname": host},
            )
            try:
                response = client.send(request, stream=True)
            except httpx.HTTPError as exc:
                raise Blocked("That page didn't answer.") from exc
            try:
                if response.is_redirect:
                    url = urljoin(url, response.headers.get("location", ""))
                    continue
                return _read(url, response, types, max_bytes)
            finally:
                response.close()
    raise Blocked("That link redirects too many times.")


def post(
    url: str,
    body: bytes,
    headers: dict[str, str],
    *,
    resolver: Resolver = resolve,
    transport: httpx.BaseTransport | None = None,
    timeout: float = 30.0,
) -> tuple[int, httpx.Headers, str]:
    """To a server the user named: the same rules, never redirected, whatever it answers.

    `httpx.ConnectError` means it was never reached. Anything else may have arrived.
    """
    with httpx.Client(
        timeout=timeout, follow_redirects=False, transport=transport, trust_env=False
    ) as client:
        host, address = check(url, resolver)
        parts = urlsplit(url)
        literal = f"[{address}]" if ":" in address else address
        target = urlunsplit(("https", literal, parts.path or "/", parts.query, ""))
        request = client.build_request(
            "POST",
            target,
            content=body,
            headers={"Host": host, "User-Agent": AGENT, **headers},
            extensions={"sni_hostname": host},
        )
        response = client.send(request, stream=True)
        try:
            read = b""
            for chunk in response.iter_bytes():
                read += chunk
                if len(read) > MAX_BYTES:
                    raise Blocked("That server sent more than I can read.")
        finally:
            response.close()
        return response.status_code, response.headers, read.decode("utf-8", "replace")


def _read(url: str, response: httpx.Response, types: Collection[str], max_bytes: int) -> Page:
    if response.status_code != 200:
        raise Blocked(f"That link answered with an error ({response.status_code}).")
    kind = response.headers.get("content-type", "").split(";")[0].strip().lower()
    if kind not in types:
        raise Blocked("That link isn't the kind of page I can read.")
    body = b""
    try:
        for chunk in response.iter_bytes():
            body += chunk
            if len(body) > max_bytes:
                raise Blocked("That page is too large.")
    except httpx.HTTPError as exc:
        raise Blocked("That page stopped answering.") from exc
    return Page(url, kind, body, response.charset_encoding or "utf-8")
