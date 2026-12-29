import { describe, expect, it } from 'vitest';
import {
  PRODUCT_FAMILIES,
  allowsSolarPlant,
  defaultUnitFor,
  nameExample,
  priceLabels,
  PRODUCT_ATTRIBUTE_KEYS,
  PRODUCT_ATTRIBUTE_LABELS,
  PRODUCT_ATTRIBUTE_VALUE_LABELS,
  productFamilyOf,
  unitsFor,
  vatNotice,
  type ProductFamilyKey,
} from './product-family';
import type { Reference } from './product.contract';

const categories: Reference[] = [
  { id: 'solar', name: 'Matériel solaire', code: 'DSOLAR-FAMILY-SOLAR', parentId: null },
  { id: 'plumbing', name: 'Matériel plomberie', code: 'DSOLAR-FAMILY-PLUMBING', parentId: null },
  { id: 'pipes', name: 'Tuyaux', code: 'PIPES', parentId: 'plumbing' },
];

// Mêmes obligations que le serveur (backend, product-attributes.ts).
const REQUIRED: Partial<Record<ProductFamilyKey, Record<string, string[]>>> = {
  solar: {
    panel: ['solar_power', 'solar_voc', 'solar_vmp', 'solar_isc', 'solar_imp'],
    battery: ['solar_technology', 'solar_voltage', 'solar_capacity'],
    inverter: ['solar_power', 'solar_output_voltage', 'solar_phases'],
    controller: ['solar_voltage', 'solar_max_pv_voltage', 'solar_charge_current'],
    pump: ['solar_power', 'solar_flow_rate', 'solar_total_head'],
    kit: ['solar_power', 'solar_included_components'],
  },
  agricultural: {
    tractor: ['agri_power', 'agri_drive'],
    motor_pump: ['agri_power', 'agri_flow_rate', 'agri_total_head', 'agri_port_diameter'],
    sprayer: ['agri_tank_capacity', 'agri_flow_rate'],
    irrigation: ['agri_flow_rate', 'agri_pressure'],
    tillage: ['agri_power', 'agri_working_width'],
    input: ['agri_input_type', 'agri_composition', 'agri_packaging'],
  },
  plumbing: {
    pipe: ['plumbing_material', 'plumbing_diameter', 'plumbing_pressure'],
    fitting: ['plumbing_fitting_kind', 'plumbing_material', 'plumbing_diameter', 'plumbing_connection'],
    valve: [
      'plumbing_valve_kind',
      'plumbing_material',
      'plumbing_diameter',
      'plumbing_pressure',
      'plumbing_connection',
    ],
    sanitary: ['plumbing_sanitary_kind'],
    pump: ['plumbing_flow_rate', 'plumbing_total_head', 'plumbing_power', 'plumbing_voltage'],
  },
  electricity: {
    cable: [
      'electricity_cable_type',
      'electricity_voltage',
      'electricity_conductor_material',
      'electricity_section',
    ],
    breaker: [
      'electricity_voltage',
      'electricity_current',
      'electricity_poles',
      'electricity_breaking_capacity',
      'electricity_trip_curve',
    ],
    differential: [
      'electricity_voltage',
      'electricity_current',
      'electricity_poles',
      'electricity_sensitivity',
      'electricity_differential_type',
    ],
    luminaire: ['electricity_voltage', 'electricity_power'],
    switch_socket: ['electricity_voltage', 'electricity_current', 'electricity_mounting'],
  },
};

describe('sections du catalogue', () => {
  it('marque obligatoires tous les champs que le serveur exige', () => {
    const missing: string[] = [];
    for (const [family, types] of Object.entries(REQUIRED)) {
      const fields = PRODUCT_FAMILIES[family as ProductFamilyKey].attributes;
      for (const [type, keys] of Object.entries(types)) {
        for (const key of keys) {
          const field = fields.find((candidate) => candidate.key === key);
          if (!field?.requiredWhen?.values.includes(type)) missing.push(`${type} → ${key}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it('réserve la centrale solaire à la section solaire', () => {
    expect(allowsSolarPlant('solar', false)).toBe(true);
    expect(allowsSolarPlant('agricultural', false)).toBe(false);
    expect(allowsSolarPlant('plumbing', true)).toBe(false);
    expect(allowsSolarPlant('electricity', false)).toBe(false);
    expect(allowsSolarPlant(null, false)).toBe(false);
    expect(allowsSolarPlant(null, true)).toBe(true);
  });

  it('retrouve la section d’un produit par sa catégorie puis par ses caractéristiques', () => {
    expect(productFamilyOf(categories, 'pipes', {})).toBe('plumbing');
    expect(productFamilyOf(categories, null, { electricity_product_type: 'cable' })).toBe('electricity');
    expect(productFamilyOf(categories, null, {})).toBeNull();
  });

  it('propose à chaque section ses propres unités de vente', () => {
    const values = (family: ProductFamilyKey | null) => unitsFor(family).map(({ value }) => value);
    expect(values('solar')).toEqual([
      'PIECE',
      'PANNEAU',
      'KIT',
      'LOT',
      'PAIRE',
      'CARTON',
      'METRE',
      'ROULEAU',
    ]);
    expect(values('plumbing')).toContain('BARRE');
    expect(values('agricultural')).toEqual(expect.arrayContaining(['SAC', 'LITRE']));
    expect(values('electricity')).toContain('ROULEAU');
    for (const family of ['agricultural', 'plumbing', 'electricity'] as const)
      expect(values(family)).not.toContain('PANNEAU');
  });

  it('ne parle de l’exonération solaire que dans la section solaire', () => {
    expect(vatNotice('solar')).toContain('panneaux');
    expect(vatNotice('plumbing')).toBe('TVA automatique : 18 %.');
  });

  it('propose l’unité de vente habituelle du type choisi', () => {
    expect(defaultUnitFor('plumbing', 'pipe')).toBe('BARRE');
    expect(defaultUnitFor('plumbing', 'fitting')).toBe('PIECE');
    expect(defaultUnitFor('electricity', 'cable')).toBe('METRE');
    expect(defaultUnitFor('agricultural', 'input')).toBe('SAC');
    expect(defaultUnitFor('solar', 'panel')).toBe('PANNEAU');
    for (const [family, type] of [
      ['plumbing', 'pipe'],
      ['electricity', 'cable'],
      ['agricultural', 'input'],
      ['solar', 'panel'],
    ] as const) {
      expect(unitsFor(family).map(({ value }) => value)).toContain(defaultUnitFor(family, type));
    }
  });

  it('dit à quelle unité correspondent les prix', () => {
    expect(priceLabels('METRE')).toEqual({
      sale: 'Prix de vente HT par mètre (FCFA)',
      purchase: 'Prix d’achat par mètre (FCFA)',
    });
    expect(priceLabels('SAC').sale).toBe('Prix de vente HT par sac (FCFA)');
  });

  it('donne un exemple de nom propre à chaque type', () => {
    const examples = new Set<string>();
    for (const family of ['solar', 'agricultural', 'plumbing', 'electricity'] as const) {
      const type = PRODUCT_FAMILIES[family].attributes[0];
      for (const option of type?.options ?? []) {
        const example = nameExample(family, option.value);
        expect(example).toMatch(/^Ex\. /);
        examples.add(example);
      }
    }
    expect(examples.size).toBe(26);
  });

  it('n’affiche dans une section que ses propres champs, tous nommés', () => {
    const prefixes = {
      solar: 'solar_',
      agricultural: 'agri_',
      plumbing: 'plumbing_',
      electricity: 'electricity_',
    };
    for (const [family, prefix] of Object.entries(prefixes)) {
      for (const field of PRODUCT_FAMILIES[family as ProductFamilyKey].attributes) {
        expect(field.key.startsWith(prefix), field.key).toBe(true);
        expect(PRODUCT_ATTRIBUTE_KEYS).toContain(field.key);
        expect(PRODUCT_ATTRIBUTE_LABELS[field.key]).toBeTruthy();
        if (field.options) expect(PRODUCT_ATTRIBUTE_VALUE_LABELS[field.key], field.key).toBeTruthy();
      }
    }
  });
});

describe('champs électriques par type', () => {
  it('ne demande le nombre de phases que pour un disjoncteur', () => {
    const phases = PRODUCT_FAMILIES.electricity.attributes.find(
      (field) => field.key === 'electricity_phases',
    );
    expect(phases?.visibleWhen?.values).toEqual(['breaker']);
  });
});
