/* ===================== 专业增强套件：批注防丢与草稿恢复 / 纯净成品导出 / 全部批注总览 / AI 圈选证据截图包 ===================== */
(()=>{
 const $=id=>document.getElementById(id);
 const hasHost=!!(window.chrome&&window.chrome.webview);
 const hostReq=(type,fields,timeoutMs)=>{
  return new Promise(resolve=>{
   if(!hasHost){resolve(null);return}
   const reqId='pro_'+Math.random().toString(36).slice(2,10)+'_'+Date.now();
   const timer=setTimeout(()=>{window.chrome.webview.removeEventListener('message',onMsg);resolve(null)},timeoutMs||30000);
   function onMsg(e){
    let raw=e.data,m=raw;
    if(typeof raw==='string'){try{m=JSON.parse(raw)}catch(_){return}if(typeof m==='string'){try{m=JSON.parse(m)}catch(_){return}}}
    if(m&&m.__cwReply===reqId){
     clearTimeout(timer);window.chrome.webview.removeEventListener('message',onMsg);
     let p=m.payload;if(typeof p==='string'){try{p=JSON.parse(p)}catch(_){}}
     resolve(p);
    }
   }
   window.chrome.webview.addEventListener('message',onMsg);
   window.chrome.webview.postMessage(Object.assign({type,reqId},fields||{}));
  });
 };

 // ---------- Dirty tracking (CRITICAL: original C# CheckCloseConfirmationAsync calls window.__desktopIsDirty() which was never defined!) ----------
 const origDirty=window.__desktopIsDirty;
 window.__desktopIsDirty=function(){
  try{
   if(typeof isDirty==='function'&&isDirty())return true;
   if(origDirty&&origDirty()===true)return true;
   // Also treat unsaved annotation edits (already in past since last saved snapshot) as dirty
   if(typeof past!=='undefined'&&typeof savedVer!=='undefined'&&typeof verNow!=='undefined'){
    if(model){
     const unsavedAnno=past.some(s=>s.vAfter>savedVer&&(s.kind==='anno'||s.kind==='mark'));
     if(unsavedAnno)return true;
    }
   }
  }catch(_){}
  return false;
 };

 // ---------- Feature 1: Autosave draft to local disk + restore banner ----------
 function docKeyForPathOrName(path,name){
  const base=(path||name||'untitled').replace(/\\/g,'/');
  return base;
 }
 function currentDocKey(){
  const p=(typeof knownSavePath!=='undefined'&&knownSavePath)?knownSavePath:('name:'+(typeof filename!=='undefined'?filename:'untitled'));
  return docKeyForPathOrName(p,p);
 }
 function collectNoteBundle(){
  if(!model)return null;
  let annoExtra='',markJson='[]';
  try{annoExtra=window.__annoSnapshotExtra?window.__annoSnapshotExtra():''}catch(_){annoExtra=''}
  try{markJson=window.__markupNotesRef?JSON.stringify(window.__markupNotesRef()):'[]'}catch(_){markJson='[]'}
  // Large-doc guardrail: never serialize multi-MB HTML repeatedly in background drafts (only notes & marks are backed up).
  const approxSize=(model.body?model.body.innerHTML.length:0);
  const heavy=approxSize>1200000;
  const htmlText=heavy?'':toHTML(model);
  return {v:1,key:currentDocKey(),name:filename||'',path:(typeof knownSavePath!=='undefined'?knownSavePath:''),html:htmlText,notesOnly:heavy,pageIndex:(typeof roots!=='undefined'&&roots&&roots.indexOf(here)>=0)?roots.indexOf(here):0,savedVer:(typeof savedVer!=='undefined'?savedVer:0),verNow:(typeof verNow!=='undefined'?verNow:0),annoExtra,markJson,ts:Date.now(),timeStr:new Date().toLocaleString('zh-CN',{hour12:false})};
 }
 function countNotesInBundle(b){
  let n=0;
  try{const a=JSON.parse(b.annoExtra||'{}');Object.values(a.pages||{}).forEach(p=>{n+=(p.notes||[]).filter(x=>!x.done).length});if(a.docInstruction)n++}catch(_){}
  try{n+=JSON.parse(b.markJson||'[]').filter(m=>!m.done).length}catch(_){}
  return n;
 }

 let lastAutosaveHash='',autosaveTimer=null,restorePromptedFor='';
 function scheduleAutosave(){
  if(!model)return;
  if(autosaveTimer)clearTimeout(autosaveTimer);
  autosaveTimer=setTimeout(writeAutosaveNow,2200);
 }
 async function writeAutosaveNow(force){
  if(!model)return;
  try{
   const b=collectNoteBundle();if(!b)return;
   // Only save draft when there are actual unsaved changes (dirty) OR active notes, and signature changed
   const sig=JSON.stringify([b.annoExtra,b.markJson,b.html.length,b.verNow,b.savedVer]);
   if(!force&&sig===lastAutosaveHash)return;
   lastAutosaveHash=sig;
   await hostReq('autosaveWriteReq',{key:b.key,json:JSON.stringify(b)},15000);
  }catch(_){}
 }
 // Listen to all note mutations by polling lightweight signature (cheap, 2s interval) + UI events
 setInterval(()=>{
  if(!model)return;
  const k=currentDocKey();
  if(restorePromptedFor!==k){restorePromptedFor=k;checkDraftForCurrentDoc();return}
  try{
   const dirtyHere=(typeof window.__desktopIsDirty==='function'&&window.__desktopIsDirty());
   if(dirtyHere)scheduleAutosave();
  }catch(_){}
 },2500);

 // Clear autosave draft after successful manual save of same doc
 const origNativeWrite=(typeof nativeHost!=="undefined"&&nativeHost)?nativeHost.writeFile:null;
 if(origNativeWrite){
  nativeHost.writeFile=function(suggested,kind,content,known){
   return origNativeWrite.apply(this,arguments).then(res=>{
    if(res&&res.ok&&(kind==='save'||kind==='saveas')){
     const target=res.path||known||'';
     hostReq('autosaveClearReq',{key:docKeyForPathOrName(target,target)}).catch(()=>{});
     if(target&&knownSavePath)hostReq('autosaveClearReq',{key:docKeyForPathOrName(knownSavePath,knownSavePath)}).catch(()=>{});
    }
    return res;
   });
  };
 }

 async function checkDraftForCurrentDoc(){
  if(!model)return;
  const key=currentDocKey();
  const r=await hostReq('autosaveFindReq',{key},12000);
  if(!r||!r.ok||!r.json)return;
  let draft=null;
  try{draft=typeof r.json==='string'?JSON.parse(r.json):r.json}catch(_){return}
  if(!draft||(draft.notesOnly?!draft.annoExtra:!draft.html))return;
  const curAnno=window.__annoSnapshotExtra?window.__annoSnapshotExtra():'';
  const curMark=window.__markupNotesRef?JSON.stringify(window.__markupNotesRef()):'[]';
  const htmlSame=draft.notesOnly?true:(draft.html===toHTML(model));
  if(draft.annoExtra===curAnno&&draft.markJson===curMark&&htmlSame){
   // Identical to current clean state -> auto-clear stale draft silently
   hostReq('autosaveClearReq',{key}).catch(()=>{});
   return;
  }
  // Don't show duplicate banner for same draft timestamp
  if(window.__shownDraftTs&&window.__shownDraftTs[key]===draft.ts)return;
  if(!window.__shownDraftTs)window.__shownDraftTs={};
  window.__shownDraftTs[key]=draft.ts;
  showDraftBanner(draft);
 }

 function applyNotesDraft(draft){
  try{if(draft.annoExtra&&window.__annoRestoreExtra)window.__annoRestoreExtra(draft.annoExtra)}catch(_){}
  try{
   const arr=JSON.parse(draft.markJson||'[]');
   const ref=window.__markupNotesRef?window.__markupNotesRef():null;
   if(ref){ref.length=0;arr.forEach(x=>ref.push(x))}
   if(window.__markupRenderOverlays)window.__markupRenderOverlays();
   if(window.__refreshAnnoUI)window.__refreshAnnoUI(true);
  }catch(_){}
  if(typeof note==='function')note('已恢复上次未保存的批注与圈画标记');
 }

 function showDraftBanner(draft){
  $('cwDraftBanner')?.remove();
  const b=document.createElement('div');b.id='cwDraftBanner';
  const n=countNotesInBundle(draft);
  b.innerHTML='<span style="font-size:13px">检测到上次未保存的草稿'+(n?('（含 '+n+' 条未完成批注）'):'（正文修改）')+'<br><small style="opacity:.85;font-size:11.5px">自动备份于 '+draft.timeStr+'</small></span>';
  Object.assign(b.style,{position:'fixed',top:'66px',left:'50%',transform:'translateX(-50%)',zIndex:'1060',background:'#1f2937',color:'#fff',padding:'11px 16px',borderRadius:'12px',boxShadow:'0 10px 30px #0000003a',display:'flex',alignItems:'center',gap:'14px',maxWidth:'92vw'});
  const mkBtn=(t,bg,color,fn)=>{const btn=document.createElement('button');btn.type='button';btn.textContent=t;Object.assign(btn.style,{background:bg,color,border:'none',padding:'7px 12px',borderRadius:'8px',fontWeight:'600',cursor:'pointer',fontSize:'12.5px',whiteSpace:'nowrap'});btn.onclick=fn;return btn};
  b.appendChild(mkBtn('恢复草稿','#34d399','#0f2e24',async()=>{
   try{
    if(draft.notesOnly){
     // Notes-only draft: apply annotations directly onto currently open document (fast, zero reload of multi-MB file)
     applyNotesDraft(draft);
     b.remove();
     return;
    }
    openHtmlSwitch(draft.html,draft.name||filename,{knownPath:draft.path||'',dirty:true});
    setTimeout(()=>{
     try{if(draft.annoExtra&&window.__annoRestoreExtra)window.__annoRestoreExtra(draft.annoExtra)}catch(_){}
     try{
      const arr=JSON.parse(draft.markJson||'[]');
      const ref=window.__markupNotesRef?window.__markupNotesRef():null;
      if(ref){ref.length=0;arr.forEach(x=>ref.push(x))}
      if(window.__markupRenderOverlays)window.__markupRenderOverlays();
      if(window.__refreshAnnoUI)window.__refreshAnnoUI(true);
     }catch(_){}
     b.remove();note('已恢复上次未保存的草稿与批注');
    },450);
   }catch(e){note('恢复失败：'+(e.message||e))}
  }));
  b.appendChild(mkBtn('忽略此草稿','rgba(255,255,255,.14)','#fff',async()=>{
   await hostReq('autosaveClearReq',{key:draft.key});
   b.remove();note('已忽略该草稿');
  }));
  const close=document.createElement('button');close.type='button';close.textContent='×';Object.assign(close.style,{background:'transparent',border:'none',color:'#cbd5e1',fontSize:'18px',cursor:'pointer',padding:'0 2px'});close.onclick=()=>b.remove();
  b.appendChild(close);
  document.body.appendChild(b);
 }

 // ---------- Feature 2: Clean HTML export (zero annotations / zero AI markers) ----------
 function stripAllWorkbenchAnnotations(html,removeDisabledPages){
  const doc=new DOMParser().parseFromString(html,'text/html');
  // Remove disabled pages when exporting clean final product (default true unless caller passes false)
  if(removeDisabledPages!==false){
   doc.querySelectorAll('[data-wb-disabled="1"]').forEach(el=>el.remove());
  }
  doc.querySelectorAll('[data-wb-disabled]').forEach(el=>el.removeAttribute('data-wb-disabled'));
  // Remove embedded JSON & style blocks of annotations and markups
  doc.querySelectorAll('script#__wbPageNotes,script#__wbMarkupNotes,script#__wbTargetMarkupTasks,style[data-wb-anno-badge],#psBatchBar,#__wbMarkupEditor,#__wbMarkupLayer').forEach(e=>e.remove());
  // Remove all comment nodes related to AI tasks / annotations
  const walker=doc.createTreeWalker(doc,128);
  const rm=[];let cn;
  while((cn=walker.nextNode())){
   const v=cn.nodeValue||'';
   if(/WB-ANNOTATIONS:|页面圈选\/图钉定点批注协议|智能体零提示词任务包|__wbTargetMarkupTasks|wb-markup|WB-MARKUP/i.test(v))rm.push(cn);
  }
  rm.forEach(n=>n.parentNode&&n.parentNode.removeChild(n));
  // Strip per-element AI attributes
  doc.querySelectorAll('[data-ai-target-note],[data-ai-task],[data-ai-generate],[data-wb-uid]').forEach(el=>{
   el.removeAttribute('data-ai-target-note');
   el.removeAttribute('data-ai-task');
   el.removeAttribute('data-ai-generate');
  });
  // Strip inline outlines/highlights left by studio edit indicators (keep user's real styling)
  doc.querySelectorAll('[data-studio-point],[data-studio-pick],[data-studio-el]').forEach(el=>{
   el.removeAttribute('data-studio-point');el.removeAttribute('data-studio-pick');el.removeAttribute('data-studio-el');
  });
  return '<!doctype html>\n'+doc.documentElement.outerHTML;
 }

 async function exportCleanProduct(){
  if(!model){note('请先打开课件再导出');return}
  try{if(typeof finishText==='function')finishText(true)}catch(_){}
  // Start from model WITHOUT __annoSyncOutput (so no embedded note scripts are added)
  let raw=toHTML(model,true,false);
  const cleanHtml=stripAllWorkbenchAnnotations(raw);
  const base=(filename||'课件').replace(/\.html?$/i,'').replace(/[\\/:*?"<>|]/g,'_');
  const r=await hostReq('saveCleanHtmlReq',{name:base+'_clean.html',content:cleanHtml},180000);
  if(r&&r.ok){note('已导出纯净成品（不含任何批注）到：'+(r.name||r.path))}
  else if(r&&r.cancelled){note('已取消导出纯净成品')}
  else{note('导出失败：'+((r&&r.error)||'未知原因'))}
 }

 function attachCleanExportToMenu(){
  const menu=$('saveMoreDropdown');if(!menu||$('smCleanProduct'))return;
  const item=document.createElement('button');item.type='button';item.id='smCleanProduct';item.className='smItem';item.setAttribute('role','menuitem');
  const t=document.createElement('div');t.className='smTitle';t.style.color='#075e50';t.textContent='导出纯净成品（不带批注）…';
  const d=document.createElement('div');d.className='smDesc';d.textContent='定稿发给别人用：自动剔除全部批注、图钉圈画记录和 AI 标记，只留干净网页';
  item.append(t,d);
  item.onclick=e=>{e.stopPropagation();if(window.__closeSaveMoreMenu)window.__closeSaveMoreMenu();exportCleanProduct()};
  menu.insertBefore(item,menu.firstChild);

  // Also add a prominent small button in the batch/notes tools? Keep toolbar clean; put second shortcut inside Notes panel MCP/Loop card via hook below.
 }

 // ---------- Feature 3: All-notes overview panel (tab 3: 全部批注) ----------
 let overviewFilter='all'; // 'all' | 'pending' | 'done' | 'mark'

 function collectAllNotes(){
  const list=[];
  if(!model||!roots)return list;
  // A) Page-level notes from __annoStructuredList + intent labels
  const metaList=window.__annoStructuredList?window.__annoStructuredList():[];
  const annoExtraObj=(()=>{try{return JSON.parse(window.__annoSnapshotExtra?window.__annoSnapshotExtra():'{}')}catch(_){return {pages:{}}}})();
  roots.forEach((node,idx)=>{
   const uid=node.getAttribute('data-wb-uid')||'';
   const ent=annoExtraObj.pages?annoExtraObj.pages[uid]:null;
   if(ent){
    (ent.notes||[]).forEach((n,i)=>{
     list.push({key:'p_'+uid+'_'+i,kind:'page',pageIdx:idx+1,pageUid:uid,pageNode:node,text:n.text||'(未填写内容)',done:!!n.done,rawId:i,pageUidKey:uid,intent:ent.intent||'modify'});
    });
   }
  });
  // B) Markup annotations (pin/rect/ellipse/lasso)
  const marks=window.__markupNotesRef?window.__markupNotesRef():[];
  const kindLabel={pin:'图钉',rect:'矩形圈选',ellipse:'椭圆圈选',lasso:'自由圈画'};
  marks.forEach(m=>{
   const idx=roots.findIndex(n=>n.getAttribute('data-wb-uid')===m.pageUid);
   list.push({key:'m_'+m.id,kind:m.kind||'mark',kindLabel:kindLabel[m.kind]||'圈选',pageIdx:idx>=0?idx+1:1,pageUid:m.pageUid,text:m.text||'(未填写说明)',done:!!m.done,markObj:m});
  });
  return list;
 }

 function ensureOverviewTab(){
  if(!model)return;
  const tabs=$('wbTabs');
  if(!tabs){setTimeout(ensureOverviewTab,400);return}
  if(!$('tabAllNotes')){
   const b=document.createElement('button');b.type='button';b.id='tabAllNotes';b.textContent='全部批注';
   b.onclick=()=>switchToOverview();
   tabs.appendChild(b);
   // Keep all 3 tabs on ONE clean row in the right sidebar
   tabs.style.display='flex';
   tabs.style.flexWrap='nowrap';
   [...tabs.children].forEach(btn=>{btn.style.flex='1 1 0';btn.style.width='auto';btn.style.minWidth='0';btn.style.padding='0 4px';btn.style.fontSize='12px';btn.style.whiteSpace='nowrap'});
  }
  if(!$('wbAllNotesPanel')){
   const rightEl=document.querySelector('.right');
   const p=document.createElement('div');p.id='wbAllNotesPanel';p.className='scroll';
   rightEl.appendChild(p);
  }
  if(!window.__wbOvStyles){
   window.__wbOvStyles=true;
   const st=document.createElement('style');st.id='__wbOvStyles';
   st.textContent=[
    '#wbAllNotesPanel{display:none;padding:10px 10px 18px}',
    'body.wbAllOvMode #panel, body.wbAllOvMode #wbNotesPanel{display:none!important}',
    'body.wbAllOvMode #wbAllNotesPanel{display:block}',
    'body.wbAllOvMode .right>.row{display:flex!important}',
    '#wbAllNotesPanel .ovSummary{font-size:12px;color:#45675e;margin:2px 2px 10px;line-height:1.5}',
    '#wbAllNotesPanel .ovFilters{display:flex;gap:4px;flex-wrap:wrap;margin-bottom:10px}',
    '#wbAllNotesPanel .ovFilter{font-size:11.5px;padding:4px 8px;border-radius:14px;border:1px solid #d5e5de;background:#f7fbf9;color:#41635a;cursor:pointer}',
    '#wbAllNotesPanel .ovFilter.active{background:#076959;border-color:#076959;color:#fff;font-weight:600}',
    '#wbAllNotesPanel .ovRow{border:1px solid #ddeae4;border-radius:9px;padding:8px 9px;margin-bottom:7px;background:#fff;cursor:pointer;transition:border-color .12s,box-shadow .12s}',
    '#wbAllNotesPanel .ovRow:hover{border-color:#6fc4ad;box-shadow:0 2px 8px #07695918}',
    '#wbAllNotesPanel .ovRow.ovDone{opacity:.62;background:#f7faf9}',
    '#wbAllNotesPanel .ovMeta{display:flex;align-items:center;gap:5px;font-size:11px;color:#5b7b70;margin-bottom:4px;flex-wrap:wrap}',
    '#wbAllNotesPanel .ovPageTag{background:#e7f5f0;color:#076959;font-weight:700;border-radius:4px;padding:1px 6px}',
    '#wbAllNotesPanel .ovKindTag{background:#fff3e8;color:#b45309;border-radius:4px;padding:1px 5px;font-size:10.5px}',
    '#wbAllNotesPanel .ovCheck{margin-left:auto;display:inline-flex;align-items:center;gap:3px;cursor:pointer;font-size:11px;color:#55746b}',
    '#wbAllNotesPanel .ovText{font-size:12.5px;line-height:1.45;color:#173f35;word-break:break-word;white-space:pre-wrap}',
    '#wbAllNotesPanel .ovRow.ovDone .ovText{text-decoration:line-through;color:#6c877e}',
    '#wbAllNotesPanel .ovActions{display:flex;justify-content:flex-end;gap:6px;margin-top:5px}',
    '#wbAllNotesPanel .ovMiniBtn{font-size:11px;padding:2px 7px;border-radius:5px;border:1px solid #d8e6e0;background:#f8fbfa;color:#486d62;cursor:pointer}',
    '#wbAllNotesPanel .ovEmpty{text-align:center;color:#7b968d;font-size:12.5px;padding:26px 10px;line-height:1.7}',
    // Highlight pulse box on canvas when jumping to a note
    '#__ovFlashBox{position:fixed;z-index:2147483500;border:3px solid #10b981;background:rgba(16,185,129,.12);border-radius:8px;box-shadow:0 0 0 6px rgba(16,185,129,.16);pointer-events:none;transition:opacity .4s}'
   ].join('\n');
   document.head.appendChild(st);
  }
 }

 // Intercept switchTab('object'/'notes') so they clear wbAllOvMode cleanly
 function hookSwitchTabModes(){
  if(window.__wbOvSwitchHooked)return;
  window.__wbOvSwitchHooked=true;
  // Observe class changes on <body> for wbNotesMode
  new MutationObserver(muts=>{
   // Guard strictly against no-op classList mutations (in browsers, classList.remove() of absent token STILL queues a mutation record -> infinite loop!)
   if(!muts||!muts.length)return;
   const needClean=document.body.classList.contains('wbNotesMode')&&(document.body.classList.contains('wbAllOvMode')||!!($('tabAllNotes')&&$('tabAllNotes').classList.contains('active')));
   if(needClean){
    document.body.classList.remove('wbAllOvMode');
    const tab=$('tabAllNotes');if(tab&&tab.classList.contains('active'))tab.classList.remove('active');
   }
  }).observe(document.body,{attributes:true,attributeFilter:['class']});
  // Also clicking 对象编辑 (#tabObjEdit) clears wbAllOvMode and active state on tabAllNotes
  document.addEventListener('click',e=>{
   const t=e.target&&e.target.closest?e.target.closest('#tabObjEdit,#tabPageNotes'):null;
   if(t){
    if(document.body.classList.contains('wbAllOvMode'))document.body.classList.remove('wbAllOvMode');
    const tb=$('tabAllNotes');if(tb&&tb.classList.contains('active'))tb.classList.remove('active');
   }
  },true);
 }
 hookSwitchTabModes();

 function switchToOverview(){
  if(!model){note('请先打开课件');return}
  document.body.classList.remove('wbNotesMode');
  document.body.classList.add('wbAllOvMode');
  if($('tabPageNotes'))$('tabPageNotes').classList.remove('active');
  if($('tabObjEdit'))$('tabObjEdit').classList.remove('active');
  if($('tabAllNotes'))$('tabAllNotes').classList.add('active');
  if($('rightSubBar'))$('rightSubBar').classList.remove('visible');
  renderOverviewPanel();
 }

 function renderOverviewPanel(){
  ensureOverviewTab();
  const box=$('wbAllNotesPanel');if(!box)return;
  box.replaceChildren();
  const all=collectAllNotes();
  const pending=all.filter(x=>!x.done).length, done=all.length-pending, marksOnly=all.filter(x=>x.kind!=='page').length;
  const sum=document.createElement('div');sum.className='ovSummary';
  sum.innerHTML='共 <b>'+all.length+'</b> 条批注 · <span style="color:#b45309;font-weight:600">待处理 '+pending+'</span> · 已完成 '+done+' · 其中圈选/图钉 '+marksOnly+' 条';
  box.appendChild(sum);

  const filters=document.createElement('div');filters.className='ovFilters';
  [['all','全部'],['pending','未完成'],['done','已完成'],['mark','仅圈选/图钉']].forEach(([k,label])=>{
   const b=document.createElement('button');b.type='button';b.className='ovFilter'+(overviewFilter===k?' active':'');b.textContent=label;
   b.onclick=e=>{e.stopPropagation();overviewFilter=k;renderOverviewPanel()};
   filters.appendChild(b);
  });
  box.appendChild(filters);

  let items=all.filter(it=>{
   if(overviewFilter==='pending')return !it.done;
   if(overviewFilter==='done')return it.done;
   if(overviewFilter==='mark')return it.kind!=='page';
   return true;
  });
  // Pending first, then by page order
  items=items.slice().sort((a,b)=>(a.done-b.done)||(a.pageIdx-b.pageIdx));

  if(!items.length){
   const em=document.createElement('div');em.className='ovEmpty';
   em.textContent=all.length===0?'还没有任何批注。可用上方「图钉 / 矩形 / 椭圆 / 自由圈画」框选元素写批注，或在「本页批注」页签里写整页要求。':'当前筛选条件下没有批注。';
   box.appendChild(em);return;
  }

  const kindNames={page:'整页要求',pin:'图钉',rect:'矩形圈选',ellipse:'椭圆圈选',lasso:'自由圈画'};
  items.forEach(it=>{
   const row=document.createElement('div');row.className='ovRow'+(it.done?' ovDone':'');
   row.dataset.ovKey=it.key;
   const meta=document.createElement('div');meta.className='ovMeta';
   meta.appendChild(Object.assign(document.createElement('span'),{className:'ovPageTag',textContent:'第 '+it.pageIdx+' 页'}));
   meta.appendChild(Object.assign(document.createElement('span'),{className:'ovKindTag',textContent:kindNames[it.kind]||it.kindLabel||'批注'}));

   // Done toggle checkbox
   const lbl=document.createElement('label');lbl.className='ovCheck';
   const cb=document.createElement('input');cb.type='checkbox';cb.checked=it.done;cb.onclick=e=>e.stopPropagation();
   cb.onchange=e=>{e.stopPropagation();toggleNoteDone(it,cb.checked)};
   lbl.appendChild(cb);lbl.appendChild(document.createTextNode(it.done?'已完成':'完成'));
   meta.appendChild(lbl);
   row.appendChild(meta);

   row.appendChild(Object.assign(document.createElement('div'),{className:'ovText',textContent:it.text}));

   const act=document.createElement('div');act.className='ovActions';
   const bJump=document.createElement('button');bJump.type='button';bJump.className='ovMiniBtn';bJump.textContent='定位到画布';
   bJump.onclick=e=>{e.stopPropagation();jumpToNote(it)};
   act.appendChild(bJump);
   row.appendChild(act);

   row.onclick=()=>jumpToNote(it);
   box.appendChild(row);
  });
 }

 function toggleNoteDone(it,checked){
  // Use history-recorded undo path if possible
  if(it.kind==='page'){
   // Toggle via annoSnapshotExtra + annoRestoreExtra pushed as 'anno' history entry for Ctrl+Z support
   const before=window.__annoSnapshotExtra();
   const obj=JSON.parse(before||'{}');
   const ent=obj.pages&&obj.pages[it.pageUidKey];
   if(ent&&ent.notes&&ent.notes[it.rawId]){ent.notes[it.rawId].done=checked;
    const after=JSON.stringify(obj);
    window.__annoRestoreExtra(after);
    // Record into unified undo stack so Ctrl+Z works:
    if(typeof past!=='undefined'&&typeof verSeq!=='undefined'){const vBefore=verNow,vAfter=++verSeq;verNow=vAfter;changed=vAfter;past.push({kind:'anno',label:checked?'批注标为已完成':'批注恢复未完成',extraBefore:before,extraAfter:after,vBefore,vAfter});future=[];update()}
    if(typeof window.__refreshAnnoUI==='function')window.__refreshAnnoUI(false);
   }
  }else{
   // Markup mark done toggle -> push 'mark' history entry
   const marks=window.__markupNotesRef?window.__markupNotesRef():[];
   const m=marks.find(x=>x.id===it.markObj.id);
   if(m){
    const before=JSON.stringify(marks);
    m.done=checked;
    const after=JSON.stringify(marks);
    if(typeof past!=='undefined'&&typeof verSeq!=='undefined'){const vBefore=verNow,vAfter=++verSeq;verNow=vAfter;changed=vAfter;past.push({kind:'mark',label:checked?'标记完成':'标记未完成',before,after,vBefore,vAfter});future=[];update()}
    if(window.__markupRenderOverlays)window.__markupRenderOverlays();
   }
  }
  renderOverviewPanel();
 }

 function jumpToNote(it){
  if(!model||!roots.length)return;
  // Navigate to page if not current
  const targetPage=roots[Math.max(0,Math.min(roots.length-1,it.pageIdx-1))];
  const needSwitch=here!==targetPage;
  if(targetPage&&here!==targetPage){navigate(targetPage)}
  setTimeout(()=>{
   // Flash highlight around target area in top-level overlay
   $('__ovFlashBox')?.remove();
   const flash=document.createElement('div');flash.id='__ovFlashBox';
   document.body.appendChild(flash);
   let placed=false;
   if(it.kind==='page'){
    try{
     const rep=previewPeers.get(targetPage);
     if(rep){
      const r=rep.getBoundingClientRect();
      const scr=$('screen').getBoundingClientRect();
      const d=preview.contentDocument;
      const sx=scr.width/Math.max(1,d.documentElement.clientWidth), sy=scr.height/Math.max(1,d.documentElement.clientHeight);
      flash.style.left=(scr.left+r.left*sx)+'px';flash.style.top=(scr.top+r.top*sy)+'px';
      flash.style.width=Math.min(scr.width*0.9,r.width*sx)+'px';flash.style.height=Math.min(scr.height*0.9,r.height*sx)+'px';
      placed=true;
     }
    }catch(_){}
   }else{
    try{
     const m=it.markObj, rep=(previewPeers&&previewPeers.get(here))||(preview&&preview.contentDocument&&preview.contentDocument.body);
     if(rep&&m.rel){
      const hr=rep.getBoundingClientRect(), scr=$('screen').getBoundingClientRect(), d=preview.contentDocument;
      const sx=scr.width/Math.max(1,d.documentElement.clientWidth), sy=scr.height/Math.max(1,d.documentElement.clientHeight);
      const x=hr.left+m.rel.x*hr.width, y=hr.top+m.rel.y*hr.height, w=(m.rel.w||0.03)*hr.width, h=(m.rel.h||0.03)*hr.height;
      flash.style.left=(scr.left+x*sx-8)+'px';flash.style.top=(scr.top+y*sy-8)+'px';
      flash.style.width=(Math.max(30,w)*sx+16)+'px';flash.style.height=(Math.max(24,h)*sy+16)+'px';
      placed=true;
     }
    }catch(_){}
   }
   if(!placed){flash.style.left='30%';flash.style.top='35%';flash.style.width='40%';flash.style.height='30%'}
   setTimeout(()=>{flash.style.opacity='0'},1300);
   setTimeout(()=>flash.remove(),1800);
  },needSwitch?450:60);
 }

 // Refresh overview panel whenever notes/markups change (non-intrusive, keeps scroll pos)
 let lastOvSig='';
 setInterval(()=>{
  if(!document.body.classList.contains('wbAllOvMode')||!model)return;
  ensureOverviewTab();
  const sig=JSON.stringify(collectAllNotes().map(x=>[x.key,x.done,x.text]));
  if(sig!==lastOvSig){
   lastOvSig=sig;
   const box=$('wbAllNotesPanel'),st=box?box.scrollTop:0;
   renderOverviewPanel();
   if($('wbAllNotesPanel'))$('wbAllNotesPanel').scrollTop=st;
  }
 },900);

 // Also expose switchToOverview on clicking markup annotation quick button if user clicks "全部" anywhere later.
 window.__proNotesApi={
  collectAllNotes,
  renderOverviewPanel,
  switchToOverview,
  exportCleanProduct,
  stripAllWorkbenchAnnotations,
  writeAutosaveNow,
  checkDraftForCurrentDoc,
  showDraftBanner,
 };

 // ---------- Feature 5: Evidence screenshot pack (annotated PNGs for ChatGPT / Claude web AI) ----------
 // Collects page notes? Page-level notes are text instructions; for screenshots we capture pages that have MARKUP annotations (pin/rect/ellipse/lasso) + optionally pages with notes? Keep it focused: markup targets get drawn red boxes; pages with ONLY text page-notes get full-page screenshot with title banner? Better: capture EVERY page that has pending markup marks OR active page notes, grouping all target rects on that page with numbered badges [1],[2] matching an index table in README.txt!
 async function generateEvidenceScreenshots(destDir,baseName){
  if(!model)return {count:0,dir:''};
  const marks=window.__markupNotesRef?window.__markupNotesRef():[];
  const activeMarks=marks.filter(m=>!m.done&&m.text&&String(m.text).trim());
  if(!activeMarks.length)return {count:0,dir:''};

  const byPage=new Map();
  activeMarks.forEach(m=>{if(!byPage.has(m.pageUid))byPage.set(m.pageUid,[]);byPage.get(m.pageUid).push(m)});

  const dir=destDir||(knownSavePath?dirnameOf(knownSavePath):'');
  if(!dir)return {count:0,dir:''};
  const sep=dir.includes('\\')?'\\':'/';
  const shotDir=dir.replace(/[\\/]+$/,'')+sep+baseName+'_shots';
  const readmeLines=['『'+baseName+'』AI 圈选批注配图说明','====================================',''];

  const savedHere=here,savedSize=document.getElementById('size')?document.getElementById('size').value:'auto',savedZoom=zoom,savedScroll={x:document.getElementById('space').scrollLeft,y:document.getElementById('space').scrollTop};
  let shotCount=0, seqNo=0;
  const rootUids=roots.map(r=>r.getAttribute('data-wb-uid'));

  try{
   for(const [uid,pageMarks] of byPage.entries()){
    const pageIndex=rootUids.indexOf(uid);
    if(pageIndex<0)continue;
    const targetPage=roots[pageIndex];
    if(here!==targetPage){try{navigate(targetPage)}catch(_){}}
    await new Promise(r=>setTimeout(r,650));

    const d=preview.contentDocument;if(!d)continue;
    const rep=previewPeers.get(targetPage);
    if(!rep)continue;

    // Hide in-iframe markup overlay layer during shot so drawn badges don't double over C# crisp red boxes? Keep subtle, actually C# boxes are crisp on top.
    const boxes=[];
    const pageNotesLines=[];
    const sp=document.getElementById('space');

    // First compute box positions relative to preview iframe client rect
    const computeBoxesInScreen=()=>{
     const scr=preview.getBoundingClientRect();
     const rr=rep.getBoundingClientRect();
     const sx=scr.width/Math.max(1,d.documentElement.clientWidth), sy=scr.height/Math.max(1,d.documentElement.clientHeight);
     return pageMarks.map(m=>{
      const rel=m.rel||{x:0,y:0,w:0.04,h:0.04};
      const ix=rr.left+rel.x*rr.width, iy=rr.top+rel.y*rr.height;
      let iw=(rel.w||0)*rr.width, ih=(rel.h||0)*rr.height;
      if(m.kind==='pin'){
       return {x:scr.left+ix*sx+((rel.w||0)*rr.width*sx)/2-14, y:scr.top+iy*sy+((rel.h||0)*rr.height*sy)/2-14, w:28, h:28};
      }
      return {x:scr.left+ix*sx-6, y:scr.top+iy*sy-6, w:Math.max(24,iw*sx+12), h:Math.max(24,ih*sy+12)};
     });
    };

    // Scroll #space to center marks inside visible #space area
    let initialBoxes=computeBoxesInScreen();
    let bx0=Math.min(...initialBoxes.map(b=>b.x)), bx1=Math.max(...initialBoxes.map(b=>b.x+b.w));
    let by0=Math.min(...initialBoxes.map(b=>b.y)), by1=Math.max(...initialBoxes.map(b=>b.y+b.h));
    const spaceR=sp.getBoundingClientRect();
    sp.scrollLeft=Math.max(0,sp.scrollLeft+((bx0+bx1)/2-(spaceR.left+sp.clientWidth/2)));
    sp.scrollTop=Math.max(0,sp.scrollTop+((by0+by1)/2-(spaceR.top+sp.clientHeight/2)));
    await new Promise(r=>setTimeout(r,200));

    boxes.length=0;
    computeBoxesInScreen().forEach(b=>boxes.push(b));
    bx0=Math.min(...boxes.map(b=>b.x));bx1=Math.max(...boxes.map(b=>b.x+b.w));
    by0=Math.min(...boxes.map(b=>b.y));by1=Math.max(...boxes.map(b=>b.y+b.h));

    // Build legend & boxes; clamp boxes to crop region for C# rendering
    const cx0=Math.max(spaceR.left+2,Math.max(0,bx0-28)), cy0=Math.max(spaceR.top+2,Math.max(0,by0-28));
    const cx1=Math.min(spaceR.right-2,Math.min(window.innerWidth,bx1+28)), cy1=Math.min(spaceR.bottom-2,Math.min(window.innerHeight,by1+28));
    const cropX=Math.round(cx0), cropY=Math.round(cy0), cropW=Math.round(Math.max(140,cx1-cx0)), cropH=Math.round(Math.max(110,cy1-cy0));

    pageMarks.forEach((m,idx)=>{
     seqNo++;
     const label=String(m.text||'').replace(/\s+/g,' ').trim();
     pageNotesLines.push('['+seqNo+'] '+(kindLabelMap[m.kind]||'圈选')+'：'+(label||'(未填写文字说明，请按红框位置理解意图)'));
    });

    const outPath=shotDir+sep+'page_'+String(pageIndex+1).padStart(2,'0')+'.png';
    const res=await hostReq('captureEvidenceShotReq',{outPath,boxes,cropX,cropY,cropW,cropH},20000);
    if(res&&res.ok){
     shotCount++;
     readmeLines.push('第 '+(pageIndex+1)+' 页  ->  文件：page_'+String(pageIndex+1).padStart(2,'0')+'.png');
     pageNotesLines.forEach(l=>readmeLines.push('   '+l));
     readmeLines.push('');
    }
   }
  }catch(e){console.warn('evidence shots error',e)}
  finally{
   try{
    const sz=document.getElementById('size');if(sz)sz.value=savedSize;
    zoom=savedZoom;if(typeof resize==='function')resize();
   }catch(_){}
   try{
    if(savedHere&&here!==savedHere){navigate(savedHere);setTimeout(()=>{const sp=document.getElementById('space');if(sp){sp.scrollLeft=savedScroll.x;sp.scrollTop=savedScroll.y}},80)}
   }catch(_){}
  }

  if(shotCount>0){
   readmeLines.splice(3,0,'使用提示：把本文件夹里的 PNG 图片和刚导出的 HTML 批注版一起发给 AI（ChatGPT / Claude 等），然后说「开始」。AI 看到红框编号就能精准知道你指的是哪块区域。','说明：每张截图红框上的数字编号与下方 [编号] 一一对应。');
   const rTxt=readmeLines.join('\n');
   const b64=btoa(unescape(encodeURIComponent(rTxt)));
   await hostReq('writeBinaryFileReq',{path:shotDir+sep+'README.txt',b64},15000);
   return {count:shotCount,dir:shotDir};
  }
  return {count:0,dir:''};
 }
 const kindLabelMap={pin:'图钉批注',rect:'矩形框选批注',ellipse:'椭圆圈选批注',lasso:'自由圈画批注'};

 function dirnameOf(p){const i=Math.max(String(p||'').lastIndexOf('\\'),String(p||'').lastIndexOf('/'));return i>0?String(p).slice(0,i):''}

 // Hook into doExportAiTask by wrapping __loopApi.exportForAi & 导出批注版给AI button
 async function runEvidenceAfterExport(){
  try{
   const marks=window.__markupNotesRef?window.__markupNotesRef():[];
   if(!marks.some(m=>!m.done))return; // no active markup marks -> nothing visual to shoot
   const path=window.__loopApi?window.__loopApi.lastExportedPath():'';
   const dir=path?dirnameOf(path):'';
   if(!dir)return;
   const base=filename.replace(/\.html?$/i,'').replace(/[\\/:*?"<>|]/g,'_')+'_第'+Date.now().toString().slice(-4);
   note('正在生成圈选批注的标注截图，方便 AI 看图改稿…');
   const r=await generateEvidenceScreenshots(dir,base);
   if(r.count>0){
    window.__lastEvidenceDir=r.dir;
    // Non-intrusive toast with 打开截图文件夹 button
    showEvidenceToast(r.dir,r.count);
   }
  }catch(e){console.warn('runEvidenceAfterExport',e)}
 }

 function showEvidenceToast(dir,count){
  $('__evShotToast')?.remove();
  const t=document.createElement('div');t.id='__evShotToast';
  Object.assign(t.style,{position:'fixed',bottom:'56px',left:'50%',transform:'translateX(-50%)',zIndex:'1100',background:'#0b4f43',color:'#fff',padding:'10px 14px',borderRadius:'11px',boxShadow:'0 8px 24px #0003',display:'flex',alignItems:'center',gap:'12px',fontSize:'12.5px',maxWidth:'92vw'});
  const s=document.createElement('span');s.textContent='已生成 '+count+' 张圈选标注截图（红框+编号，可连同 HTML 一起发给网页 AI）';
  const b=document.createElement('button');b.type='button';b.textContent='打开截图文件夹';Object.assign(b.style,{background:'#f7d597',color:'#1c3932',border:'none',borderRadius:'6px',padding:'5px 10px',fontWeight:'700',cursor:'pointer'});b.onclick=()=>hostReq('openFolderPathReq',{path:dir});
  const x=document.createElement('button');x.type='button';x.textContent='×';Object.assign(x.style,{background:'transparent',color:'#fff',border:'none',fontSize:'16px',cursor:'pointer'});x.onclick=()=>t.remove();
  t.append(s,b,x);document.body.appendChild(t);
  setTimeout(()=>{t.remove()},20000);
 }

 function hookExportForEvidence(){
  if(typeof nativeHost==='undefined'||!nativeHost||nativeHost.__evWrapped)return;
  nativeHost.__evWrapped=true;
  const origWrite=nativeHost.writeFile;
  nativeHost.writeFile=function(suggested,kind,content,known){
   return origWrite.apply(this,arguments).then(r=>{
    if(kind==='aiTask'&&r&&r.ok){
     setTimeout(runEvidenceAfterExport,500);
    }
    return r;
   });
  };
  // Ensure markup-only annotations count as pending instructions (legacy countPendingInstructions only counted text page notes)
  if(!window.__askWrapForMarkup){
   window.__askWrapForMarkup=true;
   setInterval(()=>{
    try{
     const dlg=document.getElementById('dialog');
     const h=dlg?dlg.querySelector('#heading'):null;
     if(dlg&&dlg.open&&h&&h.textContent.includes('还没有填写批注')){
      const marks=window.__markupNotesRef?window.__markupNotesRef():[];
      if(marks.some(m=>!m.done&&m.text&&m.text.trim())){
       const okB=dlg.querySelector('#actions button.main')||dlg.querySelector('#actions button');
       if(okB&&!dlg.dataset.autoProceeding){dlg.dataset.autoProceeding='1';okB.click();setTimeout(()=>delete dlg.dataset.autoProceeding,300)}
      }
     }
    }catch(_){}
   },120);
  }
 }

 setTimeout(hookExportForEvidence,500);

 // Boot
 function boot(){
  ensureOverviewTab();
  attachCleanExportToMenu();
  // Initial draft check on current doc after startup
  setTimeout(()=>{restorePromptedFor=currentDocKey();checkDraftForCurrentDoc()},1500);
 }
 setTimeout(boot,300);
 setInterval(()=>{if(model){ensureOverviewTab();attachCleanExportToMenu()}},1200);

})();
