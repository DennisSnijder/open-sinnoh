import type { Light, Weather, Zone } from '@opensinnoh/contracts';

/**
 * What kind of place a map is to the enhanced visuals:
 * - `open`: under the sky, the light goes by the clock (towns, routes, the lakes, Floaroma Meadow);
 * - `woods`: the same under a roof of leaves (Eterna Forest, the two islands' forests, Ilex Forest);
 * - `cave`: no sky and no hour (caves, and Spear Pillar: its light never changes);
 * - `indoors`.
 */
export type Place = 'open' | 'woods' | 'cave' | 'indoors';

/**
 * Read from the map's own data, as `mapType` alone calls forests, lakes and mountain sides caves, and Spear Pillar
 * outdoors:
 * - under the sky, the area's light has a schedule by the hour (a mod's town or route may leave it out);
 * - woods, the weather's layer lies over the ground, moves with it and has no particles (Platinum's leaf shade: the
 *   volcano's ash has such a layer too, but falls); Johto's Ilex Forest has none, but it is the one place under the sky
 *   that is a cave to the menu (Escape Rope, no Fly) with the forest's battles.
 */
export function placeOf(zone: Zone, light: Light, weather: Weather): Place {
  if (zone.mapType === 'indoors' || zone.mapType === 'other') return 'indoors';
  if (!light.schedule) return zone.mapType === 'cave' || zone.mapType === 'outdoors' ? 'cave' : 'open';
  if (weather.layer?.follow && !weather.particles) return 'woods';
  return zone.mapType === 'cave' && zone.flags.escapeRope && /FOREST/.test(zone.battleBackground ?? '') ? 'woods' : 'open';
}

/** Rock all round, and no lamps but its own: of the maps the games call caves, not the ironworks, the Old Chateau or Spear Pillar's rooms. */
export const isCavern = (zone: Zone, place: Place): boolean => place === 'cave' && zone.mapType === 'cave' && /CAVE/.test(zone.battleBackground ?? '');

export const underSky = (place: Place): boolean => place === 'open' || place === 'woods';

let rooms = false;
/** The Options' room camera: the view stops at a room's sides. Off, the player stays in the middle, as on the DS. */
export const setRoomCamera = (on: boolean): void => void (rooms = on);
export const roomCamera = (): boolean => rooms;

/**
 * Which of the map's ends the view stops at (camera-hold.ts): all under the sky, and in a cave whose own weather lays a
 * haze over the picture (Victory Road's foggy room, Turnback Cave), as it turns the emptiness into a flat grey. With the
 * room camera (`rooms`) a room's are its sides: a wide window shows black beside it that the DS does not, while the black south of its door is the
 * DS's own. Any other cave's is black like the dark between its walls. `weather` is the zone's own, so Defog does not
 * move the view.
 */
export function endsHeld(place: Place, weather: Weather, rooms: boolean): 'all' | 'sides' | null {
  if (place === 'indoors') return rooms ? 'sides' : null;
  return underSky(place) || (place === 'cave' && !!weather.layer && !weather.layer.under) ? 'all' : null;
}
