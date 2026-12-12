// Voces según el género del personaje y entonación expresiva (misma lógica que la app de Mac).

import { speakable, normalize, words } from './matcher.js';

const fold = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase();

const FEMALE_WORDS = new Set([
  'DONA', 'SENORA', 'SRA', 'SENORITA', 'SRTA', 'LA', 'LAS', 'MADRE', 'MAMA', 'REINA', 'PRINCESA',
  'CRIADA', 'NINA', 'MUJER', 'HIJA', 'ABUELA', 'TIA', 'HERMANA', 'ESPOSA', 'NOVIA', 'AMIGA',
  'VIEJA', 'MUCHACHA', 'CHICA', 'DUQUESA', 'CONDESA', 'MARQUESA', 'SOR', 'MONJA', 'ENFERMERA',
  'DOCTORA', 'VECINA', 'NODRIZA', 'BRUJA', 'MRS', 'MISS', 'MS', 'MADAME', 'LADY', 'SUEGRA',
  'PROFESORA', 'MAESTRA', 'CAMARERA', 'SIRVIENTA', 'DAMA',
]);
const MALE_WORDS = new Set([
  'DON', 'SENOR', 'SR', 'EL', 'LOS', 'PADRE', 'PAPA', 'REY', 'PRINCIPE', 'CRIADO', 'NINO', 'HOMBRE',
  'HIJO', 'ABUELO', 'TIO', 'HERMANO', 'ESPOSO', 'NOVIO', 'AMIGO', 'VIEJO', 'MUCHACHO', 'CHICO',
  'DUQUE', 'CONDE', 'MARQUES', 'FRAY', 'CURA', 'SACERDOTE', 'DOCTOR', 'VECINO', 'CAPITAN',
  'SOLDADO', 'MAYORDOMO', 'CABALLERO', 'LORD', 'SIR', 'MR', 'MISTER', 'SUEGRO', 'PROFESOR',
  'MAESTRO', 'CAMARERO', 'SIRVIENTE', 'CORONEL', 'GENERAL', 'SARGENTO', 'TENIENTE', 'COMISARIO',
  'INSPECTOR', 'JUEZ', 'ALCALDE', 'OBISPO',
]);
const GROUP_WORDS = new Set([
  'TODOS', 'TODAS', 'AMBOS', 'AMBAS', 'CORO', 'VOCES', 'VARIOS', 'VARIAS', 'GRUPO', 'NARRADOR', 'NARRADORA', 'VOZ',
]);
const FEMALE_NAMES = new Set([
  'CARMEN', 'RAQUEL', 'ISABEL', 'PILAR', 'ROCIO', 'MERCEDES', 'DOLORES', 'CONSUELO', 'SOLEDAD',
  'BEATRIZ', 'INES', 'LUZ', 'RUTH', 'ESTHER', 'ABIGAIL', 'NIEVES', 'ROSARIO', 'BELEN', 'MARIBEL',
  'MARISOL', 'LOURDES', 'MONTSERRAT', 'SOL', 'NOEMI', 'LEONOR', 'INGRID', 'MIRIAM', 'EDITH',
  'IVONNE', 'KAREN', 'ELIZABETH', 'MARGOT', 'JUDITH', 'JAZMIN', 'IRIS', 'FLOR', 'PAZ', 'CELESTE',
  'ARACELI', 'NOELIA', 'ABRIL', 'MARGARET', 'ROSE', 'ALICE', 'JANE', 'KATE', 'CHARLOTTE',
  'ESTELLE', 'BLANCHE', 'NORA', 'MABEL', 'ANABEL', 'MAITE', 'AINHOA', 'SHARON', 'SUSAN', 'MARY',
  'LILY', 'EMILY',
]);
const MALE_ENDING_A = new Set([
  'BAUTISTA', 'JOSHUA', 'LUCA', 'NICOLA', 'ATILA', 'JEREMIA', 'ISAIAS', 'SANTA', 'POETA', 'PROFETA',
]);

export function guessGender(name) {
  const parts = fold(name).split(/[^A-Z]+/).filter(Boolean);
  if (!parts.length) return null;
  if (parts.some((w) => GROUP_WORDS.has(w))) return null;
  for (const w of parts) {
    if (FEMALE_WORDS.has(w)) return 'mujer';
    if (MALE_WORDS.has(w)) return 'hombre';
  }
  const given = parts.find((w) => !FEMALE_WORDS.has(w) && !MALE_WORDS.has(w)) || parts[0];
  if (FEMALE_NAMES.has(given)) return 'mujer';
  if (MALE_ENDING_A.has(given)) return 'hombre';
  if (given.endsWith('A')) return 'mujer';
  if (given.length >= 2) return 'hombre';
  return null;
}

// Voces que trae cada sistema: Apple (iPhone, Mac), Microsoft (Windows, Edge), Google (Android, Chrome).
const FEMALE_VOICES = [
  'MONICA', 'PAULINA', 'MARISOL', 'SOLEDAD', 'FRANCISCA', 'ANGELICA', 'ISABELA', 'ISABEL', 'LUCIA',
  'ESPERANZA', 'XIMENA', 'CARMEN', 'ELVIRA', 'CONCHITA', 'PENELOPE', 'MIA', 'ESTELLA', 'FLO', 'SANDY',
  'SHELLEY', 'GRANDMA', 'LAURA', 'HELENA', 'SABINA', 'DALIA', 'ELENA', 'SARA', 'VALERIA', 'CAMILA',
  'CATALINA', 'TERESA', 'IRENE', 'TRIANA', 'ESTRELLA', 'LARISSA', 'RENATA', 'BEATRIZ', 'CANDELA',
  'NURIA', 'ABRIL', 'VERA', 'LIBERTAD', 'BELKYS', 'KARLA', 'SOFIA', 'YOLANDA', 'MARTINA', 'EMILIA',
  'FEMALE', 'MUJER', 'FEMENINA',
];
const MALE_VOICES = [
  'JORGE', 'JUAN', 'DIEGO', 'CARLOS', 'ENRIQUE', 'PABLO', 'ANDRES', 'MIGUEL', 'EDDY', 'REED', 'ROCKO',
  'GRANDPA', 'ALVARO', 'JAVIER', 'SERGIO', 'RAUL', 'ARNAU', 'DARIO', 'ELIAS', 'GERARDO', 'LIBERTO',
  'LUCIANO', 'TOMAS', 'GONZALO', 'ALONSO', 'EMILIO', 'MATEO', 'NICOLAS', 'ROBERTO', 'SAUL', 'TEO',
  'FEDERICO', 'MARIO', 'ALEJANDRO', 'MALE', 'HOMBRE', 'MASCULINA',
];

export function voiceGender(voice) {
  const tokens = fold(voice.name).split(/[^A-Z]+/).filter(Boolean);
  if (tokens.some((t) => FEMALE_VOICES.includes(t))) return 'mujer';
  if (tokens.some((t) => MALE_VOICES.includes(t))) return 'hombre';
  return null;
}

export function spanishVoices() {
  if (!('speechSynthesis' in window)) return [];
  return speechSynthesis.getVoices()
    .filter((v) => /^es([-_]|$)/i.test(v.lang))
    .sort((a, b) => {
      const qa = voiceQuality(a);
      const qb = voiceQuality(b);
      if (qa !== qb) return qb - qa;
      return a.name.localeCompare(b.name);
    });
}

/** Prefiere voces "naturales", "mejoradas" o "premium" cuando el sistema las ofrece. */
function voiceQuality(v) {
  const n = v.name.toLowerCase();
  if (/natural|neural|premium|online/.test(n)) return 3;
  if (/enhanced|mejorad/.test(n)) return 2;
  if (v.localService === false) return 1;
  return 0;
}

export function voiceLabel(v) {
  let region = v.lang;
  try {
    region = new Intl.DisplayNames(['es'], { type: 'language' }).of(v.lang.replace('_', '-')) || v.lang;
  } catch (e) { /* navegadores antiguos */ }
  const g = voiceGender(v);
  return v.name + ' — ' + region + (g ? (g === 'mujer' ? ' · femenina' : ' · masculina') : '');
}

function stableHash(s) {
  let h = 5381;
  for (const ch of s) h = ((h * 33) + ch.codePointAt(0)) & 0x7fffffff;
  return h;
}

function sameLang(v, locale) {
  return v.lang.replace('_', '-').toLowerCase() === locale.toLowerCase();
}

function defaultVoice(settings, voices) {
  if (settings.defaultVoice) {
    const v = voices.find((x) => x.voiceURI === settings.defaultVoice);
    if (v) return v;
  }
  const local = voices.filter((v) => sameLang(v, settings.locale));
  return (local[0] || voices[0]) || null;
}

/** Elige la voz de un personaje y un pequeño ajuste de tono propio. */
export function regionalVoices(voices, accent) {
  const region = v => v.lang.replace('_', '-').toLowerCase();
  if (accent === 'es') return voices.filter(v => region(v) === 'es-es');
  if (accent === 'latam') return voices.filter(v => /^es-(?!es$)[a-z]{2,3}$|^es-419$/.test(region(v)));
  return voices;
}

export function cast(character, settings) {
  const all = spanishVoices();
  const regional = regionalVoices(all, character?.accent);
  const voices = regional.length ? regional : all;
  if (character?.accent && regional.length) settings = {...settings, defaultVoice: '', locale: character.accent === 'es' ? 'es-ES' : 'es-419'};
  const fallback = defaultVoice(settings, voices);
  if (!character) return { voice: fallback, pitch: 1 };
  const hash = stableHash(character.name);
  const variation = 0.95 + (hash % 11) / 100;
  if (character.voice) {
    const chosen = voices.find((v) => v.voiceURI === character.voice);
    if (chosen) return { voice: chosen, pitch: 1 };
  }
  const gender = character.gender && character.gender !== 'otro'
    ? character.gender
    : (character.gender === 'otro' ? null : guessGender(character.name));
  if (!gender) return { voice: fallback, pitch: variation };
  const matching = voices.filter((v) => voiceGender(v) === gender);
  if (!matching.length) {
    // No hay voces de ese género: se imita con el tono.
    return { voice: fallback, pitch: gender === 'mujer' ? 1.25 : 0.78 };
  }
  const region = matching.filter((v) => sameLang(v, settings.locale));
  const pool = region.length ? region : matching;
  const best = Math.max(...pool.map(voiceQuality));
  const top = pool.filter((v) => voiceQuality(v) === best);
  return { voice: top[hash % top.length], pitch: variation };
}

// --- Tono de lectura ---

export const TONES = {
  neutral: { label: 'Neutral', rate: 1, pitch: 1, volume: 1, pauseFactor: 1, wave: 0.03, commas: false },
  alegre: { label: 'Alegre', rate: 1.2, pitch: 1.38, volume: 1, pauseFactor: 0.7, wave: 0.12, commas: false },
  tierno: { label: 'Tierno', rate: 0.8, pitch: 1.22, volume: 0.7, pauseFactor: 1.4, wave: 0.06, commas: true },
  triste: { label: 'Triste', rate: 0.68, pitch: 0.72, volume: 0.62, pauseFactor: 2.2, wave: 0.03, commas: true },
  enojado: { label: 'Enojado', rate: 1.22, pitch: 0.78, volume: 1, pauseFactor: 0.35, wave: 0.03, commas: false },
  grito: { label: 'Gritando', rate: 1.28, pitch: 1.55, volume: 1, pauseFactor: 0.3, wave: 0.06, commas: false },
  susurro: { label: 'Susurrando', rate: 0.76, pitch: 0.82, volume: 0.28, pauseFactor: 1.6, wave: 0.03, commas: true },
  nervioso: { label: 'Nervioso', rate: 1.42, pitch: 1.3, volume: 0.9, pauseFactor: 0.25, wave: 0.14, commas: true },
  ironico: { label: 'Irónico', rate: 0.78, pitch: 1.12, volume: 1, pauseFactor: 1.8, wave: 0.08, commas: true },
};

const KEYWORDS = [
  ['grito', ['grit', 'a voces', 'vocifer', 'chill', 'berre']],
  ['susurro', ['susurr', 'en voz baja', 'bajito', 'al oido', 'en secreto', 'murmur', 'aparte']],
  ['enojado', ['enoj', 'furios', 'rabia', 'colera', 'ira', 'irritad', 'molest', 'indignad', 'enfurec', 'agresiv']],
  ['triste', ['llor', 'triste', 'sollo', 'dolor', 'apenad', 'desconsol', 'abatid', 'melancol', 'lagrima', 'afligid']],
  ['nervioso', ['nervios', 'asustad', 'miedo', 'temblando', 'temblor', 'agitad', 'angusti', 'ansios', 'aterrad', 'tartamud']],
  ['ironico', ['ironic', 'sarcas', 'burl', 'socarron', 'con sorna']],
  ['tierno', ['tiern', 'dulce', 'carinos', 'amoros', 'suave', 'con ternura']],
  ['alegre', ['rie', 'riendo', 'risa', 'alegr', 'feliz', 'entusias', 'divertid', 'contento', 'eufori', 'animad']],
];

/** Busca el tono en las acotaciones entre paréntesis: "(llorando)", "(gritando)"… */
export function detectTone(text) {
  let inside = '';
  let depth = 0;
  for (const ch of text) {
    if (ch === '(' || ch === '[') { depth++; inside += ' '; continue; }
    if (ch === ')' || ch === ']') { depth = Math.max(0, depth - 1); inside += ' '; continue; }
    if (depth > 0) inside += ch;
  }
  const folded = inside.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  if (!folded.trim()) return null;
  for (const [tone, keys] of KEYWORDS) {
    if (keys.some((k) => folded.includes(k))) return tone;
  }
  return null;
}

/** Convierte una línea en frases con su propia entonación, ritmo y pausas. */
export function pieces(text, toneName, expressive) {
  const tone = TONES[toneName] || TONES.neutral;
  const clean = speakable(text).trim();
  if (!clean) return [];
  if (!expressive) return [{ text: clean, rate: tone.rate, pitch: tone.pitch, volume: tone.volume, pause: 0 }];

  // Partir en frases (y en comas, según el tono), sin cortar los puntos suspensivos.
  const enders = tone.commas ? '.!?…;,' : '.!?…;';
  const parts = [];
  let current = '';
  const chars = [...clean];
  chars.forEach((ch, i) => {
    current += ch;
    const next = chars[i + 1];
    const nextIsEnd = next !== undefined && '.!?…'.includes(next);
    if (enders.includes(ch) && !nextIsEnd) { parts.push(current); current = ''; }
  });
  parts.push(current);
  const list = parts.map((s) => s.trim()).filter((s) => normalize(s));

  const wave = [0, 1, -0.7, 0.5];
  return list.map((s, i) => {
    const isLast = i === list.length - 1;
    let rate = tone.rate;
    let pitch = tone.pitch * (1 + tone.wave * wave[i % wave.length]);
    let volume = tone.volume;
    let pause = 0.25;
    if (s.endsWith('...') || s.endsWith('…')) { rate *= 0.78; pitch *= 0.93; pause = 0.75; }
    else if (s.endsWith('?') || s.startsWith('¿')) { pitch *= 1.16; pause = 0.35; }
    else if (s.endsWith('!') || s.startsWith('¡')) { rate *= 1.1; pitch *= 1.14; volume = Math.min(1, volume * 1.35); pause = 0.3; }
    else if (s.endsWith(',')) { pause = 0.16; }
    else if (s.endsWith(';') || s.endsWith(':')) { pause = 0.22; }
    else { pitch *= 0.97; }

    if (toneName === 'triste') pitch *= 1 - 0.04 * Math.min(i, 4);
    if (toneName === 'ironico' && isLast && list.length > 1) { rate *= 0.82; pitch *= 1.12; }
    if (toneName === 'nervioso') rate *= 1 + 0.04 * Math.min(i, 5);
    if (toneName === 'enojado' || toneName === 'grito') volume = 1;

    if (words(s).length <= 2) rate *= 0.9;
    pause *= tone.pauseFactor;
    if (toneName === 'ironico' && i === list.length - 2) pause = Math.max(pause, 0.9);
    if (isLast) pause = 0;
    return { text: s, rate, pitch, volume, pause };
  });
}
