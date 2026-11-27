from __future__ import annotations

from decimal import Decimal, ROUND_HALF_UP


def round_half_up_minor(value: Decimal) -> int:
    """Rounds a Decimal piaster calculation using standard accounting ROUND_HALF_UP."""
    return int(value.quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def to_minor(amount_egp: Decimal | int | float | str) -> int:
    """Converts EGP major units (e.g. 145.50) to integer piasters (14550)."""
    dec = Decimal(str(amount_egp))
    return round_half_up_minor(dec * Decimal("100"))


def from_minor(amount_minor: int) -> Decimal:
    """Converts integer piasters (14550) to 2-decimal EGP Decimal (145.50)."""
    return (Decimal(int(amount_minor)) / Decimal("100")).quantize(Decimal("0.01"))


def format_egp(amount_minor: int, locale: str = "ar") -> str:
    val = from_minor(amount_minor)
    formatted = f"{val:,.2f}"
    return f"{formatted} ج.م" if locale == "ar" else f"EGP {formatted}"


def calculate_tax_waterfall(
    subtotal_minor: int,
    discount_minor: int = 0,
    order_type: str = "dine_in",
    service_charge_pct: Decimal = Decimal("12.00"),
    vat_pct: Decimal = Decimal("14.00"),
    tax_inclusive: bool = False,
    delivery_fee_minor: int = 0,
    tip_minor: int = 0,
    packaging_fee_minor: int = 0,
    vat_applies_to_service_charge: bool = True,
    vat_enabled: bool = True,
) -> dict:
    """
    Computes the Egyptian Restaurant Tax & Service Waterfall in exact integer piasters (BIGINT).

    Rules:
    - All money inputs & outputs are integer piasters (1 EGP = 100 piasters) using Half-Up rounding.
    - `dine_in` applies `service_charge_pct` (default 12%); `takeaway` & `delivery` have 0 service charge.
    - Standard Egyptian Tax Authority rule: 14% VAT applies to `(net_subtotal + service_charge)` when
      `vat_applies_to_service_charge=True`.
    - Supports both `tax_exclusive` (`tax_inclusive=False`) and `tax_inclusive` (`tax_inclusive=True`) modes
      with zero piaster drift.
    """
    sub = max(0, int(subtotal_minor))
    disc = min(sub, max(0, int(discount_minor)))
    deliv = max(0, int(delivery_fee_minor))
    tip = max(0, int(tip_minor))
    pack = max(0, int(packaging_fee_minor))

    net_subtotal_minor = max(sub - disc, 0)
    normalized_type = (order_type or "dine_in").strip().lower()

    svc_rate = (
        Decimal(str(service_charge_pct))
        if normalized_type == "dine_in"
        else Decimal("0.00")
    )
    vat_rate = Decimal(str(vat_pct)) if vat_enabled else Decimal("0.00")

    if not tax_inclusive:
        net_ex_tax_minor = net_subtotal_minor
        service_charge_minor = (
            round_half_up_minor(Decimal(net_ex_tax_minor) * svc_rate / Decimal("100"))
            if svc_rate > 0
            else 0
        )
        taxable_base_minor = (
            net_ex_tax_minor + service_charge_minor
            if vat_applies_to_service_charge
            else net_ex_tax_minor
        )
        vat_minor = (
            round_half_up_minor(Decimal(taxable_base_minor) * vat_rate / Decimal("100"))
            if vat_rate > 0
            else 0
        )
        total_minor = (
            net_ex_tax_minor
            + service_charge_minor
            + vat_minor
            + deliv
            + pack
            + tip
        )
    else:
        # Menu prices already include VAT on the food items
        if vat_rate > 0:
            divisor = Decimal("1") + (vat_rate / Decimal("100"))
            net_ex_tax_minor = round_half_up_minor(Decimal(net_subtotal_minor) / divisor)
            food_vat_minor = net_subtotal_minor - net_ex_tax_minor
        else:
            net_ex_tax_minor = net_subtotal_minor
            food_vat_minor = 0

        if svc_rate > 0:
            service_charge_minor = round_half_up_minor(
                Decimal(net_ex_tax_minor) * svc_rate / Decimal("100")
            )
            svc_vat_minor = (
                round_half_up_minor(Decimal(service_charge_minor) * vat_rate / Decimal("100"))
                if (vat_rate > 0 and vat_applies_to_service_charge)
                else 0
            )
        else:
            service_charge_minor = 0
            svc_vat_minor = 0

        vat_minor = food_vat_minor + svc_vat_minor
        total_minor = (
            net_subtotal_minor
            + service_charge_minor
            + svc_vat_minor
            + deliv
            + pack
            + tip
        )

    return {
        "subtotal_minor": sub,
        "discount_minor": disc,
        "net_subtotal_minor": net_subtotal_minor,
        "net_ex_tax_minor": net_ex_tax_minor,
        "service_charge_pct": svc_rate,
        "service_charge_minor": service_charge_minor,
        "vat_pct": vat_rate,
        "vat_minor": vat_minor,
        "tax_inclusive": bool(tax_inclusive),
        "delivery_fee_minor": deliv,
        "packaging_fee_minor": pack,
        "tip_minor": tip,
        "total_minor": total_minor,
        "currency": "EGP",
    }
