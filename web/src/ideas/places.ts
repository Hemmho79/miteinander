// Place packs (F-93, M17a): one JSON file per state or canton from the own server
// (tools/update_places.py, Wikidata, CC0). Loaded only for the region set on this device; the
// region and the home town never leave the device. Travel times are rough estimates from the
// straight-line distance, without any route or timetable service.
import type { Region } from "../../../server/src/shared/holidays";
import { hash, type Idea, type PlaceKind } from "../../../server/src/shared/ideas";
import type { Travel, TravelMode } from "../../../server/src/shared/preferences";

export interface Place {
  id: string;
  kind: PlaceKind;
  nameDe: string;
  nameEn: string;
  lat: number;
  lon: number;
  /** Straight-line distance to the nearest railway station; null: none within about 30 km. */
  stationKm: number | null;
  /** M17b: the official website of cinemas, theatres and planetariums (Wikidata P856). */
  website: string | null;
}

export interface Town {
  name: string;
  lat: number;
  lon: number;
}

export interface Pack {
  region: Region;
  fetched: string;
  places: Place[];
  towns: Town[];
}

type Row = [string, PlaceKind, string, string, number, number, number | null];
const cache = new Map<string, Promise<Pack | null>>();

/** The pack of a region, or null when there is none (or it cannot be loaded right now). */
export function loadPack(region: Region): Promise<Pack | null> {
  let p = cache.get(region);
  if (!p) {
    p = fetch(`/places/${encodeURIComponent(region)}.json`)
      .then(async (r) => {
        if (!r.ok) return null;
        const d = (await r.json()) as { region: Region; fetched: string; places: Row[]; towns?: [string, number, number][]; websites?: Record<string, string> };
        const sites = d.websites ?? {};
        return {
          region: d.region,
          fetched: d.fetched,
          places: d.places.map(([id, kind, nameDe, nameEn, lat, lon, stationKm]) => ({ id, kind, nameDe, nameEn, lat, lon, stationKm, website: safeUrl(sites[id]) })),
          towns: (d.towns ?? []).map(([name, lat, lon]) => ({ name, lat, lon })),
        };
      })
      .catch(() => {
        cache.delete(region);
        return null;
      });
    cache.set(region, p);
  }
  return p;
}

/** Only plain web addresses: the link is opened by a tap, never fetched by the app. */
export function safeUrl(v: unknown): string | null {
  if (typeof v !== "string" || v.length > 200) return null;
  try {
    const u = new URL(v);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : null;
  } catch {
    return null;
  }
}

export function km(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

/** km/h on the way and minutes added for getting going (straight line × 1.3 for real ways). */
const SPEED: Record<TravelMode, { kmh: number; extra: number }> = {
  transit: { kmh: 45, extra: 20 },
  car: { kmh: 60, extra: 10 },
  bike: { kmh: 15, extra: 0 },
  walk: { kmh: 4.5, extra: 0 },
};
/** A station further away than this makes a place "not by train and bus". */
export const STATION_KM = 3;

export function minutes(distKm: number, mode: TravelMode): number {
  const s = SPEED[mode];
  return Math.round((distKm * 1.3 * 60) / s.kmh + s.extra);
}

export interface Trip {
  mode: TravelMode;
  minutes: number;
}

/**
 * The fastest shared way to a place, or null when none fits. Without a home town only the
 * station rule applies; without shared travel settings every mode counts.
 */
export function bestTrip(place: Place, home: Town | null, travel: Travel | null): Trip | null | "unknown" {
  const modes = travel ? travel.modes : (["transit", "car", "bike", "walk"] as TravelMode[]);
  const usable = modes.filter((m) => m !== "transit" || place.stationKm === null || place.stationKm <= STATION_KM);
  if (!usable.length) return null;
  if (!home) return "unknown";
  const d = km(home, place);
  const trips = usable.map((mode) => ({ mode, minutes: minutes(d, mode) })).sort((a, b) => a.minutes - b.minutes);
  const limit = travel?.maxTime ?? null;
  const fit = trips.filter((t) => limit === null || t.minutes <= limit);
  return fit[0] ?? null;
}

export interface Match {
  place: Place;
  trip: Trip | "unknown";
}

/**
 * A place for an idea: reachable with a shared mode, stable for the day (so both devices with
 * the same region and home show the same), varied between days.
 */
export function placeFor(idea: Idea, pack: Pack | null, home: Town | null, travel: Travel | null, day: string): Match | null {
  if (!pack || !idea.places?.length) return null;
  // The longest trip is for a day out; a vacation may go further (only an example nearby).
  if (idea.area === "trip" && travel) travel = { ...travel, maxTime: null };
  const kinds = new Set(idea.places);
  const options: Match[] = [];
  for (const place of pack.places) {
    if (!kinds.has(place.kind)) continue;
    const trip = bestTrip(place, home, travel);
    if (trip) options.push({ place, trip });
  }
  if (!options.length) return null;
  // Prefer the nearer half when the time is known; then pick by a daily hash.
  const known = options.filter((o) => o.trip !== "unknown") as { place: Place; trip: Trip }[];
  const pool = known.length ? known.sort((a, b) => a.trip.minutes - b.trip.minutes).slice(0, Math.max(3, Math.ceil(known.length / 2))) : options;
  return pool[hash(`${day}:${idea.id}`) % pool.length]!;
}

/**
 * Whether an idea fits: with a pack, an idea that needs a place needs a reachable one (no cave
 * trip without a cave in reach); without a pack ideas stay general and all fit.
 */
export function feasible(idea: Idea, pack: Pack | null, home: Town | null, travel: Travel | null, day: string): boolean {
  if (!pack || !idea.places?.length || idea.area === "trip") return true;
  return placeFor(idea, pack, home, travel, day) !== null;
}
