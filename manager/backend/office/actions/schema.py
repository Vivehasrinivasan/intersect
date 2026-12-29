from datetime import date
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class Action(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    id: UUID
    thread: str = Field(min_length=1, max_length=500)
    revision: int = Field(ge=0)
    code: str
    rep: str
    visit: str = ""
    category: Literal["Review", "Survey", "Promise", "Task", "Master", "Order", "Collection", "Cover", "Cover request"]
    change: Literal["Assign", "Acknowledge", "Start", "Reply", "Return", "Return report", "Resolve", "Confirm",
                    "Reopen", "Cancel", "Accept exception", "Unresolved", "Request correction",
                    "Request pin correction", "Accept order", "Reconcile", "Dispute", "Approve cover", "Decline cover",
                    "Approve survey", "Decline edit", "Archive survey", "Restore survey"]
    note: str = Field(min_length=1, max_length=500)
    due: date | None = None
    cover_rep: str | None = None
