import type { DemoFamily } from './products';

export type Method = 'CASH' | 'BANK_TRANSFER' | 'CHEQUE' | 'MOBILE_MONEY';

/** Clients fictifs : numéros non attribués et adresses en « .example », pour n’écrire à personne par erreur. */
export const CUSTOMERS: [name: string, address: string, company: boolean][] = [
  // Portefeuille d’Employé 1
  ['GIE Maraîchers des Niayes', 'Sangalkam, Rufisque', true],
  ['Ferme avicole Yaakaar', 'Keur Ndiaye Lo, Rufisque', true],
  ['Entreprise Bâtir Sénégal', 'Ouakam, Dakar', true],
  ['Quincaillerie Touba Sandaga', 'Avenue Émile Badiane, Dakar', true],
  ['Aminata Diallo', 'Sacré-Cœur 3, Dakar', false],
  ['Ousmane Faye', 'Mbour, Thiès', false],
  ['Coopérative rizicole du Delta', 'Ross Béthio, Saint-Louis', true],
  ['Résidence Les Palmiers', 'Saly Portudal, Mbour', true],
  // Portefeuille d’Employé 2
  ['Union des producteurs de Notto', 'Notto Diobass, Thiès', true],
  ['Hôtel Teranga Lodge', 'Somone, Mbour', true],
  ['Sahel Travaux Hydrauliques', 'Zone industrielle, Thiès', true],
  ['Électricité Générale Ndar', 'Sor, Saint-Louis', true],
  ['Fatou Sarr', 'Liberté 6, Dakar', false],
  ['Cheikh Mbaye', 'Tivaouane, Thiès', false],
  ['Groupe scolaire Les Baobabs', 'Guédiawaye, Dakar', true],
  ['Ferme intégrée de Bayakh', 'Bayakh, Thiès', true],
];

export const SUPPLIERS: [name: string, taxId: string, address: string][] = [
  ['AgroÉquip Distribution', 'DEMO-FRN-01', 'Rufisque, Dakar'],
  ['Hydro Plomberie Services', 'DEMO-FRN-02', 'Colobane, Dakar'],
  ['Électro Sahel Fournitures', 'DEMO-FRN-03', 'Hann Mariste, Dakar'],
  ['Irrigation du Cap-Vert', 'DEMO-FRN-04', 'Diamniadio, Dakar'],
];

export interface Purchase {
  number: string;
  supplier: number;
  /** Une section entière au stock de départ, ou une liste « produit:quantité ». */
  source: { family: DemoFamily; only?: string[]; except?: string[] } | { lines: string[] };
  day: number;
  /** Jour de réception par magasin ; absent : commande pas encore reçue. */
  received?: [first?: number, second?: number];
  /** Part de la facture réglée, puis jour et moyen de chaque versement. */
  payments?: [share: number, day: number, method: Method][];
  state?: 'DRAFT' | 'CANCELLED';
}

const IRRIGATION = ['Irrigation', 'Pulvérisation'];
export const PURCHASES: Purchase[] = [
  {
    number: '01',
    supplier: 0,
    source: { family: 'agricultural', except: IRRIGATION },
    day: 87,
    received: [85, 84],
    payments: [
      [0.5, 80, 'BANK_TRANSFER'],
      [0.3, 45, 'BANK_TRANSFER'],
    ],
  },
  {
    number: '02',
    supplier: 1,
    source: { family: 'plumbing' },
    day: 87,
    received: [85, 84],
    payments: [[1, 70, 'BANK_TRANSFER']],
  },
  {
    number: '03',
    supplier: 2,
    source: { family: 'electricity' },
    day: 86,
    received: [84, 83],
    payments: [
      [0.6, 66, 'CHEQUE'],
      [0.35, 30, 'BANK_TRANSFER'],
    ],
  },
  {
    number: '04',
    supplier: 3,
    source: { family: 'agricultural', only: IRRIGATION },
    day: 86,
    received: [84, 83],
    payments: [[0.4, 60, 'BANK_TRANSFER']],
  },
  {
    number: '05',
    supplier: 2,
    source: { lines: ['cable-3g25:300', 'disj-16:60', 'ampoule-12:200', 'prise:80'] },
    day: 38,
    received: [33],
    payments: [[1, 20, 'BANK_TRANSFER']],
  },
  {
    number: '06',
    supplier: 0,
    source: { lines: ['npk:80', 'uree:60', 'motopompe-2:6'] },
    day: 24,
    received: [undefined, 19],
  },
  { number: '07', supplier: 1, source: { lines: ['surpresseur:6', 'chauffe-eau:8', 'pehd-32:10'] }, day: 6 },
  { number: '08', supplier: 3, source: { lines: ['kit-500:10', 'goutte-200:25'] }, day: 1, state: 'DRAFT' },
  { number: '09', supplier: 2, source: { lines: ['stabilisateur:10'] }, day: 15, state: 'CANCELLED' },
];

export interface Sale {
  day: number;
  customer: number;
  store: 0 | 1;
  lines: string[];
  /** Remises en FCFA par produit : le devis est alors fait par l’administrateur. */
  discounts?: Record<string, number>;
  outcome:
    | { quote: 'DRAFT' | 'ISSUED' | 'CANCELLED' | 'EXPIRED' }
    | {
        paid: Method;
        /** Première tranche, en part du total. Absente : payé en totalité. */
        share?: number;
        /** Échéance du solde, en jours après la vente. */
        due?: number;
        settled?: [day: number, method: Method];
        invoiced?: boolean;
        delivered?: number;
        /** Livraison d’une partie seulement de la première ligne. */
        partial?: number;
        returned?: { day: number; quantity: number; restock: boolean };
      };
}

const quote = (
  day: number,
  customer: number,
  store: 0 | 1,
  lines: string[],
  status: 'DRAFT' | 'ISSUED' | 'CANCELLED' | 'EXPIRED',
): Sale => ({ day, customer, store, lines, outcome: { quote: status } });
const sale = (
  day: number,
  customer: number,
  store: 0 | 1,
  lines: string[],
  outcome: Extract<Sale['outcome'], { paid: Method }>,
  discounts?: Record<string, number>,
): Sale => ({ day, customer, store, lines, outcome, discounts });

/** Trois mois d’activité, du plus ancien au plus récent (`day` = nombre de jours avant aujourd’hui). */
export const SALES: Sale[] = [
  sale(80, 0, 0, ['npk:20', 'uree:15', 'oignon:4'], { paid: 'MOBILE_MONEY', delivered: 79 }),
  sale(79, 8, 1, ['goutte-200:8', 'kit-500:2'], {
    paid: 'BANK_TRANSFER',
    share: 0.5,
    due: 30,
    settled: [52, 'BANK_TRANSFER'],
    delivered: 77,
  }),
  quote(78, 4, 0, ['wc:2', 'lavabo:2', 'mitigeur:2'], 'EXPIRED'),
  sale(76, 11, 1, ['cable-3g25:150', 'disj-16:20', 'diff-40:4', 'coffret-13:4'], {
    paid: 'CHEQUE',
    delivered: 75,
  }),
  sale(74, 2, 0, ['pvc-110:20', 'coude-110:30', 'wc:4', 'lavabo:4'], {
    paid: 'BANK_TRANSFER',
    share: 0.4,
    due: 30,
    settled: [48, 'CHEQUE'],
    delivered: 72,
  }),
  sale(72, 13, 1, ['motopompe-2:1', 'pulve-16:2'], { paid: 'MOBILE_MONEY', delivered: 72 }),
  sale(70, 3, 0, ['ampoule-12:80', 'prise:30', 'interrupteur:30'], { paid: 'MOBILE_MONEY', delivered: 69 }),
  quote(68, 9, 1, ['chauffe-eau:4', 'mitigeur:6'], 'CANCELLED'),
  sale(66, 15, 1, ['motoculteur-7:1', 'mais:10', 'npk:12'], { paid: 'BANK_TRANSFER', delivered: 65 }),
  sale(64, 1, 0, ['surpresseur:1', 'citerne:2', 'pehd-32:2'], { paid: 'MOBILE_MONEY', delivered: 63 }),
  sale(62, 10, 1, ['pvc-63:25', 'te-63:20', 'vanne-20:10', 'clapet-32:4'], { paid: 'CHEQUE', delivered: 61 }),
  sale(
    60,
    6,
    0,
    ['tracteur-50:1', 'charrue-3:1'],
    {
      paid: 'BANK_TRANSFER',
      share: 0.5,
      due: 30,
      settled: [28, 'BANK_TRANSFER'],
      invoiced: true,
      delivered: 58,
    },
    { 'tracteur-50': 300000 },
  ),

  sale(56, 5, 0, ['pompe-immergee:1', 'pehd-32:1', 'union-32:6'], { paid: 'MOBILE_MONEY', delivered: 55 }),
  sale(54, 12, 1, ['wc:1', 'lavabo:1', 'mitigeur:2'], { paid: 'MOBILE_MONEY', delivered: 53 }),
  sale(52, 14, 1, ['projecteur-50:8', 'tube-18:40', 'cable-3g15:200'], {
    paid: 'BANK_TRANSFER',
    share: 0.5,
    due: 15,
    invoiced: true,
    delivered: 50,
  }),
  quote(50, 7, 0, ['citerne:4', 'surpresseur:2'], 'EXPIRED'),
  sale(48, 0, 0, ['goutte-200:10', 'asperseur:20'], { paid: 'MOBILE_MONEY', delivered: 47 }),
  sale(46, 8, 1, ['npk:30', 'uree:25', 'pulve-20e:2'], { paid: 'BANK_TRANSFER', delivered: 45 }),
  sale(
    44,
    3,
    0,
    ['disj-16:30', 'disj-32:15', 'diff-40:8'],
    { paid: 'CHEQUE', delivered: 43 },
    { 'diff-40': 10000 },
  ),
  sale(42, 11, 1, ['cable-4x16:60', 'disj-63t:3', 'diff-63:3'], { paid: 'BANK_TRANSFER', delivered: 41 }),
  sale(40, 2, 0, ['ppr-25:60', 'manchon-25:120', 'robinet-15:20'], {
    paid: 'BANK_TRANSFER',
    share: 0.5,
    due: 30,
    invoiced: true,
    delivered: 38,
  }),
  quote(39, 13, 1, ['motopompe-3:1'], 'CANCELLED'),
  sale(37, 9, 1, ['stabilisateur:2', 'projecteur-50:6'], {
    paid: 'MOBILE_MONEY',
    delivered: 36,
    returned: { day: 32, quantity: 1, restock: true },
  }),
  sale(35, 1, 0, ['pulve-20e:3', 'brouette:4', 'mais:8'], { paid: 'MOBILE_MONEY', delivered: 34 }),
  sale(33, 15, 1, ['kit-500:3', 'motopompe-3:1'], {
    paid: 'BANK_TRANSFER',
    share: 0.4,
    due: 30,
    invoiced: true,
    delivered: 31,
  }),

  sale(28, 4, 0, ['evier:1', 'mitigeur:1', 'robinet-15:4'], { paid: 'MOBILE_MONEY', delivered: 27 }),
  sale(27, 10, 1, ['pompe-immergee:2', 'pehd-32:4', 'union-32:12', 'clapet-32:4'], {
    paid: 'CHEQUE',
    delivered: 26,
  }),
  sale(26, 7, 0, ['chauffe-eau:4', 'wc:4', 'lavabo:4'], {
    paid: 'BANK_TRANSFER',
    share: 0.5,
    due: 20,
    invoiced: true,
    delivered: 24,
  }),
  sale(24, 12, 1, ['ampoule-12:20', 'interrupteur:8', 'prise:10'], { paid: 'MOBILE_MONEY', delivered: 24 }),
  sale(22, 6, 0, ['motopompe-4d:2', 'pulve-20e:4'], { paid: 'BANK_TRANSFER', delivered: 21 }),
  sale(21, 14, 1, ['cable-3g25:120', 'prise-etanche:12', 'coffret-13:6'], {
    paid: 'BANK_TRANSFER',
    share: 0.5,
    due: 30,
    delivered: 19,
  }),
  quote(19, 5, 0, ['decortiqueuse:1'], 'ISSUED'),
  sale(18, 0, 0, ['npk:35', 'uree:30', 'oignon:8'], {
    paid: 'MOBILE_MONEY',
    share: 0.5,
    due: 30,
    invoiced: true,
    delivered: 17,
  }),
  sale(17, 8, 1, ['motoculteur-7:1', 'mais:12'], { paid: 'BANK_TRANSFER', delivered: 16 }),
  sale(15, 3, 0, ['goulotte:40', 'fil-25:6', 'tube-18:30'], {
    paid: 'CHEQUE',
    delivered: 14,
    returned: { day: 11, quantity: 5, restock: false },
  }),
  sale(14, 11, 1, ['disj-16:40', 'disj-32:20', 'cable-3g15:250'], { paid: 'BANK_TRANSFER', delivered: 13 }),
  quote(12, 9, 1, ['chauffe-eau:6', 'evier:3', 'mitigeur:9'], 'ISSUED'),
  sale(11, 2, 0, ['pvc-110:30', 'coude-110:40', 'pvc-63:15'], {
    paid: 'BANK_TRANSFER',
    share: 0.3,
    due: 30,
    invoiced: true,
    delivered: 9,
    partial: 18,
  }),
  sale(10, 13, 1, ['motopompe-3:1', 'pulve-16:1'], { paid: 'MOBILE_MONEY', delivered: 10 }),
  sale(8, 5, 0, ['surpresseur:1', 'vanne-20:4'], { paid: 'MOBILE_MONEY', delivered: 7 }),
  sale(7, 15, 1, ['goutte-200:10', 'asperseur:15'], { paid: 'BANK_TRANSFER', share: 0.5, due: 30 }),
  quote(6, 4, 0, ['wc:1', 'lavabo:1'], 'ISSUED'),
  sale(5, 1, 0, ['npk:15', 'brouette:2'], { paid: 'MOBILE_MONEY', delivered: 4 }),
  sale(4, 10, 1, ['pehd-32:3', 'union-32:15', 'vanne-20:12'], { paid: 'CHEQUE' }),
  quote(3, 7, 0, ['projecteur-50:12', 'cable-3g25:100'], 'ISSUED'),
  quote(2, 14, 1, ['ampoule-12:60', 'tube-18:24'], 'ISSUED'),
  sale(1, 3, 0, ['ampoule-12:60', 'interrupteur:20'], { paid: 'MOBILE_MONEY' }),
  quote(1, 12, 1, ['stabilisateur:1'], 'DRAFT'),

  sale(0, 4, 0, ['robinet-15:3', 'mitigeur:1'], { paid: 'CASH', delivered: 0 }),
  sale(0, 13, 1, ['pulve-16:2', 'mais:3'], { paid: 'CASH', delivered: 0 }),
  sale(0, 5, 0, ['disj-16:6', 'prise:8'], { paid: 'CASH' }),
  sale(0, 12, 1, ['ampoule-12:10', 'prise-etanche:2'], { paid: 'CASH', share: 0.5, due: 15 }),
  quote(0, 0, 0, ['motopompe-3:2', 'goutte-200:12'], 'DRAFT'),
  quote(0, 9, 1, ['citerne:2', 'surpresseur:1'], 'ISSUED'),
];

export interface Expense {
  day: number;
  store: 0 | 1;
  category: string;
  description: string;
  amount: number;
  tax?: number;
  outcome: Method | 'APPROVED' | 'DRAFT' | 'CANCELLED' | 'REFUNDED';
}

export const EXPENSES: Expense[] = [
  {
    day: 78,
    store: 0,
    category: 'Loyer et charges',
    description: 'Loyer du dépôt de Liberté 6 — premier mois',
    amount: 350000,
    outcome: 'BANK_TRANSFER',
  },
  {
    day: 78,
    store: 1,
    category: 'Loyer et charges',
    description: 'Loyer du dépôt de Passy — premier mois',
    amount: 200000,
    outcome: 'BANK_TRANSFER',
  },
  {
    day: 71,
    store: 0,
    category: 'Transport et carburant',
    description: 'Livraison de matériel à Mbour',
    amount: 45000,
    outcome: 'MOBILE_MONEY',
  },
  {
    day: 63,
    store: 0,
    category: 'Électricité et eau',
    description: 'Facture d’électricité du dépôt',
    amount: 59000,
    tax: 9000,
    outcome: 'MOBILE_MONEY',
  },
  {
    day: 48,
    store: 0,
    category: 'Loyer et charges',
    description: 'Loyer du dépôt de Liberté 6 — deuxième mois',
    amount: 350000,
    outcome: 'BANK_TRANSFER',
  },
  {
    day: 48,
    store: 1,
    category: 'Loyer et charges',
    description: 'Loyer du dépôt de Passy — deuxième mois',
    amount: 200000,
    outcome: 'BANK_TRANSFER',
  },
  {
    day: 41,
    store: 1,
    category: 'Internet et téléphone',
    description: 'Abonnement internet du dépôt',
    amount: 29500,
    tax: 4500,
    outcome: 'MOBILE_MONEY',
  },
  {
    day: 36,
    store: 1,
    category: 'Entretien et réparations',
    description: 'Réparation du portail du dépôt',
    amount: 65000,
    outcome: 'REFUNDED',
  },
  {
    day: 29,
    store: 0,
    category: 'Fournitures de bureau',
    description: 'Papier, classeurs et rouleaux de tickets',
    amount: 35400,
    tax: 5400,
    outcome: 'MOBILE_MONEY',
  },
  {
    day: 18,
    store: 0,
    category: 'Loyer et charges',
    description: 'Loyer du dépôt de Liberté 6 — troisième mois',
    amount: 350000,
    outcome: 'BANK_TRANSFER',
  },
  {
    day: 18,
    store: 1,
    category: 'Loyer et charges',
    description: 'Loyer du dépôt de Passy — troisième mois',
    amount: 200000,
    outcome: 'BANK_TRANSFER',
  },
  {
    day: 9,
    store: 1,
    category: 'Transport et carburant',
    description: 'Livraison de tubes à Thiès',
    amount: 38000,
    outcome: 'MOBILE_MONEY',
  },
  {
    day: 3,
    store: 0,
    category: 'Entretien et réparations',
    description: 'Vidange du véhicule de livraison',
    amount: 47200,
    tax: 7200,
    outcome: 'APPROVED',
  },
  {
    day: 2,
    store: 1,
    category: 'Fournitures de bureau',
    description: 'Imprimante de bureau',
    amount: 95000,
    outcome: 'CANCELLED',
  },
  {
    day: 1,
    store: 0,
    category: 'Transport et carburant',
    description: 'Carburant du véhicule de livraison',
    amount: 40000,
    outcome: 'DRAFT',
  },
  {
    day: 0,
    store: 0,
    category: 'Transport et carburant',
    description: 'Course de livraison en ville',
    amount: 5000,
    outcome: 'CASH',
  },
];

/** Relances : client, jour de saisie, échéance (en jours à partir d’aujourd’hui), note, faite ou non. */
export const REMINDERS: [customer: number, day: number, due: number, note: string, done: boolean][] = [
  [2, 12, -8, 'Appeler pour le solde de la commande de tubes PPR.', true],
  [2, 5, 1, 'Relancer pour le solde : échéance dépassée.', false],
  [7, 6, -2, 'Demander la date du deuxième versement.', false],
  [0, 3, 5, 'Proposer les semences pour la prochaine campagne.', false],
  [5, 4, 3, 'Reprendre contact au sujet de la décortiqueuse.', false],
  [14, 20, -15, 'Rappeler l’échéance de la facture d’éclairage.', true],
  [14, 6, 0, 'Relancer la direction pour le solde en retard.', false],
  [9, 5, 2, 'Faire le point sur le devis des chauffe-eau.', false],
  [15, 3, 6, 'Confirmer la date de livraison des gaines.', false],
];

/** Objectifs mensuels par employé : chiffre d’affaires, ventes, encaissements. */
export const GOALS: [revenue: number, sales: number, collected: number][] = [
  [6000000, 8, 6000000],
  [5000000, 8, 5000000],
];

export const TRANSFERS: {
  number: string;
  day: number;
  lines: string[];
  state: 'RECEIVED' | 'SHIPPED' | 'DRAFT';
  damaged?: number;
}[] = [
  { number: 'TR-DEMO-01', day: 43, lines: ['ampoule-12:50', 'prise:20'], state: 'RECEIVED', damaged: 2 },
  { number: 'TR-DEMO-02', day: 2, lines: ['npk:10', 'brouette:3'], state: 'SHIPPED' },
  { number: 'TR-DEMO-03', day: 0, lines: ['goulotte:20'], state: 'DRAFT' },
];
