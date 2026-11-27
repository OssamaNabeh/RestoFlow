from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import log_audit_event
from app.core.database import get_db, set_rls_tenant
from app.core.deps import CurrentContext, get_current_context, require_roles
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
from app.modules.catalog.schemas import (
    AvailabilityToggleRequest,
    CategoryCreate,
    CategoryOut,
    CategoryUpdate,
    ModifierGroupCreate,
    PriceListCreate,
    PriceListItemInput,
    PriceListOut,
    ProductCreate,
    ProductUpdate,
    StationCreate,
    StationOut,
    VariantCreate,
    VariantOut,
)
from app.modules.catalog.service import (
    build_channel_menu_tree,
    resolve_channel_price,
)
from app.modules.platform.models import Branch, Tenant

router = APIRouter(tags=["Menu Catalog, Kitchen Stations & Multi-Channel Price Lists"])


# ============================================================================
# 1. KITCHEN STATIONS (/api/v1/catalog/stations)
# ============================================================================


@router.get("/catalog/stations", response_model=list[StationOut])
async def api_list_stations(
    branch_id: Optional[UUID] = Query(default=None),
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[KitchenStation]:
    stmt = select(KitchenStation).where(KitchenStation.tenant_id == ctx.tenant_id)
    if branch_id:
        stmt = stmt.where(
            (KitchenStation.branch_id == branch_id) | (KitchenStation.branch_id.is_(None))
        )
    rows = (await db.execute(stmt.order_by(KitchenStation.code.asc()))).scalars().all()
    return list(rows)


@router.post(
    "/catalog/stations",
    response_model=StationOut,
    status_code=status.HTTP_201_CREATED,
)
async def api_create_station(
    payload: StationCreate,
    ctx: CurrentContext = Depends(require_roles("owner", "chain_manager", "branch_manager")),
    db: AsyncSession = Depends(get_db),
) -> KitchenStation:
    station = KitchenStation(
        tenant_id=ctx.tenant_id,
        branch_id=payload.branch_id or ctx.branch_id,
        code=payload.code.strip().lower(),
        name_ar=payload.name_ar,
        name_en=payload.name_en,
        printer_connection_type=payload.printer_connection_type,
        printer_ip=payload.printer_ip,
        printer_port=payload.printer_port,
        paper_width_mm=payload.paper_width_mm,
        sla_warning_seconds=payload.sla_warning_seconds,
        sla_critical_seconds=payload.sla_critical_seconds,
    )
    db.add(station)
    await db.commit()
    await db.refresh(station)
    return station


# ============================================================================
# 2. BILINGUAL CATEGORIES (/api/v1/catalog/categories)
# ============================================================================


@router.get("/catalog/categories", response_model=list[CategoryOut])
async def api_list_categories(
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[Category]:
    rows = (
        await db.execute(
            select(Category)
            .where(Category.tenant_id == ctx.tenant_id)
            .order_by(Category.sort_order.asc(), Category.created_at.asc())
        )
    ).scalars().all()
    return list(rows)


@router.post(
    "/catalog/categories",
    response_model=CategoryOut,
    status_code=status.HTTP_201_CREATED,
)
async def api_create_category(
    payload: CategoryCreate,
    ctx: CurrentContext = Depends(require_roles("owner", "chain_manager", "branch_manager")),
    db: AsyncSession = Depends(get_db),
) -> Category:
    category = Category(tenant_id=ctx.tenant_id, **payload.model_dump())
    db.add(category)
    await db.flush()

    await log_audit_event(
        db=db,
        tenant_id=ctx.tenant_id,
        actor_user_id=ctx.user_id,
        actor_role_snapshot=ctx.role,
        action="category.created",
        entity_type="category",
        entity_id=category.id,
        new_values=payload.model_dump(mode="json"),
    )
    await db.commit()
    await db.refresh(category)
    return category


@router.patch("/catalog/categories/{category_id}", response_model=CategoryOut)
async def api_update_category(
    category_id: UUID,
    payload: CategoryUpdate,
    ctx: CurrentContext = Depends(require_roles("owner", "chain_manager", "branch_manager")),
    db: AsyncSession = Depends(get_db),
) -> Category:
    category = (
        await db.execute(
            select(Category).where(
                Category.id == category_id, Category.tenant_id == ctx.tenant_id
            )
        )
    ).scalar_one_or_none()
    if category is None:
        raise HTTPException(status_code=404, detail="Category not found")

    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(category, k, v)
    await db.commit()
    await db.refresh(category)
    return category


# ============================================================================
# 3. PRODUCTS, VARIANTS, MODIFIERS, COMBOS & INSTANT 86 TOGGLE
# ============================================================================


@router.get("/catalog/products")
async def api_list_products(
    category_id: Optional[UUID] = Query(default=None),
    available_only: bool = Query(default=False),
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    stmt = (
        select(Product)
        .where(Product.tenant_id == ctx.tenant_id, Product.deleted_at.is_(None))
        .order_by(Product.sort_order.asc(), Product.created_at.asc())
    )
    if category_id:
        stmt = stmt.where(Product.category_id == category_id)
    if available_only:
        stmt = stmt.where(Product.is_available.is_(True))

    products = (await db.execute(stmt)).scalars().all()
    variants = (
        await db.execute(
            select(ProductVariant)
            .where(ProductVariant.tenant_id == ctx.tenant_id)
            .order_by(ProductVariant.sort_order.asc())
        )
    ).scalars().all()
    v_map: dict[UUID, list[dict[str, Any]]] = {}
    for v in variants:
        v_map.setdefault(v.product_id, []).append(
            VariantOut.model_validate(v).model_dump(mode="json")
        )

    return [
        {
            "id": str(p.id),
            "tenant_id": str(p.tenant_id),
            "category_id": str(p.category_id),
            "station_id": str(p.station_id) if p.station_id else None,
            "sku": p.sku,
            "name_ar": p.name_ar,
            "name_en": p.name_en,
            "description_ar": p.description_ar,
            "description_en": p.description_en,
            "base_price_minor": p.base_price_minor,
            "currency": p.currency,
            "calories": p.calories,
            "prep_time_minutes": p.prep_time_minutes,
            "tags": p.tags or [],
            "allergens": p.allergens or [],
            "has_variants": p.has_variants,
            "is_combo": p.is_combo,
            "is_available": p.is_available,
            "variants": v_map.get(p.id, []),
        }
        for p in products
    ]


@router.post("/catalog/products", status_code=status.HTTP_201_CREATED)
async def api_create_product(
    payload: ProductCreate,
    ctx: CurrentContext = Depends(require_roles("owner", "chain_manager", "branch_manager")),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    cat = (
        await db.execute(
            select(Category).where(
                Category.id == payload.category_id,
                Category.tenant_id == ctx.tenant_id,
            )
        )
    ).scalar_one_or_none()
    if cat is None:
        raise HTTPException(status_code=404, detail="Category not found in tenant")

    product = Product(
        tenant_id=ctx.tenant_id,
        category_id=payload.category_id,
        station_id=payload.station_id,
        sku=payload.sku,
        barcode=payload.barcode,
        name_ar=payload.name_ar,
        name_en=payload.name_en,
        description_ar=payload.description_ar,
        description_en=payload.description_en,
        image_url=payload.image_url,
        base_price_minor=payload.base_price_minor,
        calories=payload.calories,
        prep_time_minutes=payload.prep_time_minutes,
        tags=payload.tags,
        allergens=payload.allergens,
        has_variants=len(payload.variants) > 0,
        is_combo=payload.is_combo or len(payload.combo_items) > 0,
        is_available=payload.is_available,
        sort_order=payload.sort_order,
    )
    db.add(product)
    await db.flush()

    created_variants: list[ProductVariant] = []
    for v_in in payload.variants:
        v_obj = ProductVariant(
            tenant_id=ctx.tenant_id,
            product_id=product.id,
            **v_in.model_dump(),
        )
        db.add(v_obj)
        created_variants.append(v_obj)

    for idx, mg_id in enumerate(payload.modifier_group_ids):
        mg = (
            await db.execute(
                select(ModifierGroup).where(
                    ModifierGroup.id == mg_id, ModifierGroup.tenant_id == ctx.tenant_id
                )
            )
        ).scalar_one_or_none()
        if mg is not None:
            db.add(
                ProductModifierGroup(
                    tenant_id=ctx.tenant_id,
                    product_id=product.id,
                    modifier_group_id=mg.id,
                    sort_order=idx,
                )
            )

    for c_in in payload.combo_items:
        db.add(
            ComboItem(
                tenant_id=ctx.tenant_id,
                combo_product_id=product.id,
                component_product_id=c_in.component_product_id,
                component_variant_id=c_in.component_variant_id,
                slot_name_ar=c_in.slot_name_ar,
                slot_name_en=c_in.slot_name_en,
                quantity=c_in.quantity,
                upcharge_minor=c_in.upcharge_minor,
                is_default=c_in.is_default,
                sort_order=c_in.sort_order,
            )
        )

    await db.flush()
    await log_audit_event(
        db=db,
        tenant_id=ctx.tenant_id,
        actor_user_id=ctx.user_id,
        actor_role_snapshot=ctx.role,
        action="product.created",
        entity_type="product",
        entity_id=product.id,
        new_values={
            "name_ar": product.name_ar,
            "base_price_minor": product.base_price_minor,
            "variants_count": len(created_variants),
        },
    )
    await db.commit()
    await db.refresh(product)

    return {
        "id": str(product.id),
        "tenant_id": str(product.tenant_id),
        "category_id": str(product.category_id),
        "name_ar": product.name_ar,
        "name_en": product.name_en,
        "base_price_minor": product.base_price_minor,
        "is_available": product.is_available,
        "is_combo": product.is_combo,
        "variants": [
            VariantOut.model_validate(v).model_dump(mode="json")
            for v in created_variants
        ],
    }


@router.get("/catalog/products/{product_id}")
async def api_get_product(
    product_id: UUID,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    product = (
        await db.execute(
            select(Product).where(
                Product.id == product_id,
                Product.tenant_id == ctx.tenant_id,
                Product.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if product is None:
        raise HTTPException(status_code=404, detail="Product not found")

    variants = (
        await db.execute(
            select(ProductVariant).where(
                ProductVariant.product_id == product.id,
                ProductVariant.tenant_id == ctx.tenant_id,
            )
        )
    ).scalars().all()
    return {
        "id": str(product.id),
        "tenant_id": str(product.tenant_id),
        "category_id": str(product.category_id),
        "name_ar": product.name_ar,
        "name_en": product.name_en,
        "base_price_minor": product.base_price_minor,
        "calories": product.calories,
        "tags": product.tags or [],
        "allergens": product.allergens or [],
        "is_available": product.is_available,
        "is_combo": product.is_combo,
        "variants": [
            VariantOut.model_validate(v).model_dump(mode="json") for v in variants
        ],
    }


@router.patch("/catalog/products/{product_id}")
async def api_update_product(
    product_id: UUID,
    payload: ProductUpdate,
    ctx: CurrentContext = Depends(require_roles("owner", "chain_manager", "branch_manager")),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    product = (
        await db.execute(
            select(Product).where(
                Product.id == product_id,
                Product.tenant_id == ctx.tenant_id,
                Product.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if product is None:
        raise HTTPException(status_code=404, detail="Product not found")

    updates = payload.model_dump(exclude_unset=True)
    old_values = {k: getattr(product, k) for k in updates}
    for k, v in updates.items():
        setattr(product, k, v)

    await log_audit_event(
        db=db,
        tenant_id=ctx.tenant_id,
        actor_user_id=ctx.user_id,
        actor_role_snapshot=ctx.role,
        action="product.updated",
        entity_type="product",
        entity_id=product.id,
        old_values=old_values,
        new_values=updates,
    )
    await db.commit()
    await db.refresh(product)
    return {
        "id": str(product.id),
        "name_ar": product.name_ar,
        "name_en": product.name_en,
        "base_price_minor": product.base_price_minor,
        "is_available": product.is_available,
    }


@router.patch("/catalog/products/{product_id}/availability")
async def api_toggle_product_availability(
    product_id: UUID,
    payload: AvailabilityToggleRequest,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Instant Out-of-Stock ('86') toggle at tenant or specific branch scope."""
    product = (
        await db.execute(
            select(Product).where(
                Product.id == product_id,
                Product.tenant_id == ctx.tenant_id,
                Product.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if product is None:
        raise HTTPException(status_code=404, detail="Product not found")

    if payload.branch_id is not None:
        bps = (
            await db.execute(
                select(BranchProductSetting).where(
                    BranchProductSetting.tenant_id == ctx.tenant_id,
                    BranchProductSetting.branch_id == payload.branch_id,
                    BranchProductSetting.product_id == product.id,
                )
            )
        ).scalar_one_or_none()
        if bps is None:
            bps = BranchProductSetting(
                tenant_id=ctx.tenant_id,
                branch_id=payload.branch_id,
                product_id=product.id,
                is_available=payload.is_available,
            )
            db.add(bps)
        else:
            bps.is_available = payload.is_available
    else:
        product.is_available = payload.is_available

    await log_audit_event(
        db=db,
        tenant_id=ctx.tenant_id,
        actor_user_id=ctx.user_id,
        branch_id=payload.branch_id or ctx.branch_id,
        actor_role_snapshot=ctx.role,
        action="product.availability_toggled",
        entity_type="product",
        entity_id=product.id,
        new_values={
            "is_available": payload.is_available,
            "branch_id": str(payload.branch_id) if payload.branch_id else None,
        },
    )
    await db.commit()
    return {
        "product_id": str(product.id),
        "branch_id": str(payload.branch_id) if payload.branch_id else None,
        "is_available": payload.is_available,
    }


@router.delete("/catalog/products/{product_id}")
async def api_soft_delete_product(
    product_id: UUID,
    ctx: CurrentContext = Depends(require_roles("owner", "chain_manager", "branch_manager")),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    product = (
        await db.execute(
            select(Product).where(
                Product.id == product_id,
                Product.tenant_id == ctx.tenant_id,
                Product.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if product is None:
        raise HTTPException(status_code=404, detail="Product not found")

    product.deleted_at = datetime.now(timezone.utc)
    product.is_available = False
    await log_audit_event(
        db=db,
        tenant_id=ctx.tenant_id,
        actor_user_id=ctx.user_id,
        actor_role_snapshot=ctx.role,
        action="product.deleted",
        entity_type="product",
        entity_id=product.id,
    )
    await db.commit()
    return {"ok": True, "id": str(product.id)}


@router.post(
    "/catalog/products/{product_id}/variants",
    response_model=VariantOut,
    status_code=status.HTTP_201_CREATED,
)
async def api_add_product_variant(
    product_id: UUID,
    payload: VariantCreate,
    ctx: CurrentContext = Depends(require_roles("owner", "chain_manager", "branch_manager")),
    db: AsyncSession = Depends(get_db),
) -> ProductVariant:
    product = (
        await db.execute(
            select(Product).where(
                Product.id == product_id, Product.tenant_id == ctx.tenant_id
            )
        )
    ).scalar_one_or_none()
    if product is None:
        raise HTTPException(status_code=404, detail="Product not found")
    product.has_variants = True
    variant = ProductVariant(
        tenant_id=ctx.tenant_id,
        product_id=product.id,
        **payload.model_dump(),
    )
    db.add(variant)
    await db.commit()
    await db.refresh(variant)
    return variant


# ============================================================================
# 4. MODIFIER GROUPS & MODIFIERS (/api/v1/catalog/modifier-groups)
# ============================================================================


@router.get("/catalog/modifier-groups")
async def api_list_modifier_groups(
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    groups = (
        await db.execute(
            select(ModifierGroup)
            .where(ModifierGroup.tenant_id == ctx.tenant_id)
            .order_by(ModifierGroup.created_at.asc())
        )
    ).scalars().all()
    mods = (
        await db.execute(
            select(Modifier)
            .where(Modifier.tenant_id == ctx.tenant_id)
            .order_by(Modifier.sort_order.asc())
        )
    ).scalars().all()
    mods_map: dict[UUID, list[dict[str, Any]]] = {}
    for m in mods:
        mods_map.setdefault(m.modifier_group_id, []).append(
            {
                "id": str(m.id),
                "name_ar": m.name_ar,
                "name_en": m.name_en,
                "price_minor": m.price_minor,
                "calories": m.calories,
                "is_default": m.is_default,
                "is_available": m.is_available,
            }
        )
    return [
        {
            "id": str(g.id),
            "name_ar": g.name_ar,
            "name_en": g.name_en,
            "min_select": g.min_select,
            "max_select": g.max_select,
            "is_required": g.is_required,
            "allow_multiple_same_modifier": g.allow_multiple_same_modifier,
            "modifiers": mods_map.get(g.id, []),
        }
        for g in groups
    ]


@router.post("/catalog/modifier-groups", status_code=status.HTTP_201_CREATED)
async def api_create_modifier_group(
    payload: ModifierGroupCreate,
    ctx: CurrentContext = Depends(require_roles("owner", "chain_manager", "branch_manager")),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    if payload.max_select < payload.min_select:
        raise HTTPException(
            status_code=400, detail="max_select must be >= min_select"
        )
    group = ModifierGroup(
        tenant_id=ctx.tenant_id,
        name_ar=payload.name_ar,
        name_en=payload.name_en,
        min_select=payload.min_select,
        max_select=payload.max_select,
        is_required=payload.is_required,
        allow_multiple_same_modifier=payload.allow_multiple_same_modifier,
    )
    db.add(group)
    await db.flush()

    created_mods: list[Modifier] = []
    for m_in in payload.modifiers:
        mod = Modifier(
            tenant_id=ctx.tenant_id,
            modifier_group_id=group.id,
            **m_in.model_dump(),
        )
        db.add(mod)
        created_mods.append(mod)
    await db.commit()
    await db.refresh(group)
    return {
        "id": str(group.id),
        "name_ar": group.name_ar,
        "name_en": group.name_en,
        "min_select": group.min_select,
        "max_select": group.max_select,
        "is_required": group.is_required,
        "modifiers": [
            {
                "id": str(m.id),
                "name_ar": m.name_ar,
                "name_en": m.name_en,
                "price_minor": m.price_minor,
            }
            for m in created_mods
        ],
    }


# ============================================================================
# 5. CHANNEL-BASED MULTI-PRICE LISTS & RESOLUTION (/api/v1/catalog/price-lists)
# ============================================================================


@router.get("/catalog/price-lists", response_model=list[PriceListOut])
async def api_list_price_lists(
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[PriceList]:
    rows = (
        await db.execute(
            select(PriceList)
            .where(PriceList.tenant_id == ctx.tenant_id)
            .order_by(PriceList.channel.asc())
        )
    ).scalars().all()
    return list(rows)


@router.post("/catalog/price-lists", status_code=status.HTTP_201_CREATED)
async def api_create_price_list(
    payload: PriceListCreate,
    ctx: CurrentContext = Depends(require_roles("owner", "chain_manager", "branch_manager")),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    pl = PriceList(
        tenant_id=ctx.tenant_id,
        branch_id=payload.branch_id,
        name_ar=payload.name_ar,
        name_en=payload.name_en,
        channel=payload.channel.strip().lower(),
        tax_inclusive=payload.tax_inclusive,
        default_markup_pct=payload.default_markup_pct,
        is_active=payload.is_active,
    )
    db.add(pl)
    await db.flush()

    for item in payload.items:
        non_null = sum(
            1
            for x in (item.product_id, item.variant_id, item.modifier_id)
            if x is not None
        )
        if non_null != 1:
            raise HTTPException(
                status_code=400,
                detail="Each price_list_item must specify exactly one of product_id, variant_id, or modifier_id",
            )
        db.add(
            PriceListItem(
                tenant_id=ctx.tenant_id,
                price_list_id=pl.id,
                product_id=item.product_id,
                variant_id=item.variant_id,
                modifier_id=item.modifier_id,
                price_minor=item.price_minor,
            )
        )

    await log_audit_event(
        db=db,
        tenant_id=ctx.tenant_id,
        actor_user_id=ctx.user_id,
        actor_role_snapshot=ctx.role,
        action="price_list.created",
        entity_type="price_list",
        entity_id=pl.id,
        new_values={
            "channel": pl.channel,
            "tax_inclusive": pl.tax_inclusive,
            "default_markup_pct": str(pl.default_markup_pct),
            "items_count": len(payload.items),
        },
    )
    await db.commit()
    await db.refresh(pl)
    out = PriceListOut.model_validate(pl).model_dump(mode="json")
    out["items_count"] = len(payload.items)
    return out


@router.put("/catalog/price-lists/{price_list_id}/items")
async def api_upsert_price_list_items(
    price_list_id: UUID,
    items: list[PriceListItemInput],
    ctx: CurrentContext = Depends(require_roles("owner", "chain_manager", "branch_manager")),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    pl = (
        await db.execute(
            select(PriceList).where(
                PriceList.id == price_list_id, PriceList.tenant_id == ctx.tenant_id
            )
        )
    ).scalar_one_or_none()
    if pl is None:
        raise HTTPException(status_code=404, detail="Price list not found")

    upserted = 0
    for item in items:
        non_null = sum(
            1
            for x in (item.product_id, item.variant_id, item.modifier_id)
            if x is not None
        )
        if non_null != 1:
            raise HTTPException(
                status_code=400,
                detail="Specify exactly one target (product_id, variant_id, or modifier_id)",
            )
        stmt = select(PriceListItem).where(
            PriceListItem.tenant_id == ctx.tenant_id,
            PriceListItem.price_list_id == pl.id,
            PriceListItem.product_id == item.product_id,
            PriceListItem.variant_id == item.variant_id,
            PriceListItem.modifier_id == item.modifier_id,
        )
        existing = (await db.execute(stmt)).scalar_one_or_none()
        if existing is not None:
            existing.price_minor = item.price_minor
        else:
            db.add(
                PriceListItem(
                    tenant_id=ctx.tenant_id,
                    price_list_id=pl.id,
                    product_id=item.product_id,
                    variant_id=item.variant_id,
                    modifier_id=item.modifier_id,
                    price_minor=item.price_minor,
                )
            )
        upserted += 1

    await log_audit_event(
        db=db,
        tenant_id=ctx.tenant_id,
        actor_user_id=ctx.user_id,
        actor_role_snapshot=ctx.role,
        action="price_list.items_updated",
        entity_type="price_list",
        entity_id=pl.id,
        new_values={"channel": pl.channel, "upserted_count": upserted},
    )
    await db.commit()
    return {"price_list_id": str(pl.id), "upserted_count": upserted}


@router.get("/catalog/resolve-price")
async def api_resolve_channel_price(
    channel: str = Query(default="direct_web"),
    product_id: Optional[UUID] = Query(default=None),
    variant_id: Optional[UUID] = Query(default=None),
    modifier_id: Optional[UUID] = Query(default=None),
    branch_id: Optional[UUID] = Query(default=None),
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    return await resolve_channel_price(
        db=db,
        tenant_id=ctx.tenant_id,
        channel=channel,
        product_id=product_id,
        variant_id=variant_id,
        modifier_id=modifier_id,
        branch_id=branch_id or ctx.branch_id,
    )


@router.get("/catalog/menu")
async def api_get_staff_channel_menu(
    channel: str = Query(default="dine_in"),
    branch_id: Optional[UUID] = Query(default=None),
    include_unavailable: bool = Query(default=True),
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    return await build_channel_menu_tree(
        db=db,
        tenant_id=ctx.tenant_id,
        channel=channel,
        branch_id=branch_id or ctx.branch_id,
        include_unavailable=include_unavailable,
    )


# ============================================================================
# 6. PUBLIC DIRECT STOREFRONT MENU (/api/v1/public/{tenant_slug}/menu)
# ============================================================================


@router.get("/public/{tenant_slug}/menu")
async def api_get_public_storefront_menu(
    tenant_slug: str,
    channel: str = Query(default="direct_web"),
    branch_id: Optional[UUID] = Query(default=None),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    tenant = (
        await db.execute(select(Tenant).where(Tenant.slug == tenant_slug))
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(status_code=404, detail="Restaurant storefront not found")

    await set_rls_tenant(db, tenant.id)

    branches = (
        await db.execute(
            select(Branch)
            .where(Branch.tenant_id == tenant.id, Branch.is_active.is_(True))
            .order_by(Branch.is_main_branch.desc())
        )
    ).scalars().all()

    active_branch = None
    if branch_id:
        active_branch = next((b for b in branches if b.id == branch_id), None)
    if active_branch is None and branches:
        active_branch = branches[0]

    menu_tree = await build_channel_menu_tree(
        db=db,
        tenant_id=tenant.id,
        channel=channel,
        branch_id=active_branch.id if active_branch else None,
        include_unavailable=False,
    )
    return {
        "tenant": {
            "id": str(tenant.id),
            "slug": tenant.slug,
            "name_ar": tenant.name_ar,
            "name_en": tenant.name_en,
            "currency": tenant.currency,
            "logo_url": tenant.logo_url,
            "branding_theme": tenant.branding_theme,
        },
        "branches": [
            {
                "id": str(b.id),
                "code": b.code,
                "name_ar": b.name_ar,
                "name_en": b.name_en,
                "city": b.city,
                "area": b.area,
                "address_ar": b.address_ar,
                "phone": b.phone,
                "dine_in_service_charge_pct": str(b.dine_in_service_charge_pct),
                "default_vat_rate_pct": str(b.default_vat_rate_pct),
                "prices_tax_inclusive": b.prices_tax_inclusive,
            }
            for b in branches
        ],
        **menu_tree,
    }
