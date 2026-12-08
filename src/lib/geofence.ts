/**
 * Geofence maths shared by the check-in route and its tests.
 * Pure functions, no I/O.
 */

export interface GeoPoint {
  latitude: number;
  longitude: number;
}

export interface GeofenceCheck {
  /** Distance from the centre, in metres, rounded to the nearest metre. */
  distanceMeters: number;
  radiusMeters: number;
  withinGeofence: boolean;
}

/** GPS readings vaguer than this cannot place someone at a house. */
export const MAX_USABLE_ACCURACY_METERS = 200;
/** How much of the reported GPS error is given as benefit of the doubt. */
const MAX_ACCURACY_ALLOWANCE_METERS = 50;
export const DEFAULT_GEOFENCE_RADIUS_METERS = 100;

/** Great-circle distance in metres (haversine). */
export function distanceInMeters(a: GeoPoint, b: GeoPoint): number {
  const earthRadius = 6371000;
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = toRadians(b.latitude - a.latitude);
  const dLon = toRadians(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(a.latitude)) *
      Math.cos(toRadians(b.latitude)) *
      Math.sin(dLon / 2) ** 2;
  return 2 * earthRadius * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Is `position` inside the circle around `centre`?
 *
 * A phone's reported accuracy is added to the radius, capped at 50 m, so a
 * teacher standing in the house is not refused because of ordinary GPS
 * drift, while a vague reading cannot stretch the fence indefinitely.
 */
export function checkGeofence(
  position: GeoPoint & { accuracy?: number | undefined },
  centre: GeoPoint,
  radiusMeters: number | null | undefined
): GeofenceCheck {
  const radius =
    radiusMeters && radiusMeters > 0
      ? radiusMeters
      : DEFAULT_GEOFENCE_RADIUS_METERS;
  const distance = distanceInMeters(position, centre);
  const allowance = Math.min(
    Math.max(position.accuracy ?? 0, 0),
    MAX_ACCURACY_ALLOWANCE_METERS
  );
  return {
    distanceMeters: Math.round(distance),
    radiusMeters: radius,
    withinGeofence: distance <= radius + allowance,
  };
}
