from __future__ import annotations

import base64
import hashlib
import os
from typing import Optional

from cryptography.fernet import Fernet
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    APP_NAME: str = "RestoFlow — Restaurant OS API"
    APP_VERSION: str = "2.0.0"
    ENVIRONMENT: str = "development"
    DEBUG: bool = True
    API_V1_STR: str = "/api/v1"

    DATABASE_URL: str = "sqlite+aiosqlite:///./restoflow_dev.db"
    REDIS_URL: Optional[str] = None

    SECRET_KEY: str = "restoflow-jwt-secret-key-egypt-2026-production-grade-32b"
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 12
    REFRESH_TOKEN_EXPIRE_DAYS: int = 30

    ENCRYPTION_KEY: str = "restoflow-master-encryption-32b!"
    DEFAULT_CURRENCY: str = "EGP"
    DEFAULT_TIMEZONE: str = "Africa/Cairo"

    AUTO_CREATE_TABLES: bool = True
    AUTO_SEED_DEMO: bool = True
    ALLOW_DEMO_AUTH_BYPASS: bool = True

    GEMINI_API_KEY: Optional[str] = None
    OPENAI_API_KEY: Optional[str] = None

    @property
    def raw_encryption_key_32(self) -> bytes:
        """Derives a deterministic 32-byte key from ENCRYPTION_KEY for AES-256-GCM & Fernet."""
        return hashlib.sha256(self.ENCRYPTION_KEY.encode("utf-8")).digest()

    @property
    def fernet(self) -> Fernet:
        url_safe_key = base64.urlsafe_b64encode(self.raw_encryption_key_32)
        return Fernet(url_safe_key)

    def encrypt_secret(self, plaintext: str | bytes) -> bytes:
        """Encrypts sensitive tenant credentials using AES-256-GCM (nonce prepended)."""
        raw = plaintext.encode("utf-8") if isinstance(plaintext, str) else plaintext
        aesgcm = AESGCM(self.raw_encryption_key_32)
        nonce = os.urandom(12)
        ciphertext = aesgcm.encrypt(nonce, raw, None)
        return nonce + ciphertext

    def decrypt_secret(self, blob: bytes | str) -> str:
        """Decrypts AES-256-GCM (or Fernet fallback) encrypted credential bytes."""
        data = base64.b64decode(blob) if isinstance(blob, str) else blob
        try:
            nonce, ciphertext = data[:12], data[12:]
            aesgcm = AESGCM(self.raw_encryption_key_32)
            return aesgcm.decrypt(nonce, ciphertext, None).decode("utf-8")
        except Exception:
            return self.fernet.decrypt(data).decode("utf-8")


settings = Settings()
