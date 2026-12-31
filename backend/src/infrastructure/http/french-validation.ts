import { ValidationError } from 'class-validator';

const labels: Record<string, string> = {
  name: 'nom',
  legalName: 'raison sociale',
  tradeName: 'nom commercial',
  sku: 'référence produit',
  email: 'adresse e-mail',
  password: 'mot de passe',
  phone: 'téléphone',
  quantity: 'quantité',
  refundMethod: 'mode de remboursement',
  restock: 'remise en stock',
  amount: 'montant',
  unitPrice: 'prix unitaire',
  unitPriceTtc: 'prix unitaire TTC',
  customer: 'client',
  siteOrderId: 'commande du site',
  discount: 'remise',
  taxRate: 'taux de TVA',
  productId: 'produit',
  storeId: 'magasin',
  customerId: 'client',
  supplierId: 'fournisseur',
  orderId: 'commande',
  id: 'identifiant',
  lines: 'lignes',
  page: 'page',
  limit: 'taille de page',
  search: 'recherche',
  status: 'statut',
  action: 'type de notification',
  read: 'état de lecture',
  expectedRevision: 'version attendue',
  lowStockThreshold: 'seuil de stock',
  fullName: 'nom complet',
  taxId: 'NINEA',
  registrationNumber: 'RCCM',
  legalForm: 'forme juridique',
  address: 'adresse',
  website: 'site web',
  logoUrl: 'logo',
  bankName: 'banque',
  bankAccount: 'compte bancaire',
  documentFooter: 'pied de page',
  timeZone: 'fuseau horaire',
  notificationsEnabled: 'activation des notifications',
  invoiceId: 'facture',
  periodId: 'période comptable',
  categoryId: 'catégorie',
  brandId: 'marque',
  taxRegimeId: 'régime fiscal',
  reason: 'motif',
  unitCost: 'coût unitaire',
  method: 'mode de paiement',
  mode: 'type de paiement',
  externalReference: 'référence externe',
  idempotencyKey: 'identifiant de l’opération',
  operationKey: 'identifiant de l’opération',
  expiresAt: 'date d’expiration',
  seenLineIds: 'version du devis affichée',
  balanceDueAt: 'échéance du solde',
  dueAt: 'date',
  month: 'mois',
  commercialId: 'commercial',
  revenue: 'objectif de chiffre d’affaires',
  sales: 'objectif de ventes',
  collected: 'objectif d’encaissements',
  note: 'note de relance',
  from: 'date de début',
  to: 'date de fin',
  originId: 'magasin source',
  destinationId: 'magasin destination',
  received: 'quantité reçue',
  damaged: 'quantité endommagée',
  missing: 'quantité manquante',
  registerId: 'caisse',
  sessionId: 'session de caisse',
  active: 'actif',
  additionalPhones: 'autres téléphones',
  amountHt: 'montant hors taxes',
  attributes: 'caractéristiques',
  availability: 'disponibilité',
  confirmNewPassword: 'confirmation du nouveau mot de passe',
  counted: 'quantité comptée',
  currentPassword: 'mot de passe actuel',
  defaultTaxRate: 'taux de TVA par défaut',
  direction: 'sens du mouvement',
  effectiveAt: 'date d’effet',
  family: 'section de produits',
  finalize: 'clôture de la réception',
  initialPurchasePrice: 'prix d’achat',
  initialSalePrice: 'prix de vente',
  invoiceLineId: 'ligne de facture',
  isSolarPlant: 'centrale solaire',
  issuedAt: 'date de la facture',
  legalBasis: 'base légale',
  lineId: 'ligne du transfert',
  netAmount: 'montant hors taxes',
  newPassword: 'nouveau mot de passe',
  number: 'numéro',
  outstanding: 'reste à recevoir',
  parentId: 'catégorie parente',
  paymentId: 'paiement',
  productIds: 'produits',
  productSku: 'référence produit',
  proformaId: 'devis',
  purchaseOrderId: 'commande d’achat',
  purchasePrice: 'prix d’achat',
  rate: 'taux',
  receiptId: 'réception',
  receiptLineId: 'ligne de réception',
  reference: 'référence',
  refreshToken: 'session',
  roleCodes: 'rôles',
  salePrice: 'prix de vente',
  serialIds: 'numéros de série',
  serials: 'numéros de série',
  shareCapital: 'capital social',
  signatureUrl: 'signature',
  stampUrl: 'cachet',
  storeCode: 'code du magasin',
  storeIds: 'magasins',
  taxAmount: 'montant de TVA',
  taxDeductible: 'TVA déductible',
  unit: 'unité',
  value: 'valeur',
};

const messages: Record<string, string> = {
  isString: 'doit être un texte.',
  isNotEmpty: 'est obligatoire.',
  isDefined: 'est obligatoire.',
  isEmail: 'doit être une adresse e-mail valide.',
  isUuid: 'n’est pas un identifiant valide.',
  isBoolean: 'doit être « oui » ou « non ».',
  isInt: 'doit être un nombre entier.',
  isNumber: 'doit être un nombre valide avec la précision autorisée.',
  isNumberString: 'doit être un nombre décimal valide.',
  isDecimal: 'doit être un nombre décimal valide.',
  isArray: 'doit être une liste.',
  arrayUnique: 'ne doit pas contenir de doublons.',
  isPositive: 'doit être strictement positif.',
  isNegative: 'doit être strictement négatif.',
  isObject: 'doit être un objet valide.',
  isDate: 'doit être une date valide.',
  isIso8601: 'doit être une date valide.',
  isNotEmptyObject: 'ne doit pas être vide.',
  isMilitaryTime: 'doit respecter le format horaire HH:mm.',
  arrayNotEmpty: 'doit contenir au moins un élément.',
  isDateString: 'doit être une date valide.',
  isEnum: 'contient une valeur non autorisée.',
  isIn: 'contient une valeur non autorisée.',
  matches: 'ne respecte pas le format attendu.',
  whitelistValidation: 'n’est pas un champ autorisé.',
  nestedValidation: 'doit contenir un objet ou une liste valide.',
  isUrl: 'doit être une adresse web valide.',
};

function constraintMessage(key: string, raw: string): string {
  if (key === 'isIn' && /following values: true, false$/.test(raw)) return 'doit être « oui » ou « non ».';
  const number = raw.match(
    /(?:at most|at least|less than|greater than|equal to|than|to|longer than|shorter than|more than)\s+(-?\d+(?:\.\d+)?)/i,
  )?.[1];
  switch (key) {
    case 'maxLength':
      return number ? 'ne doit pas dépasser ' + number + ' caractères.' : 'est trop long.';
    case 'minLength':
      return number ? 'doit contenir au moins ' + number + ' caractères.' : 'est trop court.';
    case 'isLength': {
      const [least, most] = raw.match(/\d+/g) ?? [];
      return least && most
        ? 'doit contenir entre ' + least + ' et ' + most + ' caractères.'
        : 'n’a pas la longueur attendue.';
    }
    case 'min':
      return number ? 'doit être supérieur ou égal à ' + number + '.' : 'est inférieur au minimum autorisé.';
    case 'max':
      return number ? 'doit être inférieur ou égal à ' + number + '.' : 'dépasse le maximum autorisé.';
    case 'arrayMinSize':
      return number ? 'doit contenir au moins ' + number + ' éléments.' : 'contient trop peu d’éléments.';
    case 'arrayMaxSize':
      return number ? 'ne doit pas dépasser ' + number + ' éléments.' : 'contient trop d’éléments.';
    default:
      return messages[key] ?? 'ne respecte pas les règles de validation.';
  }
}

export function frenchValidationErrors(errors: ValidationError[], line?: number): string[] {
  return errors.flatMap((error) => {
    const isLine = /^\d+$/.test(error.property);
    const current = isLine ? Number(error.property) + 1 : line;
    const field = isLine ? 'ligne' : (labels[error.property] ?? error.property);
    const start = current === undefined ? 'Le champ' : 'Ligne ' + current + ' : le champ';
    const own = Object.entries(error.constraints ?? {}).map(
      ([key, raw]) => start + ' « ' + field + ' » ' + constraintMessage(key, raw),
    );
    return [...own, ...frenchValidationErrors(error.children ?? [], current)];
  });
}
