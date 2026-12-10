import { clientPositionMiddleware, currentClientPosition, parseClientPosition } from './client-position';

describe('Position transmise par le navigateur', () => {
  it('accepte des coordonnées plausibles', () => {
    expect(parseClientPosition('14.6928;-17.4467;20')).toBe('14.6928;-17.4467;20');
  });

  it.each([
    undefined,
    '',
    '14.6928;-17.4467',
    '91;0;5',
    '0;181;5',
    '0;0;-1',
    '1e3;0;5',
    "0;0;5'; DROP TABLE x",
  ])('ignore la valeur %s', (header) => {
    expect(parseClientPosition(header)).toBeUndefined();
  });

  it('n’expose la position que pendant la requête qui la porte', () => {
    let seen: string | undefined;
    clientPositionMiddleware({ headers: { 'x-client-position': '1;2;3' } }, null, () => {
      seen = currentClientPosition();
    });
    expect(seen).toBe('1;2;3');
    expect(currentClientPosition()).toBeUndefined();
  });
});
