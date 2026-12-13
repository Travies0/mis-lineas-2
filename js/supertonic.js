import {loadTextToSpeech,loadVoiceStyle,writeWavFile} from './vendor/supertonic-helper.js';
const base='https://huggingface.co/Supertone/supertonic-3/resolve/main';
export const VOICES=['M1','M2','M3','M4','M5','F1','F2','F3','F4','F5'];
let engine, backend, queue=Promise.resolve();const styles=new Map();
export function generateSupertonic(text,{voice='F1',steps=8,speed=1,onProgress=()=>{}}={}){
const job=async()=>{if(!VOICES.includes(voice))throw Error('Voz desconocida');if(!text.trim())throw Error('Texto vacío');
if(!engine){for(const provider of (navigator.gpu?['webgpu','wasm']:['wasm'])){try{onProgress('Cargando modelo '+provider+' (primera vez: descarga de varios cientos de MB)');const result=await loadTextToSpeech(base+'/onnx',{executionProviders:[provider],graphOptimizationLevel:'all'},(name,i,n)=>onProgress('Cargando '+name+' '+i+'/'+n));engine=result.textToSpeech;backend=provider;break;}catch(e){if(provider==='wasm')throw e;}}}
if(!styles.has(voice))styles.set(voice,await loadVoiceStyle([base+'/voice_styles/'+voice+'.json']));
const start=performance.now();const {wav,duration}=await engine.call(text,'es',styles.get(voice),Math.max(1,Math.min(16,Number(steps)||8)),Math.max(.7,Math.min(1.4,Number(speed)||1)),.3,(i,n)=>onProgress('Generando '+i+'/'+n));
return {blob:new Blob([writeWavFile(wav.slice(0,Math.floor(duration[0]*engine.sampleRate)),engine.sampleRate)],{type:'audio/wav'}),duration:duration[0],seconds:(performance.now()-start)/1000,backend};};
const p=queue.then(job);queue=p.catch(()=>{});return p;
}
