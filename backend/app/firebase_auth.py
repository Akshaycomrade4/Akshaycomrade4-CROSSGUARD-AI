import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Optional

import firebase_admin
from firebase_admin import auth as firebase_auth_sdk
from firebase_admin import credentials
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.config import settings

bearer_scheme = HTTPBearer(auto_error=False)


@dataclass
class AuthenticatedUser:
    uid: str
    email: Optional[str] = None
    name: Optional[str] = None
    email_verified: bool = False
    picture: Optional[str] = None


class FirebaseAdminManager:
    """Manages one-time initialization of Firebase Admin SDK."""

    def __init__(self) -> None:
        self._initialized = False
        self._init_error: Optional[str] = None

    @property
    def is_configured(self) -> bool:
        return self._initialized and self._init_error is None

    @property
    def status_message(self) -> str:
        if self._initialized:
            return "Firebase Admin SDK initialized"
        return self._init_error or "Firebase Admin SDK not initialized"

    def initialize(self) -> None:
        if firebase_admin._apps:
            self._initialized = True
            self._init_error = None
            return

        options: dict[str, Any] = {}
        if settings.FIREBASE_PROJECT_ID:
            options["projectId"] = settings.FIREBASE_PROJECT_ID

        sa_json = (getattr(settings, "FIREBASE_SERVICE_ACCOUNT_JSON", "") or "").strip()
        if sa_json:
            try:
                cred = credentials.Certificate(json.loads(sa_json))
                firebase_admin.initialize_app(cred, options or None)
                self._initialized = True
                self._init_error = None
                return
            except Exception as exc:
                self._initialized = False
                self._init_error = f"Failed to initialize Firebase Admin SDK from FIREBASE_SERVICE_ACCOUNT_JSON: {exc}"
                return

        sa_path = Path(settings.FIREBASE_SERVICE_ACCOUNT_PATH)
        if not sa_path.is_file():
            self._initialized = False
            self._init_error = (
                f"Firebase service-account JSON not found at '{sa_path}'. "
                "Provide FIREBASE_SERVICE_ACCOUNT_PATH or FIREBASE_SERVICE_ACCOUNT_JSON to verify live tokens."
            )
            return

        try:
            cred = credentials.Certificate(str(sa_path))
            firebase_admin.initialize_app(cred, options or None)
            self._initialized = True
            self._init_error = None
        except Exception as exc:
            self._initialized = False
            self._init_error = f"Failed to initialize Firebase Admin SDK: {exc}"


firebase_manager = FirebaseAdminManager()


def verify_firebase_id_token(id_token: str) -> AuthenticatedUser:
    """Verify a Firebase ID token using firebase_admin.auth.verify_id_token."""
    if not firebase_manager.is_configured:
        firebase_manager.initialize()

    if not firebase_manager.is_configured:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=(
                "Firebase Admin authentication is not configured on the server. "
                f"{firebase_manager.status_message}"
            ),
            headers={"WWW-Authenticate": "Bearer"},
        )

    try:
        decoded = firebase_auth_sdk.verify_id_token(id_token, check_revoked=False)
    except firebase_auth_sdk.ExpiredIdTokenError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Firebase ID token has expired. Please re-authenticate.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc
    except firebase_auth_sdk.RevokedIdTokenError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Firebase ID token has been revoked.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or malformed Firebase ID token.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc

    uid = decoded.get("uid") or decoded.get("sub")
    if not uid:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Verified token does not contain a valid UID.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    return AuthenticatedUser(
        uid=uid,
        email=decoded.get("email"),
        name=decoded.get("name"),
        email_verified=bool(decoded.get("email_verified", False)),
        picture=decoded.get("picture"),
    )


def get_current_user(
    credentials_header: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
) -> AuthenticatedUser:
    """FastAPI dependency protecting endpoints via Firebase Bearer ID tokens."""
    if credentials_header is None or credentials_header.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing Authorization Bearer token.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    token = credentials_header.credentials.strip()
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Empty Authorization Bearer token.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    return verify_firebase_id_token(token)
