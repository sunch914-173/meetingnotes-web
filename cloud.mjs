import {prompt,verified,combine,parseJSON,glossary,correct,uid,mockNotes,demoLines} from './core.mjs'
import {reserve,save,sound} from './db.mjs'
import {asInput} from './recorder.mjs'
export const defaults=()=>({
 relay:'',workspace:'',providers:[
 {id:'ali',name:'百炼',kind:'asr',hours:10,model:'paraformer-v2'},
 {id:'sf',name:'硅基流动',kind:'asr',hours:0,model:'FunAudioLLM/SenseVoiceSmall'},
 {id:'glm',name:'智谱',kind:'summary',model:'glm-4.7-flash',url:'https://open.bigmodel.cn/api/paas/v4/chat/completions'}
 ]})
export function secure(raw,relay=false){
 let u
 try{u=new URL(raw)}catch{throw Error('请填写完整的 HTTPS 地址。')}
 if(u.protocol!=='https:'||u.username||u.password||u.hash||u.search||u.port||(relay&&u.pathname!=='/'))throw Error('只支持无账号、参数和非标准端口的 HTTPS 地址。中转只填域名。')
 return relay?u.origin:u.href
}
export const active=(config,kind)=>config.providers.filter(p=>p.kind===kind&&p.key&&p.safe&&(kind!=='asr'||p.hours>0))
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
function oss(raw){
 const u=new URL(raw)
 if(!/^dashscope-[a-z0-9-]+\.oss-cn-beijing\.aliyuncs\.com$/.test(u.hostname)||u.protocol!=='https:'||u.username||u.password||u.port)throw Error('已阻止不在北京白名单内的 OSS 地址。')
 return u.href
}
async function call(config,url,key='',body=null,extra={},empty=false,forceDirect=false){
 const headers=new Headers(extra)
 if(key)headers.set('Authorization','Bearer '+key)
 if(body&&!(body instanceof FormData)){headers.set('Content-Type','application/json');body=JSON.stringify(body)}
 if(config.relay&&!forceDirect){headers.set('X-MN-Target',url);url=secure(config.relay,true)+'/forward'}
 let r
 try{
  r=await fetch(url,{method:body?'POST':'GET',body,headers,cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',credentials:'omit',signal:AbortSignal.timeout(180000)})
 }catch{throw Error('网络、跨域或超时，检查连接和中转设置。')}
 if(!r.ok)throw Error('HTTP '+r.status+' '+({401:'请检查密钥',403:'额度、权限或中转来源受限',413:'文件过大',429:'额度或频率受限'}[r.status]||'服务暂不可用'))
 if(empty)return
 try{return await r.json()}catch{throw Error('服务未返回可用的 JSON。')}
}
export async function aliRecognize(config,p,input,terms,wait=sleep){
 const base='https://'+(config.workspace?config.workspace+'.cn-beijing.maas.aliyuncs.com':'dashscope.aliyuncs.com')+'/api/v1'
 if(config.workspace&&!/^[a-zA-Z0-9-]+$/.test(config.workspace))throw Error('业务空间 ID 格式不正确。')
 const api=(path,b,h)=>call(config,base+path,p.key,b,h)
 const vocab=b=>api('/services/audio/asr/customization',{model:'speech-biasing',input:b})
 const {data}=await api('/uploads?action=getPolicy&model=paraformer-v2')
 if(!data?.upload_dir||!data.upload_host)throw Error('百炼临时上传凭据不可用。')
 const filename=uid()+'.'+input.ext,key=data.upload_dir+'/'+filename,form=new FormData()
 const fields={OSSAccessKeyId:data.oss_access_key_id,Signature:data.signature,policy:data.policy,key,
 'x-oss-object-acl':data.x_oss_object_acl,'x-oss-forbid-overwrite':data.x_oss_forbid_overwrite,success_action_status:'200'}
 for(const [k,v] of Object.entries(fields))form.append(k,v)
 form.append('file',input.blob,filename)
 await call(config,oss(data.upload_host),'',form,{},true)
 const parameters={channel_id:[0]}
 try{
  if(terms.length){
   const v=await vocab({action:'create_vocabulary',target_model:'paraformer-v2',prefix:'mnote',vocabulary:terms.map(([text])=>({text,weight:4}))})
   if(!v.output?.vocabulary_id)throw Error('创建热词失败，请检查词表。')
   parameters.vocabulary_id=v.output.vocabulary_id
  }
  const req=await api('/services/audio/asr/transcription',{model:'paraformer-v2',input:{file_urls:['oss://'+key]},parameters},{'X-DashScope-Async':'enable','X-DashScope-OssResourceResolve':'enable'})
  const id=req.output?.task_id
  if(!id||!/^[-\w]+$/.test(id))throw Error('百炼未接受任务。')
  for(let i=0;i<180;i++){
   await wait(i<5?2000:5000)
   const {output}=await api('/tasks/'+id)
   if(['PENDING','RUNNING','QUEUED'].includes(output?.task_status))continue
   const link=output?.results?.[0]?.transcription_url
   if(output?.task_status!=='SUCCEEDED'||!link)throw Error('百炼任务失败，请检查音频、热词或额度。')
   const t=(await call(config,oss(link))).transcripts?.[0]
   if(t?.sentences?.length)return t.sentences.map(s=>({at:(Number(s.begin_time)||0)/1000,text:s.text}))
   if(t?.text)return [{at:0,text:t.text}]
   return []
  }
  throw Error('百炼任务等待超时，核实控制台状态后再试。')
 }finally{
  if(parameters.vocabulary_id)await vocab({action:'delete_vocabulary',vocabulary_id:parameters.vocabulary_id}).catch(()=>{})
 }
}
export async function sfRecognize(config,p,input){
 if(input.blob.size>50000000||input.seconds>3600)throw Error('硅基流动每段限 50 MB、1 小时。')
 const form=new FormData()
 form.append('model','FunAudioLLM/SenseVoiceSmall')
 form.append('file',input.blob,'audio.'+input.ext)
 const t=await call(config,'https://api.siliconflow.cn/v1/audio/transcriptions',p.key,form)
 if(typeof t.text!=='string')throw Error('硅基流动转写结果缺失。')
 return t.text?[{at:0,text:t.text}]:[]
}
export async function route(providers,run,note=()=>{}){
 const errors=[]
 for(const p of providers){
  note(p.name)
  try{return await run(p)}catch(e){errors.push(p.name+' · '+(e instanceof TypeError?'响应或网络异常':e.message))}
 }
 throw Error(errors.join(' / ')||'请到设置填写密钥，确认免费保护和时长。')
}
export async function transcribe(m,config,termsText,status){
 if(m.lines.length)return
 if(!m.clips.length||m.trash.audio)throw Error('没有可用录音。')
 if(m.source==='demo'){
  status('模拟转写');await sleep(450);m.lines=structuredClone(demoLines);await save(m);return
 }
 const terms=glossary(termsText),providers=active(config,'asr')
 m.partial??=[]
 let offset=0
 for(const [i,c] of m.clips.entries()){
  if(c.unusable)m.partial[i]=[]
  if(!m.partial[i]){
   const blob=await sound(m,c),input=await asInput(blob,c)
   if(input.blob.size>90000000)throw Error('云端单段上限 90 MB，请切分文件再导入。')
   m.partial[i]=await route(providers,async p=>{
    if(p.id==='sf'&&(input.seconds>3600||input.blob.size>50000000))throw Error('超过备用服务单段限制。')
    if(!await reserve(p.id,Math.max(input.seconds,c.seconds),p.id==='ali'?Math.min(10,p.hours):p.hours))throw Error('已触及本地 95% 保护线。')
    const lines=await (p.id==='ali'?aliRecognize:sfRecognize)(config,p,input,terms)
    return lines.filter(l=>l.text?.trim()).map(l=>({at:offset+Math.max(0,Math.min(l.at,c.seconds)),raw:l.text,text:correct(l.text,terms),via:p.name,approx:p.id==='sf'}))
   },name=>status(name+' 转写 '+(i+1)+' / '+m.clips.length))
   await save(m)
  }
  offset+=c.seconds
 }
 m.lines=m.partial.flat().map((l,i)=>({...l,id:i+1}))
 delete m.partial
 await save(m)
 if(!m.lines.length)throw Error('未识别到语音，请先回听录音。')
}
export function batches(lines){
 const result=[];let batch=[],size=0
 for(const l of lines){
  if(batch.length&&size+l.text.length>12000){result.push(batch);batch=[];size=0}
  batch.push(l);size+=l.text.length
 }
 if(batch.length)result.push(batch)
 return result
}
export async function summarize(m,level,config,terms,status){
 if(!m.lines.length)throw Error('请先转写。')
 let result,model
 if(m.source==='demo'){
  status('模拟生成');await sleep(350);model='本地演示'
  result=combine([verified(mockNotes(),m.lines,level)],level)
 }else{
  const batchesOfLines=batches(m.lines)
  result=await route(active(config,'summary'),async p=>{
   const parts=[]
   for(const [i,chunk] of batchesOfLines.entries()){
    status(p.name+' 总结 '+(i+1)+' / '+batchesOfLines.length)
    const body={model:p.model,temperature:0.1,stream:false,messages:[
     {role:'system',content:prompt(level,terms)},
     {role:'user',content:JSON.stringify(chunk.map(({id,text})=>({id,text})))}
    ]}
    if(p.id==='glm')body.thinking={type:'disabled'}
    const response=await call(config,secure(p.url),p.key,body,{},false,p.id!=='glm')
    const text=response.choices?.[0]?.message?.content
    if(typeof text!=='string')throw Error('未返回可用纪要。')
    parts.push(verified(parseJSON(text),chunk,level))
   }
   model=p.name+' · '+p.model
   return combine(parts,level)
  })
 }
 const version={...result,id:uid(),created:Date.now(),model,level}
 m.versions.unshift(version)
 await save(m)
 return version
}

