import { normalizeProductAttributes, validateProductAttributeFamily } from './product-attributes';

describe('Caractéristiques techniques par famille', () => {
  it('valide les champs obligatoires du type sélectionné', () => {
    const panel = normalizeProductAttributes({ solar_product_type: 'panel', solar_power: '550 Wc' });
    expect(() => validateProductAttributeFamily(panel)).toThrow(/caractéristiques obligatoires/i);
    expect(
      validateProductAttributeFamily({
        ...panel,
        solar_voc: '49 V',
        solar_vmp: '40 V',
        solar_isc: '14 A',
        solar_imp: '13 A',
      }),
    ).toBe('solar');
  });

  it('refuse de mélanger les caractéristiques de deux familles', () => {
    const attributes = normalizeProductAttributes({
      solar_product_type: 'other',
      electricity_voltage: '230 V',
    });
    expect(() => validateProductAttributeFamily(attributes)).toThrow(/une seule famille/i);
  });

  it('conserve la compatibilité des anciennes caractéristiques sans sélecteur', () => {
    const legacy = normalizeProductAttributes({ solar_power: '500 Wc' });
    expect(validateProductAttributeFamily(legacy)).toBeNull();
  });

  it('refuse les valeurs de liste qui ne font pas partie du référentiel', () => {
    expect(() =>
      validateProductAttributeFamily({ solar_product_type: 'battery', solar_technology: 'inventé' }),
    ).toThrow(/liste est invalide/i);
  });

  it.each([
    [{ agri_product_type: 'tractor', agri_power: '75 ch' }, { agri_drive: '4wd' }],
    [
      { agri_product_type: 'input', agri_packaging: 'sac 50 kg' },
      { agri_input_type: 'fertilizer', agri_composition: 'NPK 15-15-15' },
    ],
    [{ plumbing_product_type: 'sanitary' }, { plumbing_sanitary_kind: 'wc' }],
    [
      { plumbing_product_type: 'pump', plumbing_flow_rate: '3 m³/h', plumbing_total_head: '40 m' },
      { plumbing_power: '750 W', plumbing_voltage: '230 V' },
    ],
    [
      {
        electricity_product_type: 'cable',
        electricity_voltage: '1000 V',
        electricity_conductor_material: 'copper',
        electricity_section: '2,5 mm²',
      },
      { electricity_cable_type: 'U-1000 R2V' },
    ],
    [
      {
        electricity_product_type: 'switch_socket',
        electricity_voltage: '230 V',
        electricity_current: '16 A',
      },
      { electricity_mounting: 'flush' },
    ],
  ])('exige les informations essentielles de chaque domaine', (partial, essential) => {
    expect(() => validateProductAttributeFamily(normalizeProductAttributes(partial))).toThrow(
      /caractéristiques obligatoires/i,
    );
    expect(() =>
      validateProductAttributeFamily(normalizeProductAttributes({ ...partial, ...essential })),
    ).not.toThrow();
  });
});
