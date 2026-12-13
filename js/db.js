// Almacenamiento local: los guiones y las grabaciones se guardan en el propio dispositivo (IndexedDB).

const DB_NAME = 'mis-lineas-2';
const DB_VERSION = 1;
let dbPromise = null;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('scripts')) db.createObjectStore('scripts', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('media')) db.createObjectStore('media');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx(store, mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let result;
    const r = fn(s);
    if (r) r.onsuccess = () => { result = r.result; };
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

export const db = {
  allScripts() {
    return tx('scripts', 'readonly', (s) => s.getAll()).then((list) => list || []);
  },
  putScript(script) {
    return tx('scripts', 'readwrite', (s) => s.put(script));
  },
  deleteScript(id) {
    return tx('scripts', 'readwrite', (s) => s.delete(id));
  },
  putMedia(name, blob) {
    return tx('media', 'readwrite', (s) => s.put(blob, name));
  },
  getMedia(name) {
    return tx('media', 'readonly', (s) => s.get(name));
  },
  deleteMedia(name) {
    if (!name) return Promise.resolve();
    return tx('media', 'readwrite', (s) => s.delete(name));
  },
};

/** Pide al navegador que no borre los datos de la app (importante en iPhone). */
export function requestPersistence() {
  try {
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  } catch (e) { /* sin consecuencias */ }
}

// Ajustes del usuario (preferencias pequeñas: basta con localStorage).
const SETTINGS_KEY = 'mis-lineas-2-ajustes';

function defaultLocale() {
  const lang = (navigator.language || 'es-ES');
  return /^es/i.test(lang) ? (lang.length === 2 ? 'es-ES' : lang) : 'es-ES';
}

export const DEFAULT_SETTINGS = {
  volume: 1,
  pitch: 1,
  speed: 1,
  defaultVoice: '',
  voiceEngine: 'supertonic',
  locale: defaultLocale(),
  cueMode: 'voz',          // 'voz' | 'tiempo'
  timedFactor: 1,
  strictness: 0.5,
  cueDelay: 1.2,
  promptDelay: 0,
  readDirections: false,
  visibility: 'completo',  // 'completo' | 'primeraLetra' | 'oculto'
  expressive: true,
};

export function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) return Object.assign({}, DEFAULT_SETTINGS, JSON.parse(raw));
  } catch (e) { /* almacenamiento no disponible */ }
  return Object.assign({}, DEFAULT_SETTINGS);
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch (e) { /* almacenamiento no disponible */ }
}
