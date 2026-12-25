import { nameList, refusedByReason } from '@/lib/ask-each';

// askEach itself: member-removal.test.ts (removeEach)
describe('nameList', () => {
  it('names three and counts the rest', () => {
    expect(nameList(['Ada', 'Bora', 'Cem'])).toBe('Ada, Bora, Cem');
    expect(nameList(['Ada', 'Bora', 'Cem', 'Ece'])).toBe('Ada, Bora, Cem ve 1 kişi daha');
  });
});

describe('refusedByReason', () => {
  it('puts those with one reason together and leaves the others out', () => {
    const people = ['Ada', 'Bora', 'Cem', 'Ece'].map((name) => ({ id: name, name }));
    const reasons = new Map([
      ['Ada', 'Yetkin yok.'],
      ['Bora', 'Bulunamadı.'],
      ['Cem', 'Yetkin yok.'],
    ]);
    expect(refusedByReason(people, reasons)).toBe('Ada, Cem: Yetkin yok. Bora: Bulunamadı.');
  });
});
