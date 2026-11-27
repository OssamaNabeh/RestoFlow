"""
Comprehensive Unit & Integration Tests for RestoFlow Silent Thermal Print Bridge.

Verifies:
1. ESC/POS hardware init (`ESC @`), alignment (`ESC a`), bold (`ESC E`),
   double-height kitchen headers (`GS !`), and partial cut (`GS V`).
2. RJ11 Cash Drawer Kick Pulse exact binary sequence (`ESC p 0 25 250`).
3. Native ESC/POS QR Code symbol sequence (`GS ( k`) for Aggregator-to-Direct coupons.
4. 80mm (48 cols) vs 58mm (32 cols) line-width formatting and wrapping.
5. Contextual Arabic glyph joining (isolated/initial/medial/final + Lam-Alef ligatures)
   and BiDi visual ordering preserving LTR prices, numbers, percentages, and English text.
6. Deterministic 1-bit Monochrome Raster Bitmap (`GS v 0`) dimensions and byte length.
7. Live HTTP `/status`, CORS + Private Network preflight `OPTIONS /print`, `POST /print`
   spooler `.txt` + `.bin` creation, `GET /spool`, LAN TCP 9100 socket dispatch, and
   native RFC 6455 WebSocket `/ws` upgrade!
"""

from __future__ import annotations

import base64
from importlib import import_module
import json
from pathlib import Path
import socket
import struct
import sys
import tempfile
import threading
import unittest
from urllib import request

ROOT_DIR = Path(__file__).resolve().parents[2]
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

arabic_shaper = import_module("print-bridge.arabic_shaper")
escpos_encoder = import_module("print-bridge.escpos_encoder")
bridge_server = import_module("print-bridge.bridge_server")


class TestArabicShaperAndRasterizer(unittest.TestCase):
    def test_contextual_arabic_joining_forms(self) -> None:
        # "ببب" -> initial (0xFE91), medial (0xFE92), final (0xFE90)
        shaped_beh = arabic_shaper.shape_arabic("ببب")
        self.assertEqual(shaped_beh, "\ufe91\ufe92\ufe90")

        # Isolated right-joining after non-connecting letter: "وا" -> isolated Waw + isolated Alef
        shaped_wa = arabic_shaper.shape_arabic("وا")
        self.assertEqual(shaped_wa, "\ufeed\ufe8d")

        # "شاورما": ش(ini) + ا(fin) + و(iso) + ر(iso) + م(ini) + ا(fin)
        shaped_shawarma = arabic_shaper.shape_arabic("شاورما")
        self.assertEqual(
            shaped_shawarma,
            "\ufeb7\ufe8e\ufeed\ufead\ufee3\ufe8e",
        )

    def test_lam_alef_mandatory_ligatures(self) -> None:
        # Standalone "لا" -> isolated ligature 0xFEFB
        self.assertEqual(arabic_shaper.shape_arabic("لا"), "\ufefb")
        # Connected "فلا" -> initial Feh (0xFED3) + final Lam-Alef ligature (0xFEFC)
        self.assertEqual(arabic_shaper.shape_arabic("فلا"), "\ufed3\ufefc")
        # Variants: لأ, لإ, لآ
        self.assertEqual(arabic_shaper.shape_arabic("لأ"), "\ufef7")
        self.assertEqual(arabic_shaper.shape_arabic("لإ"), "\ufef9")
        self.assertEqual(arabic_shaper.shape_arabic("لآ"), "\ufef5")

    def test_bidi_visual_reordering_preserves_numbers_and_prices(self) -> None:
        # Logical: "شاورما 185.50 ج.م"
        visual = arabic_shaper.shape_and_bidi("شاورما 185.50 ج.م")
        # Price "185.50" MUST remain intact LTR, NOT reversed to "05.581"!
        self.assertIn("185.50", visual)
        self.assertNotIn("05.581", visual)
        # In RTL visual order, first logical word ("شاورما") appears on the right side (end of string)
        self.assertTrue(visual.endswith("\ufe8e\ufee3\ufead\ufeed\ufe8e\ufeb7"))

        # Percentages and order numbers stay intact LTR inside Arabic lines
        visual_vat = arabic_shaper.shape_and_bidi("ضريبة القيمة المضافة 14% طلب #1042")
        self.assertIn("14%", visual_vat)
        self.assertIn("#1042", visual_vat)

        # Pure English line stays unchanged
        self.assertEqual(
            arabic_shaper.shape_and_bidi("SUBTOTAL: 250.00 EGP"),
            "SUBTOTAL: 250.00 EGP",
        )

    def test_cp864_safe_encoding_never_raises(self) -> None:
        sample = arabic_shaper.shape_and_bidi("مشويات ومطبخ المحروسة — طلب صالة (٢× شاورما فلافل لأإآ)")
        encoded = arabic_shaper.encode_cp864_safe(sample)
        self.assertIsInstance(encoded, bytes)
        self.assertGreater(len(encoded), 10)

    def test_monochrome_raster_gs_v0_80mm_and_58mm(self) -> None:
        lines = ["مشويات المحروسة", "2x شاورما فراخ  190.00 EGP"]
        raster_80 = arabic_shaper.render_text_to_raster_gs_v0(lines, paper_width_mm=80, scale_y=2)
        self.assertTrue(raster_80.startswith(b"\x1d\x76\x30\x00"))
        w80, h80 = struct.unpack("<HH", raster_80[4:8])
        self.assertEqual(w80, 72)  # 576 dots / 8 = 72 bytes per row for 80mm
        self.assertGreater(h80, 0)
        self.assertEqual(len(raster_80), 8 + (w80 * h80))
        # Ensure non-blank black pixels were rendered
        self.assertTrue(any(b != 0 for b in raster_80[8:]))

        raster_58 = arabic_shaper.render_text_to_raster_gs_v0(lines, paper_width_mm=58, scale_y=1)
        w58, h58 = struct.unpack("<HH", raster_58[4:8])
        self.assertEqual(w58, 48)  # 384 dots / 8 = 48 bytes per row for 58mm
        self.assertEqual(len(raster_58), 8 + (w58 * h58))


class TestEscPosBinaryEncoder(unittest.TestCase):
    def test_customer_receipt_init_cash_drawer_qr_and_cut(self) -> None:
        qr_link = "https://mahrousa.restoflow.eg/store/demo-grill?promo=DIRECT15&src=talabat"
        job = escpos_encoder.encode_print_job(
            {
                "jobType": "customer_receipt",
                "paperWidthMm": 80,
                "orderNumber": "ORD-9012",
                "channel": "talabat",
                "openCashDrawer": True,
                "qrUrl": qr_link,
                "qrCaption": "اطلب مباشرة من موقعنا بخصم 15% بدون عمولة!",
                "lines": [
                    {"label": "كيلو مشكل مشويات كباب وكفتة", "qty": 1, "value": "680.00 ج.م"},
                    {"label": "سلطة طحينة بلدي", "qty": 2, "value": "50.00 ج.م"},
                    {"label": "ضريبة القيمة المضافة 14%", "value": "102.20 ج.م"},
                ],
                "totalFormatted": "832.20 ج.م",
            }
        )

        raw = job.raw_bytes
        # 1. Starts with ESC @ (\x1b\x40)
        self.assertTrue(raw.startswith(b"\x1b\x40"))
        # 2. Contains exact RJ11 Cash Drawer Kick Pulse: ESC p 0 25 250
        self.assertIn(b"\x1b\x70\x00\x19\xfa", raw)
        # 3. Contains native ESC/POS QR sequence GS ( k (Model 2 + Store + Print)
        self.assertIn(b"\x1d\x28\x6b\x04\x00\x31\x41\x32\x00", raw)
        self.assertIn(qr_link.encode("utf-8"), raw)
        self.assertIn(b"\x1d\x28\x6b\x03\x00\x31\x51\x30", raw)
        # 4. Ends with GS V partial paper cut
        self.assertTrue(raw.endswith(b"\x1d\x56\x42\x03"))

    def test_cash_drawer_pulse_omitted_when_false(self) -> None:
        job = escpos_encoder.encode_print_job(
            {
                "jobType": "customer_receipt",
                "paperWidthMm": 80,
                "orderNumber": "ORD-1002",
                "openCashDrawer": False,
                "lines": [{"label": "ساندوتش شاورما فراخ", "qty": 1, "value": "95.00 EGP"}],
            }
        )
        self.assertNotIn(b"\x1b\x70\x00\x19\xfa", job.raw_bytes)

    def test_80mm_vs_58mm_column_formatting_and_kitchen_double_height(self) -> None:
        kitchen_80 = escpos_encoder.encode_print_job(
            {
                "jobType": "kitchen_ticket",
                "paperWidthMm": 80,
                "stationName": "محطة المشويات / GRILL",
                "orderNumber": "K-205",
                "lines": [
                    {
                        "label": "وجبة نص فرخة مسحب مشوي على الفحم مع أرز بسمتي",
                        "qty": 2,
                        "modifiers": ["سبايسي", "بدون بصل"],
                    }
                ],
            }
        )
        kitchen_58 = escpos_encoder.encode_print_job(
            {
                "jobType": "kitchen_ticket",
                "paperWidthMm": 58,
                "stationName": "محطة المشروبات / BAR",
                "orderNumber": "K-205",
                "lines": [
                    {"label": "عصير مانجو فريش حجم كبير بدون سكر إضافي", "qty": 3}
                ],
            }
        )

        self.assertEqual(kitchen_80.cols, 48)
        self.assertEqual(kitchen_58.cols, 32)
        # Double-height command `GS ! 0x01` present in kitchen tickets
        self.assertIn(b"\x1d\x21\x01", kitchen_80.raw_bytes)
        self.assertIn(b"\x1d\x21\x01", kitchen_58.raw_bytes)

        # Verify every formatted content line (excluding marker tags) respects max column width
        for line in kitchen_80.preview_text.splitlines():
            if not line.startswith("["):
                self.assertLessEqual(len(line), 48, f"80mm line overflowed 48 cols: {line!r}")
        for line in kitchen_58.preview_text.splitlines():
            if not line.startswith("["):
                self.assertLessEqual(len(line), 32, f"58mm line overflowed 32 cols: {line!r}")

    def test_raster_render_mode_embeds_gs_v0_bitmap(self) -> None:
        job = escpos_encoder.encode_print_job(
            {
                "jobType": "customer_receipt",
                "paperWidthMm": 58,
                "renderMode": "raster",
                "orderNumber": "ORD-RASTER-1",
                "lines": [{"label": "طاجن ورق عنب بالكوارع", "qty": 1, "value": "320.00"}],
                "totalFormatted": "320.00 ج.م",
            }
        )
        self.assertIn(b"\x1d\x76\x30\x00", job.raw_bytes)
        self.assertTrue(job.raw_bytes.endswith(b"\x1d\x56\x42\x03"))


class TestBridgeServerAndTcpDispatch(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.spool_path = Path(self._tmp.name) / "spool"
        self.dispatcher = bridge_server.PrinterDispatcher(
            spool_dir=self.spool_path,
            simulate_printer=True,
        )
        self.server = bridge_server.create_bridge_server(
            host="127.0.0.1",
            port=0,  # OS-assigned ephemeral free port
            dispatcher=self.dispatcher,
        )
        self.port = self.server.server_address[1]
        self.base_url = f"http://127.0.0.1:{self.port}"
        self._thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self._thread.start()

    def tearDown(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self._thread.join(timeout=2)
        self._tmp.cleanup()

    def test_http_status_cors_print_and_spool_output(self) -> None:
        # 1. OPTIONS preflight verifies CORS + Private Network Access
        opt_req = request.Request(f"{self.base_url}/print", method="OPTIONS")
        with request.urlopen(opt_req, timeout=3) as opt_resp:
            self.assertEqual(opt_resp.status, 204)
            self.assertEqual(opt_resp.headers.get("Access-Control-Allow-Origin"), "*")
            self.assertEqual(opt_resp.headers.get("Access-Control-Allow-Private-Network"), "true")

        # 2. POST /print with aggregator order & cash drawer kick
        payload = {
            "jobType": "customer_receipt",
            "paperWidthMm": 80,
            "orderNumber": "POS-7741",
            "channel": "elmenus",
            "openCashDrawer": True,
            "lines": [
                {"label": "فرخة مشوية على الفحم", "qty": 1, "value": "340.00 ج.م"},
                {"label": "كيلو كفتة ضاني", "qty": 1, "value": "520.00 ج.م"},
            ],
            "totalFormatted": "860.00 ج.م",
        }
        post_req = request.Request(
            f"{self.base_url}/print",
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with request.urlopen(post_req, timeout=3) as resp:
            self.assertEqual(resp.status, 200)
            body = json.loads(resp.read().decode("utf-8"))

        self.assertTrue(body["ok"])
        self.assertEqual(body["transport"], "spool")
        self.assertTrue(body["cashDrawerOpened"])
        self.assertTrue(body["hasQrCode"])  # Auto-generated aggregator-to-direct QR!

        txt_file = Path(body["spoolTextFile"])
        bin_file = Path(body["spoolBinFile"])
        self.assertTrue(txt_file.exists())
        self.assertTrue(bin_file.exists())

        bin_bytes = bin_file.read_bytes()
        self.assertTrue(bin_bytes.startswith(b"\x1b\x40"))
        self.assertIn(b"\x1b\x70\x00\x19\xfa", bin_bytes)
        self.assertIn(b"\x1d\x28\x6b", bin_bytes)

        # 3. GET /spool & GET /status reflect the processed job
        with request.urlopen(f"{self.base_url}/spool", timeout=3) as spool_resp:
            spool_data = json.loads(spool_resp.read().decode("utf-8"))
            self.assertEqual(spool_data["count"], 1)
            self.assertEqual(spool_data["jobs"][0]["orderNumber"], "POS-7741")

        with request.urlopen(f"{self.base_url}/status", timeout=3) as st_resp:
            st_data = json.loads(st_resp.read().decode("utf-8"))
            self.assertTrue(st_data["ok"])
            self.assertEqual(st_data["jobsProcessed"], 1)

    def test_lan_tcp_9100_raw_socket_dispatch(self) -> None:
        received = bytearray()
        ready_evt = threading.Event()

        def mock_printer_server(srv_sock: socket.socket) -> None:
            ready_evt.set()
            conn, _ = srv_sock.accept()
            with conn:
                while True:
                    chunk = conn.recv(4096)
                    if not chunk:
                        break
                    received.extend(chunk)

        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as mock_sock:
            mock_sock.bind(("127.0.0.1", 0))
            mock_sock.listen(1)
            printer_port = mock_sock.getsockname()[1]
            t = threading.Thread(target=mock_printer_server, args=(mock_sock,), daemon=True)
            t.start()
            ready_evt.wait(timeout=2)

            live_disp = bridge_server.PrinterDispatcher(
                spool_dir=self.spool_path / "lan",
                simulate_printer=False,
                station_printers={"grill": f"127.0.0.1:{printer_port}"},
            )
            res = live_disp.dispatch_payload(
                {
                    "jobType": "kitchen_ticket",
                    "paperWidthMm": 80,
                    "stationName": "grill",
                    "orderNumber": "LAN-900",
                    "lines": [{"label": "2 سيخ شيش طاووق", "qty": 2}],
                }
            )
            t.join(timeout=2)

        self.assertTrue(res["ok"])
        self.assertEqual(res["transport"], "lan_tcp")
        self.assertGreater(len(received), 20)
        self.assertTrue(bytes(received).startswith(b"\x1b\x40"))
        self.assertTrue(bytes(received).endswith(b"\x1d\x56\x42\x03"))

    def test_websocket_ws_endpoint_print_roundtrip(self) -> None:
        key = base64.b64encode(b"restoflow-ws-key").decode("ascii")
        handshake = (
            f"GET /ws HTTP/1.1\r\n"
            f"Host: 127.0.0.1:{self.port}\r\n"
            f"Upgrade: websocket\r\n"
            f"Connection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {key}\r\n"
            f"Sec-WebSocket-Version: 13\r\n\r\n"
        ).encode("ascii")

        with socket.create_connection(("127.0.0.1", self.port), timeout=3) as sock:
            sock.sendall(handshake)
            resp_header = b""
            while b"\r\n\r\n" not in resp_header:
                resp_header += sock.recv(1024)
            self.assertIn(b"101 Switching Protocols", resp_header)

            # Send masked RFC 6455 text frame
            msg_bytes = json.dumps(
                {
                    "jobType": "kitchen_ticket",
                    "paperWidthMm": 58,
                    "orderNumber": "WS-501",
                    "lines": [{"label": "شاي بالنعناع", "qty": 2}],
                }
            ).encode("utf-8")
            mask = b"\x12\x34\x56\x78"
            masked_payload = bytes(b ^ mask[i % 4] for i, b in enumerate(msg_bytes))
            n = len(masked_payload)
            header = (
                bytes([0x81, 0x80 | n])
                if n < 126
                else bytes([0x81, 0x80 | 126]) + struct.pack("!H", n)
            )
            sock.sendall(header + mask + masked_payload)

            frame = bridge_server._ws_read_frame(sock)
            self.assertIsNotNone(frame)
            assert frame is not None
            opcode, reply_bytes = frame
            self.assertEqual(opcode, 0x1)
            reply = json.loads(reply_bytes.decode("utf-8"))
            self.assertTrue(reply["ok"])
            self.assertEqual(reply["orderNumber"], "WS-501")

            # Clean close frame
            sock.sendall(b"\x88\x80" + mask)


if __name__ == "__main__":
    unittest.main()
