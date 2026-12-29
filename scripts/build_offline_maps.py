"""Build compact real OpenStreetMap road graphs (and optional PMTiles extracts) per territory.

Usage:
  python scripts/build_offline_maps.py --territory Karur
  python scripts/build_offline_maps.py --all
  python scripts/build_offline_maps.py --territory Karur --pmtiles-source tamil-nadu.pmtiles
"""
from argparse import ArgumentParser
from collections import defaultdict
import csv
from hashlib import sha256
import json
import math
from pathlib import Path
import re
import shutil
import subprocess
import time
from urllib.parse import urlencode
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "bdm/backend/maps_data"
ALIASES = {
    "madras": "Chennai", "mdu": "Madurai", "cbe": "Coimbatore", "tanjore": "Thanjavur",
    "tiruppur": "Tirupur", "tiruchirappalli": "Trichy", "nellai": "Tirunelveli",
}
PADDING_DEG = 0.04
HIGHWAY_WEIGHT = {
    "motorway": 1, "trunk": 1, "primary": 2, "secondary": 2, "tertiary": 3,
    "unclassified": 4, "residential": 4, "living_street": 4, "service": 5,
    "motorway_link": 2, "trunk_link": 2, "primary_link": 2, "secondary_link": 2, "tertiary_link": 3,
}
OVERPASS_URLS = (
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
)


def haversine_m(lat1, lng1, lat2, lng2):
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(min(1.0, a)))


def slugify(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.strip().lower()).strip("-")


def territory_bboxes() -> dict[str, list[float]]:
    pts = defaultdict(list)
    with (ROOT / "csvs" / "outlets.csv").open(encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            if not row.get("Latitude") or not row.get("Longitude"):
                continue
            town = row["Town"].strip()
            town = ALIASES.get(town.lower(), town).title()
            pts[town].append((float(row["Latitude"]), float(row["Longitude"])))
    result = {}
    for name, coords in sorted(pts.items()):
        lats = [c[0] for c in coords]
        lngs = [c[1] for c in coords]
        result[name] = [
            round(min(lngs) - PADDING_DEG, 5),
            round(min(lats) - PADDING_DEG, 5),
            round(max(lngs) + PADDING_DEG, 5),
            round(max(lats) + PADDING_DEG, 5),
        ]
    return result


def fetch_overpass(bbox: list[float]) -> dict:
    min_lng, min_lat, max_lng, max_lat = bbox
    classes = "|".join(HIGHWAY_WEIGHT.keys())
    query = (
        f"[out:json][timeout:60];"
        f'way["highway"~"^({classes})$"]({min_lat},{min_lng},{max_lat},{max_lng});'
        "(._;>;);out skel qt;"
    )
    query = (
        f"[out:json][timeout:60];"
        f'way["highway"~"^({classes})$"]({min_lat},{min_lng},{max_lat},{max_lng});'
        "out body;>;out skel qt;"
    )
    payload = urlencode({"data": query}).encode("utf-8")
    last_error = None
    for endpoint in OVERPASS_URLS:
        req = Request(endpoint, data=payload, headers={"User-Agent": "Intersect-OfflineMaps/1.0"})
        try:
            with urlopen(req, timeout=75) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except Exception as exc:
            last_error = exc
            time.sleep(1.5)
    raise RuntimeError(f"Overpass fetch failed: {last_error}")


def build_graph(osm_data: dict, bbox: list[float], territory: str) -> dict:
    node_coords = {}
    for el in osm_data.get("elements", []):
        if el.get("type") == "node":
            node_coords[el["id"]] = (round(el["lat"], 6), round(el["lon"], 6))

    used = {}
    nodes = []
    edges = []
    lines = []

    def index_node(osm_id):
        if osm_id not in used:
            lat, lng = node_coords[osm_id]
            used[osm_id] = len(nodes)
            nodes.append([lat, lng])
        return used[osm_id]

    for el in osm_data.get("elements", []):
        if el.get("type") != "way":
            continue
        tags = el.get("tags") or {}
        hw = tags.get("highway", "")
        if hw not in HIGHWAY_WEIGHT:
            continue
        refs = [r for r in el.get("nodes", []) if r in node_coords]
        if len(refs) < 2:
            continue
        name = (tags.get("name") or tags.get("name:en") or "").strip()
        oneway = tags.get("oneway") == "yes"
        reverse = tags.get("oneway") == "-1"
        rank = HIGHWAY_WEIGHT[hw]
        line_coords = []
        for r in refs:
            lat, lng = node_coords[r]
            line_coords.append([lng, lat])
        # Keep geometry compact for rendering inside MapLibre without lag
        lines.append({"c": line_coords, "n": name, "h": hw, "r": rank})
        for a, b in zip(refs, refs[1:]):
            ia, ib = index_node(a), index_node(b)
            la, lna = nodes[ia]
            lb, lnb = nodes[ib]
            dist_m = round(haversine_m(la, lna, lb, lnb), 1)
            if dist_m <= 0:
                continue
            if not reverse:
                edges.append([ia, ib, dist_m, name, rank])
            if not oneway:
                edges.append([ib, ia, dist_m, name, rank])

    return {
        "territory": territory,
        "bbox": bbox,
        "source": "OpenStreetMap Overpass",
        "nodes": nodes,
        "edges": edges,
        "lines": lines,
    }


def extract_pmtiles(source: str, bbox: list[float], out_path: Path):
    cli = shutil.which("pmtiles")
    if not cli:
        print("pmtiles CLI not found — skipped .pmtiles extract (road graph JSON will still render offline!).")
        return False
    bbox_arg = ",".join(str(x) for x in bbox)
    cmd = [cli, "extract", source, str(out_path), f"--bbox={bbox_arg}", "--maxzoom=15"]
    subprocess.run(cmd, check=True)
    return out_path.is_file()


def file_sha256(path: Path) -> str:
    h = sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def main():
    parser = ArgumentParser()
    parser.add_argument("--territory", action="append", default=[])
    parser.add_argument("--all", action="store_true")
    parser.add_argument("--pmtiles-source", default="")
    args = parser.parse_args()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    bboxes = territory_bboxes()
    chosen = list(bboxes.keys()) if args.all else args.territory
    if not chosen:
        raise SystemExit(f"Pass --all or --territory. Available: {', '.join(bboxes)}")

    manifest_path = OUT_DIR / "catalog.json"
    manifest = {"packs": {}}
    if manifest_path.is_file():
        try:
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        except ValueError:
            pass

    for name in chosen:
        match = next((k for k in bboxes if k.lower() == name.lower()), None)
        if not match:
            raise SystemExit(f"Unknown territory: {name}")
        bbox = bboxes[match]
        slug = slugify(match)
        print(f"Fetching real OSM road network for {match} {bbox}...")
        osm = fetch_overpass(bbox)
        graph = build_graph(osm, bbox, match)
        graph_path = OUT_DIR / f"{slug}.graph.json"
        graph_path.write_text(json.dumps(graph, separators=(",", ":")), encoding="utf-8")
        print(f"Saved {graph_path.name}: {len(graph['nodes'])} nodes, {len(graph['edges'])} edges, "
              f"{len(graph['lines'])} roads ({graph_path.stat().st_size // 1024} KB)")

        entry = {"territory": match, "bbox": bbox, "graph_bytes": graph_path.stat().st_size}
        if args.pmtiles_source:
            tiles_path = OUT_DIR / f"{slug}.pmtiles"
            if extract_pmtiles(args.pmtiles_source, bbox, tiles_path):
                entry["tiles_bytes"] = tiles_path.stat().st_size
                entry["tiles_sha256"] = file_sha256(tiles_path)
        manifest.setdefault("packs", {})[slug] = entry

    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"Updated {manifest_path}")


if __name__ == "__main__":
    main()
