"""
RestoFlow Authentic Binary ESC/POS Thermal Receipt & Kitchen Ticket Encoder.

Supports:
- 80mm (48 chars/line) and 58mm (32 chars/line) thermal paper widths
- Hardware initialization (`ESC @`), alignment (`ESC a`), bold (`ESC E`),
  double-height/double-size kitchen headers (`GS !`), and partial paper cut (`GS V`)
- RJ11 Cash Drawer Kick Pulse (`ESC p 0 25 250` -> `\\x1b\\x70\\x00\\x19\\xfa`)
- Native ESC/POS QR Code symbol storage & print (`GS ( k` functions 165/167/169/180/181)
  for Aggregator-to-Direct Conversion Coupons
- Contextual Arabic shaping + BiDi visual ordering (`CP864`) AND 1-bit monochrome
  raster bitmap fallback (`GS v 0`) for printers with broken Arabic codepages
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
import textwrap
from typing import Any, Final

from .arabic_shaper import (
    contains_arabic,
    encode_cp864_safe,
    render_text_to_raster_gs_v0,
    shape_and_bidi,
)

# ---------------------------------------------------------------------------
# Standard ESC/POS Binary Command Constants
# ---------------------------------------------------------------------------

ESC_INIT: Final[bytes] = b"\x1b\x40"                    # ESC @ — Initialize printer
ESC_CODEPAGE_CP864: Final[bytes] = b"\x1b\x74\x16"      # ESC t 22 — IBM Arabic CP864
ESC_ALIGN_LEFT: Final[bytes] = b"\x1b\x61\x00"          # ESC a 0
ESC_ALIGN_CENTER: Final[bytes] = b"\x1b\x61\x01"        # ESC a 1
ESC_ALIGN_RIGHT: Final[bytes] = b"\x1b\x61\x02"         # ESC a 2

ESC_BOLD_ON: Final[bytes] = b"\x1b\x45\x01"             # ESC E 1
ESC_BOLD_OFF: Final[bytes] = b"\x1b\x45\x00"            # ESC E 0

GS_SIZE_NORMAL: Final[bytes] = b"\x1d\x21\x00"          # GS ! 0x00 — 1x width, 1x height
GS_SIZE_DOUBLE_HEIGHT: Final[bytes] = b"\x1d\x21\x01"   # GS ! 0x01 — 1x width, 2x height
GS_SIZE_DOUBLE_BOTH: Final[bytes] = b"\x1d\x21\x11"     # GS ! 0x11 — 2x width, 2x height

# RJ11 Cash Drawer Kick Pulse: ESC p m t1 t2 (m=0 pin2, t1=25 [50ms], t2=250 [500ms])
CASH_DRAWER_KICK_PULSE: Final[bytes] = b"\x1b\x70\x00\x19\xfa"

# Feed & partial cut: GS V 66 3 (`\x1d\x56\x42\x03`)
GS_CUT_PARTIAL: Final[bytes] = b"\x1d\x56\x42\x03"

PAPER_COLS: Final[dict[int, int]] = {
    80: 48,
    58: 32,
}

AGGREGATOR_CHANNELS: Final[frozenset[str]] = frozenset(
    {"talabat", "elmenus", "mrsool", "other_aggregator"}
)


def paper_char_width(paper_width_mm: int) -> int:
    """Resolve character columns per line for 80mm (48 cols) or 58mm (32 cols)."""
    if paper_width_mm not in PAPER_COLS:
        raise ValueError(f"paper_width_mm must be 80 or 58, got {paper_width_mm}")
    return PAPER_COLS[paper_width_mm]


def encode_native_qr_code(
    data: str,
    *,
    module_size: int = 6,
    error_correction: int = 49,  # 48=L(7%), 49=M(15%), 50=Q(25%), 51=H(30%)
) -> bytes:
    """
    Build authentic ESC/POS native QR symbol byte sequence (`GS ( k` / `0x1D 0x28 0x6B`):
      1. Fn 165: Select QR Model 2 (`49 65 50 0`)
      2. Fn 167: Set module size in dots (`49 67 n`)
      3. Fn 169: Set error correction level (`49 69 n`)
      4. Fn 180: Store UTF-8 payload in symbol storage (`49 80 48 d1..dk`)
      5. Fn 181: Print stored QR symbol (`49 81 48`)
    """
    payload = data.encode("utf-8")
    if not payload:
        return b""

    size = max(1, min(int(module_size), 16))
    ec = error_correction if error_correction in (48, 49, 50, 51) else 49

    store_len = len(payload) + 3
    p_l = store_len & 0xFF
    p_h = (store_len >> 8) & 0xFF

    return b"".join(
        [
            ESC_ALIGN_CENTER,
            b"\x1d\x28\x6b\x04\x00\x31\x41\x32\x00",                # Model 2
            b"\x1d\x28\x6b\x03\x00\x31\x43" + bytes([size]),        # Module size
            b"\x1d\x28\x6b\x03\x00\x31\x45" + bytes([ec]),          # Error correction
            b"\x1d\x28\x6b" + bytes([p_l, p_h, 0x31, 0x50, 0x30]) + payload,  # Store
            b"\x1d\x28\x6b\x03\x00\x31\x51\x30",                    # Print
            b"\n",
        ]
    )


def format_receipt_row(
    label: str,
    value: str = "",
    *,
    cols: int = 48,
    qty: int | float | None = None,
    rtl_layout: bool = True,
) -> list[str]:
    """
    Format a logical receipt line (with optional qty & opposite-column price/value)
    to fit strictly within `cols` characters (`48` for 80mm, `32` for 58mm),
    wrapping long item names cleanly without clipping prices.
    """
    prefix = ""
    if qty is not None:
        qty_str = str(int(qty)) if isinstance(qty, float) and qty.is_integer() else str(qty)
        prefix = f"{qty_str}x "

    full_label = f"{prefix}{label}".strip()
    clean_val = value.strip()

    if not clean_val:
        wrapped = textwrap.wrap(full_label, width=cols) or [""]
        return wrapped

    # Reserve at least 1 space gap + value width
    max_label_width = max(8, cols - len(clean_val) - 2)
    wrapped_label = textwrap.wrap(full_label, width=max_label_width) or [""]

    rendered: list[str] = []
    for idx, chunk in enumerate(wrapped_label):
        if idx == 0:
            spaces = max(1, cols - len(chunk) - len(clean_val))
            if rtl_layout and contains_arabic(chunk):
                # In RTL visual receipts: price on left, Arabic item name on right
                # Note: we store logical readable columns for preview, while EscPosBuilder
                # shapes each half cleanly so price stays left & Arabic stays right!
                rendered.append(f"{clean_val}{' ' * spaces}{chunk}")
            else:
                rendered.append(f"{chunk}{' ' * spaces}{clean_val}")
        else:
            if rtl_layout and contains_arabic(chunk):
                rendered.append(chunk.rjust(cols))
            else:
                rendered.append(chunk)
    return rendered


class EscPosBuilder:
    """Stateful ESC/POS binary packet + human-readable receipt preview builder."""

    def __init__(self, paper_width_mm: int = 80, render_mode: str = "codepage") -> None:
        self.paper_width_mm = paper_width_mm
        self.cols = paper_char_width(paper_width_mm)
        self.render_mode = render_mode  # "codepage" | "raster"
        self._buf = bytearray()
        self._preview_lines: list[str] = []
        self._raster_queue: list[str] = []

        self._buf.extend(ESC_INIT)
        self._buf.extend(ESC_CODEPAGE_CP864)

    def _flush_raster_queue(self) -> None:
        if self._raster_queue:
            self._buf.extend(ESC_ALIGN_CENTER)
            self._buf.extend(
                render_text_to_raster_gs_v0(
                    self._raster_queue,
                    paper_width_mm=self.paper_width_mm,
                    scale_y=2,
                    already_visual=True,
                )
            )
            self._raster_queue.clear()

    def kick_cash_drawer(self) -> "EscPosBuilder":
        """Emit RJ11 Cash Drawer Kick Pulse (`ESC p 0 25 250`)."""
        self._flush_raster_queue()
        self._buf.extend(CASH_DRAWER_KICK_PULSE)
        self._preview_lines.append("[CASH DRAWER KICK: ESC p 0 25 250]")
        return self

    def separator(self, char: str = "-") -> "EscPosBuilder":
        line = (char[0] if char else "-") * self.cols
        self._preview_lines.append(line)
        if self.render_mode == "raster":
            self._raster_queue.append(line)
        else:
            self._buf.extend(ESC_ALIGN_LEFT)
            self._buf.extend(line.encode("ascii", errors="replace") + b"\n")
        return self

    def text_line(
        self,
        text: str = "",
        *,
        align: str = "left",
        bold: bool = False,
        double_height: bool = False,
        double_size: bool = False,
    ) -> "EscPosBuilder":
        for raw_subline in (text.split("\n") if text else [""]):
            wrapped = textwrap.wrap(raw_subline, width=self.cols) if raw_subline else [""]
            for sub in wrapped:
                # Build human-readable preview line
                if align == "center":
                    self._preview_lines.append(sub.center(self.cols))
                elif align == "right" or (align == "auto" and contains_arabic(sub)):
                    self._preview_lines.append(sub.rjust(self.cols))
                else:
                    self._preview_lines.append(sub)

                visual = shape_and_bidi(sub)
                if self.render_mode == "raster":
                    if align == "center":
                        padded_vis = visual.center(self.cols)
                    elif align == "right" or contains_arabic(sub):
                        padded_vis = visual.rjust(self.cols)
                    else:
                        padded_vis = visual.ljust(self.cols)
                    self._raster_queue.append(padded_vis)
                    continue

                if align == "center":
                    self._buf.extend(ESC_ALIGN_CENTER)
                elif align == "right" or (align == "auto" and contains_arabic(sub)):
                    self._buf.extend(ESC_ALIGN_RIGHT)
                else:
                    self._buf.extend(ESC_ALIGN_LEFT)

                if bold:
                    self._buf.extend(ESC_BOLD_ON)
                if double_size:
                    self._buf.extend(GS_SIZE_DOUBLE_BOTH)
                elif double_height:
                    self._buf.extend(GS_SIZE_DOUBLE_HEIGHT)

                self._buf.extend(encode_cp864_safe(visual) + b"\n")

                if double_size or double_height:
                    self._buf.extend(GS_SIZE_NORMAL)
                if bold:
                    self._buf.extend(ESC_BOLD_OFF)
        return self

    def item_row(
        self,
        label: str,
        value: str = "",
        *,
        qty: int | float | None = None,
        bold: bool = False,
        double_height: bool = False,
    ) -> "EscPosBuilder":
        """Render a strictly width-fitted 2-column row (e.g. item + EGP price)."""
        prefix = ""
        if qty is not None:
            qty_str = str(int(qty)) if isinstance(qty, float) and qty.is_integer() else str(qty)
            prefix = f"{qty_str}x "
        full_label = f"{prefix}{label}".strip()
        clean_val = value.strip()

        if not clean_val:
            return self.text_line(
                full_label,
                align="auto",
                bold=bold,
                double_height=double_height,
            )

        max_lbl = max(8, self.cols - len(clean_val) - 2)
        chunks = textwrap.wrap(full_label, width=max_lbl) or [""]
        is_rtl = contains_arabic(full_label)

        for idx, chunk in enumerate(chunks):
            shaped_chunk = shape_and_bidi(chunk)
            if idx == 0:
                spaces = max(1, self.cols - len(shaped_chunk) - len(clean_val))
                if is_rtl:
                    visual_row = f"{clean_val}{' ' * spaces}{shaped_chunk}"
                    preview_row = f"{clean_val}{' ' * max(1, self.cols - len(chunk) - len(clean_val))}{chunk}"
                else:
                    visual_row = f"{shaped_chunk}{' ' * spaces}{clean_val}"
                    preview_row = f"{chunk}{' ' * max(1, self.cols - len(chunk) - len(clean_val))}{clean_val}"
            else:
                visual_row = shaped_chunk.rjust(self.cols) if is_rtl else shaped_chunk.ljust(self.cols)
                preview_row = chunk.rjust(self.cols) if is_rtl else chunk

            self._preview_lines.append(preview_row)
            if self.render_mode == "raster":
                self._raster_queue.append(visual_row)
            else:
                self._buf.extend(ESC_ALIGN_LEFT)
                if bold:
                    self._buf.extend(ESC_BOLD_ON)
                if double_height:
                    self._buf.extend(GS_SIZE_DOUBLE_HEIGHT)
                self._buf.extend(encode_cp864_safe(visual_row) + b"\n")
                if double_height:
                    self._buf.extend(GS_SIZE_NORMAL)
                if bold:
                    self._buf.extend(ESC_BOLD_OFF)
        return self

    def qr_code(self, url: str, caption: str | None = None, module_size: int = 6) -> "EscPosBuilder":
        """Append optional Arabic/English promo caption + native `GS ( k` QR symbol."""
        if not url:
            return self
        self._flush_raster_queue()
        if caption:
            self.text_line(caption, align="center", bold=True)
        self._buf.extend(encode_native_qr_code(url, module_size=module_size))
        border = "+" + ("-" * min(self.cols - 2, 26)) + "+"
        self._preview_lines.append(border.center(self.cols))
        self._preview_lines.append(f"[QR: {url}]".center(self.cols))
        self._preview_lines.append(border.center(self.cols))
        return self

    def cut(self) -> "EscPosBuilder":
        """Flush any buffered raster rows, feed paper, and emit `GS V` partial cut."""
        self._flush_raster_queue()
        self._buf.extend(b"\n")
        self._buf.extend(GS_CUT_PARTIAL)
        self._preview_lines.append("[PAPER CUT: GS V]")
        return self

    def build(self) -> tuple[bytes, str]:
        self._flush_raster_queue()
        return bytes(self._buf), "\n".join(self._preview_lines)


@dataclass
class EncodedPrintJob:
    job_type: str
    order_number: str
    paper_width_mm: int
    cols: int
    station_name: str | None
    open_cash_drawer: bool
    qr_url: str | None
    render_mode: str
    raw_bytes: bytes
    preview_text: str
    metadata: dict[str, Any] = field(default_factory=dict)


def _pick(payload: dict[str, Any], *keys: str, default: Any = None) -> Any:
    for key in keys:
        if key in payload and payload[key] is not None:
            return payload[key]
    return default


def encode_print_job(payload: dict[str, Any]) -> EncodedPrintJob:
    """
    High-level encoder accepting both `frontend-core` camelCase (`PrintJobPayload`)
    and `backend-ops` snake_case print payloads, returning binary ESC/POS + preview.
    """
    job_type = str(_pick(payload, "jobType", "job_type", default="customer_receipt"))
    paper_width_mm = int(_pick(payload, "paperWidthMm", "paper_width_mm", default=80))
    if paper_width_mm not in (80, 58):
        paper_width_mm = 80

    render_mode = str(_pick(payload, "renderMode", "render_mode", default="codepage")).lower()
    if render_mode not in ("codepage", "raster"):
        render_mode = "codepage"

    order_number = str(_pick(payload, "orderNumber", "order_number", default="ORD-0001"))
    station_name = _pick(payload, "stationName", "station_name")
    restaurant_name = str(
        _pick(payload, "restaurantName", "restaurant_name", default="مشويات ومطبخ المحروسة")
    )
    branch_name = _pick(payload, "branchName", "branch_name", default="فرع المعادي")
    channel = str(_pick(payload, "channel", "salesChannel", default="")).lower()
    total_formatted = _pick(payload, "totalFormatted", "total_formatted")
    open_cash_drawer = bool(_pick(payload, "openCashDrawer", "open_cash_drawer", default=False))
    qr_url = _pick(payload, "qrUrl", "qr_url")
    qr_caption = _pick(payload, "qrCaption", "qr_caption")

    # Auto-attach Aggregator-to-Direct conversion QR if channel is an aggregator & URL omitted
    if not qr_url and channel in AGGREGATOR_CHANNELS and job_type == "customer_receipt":
        slug = _pick(payload, "tenantSlug", "tenant_slug", default="demo-grill")
        promo = _pick(payload, "promoCode", "promo_code", default="DIRECT15")
        qr_url = f"http://localhost:3000/store/{slug}?promo={promo}&src={channel}"
        if not qr_caption:
            qr_caption = "امسح الكود لطلبك القادم مباشرة بخصم 15% بدون عمولة!"

    lines_data = _pick(payload, "lines", "items", default=[]) or []
    timestamp_str = str(
        _pick(
            payload,
            "printedAt",
            "printed_at",
            default=datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M"),
        )
    )

    builder = EscPosBuilder(paper_width_mm=paper_width_mm, render_mode=render_mode)

    if open_cash_drawer:
        builder.kick_cash_drawer()

    if job_type == "kitchen_ticket":
        # Double-height high-contrast Kitchen Station header
        station_header = station_name or "المطبخ العام / KITCHEN"
        builder.separator("=")
        builder.text_line(station_header, align="center", bold=True, double_height=True)
        builder.text_line(f"طلب #{order_number}", align="center", bold=True, double_height=True)
        if channel:
            builder.text_line(f"القناة: {channel.upper()}", align="center", bold=True)
        builder.text_line(timestamp_str, align="center")
        builder.separator("=")

        for line in lines_data:
            if isinstance(line, str):
                builder.text_line(line, align="auto", bold=True, double_height=True)
                continue
            lbl = str(_pick(line, "label", "name", "item_name_ar", default=""))
            qty = _pick(line, "qty", "quantity")
            val = str(_pick(line, "value", "notes", default=""))
            builder.item_row(lbl, val, qty=qty, bold=True, double_height=True)
            for mod in _pick(line, "modifiers", default=[]) or []:
                mod_txt = mod if isinstance(mod, str) else str(_pick(mod, "name", "label", default=""))
                if mod_txt:
                    builder.text_line(f"  + {mod_txt}", align="auto", bold=True)
        builder.separator("=")
    elif job_type == "z_report":
        builder.separator("=")
        builder.text_line(restaurant_name, align="center", bold=True, double_height=True)
        builder.text_line("تقرير إغلاق الوردية (Z-REPORT)", align="center", bold=True)
        builder.text_line(f"مرجع #{order_number} | {timestamp_str}", align="center")
        builder.separator("-")
        for line in lines_data:
            if isinstance(line, dict):
                builder.item_row(
                    str(_pick(line, "label", "name", default="")),
                    str(_pick(line, "value", default="")),
                    qty=_pick(line, "qty"),
                    bold=bool(_pick(line, "bold", default=False)),
                )
            else:
                builder.text_line(str(line), align="auto")
        if total_formatted:
            builder.separator("=")
            builder.item_row("صافي الإغلاق / TOTAL", str(total_formatted), bold=True)
        builder.separator("=")
    else:
        # Customer Financial Receipt (80mm / 58mm)
        builder.text_line(restaurant_name, align="center", bold=True, double_height=True)
        if branch_name:
            builder.text_line(str(branch_name), align="center")
        builder.text_line(f"فاتورة رقم: #{order_number}", align="center", bold=True)
        builder.text_line(timestamp_str, align="center")
        if channel:
            builder.text_line(f"Channel: {channel.upper()}", align="center")
        builder.separator("-")

        for line in lines_data:
            if isinstance(line, dict):
                lbl = str(_pick(line, "label", "name", "item_name_ar", default=""))
                val = str(_pick(line, "value", "price_formatted", default=""))
                qty = _pick(line, "qty", "quantity")
                is_bold = bool(_pick(line, "bold", default=False))
                builder.item_row(lbl, val, qty=qty, bold=is_bold)
                for mod in _pick(line, "modifiers", default=[]) or []:
                    mod_txt = mod if isinstance(mod, str) else str(_pick(mod, "name", "label", default=""))
                    if mod_txt:
                        builder.text_line(f"  * {mod_txt}", align="auto")
            else:
                builder.text_line(str(line), align="auto")

        if total_formatted:
            builder.separator("=")
            builder.item_row("الإجمالي النهائي", str(total_formatted), bold=True, double_height=True)
            builder.separator("=")

        if qr_url:
            builder.separator("-")
            builder.qr_code(
                str(qr_url),
                caption=str(qr_caption) if qr_caption else "اطلب مباشرة من موقعنا بخصم خاص!",
            )

        builder.text_line("شكراً لزيارتكم — Powered by RestoFlow", align="center")

    builder.cut()
    raw_bytes, preview_text = builder.build()

    return EncodedPrintJob(
        job_type=job_type,
        order_number=order_number,
        paper_width_mm=paper_width_mm,
        cols=builder.cols,
        station_name=str(station_name) if station_name else None,
        open_cash_drawer=open_cash_drawer,
        qr_url=str(qr_url) if qr_url else None,
        render_mode=render_mode,
        raw_bytes=raw_bytes,
        preview_text=preview_text,
    )
