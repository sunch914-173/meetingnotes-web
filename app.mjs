import * as db from './db.mjs'
import {time,levels,headings,days,state,meeting,sectionsFor,rowText,markdown,uid,glossary} from './core.mjs'
import {defaults,secure,active,transcribe,summarize} from './cloud.mjs'
import {Capture,imported,demoMeeting,recover} from './recorder.mjs'
import {ico,esc,btn,size,date,art} from './ui.mjs'
const $=sel=>document.querySelector(sel), main=$('#main'),dialog=$('#dialog')
let prefs,terms,level,page='home',list=[],search='',asc=false,rec,tick,toastTimer,busy=false,current,selected,version,section,playerURL,clipIndex=0
const tabNames={home:'会议',terms:'术语表',trash:'回收站',settings:'设置'}
const srcName={mic:'网页录音',demo:'模拟会议',file:'导入文件'}
const defaultTerms='晶圆|晶元\n硅片\n研磨\n直拉法\n粘棒|粘磅\nSEM'
function toast(msg){
 const n=$('#notice');n.textContent=msg;n.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>n.hidden=true,3800)
}
function modal(title,body,ok='确认',danger=false){
 return new Promise(resolve=>{
  dialog.innerHTML='<div class="stack"><h2>'+esc(title)+'</h2>'+body+'<div class="row">'+(ok?btn('cancel','取消','','light grow'):'')+btn('accept',ok||'知道了','',(danger?'danger':'primary')+' grow')+'</div></div>'
  dialog.returnValue='';dialog.showModal()
  dialog.querySelector('[data-act=cancel]')?.addEventListener('click',()=>dialog.close(''))
  dialog.querySelector('[data-act=accept]').onclick=()=>dialog.close('ok')
  dialog.onclose=()=>resolve(dialog.returnValue==='ok')
 })
}
const ask=(title,msg,ok,danger)=>modal(title,'<p>'+esc(msg)+'</p>',ok,danger)
function message(e){
 return ({QuotaExceededError:'本机空间不足，先导出备份并清理空间。',NotAllowedError:'麦克风权限被拒绝，请在网站设置中允许访问。',NotReadableError:'无法访问音频，请检查麦克风或文件。',NotFoundError:'没有找到麦克风或音频文件。',SyntaxError:'数据格式不兼容，请检查备份。',TypeError:'操作未完成，请检查文件、网络和浏览器兼容性。'})[e.name]||e.message||'操作失败，请重试。'
}
function status(text){
 let p=$('#progress')
 if(!p){p=document.createElement('div');p.id='progress';p.setAttribute('role','status');document.body.append(p)}
 p.textContent=text
}
async function guard(fn){
 if(busy||dialog.open)return
 busy=true
 try{await fn()}catch(e){$('#progress')?.remove();await ask('操作未完成',message(e),'')}
 finally{busy=false;$('#progress')?.remove()}
}
function releaseAudio(){
 $('#player')?.pause()
 if(playerURL)URL.revokeObjectURL(playerURL)
 playerURL=null
}
function view(name,content){
 releaseAudio();page=name;main.innerHTML=content;scrollTo(0,0)
 $('#nav').innerHTML=Object.entries(tabNames).map(([k,v])=>btn(k,v,k,(k===(name==='detail'?'home':name)?'on':''))).join('')
 $('#nav').hidden=name==='record'
}
function download(data,name){
 const a=document.createElement('a'),url=URL.createObjectURL(data);a.href=url;a.download=name;document.body.append(a);a.click();a.remove()
 setTimeout(()=>URL.revokeObjectURL(url),60000)
}
function visibleText(m){
 return [m.title,...m.lines.map(l=>l.text),...(m.trash.notes?[]:m.versions.map(v=>Object.values(v.sections).flat().map(rowText).join(' ')))].join(' ').toLocaleLowerCase()
}
async function home(){
 await db.clean()
 list=(await db.all('meetings')).filter(m=>!m.trash.all)
 const today=new Intl.DateTimeFormat('zh-CN',{month:'long',day:'numeric',weekday:'long'}).format(new Date())
 view('home','<section class="hero"><div class="eyebrow">'+ico('calendar')+esc(today)+'</div><h1>新建会议</h1><div class="row">'+btn('record','开始录音','mic','peach')+btn('import','导入音频','upload','outline')+'</div><small>'+ico('info')+'录音时请保持页面在前台，锁屏可能中断。</small></section>'+
 '<div class="spread heading"><h2>会议记录<span class="count" id="count"></span></h2>'+btn('sort',asc?'最早优先':'最新优先','sort','text')+'</div>'+
 '<label class="search">'+ico('search')+'<input type="search" id="search" placeholder="搜索标题、转写和纪要" aria-label="搜索会议" value="'+esc(search)+'"></label><div id="entries"></div>'+
 (list.length?'<div class="spread">'+btn('demo','试用模拟会议','demo','text')+btn('settings','数据备份','down','text')+'</div>':''))
 $('#search').oninput=e=>{search=e.target.value;entries()}
 entries()
}
function entries(){
 const found=list.filter(m=>!search.trim()||visibleText(m).includes(search.trim().toLocaleLowerCase())).sort((a,b)=>(asc?1:-1)*(a.created-b.created))
 $('#count').textContent=found.length
 $('#entries').innerHTML=found.length?'<div class="list">'+found.map(m=>'<button class="entry" data-act="detail" data-v="'+esc(m.id)+'"><span class="avatar '+(m.source==='demo'?'demo':'')+'">'+ico(m.source==='demo'?'demo':'wave')+'</span><span class="grow"><span>'+esc(m.title)+'</span><small>'+esc(date(m.created))+' · '+time(m.seconds)+'</small></span><span class="badge '+(m.draft?'warm':'')+'">'+state(m)+'</span>'+ico('next')+'</button>').join('')+'</div>':
 '<section class="paper empty">'+art+(list.length?'<h3>没有匹配的会议</h3><p class="muted">试试更短的关键词</p>'+btn('reset','清除搜索'):'<h3>还没有会议记录</h3><p class="muted">用一场模拟会议，体验转写和三档纪要。</p>'+btn('demo','试用模拟会议','demo','light'))+'</section>'
}
async function trash(){
 await db.clean()
 const items=[]
 for(const m of await db.all('meetings')){
  for(const [key,when] of Object.entries(m.trash)){
   if(m.trash.all&&key!=='all')continue
   items.push('<div class="item spread"><div class="grow"><h3>'+esc(m.title)+'</h3><small>'+({all:'整场会议',notes:'全部纪要版本',audio:'录音'})[key]+' · '+esc(date(when+days))+' 到期</small></div>'+btn('undo','恢复','','light',m.id+':'+key)+'</div>')
  }
 }
 view('trash','<h1>回收站</h1><p class="muted">回收站保留 30 天，到期后下次打开清理。分开删除的内容分别计时，恢复整场后可再恢复单项。</p><section class="paper">'+(items.join('')||'<p class="muted">暂时没有已删除的内容。</p>')+'</section>')
}
async function remove(key){
 const m=current
 const why={audio:'录音将移入回收站，转写和所有纪要仍保留。',notes:'这场会议的全部纪要版本将移入回收站，转写和录音仍保留。',all:'录音、转写和所有纪要将从列表中移除。'}[key]
 if(!await ask('移到回收站？',m.title+'\n'+why+'\n30 天内可恢复。已上传的数据不受影响。','移入回收站',true))return
 m.trash[key]=Date.now()
 if(key==='audio')delete m.partial
 await db.save(m)
 if(key==='all')await home();else await detail(m.id)
 toast('已移入回收站')
}
function options(obj,sel){return Object.entries(obj).map(([k,v])=>'<option value="'+esc(k)+'" '+(k===sel?'selected':'')+'>'+esc(v)+'</option>').join('')}
function providerCard(p,i,u){
 const asr=p.kind==='asr'
 const mask=p.key?'已保存 · ••••'+esc(p.key.length>6?p.key.slice(-4):''):'未填写密钥'
 const extra=!asr&&p.id!=='glm'
 return '<details class="item" id="card-'+i+'"><summary>'+esc(p.name)+'　<span class="badge '+(!p.safe?'warm':'')+'">'+(p.safe&&p.key?'已启用':'停用')+'</span></summary><div class="stack"><p class="muted">'+esc(p.model)+' · '+mask+'</p>'+
 (extra?'<p class="small">'+esc(p.url)+' · 只直连</p>':'')+
 (asr?'<label>本月本机预算（小时）<input name="hours" inputmode="decimal" type="number" min="0" step="0.1" value="'+Number(p.hours)+'"></label><p class="muted">已预留 '+time(u[p.id])+' · 距 95% 保护线还可用约 '+time(Math.max(0,p.hours*3420-u[p.id]))+'</p><progress value="'+u[p.id]+'" max="'+(p.hours*3600||1)+'"></progress>':'')+
 '<label>API Key<input type="password" name="key" autocomplete="new-password" spellcheck="false" placeholder="'+(p.key?'留空保留原密钥':'仅保存在此浏览器')+'"></label><label class="row"><input type="checkbox" name="safe" '+(p.safe?'checked':'')+'>我已核实此模型免费且账号有费用硬限制，允许上传及自动切换到这家。</label>'+
 '<div class="row wrap">'+btn('saveP','保存','','primary',i)+(p.key?btn('clearP','删除密钥','','danger',i):'')+(prefs.providers.findIndex(q=>p.kind===q.kind)!==i?btn('up','提高优先级','up','outline',i):'')+(extra?btn('dropP','移除服务商','','danger',i):'')+'</div></div></details>'
}
async function settings(){
 const est=await navigator.storage?.estimate?.().catch(()=>({}))||{}
 const u=await db.usage(),ms=await db.all('meetings'),audio=ms.flatMap(m=>m.clips).reduce((s,c)=>s+c.bytes,0)
 const group=kind=>prefs.providers.map((p,i)=>p.kind===kind?providerCard(p,i,u):'').join('')
 view('settings','<h1>设置</h1><section class="paper stack"><label>默认纪要详略<select id="level">'+options(levels,level)+'</select></label><p class="small">每场可单独调整，重新生成会新增版本。</p></section>'+
 '<section class="paper stack"><h2>本机数据</h2><p>录音 '+size(audio)+' · '+ms.length+' 场（含回收站）</p><p class="small">浏览器估计占用 '+(est.usage!=null?size(est.usage):'未知')+' / 可用配额 '+(est.quota?size(est.quota):'未知')+'。清理网站数据或换域名可能丢失全部记录。</p><div class="row wrap">'+btn('export','备份全部','down','primary')+btn('restore','导入备份','upload','outline')+'</div><p class="small">未加密 .mnb 文件含音频、文字、版本、术语和回收站，不含密钥。请妥善保管。</p></section>'+
 '<section class="paper stack"><h2>云端服务</h2><p class="warning">默认不上传。仅启用已核实有费用硬限制的服务商。本机统计无法覆盖别的设备，不能替云端止付。百炼请先开“免费额度用完即停”。无法确认时保持停用。</p>'+
 '<p class="small">按从上到下的顺序使用，失败会切换到下一家已启用的服务。密钥仅存本机 IndexedDB，网站脚本可读取，请仅使用可信站点。</p>'+
 '<h3>转写 · '+esc(u.month)+'</h3><p class="small">按请求向上取整预留秒数，失败也不退。达到预算的 95% 前切换。硅基流动需自行确认免费额度后设置预算，默认 0。</p><div>'+group('asr')+'</div><hr><h3>纪要生成</h3><div>'+group('summary')+'</div>'+btn('addP','添加 OpenAI 兼容服务','plus','outline')+'</section>'+
 '<section class="paper stack"><h2>网络与中转</h2><label>百炼北京业务空间 ID（可选）<input id="workspace" value="'+esc(prefs.workspace)+'" placeholder="留空使用北京公共地址" autocapitalize="off"></label><label>自建 Worker 地址（可选）<input id="relay" type="url" placeholder="https://你的域名" value="'+esc(prefs.relay)+'" autocapitalize="off"></label><p class="small">留空直接请求。百炼上传和智谱预检可能被跨域限制，建议配置自建 Worker。启用中转后内置服务的密钥、音频及文字会经过该地址。自定义服务始终直连。</p>'+btn('network','保存网络设置','','primary')+'</section>'+
 '<p class="muted">声页 1.0 · 数据按设备和站点隔离 · 仅在获得许可后录音或上传。</p>')
 $('#level').onchange=e=>guard(async()=>{const val=e.target.value;await db.put('prefs','level',val);level=val;toast('默认档位已保存')})
}
async function savePrefs(msg='已保存'){
 try{await db.put('prefs','cloud',prefs)}catch(e){await getPrefs();throw e}
 await settings();toast(msg)
}
async function editProvider(action,i){
 const p=prefs.providers[i],card=$('#card-'+i)
 if(action==='saveP'){
  const key=card.querySelector('[name=key]').value.trim()||p.key
  const safe=card.querySelector('[name=safe]').checked
  const hours=Number(card.querySelector('[name=hours]')?.value||0)
  if(p.kind==='asr'&&(!Number.isFinite(hours)||hours<0||hours>(p.id==='ali'?10:744)||(safe&&hours===0)))throw Error('请输入有效时长，百炼最多 10 小时，启用时预算需大于 0。')
  if(safe&&!key)throw Error('请先填写密钥。')
  if(key&&!/^[!-~]+$/.test(key))throw Error('请检查密钥格式。')
  Object.assign(p,{key,safe,hours})
 }
 if(action==='up'){
  const before=prefs.providers.findLastIndex((q,j)=>j<i&&q.kind===p.kind)
  if(before>=0)[prefs.providers[i],prefs.providers[before]]=[prefs.providers[before],p]
 }
 if(action==='clearP'||action==='dropP'){
  if(!await ask('确认移除？','已保存的密钥将从本机删除。','删除',true))return
  delete p.key;p.safe=false
  if(action==='dropP')prefs.providers.splice(i,1)
 }
 await savePrefs()
}
async function addProvider(){
 if(!await modal('新增纪要服务','<label>名称<input id="pname" maxlength="40"></label><label>完整 HTTPS 聊天接口<input id="purl" type="url" placeholder="https://…/v1/chat/completions" autocapitalize="off"></label><label>模型名<input id="model" autocapitalize="off"></label><p class="small">请自行核实免费条件与数据处理政策。</p>','添加'))return
 const name=$('#pname').value.trim(),url=secure($('#purl').value.trim()),model=$('#model').value.trim()
 if(!name||!model)throw Error('请填写名称和模型。')
 prefs.providers.push({name,url,model,id:uid(),kind:'summary'})
 await savePrefs('已添加，请在下方展开并配置密钥')
}
function dictionary(){
 view('terms','<h1>术语表</h1><section class="paper stack"><h3>专业词与常见误写</h3><p class="small">一行一个术语。可用竖线分隔误写，例如“晶圆|晶元”。仅第一列发给百炼作为热词，完整词表用于纪要。硅基流动仅使用本地替换。改动只影响下一次请求。</p><textarea id="terms" rows="10" spellcheck="false">'+esc(terms)+'</textarea><p class="muted">逐字替换可能误改普通词，可在转写里查看改前原文。最多 100 行。</p>'+btn('saveTerms','保存术语','','primary wide')+'</section>')
}


function stamp(at){return canPlay()?btn('seek',time(at),'','stamp',at):'<span class="stamp">'+time(at)+'</span>'}
function canPlay(){return current.clips.length&&!current.trash.audio}
async function play(i,offset=0,autoplay=false){
 const m=current,a=$('#player'),c=m.clips[i]
 if(!a||!c)return
 releaseAudio()
 const b=await db.sound(m,c)
 if(a!==$('#player'))return
 clipIndex=i
 playerURL=URL.createObjectURL(b)
 a.src=playerURL
 if($('#clips'))$('#clips').value=i
 a.onloadedmetadata=()=>{if(offset)a.currentTime=offset}
 a.onended=()=>{if(i+1<m.clips.length)guard(()=>play(i+1,0,true))}
 a.onerror=()=>toast('此段可能损坏或格式不支持，请尝试下一段')
 if(autoplay)await a.play().catch(()=>toast('已定位，请按播放键'))
}
async function seek(at){
 let i=0
 while(i<current.clips.length-1&&at>=current.clips[i].seconds){at-=current.clips[i].seconds;i++}
 if(i===clipIndex&&$('#player').src){
  $('#player').currentTime=at
  await $('#player').play().catch(()=>toast('已定位，请按播放键'))
 }else await play(i,at,true)
}
function renderNotes(){
 const m=current
 if(m.trash.notes)return '<p class="warning">纪要在回收站，恢复后可继续生成。</p>'
 const v=m.versions.find(x=>x.id===version)||m.versions[0]
 if(!v)return '<p class="muted">尚未生成纪要。选择档位，生成后可查看原文和历史版本。</p>'
 const [mainKeys,annex]=sectionsFor(v.level)
 const show=k=>'<section><h3>'+headings[k]+'</h3>'+(v.sections[k].map(row=>{
  const source=m.lines.find(l=>l.id===row.ref)
  return '<div class="line">'+stamp(row.at)+'<div class="grow"><p>'+esc(rowText(row))+'</p>'+
  (source&&k==='topics'?'<blockquote>“'+esc(source.raw||source.text)+'”</blockquote>':'')+'</div></div>'
 }).join('')||'<p class="small">未定或未提及</p>')+'</section>'
 return '<div class="spread"><label class="grow">历史版本 · '+m.versions.length+' 份<select id="versions">'+options(Object.fromEntries(m.versions.map((x,i)=>[x.id,'V'+(m.versions.length-i)+' · '+levels[x.level]+' · '+date(x.created)])),v.id)+'</select></label>'+btn('md','导出 MD','down','outline')+'</div><p class="small">'+esc(v.model)+' · 已过滤 '+Number(v.dropped)+' 条无法核对的内容，请回听确认。</p><div class="note">'+mainKeys.map(show).join('')+'<hr><details><summary>核查附录 · 未决问题与不确定处</summary>'+annex.map(show).join('')+'</details></div>'
}
function renderControls(){
 const m=current
 $('#generate').innerHTML=m.trash.notes?'':(!m.lines.length&&!canPlay()?'':(
 '<div class="segments">'+Object.entries(levels).map(([k,v])=>btn('level',v,'',selected===k?'on':'',k)).join('')+'</div>'+
 '<p class="muted">'+({short:'一句结论与待办清单',standard:'结论、讨论要点、待办与风险',detail:'标准版加逐议题展开和原话引用'})[selected]+' · 另附核查项</p>'+
 btn('generate',m.versions.length?'新增'+levels[selected]+'纪要':(m.lines.length?'生成纪要':'转写并生成纪要'),'sparkle','primary wide')+
 (!m.lines.length&&m.source!=='demo'?btn('asr','只转写','','text wide'):'')+
 (m.versions.length?'<p class="small">新增版本会保留原纪要，复用转写稿。</p>':'')))
}
function renderSection(){
 const m=current
 $('#sections').innerHTML=['纪要','转写','重点'].map((label,i)=>btn('section',label+(i===2?' '+m.marks.length:''),'',i===section?'on':'',i)).join('')
 $('#content').innerHTML=section===0?renderNotes():section===1?(m.lines.length?m.lines.map(l=>'<div class="line">'+stamp(l.at)+'<div class="grow"><p>'+esc(l.text)+'</p><small>'+esc(l.via||'模拟转写')+(l.approx?' · 段落起点':'')+'</small>'+(l.raw&&l.raw!==l.text?'<blockquote>校正前 · '+esc(l.raw)+'</blockquote>':'')+'</div></div>').join(''):'<p class="small">暂无转写。</p>'):(m.marks.map((at,i)=>'<div class="line">'+stamp(at)+'重点 '+(i+1)+'</div>').join('')||'<p class="small">录音时点“标记”即可在这里回听重点。</p>')
 if($('#versions'))$('#versions').onchange=e=>{version=e.target.value;renderSection()}
}
async function detail(id,keepLevel=false){
 const m=await db.get('meetings',id)
 if(!m||m.trash.all)return home()
 current=m
 if(!keepLevel)selected=level
 if(m.draft)await recover(m)
 version=m.versions[0]?.id;section=0
 const player=canPlay()?'<section class="paper stack"><div class="spread"><h3>回听录音</h3><span class="badge">'+time(m.seconds)+'</span></div>'+
 (m.clips.length>1?'<select id="clips" aria-label="播放分段">'+m.clips.map((c,i)=>'<option value="'+i+'">第 '+(i+1)+' 段 · '+time(c.seconds)+'</option>').join('')+'</select>':'')+'<audio controls id="player" preload="metadata"></audio></section>':''
 view('detail','<div class="spread">'+btn('home','会议记录','back','text')+btn('rename','改名','pen','text')+'</div><div class="grow"><h1>'+esc(m.title)+'</h1><small>'+date(m.created)+' · '+esc(srcName[m.source])+' · '+state(m)+'</small></div>'+
 (m.source==='demo'?'<p class="hint">离线演示 · 固定模拟转写，音轨仅有分句提示音。不会上传。</p>':'')+
 (m.warning?'<p class="warning">'+esc(m.warning)+'</p>':'')+player+
 (m.draft?'<section class="paper stack"><h3>发现未完成录音</h3><p class="muted">已找到 '+m.clips.length+' 个有数据的分段。请先检查末段，继续时会保留原会议。</p><div class="row wrap">'+btn('resumeDraft','继续录音','mic','primary')+(m.clips.length?btn('finishDraft','结束并保存'):'')+'</div></section>':
 '<section id="generate" class="paper stack"></section><div class="segments" id="sections"></div><section id="content" class="paper stack"></section>')+
 '<details class="paper"><summary>管理与删除</summary><div class="row wrap">'+(canPlay()&&!m.draft?btn('remove','只删录音','','danger','audio'):'')+(m.versions.length&&!m.trash.notes?btn('remove','只删纪要','','danger','notes'):'')+btn('remove','删整场','trash','danger','all')+'</div><p class="small">仅删除本机副本，30 天内可在回收站恢复。</p></details>')
 if(!m.draft){renderControls();renderSection()}
 if(canPlay()){
  if($('#clips'))$('#clips').onchange=e=>guard(()=>play(Number(e.target.value)))
  await play(0)
 }
}
async function generate(m,asrOnly=false){
 if(m.source!=='demo'){
  const needs=!m.lines.length
  const a=active(prefs,'asr'),s=active(prefs,'summary')
  if((needs&&!a.length)||(!asrOnly&&!s.length)){
   if(await ask('服务尚未启用','请先填写相应密钥、确认免费保护并保存。也可在会议页试用模拟会议，真实录音不会生成虚构内容。','打开设置'))await settings()
   return
  }
  const names=ps=>ps.map(p=>p.name+(p.url&&p.id!=='glm'?' ('+new URL(p.url).hostname+')':'')).join(' → ')
  if(!await ask('允许本次云端处理？',(needs?'上传录音用于转写　'+names(a)+'\n':'')+(!asrOnly?'上传转写稿用于总结　'+names(s)+'\n':'')+'同时上传相关术语，失败可能切换到上面列出的备用服务。'+(prefs.relay?'\n内置服务经 '+prefs.relay:'')+'\n请确认会议允许上传且已设费用限制。请保持页面前台。','允许并处理'))return
 }
 try{
  await transcribe(m,prefs,terms,status)
  if(!asrOnly)await summarize(m,selected,prefs,terms,status)
 }finally{await detail(m.id,true);if(asrOnly){section=1;renderSection()}}
}
async function recording(m){
 if(!rec&&!await ask('开始录音前','请先获得录音许可。保持页面前台，不要锁屏、切换应用或接打电话。浏览器可能暂停收音，最近几秒可能无法恢复。','允许并开始'))return
 releaseAudio()
 const cap=new Capture(m,reason=>changed(cap,reason))
 try{await cap.start()}catch(e){if(rec)await changed(rec,'未能继续录音');throw e}
 rec=cap
 view('record','<section class="hero rec"><div class="eyebrow pulse" id="recState"></div><div class="timer" id="timer"></div><div class="row wrap" id="actions"></div><small>请保持前台，锁屏可能中断</small></section><section class="paper stack"><div class="spread"><h3>重点标记</h3>'+btn('stop','结束录音','stop','danger')+'</div><div id="markers" class="row wrap"></div><p class="small" id="saved"></p></section><p class="warning" id="recWarn" hidden>页面曾离开前台，录音可能缺失。请查看计时，必要时暂停再继续。</p>')
 clearInterval(tick);tick=setInterval(drawRecording,400);drawRecording()
}
function drawRecording(){
 if(!rec||page!=='record')return
 const m=rec.m,paused=rec.state==='paused'
 $('#timer').textContent=time(rec.elapsed)
 $('#recState').textContent=paused?'已暂停':rec.state==='recording'?'正在录音':'正在保存'
 $('#saved').textContent='本机已写入 '+size(m.clips.reduce((s,c)=>s+c.bytes,0))+' · 约每分钟封存一段'
 if($('#actions').dataset.state!==rec.state){
  $('#actions').dataset.state=rec.state
  $('#actions').innerHTML=paused?btn('resume','继续','play','peach'):rec.state==='recording'?btn('pause','暂停','pause','peach')+btn('mark','标记','flag','outline'):''
 }
 $('#markers').innerHTML=m.marks.length?m.marks.map(t=>'<span class="badge">'+time(t)+'</span>').join(''):'<small>点击标记，稍后可按时间点回听。</small>'
}
async function changed(cap,reason){
 if(rec!==cap)return
 if(!['finished','interrupted'].includes(cap.state)&&!reason){drawRecording();return}
 clearInterval(tick);rec=null
 await detail(cap.m.id)
 if(reason)toast(reason+'，请核对已保存片段')
}
async function stop(){
 if(!rec)return
 if(rec.state==='saving'){toast('正在封存，请稍后再点结束');return}
 if(!await ask('结束本场录音？','结束后可以回听、转写并生成纪要。','结束并保存'))return
 if(!rec)return
 if(rec.state==='paused'){rec.m.draft=false;await db.save(rec.m);rec.state='finished';await changed(rec)}
 else if(rec.state==='recording')await rec.rotate('finish')
 else toast('正在封存，请稍后再点结束')
}
document.addEventListener('visibilitychange',()=>{
 if(document.hidden&&rec){rec.flush();if($('#recWarn'))$('#recWarn').hidden=false}
 if(!document.hidden&&rec?.state==='recording')rec.wake()
})
window.addEventListener('pagehide',()=>rec?.flush())

async function handle(action,v){
 if(rec&&!['pause','resume','stop','mark'].includes(action)){toast('请先结束本场录音');return}
 switch(action){
 case 'home':return home()
 case 'terms':return dictionary()
 case 'trash':return trash()
 case 'settings':return settings()
 case 'sort':asc=!asc;return home()
 case 'reset':search='';return home()
 case 'import':return $('#upload').click()
 case 'restore':return $('#restore').click()
 case 'export':status('正在校验并打包本机会议…');return download(await db.backup(terms,level),'声页备份-'+new Date().toISOString().slice(0,10)+'.mnb')
 case 'demo':{
  const m=await demoMeeting();selected=level;search=''
  return generate(m)
 }
 case 'detail':return detail(v)
 case 'record':return recording(meeting('会议 '+date(Date.now()),'mic'))
 case 'pause':return rec.rotate('pause')
 case 'stop':return stop()
 case 'mark':rec.mark();return drawRecording()
 case 'resume':return recording(rec.m)
 case 'resumeDraft':return recording(current)
 case 'finishDraft':current.draft=false;await db.save(current);return detail(current.id)
 case 'level':selected=v;return renderControls()
 case 'section':section=Number(v);return renderSection()
 case 'generate':return generate(current)
 case 'asr':return generate(current,true)
 case 'seek':return seek(Number(v))
 case 'rename':
  if(await modal('修改会议标题','<input id="title" maxlength="120" aria-label="标题" value="'+esc(current.title)+'">','保存')){
   const name=$('#title').value.trim()
   if(!name)throw Error('标题不能为空。')
   current.title=name;await db.save(current);return detail(current.id,true)
  }return
 case 'md':{
  const note=current.versions.find(x=>x.id===version)
  const name=current.title.replace(/[\\/:*?"<>|]/g,'_').slice(0,65)+'-'+levels[note.level]+'-'+note.created+'.md'
  return download(new Blob([markdown(current,note)],{type:'text/markdown;charset=utf-8'}),name)
 }
 case 'remove':return remove(v)
 case 'undo':{
  const [id,k]=v.split(':'),m=await db.get('meetings',id)
  if(!m?.trash[k]||m.trash[k]+days<=Date.now())throw Error('项目已过期。')
  delete m.trash[k];await db.save(m);await trash();toast('已恢复');return
 }
 case 'saveTerms':{
  const raw=$('#terms').value.trim(),rows=glossary(raw)
  if(rows.length>100||raw.length>4000||rows.some(([s])=>/[^\x00-\x7F]/.test(s)?s.length>15:s.split(/\s+/).length>7))throw Error('仅支持 100 行、共 4000 字符，中文热词不超过 15 字，英文不超过 7 个词。')
  await db.put('prefs','terms',raw);terms=raw;return toast('已保存术语')
 }
 case 'network':{
  const raw=$('#relay').value.trim(),workspace=$('#workspace').value.trim(),relay=raw?secure(raw,true):''
  if(workspace&&!/^[a-zA-Z0-9-]{1,63}$/.test(workspace))throw Error('请检查北京业务空间 ID。')
  if(relay&&relay!==prefs.relay&&!await ask('信任这个中转站？',relay+'\n它会接触内置服务的密钥和会议内容。请只使用自己控制的中转。','确认保存'))return
  prefs.relay=relay;prefs.workspace=workspace;return savePrefs()
 }
 case 'saveP':case 'clearP':case 'up':case 'dropP':return editProvider(action,Number(v))
 case 'addP':return addProvider()
 }
}
async function getPrefs(){
 prefs=await db.get('prefs','cloud')||defaults()
 terms=(await db.get('prefs','terms'))??defaultTerms
 level=await db.get('prefs','level')||'standard'
}
async function init(){
 if(!isSecureContext||location.protocol==='file:')throw Error('请通过 HTTPS 或本机 localhost 打开。直接双击 HTML 无法启用完整功能。')
 await db.openDB();await getPrefs()
 $('#storageHint').innerHTML=ico('lock')+'本机保存'
 await home()
 document.addEventListener('click',e=>{
  const b=e.target.closest('[data-act]')
  if(b&&!b.closest('dialog'))guard(()=>handle(b.dataset.act,b.dataset.v))
 })
 $('#upload').onchange=e=>guard(async()=>{
  const f=e.target.files[0];e.target.value='';if(!f)return
  status('正在读取音频…');const m=await imported(f);search='';await detail(m.id)
 })
 $('#restore').onchange=e=>guard(async()=>{
  const f=e.target.files[0];e.target.value='';if(!f)return
  if(!await ask('导入本机备份？','仅导入可信备份。相同会议 ID 会跳过，术语表及默认档位会替换。本月用量取较大值。','校验并导入'))return
  status('正在验证数据及音频…')
  const result=await db.restore(f);await getPrefs();search='';await home()
  toast('已恢复 '+result.added+' 场，跳过 '+result.skipped+' 场')
 })
 if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>toast('离线缓存不可用，请联网使用'))
}
function failure(e){main.innerHTML='<section class="paper"><h2>无法打开会议库</h2><p>'+esc(message(e))+'</p></section>'}
if(navigator.locks){
 navigator.locks.request('meetingnotes-single-editor',{ifAvailable:true},async lock=>{
  if(!lock)throw Error('会议库已在其他窗口打开，请先关闭其他窗口再刷新。')
  await init()
  await new Promise(resolve=>addEventListener('pagehide',resolve,{once:true}))
 }).catch(failure)
 addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
}else init().catch(failure)
