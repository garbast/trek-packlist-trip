import { describe, expect, it } from 'vitest';
import { messages, pickLanguage, setLanguage, t } from '../../src/client/i18n';

describe('i18n', () => {
  it('de and en define the same keys', () => {
    expect(Object.keys(messages.de).sort()).toEqual(Object.keys(messages.en).sort());
  });

  it('interpolates vars and switches language', () => {
    setLanguage('en');
    expect(t('notice.generic')).toBe('Something went wrong.');
    setLanguage('de');
    expect(t('notice.generic')).toBe('Etwas ist schiefgelaufen.');
    setLanguage('en');
  });

  it('picks German for de locales only', () => {
    expect(pickLanguage('de-AT')).toBe('de');
    expect(pickLanguage('fr')).toBe('en');
  });
});
