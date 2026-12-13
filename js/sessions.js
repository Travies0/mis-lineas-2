// Lógica del ensayo de escena y del monólogo (misma lógica que la app de Mac).

import { words, align, score, cueReached, chunks, speakable, tokenize } from './matcher.js';
import { guessGender } from './voices.js';
import { Listener, Capture, recordingSupported } from './audio.js';

export function isMine(script, line) {
  return line.kind === 'dialogue' && script.myCharacters.includes(line.character);
}

export function characterOf(script, name) {
  return script.characters.find((c) => c.name === name) || null;
}

export class RehearsalSession {
  constructor({ script, scene, startIndex, reader, getSettings, getClip, onUpdate, onTake }) {
    this.script = script;
    this.scene = scene;
    this.lines = scene.lines;
    this.startIndex = startIndex || 0;
    this.reader = reader;
    this.getSettings = getSettings;
    this.getClip = getClip;
    this.onUpdate = onUpdate;
    this.onTake = onTake;
    this.listener = new Listener();
    this.index = this.startIndex;
    this.phase = 'ready';
    this.matched = [];
    this.heard = '';
    this.results = {};
    this.matchedByLine = {};
    this.loopLine = false;
    this.recordTake = false;
    this.cueMode = getSettings().cueMode;
    this.timedProgress = 0;
    this.error = '';
    this.token = 0;
    this.timer = null;
    this.cueTimer = null;
    this.neuralCache = new Map();
    this.hintTimer=null; this.promptText='';
    this.listenStatus='';
    this.practiceStats={};
    this.useVoice = true;
    this.capture = null;
  }

  async partnerClip(line, settings) {
    if (line.audio) { const stored = await this.getClip(line.audio); if (stored) return stored; }
    if (settings.voiceEngine === 'native') return null;
    const c=characterOf(this.script,line.character);
    const text=speakable(line.text);
    if (!text.trim()) return null;
    const voice=c?.supertonicVoice || ((c?.gender || guessGender(line.character))==='mujer'?'F1':'M1');
    const steps=c?.supertonicSteps||8, speed=c?.supertonicSpeed||1;
    const vocalScore=line.vocalScore||{};
    const key=JSON.stringify([text,voice,steps,speed,vocalScore.speed,vocalScore.breaks]);
    if(!this.neuralCache.has(key)){
      const job=import('./supertonic.js').then(m=>m.generateScoredSpeech(text,{voice,steps,speed},vocalScore)).then(r=>r.blob);
      this.neuralCache.set(key,job);
      job.catch(()=>{if(this.neuralCache.get(key)===job)this.neuralCache.delete(key);});
    }
    return this.neuralCache.get(key);
  }

  prefetchNextPartner() {
    const s=this.getSettings();
    if(s.voiceEngine==='native')return;
    const line=this.lines.slice(this.index+1).find(l=>l.kind==='dialogue'&&!this.isMine(l));
    if(line)this.partnerClip(line,s).catch(()=>{});
  }

  clearPrompt() {
    clearTimeout(this.hintTimer); this.hintTimer=null; this.promptText='';
  }

  practiceEntry(line) {
    return this.practiceStats[line.id] ||= {manual:0,automatic:0,repeats:0,skips:0};
  }

  showPrompt(source='manual') {
    const line=this.lines[this.index];
    if(!line || !this.isMine(line) || !['listening','waiting'].includes(this.phase)) return;
    const tokens=tokenize(line.text).filter(t=>t.wordIndex!==null);
    let pos=this.matched.lastIndexOf(true)+1;
    if(pos>=tokens.length) pos=Math.max(0,tokens.length-3);
    this.promptText=tokens.slice(pos,pos+3).map(t=>t.display).join(' ');
    if(this.promptText)this.practiceEntry(line)[source==='automatic'?'automatic':'manual']++;
    this.update();
  }

  schedulePrompt() {
    this.clearPrompt();
    const delay=Number(this.getSettings().promptDelay||0);
    if(delay<=0 || this.phase!=='listening') return;
    const token=this.token;
    this.hintTimer=setTimeout(()=>{if(token===this.token&&this.phase==='listening')this.showPrompt('automatic');},delay*1000);
  }

  update() { this.onUpdate(this); }

  isMine(line) { return isMine(this.script, line); }

  get myLines() { return this.lines.filter((l) => this.isMine(l)); }

  get averageScore() {
    const values = Object.values(this.results);
    if (!values.length) return null;
    return values.reduce((a, b) => a + b, 0) / values.length;
  }

  async start() {
    this.error = '';
    this.results = {};
    this.matchedByLine = {};
    this.practiceStats={};
    this.index = this.startIndex;
    this.useVoice = this.cueMode === 'voz';
    if (this.useVoice && !Listener.supported) {
      this.useVoice = false;
      this.error = 'Este navegador no reconoce la voz. Usamos la pausa con tiempo (prueba con Chrome o Safari).';
    }
    this.phase = 'reading';
    this.update();
    if (this.recordTake) {
      if (!recordingSupported()) {
        this.error = 'Este navegador no permite grabar. Ensayamos sin grabar la toma.';
      } else {
        try {
          this.capture = new Capture('audio');
          await this.capture.open();
          this.capture.start();
        } catch (e) {
          this.capture = null;
          this.error = 'No hay permiso para usar el micrófono, así que no se grabará la toma.';
        }
      }
    }
    this.step();
  }

  restart() {
    this.stop();
    this.phase = 'ready';
    this.start();
  }

  togglePause() {
    if (this.phase === 'paused') {
      this.phase = 'reading';
      this.step();
    } else if (this.phase !== 'ready' && this.phase !== 'finished') {
      this.cancelCurrent();
      this.phase = 'paused';
      this.update();
    }
  }

  next() {
    if (this.phase === 'ready' || this.phase === 'finished') return;
    const line=this.lines[this.index];
    if(line&&this.isMine(line))this.practiceEntry(line).skips++;
    this.recordResult();
    this.cancelCurrent();
    this.index += 1;
    if (this.phase === 'paused') this.phase = 'reading';
    this.step();
  }

  previous() {
    if (this.phase === 'ready' || this.phase === 'finished') return;
    this.cancelCurrent();
    this.index = Math.max(0, this.index - 1);
    if (this.phase === 'paused') this.phase = 'reading';
    this.step();
  }

  repeatLine() {
    if (this.phase === 'ready' || this.phase === 'finished') return;
    const line=this.lines[this.index];
    if(line&&this.isMine(line))this.practiceEntry(line).repeats++;
    this.cancelCurrent();
    if (this.phase === 'paused') this.phase = 'reading';
    this.step();
  }

  jump(i) {
    if (this.phase === 'ready' || this.phase === 'finished' || i < 0 || i >= this.lines.length) return;
    this.cancelCurrent();
    this.index = i;
    if (this.phase === 'paused') this.phase = 'reading';
    this.step();
  }

  stop() {
    this.cancelCurrent();
    this.saveTake();
  }

  cancelCurrent() {
    this.clearPrompt(); clearTimeout(this.cueTimer);
    this.token += 1;
    clearInterval(this.timer);
    this.timer = null;
    this.reader.stop();
    this.listener.stop();
  }

  step() {
    this.clearPrompt();
    this.token += 1;
    clearTimeout(this.cueTimer); this.cueTimer=null;
    const token = this.token;
    clearInterval(this.timer);
    this.timer = null;
    this.listener.stop();
    this.matched = [];
    this.heard = '';
    this.timedProgress = 0;
    if (this.index >= this.lines.length) { this.finish(); return; }
    const line = this.lines[this.index];
    const s = this.getSettings();

    if (line.kind === 'direction') {
      this.phase = 'reading';
      this.update();
      if (s.readDirections) {
        this.reader.say(line.text, { id: line.id, settings: s, onEnd: () => this.advance(token) });
      } else {
        setTimeout(() => this.advance(token), 200);
      }
      return;
    }

    if (this.isMine(line)) {
      this.prefetchNextPartner();
      const expected = words(line.text);
      this.matched = new Array(expected.length).fill(false);
      if (this.useVoice) {
        this.phase = 'listening';
        this.listenStatus='Activando micrófono…';
        this.error='';
        this.schedulePrompt();
        this.update();
        this.listener.start({
          lang: s.locale,
          onStatus: status=>{if(token===this.token&&this.phase==='listening'){this.listenStatus=status;this.update();}},
          onText: (text) => {if(token===this.token){this.error='';this.listenStatus='Micrófono activo';this.evaluate(text, expected, token);}},
          onError: (code) => {
            if (token !== this.token) return;
            if (code === 'not-allowed') {
              this.useVoice = false;
              this.error = 'No hay permiso para usar el micrófono. Usamos la pausa con tiempo (puedes darlo en los ajustes del navegador).';
              this.step();
            } else if (['audio-capture','network','language-not-supported'].includes(code)) {
              this.listenStatus='Error de reconocimiento: '+code+' · reintentando';this.update();
            } else if (code === 'stopped') {
              this.error = 'El reconocimiento de voz se detuvo. Avanza con el botón «Siguiente».';
              this.update();
            }
          },
        });
      } else {
        this.phase = 'waiting';
        this.update();
        const duration = Math.max(1.5, expected.length * 0.42) * s.timedFactor * 1000;
        const started = Date.now();
        this.timer = setInterval(() => {
          if (token !== this.token) { clearInterval(this.timer); return; }
          const p = (Date.now() - started) / duration;
          this.timedProgress = Math.min(1, p);
          this.update();
          if (p >= 1) { clearInterval(this.timer); this.advance(token); }
        }, 80);
      }
      return;
    }

    this.phase = 'reading';
    this.update();
    this.partnerClip(line,s).catch(e=>{
      if(token===this.token){this.error='Supertonic no pudo generar esta línea; se usará la voz convencional. '+e.message;this.update();}
      return null;
    }).then((clip) => {
      if (token !== this.token) return;
      this.prefetchNextPartner();
      this.reader.say(line.text, {
        id: line.id,
        character: characterOf(this.script, line.character),
        tone: line.tone,
        clip: clip || null,
        settings: s,
        onEnd: () => this.advance(token),
      });
    });
  }

  evaluate(text, expected, token) {
    if (token !== this.token || this.phase !== 'listening') return;
    if(text!==this.heard) this.schedulePrompt();
    this.heard = text;
    const heardWords = words(text);
    const m = align(expected, heardWords);
    this.matched = m;
    if (cueReached(expected, heardWords, m, this.getSettings().strictness)) {
      this.clearPrompt();
      clearTimeout(this.cueTimer);
      this.cueTimer=setTimeout(()=>{
        if(token!==this.token||this.phase!=='listening')return;
        this.listener.stop();this.recordResult();this.phase='reading';this.update();this.advance(token);
      }, Math.max(250,Number(this.getSettings().cueDelay ?? 1.2)*1000));
    } else {
      clearTimeout(this.cueTimer);this.cueTimer=null;
    }
    this.update();
  }

  recordResult() {
    const line = this.lines[this.index];
    if (!line || !this.isMine(line) || !this.matched.length || !this.useVoice || !this.heard.trim()) return;
    this.results[line.id] = score(this.matched);
    this.matchedByLine[line.id] = this.matched.slice();
  }

  advance(token) {
    if (token !== this.token || this.phase === 'paused') return;
    const line = this.lines[this.index];
    if (!(this.loopLine && line && line.kind === 'dialogue')) this.index += 1;
    this.step();
  }

  finish() {
    this.clearPrompt(); clearTimeout(this.cueTimer);
    this.token += 1;
    this.listener.stop();
    this.saveTake();
    this.phase = 'finished';
    this.update();
  }

  saveTake() {
    const capture = this.capture;
    this.capture = null;
    if (!capture) return;
    capture.stop().then((result) => {
      if (result && result.duration > 1) this.onTake(result);
    });
  }
}

// ---------------------------------------------------------------- Monólogo

export const MONOLOGUE_MODES = {
  buildUp: {
    label: 'Ir sumando',
    explanation: 'Build Up: dices el primer fragmento; luego el primero y el segundo; luego los tres… hasta tener el monólogo completo.',
  },
  chunks: {
    label: 'Por fragmentos',
    explanation: 'Practice Chunks: practicas cada fragmento por separado hasta decirlo bien.',
  },
  fullRun: {
    label: 'De corrido',
    explanation: 'Full Run: el monólogo completo de principio a fin.',
  },
};

export class MonologueSession {
  constructor({ title, text, character, reader, getSettings, onUpdate }) {
    this.title = title;
    this.chunks = chunks(text);
    this.character = character;
    this.reader = reader;
    this.getSettings = getSettings;
    this.onUpdate = onUpdate;
    this.listener = new Listener();
    this.mode = 'buildUp';
    this.step = 0;
    this.matched = [];
    this.heard = '';
    this.listening = false;
    this.lastScore = null;
    this.passed = new Set();
    this.finished = false;
    this.passMark = 0.8;
    this.error = '';
    this.token = 0;
  }

  update() { this.onUpdate(this); }

  get totalSteps() { return this.mode === 'fullRun' ? 1 : this.chunks.length; }

  get target() {
    const i = Math.min(this.step, this.chunks.length - 1);
    if (this.mode === 'buildUp') return this.chunks.slice(0, i + 1).join(' ');
    if (this.mode === 'chunks') return this.chunks[i];
    return this.chunks.join(' ');
  }

  get newWordsStart() {
    if (this.mode !== 'buildUp') return null;
    if (this.step === 0) return 0;
    return words(this.chunks.slice(0, this.step).join(' ')).length;
  }

  setMode(mode) {
    if (mode === this.mode) return;
    this.mode = mode;
    this.reset();
  }

  toggleListening() {
    if (this.listening) this.complete();
    else this.listen();
  }

  listen() {
    this.reader.stop();
    this.error = '';
    this.lastScore = null;
    if (!Listener.supported) {
      this.error = 'Este navegador no reconoce la voz. Prueba con Chrome o Safari.';
      this.update();
      return;
    }
    const expected = words(this.target);
    this.matched = new Array(expected.length).fill(false);
    this.heard = '';
    this.token += 1;
    const t = this.token;
    this.listening = true;
    this.update();
    this.listener.start({
      lang: this.getSettings().locale,
      onText: (text) => this.evaluate(text, expected, t),
      onError: (code) => {
        if (t !== this.token) return;
        this.listening = false;
        this.error = code === 'not-allowed'
          ? 'No hay permiso para usar el micrófono. Puedes darlo en los ajustes del navegador.'
          : 'El reconocimiento de voz se detuvo. Pulsa «Decirlo» otra vez.';
        this.update();
      },
    });
  }

  evaluate(text, expected, t) {
    if (t !== this.token || !this.listening) return;
    this.heard = text;
    const heardWords = words(text);
    const m = align(expected, heardWords);
    this.matched = m;
    if (cueReached(expected, heardWords, m, this.getSettings().strictness)) this.complete();
    else this.update();
  }

  complete() {
    this.token += 1;
    this.listener.stop();
    this.listening = false;
    const s = score(this.matched);
    this.lastScore = s;
    if (s >= this.passMark) {
      this.passed.add(this.step);
      const t = this.token;
      setTimeout(() => { if (this.token === t) this.advance(); }, 1400);
    }
    this.update();
  }

  advance() {
    this.token += 1;
    this.listener.stop();
    this.listening = false;
    if (this.step + 1 < this.totalSteps) {
      this.step += 1;
      this.matched = [];
      this.heard = '';
      this.lastScore = null;
    } else {
      this.finished = true;
    }
    this.update();
  }

  back() {
    this.token += 1;
    this.listener.stop();
    this.listening = false;
    this.step = Math.max(0, this.step - 1);
    this.matched = [];
    this.heard = '';
    this.lastScore = null;
    this.update();
  }

  hear() {
    this.token += 1;
    this.listener.stop();
    this.listening = false;
    this.reader.say(this.target, { character: this.character, settings: this.getSettings() });
    this.update();
  }

  reset() {
    this.token += 1;
    this.listener.stop();
    this.reader.stop();
    this.listening = false;
    this.step = 0;
    this.matched = [];
    this.heard = '';
    this.lastScore = null;
    this.passed = new Set();
    this.finished = false;
    this.update();
  }

  stop() {
    this.token += 1;
    this.listener.stop();
    this.reader.stop();
    this.listening = false;
  }
}
