import { certificateTabs } from './certificate-tabs';

const labels = (groups: string[], roles: string[] = []) =>
  certificateTabs(groups, roles).map((tab) => tab.label);

describe('certificate tabs', () => {
  it('gives YK and a team leader all three', () => {
    expect(labels(['/UYELER/YK'])).toEqual(['Şablonlar', 'Yazı tipleri', 'Varsayılanlar']);
    expect(labels(['/UYELER/ARGE/WEBLAB/LIDERLER'])).toEqual([
      'Şablonlar',
      'Yazı tipleri',
      'Varsayılanlar',
    ]);
  });

  it('gives a template maker the fonts and a binder the defaults', () => {
    expect(labels(['/UYELER/ARGE/WEBLAB'], ['certificate:template:manage'])).toEqual([
      'Şablonlar',
      'Yazı tipleri',
    ]);
    expect(labels(['/UYELER/ARGE/WEBLAB'], ['certificate:binding:manage'])).toEqual([
      'Şablonlar',
      'Varsayılanlar',
    ]);
  });

  it('gives a member none', () => {
    expect(labels(['/UYELER/ARGE/WEBLAB'])).toEqual([]);
  });
});
