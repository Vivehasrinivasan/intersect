"""Authenticated offline map catalog, PMTiles range serving, road graph, and route proxy."""
from collections import defaultdict
from datetime import date, datetime
from hashlib import sha256
import json
import math
import re
from pathlib import Path
from urllib.error import URLError
from urllib.request import Request as UrlRequest, urlopen

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from ...shared.config import IST, ROOT, settings
from ...shared.database import Outlet, Plan, Rep, database
from ..auth.routes import current_rep
from ..planning.service import distance

router = APIRouter(prefix="/offline-maps")

SAFE_ID = re.compile(r"^[a-z0-9][a-z0-9_-]{0,40}$")
PADDING_DEG = 0.04  # ~4.4 km padding around territory outlets


def maps_dir() -> Path:
    configured = settings.maps_directory
    return configured if configured.is_absolute() else (ROOT / configured).resolve()


def slugify(territory: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", territory.strip().lower()).strip("-")


def file_sha256(path: Path) -> str:
    digest = sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def pack_files(pack_id: str) -> tuple[Path, Path]:
    if not SAFE_ID.match(pack_id):
        raise HTTPException(400, "Invalid map pack identifier")
    folder = maps_dir()
    tiles = (folder / f"{pack_id}.pmtiles").resolve()
    graph = (folder / f"{pack_id}.graph.json").resolve()
    if folder not in tiles.parents or folder not in graph.parents:
        raise HTTPException(400, "Invalid map pack path")
    return tiles, graph


def load_catalog(db: Session) -> list[dict]:
    reps = {r.code: r for r in db.scalars(select(Rep).where(Rep.territory != ""))}
    grouped = defaultdict(list)
    for outlet in db.scalars(select(Outlet).where(Outlet.rep != "")):
        pin = outlet.data.get("pin")
        if pin and len(pin) == 2:
            grouped[outlet.rep].append((float(pin[0]), float(pin[1])))
    packs = []
    for rep_code, rep in sorted(reps.items(), key=lambda item: item[1].territory):
        points = grouped.get(rep_code, [])
        if not points:
            continue
        lats = [p[0] for p in points]
        lngs = [p[1] for p in points]
        bbox = [
            round(min(lngs) - PADDING_DEG, 5),
            round(min(lats) - PADDING_DEG, 5),
            round(max(lngs) + PADDING_DEG, 5),
            round(max(lats) + PADDING_DEG, 5),
        ]
        pack_id = slugify(rep.territory)
        tiles_path, graph_path = pack_files(pack_id)
        tiles_size = tiles_path.stat().st_size if tiles_path.is_file() else 0
        graph_size = graph_path.stat().st_size if graph_path.is_file() else 0
        tiles_hash = ""
        manifest_path = maps_dir() / "catalog.json"
        if manifest_path.is_file():
            try:
                manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
                entry = manifest.get("packs", {}).get(pack_id, {})
                tiles_hash = entry.get("tiles_sha256", "")
            except (ValueError, OSError):
                pass
        packs.append(dict(
            id=pack_id,
            territory=rep.territory,
            label=f"{rep.territory} area",
            rep=rep_code,
            bbox=bbox,
            pinnedOutlets=len(points),
            hasTiles=tiles_path.is_file(),
            hasGraph=graph_path.is_file(),
            tilesBytes=tiles_size,
            graphBytes=graph_size,
            totalBytes=tiles_size + graph_size,
            tilesSha256=tiles_hash,
            version=int(max(
                tiles_path.stat().st_mtime if tiles_path.is_file() else 0,
                graph_path.stat().st_mtime if graph_path.is_file() else 0,
            )),
        ))
    return packs


def fetch_osrm_route(from_pin: list[float], to_pin: list[float], timeout: float = 4.5) -> dict | None:
    """Query public OSRM for road polyline and turn cues; return None cleanly on failure."""
    coords = f"{from_pin[1]:.6f},{from_pin[0]:.6f};{to_pin[1]:.6f},{to_pin[0]:.6f}"
    url = (
        f"https://router.project-osrm.org/route/v1/driving/{coords}"
        "?overview=full&geometries=geojson&steps=true"
    )
    req = UrlRequest(url, headers={"User-Agent": "Intersect-FieldSales/1.0"})
    try:
        with urlopen(req, timeout=timeout) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except (URLError, TimeoutError, ValueError, OSError):
        return None
    if data.get("code") != "Ok" or not data.get("routes"):
        return None
    route = data["routes"][0]
    geom = route.get("geometry", {}).get("coordinates") or []
    if len(geom) < 2:
        return None
    steps = []
    for leg in route.get("legs", []):
        for step in leg.get("steps", []):
            maneuver = step.get("maneuver", {})
            loc = maneuver.get("location")
            name = (step.get("name") or "").strip()
            mtype = maneuver.get("type", "continue")
            modifier = maneuver.get("modifier", "")
            dist_m = round(float(step.get("distance", 0)))
            if mtype == "arrive":
                text = "Arrive at destination"
            elif mtype == "depart":
                text = f"Head {modifier} on {name}" if modifier and name else (f"Start on {name}" if name else "Start route")
            else:
                action = f"{mtype} {modifier}".strip().capitalize()
                text = f"{action} onto {name}" if name else action
            steps.append(dict(
                text=text,
                distance_m=dist_m,
                duration_s=round(float(step.get("duration", 0))),
                road=name,
                location=[loc[1], loc[0]] if loc and len(loc) == 2 else None,
            ))
    return dict(
        source="osrm",
        distance_m=round(float(route.get("distance", 0))),
        duration_s=round(float(route.get("duration", 0))),
        coordinates=[[round(c[0], 6), round(c[1], 6)] for c in geom],
        steps=steps[:40],
    )


def straight_route(from_pin: list[float], to_pin: list[float]) -> dict:
    dist_m = round(distance(from_pin, to_pin))
    # Assume ~25 km/h (~6.94 m/s) urban travel fallback
    dur_s = round(dist_m / 6.94) if dist_m else 0
    return dict(
        source="straight",
        distance_m=dist_m,
        duration_s=dur_s,
        coordinates=[
            [round(from_pin[1], 6), round(from_pin[0], 6)],
            [round(to_pin[1], 6), round(to_pin[0], 6)],
        ],
        steps=[dict(text=f"Proceed toward destination ({dist_m} m straight-line)",
                    distance_m=dist_m, duration_s=dur_s, road="", location=to_pin)],
    )


@router.get("/catalog")
def catalog(rep: Rep = Depends(current_rep), db: Session = Depends(database)):
    packs = load_catalog(db)
    current_id = slugify(rep.territory)
    return dict(currentPackId=current_id, packs=packs)


@router.get("/route")
def route_between(
    from_lat: float = Query(ge=-90, le=90),
    from_lng: float = Query(ge=-180, le=180),
    to_lat: float = Query(ge=-90, le=90),
    to_lng: float = Query(ge=-180, le=180),
    rep: Rep = Depends(current_rep),
):
    origin = [from_lat, from_lng]
    dest = [to_lat, to_lng]
    if not (math.isfinite(from_lat) and math.isfinite(from_lng) and math.isfinite(to_lat) and math.isfinite(to_lng)):
        raise HTTPException(422, "Invalid coordinates")
    found = fetch_osrm_route(origin, dest)
    return found or straight_route(origin, dest)


@router.get("/beat-bundle")
def beat_bundle(day: date | None = None, rep: Rep = Depends(current_rep), db: Session = Depends(database)):
    target = day or datetime.now(IST).date()
    day_str = target.isoformat()
    week = (target - __import__("datetime").timedelta(days=target.weekday())).isoformat()
    plan = db.get(Plan, (rep.code, week))
    stop_codes = plan.days.get(day_str, []) if plan else []
    outlets = {o.code: o for o in db.scalars(select(Outlet).where(Outlet.code.in_(stop_codes)))} if stop_codes else {}
    stops = []
    for code in stop_codes:
        o = outlets.get(code)
        if not o or not o.data.get("pin"):
            continue
        pin = o.data["pin"]
        stops.append(dict(code=code, name=o.data.get("name", code), pin=[float(pin[0]), float(pin[1])]))
    routes = {}
    for prev, curr in zip(stops, stops[1:]):
        key = f"{prev['code']}->{curr['code']}"
        routes[key] = fetch_osrm_route(prev["pin"], curr["pin"], timeout=3.5) or straight_route(prev["pin"], curr["pin"])
    lats = [s["pin"][0] for s in stops]
    lngs = [s["pin"][1] for s in stops]
    bbox = [
        round(min(lngs) - 0.025, 5),
        round(min(lats) - 0.025, 5),
        round(max(lngs) + 0.025, 5),
        round(max(lats) + 0.025, 5),
    ] if stops else None
    pack_id = slugify(rep.territory)
    tiles_path, graph_path = pack_files(pack_id)
    return dict(
        day=day_str,
        packId=pack_id,
        territory=rep.territory,
        stopCodes=[s["code"] for s in stops],
        stops=stops,
        bbox=bbox,
        routes=routes,
        hasTiles=tiles_path.is_file(),
        hasGraph=graph_path.is_file(),
        generatedAt=datetime.now(IST).isoformat(),
    )


@router.get("/{pack_id}/tiles.pmtiles")
def serve_tiles(pack_id: str, request: Request, rep: Rep = Depends(current_rep)):
    tiles_path, _ = pack_files(pack_id)
    if not tiles_path.is_file():
        raise HTTPException(404, "Offline map tiles not installed on server")
    size = tiles_path.stat().st_size
    range_header = request.headers.get("range")
    if not range_header:
        return FileResponse(
            tiles_path,
            media_type="application/octet-stream",
            headers={"Accept-Ranges": "bytes", "Cache-Control": "private, max-age=86400"},
        )
    match = re.match(r"bytes=(\d*)-(\d*)", range_header.strip())
    if not match:
        return Response(status_code=416, headers={"Content-Range": f"bytes */{size}"})
    start_str, end_str = match.groups()
    start = int(start_str) if start_str else 0
    end = int(end_str) if end_str else size - 1
    end = min(end, size - 1)
    if start < 0 or start > end or start >= size:
        return Response(status_code=416, headers={"Content-Range": f"bytes */{size}"})
    length = end - start + 1

    def stream():
        with tiles_path.open("rb") as handle:
            handle.seek(start)
            remaining = length
            while remaining > 0:
                chunk = handle.read(min(65536, remaining))
                if not chunk:
                    break
                remaining -= len(chunk)
                yield chunk

    return StreamingResponse(
        stream(),
        status_code=206,
        media_type="application/octet-stream",
        headers={
            "Accept-Ranges": "bytes",
            "Content-Range": f"bytes {start}-{end}/{size}",
            "Content-Length": str(length),
            "Cache-Control": "private, max-age=86400",
        },
    )


@router.get("/{pack_id}/graph.json")
def serve_graph(pack_id: str, rep: Rep = Depends(current_rep)):
    _, graph_path = pack_files(pack_id)
    if not graph_path.is_file():
        raise HTTPException(404, "Offline road graph not available for this territory")
    return FileResponse(
        graph_path,
        media_type="application/json",
        headers={"Cache-Control": "private, max-age=86400"},
    )
