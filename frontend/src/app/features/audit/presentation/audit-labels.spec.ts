import { describe, expect, it } from 'vitest';
import { auditActionLabel, auditActionSentence, auditEntityLabel } from './audit-labels';

describe('Libellés du journal d’audit', () => {
  it.each([
    ['COMPANY_SETTINGS_UPDATED', 'Paramètres de l’entreprise modifiés'],
    ['CATALOG_PRODUCT_PUBLISHED', 'Produit publié sur le site'],
    ['CATALOG_SYNC_PARTIAL', 'Synchronisation du catalogue incomplète'],
    ['CASH_EXPENSE_PAID', 'Dépense réglée en caisse'],
    ['LEDGER_AUTOMATION_DISABLED', 'Automatisation comptable désactivée'],
    ['LEDGER_SYSTEM_RULE_REPAIRED', 'Règle comptable système corrigée'],
    ['LEDGER_SYSTEM_RULE_REMOVED', 'Règle comptable système retirée'],
    ['PROFORMA_ACCEPTED', 'Devis proforma accepté'],
    ['STORE_DEACTIVATED', 'Magasin désactivé'],
    ['SUPPLIER_ACTIVATED', 'Fournisseur activé'],
    ['SUPPLIER_INVOICE_ARCHIVED', 'Facture fournisseur archivée'],
    ['SUPPLIER_INVOICE_DOWNLOADED', 'Facture fournisseur téléchargée'],
    ['SUPPLIER_INVOICE_PREVIEWED', 'Facture fournisseur consultée'],
    ['TRANSFER_CLOSED_WITH_DISCREPANCY', 'Transfert clôturé avec écart'],
    ['LOW_STOCK', 'Alerte de stock faible'],
  ])('traduit l’action %s', (action, expected) => {
    expect(auditActionLabel(action)).toBe(expected);
  });

  it.each([
    ['CompanySettings', 'Paramètres de l’entreprise'],
    ['PaymentAllocation', 'Affectation de paiement'],
    ['StockTransfer', 'Transfert de stock'],
    ['SupplierInvoice', 'Facture fournisseur'],
    ['UserStoreAccess', 'Accès utilisateur à un magasin'],
  ])('traduit le type %s', (entityType, expected) => {
    expect(auditEntityLabel(entityType)).toBe(expected);
  });

  it('affiche le code exact d’une action ou d’un type encore inconnu', () => {
    expect(auditActionLabel('EXTERNAL_JOB_FINISHED')).toBe('Action « EXTERNAL_JOB_FINISHED »');
    expect(auditActionSentence('EXTERNAL_JOB_FINISHED')).toBe(
      'a effectué l’action « EXTERNAL_JOB_FINISHED »',
    );
    expect(auditEntityLabel('ExternalResource')).toBe('Élément « ExternalResource »');
  });
});
