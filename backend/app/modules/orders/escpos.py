"""ESC/POS Receipt & Station Kitchen Ticket Payload Builder (`80mm` & `58mm`).

Produces both:
1. Structured `PrintJobPayload` JSON compatible with the Frontend Silent Print Client
   (`WebUSB` / `Local Print Bridge` at `http://127.0.0.1:9123/print`), AND
2. Authentic binary `ESC/POS` bytes (base64-encoded) with `ESC @` init, `ESC a` alignment,
   `ESC E` bold, `GS !` double-height kitchen station banners, native `GS ( k` QR codes
   for the **Aggregator-to-Direct Conversion Coupon**, RJ11 cash drawer kick (`ESC p`),
   and paper cut (`GS V`).
"""

from __future__ import annotations

import base64
from decimal import Decimal
from typing import Any, Optional


AGGREGATOR_CHANNELS = {"talabat", "elmenus", "mrsool", "other_aggregator"}


def format_piasters_egp(amount_minor: int, include_currency: bool = True) -> str:
    """Formats integer Egyptian piasters (e.g. 14550 -> '145.50 EGP') with zero float usage."""
    sign = "-" if amount_minor < 0 else ""
    abs_val = abs(int(amount_minor))
    pounds, piasters = divmod(abs_val, 100)
    formatted = f"{sign}{pounds:,}.{piasters:02d}"
    return f"{formatted} EGP" if include_currency else formatted


def _escpos_qr_bytes(qr_data: str, module_size: int = 6) -> bytes:
    """Generates native ESC/POS `GS ( k` QR Code command sequence."""
    raw = qr_data.encode("utf-8")
    store_len = len(raw) + 3
    p_l = store_len & 0xFF
    p_h = (store_len >> 8) & 0xFF
    buf = bytearray()
    # Select QR model 2
    buf.extend(b"\x1d\x28\x6b\x04\x00\x31\x41\x32\x00")
    # Module size
    buf.extend(bytes([0x1D, 0x28, 0x6B, 0x03, 0x00, 0x31, 0x43, max(3, min(8, module_size))]))
    # Error correction level M (49)
    buf.extend(b"\x1d\x28\x6b\x03\x00\x31\x45\x31")
    # Store QR data
    buf.extend(bytes([0x1D, 0x28, 0x6B, p_l, p_h, 0x31, 0x50, 0x30]))
    buf.extend(raw)
    # Print QR symbol
    buf.extend(b"\x1d\x28\x6b\x03\x00\x31\x51\x30")
    return bytes(buf)


def _two_col_line(left: str, right: str, width: int) -> str:
    """Formats a fixed-width two-column receipt row (`80mm`=48 chars, `58mm`=32 chars)."""
    right = right.strip()
    left = left.strip()
    max_left = max(8, width - len(right) - 2)
    if len(left) > max_left:
        left = left[: max_left - 1] + "…"
    spaces = max(1, width - len(left) - len(right))
    return f"{left}{' ' * spaces}{right}"


def _encode_escpos_receipt(
    *,
    header_title: str,
    subtitle: str,
    text_lines: list[dict[str, Any]],
    paper_width_mm: int = 80,
    qr_url: Optional[str] = None,
    qr_caption: Optional[str] = None,
    open_cash_drawer: bool = False,
    double_height_header: bool = False,
) -> tuple[str, str]:
    """Builds plain-text preview AND base64-encoded ESC/POS command stream."""
    cols = 48 if paper_width_mm >= 80 else 32
    divider = "-" * cols

    buf = bytearray()
    preview_lines: list[str] = []

    # ESC @ Initialize printer
    buf.extend(b"\x1b\x40")
    # UTF-8 / Arabic codepage hint (WPC1256 = 22 on Epson/Xprinter)
    buf.extend(b"\x1b\x74\x16")

    if open_cash_drawer:
        # ESC p m t1 t2 -> RJ11 Drawer kick pulse pin 2
        buf.extend(b"\x1b\x70\x00\x19\xfa")

    # Center align header
    buf.extend(b"\x1b\x61\x01")
    buf.extend(b"\x1b\x45\x01")  # Bold ON
    if double_height_header:
        buf.extend(b"\x1d\x21\x11")  # Double width + height
    buf.extend((header_title + "\n").encode("utf-8"))
    preview_lines.append(header_title.center(cols))
    if double_height_header:
        buf.extend(b"\x1d\x21\x00")
    buf.extend(b"\x1b\x45\x00")  # Bold OFF

    if subtitle:
        buf.extend((subtitle + "\n").encode("utf-8"))
        preview_lines.append(subtitle.center(cols))

    buf.extend((divider + "\n").encode("utf-8"))
    preview_lines.append(divider)

    # Left/Start align body
    buf.extend(b"\x1b\x61\x00")
    for entry in text_lines:
        if entry.get("divider"):
            buf.extend((divider + "\n").encode("utf-8"))
            preview_lines.append(divider)
            continue

        label = str(entry.get("label", ""))
        qty = entry.get("qty")
        val = str(entry.get("value", "")) if entry.get("value") is not None else ""
        bold = bool(entry.get("bold", False))

        left_txt = f"{qty}x {label}" if qty is not None else label
        rendered = _two_col_line(left_txt, val, cols) if val else left_txt

        if bold:
            buf.extend(b"\x1b\x45\x01")
        buf.extend((rendered + "\n").encode("utf-8"))
        if bold:
            buf.extend(b"\x1b\x45\x00")
        preview_lines.append(rendered)

    if qr_url:
        buf.extend((divider + "\n").encode("utf-8"))
        preview_lines.append(divider)
        buf.extend(b"\x1b\x61\x01")  # Center align QR
        if qr_caption:
            buf.extend(b"\x1b\x45\x01")
            buf.extend((qr_caption + "\n").encode("utf-8"))
            buf.extend(b"\x1b\x45\x00")
            preview_lines.append(qr_caption)
        buf.extend(_escpos_qr_bytes(qr_url))
        buf.extend(("\n" + qr_url + "\n").encode("utf-8"))
        preview_lines.append(f"[QR: {qr_url}]")
        buf.extend(b"\x1b\x61\x00")

    # Feed 4 lines + Partial Cut (GS V 66 0)
    buf.extend(b"\n\n\n\x1d\x56\x42\x00")

    return "\n".join(preview_lines), base64.b64encode(bytes(buf)).decode("ascii")


def build_order_print_payloads(
    *,
    order: Any,
    items: list[Any],
    tenant_name_ar: str = "مشويات ومطبخ المحروسة",
    tenant_slug: str = "demo-grill",
    branch_name_ar: str = "الفرع الرئيسي",
    table_number: Optional[str] = None,
    stations_by_id: Optional[dict[str, dict[str, Any]]] = None,
    converter_coupon: Optional[dict[str, Any]] = None,
    paper_width_mm: int = 80,
    open_cash_drawer: bool = False,
) -> dict[str, Any]:
    """Splits an Order into:
    (a) Financial Customer Receipt (`80mm`/`58mm`) with Egyptian Tax Waterfall &
        automatic Aggregator-to-Direct QR Promo Footer when channel is Talabat/Elmenus.
    (b) Station-grouped Kitchen Tickets (`kitchen_tickets`) routed per `station_id`.
    """
    paper_width = 58 if paper_width_mm == 58 else 80
    stations_map = stations_by_id or {}

    # ------------------------------------------------------------------
    # (a) Customer Financial Receipt
    # ------------------------------------------------------------------
    receipt_lines: list[dict[str, Any]] = [
        {"label": f"طلب #{order.order_number}", "value": f"{order.channel} | {order.order_type}", "bold": True},
    ]
    if table_number:
        receipt_lines.append({"label": "طاولة / Table", "value": str(table_number), "bold": True})
    receipt_lines.append({"divider": True})

    active_items = [it for it in items if getattr(it, "kitchen_status", "queued") != "voided"]

    for it in active_items:
        qty_dec = Decimal(str(it.quantity))
        qty_display: int | float = int(qty_dec) if qty_dec == int(qty_dec) else float(qty_dec)
        title = it.item_name_ar_snapshot
        if it.variant_name_ar_snapshot:
            title = f"{title} ({it.variant_name_ar_snapshot})"
        receipt_lines.append(
            {
                "label": title,
                "qty": qty_display,
                "value": format_piasters_egp(it.line_total_minor, include_currency=False),
                "bold": False,
            }
        )
        for mod in it.modifiers_snapshot or []:
            mod_name = mod.get("name_ar") or mod.get("name_en") or ""
            mod_price = int(mod.get("price_minor") or 0)
            mod_val = f"+{format_piasters_egp(mod_price, False)}" if mod_price > 0 else ""
            if mod_name:
                receipt_lines.append({"label": f"  + {mod_name}", "value": mod_val})

    receipt_lines.append({"divider": True})
    receipt_lines.append(
        {"label": "الإجمالي الفرعي / Subtotal", "value": format_piasters_egp(order.subtotal_minor)}
    )
    if order.discount_minor > 0:
        receipt_lines.append(
            {"label": "الخصم / Discount", "value": f"-{format_piasters_egp(order.discount_minor)}"}
        )
    if order.service_charge_minor > 0:
        receipt_lines.append(
            {
                "label": f"خدمة الصالة ({order.service_charge_rate_pct_snapshot}%)",
                "value": format_piasters_egp(order.service_charge_minor),
            }
        )
    vat_label = (
        f"ضريبة القيمة المضافة ({order.vat_rate_pct_snapshot}% شاملة)"
        if order.tax_inclusive_snapshot
        else f"ضريبة القيمة المضافة ({order.vat_rate_pct_snapshot}%)"
    )
    receipt_lines.append({"label": vat_label, "value": format_piasters_egp(order.vat_minor)})

    if order.delivery_fee_minor > 0:
        receipt_lines.append(
            {"label": "رسوم التوصيل / Delivery", "value": format_piasters_egp(order.delivery_fee_minor)}
        )
    if order.packaging_fee_minor > 0:
        receipt_lines.append(
            {"label": "التغليف / Packaging", "value": format_piasters_egp(order.packaging_fee_minor)}
        )
    if order.tip_minor > 0:
        receipt_lines.append({"label": "إكرامية / Tip", "value": format_piasters_egp(order.tip_minor)})

    receipt_lines.append({"divider": True})
    total_formatted = format_piasters_egp(order.total_minor)
    receipt_lines.append({"label": "الإجمالي النهائي / TOTAL", "value": total_formatted, "bold": True})

    if order.ereceipt_uuid:
        receipt_lines.append({"label": "ETA E-Receipt", "value": str(order.ereceipt_uuid)[:18]})

    # Automatic Aggregator-to-Direct QR Promo Footer for Talabat / Elmenus orders!
    qr_url: Optional[str] = None
    qr_caption: Optional[str] = None
    aggregator_promo: Optional[dict[str, Any]] = None
    if order.channel in AGGREGATOR_CHANNELS:
        promo_code = (
            converter_coupon.get("code")
            if converter_coupon
            else f"DIRECT15-{order.channel.upper()[:3]}"
        )
        discount_desc = (
            f"{converter_coupon.get('discount_pct', 15)}%"
            if not converter_coupon or converter_coupon.get("discount_type") == "percentage"
            else format_piasters_egp(int(converter_coupon.get("discount_amount_minor") or 0))
        )
        qr_url = (
            converter_coupon.get("promo_qr_url")
            if converter_coupon and converter_coupon.get("promo_qr_url")
            else f"https://restoflow.eg/store/{tenant_slug}?promo={promo_code}&src={order.channel}"
        )
        qr_caption = (
            f"اطلب المرة الجاية مباشر من موقعنا بكود {promo_code} واكسب خصم {discount_desc} فوري!"
        )
        aggregator_promo = {
            "enabled": True,
            "source_aggregator": order.channel,
            "promo_code": promo_code,
            "qr_url": qr_url,
            "qr_caption": qr_caption,
        }

    receipt_text, receipt_b64 = _encode_escpos_receipt(
        header_title=tenant_name_ar,
        subtitle=branch_name_ar,
        text_lines=receipt_lines,
        paper_width_mm=paper_width,
        qr_url=qr_url,
        qr_caption=qr_caption,
        open_cash_drawer=open_cash_drawer,
        double_height_header=False,
    )

    customer_receipt = {
        "jobType": "customer_receipt",
        "paperWidthMm": paper_width,
        "orderId": str(order.id),
        "orderNumber": order.order_number,
        "channel": order.channel,
        "orderType": order.order_type,
        "lines": [ln for ln in receipt_lines if not ln.get("divider")],
        "totalMinor": order.total_minor,
        "totalFormatted": total_formatted,
        "qrUrl": qr_url,
        "qrCaption": qr_caption,
        "aggregatorConverterPromo": aggregator_promo,
        "openCashDrawer": open_cash_drawer,
        "textPreview": receipt_text,
        "escposBase64": receipt_b64,
    }

    # ------------------------------------------------------------------
    # (b) Station-Grouped Kitchen Tickets (No prices; bold modifiers/notes)
    # ------------------------------------------------------------------
    grouped: dict[str, list[Any]] = {}
    for it in active_items:
        st_key = str(it.station_id) if it.station_id else "default_kitchen"
        grouped.setdefault(st_key, []).append(it)

    kitchen_tickets: list[dict[str, Any]] = []
    for st_key, st_items in grouped.items():
        st_meta = stations_map.get(st_key, {})
        st_name_ar = st_meta.get("name_ar") or "المطبخ العام"
        st_name_en = st_meta.get("name_en") or "Main Kitchen"
        st_code = st_meta.get("code") or "main"
        st_width = int(st_meta.get("paper_width_mm") or paper_width)
        st_width = 58 if st_width == 58 else 80

        ticket_lines: list[dict[str, Any]] = [
            {
                "label": f"تذكرة مطبخ #{order.order_number}",
                "value": table_number or order.order_type.upper(),
                "bold": True,
            },
            {"divider": True},
        ]
        for it in st_items:
            qty_dec = Decimal(str(it.quantity))
            qty_display = int(qty_dec) if qty_dec == int(qty_dec) else float(qty_dec)
            dish_title = it.item_name_ar_snapshot
            if it.variant_name_ar_snapshot:
                dish_title = f"{dish_title} - {it.variant_name_ar_snapshot}"
            ticket_lines.append({"label": dish_title, "qty": qty_display, "bold": True})
            for mod in it.modifiers_snapshot or []:
                mod_name = mod.get("name_ar") or mod.get("name_en")
                if mod_name:
                    ticket_lines.append({"label": f"   >> {mod_name}", "bold": True})
            if it.guest_seat_label:
                ticket_lines.append({"label": f"   [مقعد: {it.guest_seat_label}]"})
            if it.special_instructions:
                ticket_lines.append({"label": f"   !! ملاحظة: {it.special_instructions}", "bold": True})

        if order.kitchen_notes:
            ticket_lines.append({"divider": True})
            ticket_lines.append({"label": f"ملاحظات الطلب: {order.kitchen_notes}", "bold": True})

        kt_text, kt_b64 = _encode_escpos_receipt(
            header_title=f"[{st_name_ar} | {st_name_en}]",
            subtitle=f"Order #{order.order_number} ({order.channel})",
            text_lines=ticket_lines,
            paper_width_mm=st_width,
            open_cash_drawer=False,
            double_height_header=True,
        )

        kitchen_tickets.append(
            {
                "jobType": "kitchen_ticket",
                "stationId": None if st_key == "default_kitchen" else st_key,
                "stationCode": st_code,
                "stationName": st_name_ar,
                "stationNameEn": st_name_en,
                "printerConnectionType": st_meta.get("printer_connection_type", "lan_bridge"),
                "printerIp": str(st_meta["printer_ip"]) if st_meta.get("printer_ip") else None,
                "printerPort": int(st_meta.get("printer_port") or 9100),
                "paperWidthMm": st_width,
                "orderNumber": order.order_number,
                "itemsCount": len(st_items),
                "lines": [ln for ln in ticket_lines if not ln.get("divider")],
                "textPreview": kt_text,
                "escposBase64": kt_b64,
            }
        )

    return {
        "order_id": str(order.id),
        "order_number": order.order_number,
        "paper_width_mm": paper_width,
        "customer_receipt": customer_receipt,
        "kitchen_tickets": kitchen_tickets,
    }
