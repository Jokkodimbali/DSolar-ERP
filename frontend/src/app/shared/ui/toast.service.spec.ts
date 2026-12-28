import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToastService } from './toast.service';

describe('Notifications toast', () => {
  afterEach(() => vi.useRealTimers());

  it('remplace le retour API générique par le message métier et évite les doublons', () => {
    vi.useFakeTimers();
    const toasts = new ToastService();
    toasts.show('error', 'Ancienne erreur corrigée.');
    toasts.show('success', 'Opération effectuée avec succès.', 'api');
    toasts.show('success', 'Configuration enregistrée.', 'feedback');
    toasts.show('success', 'Configuration enregistrée.', 'feedback');
    expect(toasts.items()).toHaveLength(1);
    expect(toasts.items()[0]?.message).toBe('Configuration enregistrée.');
    vi.advanceTimersByTime(5_000);
    expect(toasts.items()).toHaveLength(0);
  });

  it('conserve au plus quatre notifications et permet de fermer une erreur', () => {
    const toasts = new ToastService();
    for (let index = 0; index < 5; index += 1) toasts.show('error', `Erreur ${index}`);
    expect(toasts.items()).toHaveLength(4);
    const id = toasts.items()[0]?.id;
    if (id) toasts.dismiss(id);
    expect(toasts.items()).toHaveLength(3);
  });

  it('ferme toutes les alertes de stock sans retirer les autres notifications', () => {
    vi.useFakeTimers();
    const toasts = new ToastService();
    toasts.show('info', 'Stock faible A', 'feedback', { persistent: true, dedupeKey: 'stock-alert:a' });
    toasts.show('info', 'Stock faible B', 'feedback', { persistent: true, dedupeKey: 'stock-alert:b' });
    toasts.show('success', 'Enregistré');
    expect(toasts.items()).toHaveLength(3);
    toasts.dismissStockAlerts();
    expect(toasts.items().map((item) => item.message)).toEqual(['Enregistré']);
  });

  it('retire les erreurs quand on change de page, sans toucher aux autres bulles', () => {
    vi.useFakeTimers();
    const toasts = new ToastService();
    toasts.show('success', 'Client créé.');
    toasts.show('error', 'Vérifiez les coordonnées du client.');
    toasts.dismissErrors();
    expect(toasts.items().map((item) => item.message)).toEqual(['Client créé.']);
  });
});
