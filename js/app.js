// Mis líneas: interfaz de la versión web.

import { h, icon, uid, toast, fmtDate, fmtDuration, saveFile, isIOS } from './util.js';
import { db, loadSettings, saveSettings, requestPersistence } from './db.js';
import { parse, newLine, newScene } from './parser.js';
import { tokenize, masked, mask } from './matcher.js';
import { guessGender, spanishVoices, regionalVoices, voiceLabel, TONES, detectTone } from './voices.js';
import { Reader, Capture, recordingSupported, extensionFor, Listener } from './audio.js';
import { extractText } from './importer.js';
import { RehearsalSession, MonologueSession, MONOLOGUE_MODES, isMine, characterOf } from './sessions.js';
import { makeShareLink, findShareCode, openShareCode } from './share.js';

const HIGHLIGHTS = {
  amarillo: '#F5C02E', azul: '#6FA8F5', verde: '#6FD39A', rosa: '#F28AB8',
  naranja: '#F5995A', lila: '#B89AF5', turquesa: '#5FD0D0',
};
const HL_KEYS = Object.keys(HIGHLIGHTS);
const VISIBILITY = [['completo', 'Mostrar'], ['primeraLetra', 'Primera letra'], ['oculto', 'Ocultar']];

const state = {
  scripts: [],
  view: 'library',
  scriptId: null,
  sceneId: null,
  settings: loadSettings(),
  session: null,
  sheetCleanup: null,
};

const app = document.getElementById('app');
const reader = new Reader(() => markSpeaking());
let wakeLock = null;

// ================================================================ Datos

const saveTimers = new Map();
function persist(script, immediate = false) {
  clearTimeout(saveTimers.get(script.id));
  const run = () => db.putScript(script).catch(() => toast('No se pudo guardar el guion.', 'err'));
  if (immediate) run();
  else saveTimers.set(script.id, setTimeout(run, 400));
}

function currentScript() {
  return state.scripts.find((s) => s.id === state.scriptId) || null;
}

function currentScene() {
  const script = currentScript();
  return script ? script.scenes.find((s) => s.id === state.sceneId) || null : null;
}

function settings() {
  return state.settings;
}

function updateSettings(patch) {
  Object.assign(state.settings, patch);
  saveSettings(state.settings);
}

function mediaFilesOfLine(line) {
  const files = [];
  if (line.audio) files.push(line.audio);
  for (const c of line.comments || []) if (c.file) files.push(c.file);
  return files;
}

function mediaFilesOfScene(scene) {
  return scene.lines.flatMap(mediaFilesOfLine).concat((scene.takes || []).map((t) => t.file));
}

function newScript(title, parsed, mine) {
  return {
    id: uid(),
    title: title || 'Sin título',
    created: Date.now(),
    myCharacters: mine,
    characters: parsed.characters.map((name, i) => ({ name, color: HL_KEYS[i % HL_KEYS.length], gender: null, voice: null })),
    scenes: parsed.scenes,
  };
}

/** Copia del guion sin grabaciones, para compartir o respaldar. */
function portableScript(script) {
  const copy = JSON.parse(JSON.stringify(script));
  for (const scene of copy.scenes) {
    scene.takes = [];
    for (const line of scene.lines) {
      line.audio = null;
      line.comments = (line.comments || []).filter((c) => c.kind === 'text');
    }
  }
  return copy;
}

function refreshIds(script) {
  script.id = uid();
  for (const scene of script.scenes) {
    scene.id = uid();
    for (const line of scene.lines) line.id = uid();
  }
  return script;
}

// ================================================================ Navegación

function go(view, params = {}) {
  closeSheet();
  Object.assign(state, { view }, params);
  history.pushState({ view: state.view, scriptId: state.scriptId, sceneId: state.sceneId }, '');
  render();
  window.scrollTo(0, 0);
}

function goBack() {
  history.back();
}

window.addEventListener('popstate', (e) => {
  closeSheet();
  leaveSession();
  const s = e.state || { view: 'library' };
  state.view = s.view;
  state.scriptId = s.scriptId || null;
  state.sceneId = s.sceneId || null;
  if (state.view === 'rehearsal' || state.view === 'monologue') state.view = state.sceneId ? 'scene' : 'library';
  if (state.view === 'scene' && !currentScene()) state.view = currentScript() ? 'script' : 'library';
  if (state.view === 'script' && !currentScript()) state.view = 'library';
  render();
});

function leaveSession() {
  if (state.session) {
    state.session.stop();
    state.session = null;
  }
  reader.stop();
  releaseWakeLock();
}

function render() {
  reader.stop();
  let screen;
  switch (state.view) {
    case 'script': screen = currentScript() ? scriptScreen() : libraryScreen(); break;
    case 'scene': screen = currentScene() ? sceneScreen() : libraryScreen(); break;
    case 'rehearsal': screen = rehearsalScreen(); break;
    case 'monologue': screen = monologueScreen(); break;
    default: screen = libraryScreen();
  }
  app.replaceChildren(screen);
}

// ================================================================ Piezas comunes

function iconBtn(name, label, onclick, extra = {}) {
  return h('button', Object.assign({ class: 'iconbtn', type: 'button', 'aria-label': label, title: label, onclick }, extra), icon(name));
}

function btn(label, onclick, { kind = '', iconName = null, extra = {} } = {}) {
  return h('button', Object.assign({ class: 'btn ' + kind, type: 'button', onclick }, extra), iconName ? icon(iconName, 18) : null, h('span', null, label));
}

function logo(size = 30) {
  const wrap = h('span', { class: 'logo', 'aria-hidden': 'true' });
  wrap.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 64 64"><g transform="translate(38 28) rotate(14)"><path d="M-15,-13 C-15,-21 -8,-23 0,-23 C8,-23 15,-21 15,-13 C15,-1 11,11 0,18 C-11,11 -15,-1 -15,-13 Z" fill="#4C8DF0"/><path d="M-11,-7 Q-7,-12 -3,-10 Q-6,-6 -11,-7 Z M11,-7 Q7,-12 3,-10 Q6,-6 11,-7 Z M-8,10 Q0,1 8,10 Q0,6 -8,10 Z" fill="#10142A"/></g><g transform="translate(24 36) rotate(-14)"><path d="M-15,-13 C-15,-21 -8,-23 0,-23 C8,-23 15,-21 15,-13 C15,-1 11,11 0,18 C-11,11 -15,-1 -15,-13 Z" fill="#F5C02E"/><path d="M-11,-8 Q-7,-14 -2,-8 Q-7,-10 -11,-8 Z M11,-8 Q7,-14 2,-8 Q7,-10 11,-8 Z M-9,2 Q0,15 9,2 Q0,6 -9,2 Z" fill="#10142A"/></g></svg>`;
  return wrap;
}

function topbar({ title, subtitle, back, left = [], right = [], brand = false }) {
  return h('header', { class: 'topbar' },
    back ? iconBtn('back', 'Atrás', back) : null,
    ...left,
    brand ? logo() : null,
    h('div', { class: 'topbar-title' },
      h('h1', null, title),
      subtitle ? h('p', null, subtitle) : null),
    ...right);
}

function segmented(options, value, onchange, label) {
  return h('div', { class: 'segmented', role: 'group', 'aria-label': label },
    options.map(([key, text]) => h('button', {
      type: 'button',
      class: key === value ? 'on' : '',
      'aria-pressed': key === value ? 'true' : 'false',
      onclick: () => onchange(key),
    }, text)));
}

function field(label, control, hint) {
  return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), control, hint ? h('span', { class: 'hint' }, hint) : null);
}

function select(options, value, onchange, attrs = {}) {
  return h('select', Object.assign({ onchange: (e) => onchange(e.target.value) }, attrs),
    options.map(([v, text]) => h('option', { value: v, selected: v === value }, text)));
}

function range(value, min, max, step, onchange, attrs = {}) {
  return h('input', Object.assign({ type: 'range', min, max, step, value, oninput: (e) => onchange(parseFloat(e.target.value)) }, attrs));
}

function rangeField(label, value, min, max, step, format, onchange, hint) {
  const valueEl = h('span', { class: 'range-value' }, format(value));
  const input = range(value, min, max, step, (v) => { valueEl.textContent = format(v); onchange(v); });
  return h('label', { class: 'field' },
    h('span', { class: 'field-label' }, label, ' ', valueEl), input, hint ? h('span', { class: 'hint' }, hint) : null);
}

function section(title, ...children) {
  return h('section', { class: 'sheet-section' }, h('h3', null, title), ...children);
}

function confirmButton(label, onConfirm, { kind = 'danger', iconName = 'trash' } = {}) {
  let armed = false;
  const b = btn(label, () => {
    if (!armed) {
      armed = true;
      b.querySelector('span').textContent = '¿Seguro? Toca otra vez';
      setTimeout(() => { armed = false; if (b.isConnected) b.querySelector('span').textContent = label; }, 3500);
      return;
    }
    onConfirm();
  }, { kind, iconName });
  return b;
}

// ---------------------------------------------------------------- Hojas (paneles)

function openSheet(title, build, cleanup = null) {
  closeSheet();
  state.sheetCleanup = cleanup;
  const body = h('div', { class: 'sheet-body' });
  const sheet = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('div', { class: 'sheet-head' }, h('h2', null, title), iconBtn('close', 'Cerrar', closeSheet)),
    body);
  const overlay = h('div', { class: 'overlay', onclick: (e) => { if (e.target === overlay) closeSheet(); } }, sheet);
  document.body.appendChild(overlay);
  document.body.classList.add('sheet-open');
  const rebuild = () => { body.replaceChildren(); build(body, rebuild); };
  rebuild();
  return { body, rebuild };
}

function closeSheet() {
  const overlay = document.querySelector('.overlay');
  if (!overlay) return;
  if (state.sheetCleanup) {
    try { state.sheetCleanup(); } catch (e) { /* nada */ }
  }
  state.sheetCleanup = null;
  overlay.remove();
  document.body.classList.remove('sheet-open');
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && document.querySelector('.overlay')) closeSheet();
});

// ---------------------------------------------------------------- Texto palabra por palabra

function renderWords(el, text, { matched = null, visibility = 'completo', reveal = true, revealFrom = null } = {}) {
  const nodes = [];
  tokenize(text).forEach((t, k) => {
    if (k > 0) nodes.push(document.createTextNode(' '));
    let cls = '';
    let shown = t.display;
    if (t.wordIndex === null) {
      cls = 'w-dir';
    } else if (matched && matched[t.wordIndex]) {
      cls = 'w-ok';
    } else if (reveal) {
      cls = matched ? 'w-miss' : '';
    } else if (revealFrom !== null && t.wordIndex >= revealFrom) {
      cls = 'w-new';
    } else {
      shown = mask(t.display, visibility);
      cls = visibility === 'completo' ? '' : 'w-masked';
    }
    nodes.push(cls ? h('span', { class: cls }, shown) : document.createTextNode(shown));
  });
  el.replaceChildren(...nodes);
  return el;
}

// ================================================================ Biblioteca

const EXAMPLE = `ESCENA 1

Cocina de una casa. Es de noche. ANA espera sentada; PEDRO entra con prisa.

ANA: ¿Dónde estabas? Te esperé toda la tarde.
PEDRO: Perdóname, se me hizo tarde en el ensayo.
ANA: (Irónica.) Siempre tienes una excusa preparada.
PEDRO: Esta vez es verdad, te lo prometo.
ANA: ¿Y por qué no me llamaste?
PEDRO: (Nervioso.) Se me acabó la batería… y no quería interrumpir al director.
ANA: (Triste.) Pensé que te había pasado algo.
PEDRO: Lo sé. Lo siento de verdad, Ana.`;

function libraryScreen() {
  const content = h('main', { class: 'content' });
  if (!state.scripts.length) {
    content.append(h('section', { class: 'welcome' },
      logo(72),
      h('h2', null, 'Ensaya tus líneas'),
      h('p', null, 'Carga tu guion y elige tu personaje. La app lee a los demás y te escucha decir lo tuyo: cuando dices la última palabra de tu línea, sigue sola y te marca en verde lo que dijiste bien.'),
      btn('Probar con una escena de ejemplo', loadExample, { kind: 'primary', iconName: 'play' })));
  } else {
    content.append(h('h2', { class: 'section-title' }, 'Mis guiones'));
    const list = h('div', { class: 'cards' });
    for (const script of [...state.scripts].sort((a, b) => (b.created || 0) - (a.created || 0))) {
      const scenes = script.scenes.length === 1 ? '1 escena' : script.scenes.length + ' escenas';
      list.append(h('div', { class: 'card script-card' },
        h('button', { class: 'card-main', type: 'button', onclick: () => go('script', { scriptId: script.id }) },
          h('strong', null, script.title),
          h('span', null, scenes + (script.myCharacters.length ? ' · ' + script.myCharacters.join(', ') : ''))),
        iconBtn('more', 'Opciones del guion', () => scriptMenu(script))));
    }
    content.append(list);
  }
  content.append(h('h2', { class: 'section-title' }, 'Añadir un guion'), addScriptActions());
  return h('div', { class: 'screen' },
    topbar({ title: 'Mis líneas', brand: true, right: [iconBtn('settings', 'Ajustes', openSettings)] }),
    content);
}

function addScriptActions() {
  const fileInput = h('input', {
    type: 'file', accept: '.pdf,.docx,.doc,.txt,.md,.fountain,application/pdf,text/plain', class: 'hidden-input',
    onchange: async (e) => {
      const file = e.target.files[0];
      e.target.value = '';
      if (!file) return;
      toast('Leyendo el archivo…');
      try {
        const text = await extractText(file);
        openImportReview(file.name.replace(/\.[^.]+$/, ''), text);
      } catch (err) {
        toast(err.message || 'No pude leer el archivo.', 'err');
      }
    },
  });
  const sharedInput = h('input', {
    type: 'file', accept: '.json,application/json', class: 'hidden-input',
    onchange: async (e) => {
      const file = e.target.files[0];
      e.target.value = '';
      if (file) openSharedFile(file);
    },
  });
  return h('div', { class: 'action-grid' },
    fileInput, sharedInput,
    btn('Importar PDF o Word', () => fileInput.click(), { iconName: 'file' }),
    btn('Pegar el texto', openPaste, { iconName: 'paste' }),
    btn('Abrir obra compartida', () => openReceive(sharedInput), { iconName: 'download' }),
    state.scripts.length ? btn('Escena de ejemplo', loadExample, { iconName: 'play' }) : null);
}

function loadExample() {
  const parsed = parse(EXAMPLE);
  const script = newScript('Ejemplo: Ana y Pedro', parsed, ['ANA']);
  state.scripts.push(script);
  persist(script, true);
  go('script', { scriptId: script.id });
  go('scene', { sceneId: script.scenes[0].id });
  toast('Eres ANA. Pulsa «Ensayar escena» para empezar.');
}

function openPaste() {
  openSheet('Pegar el texto del guion', (body) => {
    const area = h('textarea', { rows: 12, placeholder: 'ANA: ¿Dónde estabas?\nPEDRO: Perdóname, se me hizo tarde…' });
    body.append(
      h('p', { class: 'hint' }, 'Funciona con «JUAN: Hola», «JUAN.—Hola» o el nombre en mayúsculas en su propia línea. Si pegas un monólogo sin nombres, cada párrafo será una línea tuya.'),
      area,
      h('div', { class: 'btn-row' }, btn('Continuar', () => {
        if (!area.value.trim()) { toast('Pega primero el texto.', 'err'); return; }
        openImportReview('Guion nuevo', area.value);
      }, { kind: 'primary' })));
    setTimeout(() => area.focus(), 50);
  });
}

function openImportReview(title, text) {
  const parsed = parse(text);
  const mine = new Set(parsed.characters.length === 1 ? parsed.characters : []);
  openSheet('Nuevo guion', (body) => {
    const titleInput = h('input', { type: 'text', value: title });
    const lines = parsed.scenes.reduce((n, s) => n + s.lines.length, 0);
    body.append(field('Título', titleInput),
      h('p', null, `Encontré ${parsed.scenes.length} escena(s), ${lines} líneas y ${parsed.characters.length} personaje(s).`));
    if (parsed.characters.length) {
      body.append(h('p', { class: 'strong' }, '¿Qué personaje interpretas tú?'),
        h('div', { class: 'chips' }, parsed.characters.map((name) => {
          const chip = h('button', {
            type: 'button', class: 'chip' + (mine.has(name) ? ' on' : ''), 'aria-pressed': String(mine.has(name)),
            onclick: () => {
              if (mine.has(name)) mine.delete(name); else mine.add(name);
              chip.classList.toggle('on', mine.has(name));
              chip.setAttribute('aria-pressed', String(mine.has(name)));
            },
          }, name);
          return chip;
        })));
    } else {
      body.append(h('p', { class: 'hint' }, 'No reconocí nombres de personajes. Podrás asignarlos línea por línea.'));
    }
    body.append(h('p', { class: 'hint' }, 'Después podrás corregir personajes, dividir escenas y editar cualquier línea.'),
      h('div', { class: 'btn-row' }, btn('Crear guion', () => {
        const script = newScript(titleInput.value.trim(), parsed, parsed.characters.filter((c) => mine.has(c)));
        state.scripts.push(script);
        persist(script, true);
        go('script', { scriptId: script.id });
      }, { kind: 'primary', iconName: 'check' })));
  });
}

async function openSharedFile(file) {
  try {
    const data = JSON.parse(await file.text());
    if (data && data.format === 'mislineas-backup' && Array.isArray(data.scripts)) {
      for (const s of data.scripts) {
        const i = state.scripts.findIndex((x) => x.id === s.id);
        if (i >= 0) state.scripts[i] = s; else state.scripts.push(s);
        persist(s, true);
      }
      toast(`Copia restaurada: ${data.scripts.length} guion(es).`, 'ok');
      render();
      return;
    }
    if (data?.format === 'mislineas-audio-script' && data.script && Array.isArray(data.audio)) {
      const script=refreshIds(data.script);
      const mapping=new Map(), saved=[];
      try {
        for(const item of data.audio){
          if(typeof item.key!=='string'||typeof item.base64!=='string'||!/^audio\//.test(item.type)) throw Error('Audio inválido');
          const bytes=Uint8Array.from(atob(item.base64),ch=>ch.charCodeAt(0));
          const key=uid()+'.'+extensionFor(item.type);
          await db.putMedia(key,new Blob([bytes],{type:item.type}));saved.push(key);mapping.set(item.key,key);
        }
        for(const scene of script.scenes) for(const line of scene.lines) line.audio=mapping.get(line.audio)||null;
        script.myCharacters=[];script.created=Date.now();
        await db.putScript(script);
      }catch(e){for(const key of saved)await db.deleteMedia(key).catch(()=>{});throw e;}
      state.scripts.push(script);go('script',{scriptId:script.id});toast('Guion con interpretaciones abierto.','ok');return;
    }
    if (!data || data.format !== 'mislineas-script' || !data.script) throw new Error('formato');
    const script = refreshIds(data.script);
    script.myCharacters = [];
    script.created = Date.now();
    state.scripts.push(script);
    persist(script, true);
    go('script', { scriptId: script.id });
    toast('Guion abierto. Elige tu personaje.', 'ok');
  } catch (e) {
    toast('Ese archivo no es un guion de Mis líneas.', 'err');
  }
}

function scriptMenu(script) {
  openSheet(script.title, (body) => {
    const titleInput = h('input', { type: 'text', value: script.title });
    body.append(
      field('Título', titleInput),
      h('div', { class: 'btn-row' }, btn('Guardar título', () => {
        script.title = titleInput.value.trim() || script.title;
        persist(script, true);
        closeSheet();
        render();
      }, { kind: 'primary' })),
      section('Compartir',
        h('p', { class: 'hint' }, 'Envía la obra a tus compañeros con un enlace: lo tocan, eligen su personaje y listo.'),
        btn('Compartir obra', () => openShareSheet(script), { iconName: 'share' })),
      section('Eliminar',
        confirmButton('Eliminar guion', () => deleteScript(script))));
  });
}

// ---------------------------------------------------------------- Compartir por enlace

async function copyText(text, okMessage) {
  try {
    await navigator.clipboard.writeText(text);
    toast(okMessage, 'ok');
    return true;
  } catch (e) {
    return false;
  }
}

async function exportAudioScript(script, scenes) {
  const copy=portableScript(script);const selected=scenes||script.scenes;
  copy.scenes=copy.scenes.filter(s=>selected.some(x=>x.id===s.id));
  const audio=[];const seen=new Set();
  for(const scene of copy.scenes){
    const original=selected.find(s=>s.id===scene.id);
    for(const line of scene.lines){
      const source=original.lines.find(x=>x.id===line.id);
      if(!source?.audio)continue;
      const blob=await db.getMedia(source.audio);if(!blob)continue;
      line.audio=source.audio;
      if(seen.has(source.audio))continue;seen.add(source.audio);
      const base64=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=reject;reader.readAsDataURL(blob);});
      audio.push({key:source.audio,type:blob.type.startsWith('audio/')?blob.type:'audio/wav',base64});
    }
  }
  const blob=new Blob([JSON.stringify({format:'mislineas-audio-script',version:1,script:copy,audio})],{type:'application/json'});
  await saveFile(blob,'guion-con-audios.mislineas.json',{preferShare:true,title:script.title});
}

function openShareSheet(script, scenes = null) {
  const only = scenes && scenes.length < script.scenes.length;
  const title = only ? script.title + ' — ' + scenes[0].title : script.title;
  openSheet(only ? 'Compartir escena' : 'Compartir obra', (body) => {
    const status = h('p', { class: 'hint' }, 'Preparando el enlace…');
    const actions = h('div', { class: 'btn-col' });
    body.append(
      h('p', { class: 'strong' }, '«' + title + '»' + (only ? '' : ' · ' + (script.scenes.length === 1 ? '1 escena' : script.scenes.length + ' escenas'))),
      h('p', { class: 'hint' }, 'El enlace lleva el texto, los personajes, resaltados, notas y tonos. No lleva grabaciones ni el personaje que tú elegiste: cada quien elige el suyo al abrirlo.'),
      btn('Exportar guion con interpretaciones', async () => {try{await exportAudioScript(script,scenes); }catch(e){toast('No se pudo exportar el audio.','err');}}, {iconName:'download'}),
      status, actions);
    makeShareLink(Object.assign({}, script, { title }), scenes || script.scenes).then((link) => {
      const message = 'Ensaya «' + title + '» en Mis líneas. Toca el enlace y elige tu personaje:';
      status.textContent = link.length > 30000
        ? 'La obra es larga y el enlace también. Si WhatsApp no lo envía completo, comparte escena por escena (botón ⋯ de cada escena).'
        : 'Enlace listo.';
      const fallback = h('textarea', { rows: 3, readonly: true, class: 'link-box' });
      fallback.value = link;
      fallback.hidden = true;
      actions.append(...[
        navigator.share ? btn('Enviar enlace (WhatsApp, correo…)', async () => {
          try { await navigator.share({ title, text: message, url: link }); } catch (e) { /* cancelado */ }
        }, { kind: 'primary', iconName: 'share' }) : null,
        btn('Copiar enlace', async () => {
          const ok = await copyText(message + '\n' + link, 'Enlace copiado. Pégalo en WhatsApp o en un correo.');
          if (!ok) {
            fallback.hidden = false;
            fallback.focus();
            fallback.select();
            toast('Copia el enlace seleccionado.', 'err');
          }
        }, { kind: navigator.share ? '' : 'primary', iconName: 'paste' }),
        fallback,
        btn('Enviar como archivo', () => shareScript(script), { iconName: 'file' }),
      ].filter(Boolean));
    }).catch(() => {
      status.textContent = 'No pude preparar el enlace. Revisa tu conexión e inténtalo de nuevo.';
    });
  });
}

function openReceive(fileInput) {
  openSheet('Abrir obra compartida', (body) => {
    const area = h('textarea', { rows: 3, placeholder: 'Pega aquí el enlace o el mensaje completo de WhatsApp' });
    const open = () => {
      const code = findShareCode(area.value);
      if (!code) { toast('No encontré un enlace de obra en ese texto.', 'err'); return; }
      closeSheet();
      receiveCode(code);
    };
    body.append(
      h('p', { class: 'hint' }, 'Si te enviaron un enlace, lo más fácil es tocarlo. Si usas la app instalada en el iPhone, cópialo (mantén el dedo sobre el mensaje › Copiar) y pégalo aquí.'),
      area,
      h('div', { class: 'btn-row' },
        navigator.clipboard && navigator.clipboard.readText ? btn('Pegar', async () => {
          try { area.value = await navigator.clipboard.readText(); } catch (e) { area.focus(); }
        }, { iconName: 'paste' }) : null,
        btn('Abrir', open, { kind: 'primary', iconName: 'check' })),
      section('¿Te enviaron un archivo?',
        btn('Elegir archivo', () => { closeSheet(); fileInput.click(); }, { iconName: 'file' })));
  });
}

async function receiveCode(code) {
  let script;
  try {
    script = await openShareCode(code);
  } catch (e) {
    toast('El enlace está incompleto o dañado. Pide que te lo envíen de nuevo.', 'err');
    return;
  }
  const existing = state.scripts.find((s) => s.shareKey && s.shareKey === script.shareKey);
  if (existing) {
    toast('Ya tienes esta obra.', 'ok');
    go('script', { scriptId: existing.id });
    return;
  }
  const mine = new Set();
  openSheet('Te compartieron una obra', (body) => {
    const lines = script.scenes.reduce((n, sc) => n + sc.lines.length, 0);
    body.append(
      logo(56),
      h('h2', { class: 'share-title' }, script.title),
      h('p', { class: 'muted' }, (script.scenes.length === 1 ? '1 escena' : script.scenes.length + ' escenas') + ' · ' + lines + ' líneas'));
    if (script.characters.length) {
      body.append(h('p', { class: 'strong' }, '¿Qué personaje interpretas?'),
        h('div', { class: 'chips' }, script.characters.map((c) => {
          const chip = h('button', {
            type: 'button', class: 'chip', 'aria-pressed': 'false',
            onclick: () => {
              if (mine.has(c.name)) mine.delete(c.name); else mine.add(c.name);
              chip.classList.toggle('on', mine.has(c.name));
              chip.setAttribute('aria-pressed', String(mine.has(c.name)));
            },
          }, c.name);
          return chip;
        })));
    }
    body.append(h('div', { class: 'btn-row' }, btn('Guardar y abrir', () => {
      script.myCharacters = script.characters.map((c) => c.name).filter((n) => mine.has(n));
      state.scripts.push(script);
      persist(script, true);
      go('script', { scriptId: script.id });
      toast(script.myCharacters.length ? 'Listo. Elige una escena y pulsa «Ensayar escena».' : 'Guardada. Elige tu personaje arriba.', 'ok');
    }, { kind: 'primary', iconName: 'check' })));
  });
}

function checkLinkInAddress() {
  const code = findShareCode(location.hash);
  if (!code) return;
  history.replaceState(history.state, '', location.pathname + location.search);
  receiveCode(code);
}

window.addEventListener('hashchange', checkLinkInAddress);

async function shareScript(script) {
  const payload = { format: 'mislineas-script', version: 1, script: portableScript(script) };
  const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
  const name = script.title.replace(/[\\/:*?"<>|]+/g, '').trim() || 'guion';
  const result = await saveFile(blob, name + '.mislineas.json', { preferShare: true, title: script.title });
  if (result === 'downloaded') toast('Guardado en Descargas. Envíalo por WhatsApp o correo.', 'ok');
}

async function deleteScript(script) {
  for (const scene of script.scenes) for (const f of mediaFilesOfScene(scene)) db.deleteMedia(f);
  await db.deleteScript(script.id);
  state.scripts = state.scripts.filter((s) => s.id !== script.id);
  closeSheet();
  if (state.view !== 'library') go('library'); else render();
}

// ================================================================ Guion (escenas)

function scriptScreen() {
  const script = currentScript();
  const content = h('main', { class: 'content' });
  if (!script.myCharacters.length && script.characters.length) {
    content.append(h('div', { class: 'banner' },
      h('p', { class: 'strong' }, '¿Qué personaje interpretas?'),
      h('div', { class: 'chips' }, script.characters.map((c) => h('button', {
        type: 'button', class: 'chip',
        onclick: () => { script.myCharacters = [c.name]; persist(script, true); render(); },
      }, c.name)))));
  } else if (script.myCharacters.length) {
    content.append(h('p', { class: 'muted' }, 'Interpretas a ' + script.myCharacters.join(', ') + '. ',
      h('button', { class: 'link', type: 'button', onclick: () => openCharacters(script) }, 'Cambiar')));
  }
  content.append(h('div', { class: 'btn-row' }, btn('Configurar voces y personajes', () => openCharacters(script), { iconName: 'speaker' })));
  content.append(h('h2', { class: 'section-title' }, 'Escenas'));
  const list = h('div', { class: 'cards' });
  script.scenes.forEach((scene) => {
    const mine = scene.lines.filter((l) => isMine(script, l)).length;
    const parts = [scene.lines.length + ' líneas'];
    if (script.myCharacters.length) parts.push(mine + ' tuyas');
    if (scene.takes && scene.takes.length) parts.push(scene.takes.length === 1 ? '1 toma' : scene.takes.length + ' tomas');
    list.append(h('div', { class: 'card' },
      h('button', { class: 'card-main', type: 'button', onclick: () => go('scene', { sceneId: scene.id }) },
        h('strong', null, scene.title),
        h('span', null, parts.join(' · '))),
      iconBtn('more', 'Opciones de la escena', () => sceneMenu(script, scene))));
  });
  content.append(list,
    h('div', { class: 'btn-row' }, btn('Nueva escena', () => {
      const scene = newScene('Nueva escena', [newLine('', '(Acotación)', 'direction')]);
      script.scenes.push(scene);
      persist(script, true);
      render();
    }, { iconName: 'plus' })));
  return h('div', { class: 'screen' },
    topbar({
      title: script.title, back: goBack,
      right: [iconBtn('people', 'Personajes', () => openCharacters(script)), iconBtn('share', 'Compartir obra', () => openShareSheet(script))],
    }),
    content);
}

function sceneMenu(script, scene) {
  openSheet(scene.title, (body) => {
    const titleInput = h('input', { type: 'text', value: scene.title });
    const index = script.scenes.indexOf(scene);
    body.append(field('Título', titleInput),
      h('div', { class: 'btn-row' }, btn('Guardar título', () => {
        scene.title = titleInput.value.trim() || scene.title;
        persist(script, true); closeSheet(); render();
      }, { kind: 'primary' })),
      section('Compartir',
        btn('Compartir solo esta escena', () => openShareSheet(script, [scene]), { iconName: 'share' })),
      section('Organizar',
        h('div', { class: 'btn-col' },
          btn('Nueva escena debajo', () => {
            script.scenes.splice(index + 1, 0, newScene('Nueva escena', [newLine('', '(Acotación)', 'direction')]));
            persist(script, true); closeSheet(); render();
          }, { iconName: 'plus' }),
          index + 1 < script.scenes.length ? btn('Unir con la siguiente', () => {
            const next = script.scenes.splice(index + 1, 1)[0];
            scene.lines.push(...next.lines);
            scene.takes = (scene.takes || []).concat(next.takes || []);
            persist(script, true); closeSheet(); render();
          }, { iconName: 'list' }) : null,
          confirmButton('Eliminar escena', () => {
            for (const f of mediaFilesOfScene(scene)) db.deleteMedia(f);
            script.scenes.splice(index, 1);
            persist(script, true); closeSheet(); render();
          }))));
  });
}

// ================================================================ Escena

function sceneScreen() {
  const script = currentScript();
  const scene = currentScene();
  const vis = settings().visibility;
  const list = h('div', { class: 'lines' });
  scene.lines.forEach((line) => list.append(lineRow(script, line, vis)));
  const content = h('main', { class: 'content scene-content' },
    script.myCharacters.length ? null : h('div', { class: 'banner' },
      h('p', { class: 'strong' }, 'Aún no elegiste tu personaje.'),
      h('div', { class: 'chips' }, script.characters.map((c) => h('button', {
        type: 'button', class: 'chip', onclick: () => { script.myCharacters = [c.name]; persist(script, true); render(); },
      }, c.name)))),
    h('div', { class: 'vis-row' }, h('span', { class: 'muted small' }, 'Mis líneas:'),
      segmented(VISIBILITY, vis, (v) => { updateSettings({ visibility: v }); render(); }, 'Cómo se ven tus líneas')),
    h('div', { class: 'btn-row' }, btn('Preparar voces de la escena', () => prepareVoices(script, scene.lines.filter(l => !isMine(script,l)), 'Preparar compañeros de escena'), {iconName:'speaker'})),
    list,
    h('div', { class: 'btn-row' }, btn('Añadir línea', () => {
      const line = newLine(script.myCharacters[0] || '', '', script.myCharacters[0] ? 'dialogue' : 'direction');
      scene.lines.push(line);
      persist(script, true);
      render();
      openLineSheet(script, scene, line);
    }, { iconName: 'plus' })));
  const takes = (scene.takes || []).length;
  return h('div', { class: 'screen with-bottombar' },
    topbar({
      title: scene.title, subtitle: script.title, back: goBack,
      right: [iconBtn('wave', 'Tomas grabadas' + (takes ? ' (' + takes + ')' : ''), () => openTakes(script, scene))],
    }),
    content,
    h('nav', { class: 'bottombar' },
      btn('Monólogo', () => monologueChooser(script, scene), { iconName: 'monologue' }),
      btn('Ensayar escena', () => startRehearsal(script, scene, 0), { kind: 'primary', iconName: 'play' })));
}

// Prepare missing partner audio sequentially; never overwrite existing recordings.
function prepareVoices(script, lines, title) {
  let cancelled = false, running = false;
  openSheet(title, (body) => {
    const pending = lines.filter(l => l.kind === 'dialogue' && !l.audio && l.text.trim());
    const status = h('p', {class:'hint', role:'status'}, pending.length + ' parlamentos pendientes. Las grabaciones existentes se conservan.');
    const start = btn('Generar pendientes con Supertonic', async () => {
      if (running) return;
      running=true; cancelled=false; start.disabled=true;
      let done=0, failed=0;
      try {
        const {generateScoredSpeech}=await import('./supertonic.js');
        for (const line of pending) {
          if(cancelled) break;
          if(line.audio) continue;
          const text=line.text, name=line.character, character=characterOf(script,name);
          const spoken=text.replace(/\([^)]*\)|\[[^\]]*\]/g,' ').trim();
          if(!spoken) continue;
          try {
            const result=await generateScoredSpeech(spoken,{voice:character?.supertonicVoice || ((character?.gender || guessGender(name))==='mujer'?'F1':'M1'),steps:character?.supertonicSteps||8,speed:character?.supertonicSpeed||1,onProgress:s=>{status.textContent=(done+failed+1)+'/'+pending.length+' · '+name+' · '+s;}},line.vocalScore||{});
            if(cancelled) break;
            if(line.audio || line.text!==text || line.character!==name) continue;
            const key=uid()+'.wav'; await db.putMedia(key,result.blob);
            line.audio=key;
            try{await db.putScript(script);}catch(e){line.audio=null;await db.deleteMedia(key);throw e;}
            done++;
          } catch(e){failed++;status.textContent='Error: '+e.message;break;}
        }
        status.textContent=done+' guardados; '+failed+' errores. '+(cancelled?'Proceso detenido.':'Proceso terminado.')+' Revisa las interpretaciones antes de ensayar.';
      }catch(e){status.textContent='Error: '+e.message;}
      finally{running=false;start.disabled=false;render();}
    },{kind:'primary'});
    body.append(h('p',{class:'hint'},'Genera solo los parlamentos sin audio. Se guardan uno a uno; puedes detener el proceso y conservar los ya completados. Escúchalos desde el editor de cada línea.'),status,start,btn('Detener después del parlamento actual',()=>{cancelled=true;status.textContent='Deteniendo…';}));
  },()=>{cancelled=true;});
}

function lineRow(script, line, vis) {
  const mine = isMine(script, line);
  const info = characterOf(script, line.character);
  const color = info ? HIGHLIGHTS[info.color] || '#98A1C8' : '#98A1C8';
  const textEl = h('div', { class: 'line-text' });
  if (line.kind === 'direction') {
    textEl.textContent = line.text || '(acotación vacía)';
  } else {
    textEl.textContent = mine ? masked(line.text, vis) : line.text;
  }
  if (line.highlight) {
    textEl.classList.add('hl');
    textEl.style.setProperty('--hl', HIGHLIGHTS[line.highlight]);
  }
  const tone = line.kind === 'dialogue' ? (line.tone || detectTone(line.text)) : null;
  return h('div', {
    class: 'line ' + (line.kind === 'direction' ? 'direction' : 'dialogue') + (mine ? ' mine' : ''),
    dataset: { lineId: line.id },
    role: 'button', tabindex: '0',
    onclick: () => openLineSheet(script, currentScene(), line),
    onkeydown: (e) => { if (e.key === 'Enter') openLineSheet(script, currentScene(), line); },
  },
  line.beatBefore ? h('div', { class: 'beat' }, h('span', null, 'BEAT')) : null,
  line.kind === 'dialogue' ? h('div', { class: 'line-head' },
    h('span', { class: 'char', style: mine ? { background: color, color: '#10142A' } : { color, borderColor: color } }, line.character || 'SIN PERSONAJE'),
    mine ? h('span', { class: 'tu' }, 'TÚ') : null,
    tone && TONES[tone] && tone !== 'neutral' ? h('span', { class: 'badge' }, TONES[tone].label.toLowerCase()) : null,
    line.audio ? h('span', { class: 'badge' }, icon('wave', 14), 'grabada') : null,
    (line.comments || []).length ? h('span', { class: 'badge' }, icon('comment', 14), String(line.comments.length)) : null,
    h('span', { class: 'speaking-dot', 'aria-hidden': 'true' })) : null,
  textEl,
  line.note ? h('div', { class: 'note' }, icon('note', 14), h('span', null, line.note)) : null);
}

function markSpeaking() {
  document.querySelectorAll('.line.speaking').forEach((el) => el.classList.remove('speaking'));
  if (reader.speakingId) {
    const el = document.querySelector(`.line[data-line-id="${reader.speakingId}"]`);
    if (el) el.classList.add('speaking');
  }
  const loopBtn = document.querySelector('[data-loop-btn]');
  if (loopBtn) loopBtn.querySelector('span').textContent = reader.loopingId ? 'Detener bucle' : 'En bucle';
}

async function getClip(name) {
  try { return await db.getMedia(name); } catch (e) { return null; }
}

async function speakLine(script, line, loop = false) {
  const clip = line.audio ? await getClip(line.audio) : null;
  const opts = { id: line.id, character: characterOf(script, line.character), tone: line.tone, clip };
  reader.unlock();
  if (loop) reader.loop(line.text, opts, settings);
  else reader.say(line.text, Object.assign(opts, { settings: settings() }));
}

// ---------------------------------------------------------------- Editor de línea

function openLineSheet(script, scene, line) {
  const refresh = () => {
    const el = document.querySelector(`.line[data-line-id="${line.id}"]`);
    if (el) el.replaceWith(lineRow(script, line, settings().visibility));
  };
  let audioCapture = null;
  let commentCapture = null;
  const cleanup = () => {
    if (audioCapture) audioCapture.close();
    if (commentCapture) commentCapture.close();
    reader.stop();
  };
  openSheet(line.kind === 'direction' ? 'Acotación' : (line.character || 'Línea'), (body, rebuild) => {
    // --- Personaje y texto
    const charSelect = select([['', 'Acotación']].concat(script.characters.map((c) => [c.name, c.name])),
      line.kind === 'direction' ? '' : line.character, (v) => {
        line.character = v;
        line.kind = v ? 'dialogue' : 'direction';
        persist(script); refresh(); rebuild();
      });
    const textArea = h('textarea', { rows: 4, value: line.text, oninput: (e) => { line.text = e.target.value; persist(script); refresh(); } });
    textArea.value = line.text;
    body.append(field('Personaje', charSelect), field('Texto', textArea));

    if (line.kind === 'dialogue') {
      const detected = detectTone(line.text);
      const toneOptions = [['', 'Automático' + (detected ? ' (' + TONES[detected].label.toLowerCase() + ')' : '')]]
        .concat(Object.entries(TONES).map(([k, t]) => [k, t.label]));
      body.append(
        field('Tono de lectura', select(toneOptions, line.tone || '', (v) => { line.tone = v || null; persist(script); refresh(); }),
          'En «Automático» lo deduce de las acotaciones, como (llorando) o (gritando), y de la puntuación.'),
        h('div', { class: 'btn-row' },
          btn('Escuchar', () => speakLine(script, line), { iconName: 'speaker' }),
          btn(reader.loopingId === line.id ? 'Detener bucle' : 'En bucle', () => {
            if (reader.loopingId === line.id) reader.stop(); else speakLine(script, line, true);
          }, { iconName: 'repeat', extra: { 'data-loop-btn': '' } })));
    }

    // --- Resaltado, beat y anotación
    body.append(section('Resaltado y beat',
      h('div', { class: 'swatches' },
        h('button', { type: 'button', class: 'swatch none' + (line.highlight ? '' : ' on'), 'aria-label': 'Sin resaltado', onclick: () => { line.highlight = null; persist(script); refresh(); rebuild(); } }, '∅'),
        HL_KEYS.map((k) => h('button', {
          type: 'button', class: 'swatch' + (line.highlight === k ? ' on' : ''), style: { background: HIGHLIGHTS[k] },
          'aria-label': 'Resaltar en ' + k, onclick: () => { line.highlight = k; persist(script); refresh(); rebuild(); },
        }))),
      h('label', { class: 'check' },
        h('input', { type: 'checkbox', checked: line.beatBefore, onchange: (e) => { line.beatBefore = e.target.checked; persist(script); refresh(); } }),
        'Marca de beat antes de esta línea')));
    const noteArea = h('textarea', { rows: 2, placeholder: 'Intención, subtexto, indicaciones…', oninput: (e) => { line.note = e.target.value; persist(script); refresh(); } });
    noteArea.value = line.note || '';
    body.append(section('Anotación', noteArea));

    if (line.kind==='dialogue') {
      const saveScore=(patch)=>{line.vocalScore={...(line.vocalScore||{}),...patch};persist(script,true);refresh();};
      const score=line.vocalScore||{};
      const intention=h('textarea',{rows:2,placeholder:'¿Qué quiero conseguir del otro?',oninput:e=>saveScore({intention:e.target.value})});intention.value=score.intention||'';
      const spoken=line.text.replace(/\([^)]*\)|\[[^\]]*\]/g,' ').trim();
      const words=spoken.split(/\s+/).filter(Boolean);
      const breaks=Array.isArray(score.breaks)?score.breaks:[];
      const boundary=select(words.slice(0,-1).map((w,i)=>[String(i+1),(i+1)+'. '+w+' | '+words[i+1]]),'1',()=>{});
      const seconds=select([['0.3','0,3 s'],['0.5','0,5 s'],['1','1 s'],['1.5','1,5 s'],['2','2 s'],['3','3 s'],['5','5 s']],'1',()=>{});
      body.append(section('Partitura vocal',
        field('Intención dramática',intention,'Indicación para el actor/director; no modifica automáticamente la emoción de Supertonic.'),
        field('Velocidad del parlamento',select([['','Heredar del personaje'],...Array.from({length:15},(_,i)=>{const n=(.7+i*.05).toFixed(2);return[n,n+'×'];})],score.speed?Number(score.speed).toFixed(2):'',v=>saveScore({speed:v?Number(v):null}))),
        h('p',{class:'hint'},'Pausas adicionales entre palabras. El texto original permanece intacto. Las grabaciones guardadas conservan su prioridad.'),
        words.length>1?field('Pausa después de',boundary):null,
        words.length>1?field('Duración',seconds):null,
        words.length>1?btn('Añadir pausa',()=>{const after=Number(boundary.value);if(!after)return;saveScore({breaks:[...breaks.filter(b=>b.after!==after),{after,seconds:Number(seconds.value)}].sort((a,b)=>a.after-b.after)});rebuild();}):null,
        ...breaks.map(b=>h('div',{class:'btn-row'},h('span',null,'Después de '+(words[b.after-1]||'palabra '+b.after)+' · '+b.seconds+' s'),btn('Quitar',()=>{saveScore({breaks:breaks.filter(x=>x.after!==b.after)});rebuild();}))),
        btn('Restablecer partitura',()=>{saveScore({speed:null,breaks:[],intention:''});rebuild();})));
    }

    // --- Generación neuronal local de un parlamento
    if (line.kind === 'dialogue') {
      const character = characterOf(script, line.character);
      const progress = h('p', {class:'hint', role:'status'}, '');
      const generate = btn('Generar interpretación con Supertonic', async () => {
        if (generate.disabled) return;
        if (line.audio && !window.confirm('¿Reemplazar el audio actual si la generación tiene éxito?')) return;
        generate.disabled = true;
        const originalText = line.text, originalCharacter = line.character, originalAudio = line.audio;
        try {
          const {generateScoredSpeech} = await import('./supertonic.js');
          const result = await generateScoredSpeech(originalText.replace(/\([^)]*\)|\[[^\]]*\]/g,' ').trim(), {voice:character?.supertonicVoice || ((character?.gender || guessGender(line.character)) === 'mujer' ? 'F1' : 'M1'), steps:character?.supertonicSteps || 8, speed:character?.supertonicSpeed || 1, onProgress:s=>{progress.textContent=s;}},line.vocalScore||{});
          if (line.text !== originalText || line.character !== originalCharacter || line.audio !== originalAudio) throw Error('El parlamento cambió durante la generación; vuelve a intentarlo.');
          const url = URL.createObjectURL(result.blob);
          const preview = h('audio',{controls:true,src:url});
          const accept = btn('Aprobar y guardar interpretación', async () => {
            if (line.text !== originalText || line.character !== originalCharacter || line.audio !== originalAudio) {toast('El parlamento cambió; genera de nuevo.','err');return;}
            accept.disabled=true;
            const name=uid()+'.wav';
            try {
              await db.putMedia(name,result.blob);
              line.audio=name;
              try {await db.putScript(script);} catch(e){line.audio=originalAudio;await db.deleteMedia(name);throw e;}
              if(originalAudio)db.deleteMedia(originalAudio).catch(()=>{});
              URL.revokeObjectURL(url);refresh();rebuild();toast('Interpretación aprobada.','ok');
            }catch(e){accept.disabled=false;toast('No se pudo guardar el audio.','err');}
          });
          progress.replaceChildren(h('span',null,'Audio listo: '+result.seconds.toFixed(1)+' s de generación. Escucha antes de aprobar.'),preview,accept,btn('Descartar',()=>{URL.revokeObjectURL(url);progress.replaceChildren();}));
        }catch(e){progress.textContent='Error: '+e.message;}finally{generate.disabled=false;}
      });
      body.append(section('Supertonic 3 · interpretación neuronal local',h('p',{class:'hint'},'Usa el perfil de voz elegido en Voces y personajes. Primera generación: descarga del modelo. No requiere API de pago.'),generate,progress));
    }

    // --- Preparación de interpretación externa
    if (line.kind === 'dialogue') {
      const fileInput = h('input', { type: 'file', accept: 'audio/*,.wav,.mp3,.m4a,.ogg,.webm', onchange: async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        if (file.size > 50 * 1024 * 1024) { toast('El audio supera 50 MB.', 'err'); return; }
        if (line.audio && !window.confirm('¿Reemplazar el audio actual de este parlamento?')) return;
        const name = uid() + '.' + (file.name.split('.').pop() || 'wav');
        const old = line.audio;
        try {
          await db.putMedia(name, file);
          line.audio = name;
          try { await db.putScript(script); } catch (err) { line.audio = old; await db.deleteMedia(name); throw err; }
          if (old) db.deleteMedia(old).catch(() => {});
          refresh(); rebuild(); toast('Interpretación guardada.', 'ok');
        } catch (err) { toast('No se pudo guardar el audio.', 'err'); }
      } });
      body.append(section('Importar interpretación de audio',
        h('p', { class: 'hint' }, 'Genera y aprueba el parlamento antes de ensayar. Importa su archivo de audio: sustituirá la voz sintética de esta línea y quedará guardado localmente. El archivo debe corresponder al texto y personaje actuales.'),
        h('div', { class: 'btn-row' },
          btn('Copiar parlamento', async () => {
            try { await navigator.clipboard.writeText(line.text); toast('Parlamento copiado.', 'ok'); }
            catch (err) { toast('Selecciona y copia el texto manualmente.', 'err'); }
          }),
          h('a', { href: 'laboratorio-voces.html', target: '_blank', rel: 'noopener' }, 'Laboratorio de voces')),
        fileInput,
        line.audio ? h('div', { class: 'btn-row' },
          btn('Escuchar audio guardado', () => playMedia(line.audio), { iconName: 'play' }),
          btn('Quitar audio', async () => {
            const old = line.audio;
            if (!old || !window.confirm('¿Quitar la interpretación guardada?')) return;
            line.audio = null;
            try { await db.putScript(script); }
            catch (err) { line.audio = old; toast('No se pudo guardar el cambio.', 'err'); return; }
            db.deleteMedia(old).catch(() => {}); refresh(); rebuild();
          })) : null));
    }

    // --- Tu grabación
    if (line.kind === 'dialogue' && recordingSupported()) {
      const row = h('div', { class: 'btn-row' });
      const recBtn = btn(line.audio ? 'Volver a grabar' : 'Grabar', async () => {
        if (audioCapture && audioCapture.recording) {
          const result = await audioCapture.stop();
          audioCapture = null;
          if (result) {
            const name = uid() + '.' + extensionFor(result.blob.type);
            await db.putMedia(name, result.blob);
            if (line.audio) db.deleteMedia(line.audio);
            line.audio = name;
            persist(script, true); refresh();
            toast('Grabación guardada.', 'ok');
          }
          rebuild();
          return;
        }
        try {
          audioCapture = new Capture('audio');
          await audioCapture.open();
          audioCapture.start();
          recBtn.classList.add('recording');
          recBtn.querySelector('span').textContent = 'Detener grabación';
        } catch (e) {
          audioCapture = null;
          toast('No hay permiso para usar el micrófono.', 'err');
        }
      }, { iconName: 'record' });
      row.append(recBtn);
      if (line.audio) {
        row.append(btn('Oír', () => playMedia(line.audio), { iconName: 'play' }),
          iconBtn('trash', 'Borrar grabación', () => { db.deleteMedia(line.audio); line.audio = null; persist(script, true); refresh(); rebuild(); }));
      }
      body.append(section('Tu grabación de esta línea', row,
        h('p', { class: 'hint' }, 'Si la grabas, el lector usará tu grabación en vez de la voz sintética. Se guarda solo en este dispositivo.')));
    }

    // --- Comentarios
    const comments = h('div', { class: 'comments' });
    (line.comments || []).forEach((c) => {
      comments.append(h('div', { class: 'comment' },
        icon(c.kind === 'text' ? 'comment' : (c.kind === 'audio' ? 'wave' : 'video'), 16),
        h('div', { class: 'comment-body' },
          h('span', null, c.kind === 'text' ? c.text : (c.kind === 'audio' ? 'Nota de voz' : 'Comentario en video')),
          h('small', null, fmtDate(c.date))),
        c.file ? iconBtn('play', 'Reproducir', () => playMedia(c.file, c.kind)) : null,
        iconBtn('trash', 'Borrar comentario', () => {
          if (c.file) db.deleteMedia(c.file);
          line.comments = line.comments.filter((x) => x.id !== c.id);
          persist(script, true); refresh(); rebuild();
        })));
    });
    const commentInput = h('input', { type: 'text', placeholder: 'Escribe un comentario' });
    const addText = () => {
      const text = commentInput.value.trim();
      if (!text) return;
      line.comments = (line.comments || []).concat({ id: uid(), kind: 'text', text, file: null, date: Date.now() });
      persist(script, true); refresh(); rebuild();
    };
    commentInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') addText(); });
    const voiceBtn = recordingSupported() ? btn('Nota de voz', async () => {
      if (commentCapture && commentCapture.recording) {
        const result = await commentCapture.stop();
        commentCapture = null;
        if (result) {
          const name = uid() + '.' + extensionFor(result.blob.type);
          await db.putMedia(name, result.blob);
          line.comments = (line.comments || []).concat({ id: uid(), kind: 'audio', text: '', file: name, date: Date.now() });
          persist(script, true); refresh();
        }
        rebuild();
        return;
      }
      try {
        commentCapture = new Capture('audio');
        await commentCapture.open();
        commentCapture.start();
        voiceBtn.classList.add('recording');
        voiceBtn.querySelector('span').textContent = 'Detener nota';
      } catch (e) {
        commentCapture = null;
        toast('No hay permiso para usar el micrófono.', 'err');
      }
    }, { iconName: 'mic' }) : null;
    body.append(section('Comentarios', comments,
      h('div', { class: 'inline-form' }, commentInput, btn('Añadir', addText)),
      h('div', { class: 'btn-row' }, voiceBtn,
        recordingSupported() ? btn('Video', () => openVideoComment(script, scene, line), { iconName: 'video' }) : null)));

    // --- Acciones
    const index = scene.lines.indexOf(line);
    body.append(section('Más acciones', h('div', { class: 'btn-col' },
      btn('Ensayar desde aquí', () => startRehearsal(script, scene, index), { iconName: 'play' }),
      line.kind === 'dialogue' ? btn('Practicar como monólogo', () => startMonologue(script, line.text, line.character), { iconName: 'monologue' }) : null,
      btn('Insertar línea debajo', () => {
        const next = newLine(line.character, '', line.kind);
        scene.lines.splice(index + 1, 0, next);
        persist(script, true); render(); openLineSheet(script, scene, next);
      }, { iconName: 'plus' }),
      index > 0 ? btn('Dividir escena aquí', () => {
        const moved = scene.lines.splice(index);
        const ns = newScene(scene.title + ' (cont.)', moved);
        script.scenes.splice(script.scenes.indexOf(scene) + 1, 0, ns);
        persist(script, true); closeSheet(); render();
        toast('Escena dividida.', 'ok');
      }, { iconName: 'split' }) : null,
      confirmButton('Eliminar línea', () => {
        for (const f of mediaFilesOfLine(line)) db.deleteMedia(f);
        scene.lines.splice(scene.lines.indexOf(line), 1);
        persist(script, true); closeSheet(); render();
      }))));
  }, cleanup);
}

async function playMedia(name, kind = 'audio') {
  const blob = await getClip(name);
  if (!blob) { toast('No encontré la grabación.', 'err'); return; }
  const url = URL.createObjectURL(blob);
  if (kind === 'video') {
    const video = h('video', { src: url, controls: true, playsinline: true, class: 'video' });
    openSheet('Comentario en video', (body) => { body.append(video); }, () => { video.pause(); URL.revokeObjectURL(url); });
    video.play().catch(() => {});
    return;
  }
  reader.stop();
  const a = new Audio(url);
  a.onended = () => URL.revokeObjectURL(url);
  a.play().catch(() => toast('No pude reproducir la grabación.', 'err'));
}

function openVideoComment(script, scene, line) {
  const capture = new Capture('video');
  openSheet('Comentario en video', (body) => {
    const video = h('video', { class: 'video', autoplay: true, playsinline: true, muted: true });
    const status = h('p', { class: 'hint' }, 'Activando la cámara…');
    const recBtn = btn('Grabar', async () => {
      if (capture.recording) {
        const result = await capture.stop();
        if (result) {
          const name = uid() + '.' + extensionFor(result.blob.type);
          await db.putMedia(name, result.blob);
          line.comments = (line.comments || []).concat({ id: uid(), kind: 'video', text: '', file: name, date: Date.now() });
          persist(script, true);
          toast('Comentario en video guardado.', 'ok');
        }
        closeSheet();
        render();
        openLineSheet(script, scene, line);
        return;
      }
      capture.start();
      recBtn.classList.add('recording');
      recBtn.querySelector('span').textContent = 'Detener y guardar';
      status.textContent = 'Grabando…';
    }, { kind: 'primary', iconName: 'record', extra: { disabled: true } });
    body.append(video, status, h('div', { class: 'btn-row' }, recBtn));
    capture.open(video).then(() => {
      status.textContent = 'Listo para grabar.';
      recBtn.disabled = false;
    }).catch(() => {
      status.textContent = 'No hay permiso para usar la cámara. Puedes darlo en los ajustes del navegador.';
    });
  }, () => capture.close());
}

// ---------------------------------------------------------------- Personajes

function openCharacters(script) {
  openSheet('Voces y personajes', (body, rebuild) => {
    const voices = spanishVoices();
    body.append(h('p', { class: 'hint' }, 'Marca quién eres tú. A los demás puedes darles un color, un género y una voz. Con «Automática», a las mujeres les toca una voz femenina y a los hombres una masculina.'));
    for (const c of script.characters) {
      const available = regionalVoices(voices, c.accent);
      const lines = script.scenes.flatMap(s => s.lines).filter(l => l.kind === 'dialogue' && l.character === c.name);
      const prepared = lines.filter(l => l.audio).length;
      const auto = guessGender(c.name);
      const autoLabel = auto ? (auto === 'mujer' ? 'mujer' : 'hombre') : 'sin definir';
      body.append(h('div', { class: 'char-card' },
        h('div', { class: 'char-card-head' },
          h('span', { class: 'char', style: { color: HIGHLIGHTS[c.color], borderColor: HIGHLIGHTS[c.color] } }, c.name),
          h('label', { class: 'check' },
            h('input', {
              type: 'checkbox', checked: script.myCharacters.includes(c.name),
              onchange: (e) => {
                script.myCharacters = script.myCharacters.filter((n) => n !== c.name);
                if (e.target.checked) script.myCharacters.push(c.name);
                persist(script, true); render();
              },
            }), 'Soy yo'),
          iconBtn('speaker', 'Probar la voz', () => {
            reader.unlock();
            reader.say('Hola, soy ' + c.name.charAt(0) + c.name.slice(1).toLowerCase() + '. ¿Ensayamos la escena?', { character: c, settings: settings() });
          })),
        h('div', { class: 'char-card-fields' },
          field('Color', select(HL_KEYS.map((k) => [k, k[0].toUpperCase() + k.slice(1)]), c.color, (v) => { c.color = v; persist(script, true); render(); rebuild(); })),
          field('Género', select([['', 'Auto: ' + autoLabel], ['mujer', 'Mujer'], ['hombre', 'Hombre'], ['otro', 'Sin definir']], c.gender || '', (v) => { c.gender = v || null; persist(script, true); })),
          field('Voz Supertonic', select([['','Automática'],...['F1','F2','F3','F4','F5','M1','M2','M3','M4','M5'].map(v=>[v,v])], c.supertonicVoice || '', v=>{c.supertonicVoice=v||null;persist(script,true);})),
          field('Calidad Supertonic', select([['4','4 pasos'],['8','8 pasos'],['16','16 pasos']], String(c.supertonicSteps||8),v=>{c.supertonicSteps=Number(v);persist(script,true);})),
          field('Velocidad Supertonic',range(c.supertonicSpeed||1,.7,1.4,.05,v=>{c.supertonicSpeed=v;persist(script,true);})),
          field('Acento preferido', select([['', 'Automático'], ['latam', 'Latinoamericano'], ['es', 'Español de España']], c.accent || '', v => { c.accent = v || null; c.voice = null; persist(script, true); rebuild(); })),
          field('Voz del navegador', select([['', 'Automática según género']].concat(available.map(v => [v.voiceURI, voiceLabel(v)])), c.voice || '', v => { c.voice = v || null; persist(script, true); })),
          !available.length ? h('p', { class: 'hint warn' }, 'No hay una voz de este acento instalada. La lectura automática usará otra voz disponible.') : null),
        h('p', { class: 'hint' }, 'Motor del ensayo: '+(settings().voiceEngine==='native'?'voz convencional':'Supertonic 3 automático')+'; los audios preparados tienen prioridad. ' + prepared + ' de ' + lines.length + ' parlamentos con audio guardado.'),
        btn('Preparar todos sus parlamentos', () => prepareVoices(script, lines, 'Preparar voz de '+c.name), {iconName:'speaker'}),
        h('a', { href: 'laboratorio-voces.html', target: '_blank', rel: 'noopener' }, 'Probar Supertonic 3 en el laboratorio'),
        h('p', { class: 'hint' }, 'Supertonic genera automáticamente durante el ensayo. Puedes preparar y aprobar audios antes si deseas controlar la interpretación.')));
    }
    const nameInput = h('input', { type: 'text', placeholder: 'Nombre del personaje' });
    body.append(h('div', { class: 'inline-form' }, nameInput, btn('Añadir', () => {
      const name = nameInput.value.trim().toUpperCase();
      if (!name || script.characters.some((c) => c.name === name)) return;
      script.characters.push({ name, color: HL_KEYS[script.characters.length % HL_KEYS.length], gender: null, voice: null });
      persist(script, true); rebuild();
    })));
    if (!voices.length) {
      body.append(h('p', { class: 'hint warn' }, 'Este navegador no tiene voces en español. La app leerá con la voz que tenga disponible.'));
    }
  });
}

// ---------------------------------------------------------------- Tomas

function openTakes(script, scene) {
  let audio = null;
  openSheet('Tomas de la escena', (body, rebuild) => {
    const takes = scene.takes || [];
    if (!takes.length) {
      body.append(h('p', { class: 'hint' }, 'Aún no hay tomas. Activa «Grabar toma» al ensayar la escena: cada ensayo queda guardado como una versión nueva.'));
      return;
    }
    for (const take of [...takes].reverse()) {
      body.append(h('div', { class: 'take' },
        iconBtn('play', 'Reproducir toma', async () => {
          if (audio) audio.pause();
          const blob = await getClip(take.file);
          if (!blob) { toast('No encontré la grabación.', 'err'); return; }
          audio = new Audio(URL.createObjectURL(blob));
          audio.play().catch(() => {});
        }),
        h('div', { class: 'take-body' }, h('strong', null, take.name), h('small', null, fmtDuration(take.duration))),
        iconBtn('share', 'Guardar o compartir', async () => {
          const blob = await getClip(take.file);
          if (blob) saveFile(blob, take.name.replace(/[\\/:*?"<>|,]+/g, '') + '.' + extensionFor(blob.type), { preferShare: true });
        }),
        iconBtn('trash', 'Borrar toma', () => {
          db.deleteMedia(take.file);
          scene.takes = scene.takes.filter((t) => t.id !== take.id);
          persist(script, true); rebuild(); render();
        })));
    }
    body.append(btn('Detener reproducción', () => { if (audio) audio.pause(); }, { iconName: 'stop' }));
  }, () => { if (audio) audio.pause(); });
}

// ---------------------------------------------------------------- Ajustes

function openSettings() {
  openSheet('Ajustes', (body, rebuild) => {
    const s = settings();
    const voices = spanishVoices();
    const locales = ['es-ES', 'es-MX', 'es-US', 'es-AR', 'es-CL', 'es-CO', 'es-PE', 'es-VE', 'es-UY', 'es-419'];
    if (!locales.includes(s.locale)) locales.unshift(s.locale);
    let names = null;
    try { names = new Intl.DisplayNames(['es'], { type: 'language' }); } catch (e) { /* viejo */ }
    body.append(
      section('Lector (los demás personajes)',
        field('Motor de voz del ensayo', select([['supertonic','Supertonic 3 (neuronal local)'],['native','Voz convencional']], s.voiceEngine || 'supertonic', v=>updateSettings({voiceEngine:v})), 'Las interpretaciones guardadas tienen prioridad. Supertonic genera automáticamente los parlamentos restantes.'),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: s.expressive, onchange: (e) => updateSettings({ expressive: e.target.checked }) }),
          'Lectura expresiva: entonación según la puntuación y las acotaciones'),
        field('Voz del narrador y de personajes sin género', select([['', 'Automática']].concat(voices.map((v) => [v.voiceURI, voiceLabel(v)])), s.defaultVoice, (v) => updateSettings({ defaultVoice: v }))),
        field('Volumen', range(s.volume, 0, 1, 0.05, (v) => updateSettings({ volume: v }))),
        field('Tono', range(s.pitch, 0.5, 1.6, 0.05, (v) => updateSettings({ pitch: v }))),
        field('Velocidad', range(s.speed, 0.6, 1.6, 0.05, (v) => updateSettings({ speed: v }))),
        h('div', { class: 'btn-row' },
          btn('Probar', () => { reader.unlock(); reader.say('Ser o no ser… esa es la cuestión. ¿Qué es más noble para el alma? ¡Morir, dormir!', { settings: settings() }); }, { iconName: 'speaker' }),
          btn('Escuchar todos los tonos', () => { reader.unlock(); reader.demoTones(Object.entries(TONES).map(([k, t]) => [k, t.label]), settings); }, { iconName: 'list' }),
          btn('Detener', () => reader.stop(), { iconName: 'stop' }))),
      section('Ensayo',
        field('Idioma de tu voz', select(locales.map((l) => [l, names ? (names.of(l) || l) : l]), s.locale, (v) => updateSettings({ locale: v }))),
        field('Cómo sabe la app que terminaste', select([['voz', 'Escuchar mi voz'], ['tiempo', 'Pausa con tiempo']], s.cueMode, (v) => updateSettings({ cueMode: v }))),
        field('Apuntador automático', select([['0','Desactivado'],['5','5 segundos'],['10','10 segundos'],['15','15 segundos'],['20','20 segundos']],String(s.promptDelay||0),v=>updateSettings({promptDelay:Number(v)})), 'Muestra tres palabras si no cambia el texto reconocido. No interrumpe ni adelanta el ensayo.'),
      field('Duración de la pausa con tiempo', range(s.timedFactor, 0.5, 2.5, 0.1, (v) => updateSettings({ timedFactor: v }))),
        rangeField('Espera antes de responder', s.cueDelay ?? 1.2, 0.5, 4, 0.1, v=>v.toFixed(1)+' s', v=>updateSettings({cueDelay:v}), 'Pausa tras detectar el final de tu parlamento.'),
        rangeField('Exigencia', s.strictness, 0.3, 0.95, 0.05, (v) => Math.round(v * 100) + ' %', (v) => updateSettings({ strictness: v }),
          'Porcentaje de palabras de tu línea que debes decir, además de las últimas tres en orden, para que la app siga.'),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: s.readDirections, onchange: (e) => updateSettings({ readDirections: e.target.checked }) }),
          'Leer las acotaciones en voz alta')),
      section('Copia de seguridad',
        h('p', { class: 'hint' }, 'Guarda todos tus guiones (sin grabaciones) en un archivo. Para recuperarlos, ábrelo con «Abrir guion compartido».'),
        btn('Guardar copia', backupAll, { iconName: 'download' })),
      section('Instalar en el teléfono',
        h('p', { class: 'hint' }, isIOS
          ? 'En Safari: botón Compartir › «Añadir a pantalla de inicio». Así queda como una app y tus guiones no se borran.'
          : 'En Chrome: menú ⋮ › «Instalar app» o «Añadir a pantalla de inicio».'),
        h('p', { class: 'hint' }, 'Voces: el lector usa las voces que tenga tu teléfono. Para que suenen mejor, descarga voces en español en los ajustes de voz del sistema.')),
      section('Acerca de', h('p', { class: 'hint' }, 'Mis líneas · versión web. Tus guiones y grabaciones se guardan solo en este dispositivo. El reconocimiento de voz lo hace el navegador (Google o Apple) y necesita internet.')));
  });
}

async function backupAll() {
  const payload = { format: 'mislineas-backup', version: 1, date: Date.now(), scripts: state.scripts.map(portableScript) };
  const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
  const d = new Date();
  const name = `mis-lineas-copia-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;
  const result = await saveFile(blob, name, { preferShare: isIOS });
  if (result === 'downloaded') toast('Copia guardada en Descargas.', 'ok');
}

// ================================================================ Ensayo de escena

async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen');
  } catch (e) { wakeLock = null; }
}

function releaseWakeLock() {
  if (wakeLock) { try { wakeLock.release(); } catch (e) { /* ya liberado */ } }
  wakeLock = null;
}

function startRehearsal(script, scene, startIndex) {
  closeSheet();
  reader.stop();
  state.session = new RehearsalSession({
    script, scene, startIndex, reader,
    getSettings: settings,
    getClip,
    onUpdate: () => updateRehearsal(),
    onTake: async ({ blob, duration }) => {
      const name = uid() + '.' + extensionFor(blob.type);
      await db.putMedia(name, blob);
      scene.takes = scene.takes || [];
      scene.takes.push({ id: uid(), name: 'Toma del ' + fmtDate(Date.now()), file: name, duration });
      persist(script, true);
      toast('Toma guardada. Escúchala en «Tomas».', 'ok');
    },
  });
  go('rehearsal');
}

let rehearsalRefs = null;

function rehearsalScreen() {
  const s = state.session;
  if (!s) { state.view = 'scene'; return sceneScreen(); }
  const lineEls = s.lines.map((line, i) => {
    const mine = s.isMine(line);
    const info = characterOf(s.script, line.character);
    const color = info ? HIGHLIGHTS[info.color] : '#98A1C8';
    const text = h('div', { class: 'r-text' });
    const scoreEl = h('span', { class: 'r-score' });
    const el = h('div', {
      class: 'r-line ' + line.kind + (mine ? ' mine' : ''),
      ondblclick: () => s.jump(i),
    },
    line.beatBefore ? h('div', { class: 'beat' }, h('span', null, 'BEAT')) : null,
    line.kind === 'dialogue' ? h('div', { class: 'line-head' },
      h('span', { class: 'char', style: mine ? { background: color, color: '#10142A' } : { color, borderColor: color } }, line.character),
      mine ? h('span', { class: 'tu' }, 'TÚ') : null, scoreEl) : null,
    text);
    return { el, text, scoreEl, line, mine };
  });
  const card = h('div', { class: 'r-card-host' });
  const status = h('div', { class: 'r-status', role: 'status', 'aria-live': 'polite' });
  const pauseBtn = iconBtn('pause', 'Pausa', () => s.togglePause(), { class: 'iconbtn big' });
  const promptBtn=btn('Apuntador',()=>s.showPrompt(),{iconName:'note'});
  const promptHost=h('div',{class:'hint',role:'status','aria-live':'polite'});
  const loopBtn = h('button', {
    type: 'button', class: 'toggle', 'aria-pressed': String(s.loopLine),
    onclick: () => { s.loopLine = !s.loopLine; loopBtn.setAttribute('aria-pressed', String(s.loopLine)); loopBtn.classList.toggle('on', s.loopLine); },
  }, icon('repeat', 16), h('span', null, 'Repetir línea'));
  const visHost = h('div', { class: 'r-vis' });
  const controls = h('div', { class: 'r-controls' },
    iconBtn('prev', 'Línea anterior', () => s.previous(), { class: 'iconbtn big' }),
    iconBtn('redo', 'Repetir esta línea', () => s.repeatLine(), { class: 'iconbtn big' }),
    pauseBtn,
    h('button', { type: 'button', class: 'btn primary next-btn', onclick: () => s.next() }, h('span', null, 'Siguiente'), icon('next', 18)));
  const stage = h('div', { class: 'r-stage' }, lineEls.map((x) => x.el), h('div', { class: 'r-spacer' }));
  const root = h('div', { class: 'screen rehearsal' },
    h('header', { class: 'topbar' },
      iconBtn('close', 'Cerrar ensayo', goBack),
      h('div', { class: 'topbar-title' }, h('h1', null, s.scene.title),
        h('p', null, s.script.myCharacters.length ? 'Tú eres ' + s.script.myCharacters.join(', ') : 'Sin personaje: la app lee todo')),
      iconBtn('settings', 'Voz del lector', openReaderQuick)),
    h('div', { class: 'r-toolbar' }, visHost, loopBtn),
    stage,
    card,
    h('footer', { class: 'r-footer' }, promptHost, status, promptBtn, controls));
  rehearsalRefs = { lineEls, card, status, pauseBtn, promptBtn, promptHost, visHost, controls, stage, lastIndex: -1, lastVis: null, lastPhase: null };
  setTimeout(() => updateRehearsal(), 0);
  return root;
}

function openReaderQuick() {
  openSheet('Lector', (body) => {
    const s = settings();
    body.append(
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: s.expressive, onchange: (e) => updateSettings({ expressive: e.target.checked }) }), 'Lectura expresiva'),
      field('Volumen', range(s.volume, 0, 1, 0.05, (v) => updateSettings({ volume: v }))),
      field('Tono', range(s.pitch, 0.5, 1.6, 0.05, (v) => updateSettings({ pitch: v }))),
      field('Velocidad', range(s.speed, 0.6, 1.6, 0.05, (v) => updateSettings({ speed: v }))),
      field('Apuntador automático', select([['0','Desactivado'],['5','5 segundos'],['10','10 segundos'],['15','15 segundos'],['20','20 segundos']], String(s.promptDelay||0), v=>{updateSettings({promptDelay:Number(v)}); if(state.session?.phase==='listening')state.session.schedulePrompt();}), 'Muestra hasta tres palabras sin interrumpir el ensayo.'),
      field('Duración de la pausa con tiempo', range(s.timedFactor, 0.5, 2.5, 0.1, (v) => updateSettings({ timedFactor: v }))),
      rangeField('Espera antes de responder', s.cueDelay ?? 1.2, 0.5, 4, 0.1, v=>v.toFixed(1)+' s', v=>updateSettings({cueDelay:v})),
      field('Exigencia', range(s.strictness, 0.3, 0.95, 0.05, (v) => updateSettings({ strictness: v })), 'Más alto: tienes que decir más palabras exactas para que la app siga.'));
  });
}

function updateRehearsal() {
  const s = state.session;
  const r = rehearsalRefs;
  if (!s || !r || state.view !== 'rehearsal') return;
  const vis = settings().visibility;
  const active = s.phase !== 'ready' && s.phase !== 'finished';

  if (r.lastVis !== vis) {
    r.visHost.replaceChildren(segmented(VISIBILITY, vis, (v) => { updateSettings({ visibility: v }); r.lastIndex = -1; updateRehearsal(); }, 'Cómo se ven tus líneas'));
  }

  const indexChanged = r.lastIndex !== s.index || r.lastVis !== vis || r.lastPhase !== s.phase;
  r.lineEls.forEach((x, i) => {
    const isCurrent = active && i === s.index;
    if (indexChanged || isCurrent) {
      x.el.classList.toggle('current', isCurrent);
      x.el.classList.toggle('past', i < s.index);
      if (x.line.kind === 'direction' || !x.mine) {
        if (!x.text.textContent) x.text.textContent = x.line.text;
      } else if (isCurrent) {
        renderWords(x.text, x.line.text, { matched: s.phase === 'listening' || s.phase === 'reading' ? s.matched : null, visibility: vis, reveal: false });
      } else if (i < s.index && s.matchedByLine[x.line.id]) {
        renderWords(x.text, x.line.text, { matched: s.matchedByLine[x.line.id], reveal: true });
      } else {
        renderWords(x.text, x.line.text, { visibility: vis, reveal: false });
      }
      const sc = s.results[x.line.id];
      if (x.scoreEl) {
        x.scoreEl.textContent = sc !== undefined ? Math.round(sc * 100) + ' %' : '';
        x.scoreEl.className = 'r-score ' + (sc === undefined ? '' : sc >= 0.8 ? 'good' : sc >= 0.5 ? 'mid' : 'low');
      }
    }
  });
  if (r.lastIndex !== s.index && active) {
    const cur = r.lineEls[s.index];
    if (cur) cur.el.scrollIntoView({ block: 'center', behavior: r.lastIndex === -1 ? 'auto' : 'smooth' });
  }
  r.lastIndex = s.index;
  r.lastVis = vis;

  // Tarjeta de inicio o resumen
  if (r.lastPhase !== s.phase && (s.phase === 'ready' || s.phase === 'finished' || r.lastPhase === 'ready' || r.lastPhase === 'finished')) {
    r.card.replaceChildren();
    if (s.phase === 'ready') r.card.append(startCard(s));
    if (s.phase === 'finished') r.card.append(summaryCard(s));
    r.card.classList.toggle('show', s.phase === 'ready' || s.phase === 'finished');
  }
  r.lastPhase = s.phase;

  // Barra inferior
  r.controls.classList.toggle('disabled', !active);
  r.controls.querySelectorAll('button').forEach((b) => { b.disabled = !active; });
  r.pauseBtn.replaceChildren(icon(s.phase === 'paused' ? 'play' : 'pause'));
  r.pauseBtn.setAttribute('aria-label', s.phase === 'paused' ? 'Continuar' : 'Pausa');
  const line = s.lines[s.index];
  r.promptBtn.disabled = !line || !s.isMine(line) || !['listening','waiting'].includes(s.phase);
  r.promptHost.textContent = s.promptText ? 'Apuntador: '+s.promptText : '';
  let statusNodes;
  if (s.error) {
    statusNodes = [h('span', { class: 'warn' }, s.error)];
  } else if (s.phase === 'listening') {
    statusNodes = [h('span', { class: 'mic-dot' }), h('span', { class: 'heard' }, s.heard || s.listenStatus || 'Te escucho: di tu línea')];
  } else if (s.phase === 'waiting') {
    statusNodes = [h('span', { class: 'comedy' }, 'Tu turno'), h('progress', { max: 1, value: s.timedProgress })];
  } else if (s.phase === 'reading' && line) {
    statusNodes = [h('span', { class: 'tragedy' }, line.kind === 'direction' ? 'Acotación' : (s.isMine(line) ? '¡Bien!' : 'Habla ' + line.character + '…'))];
  } else if (s.phase === 'paused') {
    statusNodes = [h('span', { class: 'muted' }, 'En pausa')];
  } else {
    statusNodes = [];
  }
  r.status.replaceChildren(...statusNodes);
}

function startCard(s) {
  const voice = Listener.supported;
  const opts = h('div', { class: 'card-opts' });
  const renderOpts = () => {
    opts.replaceChildren(
      segmented([['voz', 'Escuchar mi voz'], ['tiempo', 'Pausa con tiempo']], s.cueMode, (v) => { s.cueMode = v; updateSettings({ cueMode: v }); renderOpts(); }, 'Cómo sabe la app que terminaste'),
      h('p', { class: 'hint' }, s.cueMode === 'voz'
        ? (voice ? 'La app escucha tu voz y, cuando reconoce el final de tu línea, espera la pausa configurada y sigue sola. Lo que dices bien se pone en verde.'
          : 'Este navegador no reconoce la voz: se usará la pausa con tiempo. Prueba con Chrome o Safari.')
        : 'La app deja una pausa del largo de tu línea y luego sigue. Ajusta la duración en el botón ⚙.'),
      recordingSupported() ? h('label', { class: 'check' },
        h('input', { type: 'checkbox', checked: s.recordTake, onchange: (e) => { s.recordTake = e.target.checked; } }),
        'Grabar toma (se guarda como una versión nueva de la escena)') : null);
  };
  renderOpts();
  return h('div', { class: 'r-card' },
    logo(56),
    h('h2', null, '¿Lista, listo?'),
    opts,
    btn('Comenzar', () => { reader.unlock(); requestWakeLock(); s.start(); }, { kind: 'primary big', iconName: 'play' }),
    h('p', { class: 'hint small' }, 'En computador: espacio = siguiente · ← = anterior · P = pausa · Esc = salir.'));
}

function summaryCard(s) {
  releaseWakeLock();
  const avg = s.averageScore;
  const stats=s.practiceStats||{};
  const totals=Object.values(stats).reduce((a,x)=>({manual:a.manual+x.manual,automatic:a.automatic+x.automatic,repeats:a.repeats+x.repeats,skips:a.skips+x.skips}),{manual:0,automatic:0,repeats:0,skips:0});
  const practice=h('div',{class:'summary-list'},h('h3',null,'Registro de práctica'),
    h('p',null,'Ayudas solicitadas: '+totals.manual+' · Avisos automáticos: '+totals.automatic),
    h('p',null,'Repeticiones manuales: '+totals.repeats+' · Avances manuales: '+totals.skips),
    h('p',{class:'hint'},'Los avisos, repeticiones y avances son indicadores para revisar, no pruebas de olvido. La coincidencia depende del reconocimiento de voz.'));
  for(const line of s.myLines){
    const x=stats[line.id];
    if(!x)continue;
    practice.append(h('div',{class:'summary-row'},h('div',null,h('strong',null,line.character),h('p',null,line.text),h('small',null,'Ayudas: '+x.manual+' · Avisos: '+x.automatic+' · Repeticiones: '+x.repeats+' · Avances: '+x.skips)),btn('Practicar',()=>{reader.unlock();requestWakeLock();s.startIndex=s.lines.indexOf(line);s.restart();})));
  }
  const list = h('div', { class: 'summary-list' });
  for (const line of s.myLines) {
    if (s.results[line.id] === undefined) continue;
    const sc = s.results[line.id];
    list.append(h('div', { class: 'summary-row' },
      h('span', { class: 'r-score ' + (sc >= 0.8 ? 'good' : sc >= 0.5 ? 'mid' : 'low') }, Math.round(sc * 100) + ' %'),
      renderWords(h('div', null), line.text, { matched: s.matchedByLine[line.id], reveal: true })));
  }
  return h('div', { class: 'r-card' },
    h('h2', { class: 'curtain' }, '¡Telón!'),
    avg !== null ? h('p', { class: 'strong' }, 'Coincidencia del texto reconocido: ' + Math.round(avg * 100) + ' %') : h('p', null, 'Escena terminada.'),
    avg !== null ? list : null,
    practice,
    h('div', { class: 'btn-row center' },
      btn('Ensayar de nuevo', () => { reader.unlock(); requestWakeLock(); s.restart(); }, { kind: 'primary', iconName: 'redo' }),
      btn('Cerrar', goBack)));
}

document.addEventListener('keydown', (e) => {
  if (document.querySelector('.overlay')) return;
  const tag = (e.target && e.target.tagName) || '';
  if (/INPUT|TEXTAREA|SELECT/.test(tag)) return;
  if (state.view === 'rehearsal' && state.session && state.session.next) {
    const s = state.session;
    if (e.key === ' ') { e.preventDefault(); s.next(); }
    else if (e.key === 'ArrowLeft') s.previous();
    else if (e.key === 'p' || e.key === 'P') s.togglePause();
    else if (e.key === 'Escape') goBack();
  } else if (state.view === 'monologue' && state.session && state.session.toggleListening) {
    if (e.key === ' ') { e.preventDefault(); state.session.toggleListening(); }
    else if (e.key === 'Escape') goBack();
  }
});

// ================================================================ Monólogo

function monologueChooser(script, scene) {
  const mine = scene.lines.filter((l) => isMine(script, l));
  if (!mine.length) {
    toast('Elige primero tu personaje, o toca una línea y usa «Practicar como monólogo».', 'err');
    return;
  }
  openSheet('Monólogo', (body) => {
    body.append(h('p', { class: 'hint' }, 'Para memorizar textos largos. También puedes tocar cualquier línea y elegir «Practicar como monólogo».'),
      h('div', { class: 'btn-col' },
        btn('Todas mis líneas de esta escena', () => startMonologue(script, mine.map((l) => l.text).join(' '), mine[0].character, scene.title), { kind: 'primary' }),
        ...mine.filter((l) => l.text.length > 80).slice(0, 8).map((l) =>
          btn('«' + l.text.slice(0, 60) + '…»', () => startMonologue(script, l.text, l.character)))));
  });
}

function startMonologue(script, text, characterName, title) {
  closeSheet();
  reader.stop();
  state.session = new MonologueSession({
    title: title || characterName,
    text,
    character: characterOf(script, characterName),
    reader,
    getSettings: settings,
    onUpdate: () => updateMonologue(),
  });
  go('monologue');
}

let monologueRefs = null;

function monologueScreen() {
  const s = state.session;
  if (!s) { state.view = 'scene'; return sceneScreen(); }
  const modeHost = h('div', { class: 'm-modes' });
  const explanation = h('p', { class: 'hint' });
  const chunkList = h('ol', { class: 'm-chunks' });
  const practice = h('div', { class: 'm-practice' });
  const root = h('div', { class: 'screen monologue' },
    h('header', { class: 'topbar' },
      iconBtn('close', 'Cerrar monólogo', goBack),
      h('div', { class: 'topbar-title' }, h('h1', null, 'Monólogo'), h('p', null, s.title))),
    h('main', { class: 'content' }, modeHost, explanation, practice,
      h('details', { class: 'm-details' }, h('summary', null, 'Ver fragmentos'), chunkList)));
  monologueRefs = { modeHost, explanation, chunkList, practice };
  setTimeout(() => updateMonologue(), 0);
  return root;
}

function updateMonologue() {
  const s = state.session;
  const r = monologueRefs;
  if (!s || !r || state.view !== 'monologue') return;
  const vis = settings().visibility;
  r.modeHost.replaceChildren(
    segmented(Object.entries(MONOLOGUE_MODES).map(([k, m]) => [k, m.label]), s.mode, (m) => s.setMode(m), 'Modo de práctica'),
    segmented(VISIBILITY, vis, (v) => { updateSettings({ visibility: v }); updateMonologue(); }, 'Cómo se ve el texto'));
  r.explanation.textContent = MONOLOGUE_MODES[s.mode].explanation;
  r.chunkList.replaceChildren(...s.chunks.map((c, i) => h('li', {
    class: (s.mode !== 'fullRun' && s.passed.has(i) ? 'passed ' : '') + (s.mode !== 'fullRun' && i === s.step ? 'current' : ''),
  }, masked(c, vis))));

  if (s.finished) {
    r.practice.replaceChildren(h('div', { class: 'r-card inline' },
      h('h2', { class: 'curtain' }, '¡Lo tienes!'),
      h('p', null, 'Terminaste el modo «' + MONOLOGUE_MODES[s.mode].label + '». Prueba otro modo o dilo de corrido.'),
      btn('Empezar de nuevo', () => s.reset(), { kind: 'primary', iconName: 'redo' })));
    return;
  }
  const reveal = s.lastScore !== null;
  const textEl = renderWords(h('div', { class: 'm-text' + (s.listening ? ' listening' : '') }), s.target, {
    matched: (s.listening || reveal) ? s.matched : null,
    visibility: vis,
    reveal,
    revealFrom: reveal ? null : s.newWordsStart,
  });
  let feedback;
  if (s.error) feedback = h('p', { class: 'warn' }, s.error);
  else if (s.listening) feedback = h('p', { class: 'heard-line' }, h('span', { class: 'mic-dot' }), h('span', null, s.heard || 'Te escucho…'));
  else if (reveal) {
    feedback = s.lastScore >= s.passMark
      ? h('p', { class: 'good' }, Math.round(s.lastScore * 100) + ' %: ¡muy bien! Pasamos al siguiente paso…')
      : h('p', { class: 'bad' }, Math.round(s.lastScore * 100) + ' %: en rojo lo que faltó. Inténtalo otra vez.');
  } else {
    feedback = h('p', { class: 'hint' }, s.mode === 'buildUp' && s.step > 0
      ? 'En amarillo, el fragmento nuevo. Dilo todo desde el principio.'
      : 'Pulsa «Decirlo» y di el texto.');
  }
  r.practice.replaceChildren(
    h('p', { class: 'm-step' }, s.mode === 'fullRun' ? 'Todo el monólogo' : 'Paso ' + (s.step + 1) + ' de ' + s.totalSteps),
    textEl,
    feedback,
    h('div', { class: 'm-controls' },
      iconBtn('prev', 'Paso anterior', () => s.back(), { class: 'iconbtn big', disabled: s.step === 0 }),
      iconBtn('speaker', 'Escuchar el texto', () => { reader.unlock(); s.hear(); }, { class: 'iconbtn big' }),
      h('button', { type: 'button', class: 'btn primary say-btn' + (s.listening ? ' recording' : ''), onclick: () => s.toggleListening() },
        icon(s.listening ? 'check' : 'mic', 20), h('span', null, s.listening ? 'Listo, califícame' : 'Decirlo')),
      iconBtn('next', 'Siguiente paso', () => s.advance(), { class: 'iconbtn big' })),
    rangeField('Para pasar de paso', s.passMark, 0.5, 1, 0.05, (v) => Math.round(v * 100) + ' %', (v) => { s.passMark = v; }));
}

// ================================================================ Inicio

async function init() {
  requestPersistence();
  if ('speechSynthesis' in window) {
    speechSynthesis.getVoices();
    speechSynthesis.addEventListener && speechSynthesis.addEventListener('voiceschanged', () => {});
  }
  try {
    state.scripts = await db.allScripts();
  } catch (e) {
    toast('Este navegador no permite guardar datos (¿modo privado?). Tus guiones no se conservarán.', 'err');
    state.scripts = [];
  }
  const code = findShareCode(location.hash);
  history.replaceState({ view: 'library' }, '', location.pathname + location.search);
  render();
  if (code) receiveCode(code);
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

init();
