import { afterEach, describe, expect, it, vi } from 'vitest';
import { openTicketWindow } from './cash-ticket-printer';

afterEach(() => vi.unstubAllGlobals());

describe('Ouverture du ticket pendant une validation', () => {
  it('continue lorsque le navigateur ou une extension retire window.open', () => {
    vi.stubGlobal('window', { open: undefined });
    expect(openTicketWindow()).toBeNull();
  });
  it('continue lorsqu’une extension fait échouer l’ouverture', () => {
    vi.stubGlobal('window', {
      open: () => {
        throw new TypeError('window.open');
      },
    });
    expect(openTicketWindow()).toBeNull();
  });
  it('conserve le résultat du navigateur, y compris un popup bloqué', () => {
    const popup = {};
    const open = vi.fn().mockReturnValueOnce(popup).mockReturnValueOnce(null);
    vi.stubGlobal('window', { open });
    expect(openTicketWindow()).toBe(popup);
    expect(openTicketWindow()).toBeNull();
  });
});
