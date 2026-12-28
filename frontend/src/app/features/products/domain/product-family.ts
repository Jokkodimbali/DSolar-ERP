import type { Reference } from './product.contract';

export type ProductFamilyKey = 'all' | 'solar' | 'agricultural' | 'plumbing' | 'electricity';

export type MaterialFamily = Exclude<ProductFamilyKey, 'all'>;

export interface ProductFamilyPresentation {
  key: ProductFamilyKey;
  title: string;
  description: string;
  addActionLabel: string;
  createFormTitle: string;
  technicalSectionTitle: string;
  technicalSectionDescription: string;
  catalogueTitle: string;
  catalogueDescription: string;
  rootCategoryCode: string | null;
  familyFilter: Exclude<ProductFamilyKey, 'all'> | null;
  attributes: ProductAttributeField[];
}

export type ProductAttributeKey =
  | 'solar_product_type'
  | 'solar_power'
  | 'solar_voltage'
  | 'solar_capacity'
  | 'solar_technology'
  | 'solar_voc'
  | 'solar_vmp'
  | 'solar_isc'
  | 'solar_imp'
  | 'solar_energy'
  | 'solar_charge_current'
  | 'solar_discharge_current'
  | 'solar_cycle_life'
  | 'solar_output_voltage'
  | 'solar_phases'
  | 'solar_max_pv_voltage'
  | 'solar_mppt_count'
  | 'solar_flow_rate'
  | 'solar_total_head'
  | 'solar_included_components'
  | 'solar_efficiency'
  | 'solar_ip_rating'
  | 'solar_dimensions'
  | 'solar_weight'
  | 'solar_warranty'
  | 'agri_product_type'
  | 'agri_equipment_type'
  | 'agri_power'
  | 'agri_working_width'
  | 'agri_energy'
  | 'agri_pto_power'
  | 'agri_tank_capacity'
  | 'agri_flow_rate'
  | 'agri_pressure'
  | 'agri_total_head'
  | 'agri_working_capacity'
  | 'agri_packaging'
  | 'agri_weight'
  | 'agri_dimensions'
  | 'agri_fuel_consumption'
  | 'agri_input_type'
  | 'agri_composition'
  | 'agri_usage'
  | 'agri_approval'
  | 'agri_drive'
  | 'agri_gearbox'
  | 'agri_displacement'
  | 'agri_port_diameter'
  | 'agri_suction_head'
  | 'agri_model'
  | 'agri_warranty'
  | 'plumbing_product_type'
  | 'plumbing_material'
  | 'plumbing_diameter'
  | 'plumbing_length'
  | 'plumbing_pressure'
  | 'plumbing_temperature'
  | 'plumbing_connection'
  | 'plumbing_use'
  | 'plumbing_flow_rate'
  | 'plumbing_total_head'
  | 'plumbing_fitting_kind'
  | 'plumbing_valve_kind'
  | 'plumbing_sanitary_kind'
  | 'plumbing_thickness'
  | 'plumbing_power'
  | 'plumbing_voltage'
  | 'plumbing_dimensions'
  | 'plumbing_color'
  | 'plumbing_standard'
  | 'plumbing_model'
  | 'plumbing_warranty'
  | 'electricity_product_type'
  | 'electricity_equipment_type'
  | 'electricity_voltage'
  | 'electricity_current'
  | 'electricity_phases'
  | 'electricity_poles'
  | 'electricity_breaking_capacity'
  | 'electricity_trip_curve'
  | 'electricity_conductor_material'
  | 'electricity_section'
  | 'electricity_conductors'
  | 'electricity_length'
  | 'electricity_power'
  | 'electricity_luminous_flux'
  | 'electricity_color_temperature'
  | 'electricity_ip_rating'
  | 'electricity_frequency'
  | 'electricity_sensitivity'
  | 'electricity_cable_type'
  | 'electricity_differential_type'
  | 'electricity_cap'
  | 'electricity_ik'
  | 'electricity_mounting'
  | 'electricity_modules'
  | 'electricity_color'
  | 'electricity_standard'
  | 'electricity_model'
  | 'electricity_warranty';
export type ProductAttributes = Partial<Record<ProductAttributeKey, string>>;

export interface ProductAttributeCondition {
  key: ProductAttributeKey;
  values: readonly string[];
}

export interface ProductAttributeField {
  key: ProductAttributeKey;
  label: string;
  placeholder: string;
  options?: readonly { value: string; label: string }[];
  required?: boolean;
  visibleWhen?: ProductAttributeCondition;
  requiredWhen?: ProductAttributeCondition;
}

export const PRODUCT_ATTRIBUTE_KEYS: ProductAttributeKey[] = [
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
];

export const PRODUCT_ATTRIBUTE_LABELS: Record<ProductAttributeKey, string> = {
  solar_product_type: 'Type de matériel solaire',
  solar_power: 'Puissance',
  solar_voltage: 'Tension nominale',
  solar_capacity: 'Capacité nominale',
  solar_technology: 'Technologie',
  solar_voc: 'Tension à circuit ouvert (Voc)',
  solar_vmp: 'Tension au point de puissance max. (Vmp)',
  solar_isc: 'Courant de court-circuit (Isc)',
  solar_imp: 'Courant au point de puissance max. (Imp)',
  solar_energy: 'Énergie nominale',
  solar_charge_current: 'Courant de charge maximal',
  solar_discharge_current: 'Courant de décharge maximal',
  solar_cycle_life: 'Durée de vie en cycles',
  solar_output_voltage: 'Tension de sortie AC',
  solar_phases: 'Nombre de phases',
  solar_max_pv_voltage: 'Tension PV maximale',
  solar_mppt_count: 'Nombre de MPPT',
  solar_flow_rate: 'Débit maximal',
  solar_total_head: 'Hauteur manométrique totale',
  solar_included_components: 'Éléments inclus dans le kit',
  solar_efficiency: 'Rendement',
  solar_ip_rating: 'Indice de protection IP',
  solar_dimensions: 'Dimensions',
  solar_weight: 'Poids',
  solar_warranty: 'Garantie fabricant',
  agri_product_type: 'Type de matériel agricole',
  agri_equipment_type: 'Type de matériel',
  agri_power: 'Puissance moteur',
  agri_working_width: 'Largeur de travail',
  agri_energy: 'Énergie ou carburant',
  agri_pto_power: 'Puissance à la prise de force (PDF)',
  agri_tank_capacity: 'Capacité de cuve ou réservoir',
  agri_flow_rate: 'Débit nominal',
  agri_pressure: 'Pression de fonctionnement',
  agri_total_head: 'Hauteur manométrique totale',
  agri_working_capacity: 'Capacité de travail',
  agri_packaging: 'Conditionnement',
  agri_weight: 'Poids',
  agri_dimensions: 'Dimensions',
  agri_fuel_consumption: 'Consommation de carburant',
  agri_input_type: 'Famille d’intrant',
  agri_composition: 'Variété, formule ou matière active',
  agri_usage: 'Cultures et dose d’emploi',
  agri_approval: 'N° d’homologation',
  agri_drive: 'Transmission',
  agri_gearbox: 'Boîte de vitesses',
  agri_displacement: 'Cylindrée',
  agri_port_diameter: 'Diamètre aspiration / refoulement',
  agri_suction_head: 'Hauteur d’aspiration maximale',
  agri_model: 'Modèle ou référence fabricant',
  agri_warranty: 'Garantie',
  plumbing_product_type: 'Type de matériel de plomberie',
  plumbing_material: 'Matériau',
  plumbing_diameter: 'Diamètre nominal (DN)',
  plumbing_length: 'Longueur ou format',
  plumbing_pressure: 'Pression nominale (PN)',
  plumbing_temperature: 'Température maximale de service',
  plumbing_connection: 'Type de raccordement',
  plumbing_use: 'Usage prévu',
  plumbing_flow_rate: 'Débit nominal',
  plumbing_total_head: 'Hauteur manométrique',
  plumbing_fitting_kind: 'Genre de raccord',
  plumbing_valve_kind: 'Genre de vanne ou robinet',
  plumbing_sanitary_kind: 'Genre d’équipement',
  plumbing_thickness: 'Épaisseur ou série (SDR)',
  plumbing_power: 'Puissance',
  plumbing_voltage: 'Alimentation électrique',
  plumbing_dimensions: 'Dimensions',
  plumbing_color: 'Couleur ou finition',
  plumbing_standard: 'Norme ou certification',
  plumbing_model: 'Modèle ou référence fabricant',
  plumbing_warranty: 'Garantie',
  electricity_product_type: 'Type de matériel électrique',
  electricity_equipment_type: 'Type de matériel',
  electricity_voltage: 'Tension',
  electricity_current: 'Courant nominal',
  electricity_phases: 'Phases',
  electricity_poles: 'Nombre de pôles',
  electricity_breaking_capacity: 'Pouvoir de coupure',
  electricity_trip_curve: 'Courbe de déclenchement',
  electricity_conductor_material: 'Matériau du conducteur',
  electricity_section: 'Section du conducteur',
  electricity_conductors: 'Nombre de conducteurs',
  electricity_length: 'Longueur du câble',
  electricity_power: 'Puissance électrique',
  electricity_luminous_flux: 'Flux lumineux',
  electricity_color_temperature: 'Température de couleur',
  electricity_ip_rating: 'Indice de protection IP',
  electricity_frequency: 'Fréquence',
  electricity_sensitivity: 'Sensibilité différentielle',
  electricity_cable_type: 'Désignation du câble',
  electricity_differential_type: 'Type de différentiel',
  electricity_cap: 'Culot',
  electricity_ik: 'Résistance aux chocs (IK)',
  electricity_mounting: 'Pose',
  electricity_modules: 'Largeur en modules',
  electricity_color: 'Couleur ou finition',
  electricity_standard: 'Norme ou certification',
  electricity_model: 'Modèle ou référence fabricant',
  electricity_warranty: 'Garantie',
};

const familyType = (key: ProductAttributeKey, values: readonly string[]): ProductAttributeCondition => ({
  key,
  values,
});
const textField = (
  key: ProductAttributeKey,
  label: string,
  placeholder: string,
  condition?: ProductAttributeCondition,
  requiredWhen?: ProductAttributeCondition,
): ProductAttributeField => ({
  key,
  label,
  placeholder,
  ...(condition ? { visibleWhen: condition } : {}),
  ...(requiredWhen ? { requiredWhen } : {}),
});
const selectField = (
  key: ProductAttributeKey,
  label: string,
  options: readonly { value: string; label: string }[],
): ProductAttributeField => ({ key, label, placeholder: 'Sélectionnez une option', options, required: true });
const solarChemistries = [
  { value: 'monocrystalline', label: 'Monocristallin' },
  { value: 'polycrystalline', label: 'Polycristallin' },
  { value: 'topcon', label: 'TOPCon' },
  { value: 'perc', label: 'PERC' },
  { value: 'lifepo4', label: 'Lithium fer phosphate (LiFePO₄)' },
  { value: 'agm', label: 'AGM' },
  { value: 'gel', label: 'Gel' },
  { value: 'other', label: 'Autre' },
] as const;
const phases = [
  { value: 'single', label: 'Monophasé' },
  { value: 'three', label: 'Triphasé' },
] as const;

const SOLAR_TYPES = [
  { value: 'panel', label: 'Panneau photovoltaïque' },
  { value: 'battery', label: 'Batterie solaire' },
  { value: 'inverter', label: 'Onduleur' },
  { value: 'controller', label: 'Régulateur de charge' },
  { value: 'pump', label: 'Pompe solaire' },
  { value: 'kit', label: 'Kit ou centrale solaire' },
  { value: 'other', label: 'Autre matériel solaire' },
] as const;
const AGRICULTURE_TYPES = [
  { value: 'tractor', label: 'Tracteur' },
  { value: 'motor_pump', label: 'Motopompe' },
  { value: 'sprayer', label: 'Pulvérisateur' },
  { value: 'irrigation', label: 'Équipement d’irrigation' },
  { value: 'tillage', label: 'Matériel de travail du sol' },
  { value: 'input', label: 'Semence ou intrant agricole' },
  { value: 'other', label: 'Autre matériel agricole' },
] as const;
const PLUMBING_TYPES = [
  { value: 'pipe', label: 'Tube ou tuyau' },
  { value: 'fitting', label: 'Raccord' },
  { value: 'valve', label: 'Vanne ou robinet' },
  { value: 'sanitary', label: 'Équipement sanitaire' },
  { value: 'pump', label: 'Pompe ou surpresseur' },
  { value: 'other', label: 'Autre matériel de plomberie' },
] as const;
const ELECTRICITY_TYPES = [
  { value: 'cable', label: 'Câble ou conducteur' },
  { value: 'breaker', label: 'Disjoncteur' },
  { value: 'differential', label: 'Protection différentielle' },
  { value: 'luminaire', label: 'Luminaire ou lampe' },
  { value: 'switch_socket', label: 'Interrupteur ou prise' },
  { value: 'other', label: 'Autre matériel électrique' },
] as const;

const solarPanel = familyType('solar_product_type', ['panel']);
const solarBattery = familyType('solar_product_type', ['battery']);
const solarInverter = familyType('solar_product_type', ['inverter']);
const solarController = familyType('solar_product_type', ['controller']);
const solarPump = familyType('solar_product_type', ['pump']);
const solarKit = familyType('solar_product_type', ['kit']);
const solarFields: ProductAttributeField[] = [
  selectField('solar_product_type', 'Type de matériel', SOLAR_TYPES),
  textField(
    'solar_power',
    'Puissance nominale',
    'Ex. 550 Wc, 5 kW ou 750 W',
    familyType('solar_product_type', ['panel', 'inverter', 'controller', 'pump', 'kit']),
    familyType('solar_product_type', ['panel', 'inverter', 'pump', 'kit']),
  ),
  textField('solar_voc', 'Tension à circuit ouvert (Voc)', 'Ex. 49 V', solarPanel, solarPanel),
  textField('solar_vmp', 'Tension au point de puissance maximale (Vmp)', 'Ex. 40 V', solarPanel, solarPanel),
  textField('solar_isc', 'Courant de court-circuit (Isc)', 'Ex. 10,8 A', solarPanel, solarPanel),
  textField(
    'solar_imp',
    'Courant au point de puissance maximale (Imp)',
    'Ex. 10,2 A',
    solarPanel,
    solarPanel,
  ),
  {
    ...textField(
      'solar_technology',
      'Technologie ou chimie',
      'Sélectionnez une technologie',
      familyType('solar_product_type', ['panel', 'battery']),
      solarBattery,
    ),
    options: solarChemistries,
  },
  textField(
    'solar_voltage',
    'Tension nominale batterie',
    'Ex. 12 V, 24 V ou 51,2 V',
    familyType('solar_product_type', ['battery', 'inverter', 'controller', 'pump', 'kit']),
    familyType('solar_product_type', ['battery', 'controller']),
  ),
  textField('solar_capacity', 'Capacité nominale', 'Ex. 100 Ah', solarBattery, solarBattery),
  textField(
    'solar_energy',
    'Énergie nominale',
    'Ex. 5,12 kWh',
    familyType('solar_product_type', ['battery', 'kit']),
    solarBattery,
  ),
  textField(
    'solar_charge_current',
    'Courant de charge maximal',
    'Ex. 100 A',
    familyType('solar_product_type', ['battery', 'controller']),
    solarController,
  ),
  textField('solar_discharge_current', 'Courant de décharge maximal', 'Ex. 100 A', solarBattery),
  textField('solar_cycle_life', 'Durée de vie en cycles', 'Ex. 6 000 cycles à 80 % DoD', solarBattery),
  textField(
    'solar_output_voltage',
    'Tension de sortie AC',
    'Ex. 230 V ou 400 V',
    solarInverter,
    solarInverter,
  ),
  {
    ...textField(
      'solar_phases',
      'Nombre de phases',
      'Sélectionnez le type de réseau',
      solarInverter,
      solarInverter,
    ),
    options: phases,
  },
  textField(
    'solar_max_pv_voltage',
    'Tension PV maximale',
    'Ex. 150 V DC',
    familyType('solar_product_type', ['inverter', 'controller']),
    solarController,
  ),
  textField(
    'solar_mppt_count',
    'Nombre de régulateurs MPPT',
    'Ex. 2',
    familyType('solar_product_type', ['inverter', 'controller']),
  ),
  textField('solar_flow_rate', 'Débit maximal de la pompe', 'Ex. 8 m³/h', solarPump, solarPump),
  textField('solar_total_head', 'Hauteur manométrique totale', 'Ex. 40 m', solarPump, solarPump),
  textField(
    'solar_included_components',
    'Composants inclus dans le kit',
    'Ex. panneaux, batterie, onduleur, protections',
    solarKit,
    solarKit,
  ),
  textField(
    'solar_efficiency',
    'Rendement',
    'Ex. 98 %',
    familyType('solar_product_type', ['panel', 'inverter']),
  ),
  textField(
    'solar_ip_rating',
    'Indice de protection IP',
    'Ex. IP65',
    familyType('solar_product_type', ['panel', 'inverter', 'controller', 'pump']),
  ),
  textField(
    'solar_dimensions',
    'Dimensions',
    'Ex. 2 278 × 1 134 × 30 mm',
    familyType('solar_product_type', ['panel', 'battery', 'inverter', 'pump']),
  ),
  textField(
    'solar_weight',
    'Poids',
    'Ex. 27 kg',
    familyType('solar_product_type', ['panel', 'battery', 'inverter', 'pump']),
  ),
  textField(
    'solar_warranty',
    'Garantie fabricant',
    'Ex. 10 ans',
    familyType('solar_product_type', ['panel', 'battery', 'inverter', 'controller', 'pump']),
  ),
];

const agriTractor = familyType('agri_product_type', ['tractor']);
const agriSprayer = familyType('agri_product_type', ['sprayer']);
const agriInput = familyType('agri_product_type', ['input']);
const agricultureFields: ProductAttributeField[] = [
  selectField('agri_product_type', 'Type de matériel', AGRICULTURE_TYPES),
  {
    ...textField(
      'agri_input_type',
      'Famille d’intrant',
      'Sélectionnez une option',
      familyType('agri_product_type', ['input']),
      familyType('agri_product_type', ['input']),
    ),
    options: [
      { value: 'seed', label: 'Semence' },
      { value: 'fertilizer', label: 'Engrais' },
      { value: 'pesticide', label: 'Produit phytosanitaire' },
      { value: 'other', label: 'Autre intrant' },
    ],
  },
  textField(
    'agri_composition',
    'Variété, formule ou matière active',
    'Ex. NPK 15-15-15, maïs Obatampa, glyphosate 360 g/L',
    familyType('agri_product_type', ['input']),
    familyType('agri_product_type', ['input']),
  ),
  {
    ...textField(
      'agri_drive',
      'Transmission',
      'Sélectionnez une option',
      familyType('agri_product_type', ['tractor']),
      familyType('agri_product_type', ['tractor']),
    ),
    options: [
      { value: '2wd', label: '2 roues motrices' },
      { value: '4wd', label: '4 roues motrices' },
    ],
  },
  textField(
    'agri_port_diameter',
    'Diamètre aspiration / refoulement',
    'Ex. 80 mm / 80 mm',
    familyType('agri_product_type', ['motor_pump']),
    familyType('agri_product_type', ['motor_pump']),
  ),
  textField(
    'agri_power',
    'Puissance moteur',
    'Ex. 75 ch / 55 kW',
    familyType('agri_product_type', ['tractor', 'motor_pump', 'sprayer', 'tillage']),
    familyType('agri_product_type', ['tractor', 'motor_pump', 'tillage']),
  ),
  textField('agri_pto_power', 'Puissance à la prise de force (PDF)', 'Ex. 61 ch', agriTractor),
  textField(
    'agri_energy',
    'Énergie ou carburant',
    'Ex. diesel, essence, électrique',
    familyType('agri_product_type', ['tractor', 'motor_pump', 'sprayer', 'tillage']),
  ),
  textField(
    'agri_working_width',
    'Largeur de travail',
    'Ex. 3 m',
    familyType('agri_product_type', ['sprayer', 'tillage']),
    familyType('agri_product_type', ['tillage']),
  ),
  textField('agri_tank_capacity', 'Capacité de cuve ou réservoir', 'Ex. 600 L', agriSprayer, agriSprayer),
  textField(
    'agri_flow_rate',
    'Débit nominal',
    'Ex. 12 m³/h ou 40 L/min',
    familyType('agri_product_type', ['motor_pump', 'sprayer', 'irrigation']),
    familyType('agri_product_type', ['motor_pump', 'sprayer', 'irrigation']),
  ),
  textField(
    'agri_total_head',
    'Hauteur manométrique totale',
    'Ex. 45 m',
    familyType('agri_product_type', ['motor_pump']),
    familyType('agri_product_type', ['motor_pump']),
  ),
  textField(
    'agri_pressure',
    'Pression de fonctionnement',
    'Ex. 3 bar',
    familyType('agri_product_type', ['motor_pump', 'sprayer', 'irrigation']),
    familyType('agri_product_type', ['irrigation']),
  ),
  textField(
    'agri_working_capacity',
    'Capacité de travail',
    'Ex. 2 ha/h',
    familyType('agri_product_type', ['tractor', 'sprayer', 'tillage']),
  ),
  textField('agri_packaging', 'Conditionnement', 'Ex. sac de 25 kg, bidon de 5 L', agriInput, agriInput),
  textField('agri_fuel_consumption', 'Consommation de carburant', 'Ex. 8 L/h', agriTractor),
  textField(
    'agri_weight',
    'Poids',
    'Ex. 1 250 kg',
    familyType('agri_product_type', ['tractor', 'motor_pump', 'sprayer', 'tillage']),
  ),
  textField(
    'agri_dimensions',
    'Dimensions',
    'Ex. 3 200 × 1 800 × 2 100 mm',
    familyType('agri_product_type', ['tractor', 'motor_pump', 'sprayer', 'tillage']),
  ),
  textField(
    'agri_displacement',
    'Cylindrée',
    'Ex. 2 482 cm³',
    familyType('agri_product_type', ['tractor', 'motor_pump']),
  ),
  textField(
    'agri_gearbox',
    'Boîte de vitesses',
    'Ex. 8 avant / 2 arrière',
    familyType('agri_product_type', ['tractor']),
  ),
  textField(
    'agri_suction_head',
    'Hauteur d’aspiration maximale',
    'Ex. 8 m',
    familyType('agri_product_type', ['motor_pump']),
  ),
  textField(
    'agri_usage',
    'Cultures et dose d’emploi',
    'Ex. maïs, riz : 200 kg/ha',
    familyType('agri_product_type', ['input']),
  ),
  textField(
    'agri_approval',
    'N° d’homologation',
    'Numéro porté sur l’emballage',
    familyType('agri_product_type', ['input']),
  ),
  textField(
    'agri_model',
    'Modèle ou référence fabricant',
    'Ex. MF 375, WB30XT',
    familyType('agri_product_type', ['tractor', 'motor_pump', 'sprayer', 'irrigation', 'tillage', 'other']),
  ),
  textField(
    'agri_warranty',
    'Garantie',
    'Ex. 1 an ou 1 000 heures',
    familyType('agri_product_type', ['tractor', 'motor_pump', 'sprayer', 'irrigation', 'tillage', 'other']),
  ),
];

const plumbingPipe = familyType('plumbing_product_type', ['pipe']);
const plumbingPump = familyType('plumbing_product_type', ['pump']);
const plumbingMaterials = [
  { value: 'pvc_u', label: 'PVC-U' },
  { value: 'pehd', label: 'PEHD' },
  { value: 'ppr', label: 'PPR' },
  { value: 'pex', label: 'PEX' },
  { value: 'copper', label: 'Cuivre' },
  { value: 'steel', label: 'Acier' },
  { value: 'brass', label: 'Laiton' },
  { value: 'other', label: 'Autre' },
] as const;
const plumbingFields: ProductAttributeField[] = [
  selectField('plumbing_product_type', 'Type de matériel', PLUMBING_TYPES),
  {
    ...textField(
      'plumbing_fitting_kind',
      'Genre de raccord',
      'Sélectionnez une option',
      familyType('plumbing_product_type', ['fitting']),
      familyType('plumbing_product_type', ['fitting']),
    ),
    options: [
      { value: 'elbow', label: 'Coude' },
      { value: 'tee', label: 'Té' },
      { value: 'sleeve', label: 'Manchon' },
      { value: 'reducer', label: 'Réduction' },
      { value: 'cap', label: 'Bouchon' },
      { value: 'union', label: 'Union' },
      { value: 'other', label: 'Autre' },
    ],
  },
  {
    ...textField(
      'plumbing_valve_kind',
      'Genre de vanne ou robinet',
      'Sélectionnez une option',
      familyType('plumbing_product_type', ['valve']),
      familyType('plumbing_product_type', ['valve']),
    ),
    options: [
      { value: 'ball', label: 'Vanne à boisseau sphérique' },
      { value: 'gate', label: 'Vanne à opercule' },
      { value: 'check', label: 'Clapet anti-retour' },
      { value: 'tap', label: 'Robinet de puisage' },
      { value: 'mixer', label: 'Mitigeur ou mélangeur' },
      { value: 'other', label: 'Autre' },
    ],
  },
  {
    ...textField(
      'plumbing_sanitary_kind',
      'Genre d’équipement',
      'Sélectionnez une option',
      familyType('plumbing_product_type', ['sanitary']),
      familyType('plumbing_product_type', ['sanitary']),
    ),
    options: [
      { value: 'wc', label: 'WC' },
      { value: 'washbasin', label: 'Lavabo' },
      { value: 'sink', label: 'Évier' },
      { value: 'shower', label: 'Douche' },
      { value: 'bathtub', label: 'Baignoire' },
      { value: 'water_heater', label: 'Chauffe-eau' },
      { value: 'other', label: 'Autre' },
    ],
  },
  textField(
    'plumbing_power',
    'Puissance',
    'Ex. 750 W ou 1 CV',
    familyType('plumbing_product_type', ['pump']),
    familyType('plumbing_product_type', ['pump']),
  ),
  textField(
    'plumbing_voltage',
    'Alimentation électrique',
    'Ex. 230 V monophasé, 400 V triphasé',
    familyType('plumbing_product_type', ['pump']),
    familyType('plumbing_product_type', ['pump']),
  ),
  {
    ...textField(
      'plumbing_material',
      'Matériau',
      'Sélectionnez un matériau',
      familyType('plumbing_product_type', ['pipe', 'fitting', 'valve', 'sanitary']),
      familyType('plumbing_product_type', ['pipe', 'fitting', 'valve']),
    ),
    options: plumbingMaterials,
  },
  textField(
    'plumbing_diameter',
    'Diamètre nominal (DN)',
    'Ex. DN25 ou 25 mm',
    familyType('plumbing_product_type', ['pipe', 'fitting', 'valve', 'pump']),
    familyType('plumbing_product_type', ['pipe', 'fitting', 'valve']),
  ),
  textField('plumbing_length', 'Longueur ou format', 'Ex. barre de 6 m ou rouleau de 50 m', plumbingPipe),
  textField(
    'plumbing_pressure',
    'Pression nominale (PN)',
    'Ex. PN10 ou 10 bar',
    familyType('plumbing_product_type', ['pipe', 'valve', 'pump']),
    familyType('plumbing_product_type', ['pipe', 'valve']),
  ),
  textField('plumbing_temperature', 'Température maximale de service', 'Ex. 70 °C', plumbingPipe),
  textField(
    'plumbing_connection',
    'Type de raccordement',
    'Ex. fileté 1/2 pouce, à sertir, à coller',
    familyType('plumbing_product_type', ['fitting', 'valve', 'sanitary']),
    familyType('plumbing_product_type', ['fitting', 'valve']),
  ),
  textField(
    'plumbing_use',
    'Usage prévu',
    'Ex. eau potable, évacuation, irrigation',
    familyType('plumbing_product_type', ['pipe', 'sanitary']),
  ),
  textField(
    'plumbing_flow_rate',
    'Débit nominal',
    'Ex. 8 m³/h',
    familyType('plumbing_product_type', ['pump', 'sanitary']),
    plumbingPump,
  ),
  textField('plumbing_total_head', 'Hauteur manométrique', 'Ex. 40 m', plumbingPump, plumbingPump),
  textField(
    'plumbing_thickness',
    'Épaisseur ou série (SDR)',
    'Ex. 3 mm ou SDR 11',
    familyType('plumbing_product_type', ['pipe']),
  ),
  textField(
    'plumbing_dimensions',
    'Dimensions',
    'Ex. 60 × 45 cm',
    familyType('plumbing_product_type', ['sanitary']),
  ),
  textField(
    'plumbing_color',
    'Couleur ou finition',
    'Ex. blanc, chromé',
    familyType('plumbing_product_type', ['sanitary', 'valve']),
  ),
  textField(
    'plumbing_standard',
    'Norme ou certification',
    'Ex. NF EN 12201, ISO 1452',
    familyType('plumbing_product_type', ['pipe', 'fitting', 'valve', 'sanitary', 'other']),
  ),
  textField(
    'plumbing_model',
    'Modèle ou référence fabricant',
    'Référence du fabricant',
    familyType('plumbing_product_type', ['valve', 'sanitary', 'pump', 'other']),
  ),
  textField(
    'plumbing_warranty',
    'Garantie',
    'Ex. 2 ans',
    familyType('plumbing_product_type', ['valve', 'sanitary', 'pump']),
  ),
];

const electricityCable = familyType('electricity_product_type', ['cable']);
const electricityBreaker = familyType('electricity_product_type', ['breaker']);
const electricityDifferential = familyType('electricity_product_type', ['differential']);
const electricityLuminaire = familyType('electricity_product_type', ['luminaire']);
const conductorMaterials = [
  { value: 'copper', label: 'Cuivre' },
  { value: 'aluminium', label: 'Aluminium' },
] as const;
const electricityFields: ProductAttributeField[] = [
  selectField('electricity_product_type', 'Type de matériel', ELECTRICITY_TYPES),
  textField(
    'electricity_cable_type',
    'Désignation du câble',
    'Ex. U-1000 R2V, H07V-U, H07RN-F',
    familyType('electricity_product_type', ['cable']),
    familyType('electricity_product_type', ['cable']),
  ),
  {
    ...textField(
      'electricity_differential_type',
      'Type de différentiel',
      'Sélectionnez une option',
      familyType('electricity_product_type', ['differential']),
      familyType('electricity_product_type', ['differential']),
    ),
    options: [
      { value: 'ac', label: 'Type AC' },
      { value: 'a', label: 'Type A' },
      { value: 'f', label: 'Type F' },
      { value: 'b', label: 'Type B' },
    ],
  },
  {
    ...textField(
      'electricity_mounting',
      'Pose',
      'Sélectionnez une option',
      familyType('electricity_product_type', ['switch_socket']),
      familyType('electricity_product_type', ['switch_socket']),
    ),
    options: [
      { value: 'flush', label: 'Encastré' },
      { value: 'surface', label: 'En saillie' },
    ],
  },
  {
    ...textField(
      'electricity_cap',
      'Culot',
      'Sélectionnez une option',
      familyType('electricity_product_type', ['luminaire']),
    ),
    options: [
      { value: 'e27', label: 'E27' },
      { value: 'e14', label: 'E14' },
      { value: 'gu10', label: 'GU10' },
      { value: 'b22', label: 'B22' },
      { value: 'g13', label: 'G13 (tube)' },
      { value: 'integrated', label: 'LED intégrée' },
      { value: 'other', label: 'Autre' },
    ],
  },
  textField(
    'electricity_voltage',
    'Tension assignée',
    'Ex. 230 V AC ou 400 V AC',
    familyType('electricity_product_type', [
      'cable',
      'breaker',
      'differential',
      'luminaire',
      'switch_socket',
    ]),
    familyType('electricity_product_type', [
      'cable',
      'breaker',
      'differential',
      'luminaire',
      'switch_socket',
    ]),
  ),
  textField(
    'electricity_current',
    'Courant assigné',
    'Ex. 16 A',
    familyType('electricity_product_type', ['breaker', 'differential', 'switch_socket']),
    familyType('electricity_product_type', ['breaker', 'differential', 'switch_socket']),
  ),
  textField(
    'electricity_poles',
    'Nombre de pôles',
    'Ex. 1P+N, 2P, 3P ou 4P',
    familyType('electricity_product_type', ['breaker', 'differential', 'switch_socket']),
    familyType('electricity_product_type', ['breaker', 'differential']),
  ),
  {
    ...textField(
      'electricity_phases',
      'Nombre de phases',
      'Sélectionnez le réseau',
      familyType('electricity_product_type', ['breaker', 'luminaire']),
    ),
    options: phases,
  },
  textField(
    'electricity_breaking_capacity',
    'Pouvoir de coupure',
    'Ex. 6 kA ou 10 kA',
    electricityBreaker,
    electricityBreaker,
  ),
  textField(
    'electricity_trip_curve',
    'Courbe de déclenchement',
    'Ex. B, C ou D',
    electricityBreaker,
    electricityBreaker,
  ),
  textField(
    'electricity_sensitivity',
    'Sensibilité différentielle',
    'Ex. 30 mA',
    electricityDifferential,
    electricityDifferential,
  ),
  {
    ...textField(
      'electricity_conductor_material',
      'Matériau du conducteur',
      'Sélectionnez le matériau',
      electricityCable,
      electricityCable,
    ),
    options: conductorMaterials,
  },
  textField(
    'electricity_section',
    'Section du conducteur',
    'Ex. 2,5 mm²',
    electricityCable,
    electricityCable,
  ),
  textField('electricity_conductors', 'Nombre de conducteurs', 'Ex. 3G2,5 mm²', electricityCable),
  textField('electricity_length', 'Longueur du câble', 'Ex. couronne de 100 m', electricityCable),
  textField(
    'electricity_power',
    'Puissance électrique',
    'Ex. 18 W',
    electricityLuminaire,
    electricityLuminaire,
  ),
  textField('electricity_luminous_flux', 'Flux lumineux', 'Ex. 1 800 lm', electricityLuminaire),
  textField('electricity_color_temperature', 'Température de couleur', 'Ex. 4 000 K', electricityLuminaire),
  textField(
    'electricity_ip_rating',
    'Indice de protection IP',
    'Ex. IP65',
    familyType('electricity_product_type', ['cable', 'luminaire', 'switch_socket']),
  ),
  textField(
    'electricity_frequency',
    'Fréquence',
    'Ex. 50 Hz',
    familyType('electricity_product_type', ['breaker', 'differential', 'luminaire', 'switch_socket']),
  ),
  textField(
    'electricity_modules',
    'Largeur en modules',
    'Ex. 2 modules',
    familyType('electricity_product_type', ['breaker', 'differential']),
  ),
  textField(
    'electricity_ik',
    'Résistance aux chocs (IK)',
    'Ex. IK08',
    familyType('electricity_product_type', ['luminaire']),
  ),
  textField(
    'electricity_color',
    'Couleur ou finition',
    'Ex. blanc, gris anthracite',
    familyType('electricity_product_type', ['cable', 'switch_socket']),
  ),
  textField(
    'electricity_standard',
    'Norme ou certification',
    'Ex. IEC 60898, NF C 32-321',
    familyType('electricity_product_type', [
      'cable',
      'breaker',
      'differential',
      'luminaire',
      'switch_socket',
      'other',
    ]),
  ),
  textField(
    'electricity_model',
    'Modèle ou référence fabricant',
    'Référence du fabricant',
    familyType('electricity_product_type', [
      'breaker',
      'differential',
      'luminaire',
      'switch_socket',
      'other',
    ]),
  ),
  textField(
    'electricity_warranty',
    'Garantie',
    'Ex. 2 ans',
    familyType('electricity_product_type', ['breaker', 'differential', 'luminaire']),
  ),
];

export const PRODUCT_FAMILIES: Record<ProductFamilyKey, ProductFamilyPresentation> = {
  all: {
    key: 'all',
    title: 'Catalogue produits',
    description: 'Retrouvez toutes les références, leurs tarifs et leurs affectations magasin.',
    addActionLabel: 'Nouveau produit',
    createFormTitle: 'Créer un produit',
    technicalSectionTitle: 'Caractéristiques du produit',
    technicalSectionDescription: 'Ajoutez les informations techniques utiles à cette référence.',
    catalogueTitle: 'Catalogue complet',
    catalogueDescription: 'Recherchez une référence ou affinez la liste avec les filtres.',
    rootCategoryCode: null,
    familyFilter: null,
    attributes: [],
  },
  solar: {
    key: 'solar',
    title: 'Matériel solaire',
    description: 'Gérez les panneaux, batteries, onduleurs, pompes et équipements solaires.',
    addActionLabel: 'Ajouter un matériel solaire',
    createFormTitle: 'Ajouter un matériel solaire',
    technicalSectionTitle: 'Caractéristiques solaires',
    technicalSectionDescription: 'Renseignez les données de puissance, tension, capacité et technologie.',
    catalogueTitle: 'Catalogue solaire',
    catalogueDescription: 'Références solaires, tarifs, disponibilité et affectations magasin.',
    rootCategoryCode: 'DSOLAR-FAMILY-SOLAR',
    familyFilter: 'solar',
    attributes: solarFields,
  },
  agricultural: {
    key: 'agricultural',
    title: 'Matériel agricole',
    description: 'Centralisez les équipements et fournitures destinés à l’activité agricole.',
    addActionLabel: 'Ajouter un matériel agricole',
    createFormTitle: 'Ajouter un matériel agricole',
    technicalSectionTitle: 'Caractéristiques agricoles',
    technicalSectionDescription: 'Précisez le type d’équipement, sa puissance et son usage agricole.',
    catalogueTitle: 'Catalogue agricole',
    catalogueDescription: 'Références agricoles, tarifs, disponibilité et affectations magasin.',
    rootCategoryCode: 'DSOLAR-FAMILY-AGRICULTURE',
    familyFilter: 'agricultural',
    attributes: agricultureFields,
  },
  plumbing: {
    key: 'plumbing',
    title: 'Matériel de plomberie',
    description: 'Gérez les équipements, raccords et fournitures de plomberie.',
    addActionLabel: 'Ajouter un matériel de plomberie',
    createFormTitle: 'Ajouter un matériel de plomberie',
    technicalSectionTitle: 'Caractéristiques de plomberie',
    technicalSectionDescription: 'Précisez le matériau, le diamètre, le format et la pression nominale.',
    catalogueTitle: 'Catalogue plomberie',
    catalogueDescription: 'Références plomberie, tarifs, disponibilité et affectations magasin.',
    rootCategoryCode: 'DSOLAR-FAMILY-PLUMBING',
    familyFilter: 'plumbing',
    attributes: plumbingFields,
  },
  electricity: {
    key: 'electricity',
    title: 'Matériel électrique',
    description: 'Gérez les équipements et fournitures électriques de votre catalogue.',
    addActionLabel: 'Ajouter un matériel électrique',
    createFormTitle: 'Ajouter un matériel électrique',
    technicalSectionTitle: 'Caractéristiques électriques',
    technicalSectionDescription: 'Renseignez le type d’équipement, la tension, le courant et les phases.',
    catalogueTitle: 'Catalogue électricité',
    catalogueDescription: 'Références électriques, tarifs, disponibilité et affectations magasin.',
    rootCategoryCode: 'DSOLAR-FAMILY-ELECTRICITY',
    familyFilter: 'electricity',
    attributes: electricityFields,
  },
};

export const PRODUCT_ATTRIBUTE_VALUE_LABELS: Partial<Record<ProductAttributeKey, Record<string, string>>> =
  Object.fromEntries(
    Object.values(PRODUCT_FAMILIES)
      .flatMap(({ attributes }) => attributes)
      .flatMap(({ key, options }) =>
        options ? [[key, Object.fromEntries(options.map(({ value, label }) => [value, label]))]] : [],
      ),
  );

const unit = (value: string, label: string) => ({ value, label });
const SOLAR_UNITS = [
  unit('PIECE', 'Pièce'),
  unit('PANNEAU', 'Panneau'),
  unit('KIT', 'Kit'),
  unit('LOT', 'Lot'),
  unit('PAIRE', 'Paire'),
  unit('CARTON', 'Carton'),
  unit('METRE', 'Mètre'),
  unit('ROULEAU', 'Rouleau'),
];
const FAMILY_UNITS: Record<Exclude<MaterialFamily, 'solar'>, { value: string; label: string }[]> = {
  agricultural: [
    unit('PIECE', 'Pièce'),
    unit('KIT', 'Kit'),
    unit('LOT', 'Lot'),
    unit('SAC', 'Sac'),
    unit('KG', 'Kilogramme'),
    unit('LITRE', 'Litre'),
    unit('BIDON', 'Bidon'),
    unit('CARTON', 'Carton'),
    unit('METRE', 'Mètre'),
    unit('ROULEAU', 'Rouleau'),
  ],
  plumbing: [
    unit('PIECE', 'Pièce'),
    unit('BARRE', 'Barre'),
    unit('METRE', 'Mètre'),
    unit('ROULEAU', 'Rouleau'),
    unit('KIT', 'Kit'),
    unit('LOT', 'Lot'),
    unit('CARTON', 'Carton'),
  ],
  electricity: [
    unit('PIECE', 'Pièce'),
    unit('METRE', 'Mètre'),
    unit('ROULEAU', 'Rouleau'),
    unit('PAIRE', 'Paire'),
    unit('LOT', 'Lot'),
    unit('CARTON', 'Carton'),
  ],
};
export const unitsFor = (family: ProductFamilyKey | null) =>
  !family || family === 'all' || family === 'solar' ? SOLAR_UNITS : FAMILY_UNITS[family];

const USUAL_UNITS: Partial<Record<MaterialFamily, Record<string, string>>> = {
  solar: { panel: 'PANNEAU', kit: 'KIT' },
  agricultural: { input: 'SAC' },
  plumbing: { pipe: 'BARRE' },
  electricity: { cable: 'METRE' },
};
export const defaultUnitFor = (family: MaterialFamily, type: string): string =>
  USUAL_UNITS[family]?.[type] ?? 'PIECE';

const UNIT_WORDS: Record<string, string> = {
  PIECE: 'pièce',
  PANNEAU: 'panneau',
  KIT: 'kit',
  LOT: 'lot',
  PAIRE: 'paire',
  CARTON: 'carton',
  METRE: 'mètre',
  ROULEAU: 'rouleau',
  BARRE: 'barre',
  SAC: 'sac',
  KG: 'kilogramme',
  LITRE: 'litre',
  BIDON: 'bidon',
};
export const priceLabels = (value: string) => {
  const word = UNIT_WORDS[value] ?? value.toLowerCase();
  return { sale: `Prix de vente HT par ${word} (FCFA)`, purchase: `Prix d’achat par ${word} (FCFA)` };
};

const NAME_EXAMPLES: Record<MaterialFamily, Record<string, string>> = {
  solar: {
    panel: 'Ex. Panneau solaire monocristallin 550 Wc',
    battery: 'Ex. Batterie solaire LiFePO4 5,12 kWh',
    inverter: 'Ex. Onduleur hybride monophasé 5 kW',
    controller: 'Ex. Régulateur de charge MPPT 60 A',
    pump: 'Ex. Pompe solaire immergée 1 500 W',
    kit: 'Ex. Kit solaire résidentiel 3 kWc',
    other: 'Ex. Support de panneaux pour toiture',
  },
  agricultural: {
    tractor: 'Ex. Tracteur 75 ch 4 roues motrices',
    motor_pump: 'Ex. Motopompe essence 3 pouces',
    sprayer: 'Ex. Pulvérisateur à dos 16 L',
    irrigation: 'Ex. Kit goutte-à-goutte 1 hectare',
    tillage: 'Ex. Charrue à 3 disques',
    input: 'Ex. Engrais NPK 15-15-15, sac de 50 kg',
    other: 'Ex. Brouette agricole renforcée',
  },
  plumbing: {
    pipe: 'Ex. Tube PVC pression DN63 PN10, barre de 6 m',
    fitting: 'Ex. Coude PVC 90° DN63 à coller',
    valve: 'Ex. Vanne à boisseau sphérique laiton 1 pouce',
    sanitary: 'Ex. Lavabo sur colonne blanc 60 cm',
    pump: 'Ex. Surpresseur 1 CV avec réservoir 24 L',
    other: 'Ex. Ruban d’étanchéité PTFE',
  },
  electricity: {
    cable: 'Ex. Câble U-1000 R2V 3G2,5 mm²',
    breaker: 'Ex. Disjoncteur bipolaire C16 6 kA',
    differential: 'Ex. Interrupteur différentiel 40 A 30 mA type A',
    luminaire: 'Ex. Projecteur LED 50 W IP65',
    switch_socket: 'Ex. Prise 2P+T 16 A encastrée',
    other: 'Ex. Coffret électrique 1 rangée',
  },
};
export const nameExample = (family: MaterialFamily | null, type: string): string =>
  (family && NAME_EXAMPLES[family][type]) || '';

// Une centrale déjà marquée reste modifiable tant que sa section est inconnue.
export const allowsSolarPlant = (family: ProductFamilyKey | null, alreadySolarPlant: boolean) =>
  family === 'solar' || ((family === null || family === 'all') && alreadySolarPlant);

export const vatNotice = (family: ProductFamilyKey | null) =>
  !family || family === 'all' || family === 'solar'
    ? 'TVA automatique : 0 % pour batteries, panneaux, régulateurs et supports, 18 % pour le reste.'
    : 'TVA automatique : 18 %.';

const materialFamilies = ['solar', 'agricultural', 'plumbing', 'electricity'] as const;

export function productFamilyOf(
  categories: readonly Reference[],
  categoryId: string | null | undefined,
  attributes: ProductAttributes,
): MaterialFamily | null {
  const visited = new Set<string>();
  let category = categories.find(({ id }) => id === categoryId);
  while (category && !visited.has(category.id)) {
    visited.add(category.id);
    const code = category.code;
    const family = materialFamilies.find((key) => PRODUCT_FAMILIES[key].rootCategoryCode === code);
    if (family) return family;
    const parentId = category.parentId;
    category = categories.find(({ id }) => id === parentId);
  }
  return (
    materialFamilies.find((key) =>
      PRODUCT_FAMILIES[key].attributes.some(
        (field) => field.key.endsWith('_product_type') && attributes[field.key],
      ),
    ) ?? null
  );
}
