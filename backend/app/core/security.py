from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import UUID

import bcrypt
import jwt
import pyotp

from app.core.config import settings


def hash_password(password: str) -> str:
    salt = bcrypt.gensalt(rounds=10)
    return bcrypt.hashpw(password.encode("utf-8"), salt).decode("utf-8")


def verify_password(plain_password: str, hashed_password: str | None) -> bool:
    if not hashed_password:
        return False
    try:
        return bcrypt.checkpw(
            plain_password.encode("utf-8"),
            hashed_password.encode("utf-8"),
        )
    except Exception:
        return False


def hash_pin(pin: str) -> str:
    salt = bcrypt.gensalt(rounds=8)
    return bcrypt.hashpw(pin.strip().encode("utf-8"), salt).decode("utf-8")


def verify_pin(plain_pin: str, hashed_pin: str | None) -> bool:
    if not hashed_pin:
        return False
    try:
        return bcrypt.checkpw(
            plain_pin.strip().encode("utf-8"),
            hashed_pin.encode("utf-8"),
        )
    except Exception:
        return False


def create_access_token(
    *,
    user_id: UUID | str,
    tenant_id: UUID | str,
    role: str = "owner",
    branch_id: UUID | str | None = None,
    permissions: list[str] | None = None,
    full_name: str = "",
    expires_delta: timedelta | None = None,
) -> str:
    now = datetime.now(timezone.utc)
    expire = now + (expires_delta or timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES))
    payload: dict[str, Any] = {
        "sub": str(user_id),
        "tenant_id": str(tenant_id),
        "role": role,
        "branch_id": str(branch_id) if branch_id else None,
        "permissions": permissions or [],
        "full_name": full_name,
        "token_type": "access",
        "iat": int(now.timestamp()),
        "exp": int(expire.timestamp()),
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.JWT_ALGORITHM)


def create_refresh_token(
    *,
    user_id: UUID | str,
    tenant_id: UUID | str,
    role: str = "owner",
    branch_id: UUID | str | None = None,
) -> str:
    now = datetime.now(timezone.utc)
    expire = now + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS)
    payload: dict[str, Any] = {
        "sub": str(user_id),
        "tenant_id": str(tenant_id),
        "role": role,
        "branch_id": str(branch_id) if branch_id else None,
        "token_type": "refresh",
        "iat": int(now.timestamp()),
        "exp": int(expire.timestamp()),
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.JWT_ALGORITHM)


def decode_token(token: str) -> dict[str, Any]:
    return jwt.decode(
        token,
        settings.SECRET_KEY,
        algorithms=[settings.JWT_ALGORITHM],
    )


def generate_totp_secret() -> str:
    return pyotp.random_base32()


def get_totp_uri(secret: str, account_name: str, issuer_name: str = "RestoFlow") -> str:
    return pyotp.totp.TOTP(secret).provisioning_uri(
        name=account_name,
        issuer_name=issuer_name,
    )


def verify_totp_code(secret: str, code: str) -> bool:
    if not secret or not code:
        return False
    totp = pyotp.TOTP(secret)
    return bool(totp.verify(code.strip(), valid_window=1))


def encrypt_credentials(plaintext: str | bytes) -> bytes:
    return settings.encrypt_secret(plaintext)


def decrypt_credentials(ciphertext: bytes | str) -> str:
    return settings.decrypt_secret(ciphertext)


def mask_secret(value: str, visible_tail: int = 4) -> str:
    if not value:
        return ""
    if len(value) <= visible_tail:
        return "*" * len(value)
    return f"{'*' * 8}{value[-visible_tail:]}"
