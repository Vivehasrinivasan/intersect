import csv
import re
from argparse import ArgumentParser
from datetime import datetime, date
from collections import Counter, defaultdict
from sqlalchemy import select, text, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from ...shared.config import ROOT, settings
from ...shared.database import Base, engine, Event, Outlet, Plan, Rep
from ..planning.service import distance

ALIASES = {"madras": "Chennai", "mdu": "Madurai", "cbe": "Coimbatore", "tanjore": "Thanjavur",
           "tiruppur": "Tirupur", "tiruchirappalli": "Trichy", "nellai": "Tirunelveli"}


def read(name):
    with (ROOT / settings.csv_directory / (name + ".csv")).open(encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def parse_date(value):
    for pattern in ("%d/%m/%Y", "%Y-%m-%d", "%d-%b-%y"):
        try:
            return datetime.strptime(value, pattern).date().isoformat()
        except ValueError:
            continue
    raise ValueError("Unknown date format")


def normalize_phone(raw):
    digits = re.sub(r"\D", "", raw)
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    return digits if re.fullmatch(r"[6-9]\d{9}", digits) else ""


def upsert(db: Session, model, rows, fields):
    dialect = db.get_bind().dialect.name
    insert = pg_insert if dialect == "postgresql" else sqlite_insert
    table = model.__table__
    statement = insert(table)
    statement = statement.on_conflict_do_update(
        index_elements=[table.c.code],
        set_={field: statement.excluded[field] for field in fields},
    )
    for start in range(0, len(rows), 200):
        db.execute(statement, rows[start:start + 200])


def load(db: Session):
    reps = {}
    rep_rows = []
    for row in read("bdms"):
        territory = row["Territory"].strip()
        code = row["BDM Code"].strip()
        if not code or not territory or code in reps.values() or territory.casefold() in reps:
            raise ValueError("Each territory needs one unique primary BDM")
        reps[territory.casefold()] = code
        rep_rows.append(dict(code=code, name=row["Name"].strip(), territory=territory))
    outlets = {}
    rows = read("outlets")
    if not rep_rows or not rows:
        raise ValueError("Rep and outlet files must contain data")
    phones = Counter(normalize_phone(row["Phone"]) for row in rows)
    for row in rows:
        code = row["Outlet Code"].strip()
        if not code or code in outlets:
            raise ValueError("Missing or duplicate outlet code")
        town = row["Town"].strip().casefold()
        rep = reps.get(town) or reps[ALIASES.get(town, town).casefold()]
        phone = normalize_phone(row["Phone"])
        pin = None
        if row["Latitude"] and row["Longitude"]:
            lat, lng = float(row["Latitude"]), float(row["Longitude"])
            if -90 <= lat <= 90 and -180 <= lng <= 180 and (lat or lng):
                pin = [lat, lng]
        outlets[code] = dict(code=code, rep=rep, name=row["Outlet Name"].strip() or code,
                             owner=row["Owner Name"].strip(), type=row["Type"].strip(),
                             status=row["Status"].strip().lower(), phone=phone if phones[phone] == 1 else "",
                             pin=pin, nearby=False, shared=False, onboarded=parse_date(row["Onboarded"]),
                             billing={}, history=[])
    months = set()
    for row in read("billing-monthly"):
        month = row["Month"]
        date.fromisoformat(month + "-01")
        if settings.closed_month and month > settings.closed_month:
            continue
        billing = outlets[row["Outlet Code"]]["billing"]
        units, value = int(row["Units"]), int(row["Value"])
        if month in billing or min(units, value) < 0 or bool(units) != bool(value):
            raise ValueError("Review duplicate, negative or inconsistent invoice")
        billing[month] = {"units": units, "value": value}
        months.add(month)
    if not months:
        raise ValueError("A closed billing period is required")
    period = settings.closed_month or max(months)
    date.fromisoformat(period + "-01")
    seen = set()
    for row in read("visit-log"):
        if row["Visit ID"] in seen or row["BDM Code"] not in reps.values():
            raise ValueError("Invalid legacy visit")
        seen.add(row["Visit ID"])
        outlets[row["Outlet Code"]]["history"].append(dict(day=parse_date(row["Visit Date"]),
            purpose=row["Purpose"], note=row["Remarks"], time=row["Check In"]))
    groups = defaultdict(list)
    for data in outlets.values():
        if data["pin"]:
            groups[tuple(data["pin"])].append(data)
    pins = list(groups)
    for i, point in enumerate(pins):
        for other in pins[i+1:]:
            if abs(point[0] - other[0]) < .001 and distance(point, other) <= 50:
                for shop in groups[point] + groups[other]:
                    shop["nearby"] = True
    for code, data in outlets.items():
        data["history"].sort(key=lambda r: (r["day"], r["time"]), reverse=True)
        data["period"] = period
        data["months"] = sorted(months)
        data["shared"] = bool(data["pin"] and len(groups[tuple(data["pin"])]) > 1)
    upsert(db, Rep, rep_rows, ("name", "territory"))
    upsert(db, Outlet, [
        {"code": code, "rep": data["rep"], "data": data} for code, data in outlets.items()
    ], ("rep", "data"))
    # An older snapshot must never leave withdrawn assignments accessible.
    db.execute(update(Outlet).where(Outlet.code.not_in(outlets)).values(rep=""))
    db.execute(update(Rep).where(Rep.code.not_in(reps.values())).values(territory=""))
    return {
        "reps": len(reps),
        "outlets": len(outlets),
        "billing_rows": sum(len(data["billing"]) for data in outlets.values()),
        "visit_rows": len(seen),
        "closed_month": period,
    }


def empty_snapshot(connection):
    has_reps = connection.scalar(select(Rep.code).limit(1)) is not None
    has_outlets = connection.scalar(select(Outlet.code).limit(1)) is not None
    if has_reps != has_outlets:
        raise SystemExit("The bdm import is incomplete. Review the database before refreshing the CSVs.")
    if has_reps:
        return False
    if (connection.scalar(select(Event.id).limit(1)) is not None or
            connection.scalar(select(Plan.rep).limit(1)) is not None):
        raise SystemExit("The bdm database contains field work without a master snapshot. Review it before importing.")
    return True


if __name__ == "__main__":
    parser = ArgumentParser(description="Import the outlet and billing snapshot into PostgreSQL.")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--if-empty", action="store_true", help="Seed an empty bdm database during local setup.")
    mode.add_argument("--schema-only", action="store_true", help="Create missing tables without changing imported data.")
    args = parser.parse_args()
    try:
        with engine.begin() as connection:
            database_name = connection.scalar(text("select current_database()"))
            if (args.if_empty or args.schema_only) and database_name != "bdm":
                raise SystemExit("Setup requires the PostgreSQL database named bdm.")
            Base.metadata.create_all(connection)
            counts = None
            if not args.schema_only and (not args.if_empty or empty_snapshot(connection)):
                with Session(connection) as session, session.begin():
                    counts = load(session)
    except (SQLAlchemyError, OSError, KeyError, ValueError) as error:
        raise SystemExit(f"Import failed ({type(error).__name__}). Check the database access and source files.") from None
    if args.schema_only:
        print("BDM schema ready. Existing data was preserved.")
    elif counts is None:
        print("Preserved the existing BDM database. Use the manual import to refresh the snapshot.")
    else:
        print(f"Source data committed to {database_name}. {counts}")
