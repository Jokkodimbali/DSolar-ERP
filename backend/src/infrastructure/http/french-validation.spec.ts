import { frenchValidationErrors } from './french-validation';

describe('Validation en français', () => {
  it('identifie précisément le champ et sa contrainte sans divulguer la valeur', () => {
    expect(
      frenchValidationErrors([
        { property: 'email', value: 'secret', constraints: { isEmail: 'email must be an email' } },
      ]),
    ).toEqual(['Le champ « adresse e-mail » doit être une adresse e-mail valide.']);
  });
  it('traduit les erreurs de lignes imbriquées', () => {
    expect(
      frenchValidationErrors([
        {
          property: 'lines',
          children: [
            {
              property: '0',
              children: [{ property: 'quantity', constraints: { min: 'quantity must not be less than 1' } }],
            },
          ],
        },
      ]),
    ).toEqual(['Ligne 1 : le champ « quantité » doit être supérieur ou égal à 1.']);
  });
  it('traduit les champs non autorisés', () => {
    expect(
      frenchValidationErrors([
        { property: 'extra', constraints: { whitelistValidation: 'property extra should not exist' } },
      ]),
    ).toEqual(['Le champ « extra » n’est pas un champ autorisé.']);
  });
});
