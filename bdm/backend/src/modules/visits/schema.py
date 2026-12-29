from datetime import date
from typing import Literal, Annotated
from uuid import UUID
from pydantic import BaseModel, Field, ConfigDict, AwareDatetime, model_validator, StringConstraints

Text = Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)]


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class Fix(StrictModel):
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)
    accuracy: float = Field(gt=0)
    captured: AwareDatetime


class SurveyAnswer(StrictModel):
    question: Text = Field(min_length=1)
    answer: Text = Field(min_length=1)


class Visit(StrictModel):
    kind: Literal["visit"]
    code: Text
    started: AwareDatetime
    finished: AwareDatetime
    outcome: Literal["Owner", "Staff", "Closed", "Unavailable", "Wrong address", "Call", "Skipped", "Cover request"]
    fix: Fix | None = None
    card: Text = ""
    exception: Text = ""
    review: Text = ""
    review_previous: date | None = None
    review_current: date | None = None
    blocker: Text = ""
    questions: list[SurveyAnswer] = Field(default_factory=list, max_length=5)
    action: Text = ""
    assignee: Literal["BDM", "Manager"] = "BDM"
    due: date | None = None
    payment: Literal["None", "Reported", "Promised", "Disputed"] = "None"
    amount: int = Field(default=0, ge=0, le=999999999)
    reference: Text = ""
    order: Text = ""
    quantity: int = Field(default=0, ge=0, le=9999)
    no_order: Text = ""
    recap: Literal["Agreed", "Disputed", "Declined", "Unavailable"] = "Unavailable"

    @model_validator(mode="after")
    def validate_answers(self):
        if self.finished < self.started:
            raise ValueError("Check your device clock")
        if (self.review_previous is None) != (self.review_current is None):
            raise ValueError("Choose both purchase comparison dates")
        if self.review_previous and self.review_current:
            if self.outcome not in ("Owner", "Staff"):
                raise ValueError("Purchase comparisons require a conversation")
            if self.review_previous >= self.review_current:
                raise ValueError("The previous purchase date must be before the current date")
        if self.outcome in ("Owner", "Staff"):
            if not self.review or not self.blocker:
                raise ValueError("Record the comparison and blocker")
            if self.payment in ("Reported", "Promised") and not self.amount:
                raise ValueError("Enter a positive payment amount")
            if (self.quantity and not self.order) or (not self.quantity and not self.no_order):
                raise ValueError("Enter a model and quantity or a reason for no order")
        elif self.quantity or self.amount or self.payment != "None" or self.questions:
            raise ValueError("Attempts and calls cannot record commercial outcomes")
        if self.outcome in ("Skipped","Cover request") and not self.exception:
            raise ValueError("Explain the schedule change")
        if self.outcome == "Cover request" and self.assignee != "Manager":
            raise ValueError("Cover needs a manager")
        if self.outcome not in ("Owner", "Staff") or self.payment == "Promised" or self.action or self.due:
            if not self.due or not self.action:
                raise ValueError("Follow-up needs a next step and date")
        return self


Clock = Annotated[str, Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")]


class Shift(StrictModel):
    start: Clock
    end: Clock
    breakMinutes: int = Field(ge=0, le=600)
    origin: Text = ""
    destination: Text = ""


class Beat(StrictModel):
    kind: Literal["beat"]
    week: date
    revision: int = Field(ge=0)
    days: dict[date, list[Text]]
    appointments: dict[Text, Clock] = {}
    shifts: dict[date, Shift] = {}
    reason: Text = Field(min_length=1)


class Resolve(StrictModel):
    kind: Literal["resolve"]
    visit: UUID
    note: Text = Field(min_length=1)


class ReportCorrection(StrictModel):
    kind: Literal["report"]
    review: Text = Field(min_length=1)
    blocker: Text = Field(min_length=1)
    review_previous: date | None = None
    review_current: date | None = None
    questions: list[SurveyAnswer] = Field(default_factory=list, max_length=5)

    @model_validator(mode="after")
    def comparison_dates(self):
        if (self.review_previous is None) != (self.review_current is None) or (
                self.review_previous and self.review_previous >= self.review_current):
            raise ValueError("Choose both purchase dates in chronological order")
        return self


class OrderCorrection(StrictModel):
    kind: Literal["order"]
    order: Text = Field(min_length=1)
    quantity: int = Field(gt=0, le=9999)


class CollectionCorrection(StrictModel):
    kind: Literal["collection"]
    amount: int = Field(gt=0, le=999999999)
    reference: Text = Field(min_length=1)


class Reply(StrictModel):
    kind: Literal["reply"]
    thread: Text = Field(min_length=1)
    revision: int = Field(ge=0)
    change: Literal["Acknowledge", "Start", "Reply", "Correct", "Dispute", "Resolve", "Confirm", "Reopen", "Request edit"]
    note: Text = Field(min_length=1)
    correction: ReportCorrection | OrderCorrection | CollectionCorrection | None = Field(default=None, discriminator="kind")


class VisitNote(StrictModel):
    kind: Literal["visit_note"]
    visit: UUID
    review: Text = Field(min_length=1)
    blocker: Text = Field(min_length=1)
    questions: list[SurveyAnswer] = Field(default_factory=list, max_length=5)


class Operation(StrictModel):
    id: UUID
    actor: str
    data: Visit | Beat | Resolve | Reply | VisitNote = Field(discriminator="kind")
