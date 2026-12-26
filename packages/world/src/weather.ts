import { bySource, hasNumber, yearlyDayIndex, type Id } from '@opensinnoh/core';
import { baseNs, weatherAt, type Registries, type Weather, type Zone } from '@opensinnoh/contracts';

/**
 * The weather a map change sets (decomp FieldMapChange_UpdateGameData → FieldSystem_GetWeather,
 * src/field_overworld_weather.c and src/field_map_change.c): the zone header's weather; a yearly weather
 * (Routes 212 South, 213, 216, Acuity Lakefront, Snowpoint City) is looked up for the day of the year;
 * FOG under Defog and DARK_FLASH under Flash become CLEAR. The date is the saved clock's (GameTime), or
 * January 2 while the clock-change penalty runs (FieldSystem_HasPenalty; the world's `date`).
 */

/** Weather values (decomp OVERWORLD_WEATHER_*), matched by `Weather.sourceIndex`. */
export const WEATHER_CLEAR = 0;
export const WEATHER_FOG = 14;
export const WEATHER_DARK_FLASH = 16;
/** System flags (decomp SystemFlag_CheckFlashActive / CheckDefogActive), matched by `Flag.sourceIndex`. */
export const FLAG_FLASH_ACTIVE = 2426;
export const FLAG_DEFOG_ACTIVE = 2427;

export { yearlyDayIndex } from '@opensinnoh/core';

export function weatherBySource(reg: Registries, value: number, ns: string): Weather {
  const w = bySource(reg.weathers, value, ns);
  if (!w) throw new Error(`world: no ${ns} weather record with sourceIndex ${value}`);
  return w;
}

/** The weather a map change into `zone` sets. `flag(sourceIndex)` reads a flag by its source index. */
export function mapChangeWeather(reg: Registries, zone: Zone, date: () => string, seconds: number, flag: (sourceIndex: number) => boolean): Id {
  let weather = reg.weathers.get(zone.weather);
  if (!weather) throw new Error(`world: ${zone.id} has unknown weather ${zone.weather}`);
  if (weather.yearly || weather.pending?.includes('yearly')) weather = yearlyWeather(reg, weather, date);
  // By the weather's number in the base game, whose flags these are (an add-on's zone may have the base's weather).
  const ns = baseNs(reg);
  const id = weather.id;
  if (weather.schedule) weather = weatherAt(reg.weathers, id, seconds);
  if ((hasNumber(weather, WEATHER_FOG, ns) && flag(FLAG_DEFOG_ACTIVE)) || (hasNumber(weather, WEATHER_DARK_FLASH, ns) && flag(FLAG_FLASH_ACTIVE))) {
    return weatherBySource(reg, WEATHER_CLEAR, ns).id;
  }
  return id;
}

/** A yearly weather's value for the date. */
export function yearlyWeather(reg: Registries, weather: Weather, date: () => string): Weather {
  if (!weather.yearly) throw new Error(`world: weather ${weather.id} is yearly but its table is not decoded`);
  if (weather.yearly.length !== 366) throw new Error(`world: weather ${weather.id} has ${weather.yearly.length} yearly entries, expected 366`);
  const id = weather.yearly[yearlyDayIndex(date())]!;
  const day = reg.weathers.get(id);
  if (!day) throw new Error(`world: weather ${weather.id} names unknown weather ${id}`);
  return day;
}
