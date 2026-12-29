from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ...shared.config import settings
from ...shared.database import database, Rep
from .password import matches

router = APIRouter()


class Credentials(BaseModel):
    code: str = Field(max_length=80)
    password: str = Field("", max_length=256)


def current_rep(request: Request, db: Session = Depends(database)) -> Rep:
    code = request.session.get("code")
    rep = db.get(Rep, code) if code else None
    if not rep or not rep.territory or (not request.app.state.local_accounts and code not in settings.password_hashes):
        raise HTTPException(401, "Please sign in again")
    return rep


@router.get("/accounts")
def accounts(request: Request, db: Session = Depends(database)):
    if not request.app.state.local_accounts:
        return {"accounts": None}
    reps = db.scalars(select(Rep).where(Rep.territory != "").order_by(Rep.name, Rep.code))
    return {"accounts": [{"code": rep.code, "name": rep.name, "territory": rep.territory} for rep in reps]}


@router.post("/login")
def login(body: Credentials, request: Request, db: Session = Depends(database)):
    code = body.code.strip()
    if not request.app.state.local_accounts and not matches(body.password, settings.password_hashes.get(code, "")):
        raise HTTPException(401, "BDM account unavailable")
    rep = db.get(Rep, code)
    if not rep or not rep.territory:
        raise HTTPException(401, "Check your BDM code and password")
    request.session.clear()
    request.session["code"] = code
    return {"code": code}


@router.post("/logout")
def logout(request: Request):
    request.session.clear()
    return {"ok": True}
