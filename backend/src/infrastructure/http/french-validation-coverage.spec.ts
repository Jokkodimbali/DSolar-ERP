import 'reflect-metadata';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { getMetadataStorage, ValidationError } from 'class-validator';
import { frenchValidationErrors } from './french-validation';

interface Rule {
  propertyName: string;
  name?: string;
  type: string;
}

function files(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) return files(path);
    return path.endsWith('.ts') && !path.endsWith('.spec.ts') ? [path] : [];
  });
}

function rules(): Rule[] {
  const root = join(__dirname, '..', '..');
  for (const path of files(root))
    if (readFileSync(path, 'utf8').includes("from 'class-validator'")) jest.requireActual(path);
  const storage = getMetadataStorage() as unknown as { validationMetadatas: Map<unknown, Rule[]> };
  return [...storage.validationMetadatas.values()].flat();
}

function messageFor(property: string, constraint: string): string {
  const error = new ValidationError();
  error.property = property;
  error.constraints = { [constraint]: '' };
  return frenchValidationErrors([error])[0];
}

describe('couverture des messages de validation', () => {
  const all = rules();

  it('trouve les règles de tous les formulaires', () => {
    expect(all.length).toBeGreaterThan(200);
  });

  it('donne un nom français à chaque champ', () => {
    const technical = [...new Set(all.map((rule) => rule.propertyName))].filter((property) => {
      const label = /« (.*) »/.exec(messageFor(property, 'isString'))?.[1];
      return (
        label === property && !['code', 'date', 'page', 'description', 'installation'].includes(property)
      );
    });
    expect(technical.sort()).toEqual([]);
  });

  it('explique chaque règle utilisée', () => {
    const vague = [...new Set(all.map((rule) => rule.name).filter((name): name is string => !!name))].filter(
      (name) =>
        name !== 'isOptional' && messageFor('nom', name).includes('ne respecte pas les règles de validation'),
    );
    expect(vague.sort()).toEqual([]);
  });

  it('désigne la ligne concernée par son numéro', () => {
    const quantity = new ValidationError();
    quantity.property = 'quantity';
    quantity.constraints = { isInt: '' };
    const second = new ValidationError();
    second.property = '1';
    second.children = [quantity];
    const lines = new ValidationError();
    lines.property = 'lines';
    lines.children = [second];
    expect(frenchValidationErrors([lines])).toEqual([
      'Ligne 2 : le champ « quantité » doit être un nombre entier.',
    ]);
  });
});
