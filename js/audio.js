// Lector (voz sintética del dispositivo), oído (reconocimiento de voz) y grabadoras.

import { clamp, isAndroid } from './util.js';
import { cast, detectTone, pieces } from './voices.js';

// ---------------------------------------------------------------- Lector

export class Reader {
  constructor(onChange) {
    this.onChange = onChange || (() => {});
    this.gen = 0;
    this.speakingId = null;
    this.loopingId = null;
    this.audio = null;
    this.keep = [];
    this.cancelledAt = 0;
  }

  get available() {
    return 'speechSynthesis' in window;
  }

  /** En iPhone la voz solo suena si la primera lectura nace de un toque del usuario. */
  unlock() {
    if (!this.available) return;
    try {
      const u = new SpeechSynthesisUtterance(' ');
      u.volume = 0;
      speechSynthesis.speak(u);
    } catch (e) { /* sin voz */ }
  }

  say(text, { id = null, character = null, tone = null, clip = null, settings, onEnd } = {}) {
    this.halt();
    const gen = this.gen;
    this.speakingId = id;
    this.onChange();
    const done = () => {
      if (gen !== this.gen) return;
      this.speakingId = null;
      this.onChange();
      if (onEnd) onEnd();
    };
    if (clip) {
      this.playClip(clip, settings, gen, done, () => this.speak(text, character, tone, settings, gen, done));
      return;
    }
    this.speak(text, character, tone, settings, gen, done);
  }

  playClip(blob, settings, gen, done, fallback) {
    const url = URL.createObjectURL(blob);
    const a = new Audio(url);
    this.audio = a;
    a.volume = clamp(settings.volume, 0, 1);
    a.playbackRate = clamp(settings.speed, 0.5, 2);
    const finish = () => { URL.revokeObjectURL(url); if (gen === this.gen) done(); };
    a.onended = finish;
    a.onerror = () => { URL.revokeObjectURL(url); if (gen === this.gen) fallback(); };
    a.play().catch(() => { URL.revokeObjectURL(url); if (gen === this.gen) fallback(); });
  }

  speak(text, character, tone, settings, gen, done) {
    if (!this.available) { setTimeout(done, 400); return; }
    const toneName = tone || (settings.expressive ? detectTone(text) : null) || 'neutral';
    const list = pieces(text, toneName, settings.expressive);
    if (!list.length) { setTimeout(done, 0); return; }
    const { voice, pitch } = cast(character, settings);
    this.keep = [];
    let i = 0;
    const next = () => {
      if (gen !== this.gen) return;
      if (i >= list.length) { done(); return; }
      const p = list[i++];
      const u = new SpeechSynthesisUtterance(p.text);
      if (voice) { u.voice = voice; u.lang = voice.lang; } else { u.lang = settings.locale; }
      u.rate = clamp(settings.speed * p.rate, 0.5, 2.2);
      u.pitch = clamp(settings.pitch * pitch * p.pitch, 0.1, 2);
      u.volume = clamp(settings.volume * p.volume, 0, 1);
      let ended = false;
      // Algunos navegadores no avisan cuando termina la frase: un reloj de seguridad la da por terminada.
      const watchdog = setTimeout(() => finish(), (p.text.length * 140) / u.rate + 4000);
      const finish = () => {
        if (ended) return;
        ended = true;
        clearTimeout(watchdog);
        if (gen !== this.gen) return;
        setTimeout(next, p.pause * 1000);
      };
      u.onend = finish;
      u.onerror = finish;
      this.keep.push(u);
      speechSynthesis.speak(u);
    };
    // Si se acaba de cortar otra voz, se espera un instante: algunos navegadores descartan
    // lo que se pide justo después de cortar.
    const wait = Date.now() - this.cancelledAt < 150 ? 150 : 0;
    setTimeout(next, wait);
  }

  loop(text, opts, settingsFn) {
    this.loopingId = opts.id;
    const id = opts.id;
    this.say(text, Object.assign({}, opts, {
      settings: settingsFn(),
      onEnd: () => {
        if (this.loopingId !== id) return;
        setTimeout(() => {
          if (this.loopingId === id) this.loop(text, opts, settingsFn);
        }, 800);
      },
    }));
    this.onChange();
  }

  /** Lee la misma frase en cada tono, uno tras otro, para comparar. */
  demoTones(tones, getSettings, character = null) {
    const sentence = 'Te esperé toda la tarde, sola, en la cocina. ¿Dónde estabas? No importa… ya da igual.';
    const play = (i) => {
      if (i >= tones.length) return;
      const [key, label] = tones[i];
      this.say(label + '.', {
        character, tone: 'neutral', settings: getSettings(),
        onEnd: () => this.say(sentence, { character, tone: key, settings: getSettings(), onEnd: () => play(i + 1) }),
      });
    };
    play(0);
  }

  stop() {
    this.loopingId = null;
    this.halt();
    this.onChange();
  }

  halt() {
    this.gen += 1;
    this.speakingId = null;
    if (this.available && (speechSynthesis.speaking || speechSynthesis.pending)) {
      try { speechSynthesis.cancel(); } catch (e) { /* nada que cancelar */ }
      this.cancelledAt = Date.now();
    }
    if (this.audio) {
      try { this.audio.pause(); } catch (e) { /* ya detenido */ }
      this.audio = null;
    }
  }
}

// ---------------------------------------------------------------- Oído

export class Listener {
  static get supported() {
    return !!(window.SpeechRecognition || window.webkitSpeechRecognition);
  }

  constructor() {
    this.rec = null;
    this.active = false;
    this.session = 0;
  }

  /**
   * Escucha hasta llamar a stop(). onText recibe todo lo reconocido hasta el momento.
   * onError recibe 'not-allowed' (sin permiso), 'unsupported' o 'stopped'.
   */
  start({ lang, onText, onError, onStatus = ()=>{} }) {
    this.stop();
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { onError('unsupported'); return; }
    this.active = true;
    const s = ++this.session;
    let accumulated = '';
    let emptyRuns = 0;

    const run = () => {
      if (!this.active || s !== this.session) return;
      const rec = new SR();
      this.rec = rec;
      rec.lang = lang;
      rec.interimResults = true;
      // En Android el modo continuo repite frases; ahí se reinicia en cada pausa.
      rec.continuous = !isAndroid;
      rec.maxAlternatives = 1;
      let sessionText = '';
      let gotResult = false;
      let lastError = '';
      let watchdog;
      const current=()=>this.active && s===this.session && this.rec===rec;
      rec.onstart=()=>{if(current())onStatus('Reconocimiento iniciado; esperando micrófono…');};
      rec.onaudiostart=()=>{if(current()){clearTimeout(watchdog);onStatus('Micrófono activo');}};
      rec.onspeechstart=()=>{if(current())onStatus('Voz detectada; esperando transcripción…');};
      rec.onresult = (e) => {
        if (!current()) return;
        clearTimeout(watchdog);
        gotResult = true;
        let text = '';
        for (let i = 0; i < e.results.length; i++) text += e.results[i][0].transcript + ' ';
        sessionText = text.trim();
        onText((accumulated + ' ' + sessionText).trim());
      };
      rec.onerror = (e) => {
        if (!current()) return;
        lastError=e.error;
        onStatus('Reconocimiento: '+e.error);
        if (e.error === 'audio-capture' || e.error === 'network' || e.error === 'language-not-supported') {onError(e.error);}
        if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
          this.active = false;
          onError('not-allowed');
        }
      };
      rec.onend = () => {
        clearTimeout(watchdog);
        if (!current()) return;
        accumulated = (accumulated + ' ' + sessionText).trim();
        emptyRuns = gotResult ? 0 : emptyRuns + 1;
        if (emptyRuns > 25) { this.active = false; onError('stopped'); return; }
        setTimeout(run, lastError==='network'?2000:500);
      };
      try {
        onStatus('Activando micrófono…');
        rec.start();
        watchdog=setTimeout(()=>{if(current()){onStatus('Sin señal de inicio; reintentando…');try{rec.abort();}catch(e){}}},8000);
      } catch (err) {
        emptyRuns += 1;
        if (emptyRuns > 25) { this.active = false; onError('stopped'); return; }
        setTimeout(run, 400);
      }
    };
    setTimeout(run,350);
  }

  stop() {
    this.active = false;
    this.session += 1;
    if (this.rec) {
      const rec = this.rec;
      this.rec = null;
      rec.onend = null;
      rec.onresult = null;
      try { rec.abort(); } catch (e) { /* ya detenido */ }
    }
  }
}

// ---------------------------------------------------------------- Grabadoras

export function recordingSupported() {
  return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
}

function pickMime(kind) {
  const options = kind === 'audio'
    ? ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/aac', 'audio/ogg']
    : ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
  if (!window.MediaRecorder || !MediaRecorder.isTypeSupported) return '';
  return options.find((t) => MediaRecorder.isTypeSupported(t)) || '';
}

export function extensionFor(type) {
  if (!type) return 'webm';
  if (type.includes('mp4')) return type.startsWith('video') ? 'mp4' : 'm4a';
  if (type.includes('ogg')) return 'ogg';
  if (type.includes('aac')) return 'aac';
  return 'webm';
}

/** Graba audio o video. Primero `open()` (pide permiso y muestra la cámara), luego `start()` y `stop()`. */
export class Capture {
  constructor(kind) {
    this.kind = kind;
    this.stream = null;
    this.rec = null;
    this.chunks = [];
    this.startedAt = 0;
  }

  async open(videoEl) {
    const constraints = this.kind === 'video'
      ? { video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: true }
      : { audio: true };
    this.stream = await navigator.mediaDevices.getUserMedia(constraints);
    if (videoEl) {
      videoEl.srcObject = this.stream;
      videoEl.muted = true;
      videoEl.setAttribute('playsinline', '');
      try { await videoEl.play(); } catch (e) { /* se muestra igual al tocar */ }
    }
  }

  start() {
    const mime = pickMime(this.kind);
    this.chunks = [];
    this.rec = mime ? new MediaRecorder(this.stream, { mimeType: mime }) : new MediaRecorder(this.stream);
    this.rec.ondataavailable = (e) => { if (e.data && e.data.size) this.chunks.push(e.data); };
    this.rec.start(500);
    this.startedAt = Date.now();
  }

  get recording() {
    return !!(this.rec && this.rec.state === 'recording');
  }

  stop() {
    return new Promise((resolve) => {
      const duration = (Date.now() - this.startedAt) / 1000;
      if (!this.rec || this.rec.state === 'inactive') { this.close(); resolve(null); return; }
      this.rec.onstop = () => {
        const type = this.rec.mimeType || pickMime(this.kind) || (this.kind === 'video' ? 'video/webm' : 'audio/webm');
        const blob = new Blob(this.chunks, { type });
        this.close();
        resolve(blob.size ? { blob, duration } : null);
      };
      this.rec.stop();
    });
  }

  close() {
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }
}
