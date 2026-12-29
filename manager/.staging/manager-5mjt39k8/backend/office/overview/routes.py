from datetime import date, datetime

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..database import office_db
from src.shared.database import database
from src.shared.config import IST
from .service import overview

router = APIRouter()


@router.get("/overview")
def dashboard(day: date | None = None, field: Session = Depends(database),
              office: Session = Depends(office_db)):
    return overview(field, office, day or datetime.now(IST).date())
