"""Derives shared-track subway corridors and interlockings strictly from public MTA GTFS geometry (public/transit/subway.json)."""

from __future__ import annotations

from collections import defaultdict
import json
from pathlib import Path
from typing import Any

TRUNK_PREFIXES = (
    ("queens_blvd", {"E", "F", "M", "R"}),
    ("eighth_ave", {"A", "C", "E"}),
    ("lexington", {"4", "5", "6"}),
    ("broadway", {"N", "Q", "R", "W"}),
    ("sixth_ave", {"B", "D", "F", "M"}),
    ("seventh_ave", {"1", "2", "3"}),
    ("eastern_pkwy", {"2", "3", "4", "5"}),
    ("nassau_jamaica", {"J", "Z"}),
)

INTERLOCKING_NAMES = (
    "DeKalb Av",
    "Jay St-MetroTech",
    "Queens Plaza",
    "59 St-Columbus Circle",
    "34 St-Herald Sq",
    "Atlantic Av-Barclays Ctr",
    "Canal St",
    "Hoyt-Schermerhorn Sts",
    "Franklin Av",
    "145 St",
    "Broadway Junction",
    "Times Sq-42 St",
    "Grand Central-42 St",
    "59 St",
    "Lexington Av/59 St",
    "Jackson Hts-Roosevelt Av",
    "Forest Hills-71 Av",
    "West 4 St-Wash Sq",
    "14 St-Union Sq",
)


def classify_corridor(routes: list[str]) -> str:
    rset = set(routes)
    best_name = f"trunk_{'_'.join(sorted(routes))}"
    best_overlap = 0
    for name, members in TRUNK_PREFIXES:
        overlap = len(rset & members)
        if overlap >= 2 and overlap > best_overlap:
            best_overlap = overlap
            best_name = name
    return best_name


def build_corridors(subway_json_path: Path) -> dict[str, Any]:
    """Builds directed shared-track segment map and major interlocking flags from MTA GTFS shapes."""
    data = json.loads(subway_json_path.read_text(encoding="utf-8"))
    stations = {
        feat["properties"]["id"]: {
            "name": feat["properties"].get("name", ""),
            "routes": sorted(feat["properties"].get("routes", "").split()),
            "lon": float(feat["geometry"]["coordinates"][0]),
            "lat": float(feat["geometry"]["coordinates"][1]),
        }
        for feat in data.get("stations", {}).get("features", [])
    }

    stop_m: dict[str, dict[str, float]] = data.get("stopM", {})
    pair_routes: dict[tuple[str, str], set[str]] = defaultdict(set)
    station_routes: dict[str, set[str]] = defaultdict(set)
    terminal_stop_ids: set[str] = set()
    route_terminals: dict[str, list[str]] = {}
    route_near_terminals: dict[str, list[str]] = {}

    for route, mdict in stop_m.items():
        ordered = [sid for sid, _ in sorted(mdict.items(), key=lambda kv: kv[1])]
        rt_key = route.upper()
        if len(ordered) >= 2:
            route_terminals[rt_key] = [ordered[0], ordered[-1]]
            route_near_terminals[rt_key] = (
                sorted(set(ordered[:2] + ordered[-2:])) if len(ordered) >= 4 else sorted({ordered[0], ordered[-1]})
            )
            terminal_stop_ids.update((ordered[0], ordered[-1]))
        for sid in ordered:
            station_routes[sid].add(route)
        for hop in (1, 2):
            for i in range(len(ordered) - hop):
                a, b = ordered[i], ordered[i + hop]
                pair_routes[(a, b)].add(route)
                pair_routes[(b, a)].add(route)

    interlocking_ids: set[str] = set()
    for sid, meta in stations.items():
        name = meta["name"]
        routes_at_stop = station_routes.get(sid, set()) | set(meta["routes"])
        if any(k.lower() in name.lower() for k in INTERLOCKING_NAMES) or len(routes_at_stop) >= 3:
            interlocking_ids.add(sid)

    segments: dict[str, dict[str, Any]] = {}
    corridors_members: dict[str, set[str]] = defaultdict(set)

    for (a, b), rset in pair_routes.items():
        routes = sorted(rset)
        is_shared = len(routes) >= 2
        corridor_id = classify_corridor(routes) if is_shared else f"single_{routes[0]}"
        is_interlocking = a in interlocking_ids or b in interlocking_ids
        if is_shared or is_interlocking:
            segments[f"{a}|{b}"] = {
                "routes": routes,
                "shared_count": len(routes),
                "corridor_id": corridor_id,
                "is_interlocking": is_interlocking,
            }
        for r in routes:
            if is_shared:
                corridors_members[corridor_id].add(r)

    return {
        "source": "public/transit/subway.json (MTA GTFS)",
        "station_count": len(stations),
        "interlocking_stop_ids": sorted(interlocking_ids),
        "terminal_stop_ids": sorted(terminal_stop_ids),
        "route_terminals": dict(sorted(route_terminals.items())),
        "route_near_terminals": dict(sorted(route_near_terminals.items())),
        "corridors": {k: sorted(v) for k, v in sorted(corridors_members.items())},
        "segments": segments,
    }


def main() -> None:
    repo_root = Path(__file__).resolve().parents[2]
    src = repo_root / "public" / "transit" / "subway.json"
    out = Path(__file__).resolve().parent / "artifacts" / "corridors.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    result = build_corridors(src)
    out.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(
        f"corridors: {len(result['segments'])} shared/interlocking segments across "
        f"{len(result['corridors'])} corridors ({len(result['interlocking_stop_ids'])} interlocking stops)"
    )


if __name__ == "__main__":
    main()
