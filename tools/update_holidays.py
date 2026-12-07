#!/usr/bin/env python3
"""Downloads school holidays (bundled with the app) and public holidays (test fixture only)
for Germany, Austria and Switzerland from the OpenHolidays API (open data, ODbL).

Run before a release: python3 tools/update_holidays.py [first_year] [last_year]
The app never calls a third party at run time (N-02, A-25): it ships the result.
Only entries that apply to a whole state or canton (or the whole country) are kept;
local and district-level entries are left out (shown in the app as a note).
"""
import datetime
import json
import sys
import urllib.parse
import urllib.request
from pathlib import Path

API = "https://openholidaysapi.org"
COUNTRIES = ["DE", "AT", "CH"]
OUT = Path(__file__).resolve().parent.parent / "web" / "src" / "vacation" / "data"


def get(path: str, **params: str) -> list:
    url = f"{API}/{path}?{urllib.parse.urlencode(params)}"
    with urllib.request.urlopen(url, timeout=120) as r:  # noqa: S310 (fixed https host)
        return json.load(r)


def fetch(kind: str, country: str, first: int, last: int) -> list:
    out = []
    # The API allows at most 1095 days per request.
    for year in range(first, last + 1, 2):
        to = min(year + 1, last)
        out += get(kind, countryIsoCode=country, languageIsoCode="DE", validFrom=f"{year}-01-01", validTo=f"{to}-12-31")
    return out


def regions(entry: dict, country: str, subs: list[str]) -> list[str]:
    """Whole states or cantons an entry applies to; [] for local or district-level entries."""
    if entry.get("nationwide") or not entry.get("subdivisions"):
        return subs
    return [s["code"] for s in entry["subdivisions"] if len(s["code"].split("-")) == 2 and s["code"] in subs]


def main() -> None:
    year = datetime.date.today().year
    first = int(sys.argv[1]) if len(sys.argv) > 1 else year
    last = int(sys.argv[2]) if len(sys.argv) > 2 else year + 3
    school: dict[str, list[list[str]]] = {}
    public: list[dict] = []
    for country in COUNTRIES:
        subs = [s["code"] for s in get("Subdivisions", countryIsoCode=country, languageIsoCode="DE")]
        for e in fetch("SchoolHolidays", country, first, last):
            for code in regions(e, country, subs):
                school.setdefault(code, []).append([e["startDate"], e["endDate"]])
        for e in fetch("PublicHolidays", country, first, last):
            if e.get("temporalScope") != "FullDay":
                continue
            nationwide = bool(e.get("nationwide")) or not e.get("subdivisions")
            whole = [] if nationwide else regions(e, country, subs)
            if nationwide or whole:
                public.append({"date": e["startDate"], "country": country, "regions": whole, "name": e["name"][0]["text"]})
    for code in school:
        school[code] = sorted({tuple(r) for r in school[code]})  # type: ignore[assignment]
    meta = {
        "source": "OpenHolidays API (openholidaysapi.org), Open Database License (ODbL) 1.0",
        "years": [first, last],
        "fetched": datetime.date.today().isoformat(),
    }
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "school-holidays.json").write_text(json.dumps({**meta, "regions": dict(sorted(school.items()))}, ensure_ascii=False, separators=(",", ":")) + "\n")
    (OUT / "public-holidays.fixture.json").write_text(json.dumps({**meta, "holidays": sorted(public, key=lambda h: (h["country"], h["date"]))}, ensure_ascii=False, indent=0) + "\n")
    print(f"school holidays: {sum(len(v) for v in school.values())} periods in {len(school)} regions; public holidays: {len(public)}")


if __name__ == "__main__":
    main()
