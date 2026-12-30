/**
 * Text as every search of the panel compares it: lower case, without accents and with ı as i, so
 * "isik", "ışık" and "IŞIK" are the same (as skylcn-ui's palette and core's people search).
 */
export function fold(text: string): string {
  return text
    .toLocaleLowerCase('tr-TR')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'i');
}
