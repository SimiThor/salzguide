import "server-only";

import raw from "@/data/osm-pois.json";
import { districtAt, lakeNear, poisAlongRoute, type OsmData, type RoutePoi } from "./osm-geo";

// Der OSM-Auszug nur auf dem Server: Er ist rund 460 KB groß und gehört nicht ins Admin-
// Bündel. Quelle und Pflichtnennung: © OpenStreetMap-Mitwirkende, ODbL (data.source).

const data = raw as unknown as OsmData;

export const OSM_ATTRIBUTION = data.source;

export function routePois(line: [number, number][]): RoutePoi[] {
  return poisAlongRoute(data, line);
}

export function lakeFor(points: { lat: number; lng: number }[]): string {
  return lakeNear(data.lakes, points);
}

export function cityDistrict(lat: number, lng: number): string {
  return districtAt(data.districts, lat, lng);
}
