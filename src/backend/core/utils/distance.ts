import { Coordinates } from "../../packages/game/dto.js";

/** Rayon moyen de la Terre. */
const EARTH_RADIUS_KM = 6371;

const toRadians = (degrees: number): number => (degrees * Math.PI) / 180;

/**
 * Éloignement maximal d'un joueur qui rejoint, par rapport au lieu de la partie.
 * Marge large : le GPS est imprécis en intérieur.
 */
export const MAX_PLAYER_DISTANCE_KM = 1;

/** Distance à vol d'oiseau entre deux points, en km (formule de haversine). */
export function distanceKm(a: Coordinates, b: Coordinates): number {
  const dLat = toRadians(b.latitude - a.latitude);
  const dLng = toRadians(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(a.latitude)) *
      Math.cos(toRadians(b.latitude)) *
      Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}
