from __future__ import annotations

from decimal import Decimal
from typing import Any, Optional
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.money import round_half_up_minor
from app.modules.catalog.models import (
    BranchProductSetting,
    Category,
    ComboItem,
    KitchenStation,
    Modifier,
    ModifierGroup,
    PriceList,
    PriceListItem,
    Product,
    ProductModifierGroup,
    ProductVariant,
)


async def get_active_price_list(
    db: AsyncSession,
    tenant_id: UUID,
    channel: str,
    branch_id: Optional[UUID] = None,
) -> Optional[PriceList]:
    """
    Finds the active PriceList for `(tenant_id, channel)`, preferring a
    branch-specific override when `branch_id` is supplied, else tenant-wide (`branch_id IS NULL`).
    """
    normalized_channel = (channel or "direct_web").strip().lower()
    if branch_id is not None:
        branch_pl = (
            await db.execute(
                select(PriceList)
                .where(
                    PriceList.tenant_id == tenant_id,
                    PriceList.channel == normalized_channel,
                    PriceList.branch_id == branch_id,
                    PriceList.is_active.is_(True),
                )
                .limit(1)
            )
        ).scalar_one_or_none()
        if branch_pl is not None:
            return branch_pl

    return (
        await db.execute(
            select(PriceList)
            .where(
                PriceList.tenant_id == tenant_id,
                PriceList.channel == normalized_channel,
                PriceList.branch_id.is_(None),
                PriceList.is_active.is_(True),
            )
            .order_by(PriceList.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()


def _apply_markup(base_minor: int, markup_pct: Decimal) -> int:
    if not markup_pct or markup_pct == Decimal("0"):
        return int(base_minor)
    factor = Decimal("1") + (Decimal(str(markup_pct)) / Decimal("100"))
    return max(0, round_half_up_minor(Decimal(int(base_minor)) * factor))


async def resolve_channel_price(
    db: AsyncSession,
    tenant_id: UUID,
    channel: str = "direct_web",
    product_id: Optional[UUID] = None,
    variant_id: Optional[UUID] = None,
    modifier_id: Optional[UUID] = None,
    branch_id: Optional[UUID] = None,
) -> dict[str, Any]:
    """
    Resolves exact integer-piaster price for a product, variant, or modifier on a given sales channel:
    1. Checks explicit `price_list_items` override in the active channel `PriceList`.
    2. Otherwise falls back to base item price adjusted by `PriceList.default_markup_pct`.
    3. Returns `price_minor`, `base_price_minor`, `tax_inclusive`, and `price_list_id`.
    """
    targets = [t for t in (product_id, variant_id, modifier_id) if t is not None]
    if not targets:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="One of product_id, variant_id, or modifier_id is required",
        )

    base_price_minor = 0
    if variant_id is not None:
        variant = (
            await db.execute(
                select(ProductVariant).where(
                    ProductVariant.tenant_id == tenant_id,
                    ProductVariant.id == variant_id,
                )
            )
        ).scalar_one_or_none()
        if variant is None:
            raise HTTPException(status_code=404, detail="Variant not found")
        base_price_minor = int(variant.price_minor)
    elif product_id is not None:
        product = (
            await db.execute(
                select(Product).where(
                    Product.tenant_id == tenant_id,
                    Product.id == product_id,
                    Product.deleted_at.is_(None),
                )
            )
        ).scalar_one_or_none()
        if product is None:
            raise HTTPException(status_code=404, detail="Product not found")
        base_price_minor = int(product.base_price_minor)
    elif modifier_id is not None:
        modifier = (
            await db.execute(
                select(Modifier).where(
                    Modifier.tenant_id == tenant_id,
                    Modifier.id == modifier_id,
                )
            )
        ).scalar_one_or_none()
        if modifier is None:
            raise HTTPException(status_code=404, detail="Modifier not found")
        base_price_minor = int(modifier.price_minor)

    price_list = await get_active_price_list(db, tenant_id, channel, branch_id)
    if price_list is None:
        return {
            "channel": channel,
            "price_list_id": None,
            "base_price_minor": base_price_minor,
            "price_minor": base_price_minor,
            "tax_inclusive": True,
            "source": "base_catalog",
            "currency": "EGP",
        }

    # Check explicit item override in `price_list_items`
    item_stmt = select(PriceListItem).where(
        PriceListItem.tenant_id == tenant_id,
        PriceListItem.price_list_id == price_list.id,
    )
    if variant_id is not None:
        item_stmt = item_stmt.where(PriceListItem.variant_id == variant_id)
    elif product_id is not None:
        item_stmt = item_stmt.where(
            PriceListItem.product_id == product_id,
            PriceListItem.variant_id.is_(None),
        )
    elif modifier_id is not None:
        item_stmt = item_stmt.where(PriceListItem.modifier_id == modifier_id)

    override_item = (await db.execute(item_stmt.limit(1))).scalar_one_or_none()
    if override_item is not None:
        return {
            "channel": channel,
            "price_list_id": str(price_list.id),
            "base_price_minor": base_price_minor,
            "price_minor": int(override_item.price_minor),
            "tax_inclusive": bool(price_list.tax_inclusive),
            "source": "price_list_override",
            "currency": "EGP",
        }

    resolved_minor = _apply_markup(base_price_minor, price_list.default_markup_pct)
    return {
        "channel": channel,
        "price_list_id": str(price_list.id),
        "base_price_minor": base_price_minor,
        "price_minor": resolved_minor,
        "tax_inclusive": bool(price_list.tax_inclusive),
        "source": "price_list_markup" if price_list.default_markup_pct else "base_catalog",
        "currency": "EGP",
    }


async def build_channel_menu_tree(
    db: AsyncSession,
    tenant_id: UUID,
    channel: str = "direct_web",
    branch_id: Optional[UUID] = None,
    include_unavailable: bool = False,
) -> dict[str, Any]:
    """
    Builds a rich, hierarchical bilingual menu tree with channel-resolved prices
    for Products, Variants, Modifier Groups, Modifiers, and Combos.
    """
    price_list = await get_active_price_list(db, tenant_id, channel, branch_id)
    overrides_by_product: dict[UUID, int] = {}
    overrides_by_variant: dict[UUID, int] = {}
    overrides_by_modifier: dict[UUID, int] = {}
    markup_pct = Decimal("0.00")
    tax_inclusive = True

    if price_list is not None:
        markup_pct = Decimal(str(price_list.default_markup_pct or "0.00"))
        tax_inclusive = bool(price_list.tax_inclusive)
        pl_items = (
            await db.execute(
                select(PriceListItem).where(
                    PriceListItem.tenant_id == tenant_id,
                    PriceListItem.price_list_id == price_list.id,
                )
            )
        ).scalars().all()
        for pli in pl_items:
            if pli.variant_id is not None:
                overrides_by_variant[pli.variant_id] = int(pli.price_minor)
            elif pli.product_id is not None:
                overrides_by_product[pli.product_id] = int(pli.price_minor)
            elif pli.modifier_id is not None:
                overrides_by_modifier[pli.modifier_id] = int(pli.price_minor)

    branch_availability: dict[UUID, bool] = {}
    if branch_id is not None:
        bps_rows = (
            await db.execute(
                select(BranchProductSetting).where(
                    BranchProductSetting.tenant_id == tenant_id,
                    BranchProductSetting.branch_id == branch_id,
                )
            )
        ).scalars().all()
        for bps in bps_rows:
            branch_availability[bps.product_id] = bool(bps.is_available)

    categories = (
        await db.execute(
            select(Category)
            .where(Category.tenant_id == tenant_id, Category.is_active.is_(True))
            .order_by(Category.sort_order.asc(), Category.created_at.asc())
        )
    ).scalars().all()

    products = (
        await db.execute(
            select(Product)
            .where(Product.tenant_id == tenant_id, Product.deleted_at.is_(None))
            .order_by(Product.sort_order.asc(), Product.created_at.asc())
        )
    ).scalars().all()

    variants = (
        await db.execute(
            select(ProductVariant)
            .where(ProductVariant.tenant_id == tenant_id)
            .order_by(ProductVariant.sort_order.asc())
        )
    ).scalars().all()
    variants_by_prod: dict[UUID, list[ProductVariant]] = {}
    for v in variants:
        variants_by_prod.setdefault(v.product_id, []).append(v)

    mod_groups = {
        mg.id: mg
        for mg in (
            await db.execute(
                select(ModifierGroup).where(
                    ModifierGroup.tenant_id == tenant_id,
                    ModifierGroup.is_active.is_(True),
                )
            )
        ).scalars().all()
    }
    modifiers = (
        await db.execute(
            select(Modifier)
            .where(Modifier.tenant_id == tenant_id)
            .order_by(Modifier.sort_order.asc())
        )
    ).scalars().all()
    mods_by_group: dict[UUID, list[Modifier]] = {}
    for m in modifiers:
        mods_by_group.setdefault(m.modifier_group_id, []).append(m)

    pmg_rows = (
        await db.execute(
            select(ProductModifierGroup)
            .where(ProductModifierGroup.tenant_id == tenant_id)
            .order_by(ProductModifierGroup.sort_order.asc())
        )
    ).scalars().all()
    pmg_by_prod: dict[UUID, list[ProductModifierGroup]] = {}
    for pmg in pmg_rows:
        pmg_by_prod.setdefault(pmg.product_id, []).append(pmg)

    combos = (
        await db.execute(
            select(ComboItem)
            .where(ComboItem.tenant_id == tenant_id)
            .order_by(ComboItem.sort_order.asc())
        )
    ).scalars().all()
    combos_by_prod: dict[UUID, list[ComboItem]] = {}
    for ci in combos:
        combos_by_prod.setdefault(ci.combo_product_id, []).append(ci)

    stations = {
        st.id: st
        for st in (
            await db.execute(
                select(KitchenStation).where(KitchenStation.tenant_id == tenant_id)
            )
        ).scalars().all()
    }

    products_by_cat: dict[UUID, list[dict[str, Any]]] = {}
    for p in products:
        effective_avail = bool(p.is_available) and branch_availability.get(p.id, True)
        if not include_unavailable and not effective_avail:
            continue

        resolved_prod_price = overrides_by_product.get(
            p.id, _apply_markup(p.base_price_minor, markup_pct)
        )

        prod_variants = []
        for v in variants_by_prod.get(p.id, []):
            v_price = overrides_by_variant.get(
                v.id, _apply_markup(v.price_minor, markup_pct)
            )
            prod_variants.append(
                {
                    "id": str(v.id),
                    "sku": v.sku,
                    "name_ar": v.name_ar,
                    "name_en": v.name_en,
                    "base_price_minor": v.price_minor,
                    "price_minor": v_price,
                    "calories": v.calories,
                    "is_default": v.is_default,
                    "is_available": v.is_available,
                }
            )

        prod_mod_groups = []
        for link in pmg_by_prod.get(p.id, []):
            mg = mod_groups.get(link.modifier_group_id)
            if mg is None:
                continue
            prod_mod_groups.append(
                {
                    "id": str(mg.id),
                    "name_ar": mg.name_ar,
                    "name_en": mg.name_en,
                    "min_select": (
                        link.min_select_override
                        if link.min_select_override is not None
                        else mg.min_select
                    ),
                    "max_select": (
                        link.max_select_override
                        if link.max_select_override is not None
                        else mg.max_select
                    ),
                    "is_required": mg.is_required,
                    "modifiers": [
                        {
                            "id": str(m.id),
                            "name_ar": m.name_ar,
                            "name_en": m.name_en,
                            "base_price_minor": m.price_minor,
                            "price_minor": overrides_by_modifier.get(
                                m.id, _apply_markup(m.price_minor, markup_pct)
                            ),
                            "calories": m.calories,
                            "is_default": m.is_default,
                            "is_available": m.is_available,
                        }
                        for m in mods_by_group.get(mg.id, [])
                        if include_unavailable or m.is_available
                    ],
                }
            )

        prod_combos = [
            {
                "id": str(ci.id),
                "component_product_id": str(ci.component_product_id),
                "component_variant_id": (
                    str(ci.component_variant_id) if ci.component_variant_id else None
                ),
                "slot_name_ar": ci.slot_name_ar,
                "slot_name_en": ci.slot_name_en,
                "quantity": float(ci.quantity),
                "upcharge_minor": ci.upcharge_minor,
            }
            for ci in combos_by_prod.get(p.id, [])
        ]

        st_obj = stations.get(p.station_id) if p.station_id else None
        products_by_cat.setdefault(p.category_id, []).append(
            {
                "id": str(p.id),
                "category_id": str(p.category_id),
                "station_id": str(p.station_id) if p.station_id else None,
                "station_code": st_obj.code if st_obj else None,
                "sku": p.sku,
                "name_ar": p.name_ar,
                "name_en": p.name_en,
                "description_ar": p.description_ar,
                "description_en": p.description_en,
                "image_url": p.image_url,
                "base_price_minor": p.base_price_minor,
                "price_minor": resolved_prod_price,
                "currency": "EGP",
                "calories": p.calories,
                "prep_time_minutes": p.prep_time_minutes,
                "tags": p.tags or [],
                "allergens": p.allergens or [],
                "has_variants": p.has_variants or len(prod_variants) > 0,
                "is_combo": p.is_combo,
                "is_available": effective_avail,
                "variants": prod_variants,
                "modifier_groups": prod_mod_groups,
                "combo_items": prod_combos,
            }
        )

    cat_tree = [
        {
            "id": str(cat.id),
            "name_ar": cat.name_ar,
            "name_en": cat.name_en,
            "description_ar": cat.description_ar,
            "description_en": cat.description_en,
            "sort_order": cat.sort_order,
            "daypart_schedule": cat.daypart_schedule,
            "products": products_by_cat.get(cat.id, []),
        }
        for cat in categories
    ]

    return {
        "channel": channel,
        "price_list_id": str(price_list.id) if price_list else None,
        "tax_inclusive": tax_inclusive,
        "currency": "EGP",
        "categories": cat_tree,
    }
