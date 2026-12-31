/* ===================== Desktop Bridge, Fast Unified Undo & Save ===================== */
let knownSavePath='';
let verSeq=1,verNow=1,savedVer=1,histLocked=false;

const nativeHost=(()=>{
 const available=!!(window.chrome&&window.chrome.webview);
 const post=msg=>{if(!available)return false;window.chrome.webview.postMessage(msg);return true};
 const pending=new Map();
 let seq=0;

 function sendReq(type,fields,timeoutMs){
  return new Promise(resolve=>{
   if(!available){resolve(null);return}
   const reqId='r'+(++seq)+'_'+Date.now();
   const timer=setTimeout(()=>{pending.delete(reqId);resolve({ok:false,cancelled:false,error:'操作超时'})},timeoutMs||180000);
   pending.set(reqId,{resolve:val=>{clearTimeout(timer);resolve(val)}});
   post(Object.assign({type,reqId},fields||{}));
  });
 }

 async function writeFile(suggestedName,kind,content,knownPath){
  if(available){
   const r=await sendReq('saveReq',{name:suggestedName,kind,content:content||'',knownPath:knownPath||''},180000);
   if(r)return r;
  }
  const url=URL.createObjectURL(new Blob([content||''],{type:'text/html;charset=UTF-8'}));
  const a=element('a');a.href=url;a.download=suggestedName;document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),45000);
  return {ok:true,cancelled:false,path:'',name:suggestedName};
 }

 window.__desktopOpenContent=(content,name,confirmOverwrite,filePath)=>{
  if(typeof content!=='string')return;
  const open=()=>{try{openHtmlSwitch(content,name||'untitled.html',{knownPath:filePath||'',dirty:false,initialClean:true})}catch(e){note(e.message||'文件打开失败')}};
  if(confirmOverwrite!==false&&model)openWithConfirm(open);
  else open();
 };
 if(available){
  window.chrome.webview.addEventListener('message',e=>{
   let raw=e.data,m=raw;
   if(typeof raw==='string'){
    try{m=JSON.parse(raw)}catch(_){return}
    if(typeof m==='string'){try{m=JSON.parse(m)}catch(_){return}}
   }
   if(!m||typeof m!=='object')return;
   if(m.__cwReply){
    const p=pending.get(m.__cwReply);
    if(p){
     pending.delete(m.__cwReply);
     let payload=m.payload;
     if(typeof payload==='string'){try{payload=JSON.parse(payload)}catch(_){}}
     p.resolve(payload);
    }
    return;
   }
   if(m.action==='openHtml')window.__desktopOpenContent(m.content,m.name,m.flag,m.extra||'');
  });
  window.chrome.webview.postMessage({type:'webReady'});
 }
 $('open').addEventListener('click',e=>{
  if(!available)return;
  e.preventDefault();e.stopImmediatePropagation();
  (async()=>{
   const d=await sendReq('pickReq',{},180000);
   if(d&&typeof d.content==='string')window.__desktopOpenContent(d.content,d.name,true,d.path||'');
  })();
 },true);

 window.addEventListener('keydown',e=>{
  const k=(e.key||'').toLowerCase();
  if(e.key==='F5'||(e.ctrlKey&&!e.shiftKey&&(k==='r'||k==='p'))||(e.ctrlKey&&e.shiftKey&&(k==='i'||k==='j'||k==='r'))||e.key==='F12'){e.preventDefault();e.stopImmediatePropagation()}
  if(e.key==='F11'){e.preventDefault();post({type:'toggleFullscreen'})}
 },true);
 document.addEventListener('contextmenu',e=>{
  if(e.target.closest('input,textarea,[contenteditable],#pageMenu,#pages,.pageEntry'))return;
  e.preventDefault();
 },true);
 return {writeFile,post,available};
})();

/* ---------- Snapshot helper (only used for big document-level operations, never per-keystroke) ---------- */
function snapshotDoc(){
 if(!model)return {home:true,filePath:knownSavePath||'',savedVer:savedVer,ts:Date.now()};
 return {
  html:toHTML(model),
  rule:rule||'auto',
  here:Math.max(0,roots.indexOf(here)),
  size:$('size').value||'auto',
  compact:!!compact,
  filename:filename||'untitled.html',
  filePath:knownSavePath||'',
  savedVer:savedVer,
  verBefore:verNow,
  extraNotes:(window.__annoSnapshotExtra?window.__annoSnapshotExtra():''),
  ts:Date.now()
 };
}
function isDirty(){return model?verNow!==savedVer:false}
function markSavedBaseline(path){
 if(!model)return;
 if(path)knownSavePath=path;
 savedVer=verNow;update();
}
function initCleanHistoryForDoc(dirtyNow){
 past=[];future=[];changed=verNow;
 savedVer=dirtyNow?(verNow-1):verNow;
 update();
}

function restoreSnapshot(snap){
 if(!snap)return;
 finishText(false);pageGesture?.cancel();
 if(snap.extraNotes&&window.__annoRestoreExtra){try{window.__annoRestoreExtra(snap.extraNotes)}catch(e){}}
 if(snap.home||!snap.html){
  model=null;selected=null;roots=[];here=null;
  marked.clear();items=[];replica.clear();previewPeers.clear();cardMap.clear();fullMap=frameSource=cacheDoc=oldCanvas=lastSelect=null;
  backgrounds.clear();baseStyle='';styleList=[];allowPlay=false;codeDriven=false;deck=false;
  miniIO.disconnect();$('pages').replaceChildren();$('fields').replaceChildren();$('objects').replaceChildren();
  if(mirror){mirror.body.replaceChildren();mirror.head.querySelectorAll('style').forEach(el=>el.remove())}
  document.body.className='home';document.title='课件工作台';
  knownSavePath=snap.filePath||'';
  if(snap.savedVer!==undefined)savedVer=snap.savedVer;
  $('status').textContent='';
  return;
 }
 const keepPath=knownSavePath;
 loadHtmlCore(snap.html,snap.filename,false,false,{selector:snap.rule||'auto',size:snap.size||'auto',_allowDynamicPrompt:false,noAutoRender:true,deferRender:true});
 document.body.classList.remove('home');
 filename=snap.filename||filename;
 $('filename').textContent=filename;$('filename').title=filename;document.title=filename+' · 课件工作台';
 knownSavePath=snap.filePath||keepPath||'';
 compact=!!snap.compact;
 const idx=Math.min(Math.max(0,snap.here||0),roots.length-1);
 here=roots[idx]||model.body;selected=null;
 $('size').value=['auto','wide','desktop','phone'].includes(snap.size)?snap.size:'auto';
 inspectDocument();resize();resetList();render();drawList(true);
 $('runDynamic').hidden=!hasDynamicScripts(model);
 if(snap.savedVer!==undefined)savedVer=snap.savedVer;
 update();
}

// Open or create a new document on the SAME undo timeline (Ctrl+Z goes back to the previous document).
function openHtmlSwitch(raw,name,opts){
 opts=opts||{};
 if(!model){
  loadHtmlInternal(raw,name,false,{keepHistory:false,initialDirty:opts.dirty!==undefined?opts.dirty:false,_allowDynamicPrompt:!!opts.prompt});
  if(opts.knownPath)knownSavePath=opts.knownPath;
  if(opts.initialClean){savedVer=verNow;update()}
  if(opts.prompt) maybeOfferDynamicPrompt();
  return;
 }
 const before=snapshotDoc();
 before.savedVer=savedVer;before.knownPath=knownSavePath;before.verBefore=verNow;
 const keepPast=past.slice();
 loadHtmlInternal(raw,name,false,{keepHistory:false,initialDirty:true,_allowDynamicPrompt:false,noAutoRender:true});
 past.length=0;past.push(...keepPast);future=[];
 const vBefore=before.verBefore,vAfter=++verSeq;
 verNow=vAfter;changed=vAfter;
 knownSavePath='';
 const kp=opts.knownPath||'';
 if(kp)knownSavePath=kp;
 const after=snapshotDoc();after.verBefore=vBefore;after.savedVer=savedVer;after.knownPath=kp;
 past.push({kind:'custom',label:opts.label||'打开文档',beforeSnap:before,afterSnap:after,vBefore,vAfter,savedVerBefore:before.savedVer,savedVerAfter:savedVer});
 applyPerfAndRefresh();
 update();
 if(opts.prompt)maybeOfferDynamicPrompt();
}

function pushBigSnapshot(beforeSnap,label){
 if(histLocked||!beforeSnap)return;
 const afterSnap=snapshotDoc();
 if(beforeSnap.home===afterSnap.home&&beforeSnap.html===afterSnap.html&&beforeSnap.rule===afterSnap.rule&&beforeSnap.filePath===afterSnap.filePath)return;
 const prevVer=(beforeSnap.verBefore!==undefined?beforeSnap.verBefore:verNow),vAfter=++verSeq;
 verNow=vAfter;changed=vAfter;future=[];
 beforeSnap.savedVer=savedVer;afterSnap.savedVer=savedVer;
 past.push({kind:'custom',label:label||'',beforeSnap,afterSnap,vBefore:prevVer,vAfter,savedVerBefore:savedVer,savedVerAfter:savedVer});
 if(past.length>150)past.shift();
 update();
}

function travelCustom(step,undo){
 const target=undo?step.beforeSnap:step.afterSnap;
 histLocked=true;
 try{restoreSnapshot(target)}finally{histLocked=false}
 verNow=undo?step.vBefore:step.vAfter;changed=verNow;
 if(undo&&step.savedVerBefore!==undefined)savedVer=step.savedVerBefore;
 if(!undo&&step.savedVerAfter!==undefined)savedVer=step.savedVerAfter;
 if(target&&target.knownPath!==undefined)knownSavePath=target.knownPath;
}


async function saveDocument(asCopy=false){
 if(!model){note('请先打开或新建一个网页');return false}
 finishText(true);
 const kind=asCopy?'saveas':'save';
 const known=asCopy?'':knownSavePath;
 let html=toHTML(model);
 if(window.__annoSyncOutput){try{html=window.__annoSyncOutput(html)}catch(e){}}
 const res=await nativeHost.writeFile(filename,kind,html,known);
 if(res&&res.ok){
  markSavedBaseline(res.path||knownSavePath);
  example=false;update();
  note('已保存到：'+(res.path||res.name)+'（仍可 Ctrl+Z 撤销，再按 Ctrl+S 保存）');
  return true;
 }
 if(res&&res.cancelled){note('已取消保存');return false}
 note('保存失败：'+((res&&res.error)||'未知错误'));
 return false;
}
async function saveWorkbenchCopy(){
 if(!model)return false;
 finishText(true);
 try{
  let hForShell=toHTML(model);if(window.__annoSyncOutput){try{hForShell=window.__annoSyncOutput(hForShell)}catch(e){}}
  const state={html:hForShell,name:filename,selector:rule,page:roots.indexOf(here),size:$('size').value,compact,sample:false,extraNotes:window.__annoSnapshotExtra?window.__annoSnapshotExtra():''};
  const code=wrapProject(state);
  const outName=filename.replace(/\.html?$/i,'').replace(/[\\/:*?"<>|]/g,'_')+'_courseware.html';
  const res=await nativeHost.writeFile(outName,'project',code,'');
  if(res&&res.ok){
   markSavedBaseline(res.path||knownSavePath);
   note('已保存可继续编辑的课件文件：'+(res.path||res.name));
   return true;
  }
  if(res&&res.cancelled){note('已取消保存');return false}
  note('保存失败：'+((res&&res.error)||'未知错误'));
  return false;
 }catch(e){note('保存失败：'+(e.message||'未知错误'));return false}
}
function exportHtmlDialog(){
 if(!model)return;
 finishText(true);
 let filenameInput,allow;
 const box=ask('导出 HTML 副本','导出一份网页文件到指定位置。导出后仍保留全部撤销记录。','选择位置并导出',()=>{
  let name=filenameInput.value.trim().replace(/[\\/:*?"<>|]/g,'_');
  if(!name)throw Error('请填写文件名。');if(!/\.html?$/i.test(name))name+='.html';
  // 导出网页副本：自动剔除已【禁用此页】的页面（不影响原工作区与 Ctrl+S 保存）
  let exportDoc=model;
  try{
   const hasDisabled=Array.from(model.querySelectorAll('[data-wb-disabled="1"]')).length>0;
   if(hasDisabled){
    exportDoc=model.cloneNode(true);
    exportDoc.querySelectorAll('[data-wb-disabled="1"]').forEach(el=>el.remove());
    exportDoc.querySelectorAll('[data-wb-disabled]').forEach(el=>el.removeAttribute('data-wb-disabled'));
   }
  }catch(_){}
  let html=toHTML(exportDoc,true,allow.checked||!codeDriven);
  // Remove any data-wb-disabled attributes left on other pages in clean copy
  try{html=html.replace(/\sdata-wb-disabled="[^"]*"/g,'')}catch(_){}
  if(window.__annoSyncOutput){try{html=window.__annoSyncOutput(html)}catch(e){}}
  nativeHost.writeFile(name,'export',html,'').then(res=>{
   if(res&&res.ok)note('已导出到：'+(res.path||res.name));
   else if(res&&res.cancelled)note('已取消导出');
   else note('导出失败：'+((res&&res.error)||''));
  });
 });
 const field=inputField('文件名',filename.replace(/\.html?$/i,'')+'_edited.html',()=>{});filenameInput=field.lastChild;
 const label=element('label','','check');allow=element('input');allow.type='checkbox';allow.checked=allowPlay;label.append(allow,'保留原脚本运行，启用动画和互动');
 box.append(field);
 if(codeDriven)box.append(label,element('p','仅对可信文件勾选。'+(deck?'这份课件需要脚本才能翻页和互动。不勾选时将导出静态长页。':'不勾选时将禁用脚本，动态内容和翻页可能失效。'),'tip note'));
}
function openWithConfirm(fn){
 if(!model){fn();return}
 const doIt=()=>{try{fn()}catch(e){note(e.message||'打开失败')}update()};
 if(isDirty()){
  ask('打开新文件？','当前修改还没保存。你可以先保存，或直接打开（之后按 Ctrl+Z 可退回当前文档）。','打开（可撤销）',doIt);
  $('actions').prepend(button('先保存再打开',()=>{dialog.close();saveDocument(false).then(ok=>{if(ok)doIt()})}));
 }else doIt();
}

/* ---- Dynamic render (JS-generated content -> editable HTML, keeps SVG SMIL animations) ---- */
function hasDynamicScripts(doc){
 if(!doc)return false;
 return toArray(doc.scripts).some(s=>{const t=(s.type||'').toLowerCase();return (t!=='application/json'&&t!=='application/ld+json'&&(s.textContent||'').trim().length>0)||!!s.src});
}
function staticVisibleLength(doc){
 const c=doc.body.cloneNode(true);c.querySelectorAll('script,style,noscript,template').forEach(x=>x.remove());
 return (c.textContent||'').replace(/\s+/g,'').length;
}
function runDynamicScripts(raw,options={}){
 return new Promise(resolve=>{
  const frame=document.createElement('iframe');
  frame.style.cssText='position:fixed;left:-99999px;top:0;width:1366px;height:900px;visibility:hidden;pointer-events:none;border:0';
  frame.setAttribute('sandbox','allow-scripts allow-same-origin');
  frame.setAttribute('referrerpolicy','no-referrer');
  const csp='default-src \'none\'; script-src \'unsafe-inline\' \'unsafe-eval\'; style-src \'unsafe-inline\'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src \'none\'; form-action \'none\'; base-uri \'none\'';
  let settled=false;
  const cleanup=val=>{if(settled)return;settled=true;clearTimeout(hardTimer);frame.remove();resolve(val)};
  const hardTimer=setTimeout(()=>cleanup(null),12000);
  const injectCsp=html=>{
   if(/<meta[^>]+http-equiv=["']?Content-Security-Policy/i.test(html))return html;
   if(/<head[^>]*>/i.test(html))return html.replace(/<head[^>]*>/i,m=>m+'<meta http-equiv="Content-Security-Policy" content="'+csp+'">');
   return '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="'+csp+'"></head><body>'+html+'</body></html>';
  };
  frame.onload=async()=>{
   if(settled||frame.__done)return;frame.__done=true;
   await new Promise(r=>setTimeout(r,options.delay||1300));
   try{
    const d=frame.contentDocument;
    if(!d||!d.documentElement){cleanup(null);return}
    const clone=new DOMParser().parseFromString(d.documentElement.outerHTML,'text/html');
    clone.querySelectorAll('script').forEach(s=>s.remove());
    cleanup({html:'<!doctype html>\n'+clone.documentElement.outerHTML});
   }catch(e){cleanup(null)}
  };
  frame.srcdoc=injectCsp(raw);
  document.body.appendChild(frame);
 });
}
async function runDynamicRenderOn(raw,name){
 note('正在运行脚本并生成完整页面内容…');
 const beforeSnap=model?snapshotDoc():null;
 const result=await runDynamicScripts(raw,{});
 if(!result||!result.html){note('动态渲染未完成，页面保持不变');return}
 loadHtmlInternal(result.html,name||filename,false,{selector:'body',size:$('size').value,keepHistory:!!beforeSnap,keepKnownPath:true,_allowDynamicPrompt:false});
 if(beforeSnap)pushBigSnapshot(beforeSnap,'渲染后编辑');else markSavedBaseline('');
 // Default pause heavy SVG animations after render so editing is instant (user can resume via ▶ 播放动画). Export keeps animations.
 setTimeout(()=>{
  if(model&&typeof setSvgAnimationsPaused==='function'&&model.querySelectorAll('animate,animateMotion,animateTransform').length>60){
   if(window.__pauseCanvasAnims)window.__pauseCanvasAnims(true);else setSvgAnimationsPaused(true);
   note('已固化动态内容（已自动暂停画布动画保证编辑流畅，点上方「▶ 播放动画」可随时观看；导出文件动画照常） · Ctrl+Z 可撤销');
  }else{
   note('已固化动态内容，脚本已移除 · 可 Ctrl+Z 撤销');
  }
 },80);
}
$('runDynamic').onclick=()=>{
 if(!model)return;
 const currentHtml=toHTML(model),fname=filename;
 const hasCanvasApp=!!model.querySelector('canvas')&&!model.querySelector('.slide,.page,[data-slide],[data-page]');
 const undoKey=window.__cwPlatform==='macos'?'⌘Z':'Ctrl+Z';
 const desc=hasCanvasApp
  ?'检测到当前页面包含 Canvas 实时互动/特效。若想观看和体验互动特效，推荐直接点击右上角「预览」（不会删除脚本）。仍要运行脚本并固化当前静态 DOM、移除脚本吗？生成后按 '+undoKey+' 可随时撤销。'
  :'将在安全隔离环境中运行本页脚本，把脚本生成的表格、卡片、图表、SVG 固化成真实可编辑内容并移除脚本。生成后按 '+undoKey+' 可随时撤销。';
 ask('运行脚本生成静态可编辑内容',desc,'开始生成并编辑',()=>{
  if(typeof window.__runDynamicRenderSmart==='function'){
   window.__runDynamicRenderSmart(currentHtml,fname);
  }else{
   runDynamicRenderOn(currentHtml,fname);
  }
 });
 if(hasCanvasApp){
  $('actions').prepend(button('直接实时预览（推荐）',()=>{dialog.close();if(typeof startRun==='function')startRun();}));
 }
};

function applyPerfAndRefresh(){
 // On heavy SVG-animation documents, use compact page list (avoids spawning multiple full-SVG SMIL iframe instances)
 if(model&&model.querySelectorAll('animate, animateMotion, animateTransform').length>80){
  compact=true;
  icon($('density'),compact?'stack':'list');
  $('density').title='大型动画页面：已默认紧凑列表以保证流畅';
 }
}
function maybeOfferDynamicPrompt(){
 if(!model)return;
 if(!hasDynamicScripts(model))return;
 // Interactive WebGL / Canvas apps without explicit slides should NOT auto-prompt to strip scripts
 if(model.querySelector('canvas')&&!model.querySelector('.slide,.page,[data-slide],[data-page]'))return;
 const staticLen=staticVisibleLength(model);
 const scriptChars=toArray(model.scripts).reduce((a,s)=>a+(s.textContent||'').length,0);
 if(staticLen<900&&scriptChars>3000){
  const rawHtml=toHTML(model),fname=filename;
  ask('检测到动态生成的网页','这份网页的内容由脚本生成。先点「渲染后编辑」把内容加载出来再改，画面才完整。','渲染后编辑（推荐）',()=>{
   runDynamicRenderOn(rawHtml,fname);
  });
  if($('actions').firstElementChild)$('actions').firstElementChild.textContent='暂不渲染，直接编辑';
 }
}


/* Hook addPage so newly inserted pages are marked 「待 AI 生成」 and open notes panel */
const __origAddPageForAnno=addPage;
addPage=function(copy=false,anchor=here,opts){
 __origAddPageForAnno.apply(this,arguments);
 // Manual '+' / right-click insert produces a clean blank page so user can type directly.
 // Only explicit AI-generation callers passing {forGenerate:true} mark intent=generate.
 if(!copy&&opts&&opts.forGenerate&&model&&here&&anchor){
  try{
   if(typeof window.__markNewPageForGeneration==='function')window.__markNewPageForGeneration(here);
  }catch(e){}
 }
};

// ===================== Unified Exit Confirmation Dialog (matches workbench UI, never Windows MessageBox) =====================
(()=>{
 let __exitBusy=false;
 function postExit(action){
  try{
   const ov=document.getElementById('cwExitOverlay');
   const scope=(ov&&ov.dataset.exitScope)||window.__cwExitPromptScope||'';
   window.__cwExitPromptScope='';
   if(nativeHost&&nativeHost.available)window.chrome.webview.postMessage({type:'exitDecisionReq',action,scope});
  }catch(_){}
 }
 function removeExitDialog(){
  const el=document.getElementById('cwExitOverlay');
  if(el){try{el.close()}catch(_){}el.remove()}

 }
 function __exitKeyGuard(e){
  const dlg=document.getElementById('cwExitOverlay');
  if(!dlg||!dlg.open)return;
  if(e.key==='Escape'){
   if(__exitBusy){e.preventDefault();e.stopImmediatePropagation();return}
   e.preventDefault();e.stopImmediatePropagation();
   removeExitDialog();
   postExit('cancel');
  }else if(e.key==='Enter'&&!__exitBusy){
   const tag=(e.target&&e.target.tagName)||'';
   if(tag==='TEXTAREA')return;
   e.preventDefault();e.stopImmediatePropagation();
   const mainBtn=document.getElementById('cwExitSaveBtn');
   if(mainBtn&&!mainBtn.disabled)mainBtn.click();
  }
 }

 // Register ONCE at module load so our window-capture handler precedes other modules' Escape interceptors
 window.addEventListener('keydown',__exitKeyGuard,true);
 window.__showUnifiedExitDialog=function(){
  const existing=document.getElementById('cwExitOverlay');
  if(existing){
   if(existing.open){try{existing.focus()}catch(_){}return true}
   existing.remove();
  }
  if(__exitBusy)return true;

  // Only prompt when there are genuinely unsaved changes. Otherwise close immediately without annoying user.
  const dirty=(function(){try{if(typeof window.__desktopIsDirty==='function')return !!window.__desktopIsDirty();return typeof isDirty==='function'?!!isDirty():false}catch(_){return false}})();
  if(!dirty){postExit('discard');return true}

  // Use dedicated dialog element reusing the native `dialog` class & motion system, with exact theme tokens.
  const dlg=document.createElement('dialog');
  dlg.id='cwExitOverlay';
  dlg.className='cwExitDialog';
  dlg.setAttribute('aria-labelledby','cwExitTitle');

  const styleId='__cwExitDialogStyles';
  if(!document.getElementById(styleId)){
   const st=document.createElement('style');st.id=styleId;
   st.textContent=[
    'dialog.cwExitDialog{position:fixed!important;inset:0!important;margin:auto!important;box-sizing:border-box;width:min(470px,calc(100vw - 32px));max-height:88vh!important;padding:0!important;border:1px solid #dce8e2!important;border-radius:16px!important;background:#fff;color:#153c33;box-shadow:0 22px 60px rgba(9,45,37,.20),0 4px 14px rgba(9,45,37,.06)!important;overflow-x:hidden!important;overflow-y:auto!important}',
    '.cwExHead{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:22px 24px 0}',
    '.cwExTitleRow{display:flex;align-items:center;gap:11px}',
    '.cwExIcon{width:38px;height:38px;border-radius:11px;background:#fff5e8;color:#d47a16;display:grid;place-items:center;flex:none}',
    '.cwExTitle{font-size:17px;font-weight:700;color:#123a30;margin:0;letter-spacing:-.01em;line-height:1.35}',
    '.cwExX{width:28px;height:28px;border-radius:50%;border:1px solid #e3ece7;background:#f4f8f6;color:#58756c;font-size:18px;line-height:1;display:flex;align-items:center;justify-content:center;cursor:pointer;padding:0;flex:none;transition:background .15s}',
    '.cwExX:hover{background:#e8f2ee;color:#0a6756}',
    '.cwExX:disabled{opacity:.4;cursor:default}',
    '.cwExBody{padding:14px 24px 0}',
    '.cwExSub{font-size:13.5px;color:#4a6a60;line-height:1.65;margin:0}',
    '.cwExFileCard{margin-top:14px;background:#f5f9f7;border:1px solid #e3efe9;border-radius:10px;padding:11px 13px;display:flex;align-items:center;gap:11px}',
    '.cwExFileIco{width:30px;height:32px;border-radius:6px;background:#e4f3ec;color:#08755f;display:grid;place-items:center;font-size:9.5px;font-weight:700;letter-spacing:.02em;flex:none}',
    '.cwExFileInfo{min-width:0;flex:1}',
    '.cwExFileName{font-size:13.5px;font-weight:650;color:#153c33;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.cwExFileDest{font-size:11.5px;color:#6b887e;margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.cwExHint{margin-top:11px;font-size:12px;color:#7c968d;line-height:1.5}',
    '.cwExWarn{margin-top:10px;font-size:12.5px;color:#b34035;background:#fff3f1;border:1px solid #f6d5d0;border-radius:8px;padding:8px 11px;display:none;line-height:1.45}',
    '.cwExFoot{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;padding:20px 24px 22px;margin-top:4px}',
    '.cwExGroup{display:flex;gap:9px;align-items:center;flex-wrap:wrap}',
    '.cwExBtn{height:36px;padding:0 15px;border-radius:8px;font-size:13px;font-weight:550;cursor:pointer;border:1px solid #d6e3dd;background:#fff;color:#2f5248;white-space:nowrap;transition:background .15s,border-color .15s,box-shadow .15s;display:inline-flex;align-items:center;justify-content:center;gap:6px}',
    '.cwExBtn:hover{background:#f4f8f6;border-color:#c4d8cf}',
    '.cwExBtn:focus-visible{outline:3px solid rgba(10,133,112,.25);outline-offset:1px}',
    '.cwExBtn:disabled{opacity:.55;cursor:default}',
    '.cwExBtnDanger{color:#b33f35;border-color:transparent;background:transparent}',
    '.cwExBtnDanger:hover{background:#fff2f0;border-color:#f4d2cd}',
    '.cwExBtnMain{background:#096859!important;border-color:#096859!important;color:#fff!important;font-weight:650!important;padding:0 19px!important}',
    '.cwExBtnMain:hover{background:#075448!important;border-color:#075448!important}',
    '.cwExSpinner{width:13px;height:13px;border:2px solid rgba(255,255,255,.4);border-top-color:#fff;border-radius:50%;animation:cwExSpin .7s linear infinite;display:none}',
    '@keyframes cwExSpin{to{transform:rotate(360deg)}}',
    '.cwExBtnMain.loading .cwExSpinner{display:block}',
    '.cwExBtnMain.loading .cwExBtnTxt{opacity:.9}'
   ].join('\n');
   document.head.appendChild(st);
  }

  // Determine target destination description
  let knownPath='';
  try{knownPath=(typeof knownSavePath==='string')?knownSavePath:''}catch(_){}
  let fname='untitled.html';
  try{fname=(typeof filename==='string'&&filename)?filename:'untitled.html'}catch(_){}
  const shortDir=knownPath?(knownPath.length>46?'…'+knownPath.slice(knownPath.length-43):knownPath):'';
  const destText=knownPath?('将保存到：'+shortDir):'尚未指定保存位置，点击后让你选择保存位置';

  dlg.innerHTML=[
   '<div class="cwExHead">',
    '<div class="cwExTitleRow">',
     '<div class="cwExIcon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 9v4"/><path d="M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/></svg></div>',
     '<h2 class="cwExTitle" id="cwExitTitle">退出前保存修改？</h2>',
    '</div>',
    '<button type="button" class="cwExX" id="cwExitX" title="取消并继续编辑 (Esc)" aria-label="关闭">×</button>',
   '</div>',
   '<div class="cwExBody">',
    '<p class="cwExSub">当前课件还有未保存的修改，退出后未保存的内容将丢失。</p>',
    '<div class="cwExFileCard">',
     '<div class="cwExFileIco">HTML</div>',
     '<div class="cwExFileInfo"><div class="cwExFileName" id="cwExFileName"></div><div class="cwExFileDest" id="cwExFileDest"></div></div>',
    '</div>',
    '<div class="cwExHint">选择「保存并退出」将按原样保存 HTML 网页（含批注数据，下次打开可继续编辑）。</div>',
    '<div class="cwExWarn" id="cwExWarn" role="alert"></div>',
   '</div>',
   '<div class="cwExFoot">',
    '<button type="button" class="cwExBtn cwExBtnDanger" id="cwExitDiscardBtn">不保存退出</button>',
    '<div class="cwExGroup">',
     '<button type="button" class="cwExBtn" id="cwExitCancelBtn">取消</button>',
     '<button type="button" class="cwExBtn cwExBtnMain" id="cwExitSaveBtn"><span class="cwExSpinner"></span><span class="cwExBtnTxt">保存并退出</span></button>',
    '</div>',
   '</div>'
  ].join('');

  const exitScope=window.__cwExitPromptScope||'';
  window.__cwExitPromptScope='';
  dlg.dataset.exitScope=exitScope;
  if(exitScope==='tab'){
   const ht=dlg.querySelector('#cwExitTitle');if(ht)ht.textContent='关闭标签前保存修改？';
   const hi=dlg.querySelector('.cwExHint');if(hi)hi.textContent='保存后可随时重新打开该文件继续编辑；选择「不保存退出」将仅关闭此标签，不影响其他标签。';
   const sb=dlg.querySelector('#cwExitSaveBtn .cwExBtnTxt');if(sb)sb.textContent='保存并关闭标签';
  }else{
   const hi=dlg.querySelector('.cwExHint');if(hi)hi.textContent='保存此标签的修改后将继续检查其他标签；选择「保存并退出」按原样保存 HTML 网页（含批注数据）。';
  }

  dlg.querySelector('#cwExFileName').textContent=fname;
  const destEl=dlg.querySelector('#cwExFileDest');
  destEl.textContent=destText;
  if(knownPath)destEl.title=knownPath;

  function cancelExit(){
   if(__exitBusy)return;
   removeExitDialog();
   postExit('cancel');
  }
  dlg.querySelector('#cwExitX').onclick=cancelExit;
  dlg.querySelector('#cwExitCancelBtn').onclick=cancelExit;
  dlg.addEventListener('cancel',e=>{e.preventDefault();cancelExit()});
  // Clicking backdrop cancels (standard desktop UX)
  dlg.addEventListener('click',e=>{
   if(__exitBusy)return;
   const r=dlg.getBoundingClientRect();
   if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)cancelExit();
  });

  // Close OTHER dialogs if open? Do NOT close user's work; place exit dialog on top layer via showModal (browsers stack modal dialogs cleanly).
  document.body.appendChild(dlg);
  dlg.showModal();


  // Discard exit
  dlg.querySelector('#cwExitDiscardBtn').onclick=()=>{
   if(__exitBusy)return;
   removeExitDialog();
   postExit('discard');
  };

  // Save & exit
  const saveBtn=dlg.querySelector('#cwExitSaveBtn');
  saveBtn.onclick=async function(){
   if(__exitBusy)return;
   __exitBusy=true;
   const btns=dlg.querySelectorAll('button');
   btns.forEach(b=>b.disabled=true);
   saveBtn.classList.add('loading');
   saveBtn.querySelector('.cwExBtnTxt').textContent='正在保存…';
   const warn=dlg.querySelector('#cwExWarn');
   warn.style.display='none';

   let ok=false,errMsg='';
   try{
    if(typeof saveDocument==='function'){
     ok=await saveDocument(false);
    }else{
     errMsg='保存功能尚未就绪';
    }
   }catch(err){
    ok=false;errMsg=(err&&err.message)?err.message:String(err);
   }

   if(ok){
    // Saved cleanly -> also flush any pending notes into model synchronously just in case? saveDocument already syncs notes into exported HTML & marks baseline.
    // Clear dirty flag so no other prompt triggers and close the window immediately.
    try{savedVer=verNow;changed=serial;}catch(_){}
    removeExitDialog();
    postExit('discard');
    __exitBusy=false;
    return;
   }

   // Save failed OR user cancelled Save As -> STAY in app & keep dialog open (never lose work)
   __exitBusy=false;
   const btns2=dlg.querySelectorAll('button');
   btns2.forEach(b=>b.disabled=false);
   saveBtn.classList.remove('loading');
   saveBtn.querySelector('.cwExBtnTxt').textContent='保存并退出';
   if(errMsg){
    warn.textContent='保存失败：'+errMsg+'（文件未关闭，请重试或选择「不保存退出」）';
   }else{
    warn.textContent='已取消保存，文件暂未关闭。如需保存可重新点击「保存并退出」，或按 Esc 返回编辑。';
   }
   warn.style.display='block';
   try{saveBtn.focus()}catch(_){}
  };

  setTimeout(()=>{try{saveBtn.focus()}catch(_){}},30);
  return true;
 };
})();

// Polished selection outline: never draw a giant amber frame around the entire page root (which looks like stray yellow bars);
// use a crisp brand-teal accent for real selected objects, and clean non-yellow style.
(function(){
 if(document.getElementById('__cwSelectPolishCss'))return;
 const st=document.createElement('style');st.id='__cwSelectPolishCss';
 st.textContent='#screen{border:none}';
 // Inject into preview mirror document whenever it renders
 const applySelStyle=(doc)=>{
  if(!doc||!doc.head)return;
  let s=doc.getElementById('__cwPickStyle');
  if(!s){s=doc.createElement('style');s.id='__cwPickStyle';doc.head.appendChild(s)}
  s.textContent='[data-studio-pick]{outline:2px solid #0e8f78!important;outline-offset:2px!important;cursor:move!important} [data-studio-point]{outline:1.5px dashed rgba(20,143,120,.55)!important;outline-offset:2px!important}';
 };
 const scr=document.getElementById('screen');
 if(scr){
  scr.addEventListener('load',()=>{setTimeout(()=>applySelStyle(scr.contentDocument),0)});
  setInterval(()=>{try{applySelStyle(scr.contentDocument)}catch(_){}},1200);
 }
 // Prevent selecting page root container visually as a giant yellow frame: intercept inspect so when el===here we treat selection as list-level (no huge outline box)
 const __origInspectForPick=inspect;
 inspect=function(el){
  if(el&&typeof here!=='undefined'&&el===here){
   // Selecting the whole page root itself -> show empty/list inspector without yellow outline on page container
   selected=null;
   __origInspectForPick.call(this,null);
   if(el)el.setAttribute('data-studio-page-root','1');
   return;
  }
  return __origInspectForPick.apply(this,arguments);
 };
})();
