from datetime import datetime, timedelta, timezone
from typing import Annotated

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from fastapi import APIRouter, Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.models import User
from app.schemas import AccessToken, Account, Credentials

router = APIRouter(prefix="/auth", tags=["auth"])
Database = Annotated[Session, Depends(get_db)]
bearer = HTTPBearer(auto_error=False)
passwords = PasswordHasher()
dummy_hash = passwords.hash("unused-account-password")


def unauthorized(detail: str) -> HTTPException:
    return HTTPException(401, detail, headers={"WWW-Authenticate": "Bearer"})


def current_user(
    db: Database,
    auth: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
) -> User:
    if auth is None:
        raise unauthorized("Log in to continue.")
    try:
        payload = jwt.decode(
            auth.credentials,
            get_settings().jwt_secret.get_secret_value(),
            algorithms=["HS256"],
            options={"require": ["sub", "exp"]},
        )
        user_id = int(payload["sub"])
    except (jwt.InvalidTokenError, ValueError, TypeError) as exc:
        raise unauthorized("Your session expired or is invalid. Log in again.") from exc
    if not 0 < user_id <= 2_147_483_647:
        raise unauthorized("Your session is invalid. Log in again.")
    user = db.get(User, user_id)
    if user is None:
        raise unauthorized("Account unavailable.")
    return user


CurrentUser = Annotated[User, Depends(current_user)]


@router.post("/register", status_code=201)
def register(body: Credentials, db: Database) -> Account:
    created = db.execute(
        insert(User)
        .values(email=body.email.casefold(), password_hash=passwords.hash(body.password))
        .on_conflict_do_nothing(index_elements=[User.email])
        .returning(User.id, User.email)
    ).one_or_none()
    if created is None:
        raise HTTPException(409, "An account already uses that email.")
    db.commit()
    return Account(id=created.id, email=created.email)


@router.post("/login")
def login(body: Credentials, db: Database) -> AccessToken:
    user = db.scalar(select(User).where(User.email == body.email.casefold()))
    try:
        passwords.verify(user.password_hash if user else dummy_hash, body.password)
    except (VerificationError, InvalidHashError) as exc:
        raise unauthorized("Check your email and password.") from exc
    if user is None:
        raise unauthorized("Check your email and password.")
    if passwords.check_needs_rehash(user.password_hash):
        user.password_hash = passwords.hash(body.password)
        db.commit()
    token = jwt.encode(
        {"sub": str(user.id), "exp": datetime.now(timezone.utc) + timedelta(hours=1)},
        get_settings().jwt_secret.get_secret_value(),
        algorithm="HS256",
    )
    return AccessToken(access_token=token)


@router.get("/me")
def me(user: CurrentUser) -> Account:
    return Account.model_validate(user)
