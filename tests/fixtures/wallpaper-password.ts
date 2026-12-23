/** Makes a PC wallpaper password for tests, by undoing services `passwordWallpaper` step by step over the given word bank. */
export function makeWallpaperPassword<T>(bank: readonly T[], trainerId: number, wallpaper: number): [T, T, T, T] {
  const rotateLeft = (bytes: number[], by: number) => {
    const bits = [...bytes.map((b) => b.toString(2).padStart(8, '0')).join('')];
    const turned = [...bits.slice(by), ...bits.slice(0, by)].join('');
    return bytes.map((_, i) => parseInt(turned.slice(i * 8, i * 8 + 8), 2));
  };
  const head = 0x60 | wallpaper;
  const [high, low] = [(trainerId >> 8) & 0xff, trainerId & 0xff];
  const check = ((head + high) * low) & 0xff;
  const mask = (check >> 4) | (check & 0xf0);
  const code = rotateLeft([...rotateLeft([head, high ^ head, low ^ head], check & 0xf).map((b) => b ^ mask), check], 5);
  let place = 0;
  return code.map((step) => bank[(place = (place + step) % bank.length)]!) as [T, T, T, T];
}
