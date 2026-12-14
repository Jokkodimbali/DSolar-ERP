import { inEntryOrder } from './line-order';

describe('inEntryOrder', () => {
  it('donne aux lignes des identifiants UUID qui se trient dans l’ordre de saisie', () => {
    const lines = inEntryOrder(Array.from({ length: 50 }, (_, index) => ({ index })));

    const byId = [...lines].sort((a, b) => (a.id < b.id ? -1 : 1));
    expect(byId.map((line) => line.index)).toEqual(lines.map((line) => line.index));
    expect(new Set(lines.map((line) => line.id)).size).toBe(50);
    // Les identifiants restent des UUID v4 : les validations existantes les acceptent.
    for (const { id } of lines)
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});
