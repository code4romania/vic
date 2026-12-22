import {
  isAnafActive,
  matchOrganizationName,
  normalizeOrganizationName,
} from './anaf';

describe('ANAF name matching', () => {
  it('ignores diacritics (both ș forms), case, punctuation and the legal form', () => {
    expect(
      normalizeOrganizationName('ASOCIAŢIA CASA BUNĂ – FILIALA SÂNPETRU'),
    ).toBe('casa buna filiala sanpetru');
    expect(normalizeOrganizationName('Asociația „Ștefan cel Mare”')).toBe(
      'stefan cel mare',
    );
  });

  it('matches the same NGO typed differently', () => {
    expect(
      matchOrganizationName(
        'Casa Buna Filiala Sanpetru',
        'ASOCIAȚIA CASA BUNĂ - FILIALA SÂNPETRU',
      ),
    ).toBe('match');
    expect(
      matchOrganizationName(
        'Fundatia Un Strop de Fericire',
        'UN STROP DE FERICIRE',
      ),
    ).toBe('match');
  });

  it('is partial when one name holds all the words of the other', () => {
    expect(
      matchOrganizationName(
        'Casa Bună',
        'ASOCIAȚIA CASA BUNĂ FILIALA SÂNPETRU',
      ),
    ).toBe('partial');
  });

  it('is a mismatch otherwise', () => {
    expect(
      matchOrganizationName('Curba de Cultură', 'ASOCIAȚIA CASA BUNĂ'),
    ).toBe('mismatch');
    expect(matchOrganizationName('Asociația', 'ASOCIATIA')).toBe('mismatch');
  });
});

describe('isAnafActive', () => {
  const base = { checkedAt: '2026-12-22T10:00:00.000Z', found: true };

  it('is active when registered, not deregistered, not inactive', () => {
    expect(
      isAnafActive({
        ...base,
        registrationStatus: 'INREGISTRAT din data 12.04.2016',
      }),
    ).toBe(true);
  });

  it('is not active when deregistered, inactive or not found', () => {
    expect(isAnafActive({ ...base, deregisteredOn: '2020-01-01' })).toBe(false);
    expect(isAnafActive({ ...base, inactive: true })).toBe(false);
    expect(
      isAnafActive({
        ...base,
        registrationStatus: 'RADIERE din data 01.02.2020',
      }),
    ).toBe(false);
    expect(isAnafActive({ ...base, found: false })).toBe(false);
  });
});
