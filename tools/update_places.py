#!/usr/bin/env python3
"""Builds the place packs for ideas (F-93) from Wikidata (CC0 1.0).

Run before a release: python3 tools/update_places.py [--kinds museum,lake] [--regions DE-HB]
The app never calls a third party at run time (N-02): it ships the result as one JSON file per
state or canton under web/public/places/, loaded only for the region set on the device.

Only facts are kept: Wikidata id, kind, name (de, en), rounded coordinates, the distance to
the nearest railway station and, for cinemas, theatres and planetariums, the official website. No descriptions, no images (decision of 8 December 2026).
Places need a minimum number of Wikipedia articles (sitelinks) so small or doubtful entries
stay out. OpenStreetMap details (parking, cycle paths, wheelchair access) follow later.
"""
import argparse
import csv
import datetime
import io
import json
import math
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ENDPOINT = "https://query.wikidata.org/sparql"
AGENT = "miteinander-build/0.5 (open data import; https://github.com/Hemmho79/miteinander_ynh)"
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "web" / "public" / "places"
COUNTRIES = {"DE": "Q183", "AT": "Q40", "CH": "Q39"}
# ISO 3166-2 for Austria uses numbers; the app uses letter codes (server/src/shared/holidays.ts).
AT_CODES = {"AT-1": "AT-BL", "AT-2": "AT-KÄ", "AT-3": "AT-NÖ", "AT-4": "AT-OÖ", "AT-5": "AT-SB", "AT-6": "AT-SM", "AT-7": "AT-TI", "AT-8": "AT-VA", "AT-9": "AT-WI"}

# Kind id -> (Wikidata classes, minimum sitelinks). The kind ids are the ones in
# server/src/shared/places.ts; keep both lists in step.
KINDS: dict[str, tuple[list[str], int]] = {
    "museum": (["Q33506", "Q207694", "Q2087181"], 2),
    "openAirMuseum": (["Q756102"], 1),
    "castle": (["Q23413", "Q16560"], 2),
    "monastery": (["Q44613"], 2),
    "oldTown": (["Q676050"], 1),
    "archaeology": (["Q839954"], 3),
    "zoo": (["Q43501", "Q1711697"], 1),
    "aquarium": (["Q45782"], 1),
    "garden": (["Q167346", "Q1107656"], 1),
    "park": (["Q22698"], 3),
    "lake": (["Q23397", "Q444677"], 3),
    "beach": (["Q40080"], 1),
    "waterfall": (["Q34038"], 1),
    "gorge": (["Q150784"], 1),
    "viewpoint": (["Q6017969", "Q1440300"], 1),
    "mountain": (["Q8502"], 6),
    "nationalPark": (["Q46169"], 1),
    "showCave": (["Q2232001"], 1),
    "themePark": (["Q194195", "Q15982170"], 1),
    "thermalBath": (["Q1004887", "Q6581615"], 1),
    "spaTown": (["Q4946461"], 1),
    "pool": (["Q1757063", "Q13586493", "Q357380"], 1),
    "climbing": (["Q109882149"], 1),
    "winery": (["Q156362"], 1),
    "theatre": (["Q24354", "Q1060829"], 2),
    "cinema": (["Q41253"], 1),
    "planetarium": (["Q148319"], 1),
    "island": (["Q23442"], 3),
    "skiResort": (["Q130003"], 1),
}


def sparql(query: str) -> list[dict]:
    data = urllib.parse.urlencode({"query": query}).encode()
    req = urllib.request.Request(ENDPOINT, data=data, headers={"Accept": "text/csv", "User-Agent": AGENT})
    for attempt in range(6):
        try:
            with urllib.request.urlopen(req, timeout=180) as r:  # noqa: S310 (fixed https host)
                text = r.read().decode()
            if text.startswith("upstream request timeout"):
                raise TimeoutError(text)
            time.sleep(2)  # be polite: the public endpoint limits bursts
            return list(csv.DictReader(io.StringIO(text)))
        except urllib.error.HTTPError as e:
            wait = int(e.headers.get("Retry-After") or 0) or 15 * (attempt + 1)
            print(f"  HTTP {e.code}, retry in {wait}s", file=sys.stderr)
            time.sleep(wait)
        except Exception as e:  # noqa: BLE001 (retry any network error)
            print(f"  {e}, retry", file=sys.stderr)
            time.sleep(15 * (attempt + 1))
    raise SystemExit("Wikidata did not answer")


def qid(uri: str) -> str:
    return uri.rsplit("/", 1)[-1]


def places(cls: str, country: str, min_links: int) -> list[dict]:
    """One class, one country: id, coordinates and the direct administrative parent."""
    links = f"?item wikibase:sitelinks ?links . FILTER(?links >= {min_links})" if min_links else ""
    return sparql(f"""SELECT ?item ?c ?p WHERE {{
  ?item wdt:P31 wd:{cls} ; wdt:P17 wd:{COUNTRIES[country]} ; wdt:P625 ?c ; wdt:P131 ?p .
  {links}
}}""")


def batched(ids: list[str], n: int = 250):
    for i in range(0, len(ids), n):
        yield " ".join(f"wd:{x}" for x in ids[i : i + n])


def regions_of(units: set[str]) -> dict[str, str]:
    """Walks P131 up to the unit with an ISO 3166-2 code (state, canton), level by level."""
    parent: dict[str, str] = {}
    iso: dict[str, str] = {}
    todo = set(units)
    for _ in range(6):
        todo -= parent.keys() | iso.keys()
        if not todo:
            break
        nxt: set[str] = set()
        for values in batched(sorted(todo)):
            for r in sparql(f"SELECT ?u ?p ?iso WHERE {{ VALUES ?u {{ {values} }} OPTIONAL {{ ?u wdt:P300 ?iso }} OPTIONAL {{ ?u wdt:P131 ?p }} }}"):
                u = qid(r["u"])
                code = region(r.get("iso") or "")
                if code:
                    iso[u] = code
                elif r.get("p") and u not in parent:
                    parent[u] = qid(r["p"])
                    nxt.add(parent[u])
        todo = nxt
    out = {}
    for u in units:
        seen, x = set(), u
        while x not in iso and x in parent and x not in seen:
            seen.add(x)
            x = parent[x]
        if x in iso:
            out[u] = iso[x]
    return out


def labels(ids: list[str]) -> dict[str, tuple[str | None, str | None]]:
    out: dict[str, tuple[str | None, str | None]] = {}
    for values in batched(ids, 400):
        q = f"""SELECT ?item ?de ?en WHERE {{ VALUES ?item {{ {values} }}
  OPTIONAL {{ ?item rdfs:label ?de FILTER(LANG(?de) = "de") }} OPTIONAL {{ ?item rdfs:label ?en FILTER(LANG(?en) = "en") }} }}"""
        for r in sparql(q):
            out[qid(r["item"])] = (r.get("de") or None, r.get("en") or None)
    return out


# Kinds with a programme of their own: the pack keeps the official website (P856) so the app can
# offer "Programm ansehen" as a plain link (F-97). The app never fetches it.
WEBSITE_KINDS = {"cinema", "theatre", "planetarium"}


def websites(ids: list[str]) -> dict[str, str]:
    out: dict[str, str] = {}
    for values in batched(ids, 300):
        for r in sparql(f"SELECT ?item ?w WHERE {{ VALUES ?item {{ {values} }} ?item wdt:P856 ?w . }}"):
            w = r.get("w") or ""
            i = qid(r["item"])
            # Only plain web addresses; the shortest one if there are several (often the home page).
            if w.startswith(("https://", "http://")) and len(w) <= 200 and (i not in out or len(w) < len(out[i])):
                out[i] = w
    return out


# Towns for the home town field (device only): municipalities and cities with enough people.
TOWN_CLASSES = {"DE": ["Q262166", "Q42744322", "Q1549591", "Q1221156"], "AT": ["Q667509", "Q1549591", "Q261543"], "CH": ["Q70208", "Q1549591"]}
TOWN_MIN = {"DE": 5000, "AT": 3000, "CH": 3000}


def towns() -> dict[str, list]:
    found: dict[str, tuple[tuple[float, float], int]] = {}
    for country, classes in TOWN_CLASSES.items():
        for cls in classes:
            rows = sparql(f"""SELECT ?item ?c ?pop WHERE {{
  ?item wdt:P31 wd:{cls} ; wdt:P17 wd:{COUNTRIES[country]} ; wdt:P625 ?c ; wdt:P1082 ?pop .
  FILTER(?pop >= {TOWN_MIN[country]})
}}""")
            for r in rows:
                p = point(r["c"])
                if p:
                    found.setdefault(qid(r["item"]), (p, int(float(r["pop"]))))
        print(f"towns {country}: {len(found)}")
    # The item itself may be the state (Berlin, Hamburg, Vienna); otherwise walk up.
    reg_of = regions_of(set(found))
    names = labels(sorted(found))
    out: dict[str, list] = {}
    for i, (p, pop) in found.items():
        reg = reg_of.get(i)
        de, en = names.get(i, (None, None))
        if reg and (de or en):
            out.setdefault(reg, []).append([de or en, round(p[0], 3), round(p[1], 3), pop])
    for rows in out.values():
        rows.sort(key=lambda r: (r[0], -r[3]))
    return {reg: [r[:3] for r in rows] for reg, rows in out.items()}


def point(wkt: str) -> tuple[float, float] | None:
    # "Point(lon lat)"; other globes and malformed values are skipped.
    if not wkt.startswith("Point("):
        return None
    lon, lat = wkt[6:-1].split()
    return float(lat), float(lon)


def region(iso: str) -> str | None:
    iso = AT_CODES.get(iso, iso)
    parts = iso.split("-")
    return iso if len(parts) == 2 and parts[0] in COUNTRIES and not parts[1].isdigit() else None


def km(a: tuple[float, float], b: tuple[float, float]) -> float:
    la1, lo1, la2, lo2 = map(math.radians, (*a, *b))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(h))


class Grid:
    """Nearest station by a 0.1° grid; good enough for "about 2 km"."""

    def __init__(self, points: list[tuple[float, float]]):
        self.cells: dict[tuple[int, int], list[tuple[float, float]]] = {}
        for p in points:
            self.cells.setdefault((int(p[0] * 10), int(p[1] * 10)), []).append(p)

    def nearest(self, p: tuple[float, float]) -> float | None:
        cx, cy = int(p[0] * 10), int(p[1] * 10)
        for r in range(1, 4):
            near = [q for dx in range(-r, r + 1) for dy in range(-r, r + 1) for q in self.cells.get((cx + dx, cy + dy), [])]
            if near:
                return min(km(p, q) for q in near)
        return None


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--kinds", help="comma-separated kind ids (default: all)")
    ap.add_argument("--regions", help="comma-separated regions to write (default: all)")
    ap.add_argument("--towns", action="store_true", help="only add the towns to the existing packs")
    ap.add_argument("--websites", action="store_true", help="only add the websites to the existing packs")
    args = ap.parse_args()
    if args.websites:
        files = sorted(OUT.glob("??-*.json"))
        packs_ = {f: json.loads(f.read_text()) for f in files}
        ids = sorted({r[0] for d in packs_.values() for r in d["places"] if r[1] in WEBSITE_KINDS})
        sites = websites(ids)
        for f, d in packs_.items():
            d["websites"] = {r[0]: sites[r[0]] for r in d["places"] if r[0] in sites}
            f.write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")) + "\n")
        print(f"websites: {len(sites)} of {len(ids)}")
        return
    if args.towns:
        by_region = towns()
        for f in sorted(OUT.glob("??-*.json")):
            d = json.loads(f.read_text())
            d["towns"] = by_region.get(d["region"], [])
            f.write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")) + "\n")
        print(f"towns: {sum(len(v) for v in by_region.values())}")
        return
    kinds = args.kinds.split(",") if args.kinds else list(KINDS)
    only = set(args.regions.split(",")) if args.regions else None

    stations: list[tuple[float, float]] = []
    for country in COUNTRIES:
        rows = sparql(f"SELECT ?c WHERE {{ ?item wdt:P31 wd:Q55488 ; wdt:P17 wd:{COUNTRIES[country]} ; wdt:P625 ?c . MINUS {{ ?item wdt:P576 [] }} }}")
        stations += [p for r in rows if (p := point(r["c"]))]
        print(f"{country} stations: {len(rows)}")
    grid = Grid(stations)

    found: dict[str, tuple[str, tuple[float, float], str]] = {}  # id -> kind, point, parent
    for kind in kinds:
        classes, min_links = KINDS[kind]
        n = 0
        for country in COUNTRIES:
            for cls in classes:
                for r in places(cls, country, min_links):
                    i, p = qid(r["item"]), point(r["c"])
                    if p and i not in found:  # first kind wins; extra rows are extra parents
                        found[i] = (kind, p, qid(r["p"]))
                        n += 1
        print(f"{kind}: {n}")
    reg_of = regions_of({v[2] for v in found.values()})
    names = labels(sorted(found))
    sites = websites(sorted(i for i, v in found.items() if v[0] in WEBSITE_KINDS))
    packs: dict[str, list] = {}
    for i, (kind, p, parent) in found.items():
        reg = reg_of.get(parent)
        de, en = names.get(i, (None, None))
        if not reg or not (de or en):
            continue
        st = grid.nearest(p)
        packs.setdefault(reg, []).append([i, kind, de or en, en or de, round(p[0], 4), round(p[1], 4), round(st, 1) if st is not None else None])

    meta = {
        "source": "Wikidata (www.wikidata.org), CC0 1.0",
        "fetched": datetime.date.today().isoformat(),
        "fields": ["id", "kind", "nameDe", "nameEn", "lat", "lon", "stationKm"],
        "townFields": ["name", "lat", "lon"],
        "websites": "official website (P856) of cinemas, theatres and planetariums",
    }
    town_map = towns() if not only else {}
    OUT.mkdir(parents=True, exist_ok=True)
    index = {}
    for reg, rows in sorted(packs.items()):
        if only and reg not in only:
            continue
        rows.sort(key=lambda e: (e[1], e[2]))
        (OUT / f"{reg}.json").write_text(json.dumps({**meta, "region": reg, "places": rows, "towns": town_map.get(reg, []), "websites": {r[0]: sites[r[0]] for r in rows if r[0] in sites}}, ensure_ascii=False, separators=(",", ":")) + "\n")
        index[reg] = len(rows)
    (OUT / "index.json").write_text(json.dumps({**meta, "regions": index}, ensure_ascii=False, indent=1) + "\n")
    print(f"{sum(index.values())} places in {len(index)} regions")


if __name__ == "__main__":
    main()
