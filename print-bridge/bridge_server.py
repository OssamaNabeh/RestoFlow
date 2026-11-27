"""
RestoFlow Silent Thermal Print Bridge Daemon (`http://127.0.0.1:9123` + `ws://127.0.0.1:9123/ws`).

Zero-dependency local HTTP + RFC 6455 WebSocket dual-mode server enabling 100% silent,
instant thermal printing from Next.js POS / KDS browsers without browser print dialogs:
- `POST /print`: Encodes `PrintJobPayload` (or `{ "jobs": [...] }`) into binary ESC/POS
  and dispatches either to LAN TCP Port 9100 kitchen/cashier printers (`socket`) with
  automatic retry/timeout OR saves `.txt` + `.bin` receipts in `spool/` when
  `SIMULATE_PRINTER=true`.
- `GET /status` & `GET /health`: Health, uptime, station routing map, and job counter.
- `GET /spool` & `DELETE /spool`: Inspect or clear simulated receipt spool previews.
- `WS /ws`: Native RFC 6455 WebSocket upgrade on the exact same port (`9123`) for
  low-latency bidirectional silent print streaming and real-time status broadcasts.
"""

from __future__ import annotations

import base64
from collections import deque
from datetime import datetime, timezone
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import socket
import struct
import sys
import threading
import time
from typing import Any, Final
from urllib.parse import urlparse
import uuid

# Allow running directly via `python print-bridge/bridge_server.py` or as a package import
if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
    from importlib import import_module

    _pkg = import_module("print-bridge")
    EncodedPrintJob = _pkg.EncodedPrintJob
    encode_print_job = _pkg.encode_print_job
else:
    from .escpos_encoder import EncodedPrintJob, encode_print_job

WS_MAGIC_GUID: Final[str] = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"

DEFAULT_STATION_PRINTERS: Final[dict[str, str]] = {
    "cashier": "192.168.1.200:9100",
    "grill": "192.168.1.201:9100",
    "المشويات": "192.168.1.201:9100",
    "shawarma": "192.168.1.202:9100",
    "bar": "192.168.1.203:9100",
    "المشروبات": "192.168.1.203:9100",
}


def _env_bool(name: str, default: bool) -> bool:
    val = os.getenv(name)
    if val is None:
        return default
    return val.strip().lower() in ("1", "true", "yes", "on")


def _sanitize_filename(token: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9_-]+", "_", token.strip())
    return cleaned[:40] or "job"


def _parse_host_port(endpoint: str, default_port: int = 9100) -> tuple[str, int]:
    if ":" in endpoint:
        host, port_s = endpoint.rsplit(":", 1)
        return host.strip(), int(port_s)
    return endpoint.strip(), default_port


class PrinterDispatcher:
    """Dispatches binary ESC/POS packets to LAN TCP 9100 printers and/or local spool."""

    def __init__(
        self,
        *,
        spool_dir: Path | str | None = None,
        simulate_printer: bool | None = None,
        station_printers: dict[str, str] | None = None,
        tcp_timeout_sec: float = 2.0,
        max_retries: int = 2,
        retry_backoff_sec: float = 0.15,
        fallback_to_spool: bool = True,
    ) -> None:
        base_dir = Path(__file__).resolve().parent
        self.spool_dir = Path(spool_dir or os.getenv("SPOOL_DIR") or (base_dir / "spool"))
        self.spool_dir.mkdir(parents=True, exist_ok=True)

        self.simulate_printer = (
            _env_bool("SIMULATE_PRINTER", True)
            if simulate_printer is None
            else simulate_printer
        )
        env_map_raw = os.getenv("STATION_PRINTERS_JSON", "").strip()
        parsed_env_map = json.loads(env_map_raw) if env_map_raw else {}
        self.station_printers: dict[str, str] = {
            **DEFAULT_STATION_PRINTERS,
            **parsed_env_map,
            **(station_printers or {}),
        }
        self.tcp_timeout_sec = tcp_timeout_sec
        self.max_retries = max(1, max_retries)
        self.retry_backoff_sec = retry_backoff_sec
        self.fallback_to_spool = fallback_to_spool

        self._lock = threading.Lock()
        self._history: deque[dict[str, Any]] = deque(maxlen=100)
        self._jobs_processed = 0

    @property
    def jobs_processed(self) -> int:
        with self._lock:
            return self._jobs_processed

    def resolve_printer_target(self, payload: dict[str, Any], job: EncodedPrintJob) -> tuple[str, int]:
        explicit_ip = payload.get("printerIp") or payload.get("printer_ip")
        explicit_port = int(payload.get("printerPort") or payload.get("printer_port") or 9100)
        if explicit_ip:
            return _parse_host_port(str(explicit_ip), default_port=explicit_port)

        if job.station_name:
            key_exact = job.station_name.strip()
            key_lower = key_exact.lower()
            for k, target in self.station_printers.items():
                if k == key_exact or k.lower() == key_lower or k.lower() in key_lower:
                    return _parse_host_port(target)

        return _parse_host_port(self.station_printers.get("cashier", "192.168.1.200:9100"))

    def _write_spool_files(self, job_id: str, job: EncodedPrintJob) -> tuple[Path, Path]:
        self.spool_dir.mkdir(parents=True, exist_ok=True)
        stem = f"{job_id}_{_sanitize_filename(job.job_type)}_{_sanitize_filename(job.order_number)}"
        txt_path = self.spool_dir / f"{stem}.txt"
        bin_path = self.spool_dir / f"{stem}.bin"

        header = (
            f"=== RestoFlow Silent Thermal Spool Preview ===\n"
            f"Job ID      : {job_id}\n"
            f"Job Type    : {job.job_type}\n"
            f"Order #     : {job.order_number}\n"
            f"Paper Width : {job.paper_width_mm}mm ({job.cols} cols) | Mode: {job.render_mode}\n"
            f"Station     : {job.station_name or 'Cashier / Main'}\n"
            f"Cash Drawer : {'KICKED (ESC p 0 25 250)' if job.open_cash_drawer else 'Closed'}\n"
            f"Bytes Size  : {len(job.raw_bytes)} bytes\n"
            f"{'=' * 46}\n"
        )
        txt_path.write_text(header + job.preview_text + "\n", encoding="utf-8")
        bin_path.write_bytes(job.raw_bytes)
        return txt_path, bin_path

    def _send_tcp_9100(self, host: str, port: int, raw_bytes: bytes) -> int:
        last_exc: Exception | None = None
        for attempt in range(1, self.max_retries + 1):
            try:
                with socket.create_connection((host, port), timeout=self.tcp_timeout_sec) as sock:
                    sock.sendall(raw_bytes)
                return attempt
            except OSError as exc:
                last_exc = exc
                if attempt < self.max_retries:
                    time.sleep(self.retry_backoff_sec * attempt)
        raise ConnectionError(
            f"TCP 9100 printer {host}:{port} unreachable after {self.max_retries} attempts: {last_exc}"
        )

    def dispatch_payload(self, payload: dict[str, Any]) -> dict[str, Any]:
        job = encode_print_job(payload)
        job_id = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S") + "_" + uuid.uuid4().hex[:6]
        host, port = self.resolve_printer_target(payload, job)

        force_sim = payload.get("simulate")
        should_simulate = (
            bool(force_sim)
            if force_sim is not None
            else (self.simulate_printer or payload.get("mode") == "simulate")
        )

        transport = "spool"
        attempts = 0
        warning: str | None = None

        if not should_simulate:
            try:
                attempts = self._send_tcp_9100(host, port, job.raw_bytes)
                transport = "lan_tcp"
            except ConnectionError as exc:
                if not self.fallback_to_spool:
                    raise
                transport = "spool_fallback"
                warning = str(exc)

        txt_path, bin_path = self._write_spool_files(job_id, job)

        record: dict[str, Any] = {
            "ok": True,
            "jobId": job_id,
            "transport": transport,
            "message": (
                f"Printed #{job.order_number} ({job.paper_width_mm}mm, {len(job.raw_bytes)}B) via {transport}"
                + (f" [warn: {warning}]" if warning else "")
            ),
            "jobType": job.job_type,
            "orderNumber": job.order_number,
            "stationName": job.station_name,
            "paperWidthMm": job.paper_width_mm,
            "renderMode": job.render_mode,
            "bytesCount": len(job.raw_bytes),
            "cashDrawerOpened": job.open_cash_drawer,
            "hasQrCode": job.qr_url is not None,
            "qrUrl": job.qr_url,
            "printerTarget": f"{host}:{port}",
            "tcpAttempts": attempts,
            "spoolTextFile": str(txt_path),
            "spoolBinFile": str(bin_path),
            "preview": job.preview_text,
            "createdAt": datetime.now(timezone.utc).isoformat(),
        }
        if warning:
            record["warning"] = warning

        with self._lock:
            self._jobs_processed += 1
            self._history.appendleft(record)

        return record

    def list_spool(self, limit: int = 25) -> list[dict[str, Any]]:
        with self._lock:
            return list(self._history)[: max(1, min(limit, 100))]

    def clear_spool(self) -> int:
        removed = 0
        with self._lock:
            self._history.clear()
            for f in self.spool_dir.glob("*"):
                if f.suffix in (".txt", ".bin"):
                    f.unlink(missing_ok=True)
                    removed += 1
        return removed


# ---------------------------------------------------------------------------
# Minimal Pure-Stdlib RFC 6455 WebSocket Frame Helpers (Zero pip dependencies)
# ---------------------------------------------------------------------------


def _ws_read_frame(conn: socket.socket) -> tuple[int, bytes] | None:
    """Read a single RFC 6455 WebSocket frame from a raw socket; None on EOF."""
    header = _recv_exact(conn, 2)
    if not header:
        return None
    b1, b2 = header[0], header[1]
    opcode = b1 & 0x0F
    masked = bool(b2 & 0x80)
    length = b2 & 0x7F

    if length == 126:
        ext = _recv_exact(conn, 2)
        if not ext:
            return None
        (length,) = struct.unpack("!H", ext)
    elif length == 127:
        ext = _recv_exact(conn, 8)
        if not ext:
            return None
        (length,) = struct.unpack("!Q", ext)

    mask_key = _recv_exact(conn, 4) if masked else b""
    payload = _recv_exact(conn, length) if length > 0 else b""
    if payload is None:
        return None

    if masked and mask_key:
        unmasked = bytes(b ^ mask_key[i % 4] for i, b in enumerate(payload))
        return opcode, unmasked
    return opcode, payload


def _recv_exact(conn: socket.socket, size: int) -> bytes | None:
    chunks = bytearray()
    while len(chunks) < size:
        chunk = conn.recv(size - len(chunks))
        if not chunk:
            return None
        chunks.extend(chunk)
    return bytes(chunks)


def _ws_send_frame(conn: socket.socket, payload: bytes, opcode: int = 0x1) -> None:
    """Send an unmasked server-to-client RFC 6455 frame."""
    n = len(payload)
    first = 0x80 | (opcode & 0x0F)
    if n < 126:
        header = bytes([first, n])
    elif n < 65536:
        header = bytes([first, 126]) + struct.pack("!H", n)
    else:
        header = bytes([first, 127]) + struct.pack("!Q", n)
    conn.sendall(header + payload)


class PrintBridgeHTTPServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(
        self,
        server_address: tuple[str, int],
        dispatcher: PrinterDispatcher,
    ) -> None:
        self.dispatcher = dispatcher
        self.started_at = datetime.now(timezone.utc).isoformat()
        super().__init__(server_address, _PrintBridgeHandler)


class _PrintBridgeHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    @property
    def bridge_server(self) -> PrintBridgeHTTPServer:
        return self.server  # type: ignore[return-value]

    def log_message(self, fmt: str, *args: Any) -> None:
        if _env_bool("PRINT_BRIDGE_QUIET", False):
            return
        super().log_message(fmt, *args)

    def _send_cors_headers(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
        self.send_header(
            "Access-Control-Allow-Headers",
            "Content-Type, Authorization, X-Tenant-Slug, X-Demo-Mode",
        )
        # Chrome Private Network Access header so HTTPS/localhost POS apps can call 127.0.0.1:9123
        self.send_header("Access-Control-Allow-Private-Network", "true")

    def _send_json(self, status_code: int, data: dict[str, Any]) -> None:
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status_code)
        self._send_cors_headers()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self) -> None:  # noqa: N802
        self.send_response(204)
        self._send_cors_headers()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        path = parsed.path.rstrip("/") or "/"

        # Native RFC 6455 WebSocket upgrade on `/ws`
        if path == "/ws" and self.headers.get("Upgrade", "").lower() == "websocket":
            self._handle_websocket_upgrade()
            return

        if path in ("/", "/status", "/health"):
            host, port = self.bridge_server.server_address[:2]
            disp = self.bridge_server.dispatcher
            self._send_json(
                200,
                {
                    "ok": True,
                    "service": "restoflow-print-bridge",
                    "version": "2.0.0",
                    "startedAt": self.bridge_server.started_at,
                    "host": host,
                    "port": port,
                    "websocketUrl": f"ws://{host}:{port}/ws",
                    "simulatePrinter": disp.simulate_printer,
                    "spoolDir": str(disp.spool_dir),
                    "configuredStations": disp.station_printers,
                    "jobsProcessed": disp.jobs_processed,
                },
            )
            return

        if path == "/spool":
            jobs = self.bridge_server.dispatcher.list_spool()
            self._send_json(200, {"ok": True, "count": len(jobs), "jobs": jobs})
            return

        self._send_json(404, {"ok": False, "error": f"Unknown route: {path}"})

    def do_DELETE(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        if parsed.path.rstrip("/") == "/spool":
            removed = self.bridge_server.dispatcher.clear_spool()
            self._send_json(200, {"ok": True, "removedFiles": removed})
            return
        self._send_json(404, {"ok": False, "error": "Not found"})

    def do_POST(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        if parsed.path.rstrip("/") != "/print":
            self._send_json(404, {"ok": False, "error": f"Unknown POST route: {parsed.path}"})
            return

        try:
            content_len = int(self.headers.get("Content-Length", "0"))
            raw_body = self.rfile.read(content_len) if content_len > 0 else b"{}"
            payload = json.loads(raw_body.decode("utf-8"))
        except (ValueError, json.JSONDecodeError) as exc:
            self._send_json(400, {"ok": False, "transport": "error", "message": f"Invalid JSON: {exc}"})
            return

        try:
            disp = self.bridge_server.dispatcher
            if isinstance(payload, dict) and isinstance(payload.get("jobs"), list):
                results = [disp.dispatch_payload(item) for item in payload["jobs"]]
                self._send_json(
                    200,
                    {
                        "ok": True,
                        "transport": results[0]["transport"] if results else "spool",
                        "message": f"Dispatched {len(results)} thermal print job(s)",
                        "results": results,
                    },
                )
            elif isinstance(payload, dict):
                result = disp.dispatch_payload(payload)
                self._send_json(200, result)
            else:
                self._send_json(400, {"ok": False, "transport": "error", "message": "Expected JSON object"})
        except Exception as exc:
            self._send_json(502, {"ok": False, "transport": "error", "message": str(exc)})

    def _handle_websocket_upgrade(self) -> None:
        ws_key = self.headers.get("Sec-WebSocket-Key", "").strip()
        if not ws_key:
            self._send_json(400, {"ok": False, "error": "Missing Sec-WebSocket-Key"})
            return

        accept_token = base64.b64encode(
            hashlib.sha1((ws_key + WS_MAGIC_GUID).encode("ascii")).digest()
        ).decode("ascii")

        self.send_response(101, "Switching Protocols")
        self.send_header("Upgrade", "websocket")
        self.send_header("Connection", "Upgrade")
        self.send_header("Sec-WebSocket-Accept", accept_token)
        self.end_headers()
        self.close_connection = True

        conn = self.connection
        conn.settimeout(60.0)
        try:
            while True:
                frame = _ws_read_frame(conn)
                if frame is None:
                    break
                opcode, data = frame
                if opcode == 0x8:  # Close
                    _ws_send_frame(conn, b"", opcode=0x8)
                    break
                if opcode == 0x9:  # Ping -> Pong
                    _ws_send_frame(conn, data, opcode=0xA)
                    continue
                if opcode == 0x1:  # Text JSON command
                    try:
                        msg = json.loads(data.decode("utf-8"))
                        job_payload = msg.get("payload", msg) if isinstance(msg, dict) else {}
                        res = self.bridge_server.dispatcher.dispatch_payload(job_payload)
                    except Exception as exc:
                        res = {"ok": False, "transport": "ws_error", "message": str(exc)}
                    _ws_send_frame(conn, json.dumps(res, ensure_ascii=False).encode("utf-8"))
        except OSError:
            pass


def create_bridge_server(
    host: str = "127.0.0.1",
    port: int = 9123,
    *,
    dispatcher: PrinterDispatcher | None = None,
) -> PrintBridgeHTTPServer:
    disp = dispatcher or PrinterDispatcher()
    return PrintBridgeHTTPServer((host, port), disp)


def main() -> None:
    host = os.getenv("PRINT_BRIDGE_HOST", "127.0.0.1")
    port = int(os.getenv("PRINT_BRIDGE_PORT", "9123"))
    server = create_bridge_server(host=host, port=port)
    disp = server.dispatcher
    print(
        f"[RestoFlow Print Bridge] Listening on http://{host}:{port} & ws://{host}:{port}/ws "
        f"(simulate_printer={disp.simulate_printer}, spool={disp.spool_dir})",
        flush=True,
    )
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n[RestoFlow Print Bridge] Shutting down cleanly...", flush=True)
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
