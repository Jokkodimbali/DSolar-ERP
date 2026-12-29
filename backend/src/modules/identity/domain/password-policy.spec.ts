import { weakPasswordReason } from './password-policy';

const who = { email: 'awa.ndiaye@dsolar.sn', fullName: 'Awa Ndiaye' };

describe('mots de passe trop faciles', () => {
  it.each([
    'aaaaaaaaaaaaaa',
    'abababababab',
    'password-2026!',
    'MotDePasse123!',
    'azertyuiop2026',
    'xx123456789xx',
    'DSolar-Solaire-1',
    'Ndiaye-soleil-77',
    'awa.ndiaye2026!',
  ])('refuse « %s »', (password) => {
    expect(weakPasswordReason(password, who)).toEqual(expect.any(String));
  });

  it.each(['Essai-Test-1234', 'Baobab!Pluie-rouge42', 'correct cheval batterie agrafe'])(
    'accepte « %s »',
    (password) => {
      expect(weakPasswordReason(password, who)).toBeNull();
    },
  );
});
