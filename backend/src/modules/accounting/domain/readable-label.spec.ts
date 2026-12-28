import { readableLabel } from './readable-label';

describe('libellés comptables lisibles', () => {
  it('raccourcit les identifiants techniques', () => {
    expect(readableLabel('Encaissement 672e9ef9-aa37-46b0-b8fd-116fd2f59d8a')).toBe('Encaissement 672E9EF9');
    expect(readableLabel('Réception BL-1')).toBe('Réception BL-1');
  });
});
