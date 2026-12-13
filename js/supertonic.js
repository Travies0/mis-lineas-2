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

/** Vocal score: split at selected word boundaries, then insert PCM silence. */
export async function generateScoredSpeech(text, options={}, score={}) {
  const speed=Number(score.speed)||options.speed||1;
  const words=text.trim().split(/\s+/);
  const breaks=(Array.isArray(score.breaks)?score.breaks:[]).filter(x=>Number.isInteger(x.after)&&x.after>0&&x.after<words.length&&Number(x.seconds)>0).sort((a,b)=>a.after-b.after);
  if(!breaks.length)return generateSupertonic(text,{...options,speed});
  const segments=[];let start=0;
  for(const b of breaks){if(b.after<=start)continue;segments.push({text:words.slice(start,b.after).join(' '),pause:Math.min(5,Number(b.seconds))});start=b.after;}
  segments.push({text:words.slice(start).join(' '),pause:0});
  const begun=performance.now(), parts=[];let rate,backend;
  for(let i=0;i<segments.length;i++){
    const part=segments[i];
    const result=await generateSupertonic(part.text,{...options,speed,onProgress:s=>options.onProgress?.('Fragmento '+(i+1)+'/'+segments.length+' · '+s)});
    backend=result.backend;
    const data=new DataView(await result.blob.arrayBuffer());
    let offset=12,fmt=null,pcm=null;
    while(offset+8<=data.byteLength){
      const tag=String.fromCharCode(...new Uint8Array(data.buffer,offset,4)),size=data.getUint32(offset+4,true),p=offset+8;
      if(p+size>data.byteLength)throw Error('WAV incompleto');
      if(tag==='fmt ')fmt={format:data.getUint16(p,true),channels:data.getUint16(p+2,true),rate:data.getUint32(p+4,true),bits:data.getUint16(p+14,true)};
      if(tag==='data')pcm=new Uint8Array(data.buffer,p,size);
      offset=p+size+(size%2);
    }
    if(!fmt||!pcm||fmt.format!==1||fmt.channels!==1||fmt.bits!==16||(rate&&rate!==fmt.rate))throw Error('Formato WAV incompatible');
    rate=fmt.rate;parts.push(pcm);
    if(part.pause)parts.push(new Uint8Array(Math.round(rate*part.pause)*2));
  }
  const size=parts.reduce((n,p)=>n+p.byteLength,0);
  const header=new ArrayBuffer(44),v=new DataView(header);
  const str=(p,s)=>{for(let i=0;i<s.length;i++)v.setUint8(p+i,s.charCodeAt(i));};
  str(0,'RIFF');v.setUint32(4,36+size,true);str(8,'WAVE');str(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,rate,true);v.setUint32(28,rate*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);str(36,'data');v.setUint32(40,size,true);
  return {blob:new Blob([header,...parts],{type:'audio/wav'}),duration:size/(rate*2),seconds:(performance.now()-begun)/1000,backend};
}
