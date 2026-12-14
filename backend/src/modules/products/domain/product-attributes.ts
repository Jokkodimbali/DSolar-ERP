import type { ProductFamilyKey } from './product-family';

export const PRODUCT_ATTRIBUTE_KEYS = [
  'solar_product_type',
  'solar_power',
  'solar_voltage',
  'solar_capacity',
  'solar_technology',
  'solar_voc',
  'solar_vmp',
  'solar_isc',
  'solar_imp',
  'solar_energy',
  'solar_charge_current',
  'solar_discharge_current',
  'solar_cycle_life',
  'solar_output_voltage',
  'solar_phases',
  'solar_max_pv_voltage',
  'solar_mppt_count',
  'solar_flow_rate',
  'solar_total_head',
  'solar_included_components',
  'solar_efficiency',
  'solar_ip_rating',
  'solar_dimensions',
  'solar_weight',
  'solar_warranty',
  'agri_product_type',
  'agri_equipment_type',
  'agri_power',
  'agri_working_width',
  'agri_energy',
  'agri_pto_power',
  'agri_tank_capacity',
  'agri_flow_rate',
  'agri_pressure',
  'agri_total_head',
  'agri_working_capacity',
  'agri_packaging',
  'agri_weight',
  'agri_dimensions',
  'agri_fuel_consumption',
  'agri_input_type',
  'agri_composition',
  'agri_usage',
  'agri_approval',
  'agri_drive',
  'agri_gearbox',
  'agri_displacement',
  'agri_port_diameter',
  'agri_suction_head',
  'agri_model',
  'agri_warranty',
  'plumbing_product_type',
  'plumbing_material',
  'plumbing_diameter',
  'plumbing_length',
  'plumbing_pressure',
  'plumbing_temperature',
  'plumbing_connection',
  'plumbing_use',
  'plumbing_flow_rate',
  'plumbing_total_head',
  'plumbing_fitting_kind',
  'plumbing_valve_kind',
  'plumbing_sanitary_kind',
  'plumbing_thickness',
  'plumbing_power',
  'plumbing_voltage',
  'plumbing_dimensions',
  'plumbing_color',
  'plumbing_standard',
  'plumbing_model',
  'plumbing_warranty',
  'electricity_product_type',
  'electricity_equipment_type',
  'electricity_voltage',
  'electricity_current',
  'electricity_phases',
  'electricity_poles',
  'electricity_breaking_capacity',
  'electricity_trip_curve',
  'electricity_conductor_material',
  'electricity_section',
  'electricity_conductors',
  'electricity_length',
  'electricity_power',
  'electricity_luminous_flux',
  'electricity_color_temperature',
  'electricity_ip_rating',
  'electricity_frequency',
  'electricity_sensitivity',
  'electricity_cable_type',
  'electricity_differential_type',
  'electricity_cap',
  'electricity_ik',
  'electricity_mounting',
  'electricity_modules',
  'electricity_color',
  'electricity_standard',
  'electricity_model',
  'electricity_warranty',
] as const;

export type ProductAttributeKey = (typeof PRODUCT_ATTRIBUTE_KEYS)[number];
export type ProductAttributes = Partial<Record<ProductAttributeKey, string>>;

const knownKeys = new Set<string>(PRODUCT_ATTRIBUTE_KEYS);
const FAMILY_SELECTORS: Record<ProductFamilyKey, ProductAttributeKey> = {
  solar: 'solar_product_type',
  agricultural: 'agri_product_type',
  plumbing: 'plumbing_product_type',
  electricity: 'electricity_product_type',
};
const FAMILY_PREFIXES: Record<ProductFamilyKey, string> = {
  solar: 'solar_',
  agricultural: 'agri_',
  plumbing: 'plumbing_',
  electricity: 'electricity_',
};
const PRODUCT_TYPES: Record<ProductFamilyKey, readonly string[]> = {
  solar: ['panel', 'battery', 'inverter', 'controller', 'pump', 'kit', 'other'],
  agricultural: ['tractor', 'motor_pump', 'sprayer', 'irrigation', 'tillage', 'input', 'other'],
  plumbing: ['pipe', 'fitting', 'valve', 'sanitary', 'pump', 'other'],
  electricity: ['cable', 'breaker', 'differential', 'luminaire', 'switch_socket', 'other'],
};
const ATTRIBUTE_OPTIONS: Partial<Record<ProductAttributeKey, readonly string[]>> = {
  solar_technology: [
    'monocrystalline',
    'polycrystalline',
    'topcon',
    'perc',
    'lifepo4',
    'agm',
    'gel',
    'other',
  ],
  solar_phases: ['single', 'three'],
  electricity_phases: ['single', 'three'],
  plumbing_material: ['pvc_u', 'pehd', 'ppr', 'pex', 'copper', 'steel', 'brass', 'other'],
  electricity_conductor_material: ['copper', 'aluminium'],
  agri_input_type: ['seed', 'fertilizer', 'pesticide', 'other'],
  agri_drive: ['2wd', '4wd'],
  plumbing_fitting_kind: ['elbow', 'tee', 'sleeve', 'reducer', 'cap', 'union', 'other'],
  plumbing_valve_kind: ['ball', 'gate', 'check', 'tap', 'mixer', 'other'],
  plumbing_sanitary_kind: ['wc', 'washbasin', 'sink', 'shower', 'bathtub', 'water_heater', 'other'],
  electricity_differential_type: ['ac', 'a', 'f', 'b'],
  electricity_cap: ['e27', 'e14', 'gu10', 'b22', 'g13', 'integrated', 'other'],
  electricity_mounting: ['flush', 'surface'],
};
const REQUIRED_ATTRIBUTES: Record<ProductFamilyKey, Record<string, readonly ProductAttributeKey[]>> = {
  solar: {
    panel: ['solar_power', 'solar_voc', 'solar_vmp', 'solar_isc', 'solar_imp'],
    battery: ['solar_technology', 'solar_voltage', 'solar_capacity'],
    inverter: ['solar_power', 'solar_output_voltage', 'solar_phases'],
    controller: ['solar_voltage', 'solar_max_pv_voltage', 'solar_charge_current'],
    pump: ['solar_power', 'solar_flow_rate', 'solar_total_head'],
    kit: ['solar_power', 'solar_included_components'],
    other: [],
  },
  agricultural: {
    tractor: ['agri_power', 'agri_drive'],
    motor_pump: ['agri_power', 'agri_flow_rate', 'agri_total_head', 'agri_port_diameter'],
    sprayer: ['agri_tank_capacity', 'agri_flow_rate'],
    irrigation: ['agri_flow_rate', 'agri_pressure'],
    tillage: ['agri_power', 'agri_working_width'],
    input: ['agri_input_type', 'agri_composition', 'agri_packaging'],
    other: [],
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
    other: [],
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
    other: [],
  },
};

export function normalizeProductAttributes(value: unknown): ProductAttributes {
  if (value === null || value === undefined) return {};
  if (typeof value !== 'object' || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype)
    throw new Error('Les caractéristiques du matériel doivent être un objet valide.');

  const entries = Object.entries(value);
  if (entries.length > PRODUCT_ATTRIBUTE_KEYS.length)
    throw new Error('Le nombre de caractéristiques dépasse la limite autorisée.');

  const attributes: ProductAttributes = {};
  for (const [key, raw] of entries) {
    if (!knownKeys.has(key) || typeof raw !== 'string' || raw.length > 160)
      throw new Error('Une caractéristique est invalide ou trop longue.');
    const normalized = raw.trim();
    if (normalized) attributes[key as ProductAttributeKey] = normalized;
  }
  return attributes;
}

export function validateProductAttributeFamily(attributes: ProductAttributes): ProductFamilyKey | null {
  const selectedFamilies = (Object.keys(FAMILY_SELECTORS) as ProductFamilyKey[]).filter(
    (family) => attributes[FAMILY_SELECTORS[family]],
  );
  if (selectedFamilies.length > 1) throw new Error('Un produit ne peut appartenir qu’à une seule famille.');
  const family = selectedFamilies[0];
  if (!family) return null;

  const selector = FAMILY_SELECTORS[family];
  const type = attributes[selector];
  if (!type || !PRODUCT_TYPES[family].includes(type))
    throw new Error('Le type de matériel sélectionné est invalide.');
  const foreignFamilyFields = Object.keys(attributes).some(
    (key) =>
      Object.values(FAMILY_PREFIXES).some((prefix) => key.startsWith(prefix)) &&
      !key.startsWith(FAMILY_PREFIXES[family]),
  );
  if (foreignFamilyFields)
    throw new Error('Les caractéristiques doivent correspondre à une seule famille de matériel.');

  const invalidOption = Object.entries(attributes).some(([key, value]) => {
    const options = ATTRIBUTE_OPTIONS[key as ProductAttributeKey];
    return options !== undefined && !options.includes(value);
  });
  if (invalidOption) throw new Error('Une caractéristique choisie dans la liste est invalide.');

  const missing = REQUIRED_ATTRIBUTES[family][type].filter((key) => !attributes[key]?.trim());
  if (missing.length)
    throw new Error('Complétez les caractéristiques obligatoires pour ce type de matériel.');
  return family;
}

export function validateProductFamilyCategory(
  family: ProductFamilyKey,
  categoryFamily: ProductFamilyKey | null,
) {
  if (family !== categoryFamily)
    throw new Error('La catégorie sélectionnée ne correspond pas à la famille de matériel.');
}
