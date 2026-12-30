import {uid,meeting} from './core.mjs'
import {append,save,sound} from './db.mjs'
export const clip=(mime,seconds=0)=>({id:uid(),mime,seconds,bytes:0,parts:0})
export function duration(blob){
 return new Promise((resolve,reject)=>{
  const a=new Audio(),url=URL.createObjectURL(blob)
  function finish(){
   const d=a.duration
   clearTimeout(timer);a.onloadedmetadata=a.ondurationchange=a.onerror=null
   a.removeAttribute('src');a.load();URL.revokeObjectURL(url)
   if(Number.isFinite(d)&&d>0)resolve(d)
   else reject(Error('无法读取音频时长。请检查文件或转换成 M4A、MP3、WAV。'))
  }
  const timer=setTimeout(finish,12000)
  a.preload='metadata';a.onerror=finish
  a.onloadedmetadata=()=>{
   if(Number.isFinite(a.duration)&&a.duration>0)finish()
   else{a.ondurationchange=()=>{if(Number.isFinite(a.duration))finish()};a.currentTime=1e9}
  }
  a.src=url
 })
}
export async function imported(file){
 const ext=file.name.split('.').pop().toLowerCase()
 const mime=({m4a:'audio/mp4',mp4:'audio/mp4',mp3:'audio/mpeg',wav:'audio/wav',webm:'audio/webm',ogg:'audio/ogg',flac:'audio/flac',aac:'audio/aac'})[ext]
 if(!mime||!file.size||file.size>120000000)throw Error('请导入 120 MB 内的 M4A、MP3、WAV、AAC、WebM、FLAC 或 OGG。')
 const b=new Blob([await file.arrayBuffer()],{type:mime})
 const m=meeting(file.name.replace(/\.[^.]+$/,'').slice(0,120)||'导入录音','file')
 m.seconds=await duration(b)
 const c=clip(mime,m.seconds);c.sealed=true;c.ext=ext;m.clips=[c]
 await append(m,c,b)
 return m
}
function wave(samples,hz){
 const out=new ArrayBuffer(44+2*samples.length),v=new DataView(out)
 const chars=(offset,str)=>[...str].forEach((c,i)=>v.setUint8(offset+i,c.charCodeAt(0)))
 chars(0,'RIFF');v.setUint32(4,out.byteLength-8,true);chars(8,'WAVEfmt ')
 v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true)
 v.setUint32(24,hz,true);v.setUint32(28,hz*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true)
 chars(36,'data');v.setUint32(40,samples.length*2,true)
 for(let i=0;i<samples.length;i++)v.setInt16(44+i*2,Math.max(-1,Math.min(1,samples[i]))*32767,true)
 return new Blob([out],{type:'audio/wav'})
}
export async function demoMeeting(){
 const m=meeting('晶圆抽检计划讨论','demo'),c=clip('audio/wav',28)
 c.sealed=true;c.ext='wav';m.seconds=28;m.clips=[c];m.marks=[8,16]
 // Short low-level noise ticks at simulated line boundaries. No speech.
 const samples=new Float32Array(8000*28)
 for(let i=0;i<samples.length;i++)if(i%32000<800)samples[i]=(Math.random()-.5)*.15*(1-i%32000/800)
 await append(m,c,wave(samples,8000))
 return m
}
export async function asInput(blob,c){
 if(!c.seconds||!blob.size)throw Error('录音时长或数据异常。')
 if(/audio\/(webm|ogg)|opus/i.test(c.mime)){
  if(c.seconds>1200)throw Error('长 WebM、Opus 或 OGG 请先转成 M4A 再导入。')
  try{
   const ctx=new OfflineAudioContext(1,1,16000)
   const decoded=await ctx.decodeAudioData(await blob.arrayBuffer())
   const mono=new Float32Array(decoded.length)
   for(let i=0;i<decoded.numberOfChannels;i++){
    const data=decoded.getChannelData(i)
    for(let j=0;j<data.length;j++)mono[j]+=data[j]/decoded.numberOfChannels
   }
   return {blob:wave(mono,decoded.sampleRate),seconds:decoded.duration,ext:'wav'}
  }catch{throw Error('分段解码失败，原始数据已保留。请检查录音。')}
 }
 const seconds=await duration(blob)
 return {blob,seconds,ext:c.ext||(/mp4|aac/i.test(c.mime)?'m4a':'wav')}
}
export async function recover(m){
 if(!m.draft)return
 m.clips=m.clips.filter(c=>c.parts)
 for(const c of m.clips)if(!c.sealed){
  try{c.seconds=await duration(await sound(m,c));c.sealed=true;delete c.unusable}
  catch{c.unusable=true;m.warning='中断前有分段无法解码，已保留原始数据。转写会跳过该段，内容不完整，请先备份。'}
 }
 m.seconds=m.clips.reduce((s,c)=>s+c.seconds,0)
 await save(m)
}
export class Capture{
 constructor(m,notify){
  this.m=m;this.notify=notify;this.queue=Promise.resolve();this.state='waiting'
 }
 async start(providedStream){
  if(!navigator.mediaDevices?.getUserMedia||!globalThis.MediaRecorder)throw Error('请用 HTTPS 或本机 localhost 的现代浏览器录音。')
  this.stream=providedStream||await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true}})
  try{
   this.stream.getTracks().forEach(t=>{
    t.onended=()=>this.interrupt('麦克风中断')
    t.onmute=()=>this.interrupt('系统暂停了麦克风')
   })
   this.m.draft=true
   await save(this.m)
   this.begin()
   this.wake()
  }catch(e){this.release();throw e}
 }
 async wake(){try{this.lock=await navigator.wakeLock?.request('screen')}catch{}}
 release(){
  clearTimeout(this.timer)
  this.stream?.getTracks().forEach(t=>{t.onended=t.onmute=null;t.stop()})
  this.lock?.release().catch(()=>{})
 }
 get elapsed(){return this.m.seconds+(this.state==='recording'?(performance.now()-this.tick)/1000:0)}
 begin(){
  const m=this.m
  const mime=['audio/mp4;codecs=mp4a.40.2','audio/mp4','audio/webm;codecs=opus','audio/webm'].find(x=>MediaRecorder.isTypeSupported(x))
  let rec
  try{rec=new MediaRecorder(this.stream,mime?{mimeType:mime,audioBitsPerSecond:56000}:{})}
  catch{rec=new MediaRecorder(this.stream)}
  this.rec=rec
  const c=clip(rec.mimeType||mime||'audio/mp4')
  this.current=c;this.baseline=m.seconds
  this.done=new Promise(r=>{rec.onstop=r})
  rec.ondataavailable=e=>{
   if(!e.data?.size||this.diskError)return
   const elapsed=this.elapsed-this.baseline
   this.queue=this.queue.then(async()=>{
    if(this.diskError)return
    c.seconds=Math.max(c.seconds,elapsed)
    if(e.data.type)c.mime=e.data.type
    await append(m,c,e.data)
   }).catch(()=>{this.diskError=true;this.failure='写入失败，请检查剩余空间。';this.interrupt(this.failure)})
  }
  rec.onerror=()=>this.interrupt('录音器发生错误')
  rec.start(4000);m.clips.push(c)
  this.tick=performance.now();this.state='recording'
  this.timer=setTimeout(()=>this.rotate('next'),60000)
  this.done.then(()=>{if(this.rec===rec&&this.state==='recording')this.interrupt('录音意外结束')})
 }
 flush(){try{if(this.rec?.state==='recording')this.rec.requestData()}catch{}}
 mark(){
  if(this.state!=='recording')return
  this.m.marks.push(this.elapsed);this.flush()
  this.queue=this.queue.then(()=>save(this.m)).catch(()=>this.interrupt('标记未保存，请检查空间。'))
 }
 interrupt(reason){
  this.failure=reason
  if(this.state==='recording')this.rotate('interrupt')
  else if(this.state==='paused'){this.release();this.state='interrupted';this.notify(reason)}
 }
 async rotate(next){
  if(this.state!=='recording')return
  clearTimeout(this.timer)
  const c=this.current,m=this.m
  m.seconds=this.elapsed;c.seconds=m.seconds-this.baseline
  this.state='saving'
  try{
   if(this.rec.state!=='inactive')this.rec.stop()
   let timeout
   await Promise.race([this.done,new Promise((_,rej)=>{timeout=setTimeout(()=>rej(Error()),5000)})]).finally(()=>clearTimeout(timeout))
   await this.queue
   if(!c.parts){m.clips.pop();m.seconds=this.baseline;this.failure||='这一段没有返回数据。'}
   else if(!this.failure)c.sealed=true
   if(this.failure)throw Error()
   await save(m)
   if(next==='next')this.begin()
   else if(next==='pause'){this.state='paused';this.release()}
   else{m.draft=false;await save(m);this.state='finished';this.release()}
   this.notify()
  }catch{
   this.release();this.state='interrupted';m.draft=true
   this.notify(this.failure||'封存分段失败，请恢复已落盘的部分。')
  }
 }
}
