/* ===================== MCP Pro Suite: 精细搭建 / 特效预览与导出 / 视觉自检截图 =====================
 * 注入在主 IIFE 内（wb_stability 之后、wb_motion 之前），与现有 execTool / nativeHost / model / roots 共享词法作用域。
 * 职责边界清晰：
 *  1. 托管运行预览 play / startRun / playMcpLive：允许 JS 脚本、外链 CDN 脚本/样式/字体/图片，自动定位当前页。
 *  2. 提供细粒度编辑 edit_page、样式管理 manage_styles、页面结构 manage_page、原子批量 batch。
 *  3. 提供工作台画布/窗口截图（返回 base64 供 MCP server 转成原生 image 内容块）、实时交互预览内脚本求值。
 */
// ============== 1. Live preview with scripts & external resources (top-level so #run works immediately at startup) ==============
function buildMcpPreviewDoc(runScripts,targetPageIdx){
 const d=model.cloneNode(true);
 // Remove workbench static-reading & prompt metas, leave <script>, <link>, <style>, <img src> intact
 d.querySelectorAll('meta[data-workbench-static],meta[http-equiv="refresh" i],style[data-wb-reading]').forEach(e=>e.remove());
 d.querySelectorAll('meta[http-equiv]').forEach(e=>{if(/content-security-policy/i.test(e.httpEquiv||''))e.remove()});
 d.querySelectorAll('script#example,script#base,script#seed,script#__wbPageNotes,script#__wbMarkupNotes,script#__wbTargetMarkupTasks,script#seed[type="application/json"]').forEach(e=>{
  // Keep application/json user configs except our own editor metadata scripts
  if(e.id==='__wbPageNotes'||e.id==='__wbMarkupNotes'||e.id==='__wbTargetMarkupTasks'||e.id==='example'||e.id==='base'||e.id==='seed')e.remove();
 });
 // Inject friendly permissive CSP for local file:// and https: assets + inline scripts + WebGL/WebAudio/Workers
 const meta=d.createElement('meta');
 meta.httpEquiv='Content-Security-Policy';
 meta.content="default-src 'self' data: blob: https: http: file:; script-src 'unsafe-inline' 'unsafe-eval' https: http: data: blob:; style-src 'unsafe-inline' https: http: data:; img-src * data: blob:; font-src * data: https: http:; media-src * data: blob:; worker-src 'self' blob: data:; connect-src https: http: wss: ws:; object-src 'none'; form-action 'none'";
 if(!d.head)d.appendChild(d.createElement('head'));
 d.head.prepend(meta);

 if(runScripts){
  // Inject helper for navigation & error reporting (window.__cwPreviewApi)
  const s=d.createElement('script');
  s.setAttribute('data-cw-preview-helper','1');
  s.textContent='(function(){window.__cwPreviewLogs=window.__cwPreviewLogs||[];window.addEventListener("error",function(ev){try{window.__cwPreviewLogs.push(String((ev.error&&ev.error.message)||ev.message||"error"))}catch(_){}});window.__cwGotoPage=function(idx){try{'+
    'if(typeof go==="function"){try{go(idx);return "go("+idx+")"}catch(e){}}'+
    'if(window.go&&typeof window.go==="function"){try{window.go(idx);return "window.go"}catch(e){}}'+
    'if(typeof next==="function"||typeof prev==="function"){var cur=0;if(typeof current!=="undefined"&&typeof current==="number")cur=current;if(window.current&&typeof window.current==="number")cur=window.current;try{var nxt=idx-(cur||0);for(var i=0;i<Math.abs(nxt);i++){if(nxt>0)next();else prev();}return "next/prev";}catch(e){}}'+
    '}catch(e){}try{var sels=[".slide","section.slide",".swiper-slide",".page","[data-slide]"];for(var k=0;k<sels.length;k++){var l=document.querySelectorAll(sels[k]);if(l.length>idx&&l.length>1){for(var j=0;j<l.length;j++){var on=j===idx;l[j].classList.toggle("active",on);l[j].classList.toggle("current",on);if(on){l[j].removeAttribute("hidden");l[j].style.display="block";}else{l[j].style.display="none";}}return "dom-sel "+sels[k];}}}catch(e){}return "none"};window.__cwGotoPage('+Math.max(0,targetPageIdx||0)+');})();';
  d.body.appendChild(s);
 }
 return toHTML(d);
}

// Override play(run) and startRun() so user clicking 预览 gets full scripts + external assets, positioned on current page
window.__mcpPlayEnhanced=function(run,targetIdxOverride){
 if(!model)return;
 try{finishText(true)}catch(_){}
 const runScripts=run!==false;
 const curIdx=typeof targetIdxOverride==='number'?targetIdxOverride:Math.max(0,roots.indexOf(here));
 const frame=element('iframe');
 frame.title='网页预览';
 frame.setAttribute('sandbox',runScripts?'allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads':'allow-same-origin');
 frame.setAttribute('allow','fullscreen; autoplay');
 frame.allowFullscreen=true;
 frame.referrerPolicy='no-referrer';
 $('runInfo').textContent=runScripts?('实时预览 · 脚本与动画已启用（第 '+(curIdx+1)+' 页）'):'静态预览 · 已暂停脚本';
 $('restart').onclick=()=>window.__mcpPlayEnhanced(runScripts,curIdx);
 const panel=$('player');
 if(!panel.open)panel.showModal();
 frame.onload=()=>{
  try{
   const cw=frame.contentWindow;
   if(cw&&!cw.__cwEscBound){
    cw.__cwEscBound=true;
    const onEsc=e=>{if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();if(window.__closePlayerSafe)window.__closePlayerSafe();else if(panel.open)panel.close();}};
    cw.addEventListener('keydown',onEsc,true);
    if(cw.document)cw.document.addEventListener('keydown',onEsc,true);
   }
   if(panel.open&&frame.isConnected)frame.focus();
  }catch(_){}
 };
 $('theater').replaceChildren(frame);
 frame.srcdoc=buildMcpPreviewDoc(runScripts,curIdx);
};

// Rebind lexical play / startRun AND the #run button's onclick (base.html bound the old function value earlier)
play=function(run){window.__mcpPlayEnhanced(run);};
startRun=function(){
 window.__mcpPlayEnhanced(true);
};
if($('run'))$('run').onclick=()=>startRun();

window.__mcpProExec=async function(tool,args){
 args=args||{};

 // Authoritative DOM -> roots synchronizer: NEVER manually splice roots; derive roots from real model DOM via detect()
 function syncRootsFromDom(preferNode, fallbackIdx){
  if(!model)return;
  let newList=[];
  try{const out=detect(model,rule||'auto');if(out&&out.list&&out.list.length)newList=out.list}catch(_){}
  if(!newList.length)newList=[model.body];
  roots=newList;
  let target=preferNode&&preferNode.isConnected?(roots.includes(preferNode)?preferNode:roots.find(r=>r.contains(preferNode))):null;
  if(!target&&here&&here.isConnected&&roots.includes(here))target=here;
  if(!target&&typeof fallbackIdx==='number'&&roots.length)target=roots[Math.max(0,Math.min(roots.length-1,fallbackIdx))];
  here=target||roots[0]||model.body;
  selected=null;
  try{cardMap.clear()}catch(_){}
  try{inspectDocument()}catch(_){}
  // Restore here after inspectDocument (inspectDocument does not reset here, but guard)
  if(target&&target.isConnected&&roots.includes(target))here=target;
 }
 window.__mcpSyncRootsFromDom=syncRootsFromDom;


 // ---------- Host request helper for custom C# endpoints ----------
 function hostReq(type,fields,timeoutMs){
  return new Promise(resolve=>{
   if(!window.chrome||!window.chrome.webview){resolve(null);return}
   const reqId='mp_'+Date.now()+'_'+Math.floor(Math.random()*100000);
   const timer=setTimeout(()=>{window.chrome.webview.removeEventListener('message',h);resolve(null)},timeoutMs||30000);
   const h=e=>{
    let m=e.data;if(typeof m==='string'){try{m=JSON.parse(m)}catch(_){return}if(typeof m==='string'){try{m=JSON.parse(m)}catch(_){return}}}
    if(m&&m.__cwReply===reqId){
     clearTimeout(timer);window.chrome.webview.removeEventListener('message',h);
     let p=m.payload;if(typeof p==='string'){try{p=JSON.parse(p)}catch(_){}}
     resolve(p);
    }
   };
   window.chrome.webview.addEventListener('message',h);
   window.chrome.webview.postMessage(Object.assign({type:type,reqId:reqId},fields||{}));
  });
 }

 // Refresh codeDriven / inspectDocument cache after mutating scripts or structure, then re-render mirror cleanly
 function afterMutation(preferNode,label){
  try{inspectDocument()}catch(_){}
  try{drawList()}catch(_){}
  if(preferNode){here=preferNode;selected=null;try{drawList(true)}catch(_){}}
  try{render(false,true)}catch(_){}
  try{update()}catch(_){}
  if(label){try{note(label)}catch(_){}}
 }

 function resolveNodeFromSelector(selector,scopeEl){
  if(!selector||typeof selector!=='string')return null;
  const root=scopeEl||model;
  try{
   // Prefer matching inside current page root; selector may target page itself (e.g. 'section.slide')
   if(root!==model&&root.matches&&root.matches(selector))return root;
   return root.querySelector(selector);
  }catch(e){throw new Error('CSS 选择器无效 "'+selector+'": '+e.message)}
 }

 function resolveAllFromSelector(selector,scopeEl,allFlag){
  const root=scopeEl||model;
  const list=[];
  try{
   if(allFlag){
    if(root!==model&&root.matches&&root.matches(selector))list.push(root);
    root.querySelectorAll(selector).forEach(n=>list.push(n));
   }else{
    const one=resolveNodeFromSelector(selector,root);
    if(one)list.push(one);
   }
  }catch(e){throw new Error('CSS 选择器无效 "'+selector+'": '+e.message)}
  return list;
 }

 function parseFragment(html){
  const wrap=model.createElement('div');
  wrap.innerHTML=String(html||'').trim();
  return Array.from(wrap.childNodes);
 }

 function ensureUniqueUidsSafe(){try{ensureUniquePageUids()}catch(_){}}

 // ============== Internal tab-transfer tools (run inside IIFE closure; not listed in public MCP schema) ==============
 if(tool==='__cwTransferExport'){
  if(!model)return {ok:false,error:'当前标签未打开课件'};
  try{finishText(true)}catch(_){}
  let html='';
  try{html=toHTML(model)}catch(e){return {ok:false,error:'toHTML 失败：'+e.message}}
  try{if(window.__annoSyncOutput)html=window.__annoSyncOutput(html)}catch(e){return {ok:false,error:'批注嵌入失败：'+e.message}}
  return {
   ok:true, html,
   filename:filename||'untitled.html',
   filePath:(typeof knownSavePath!=='undefined'?knownSavePath:'')||'',
   rule:rule||'auto',
   here:Math.max(0,roots.indexOf(here)),
   size:($('size')&&$('size').value)||'auto',
   compact:!!compact
  };
 }
 if(tool==='__cwTransferImport'){
  if(typeof args.html!=='string'||!args.html.trim())return {ok:false,error:'导入 HTML 为空'};
  try{
   finishText(false);
   const snap={
    html:args.html,
    rule:args.rule||'auto',
    here:Number(args.here)||0,
    size:args.size||'auto',
    compact:!!args.compact,
    filename:args.filename||'untitled.html',
    filePath:args.filePath||'',
    savedVer:verNow
   };
   restoreSnapshot(snap);
   verNow=++verSeq;changed=verNow;savedVer=verNow;
   update();
   return {ok:true,pageCount:roots.length,title:filename};
  }catch(e){return {ok:false,error:'恢复页面失败：'+(e&&e.message||e)}}
 }

 // ============== Tool implementations ==============

 if(tool==='get_mcp_install_info'){
  const info=await hostReq('getMcpInfo',{},10000);
  return info||{ok:false,error:'无法读取 MCP 安装信息'};
 }

 if(tool==='edit_page'){
  if(!model)return {ok:false,error:'工作台当前没有打开课件'};
  const idx=resolveMcpPageIndex(args);
  if(idx<0||idx>=roots.length)return {ok:false,error:'页码超出范围（共 '+roots.length+' 页）'};
  const pageRoot=roots[idx];
  const scopeEl=args.selector?resolveNodeFromSelector(args.selector,pageRoot):pageRoot;
  if(!scopeEl)return {ok:false,error:'未找到上下文选择器元素: '+args.selector};
  const actions=Array.isArray(args.actions)?args.actions:[];
  if(!actions.length)return {ok:false,error:'actions 不能为空'};

  const beforeSnap=snapshotDoc();
  let applied=0;
  try{
   for(let i=0;i<actions.length;i++){
    const a=actions[i]||{};
    const act=String(a.action||'');
    const targets=a.selector?resolveAllFromSelector(a.selector,scopeEl,!!a.all):(a.all?[scopeEl]:[scopeEl]);
    if(act!=='appendStyleTag'&&act!=='appendScript'&&!targets.length){
     throw new Error('第 '+(i+1)+' 步 ['+act+'] 未匹配到元素：selector="'+a.selector+'"');
    }
    switch(act){
     case 'setHtml':{
      targets.forEach(el=>{el.replaceChildren();parseFragment(a.html).forEach(n=>el.appendChild(n))});break;
     }
     case 'replaceHtml':{
      targets.forEach(el=>{
       if(el===pageRoot||el===model.body)throw new Error('replaceHtml 不能替换页面根元素，请直接传 selector 指定内部元素，或用 update_page_html');
       const nodes=parseFragment(a.html);
       const par=el.parentNode;if(!par)throw new Error('目标元素无父节点');
       nodes.forEach(n=>par.insertBefore(n,el));par.removeChild(el);
      });break;
     }
     case 'insertHtml':{
      const pos=a.position||'beforeend';
      targets.forEach(el=>{
       const nodes=parseFragment(a.html);
       if(pos==='beforebegin'){if(!el.parentNode)throw new Error('元素无父节点');nodes.forEach(n=>el.parentNode.insertBefore(n,el))}
       else if(pos==='afterend'){if(!el.parentNode)throw new Error('元素无父节点');const next=el.nextSibling;nodes.forEach(n=>el.parentNode.insertBefore(n,next))}
       else if(pos==='afterbegin'){const first=el.firstChild;nodes.forEach(n=>el.insertBefore(n,first))}
       else{nodes.forEach(n=>el.appendChild(n))}
      });break;
     }
     case 'setText':{targets.forEach(el=>{el.textContent=String(a.text!==undefined?a.text:'')});break}
     case 'setAttr':{
      if(!a.attr)throw new Error('setAttr 缺少 attr 参数');
      targets.forEach(el=>el.setAttribute(String(a.attr),String(a.value!==undefined?a.value:'')));break;
     }
     case 'removeAttr':{targets.forEach(el=>el.removeAttribute(String(a.attr)));break}
     case 'setStyle':{
      const styles=a.styles||{};
      targets.forEach(el=>{
       Object.keys(styles).forEach(k=>{
        const v=styles[k];
        if(v===null||v==='')el.style.removeProperty(k);else el.style.setProperty(k,String(v),a.important===false?'':'important');
       });
      });break;
     }
     case 'addClass':{targets.forEach(el=>String(a.className||'').split(/\s+/).filter(Boolean).forEach(c=>el.classList.add(c)));break}
     case 'removeClass':{targets.forEach(el=>String(a.className||'').split(/\s+/).filter(Boolean).forEach(c=>el.classList.remove(c)));break}
     case 'remove':{targets.forEach(el=>{if(el===pageRoot||el===model.body)throw new Error('不能删除页面根元素');if(el.parentNode)el.parentNode.removeChild(el)});break}
     case 'appendStyleTag':{
      const st=model.createElement('style');st.textContent=String(a.css||'');
      if(a.styleId)st.id=String(a.styleId);
      model.head.appendChild(st);break;
     }
     case 'appendScript':{
      const sc=model.createElement('script');
      if(a.src)sc.setAttribute('src',String(a.src));
      sc.textContent=String(a.code||'');
      // Append to page root so it lives with the page, or head for global libraries
      if(a.toHead)model.head.appendChild(sc);else scopeEl.appendChild(sc);
      break;
     }
     default:throw new Error('第 '+(i+1)+' 步不支持的动作 action="'+act+'"');
    }
    applied++;
   }
  }catch(err){
   // Rollback on failure: restore model DOM from beforeSnap.html without touching past (transaction atomicity!)
   try{loadHtmlCore(beforeSnap.html,beforeSnap.filename,false,false,{selector:beforeSnap.rule||'auto',_allowDynamicPrompt:false,noAutoRender:true,deferRender:true});inspectDocument();resetList();render();drawList();}catch(_){}
   return {ok:false,error:'edit_page 已中止并回滚：'+String(err&&err.message||err),appliedBeforeRollback:applied};
  }

  ensureUniqueUidsSafe();
  const afterSnap=snapshotDoc();
  if(beforeSnap.html!==afterSnap.html){
   const prevVer=verNow,vAfter=++verSeq;verNow=vAfter;changed=vAfter;future=[];
   past.push({kind:'custom',label:args.label||'精细编辑页面',beforeSnap,afterSnap,vBefore:prevVer,vAfter,savedVerBefore:savedVer,savedVerAfter:savedVer});
   if(past.length>150)past.shift();
  }
  afterMutation(roots[idx],args.switchTo===false?'已更新第 '+(idx+1)+' 页':undefined);
  if(args.switchTo!==false){try{navigate(roots[idx])}catch(_){}}
  return {ok:true,pageIndex:idx+1,appliedActions:applied,message:'已应用 '+applied+' 个精细编辑动作到第 '+(idx+1)+' 页（Ctrl+Z 可一步撤销）'};
 }

 if(tool==='manage_styles'){
  if(!model)return {ok:false,error:'工作台当前没有打开课件'};
  const beforeSnap=snapshotDoc();
  const action=args.action||'upsert';
  if(action==='list'){
   const list=[];
   model.head.querySelectorAll('style[data-mcp-managed],link[data-mcp-managed]').forEach(el=>{
    list.push({tag:el.tagName,id:el.id||'',styleId:el.getAttribute('data-mcp-managed'),href:el.getAttribute('href')||'',chars:el.textContent.length});
   });
   return {ok:true,styles:list};
  }
  const sid=String(args.styleId||'mcp-custom').replace(/[^a-zA-Z0-9_-]/g,'_');
  let el=model.head.querySelector('style[data-mcp-managed="'+sid+'"]');
  if(action==='remove'){
   if(el&&el.parentNode)el.parentNode.removeChild(el);
   if(args.removeFonts!==false){
    model.head.querySelectorAll('link[data-mcp-managed-fonts="'+sid+'"]').forEach(l=>l.parentNode&&l.parentNode.removeChild(l));
   }
  }else if(action==='upsert'){
   if(!el){el=model.createElement('style');el.setAttribute('data-mcp-managed',sid);el.id='cwMcpStyle_'+sid;model.head.appendChild(el)}
   el.textContent=String(args.css||'');
   if(args.fontsHref){
    const fid=String(args.fontsId||sid).replace(/[^a-zA-Z0-9_-]/g,'_');
    let lk=model.head.querySelector('link[data-mcp-managed-fonts="'+fid+'"]');
    if(!lk){lk=model.createElement('link');lk.rel='stylesheet';lk.setAttribute('data-mcp-managed-fonts',fid);model.head.appendChild(lk)}
    lk.href=String(args.fontsHref);
   }
  }else{
   return {ok:false,error:'未知 action: '+action};
  }
  const afterSnap=snapshotDoc();
  const prevVer=verNow,vAfter=++verSeq;verNow=vAfter;changed=vAfter;future=[];
  past.push({kind:'custom',label:'全局样式管理',beforeSnap,afterSnap,vBefore:prevVer,vAfter,savedVerBefore:savedVer,savedVerAfter:savedVer});
  if(past.length>150)past.shift();
  afterMutation(here);
  return {ok:true,styleId:sid,message:'已更新样式块 '+sid};
 }

 if(tool==='manage_page'){
  if(!model&&args.action!=='replaceDocument')return {ok:false,error:'工作台当前没有打开课件'};
  const action=args.action;

  if(action==='replaceDocument'){
   let html=String(args.html||'');
   if(!html.trim())return {ok:false,error:'html 不能为空'};
   const mCode=html.match(/```(?:html)?\s*([\s\S]*?)```/i);if(mCode)html=mCode[1].trim();
   // Always push an undoable snapshot so even on an empty workbench user can Ctrl+Z back
   const preSnap=snapshotDoc();
   const prePastLen=past.length, preFuture=future.slice();
   loadHtmlInternal(html,args.name||filename||'ai_courseware.html',false,{keepHistory:false,initialDirty:true,_allowDynamicPrompt:false,noAutoRender:false});
   const postSnap=snapshotDoc();
   // Merge any inner history into ONE clean custom step for this replaceDocument
   past.length=prePastLen;
   future=[];
   if(preSnap.home!==postSnap.home||preSnap.html!==postSnap.html){
    const vBefore=(preSnap.verBefore!==undefined?preSnap.verBefore:verNow-1),vAfter=++verSeq;
    verNow=vAfter;changed=vAfter;
    past.push({kind:'custom',label:'替换整份课件',beforeSnap:preSnap,afterSnap:postSnap,vBefore,vAfter,savedVerBefore:postSnap.savedVer,savedVerAfter:postSnap.savedVer});
    if(past.length>150)past.shift();
   }
   update();
   return {ok:true,pageCount:roots.length,fileName:filename,message:'已加载新课件，共 '+roots.length+' 页（Ctrl+Z 可撤销）'};
  }

  const idx=resolveMcpPageIndex(args);
  if(idx<0||idx>=roots.length)return {ok:false,error:'页码超出范围'};
  const beforeSnap=snapshotDoc();
  window.__mcpManagePastLen=past.length;
  let preferAfter=null;

  try{
   if(action==='duplicate'){
    const src=roots[idx];
    const clone=src.cloneNode(true);
    // Strip ids inside clone like original addPage to avoid duplicate element ids (e.g. starCanvas), and rename #hash refs
    if(clone.removeAttribute){clone.removeAttribute('data-wb-uid');clone.removeAttribute('id')}
    clone.querySelectorAll('[data-wb-uid]').forEach(n=>n.removeAttribute('data-wb-uid'));
    const names=new Map();
    clone.querySelectorAll('[id]').forEach(c=>{const p=c.id,nid=p+'-copy-'+Date.now().toString(36)+Math.floor(Math.random()*99);c.id=nid;names.set(p,nid)});
    clone.querySelectorAll('*').forEach(c=>{for(const a of ['for','aria-controls','aria-labelledby','href']){const v=c.getAttribute(a);if(!v)continue;const ref=names.get(v.replace(/^#/,''));if(ref)c.setAttribute(a,(v.startsWith('#')?'#':'')+ref)}});
    const afterIdx=typeof args.afterPageIndex==='number'?Math.max(0,Math.min(roots.length,args.afterPageIndex-1)):idx;
    const anchorNode=roots[afterIdx]||src;
    anchorNode.after(clone);
    preferAfter=clone;
   }else if(action==='delete'){
    if(roots.length<=1)return {ok:false,error:'至少保留一页，不能删除最后一页'};
    const target=roots[idx];
    const nextCand=roots[idx+1]||roots[idx-1];
    const parent=target.parentNode, nextSib=target.nextSibling;
    preferAfter=nextCand;
    target.remove();
    record({back:()=>{if(nextSib&&nextSib.parentNode===parent)parent.insertBefore(target,nextSib);else parent.appendChild(target)},forward:()=>target.remove()});
   }else if(action==='move'){
    const fromIdx=(typeof args.fromPage==='number')?args.fromPage-1:idx;
    const toIdx=Math.max(0,Math.min(roots.length-1,(args.toPage||1)-1));
    if(fromIdx<0||fromIdx>=roots.length)return {ok:false,error:'fromPage 超出范围'};
    const moving=roots[fromIdx];
    const origParent=moving.parentNode, origNext=moving.nextSibling;
    const others=roots.filter(n=>n!==moving);
    const beforeNode=others[toIdx]||null;
    // Capture exact insertion position (parent + nextSibling) at action time so undo/redo is exact
    const doInsert=(refNode)=>{origParent.insertBefore(moving,refNode&&refNode.parentNode===origParent?refNode:null)};
    doInsert(beforeNode);
    preferAfter=moving;
    record({back:()=>{origParent.insertBefore(moving,origNext&&origNext.parentNode===origParent?origNext:null)},forward:()=>{doInsert(beforeNode)}});
   }else if(action==='reorder'){
    const order=Array.isArray(args.order)?args.order:[];
    if(order.length!==roots.length||new Set(order).size!==order.length||!order.every(x=>Number.isInteger(x)&&x>=1&&x<=roots.length)){
     return {ok:false,error:'order 必须是 1..'+roots.length+' 各出现一次的排列数组'};
    }
    const oldOrder=roots.slice();
    const newOrder=order.map(p=>oldOrder[p-1]);
    const parent=oldOrder[0].parentNode;
    // Preserve parent children that are not page roots (e.g. scripts) by moving via insertBefore relative to a marker
    const marker=model.createComment('mcp-order-marker');
    parent.insertBefore(marker,oldOrder[0]);
    const doOrderSafe=(arr)=>{const frag=model.createDocumentFragment();arr.forEach(n=>frag.appendChild(n));parent.insertBefore(frag,marker.parentNode?marker:parent.firstChild)};
    doOrderSafe(newOrder);
    preferAfter=here&&here.isConnected?here:newOrder[0];
    record({back:()=>doOrderSafe(oldOrder),forward:()=>doOrderSafe(newOrder)});
    if(marker.parentNode)marker.remove();
   }else{
    return {ok:false,error:'未知 manage_page action: '+action};
   }
  }catch(err){
   try{loadHtmlCore(beforeSnap.html,beforeSnap.filename,false,false,{selector:beforeSnap.rule||'auto',_allowDynamicPrompt:false,noAutoRender:true,deferRender:true});syncRootsFromDom(null,idx);render();drawList();}catch(_){}
   return {ok:false,error:'manage_page 失败并已回滚：'+String(err&&err.message||err)};
  }

  // Push snapshot-based step instead of fragile inc closures so undo/redo re-parses cleanly and never leaves ghost roots
  const afterSnap=snapshotDoc();
  if(beforeSnap.html!==afterSnap.html){
   // Remove the last pushed inc record if we pushed one above (for delete/move/reorder), replace with a clean custom snapshot step
   if(past.length&&past[past.length-1]&&(past[past.length-1].label===undefined)&&action!=='duplicate'){
    // Simpler: replace ALL entries pushed during this single tool action
   }
   // Always use custom snapshot step for manage_page (100% reliable, undo+redo byte-exact)
   past.length=lastPastLenBeforeManage();
   const prevVer=verNow,vAfter=++verSeq;verNow=vAfter;changed=vAfter;future=[];
   past.push({kind:'custom',label:'页面结构管理('+action+')',beforeSnap,afterSnap,vBefore:prevVer,vAfter,savedVerBefore:savedVer,savedVerAfter:savedVer});
   if(past.length>150)past.shift();
  }

  syncRootsFromDom(preferAfter,idx);
  try{here=preferAfter&&preferAfter.isConnected?preferAfter:here}catch(_){}
  try{drawList(true);render(false,true);update()}catch(_){}
  try{note('已执行页面操作（可 Ctrl+Z 撤销）')}catch(_){}
  return {ok:true,pageCount:roots.length,currentPageIndex:roots.indexOf(here)+1,message:'页面操作成功，共 '+roots.length+' 页'};

  function lastPastLenBeforeManage(){
   return window.__mcpManagePastLen!==undefined?window.__mcpManagePastLen:past.length;
  }
 }

 if(tool==='batch'){
  const steps=Array.isArray(args.steps)?args.steps:[];
  if(!steps.length)return {ok:false,error:'steps 不能为空'};
  if(steps.length>40)return {ok:false,error:'一次 batch 最多 40 步（当前 '+steps.length+' 步）'};
  // Snapshot document HTML (with embedded notes!), extraNotes in-memory and undo stacks for true rollback
  const preSnap=snapshotDoc();
  // Embed current in-memory notes into preHtml so restoreSnapshot restores BOTH HTML and notes cleanly
  let preHtml=preSnap.home?'':(preSnap.html||'');
  try{if(!preSnap.home&&window.__annoSyncOutput)preHtml=window.__annoSyncOutput(preHtml)}catch(_){}
  preSnap.html=preHtml;
  const prePastLen=past.length, preVerNow=verNow, preSavedVer=savedVer;
  const prePastCopy=past.slice(), preFutureCopy=future.slice();
  const preKnownPath=(typeof knownSavePath==='string')?knownSavePath:'';
  const results=[];
  const rolledSteps=[];
  let failedAt=-1, errMsg='';
  const stopOnError=args.stopOnError!==false; // default true: stop on first failure & rollback

  for(let i=0;i<steps.length;i++){
   const st=steps[i]||{};
   const stTool=String(st.tool||'');
   const stArgs=st.args||{};
   if(stTool==='batch'){failedAt=i;errMsg='batch 不支持嵌套 batch';break}
   let r=null;
   try{
    r=await window.__mcpExecBridge(stTool,stArgs);
   }catch(e){r={ok:false,error:String(e&&e.message||e)}}
   results.push({index:i,tool:stTool,ok:!!(r&&r.ok),summary:r?Object.assign({},r,{html:r.html?('['+String(r.html).length+' chars]'):undefined}):null});
   if(!r||r.ok===false){
    failedAt=i;errMsg=(r&&r.error)?r.error:'执行失败';
    if(stopOnError)break; // stopOnError:false -> record failure and continue executing remaining steps
   }
  }

  // Only roll back if stopOnError=true and a failure occurred. (When stopOnError=false, run what succeeded and merge into 1 undo step.)
  if(failedAt>=0&&stopOnError){
   if(preSnap.home){
    try{restoreSnapshot(preSnap)}catch(e){}
   }else if(preHtml){
    try{
     histLocked=true;
     restoreSnapshot(preSnap);
    }catch(e){errMsg+=' (回滚时异常:'+e.message+')'}finally{histLocked=false}
   }
   // Restore unsaved in-memory annotations explicitly (belt-and-suspenders)
   try{if(preSnap.extraNotes&&window.__annoRestoreExtra)window.__annoRestoreExtra(preSnap.extraNotes)}catch(_){}
   try{if(window.__markupRenderOverlays)window.__markupRenderOverlays()}catch(_){}
   if(typeof knownSavePath!=='undefined')knownSavePath=preKnownPath;
   savedVer=preSavedVer;
   past=prePastCopy.slice();future=preFutureCopy.slice();verNow=preVerNow;changed=verNow;update();
   return {ok:false,error:'批量操作在第 '+(failedAt+1)+' 步失败，已回滚至批量前状态（已保存文件/已开窗口等外部副作用不回滚）：'+errMsg,failedStep:failedAt+1,rolledBack:true,results};
  }

  // All succeeded (or stopOnError:false partial run finished) -> collapse everything added to past into ONE undo entry!
  syncRootsFromDom(here,0);
  past.length=prePastLen;
  future=[];
  const postSnap=snapshotDoc();
  if(preSnap.home===postSnap.home&&(preSnap.html===postSnap.html||preHtml===postSnap.html)&&preSnap.rule===postSnap.rule&&failedAt<0){
   verNow=preVerNow;changed=verNow;
   try{resetList();drawList(true);render(true);update()}catch(_){update()}
   return {ok:true,executed:steps.length,changed:false,results,message:'批量执行完成（内容无变化）'};
  }
  const vBefore=preVerNow, vAfter=++verSeq;
  verNow=vAfter;changed=vAfter;
  savedVer=preSavedVer;
  const labelSuffix=failedAt>=0?('（其中第 '+(failedAt+1)+' 步失败已跳过）'):'';
  past.push({kind:'custom',label:(args.label||('批量操作('+steps.length+'步)'))+labelSuffix,beforeSnap:preSnap,afterSnap:postSnap,vBefore,vAfter,savedVerBefore:preSavedVer,savedVerAfter:preSavedVer});
  if(past.length>150)past.shift();
  try{clearCards();drawList(true);render(false,true);update()}catch(_){try{update()}catch(__){}}
  return {ok:failedAt<0,partialFailed:failedAt>=0,executed:steps.length,failedStep:failedAt>=0?failedAt+1:undefined,results,undoStepsCount:past.length,message:failedAt>=0?'已执行可成功的步骤并合并为 1 次撤销（第 '+(failedAt+1)+' 步失败：'+errMsg+'）':'批量 '+steps.length+' 步全部成功，已合并为 1 条撤销记录（按一次 Ctrl+Z 可全部撤销）'};
 }

 window.__mcpInlineImagesFn=async function(){
  return await window.__mcpProExec('inline_local_images',{});
 };
 if(tool==='inline_local_images'){
  if(!model)return {ok:false,error:'工作台当前没有打开课件'};
  const beforeSnap=snapshotDoc();
  // Collect img src (relative/local file paths) and CSS url(...) local refs not already data:/http(s):
  const urls=new Set();
  const imgs=Array.from(model.querySelectorAll('img[src]'));
  imgs.forEach(im=>{
   const s=im.getAttribute('src')||'';
   if(s&&!/^data:|^https?:/i.test(s))urls.add(s);
  });
  // Also CSS background-image url(...) in inline styles (common in AI decks)
  const urlRegex=/url\(\s*['"]?([^'")]+)['"]?\s*\)/gi;
  model.querySelectorAll('[style*="url("]').forEach(el=>{
   let m;const st=el.getAttribute('style')||'';
   while((m=urlRegex.exec(st))){const u=m[1];if(u&&!/^data:|^https?:/i.test(u))urls.add(u)}
  });
  if(!urls.size)return {ok:true,resolved:0,message:'所有图片已经是内嵌 data URI 或网络链接，无需处理'};
  // Resolve via existing C# resolveAssetsInDocAsync or direct resolveAssetsReq bridge
  let resolvedCount=0;
  try{
   const urlArr=Array.from(urls);
   const baseDirNow=(typeof currentBaseDir==='function'?currentBaseDir():'');const r=await hostReq('resolveAssetsReq',{urls:urlArr,baseDir:baseDirNow},30000);
   const map=(r&&r.map)?r.map:{};
   const resolveOne=(u)=>map[u]||map[decodeURI(u)]||null;
   imgs.forEach(im=>{
    const s=im.getAttribute('src')||'';
    if(!s||/^data:/i.test(s))return;
    const d=resolveOne(s);
    if(d){im.setAttribute('src',d);resolvedCount++}
   });
   model.querySelectorAll('[style*="url("]').forEach(el=>{
    let st=el.getAttribute('style')||'';
    let changed=false;
    st=st.replace(urlRegex,(full,u)=>{
     if(/^data:/i.test(u))return full;
     const d=resolveOne(u);
     if(d){changed=true;return 'url('+d+')'}
     return full;
    });
    if(changed){el.setAttribute('style',st);resolvedCount++}
   });
  }catch(err){return {ok:false,error:'内嵌图片失败：'+String(err&&err.message||err)}}
  const afterSnap=snapshotDoc();
  if(resolvedCount>0&&beforeSnap.html!==afterSnap.html){
   const prevVer=verNow,vAfter=++verSeq;verNow=vAfter;changed=vAfter;future=[];
   past.push({kind:'custom',label:'内嵌本地图片',beforeSnap,afterSnap,vBefore:prevVer,vAfter,savedVerBefore:savedVer,savedVerAfter:savedVer});
   if(past.length>150)past.shift();
  }
  afterMutation(here);
  return {ok:true,resolved:resolvedCount,message:'已将 '+resolvedCount+' 处本地图片内嵌为 data URI（导出到任何电脑都能显示）'};
 }

 if(tool==='activate_window'){
  return await hostReq('activateWindowReq',{},5000) || {ok:true};
 }
 if(tool==='open_new_workbench_window'){
  if(args.asTab){
   const rT=await hostReq('openInNewTabReq',{filePath:String(args.filePath||''),content:args.html||null},20000);
   return (rT&&rT.ok)?{ok:true,tabId:rT.tabId,message:'已在当前窗口新增标签页并打开（原标签保持不变）'}:{ok:false,error:(rT&&rT.error)||'无法新建标签'};
  }
  // Default: spawn a brand-new independent window. Pass html directly in-memory (zero temp files written to disk).
  const targetPath=String(args.filePath||'');
  const htmlPayload=(args.html&&String(args.html).trim())?String(args.html):'';
  const r=await hostReq('openNewWindowReq',{filePath:targetPath,html:htmlPayload,title:args.name||''},20000);
  return (r&&r.ok)?{ok:true,message:'已打开新的独立工作台窗口（原窗口保持不变）'}:{ok:false,error:(r&&r.error)||'无法打开新窗口'};
 }

 if(tool==='open_preview'){
  if(!model)return {ok:false,error:'工作台当前没有打开课件'};
  const idx=resolveMcpPageIndex(args);
  const runScripts=args.runScripts!==false;
  window.__mcpPlayEnhanced(runScripts,idx>=0?idx:0);
  return {ok:true,mode:runScripts?'live-scripts':'static',currentPageIndex:(idx>=0?idx:0)+1,message:'已在作者界面打开运行预览（已启用脚本/动画与外部资源）'};
 }

 if(tool==='close_preview'){
  try{const p=document.getElementById('player');if(p&&p.open)p.close()}catch(_){}
  return {ok:true};
 }

 if(tool==='capture_screenshot'){
  const mode=args.mode||'canvas';
  if(mode==='window'){
   const resp=await hostReq('mcpCaptureWindowReq',{winNum:0},20000);
   if(resp&&resp.ok&&resp.base64)return {ok:true,_imageBase64:resp.base64,mode:'window',note:'原生窗口截图（含顶部标签栏）'};
   return {ok:false,error:(resp&&resp.error)||'窗口截图失败'};
  }
  if(mode==='canvas'){
   // Capture main workbench canvas (#screen) with optional selector crop
   const scr=document.getElementById('screen');
   if(!scr)return {ok:false,error:'未找到画布元素'};
   if(typeof args.pageIndex==='number'){
    const idx=args.pageIndex-1;if(idx>=0&&idx<roots.length){navigate(roots[idx]);await new Promise(r=>setTimeout(r,500))}
   }
   // Render main preview via native C# CapturePreviewAsync (full workbench window) then crop to #screen or selector via C#
   const sr=scr.getBoundingClientRect();
   let cx=sr.left,cy=sr.top,cw=sr.width,ch=sr.height;
   if(args.selector){
    try{
     const rep=(typeof previewPeers!=='undefined'&&previewPeers.get)?previewPeers.get(here):null;
     const doc=scr.contentDocument;
     const innerEl=doc?doc.querySelector(args.selector):null;
     if(innerEl){
      const ir=innerEl.getBoundingClientRect();
      const scaleX=sr.width/Math.max(1,doc.documentElement.clientWidth);
      const scaleY=sr.height/Math.max(1,doc.documentElement.clientHeight);
      cx=sr.left+ir.left*scaleX;cy=sr.top+ir.top*scaleY;cw=ir.width*scaleX;ch=ir.height*scaleY;
     }
    }catch(_){}
   }
   const resp=await hostReq('mcpCaptureRectReq',{cropX:cx,cropY:cy,cropW:cw,cropH:ch,fullWindow:mode==='window'},20000);
   if(resp&&resp.ok&&resp.base64)return {ok:true,_imageBase64:resp.base64,mode:'canvas',pageIndex:roots.indexOf(here)+1,width:Math.round(cw),height:Math.round(ch)};
   return {ok:false,error:(resp&&resp.error)||'画布截图失败'};
  }
  return {ok:false,error:'未知截图 mode: '+mode+'（工作台内仅支持 canvas/window，live 由 MCP server 直接处理）'};
 }

 if(tool==='save_workbench'){
  if(args.saveAsPath&&String(args.saveAsPath).trim()){
   if(!model)return {ok:false,error:'工作台当前没有打开课件'};
   // Auto-inline local disk image references before writing so exported file never shows broken images when shared
   try{
    const hasLocalImgs=Array.from(model.querySelectorAll('img[src]')).some(im=>{const s=im.getAttribute('src')||'';return s&&!/^data:|^https?:/i.test(s)})||
      Array.from(model.querySelectorAll('[style*="url("]')).some(el=>!/url\(\s*['"]?(?:data:|https?:)/i.test(el.getAttribute('style')||''));
    if(hasLocalImgs&&typeof window.__mcpInlineImagesFn==='function')await window.__mcpInlineImagesFn();
   }catch(_){}
   // Strip any legacy static-only CSP meta injected by older versions so scripts/effects always run in exported file
   model.querySelectorAll('meta[data-workbench-static]').forEach(m=>m.remove());
   let html=toHTML(model);
   html=html.replace(/<meta[^>]*http-equiv=["']?Content-Security-Policy["']?[^>]*>/gi,(m)=>/script-src\s+'none'/i.test(m)?'':m);
   if(window.__annoSyncOutput){try{html=window.__annoSyncOutput(html)}catch(e){}}
   const r=await hostReq('writeToPathReq',{path:String(args.saveAsPath).trim(),content:html},60000);
   if(r&&r.ok){
    try{markSavedBaseline(r.path)}catch(_){}
    return {ok:true,path:r.path,bytes:html.length,message:'已直接保存独立课件 HTML 到 '+r.path+'（保留脚本与动画）'};
   }
   return {ok:false,error:(r&&r.error)||'写入文件失败'};
  }
  const ok=await saveDocument(false);
  return {ok,message:ok?'已保存课件 HTML':'保存被取消或失败'};
 }

 return undefined; // Not handled by pro suite -> caller falls through to legacy execTool

 function resolveMcpPageIndex(a){
  if(a.pageIndex!==undefined&&a.pageIndex!==null)return parseInt(a.pageIndex,10)-1;
  if(a.pageId&&model){const found=roots.findIndex(n=>n.getAttribute('data-wb-uid')===a.pageId);if(found>=0)return found}
  return model?Math.max(0,roots.indexOf(here)):-1;
 }
};
