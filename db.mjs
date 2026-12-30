import {month,canReserve,headings,levels,purge} from './core.mjs'
let db
export async function openDB(name='minute-book-v1'){
 db?.close()
 db=await new Promise((resolve,reject)=>{
  const r=indexedDB.open(name,1)
  r.onupgradeneeded=()=>['meetings','audio','prefs','usage'].forEach(k=>r.result.createObjectStore(k))
  r.onsuccess=()=>resolve(r.result)
  r.onerror=()=>reject(r.error)
 })
 db.onversionchange=()=>db.close()
}
function tx(names,mode,run){
 return new Promise((resolve,reject)=>{
  const t=db.transaction(names,mode),s=n=>t.objectStore(n)
  let last
  t.oncomplete=()=>resolve(last?.result)
  t.onabort=()=>reject(t.error||Error('数据未保存，可能没有足够的空间。'))
  try{last=run(s)}catch(e){t.abort();reject(e)}
 })
}
export const get=(store,key)=>tx([store],'readonly',s=>s(store).get(key))
export const all=store=>tx([store],'readonly',s=>s(store).getAll())
export const put=(store,key,value)=>tx([store],'readwrite',s=>s(store).put(value,key))
export const save=m=>put('meetings',m.id,m)
export const usage=async()=>await get('usage',month())||{month:month(),ali:0,sf:0}
export async function reserve(who,sec,hours){
 let accepted=false
 const key=month()
 await tx(['usage'],'readwrite',s=>{
  const table=s('usage'),r=table.get(key)
  r.onsuccess=()=>{
   const u=r.result||{month:key,ali:0,sf:0}
   if(!canReserve(u[who],sec,hours))return
   u[who]+=Math.ceil(sec); table.put(u,key); accepted=true
  }
 })
 return accepted
}
export async function append(m,clip,blob){
 const key=m.id+':'+clip.id+':'+clip.parts
 clip.parts++;clip.bytes+=blob.size
 try{await tx(['meetings','audio'],'readwrite',s=>{
   s('audio').add(blob,key);s('meetings').put(m,m.id)
 })}catch(e){clip.parts--;clip.bytes-=blob.size;throw e}
}
function keys(id,clip){return Array.from({length:clip.parts},(_,i)=>id+':'+clip.id+':'+i)}
export async function sound(m,c){
 const b=await Promise.all(keys(m.id,c).map(k=>get('audio',k)))
 if(!b.length||b.some(p=>!p))throw Error('音频分片缺失，请从备份恢复。')
 return new Blob(b,{type:c.mime})
}
export async function clean(){
 const list=await all('meetings')
 await tx(['meetings','audio'],'readwrite',s=>{
  for(const m of list){
   const clips=m.clips,count=Object.keys(m.trash).length,kept=purge(m)
   if(!kept||!m.clips.length)for(const c of clips)for(const key of keys(m.id,c))s('audio').delete(key)
   if(!kept)s('meetings').delete(m.id)
   else if(count!==Object.keys(m.trash).length)s('meetings').put(m,m.id)
  }
 })
}
async function digest(blob){
 const a=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())
 return Array.from(new Uint8Array(a),v=>v.toString(16).padStart(2,'0')).join('')
}
export async function backup(terms,level){
 const data={version:1,terms,level,meetings:await all('meetings'),usage:await all('usage'),parts:[]}
 const payload=[]
 for(const m of data.meetings)for(const c of m.clips)for(const key of keys(m.id,c)){
  const b=await get('audio',key)
  if(!b)throw Error('备份中止，源音频分片丢失。')
  data.parts.push({size:b.size,hash:await digest(b)})
  payload.push(b)
 }
 const meta=new Blob([JSON.stringify(data)])
 if(meta.size>64000000)throw Error('备份索引超过 64 MB，请先精简会议库。')
 return new Blob(['MNB1'+String(meta.size).padStart(10,'0'),await digest(meta),meta,...payload],{type:'application/octet-stream'})
}
const finite=n=>Number.isFinite(n)&&n>=0
const idOK=v=>typeof v==='string'&&/^[\da-f-]{36}$/i.test(v)
function check(ok){if(!ok)throw Error('备份不完整或格式不支持，未写入。')}
function validate(m){
 check(idOK(m.id)&&typeof m.title==='string'&&['demo','mic','file'].includes(m.source)&&finite(m.seconds)&&finite(m.created))
 check((!m.warning||typeof m.warning==='string')&&m.trash&&Object.entries(m.trash).every(([k,d])=>['audio','notes','all'].includes(k)&&finite(d)))
 check(Array.isArray(m.marks)&&m.marks.every(finite)&&Array.isArray(m.clips)&&Array.isArray(m.lines)&&Array.isArray(m.versions))
 for(const c of m.clips)check(idOK(c.id)&&Number.isInteger(c.parts)&&c.parts>=0&&c.parts<100000&&finite(c.seconds)&&finite(c.bytes)&&/^audio\/[\w.+-]+(?:;[\w =.,\-"]+)?$/i.test(c.mime))
 if(m.partial)check(Array.isArray(m.partial)&&m.partial.every(a=>Array.isArray(a)&&a.every(l=>typeof l.text==='string'&&finite(l.at))))
 for(const l of m.lines)check(finite(l.at)&&Number.isInteger(l.id)&&typeof l.text==='string'&&(!l.raw||typeof l.raw==='string'))
 for(const v of m.versions){
  check(Object.hasOwn(levels,v.level)&&typeof v.model==='string'&&finite(v.created)&&finite(v.dropped)&&idOK(v.id))
  for(const k of Object.keys(headings))check(Array.isArray(v.sections[k])&&v.sections[k].every(i=>finite(i.at)&&Number.isInteger(i.ref)&&typeof i.text==='string'&&(!i.owner||typeof i.owner==='string')&&(!i.due||typeof i.due==='string')))
 }
}
export async function restore(file){
 const header=await file.slice(0,14).text()
 check(/^MNB1\d{10}$/.test(header))
 let pos=78+Number(header.slice(4))
 check(pos<=64000078&&pos<=file.size)
 const meta=file.slice(78,pos)
 check(await digest(meta)===await file.slice(14,78).text())
 const d=JSON.parse(await meta.text())
 check(d.version===1&&Array.isArray(d.meetings)&&Array.isArray(d.parts)&&Array.isArray(d.usage)&&typeof d.terms==='string'&&Object.hasOwn(levels,d.level))
 const ids=new Set((await all('meetings')).map(m=>m.id)),files=[],fresh=[]
 let n=0
 for(const m of d.meetings){
  validate(m)
  const add=!ids.has(m.id)
  ids.add(m.id)
  if(add)fresh.push(m)
  for(const c of m.clips){
   let bytes=0
   for(const key of keys(m.id,c)){
    const p=d.parts[n++]
    check(p&&Number.isSafeInteger(p.size)&&p.size>0&&p.size<=120000000&&pos+p.size<=file.size)
    const blob=file.slice(pos,pos+p.size)
    check(p.hash===await digest(blob))
    pos+=p.size;bytes+=p.size
    // Detach imported File handles before IndexedDB storage.
    if(add)files.push([key,new Blob([await blob.arrayBuffer()],{type:c.mime})])
   }
   check(bytes===c.bytes)
  }
 }
 check(pos===file.size&&n===d.parts.length)
 for(const u of d.usage)check(/^\d{4}-\d{2}$/.test(u.month)&&finite(u.ali)&&finite(u.sf))
 await tx(['meetings','audio','usage','prefs'],'readwrite',s=>{
  for(const m of fresh)s('meetings').add(m,m.id)
  for(const [key,blob] of files)s('audio').add(blob,key)
  for(const u of d.usage){
   const store=s('usage'),r=store.get(u.month)
   r.onsuccess=()=>store.put({month:u.month,ali:Math.max(u.ali,r.result?.ali||0),sf:Math.max(u.sf,r.result?.sf||0)},u.month)
  }
  s('prefs').put(d.terms,'terms');s('prefs').put(d.level,'level')
 })
 return {added:fresh.length,skipped:d.meetings.length-fresh.length}
}

