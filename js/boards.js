/**
 * ============================================
 * TIPUS DE MAGNITUD I PERFILS DE PLACA
 * ============================================
 *
 * Aquesta és la capa de COMPATIBILITAT entre plaques: el dashboard no sap
 * res de micro:bit ni d'ESP32, només de "camps" amb un tipus (temperature,
 * wind…). Un perfil de placa diu quin tipus té cada field de ThingSpeak i
 * quina escala cal aplicar.
 *
 * Per afegir una placa nova (p. ex. Arduino, Raspberry Pi Pico W), afegeix
 * un perfil a PROFILES i, si cal, a apps-script/Code.gs (mateix identificador).
 */

const FIELD_TYPES = {
    temperature: { name: 'Temperatura', unit: '°C',    icon: '🌡️', color: '#DC2626', decimals: 1 },
    humidity:    { name: 'Humitat',     unit: '%',     icon: '💧', color: '#3B82F6', decimals: 0 },
    light:       { name: 'Lluminositat', unit: '%',    icon: '☀️', color: '#D97706', decimals: 0 },
    pressure:    { name: 'Pressió',     unit: 'hPa',   icon: '📊', color: '#DB2777', decimals: 0 },
    altitude:    { name: 'Altitud',     unit: 'm',     icon: '⛰️', color: '#8D6E63', decimals: 0 },
    wind:        { name: 'Vent',        unit: 'km/h',  icon: '💨', color: '#6366F1', decimals: 1 },
    rain:        { name: 'Pluja',       unit: 'mm',    icon: '🌧️', color: '#0369A1', decimals: 1 },
    uv:          { name: 'Índex UV',    unit: '',      icon: '🌞', color: '#7C3AED', decimals: 1 },
    dust:        { name: 'Pols',        unit: 'µg/m³', icon: '🫧', color: '#78716C', decimals: 0 },
    battery:     { name: 'Bateria',     unit: 'V',     icon: '🔋', color: '#4D7C0F', decimals: 2 },
    signal:      { name: 'Senyal Wi-Fi', unit: 'dBm',  icon: '📶', color: '#475569', decimals: 0 },
    generic:     { name: 'Valor',       unit: '',      icon: '📈', color: '#44403C', decimals: 1 },
};

const STANDARD_FIELDS = {
    field1: { type: 'temperature' },
    field2: { type: 'humidity' },
    field3: { type: 'light' },       // sempre en % (0-100)
    field4: { type: 'pressure' },
    field5: { type: 'altitude' },    // en metres
    field6: { type: 'wind' },        // sempre en km/h
};

const PROFILES = {
    'estandard': {
        label: 'Estàndard (micro:bit, ESP32…)',
        description: 'Mateix mapa per a totes les plaques, 6 camps de ThingSpeak: temperatura, humitat, llum (%), pressió, altitud (m) i vent (km/h). Els camps que no facis servir es deixen buits.',
        fields: STANDARD_FIELDS,
    },
    // Identificadors antics: es mantenen perquè les estacions ja registrades continuïn funcionant.
    'microbit-iot': { label: 'micro:bit (antic, = Estàndard)', hidden: true, description: '', fields: STANDARD_FIELDS },
    'esp32':        { label: 'ESP32 (antic, = Estàndard)',     hidden: true, description: '', fields: STANDARD_FIELDS },
    'personalitzat': {
        label: 'Personalitzada (es detecta pels noms dels camps)',
        description: 'Posa nom als camps de ThingSpeak (p. ex. "Temperatura", "Humitat") i es detectaran sols.',
        fields: null,
    },
};

/**
 * Endevina el tipus d'un camp pel nom que li ha posat l'usuari a ThingSpeak.
 * (Mateixes regles que apps-script/Code.gs → detectType_)
 */
function detectFieldType(name) {
    const n = String(name || '').toLowerCase()
        .normalize('NFD').replace(/[̀-ͯ]/g, '');
    const rules = [
        ['temperature', /\btemp(\b|erat)|celsius|degree/],
        ['humidity',    /humit|humid|humedad/],
        ['pressure',    /pressi|presion|pressure|hpa|baro/],
        ['altitude',    /altitud|altitude|altura|elevaci/],
        ['wind',        /vent\b|vento|viento|wind|anemo/],
        ['rain',        /pluj|pluv|lluvia|rain|precip/],
        ['uv',          /\buv\b|ultraviol/],
        ['battery',     /bateri|battery|volt/],
        ['light',       /llum|lumin|light|lux|solar|irradi/],
        ['dust',        /pols|polvo|dust|pm ?2|pm ?10|particul/],
        ['signal',      /senyal|signal|rssi|wifi|wi-fi/],
    ];
    for (const [type, re] of rules) if (re.test(n)) return type;
    return 'generic';
}

/** Converteix {type, name?, unit?, scale?} o 'type' en una definició completa de camp */
function expandField(spec) {
    const s = typeof spec === 'string' ? { type: spec } : { ...spec };
    const base = FIELD_TYPES[s.type] || FIELD_TYPES.generic;
    return {
        ...base,
        ...s,
        type: FIELD_TYPES[s.type] ? s.type : 'generic',
        scale: typeof s.scale === 'number' ? s.scale : 1,
    };
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { FIELD_TYPES, PROFILES, detectFieldType, expandField };
}
