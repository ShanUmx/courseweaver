/* ===================== 核心稳定性增强：智能分页识别 / 画布与缩略图真实显示 / 图片与内嵌资源解析 / 动态JS自动渲染 / 大文件保护 ===================== */
// NOTE: This module runs directly inside the main workbench IIFE lexical scope (do NOT wrap the outer bindings in a shadowed way).
(()=>{
 const Q=id=>document.getElementById(id);
 const SKIP_TAGS='script,style,noscript,template,iframe,head,link,meta,defs';
 const CHROME_SEL='nav,header.topbar,.topbar,.ctrl,.controls,.deck-controls,.deck-nav,.slide-nav,.keyhint,.drawer,.notes,.speaker-notes,aside.notes,[role="dialog"],dialog,.dialog,[role="tabpanel"][hidden]';

 function hasHostBridge(){return !!(window.chrome&&window.chrome.webview)}
 function sendHost(type,fields,timeoutMs){
  return new Promise(resolve=>{
   if(!hasHostBridge()){resolve(null);return}
   const reqId='st_'+Math.random().toString(36).slice(2,10)+'_'+Date.now();
   const timer=setTimeout(()=>{window.chrome.webview.removeEventListener('message',onMsg);resolve(null)},timeoutMs||20000);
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
 }

 function baseDirOfPath(p){
  if(!p)return '';
  const s=String(p), i=Math.max(s.lastIndexOf('\\'),s.lastIndexOf('/'));
  return i>0?s.slice(0,i):'';
 }
 function currentBaseDir(){
  const p=(typeof knownSavePath!=='undefined'&&knownSavePath)?knownSavePath:(window.__lastLoadedFilePath||'');
  return baseDirOfPath(p);
 }

 // =====================================================================
 // 1. INTELLIGENT PAGINATION DETECTION (rebind lexical `detect` function)
 // =====================================================================
 const origDetectFn=detect;

 function isHiddenTemplateNode(el){
  if(!el)return true;
  if(el.tagName==='TEMPLATE')return true;
  // Inside template content? .closest won't traverse DocumentFragment unless using getRootNode
  const root=el.getRootNode?el.getRootNode():null;
  if(root && root!==el.ownerDocument && root.nodeType===11) return true; // inside <template>.content
  return false;
 }

 function looksLikeUiChrome(el){
  if(!el||!el.matches)return false;
  const cls=(el.className&&typeof el.className==='string')?el.className.toLowerCase():'';
  if(el.getAttribute('role')==='dialog'||el.hasAttribute('aria-modal'))return true;
  if(/\b(dialog|modal|popup|popover|drawer|sidebar|toolbar|nav-bar|navbar|overview|gallery|notes-panel|editor-panel|lightbox)\b/.test(cls)){
   // Overview could wrap slides! Only exclude if it is NOT one of the main page groups and is hidden or an overlay
   if(!/\b(overview-grid)\b/.test(cls))return true;
  }
  if(el.id && /^(overview|overview-grid|grid-overview|toc-overlay|lightbox|modal-.*|dialog-.*)$/i.test(el.id))return true;
  return false;
 }

 function isCandidateChromeDescendant(el, allRoots){
  // Exclude elements inside non-root chrome containers (like a nav menu containing .page links, or a hidden overview copy grid)
  let p=el.parentElement;
  while(p && p!==el.ownerDocument.body){
   if(looksLikeUiChrome(p))return true;
   // If parent contains a much larger sibling group of matching items elsewhere (e.g. overview thumbnail grid has smaller rects)
   p=p.parentElement;
  }
  return false;
 }

 // Score & deduplicate candidate groups: group by (selector, signature of tag+class), prefer largest clean non-nested group of page-sized items
 function smartDetect(doc, selector){
  if(selector==='body')return {list:[doc.body],mode:'整份文档',selector:'body'};

  if(selector && selector!=='auto' && selector!=='__smart'){
   // User-chosen explicit selector: try exact query, relax parent grouping if AI pages live under mixed parents
   let found=[];
   try{found=Array.from(doc.body.querySelectorAll(selector)).filter(n=>!n.closest(SKIP_TAGS)&&!isHiddenTemplateNode(n))}catch(e){throw Error('选择器无效，请检查写法。')}
   // Remove descendants if an ancestor is also matched
   const set=new Set(found);
   found=found.filter(el=>{for(let p=el.parentElement;p&&p!==doc.body;p=p.parentElement)if(set.has(p))return false;return true});
   if(found.length)return {list:found,mode:selector,selector:selector};
   // Fallback to smart auto if explicit selector matches nothing
  }

  const candidates=[
   ['.reveal .slides > section', 120, false],
   ['.slide', 115, false],
   ['[data-slide]', 110, false],
   ['[data-page]', 108, false],
   ['[data-p]', 100, false],
   ['.lesson-page,.slide-page,.ppt-page', 105, false],
   ['.swiper-slide', 90, false],
   ['.carousel-item', 92, false],
   ['.page-card', 74, false],
   ['.slides > section', 95, false],
   ['.page', 85, false],
   ['section.slide,div.slide,article.slide', 100, false],
   // Additional common patterns for AI-generated decks & exports:
   ['.chapter', 62, false],
   ['.screen', 60, false],
   ['.deck-page', 70, false],
   ['.ppt-slide', 70, false],
   ['[role="tabpanel"]', 45, true],
   ['.tab-pane', 48, true],
   ['main > section', 60, false],
   ['body > section', 62, false],
   ['section', 45, false],
   ['article', 42, false],
   ['ul.slides > li, ol.slides > li', 58, false],
   ['li.slide', 75, false],
  ];

  // Also inspect DOM for repeated sibling class patterns (AI loves inventing names like .s-card, .frame, .slide-item)
  const repeatedSiblings=new Map();
  try{
   Array.from(doc.body.querySelectorAll('div,section,article,li')).forEach(el=>{
    if(el.closest(SKIP_TAGS)||isHiddenTemplateNode(el)||looksLikeUiChrome(el))return;
    const par=el.parentElement;
    if(!par||par.tagName==='BODY'&&par.childElementCount>80)return;
    const cls=(el.className&&typeof el.className==='string')?el.className.trim().split(/\s+/).filter(c=>!/^(active|current|visible|show|selected|on|in|is-active|showing|prev|next|past|future|done)$/.test(c)).sort()[0]:'';
    if(!cls||cls.length<2)return;
    const key=el.tagName+'.'+cls+'@'+(par.tagName+'#'+(par.id||'')+'.'+(typeof par.className==='string'?par.className.trim().slice(0,20):''));
    if(!repeatedSiblings.has(key))repeatedSiblings.set(key,{tag:el.tagName,cls,parents:new Set(),els:[]});
    const ent=repeatedSiblings.get(key);
    ent.parents.add(par);ent.els.push(el);
   });
  }catch(_){}
  repeatedSiblings.forEach(ent=>{
   const n=ent.els.length;
   if(n<2||n>500)return;
   // Never mis-split HUD / overlay / utility elements (e.g. .layer over a fullscreen <canvas>) into fake slides
   if(/\b(layer|overlay|hud|toast|badge|tooltip|backdrop|mask|particle|fx|modal|popup|alert|banner|chip|tag|pill|btn|button|icon|spacer|divider)\b/i.test(ent.cls))return;
   const nameHint=/(slide|page|screen|section|chapter|panel|frame|sheet|card|scene|unit|lesson|stage)/i.test(ent.cls);
   // Geometry check: fixed px width/height in style OR position:absolute with child size, or slides separated by position
   const geomCount=ent.els.filter(el=>{
    const st=(el.getAttribute('style')||'').toLowerCase();
    if(/width\s*:\s*\d+(?:px|vw)/.test(st))return true;
    if(el.querySelector('[style*="width:"]'))return true;
    return false;
   }).length;
   if(nameHint||n>=4||geomCount>=2){
    const safeCls=ent.cls.replace(/([^a-zA-Z0-9_-])/g,'\\$1');
    const bonus=geomCount>=2?18:0;
    candidates.push([ent.tag.toLowerCase()+'.'+safeCls, (nameHint?66:48)+bonus, false]);
   }
  });

  // Stage child generic candidates: any same-tag children of .stage/.deck/.slides/#stage with >=2 items that have width/height or position
  try{
   const stageEls=doc.body.querySelectorAll('.stage,.deck,.slides,.slide-container,.deck-stage,#stage,#deckStage,#slides');
   stageEls.forEach(st=>{
    const kids=Array.from(st.children).filter(el=>/^(SECTION|DIV|ARTICLE|LI)$/.test(el.tagName)&&!looksLikeUiChrome(el));
    if(kids.length>=2){
     const tag0=kids[0].tagName;
     if(kids.every(k=>k.tagName===tag0)){
      const cls0=(st.className||'').trim().split(/\s+/)[0]; const sel=cls0?('.'+cls0+' > '+tag0.toLowerCase()):(st.id?('#'+st.id+' > '+tag0.toLowerCase()):''); if(!sel)return;
      candidates.unshift([sel, 82, false]);
     }
    }
   });
  }catch(_){}
  const seenSel=new Set();
  let best=null;

  for(const [sel, weight, looseThreshold] of candidates){
   if(seenSel.has(sel))continue;seenSel.add(sel);
   let found;
   try{found=Array.from(doc.body.querySelectorAll(sel))}catch(_){continue}
   found=found.filter(n=>!n.closest(SKIP_TAGS)&&!isHiddenTemplateNode(n)&&!looksLikeUiChrome(n));
   // Remove nested matches (keep outer page wrapper)
   const rawSet=new Set(found);
   found=found.filter(el=>{for(let p=el.parentElement;p&&p!==doc.body;p=p.parentElement)if(rawSet.has(p))return false;return true});
   // Exclude elements inside hidden overview/modal containers
   found=found.filter(el=>!isCandidateChromeDescendant(el));
   if(!found.length)continue;

   // Filter to plausible top-level page candidates: require >=2 pages (unless .slide single special? No: single .slide should be whole doc unless strong sibling structure)
   if(found.length<2)continue;

   // Score quality:
   // 1) Group by signature (tag + stable classes without active/hidden toggles) to detect mixed-parent with slight variation
   const cleanClassList=el=>(typeof el.className==='string'?el.className:'').split(/\s+/).filter(c=>c&&!/^(active|current|visible|show|selected|on|present|is-active)$/.test(c)).sort().join('.');
   const primarySig=cleanClassList(found[0])||found[0].tagName;
   // Allow variants where signature differs only if tag same and size >=2 per group? Keep strict-ish but group main tag:
   const sameTag=found.filter(el=>el.tagName===found[0].tagName);
   // Drop outlier pages that are tiny (e.g. accidental tiny footer div with class .page inside nav)
   const valid=sameTag.filter(el=>{
    const txt=(el.textContent||'').trim();
    const st=(el.getAttribute('style')||'');
    const hasSize=/width\s*:/.test(st)||/height\s*:/.test(st);
    if(txt.length<2 && !hasSize && el.querySelectorAll('img,svg,iframe').length===0)return false;
    return true;
   });
   if(valid.length<2)continue;

   let score=weight+Math.min(30,Math.log2(valid.length+1)*4);
   // Bonus if all share exact parent (cleanest signal) vs mixed parents (still supported, slight discount)
   const parents=new Set(valid.map(e=>e.parentElement));
   if(parents.size===1)score+=25;
   else if(parents.size<=3)score+=12;
   else score+=3;

   // Bonus if elements have page-like styling (fixed px size, min-height, 16:9 aspect)
   const sizedCount=valid.filter(el=>{
    const st=(el.getAttribute('style')||'');
    if(/(?:width|height)\s*:\s*\d+(?:px|vw)/.test(st))return true;
    const cls=(el.className||'').toLowerCase();
    return /\b(slide|page|deck-page|chapter)\b/.test(cls);
   }).length;
   score+=(sizedCount/valid.length)*20;

   // Penalize generic .page / article / section slightly when they are clearly layout sub-blocks nested in a wrapper that has more slides
   if(sel==='section'||sel==='article'||sel==='.page')score-=15;
   if(looseThreshold && valid.length<3)score-=15;

   // Check if a better candidate already contains this candidate's elements (avoid picking inner sub-sections over slides)
   if(!best || score>best.score){
    // Compute clean CSS selector path from common parent if mixed parents -> use data-free tag.class selector that matches same set on reload
    let derivedSel=sel;
    const first=valid[0];
    const fCls=(typeof first.className==='string'?first.className:'').trim().split(/\s+/).filter(c=>c&&!/^(active|current|visible|show|selected|on|present|is-active)$/.test(c))[0];
    if(first.tagName!=='SECTION'||sel!=='section'||fCls){
     // Prefer tag.class1 if it selects almost the same set of elements uniquely
     const candidateSel=fCls?(first.tagName.toLowerCase()+'.'+fCls.replace(/([^a-zA-Z0-9_-])/g,'\\$1')):first.tagName.toLowerCase();
     try{
      const testSet=Array.from(doc.body.querySelectorAll(candidateSel)).filter(n=>!n.closest(SKIP_TAGS)&&!isHiddenTemplateNode(n)&&!looksLikeUiChrome(n));
      const ts=new Set(testSet);
      const nonNested=testSet.filter(el=>{for(let p=el.parentElement;p&&p!==doc.body;p=p.parentElement)if(ts.has(p))return false;return true}).length;
      if(nonNested===valid.length)derivedSel=candidateSel;
     }catch(_){}
    }
    best={list:valid,mode:derivedSel==='section'?'section（自动）':derivedSel,selector:derivedSel,score};
   }
  }

  if(best)return best;

  // Single explicit page block recognition: if body has exactly one clear page container (e.g. a freshly created blank page <section class="page">),
  // treat THAT block as page 1 rather than whole-body so user can freely add/insert more pages via '+'.
  try{
   const directBlocks=Array.from(doc.body.children).filter(e=>/^(SECTION|ARTICLE)$/.test(e.tagName)&&!e.closest('template')&&!looksLikeUiChrome(e));
   if(directBlocks.length===1){
    const only=directBlocks[0];
    const cls=String(only.className||'').toLowerCase();
    const isBlankPage=only.hasAttribute('data-wb-page')||only.getAttribute('data-wb-blank')==='1'||(cls.split(/\s+/).includes('page'))||(cls.split(/\s+/).includes('slide'))||(cls.split(/\s+/).includes('slide-page'));
    if(isBlankPage){
     return {list:[only],mode:only.tagName.toLowerCase()+(only.classList[0]?'.'+only.classList[0]:''),selector:directBlocks.length===1&&only.classList[0]?('body > '+only.tagName.toLowerCase()+'.'+only.classList[0]):'body > section'};
    }
   }
  }catch(_){}

  // Fallback: body as one page
  return origDetectFn(doc,'body') && {list:[doc.body],mode:'整份文档',selector:'body'};
 }

 detect=function(doc,selector='auto'){
  try{
   return smartDetect(doc,selector);
  }catch(e){
   return origDetectFn(doc,'body');
  }
 };

 // Wrap setupPages so `rule` gets the reproducible selector string
 const origSetupPages=setupPages;
 setupPages=function(out,newRule){
  // Keep rule='auto' when auto-detected; display label is handled by syncKindLabel() after drawList/update
  const effRule=newRule||'auto';
  const r=origSetupPages(out,effRule);
  try{setTimeout(()=>{try{syncKindLabel()}catch(_){}},0)}catch(_){}
  return r;
 };

 // =====================================================================
 // 2. UID DEDUPLICATION so repeated data-wb-uid never cross-page notes
 // =====================================================================
 function ensureUniquePageUids(){
  if(typeof model==='undefined'||!model||!roots)return;
  const seen=new Set();
  roots.forEach(n=>{
   if(!n||!n.getAttribute)return;
   let uid=n.getAttribute('data-wb-uid')||'';
   if(!uid || seen.has(uid)){
    uid='pg_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,7);
    n.setAttribute('data-wb-uid',uid);
    // Also update in mirror replica so edits target right node
   }
   seen.add(uid);
  });
 }

 // =====================================================================
 // 3. RENDERING & CLEANUP: keep relative/remote images and srcdoc iframes
 // =====================================================================
 const origCleanPreview=cleanPreview;
 cleanPreview=function(tree){
  if(!tree)return;
  // Temporarily mark image src and iframe nodes so origCleanPreview doesn't strip them, then restore
  const imgs=tree.querySelectorAll('img[src]');
  const savedSrc=[];
  imgs.forEach((img,i)=>{
   savedSrc.push([img,img.getAttribute('src')]);
   // Give a temporary data URI so origCleanPreview's badLink check keeps it
   img.setAttribute('src','data:image/gif;base64,R0lGODlhAQABAAAAACw=');
  });
  // Extract iframes (srcdoc or sandbox-safe) before origCleanPreview removes them
  const iframes=Array.from(tree.querySelectorAll('iframe'));
  const iframeReplacements=[];
  iframes.forEach((ifr,idx)=>{
   const srcdoc=ifr.getAttribute('srcdoc');
   const src=ifr.getAttribute('src');
   // Keep embedded srcdoc or relative/http src iframes (rendered in a sandboxed way)
   if(srcdoc!==null || src){
    const ph=tree.ownerDocument.createElement('div');
    ph.setAttribute('data-cw-iframe-slot',String(idx));
    const style=ifr.getAttribute('style')||'';
    ph.setAttribute('style',style+';min-height:120px');
    ifr.parentNode.replaceChild(ph,ifr);
    iframeReplacements.push({ph,srcdoc,src,w:ifr.getAttribute('width'),h:ifr.getAttribute('height'),style});
   }
  });

  origCleanPreview(tree);

  // Restore real image src in the clean clone
  savedSrc.forEach(([img,src])=>{
   // find corresponding node in tree by index? origCleanPreview removes no img elements (only attributes), so node references remain valid!
   if(src)img.setAttribute('src',src);
  });

  // Rebuild iframes into placeholders (sandboxed without allow-same-origin for security, srcdoc works great)
  iframeReplacements.forEach(item=>{
   const ph=tree.querySelector('[data-cw-iframe-slot="'+item.ph.getAttribute('data-cw-iframe-slot')+'"]')||item.ph;
   const realDoc=ph.ownerDocument;
   const f=realDoc.createElement('iframe');
   f.setAttribute('sandbox','allow-scripts');
   f.style.cssText='border:0;background:#fff;max-width:100%';
   const w=item.w||'600',h=item.h||'300';
   if(!f.style.width)f.style.width=/\d/.test(w)?(w+'px'):w;
   if(!f.style.height)f.style.height=/\d/.test(h)?(h+'px'):h;
   if(item.srcdoc!==null)f.setAttribute('srcdoc',item.srcdoc);
   else if(item.src)f.setAttribute('src',item.src);
   if(ph.parentNode)ph.parentNode.replaceChild(f,ph);
  });
 };

 // =====================================================================
 // 4. ACTIVATE without killing centering transform (operate carefully)
 // =====================================================================
 const origActivate=activate;
 activate=function(n){
  if(!n)return;
  const prevTransform=(n.style&&n.style.getPropertyValue)?n.style.getPropertyValue('transform'):'';
  origActivate(n);
  // Universal page activation for custom tag/class roots (section, div, li, article, custom classes):
  try{
   if(n.removeAttribute){
    n.removeAttribute('hidden');n.removeAttribute('inert');n.removeAttribute('aria-hidden');
    if(n.classList){
     n.classList.remove('past','future','hidden','prev','next','is-hidden','inactive');
     n.classList.add('active','current','visible','swiper-slide-active');
     if(typeof carouselItemClass!=='undefined'||true){n.classList.remove('active-back');}
    }
    if(n.ownerDocument!==(typeof model!=='undefined'?model:null)){
     n.style.setProperty('visibility','visible','important');
     n.style.setProperty('opacity','1','important');
     n.style.setProperty('display',n.tagName==='LI'?'block':'block','important');
    }else{
     // In model document too, set display style so native render & save reflect current visible page cleanly (render() also toggles non-here pages)
     n.style.removeProperty('display');
    }
   }
  }catch(_){}
  if(prevTransform){
   // Restore transform if it wasn't pure slide-carousel offscreen translation:
   // Keep centering/rotation transforms; only suppress if element ends up completely outside page bounds later (handled in mirror fixer)
   n.style.setProperty('transform',prevTransform,'important');
  }
  // Force display block on root page element (overrides CSS .chapter{display:none} for the active page root)
  n.style.setProperty('display',(n.tagName==='SPAN'||n.tagName==='A')?'inline-block':'block','important');
  // Also ensure children with .reveal/.rv/.fragment/.anim have visible opacity
  try{
   if(n.querySelectorAll){
    n.querySelectorAll('.reveal,.rv,.fragment,.anim').forEach(ch=>{
     // Only touch mirror/thumbnail nodes (never mutate model styles permanently with inline !important that alters appearance! Check ownerDocument is not model)
     if(n.ownerDocument!==(typeof model!=='undefined'?model:null)){
      ch.style.setProperty('opacity','1','important');
      ch.style.setProperty('visibility','visible','important');
     }
    });
   }
  }catch(_){}
 };

 // =====================================================================
 // 5. MIRROR CANVAS VISIBILITY & IMAGE/RESOURCE FIXER (runs after every render)
 // =====================================================================
 function isOffscreenByCarouselTransform(rep, here){
  try{
   const r=rep.getBoundingClientRect();
   const pr=rep.parentElement?rep.parentElement.getBoundingClientRect():null;
   if(!pr||!pr.width)return false;
   // If slide is way outside parent horizontally (e.g. Swiper translate3d(-1920px)), neutralize transform
   if(r.right<pr.left-10 || r.left>pr.right+10)return true;
   return false;
  }catch(_){return false}
 }

 // Mirror page normalizer: positions current page root at mirror (0,0), hides siblings/toolbars outside it,
 // and RESTORES any previously touched elements first so styles NEVER accumulate across page switches.
 let __touchedMirrorEls=new Map(); // Element -> original inline style attribute (null if none)
 function __restoreMirrorStyles(){
  for(const [el,origStyle] of __touchedMirrorEls){
   try{if(el&&el.isConnected){if(origStyle===null)el.removeAttribute('style');else el.setAttribute('style',origStyle)}}catch(_){}
  }
  __touchedMirrorEls.clear();
 }
 function __touchMirror(el,fn){
  if(!el||el.nodeType!==1)return;
  if(!__touchedMirrorEls.has(el))__touchedMirrorEls.set(el,el.getAttribute('style'));
  try{fn(el)}catch(_){}
 }
 const MIRROR_CHROME_HIDE='body > header,body > footer,body > nav,body > a.skip,body > .deck-controls,body > .topbar,body > .ctrl,body > dialog';
 function fixMirrorCanvas(){
  try{
   const scr=document.getElementById('screen');
   const doc=scr&&scr.contentDocument;
   if(!doc||!doc.body||typeof model==='undefined'||!model||!here)return;
   __restoreMirrorStyles();
   let canvas=null;
   try{canvas=(previewPeers&&previewPeers.get)?previewPeers.get(here):null}catch(_){}
   if(!canvas||!canvas.isConnected)return;

   let box=(typeof cwNaturalBoxOf==='function')?cwNaturalBoxOf(here):null;
   let W=box?box.W:0, H=box?box.H:0;
   if(!(W>0&&H>0)){
    // Flow page (body-as-page): respect #size preset (wide/desktop/phone/auto) and keep sensible viewport height for fixed/absolute fullscreen pages
    const space=document.getElementById('space');
    const layout=(document.getElementById('size')&&document.getElementById('size').value)||'auto';
    const availW=space?Math.max(480,space.clientWidth-16):900;
    const availH=space?Math.max(480,space.clientHeight-16):640;
    W=layout==='wide'?1600:layout==='desktop'?1366:layout==='phone'?390:Math.round(availW);
    const minH=layout==='wide'?900:layout==='desktop'?768:layout==='phone'?700:Math.round(availH);
    __cwNormalizePageFrame(doc,canvas,W,0);
    canvas.style.setProperty('height','auto','important');
    try{
     const ch=Math.max(canvas.scrollHeight||0,Math.round(canvas.getBoundingClientRect().height||0));
     H=layout==='wide'?900:Math.max(minH,Math.min(6000,Math.round(ch)));
    }catch(_){H=minH}
    window.__cwMeasuredFlowHeight=H;
    try{doc.body.style.setProperty('height',H+'px','important');doc.documentElement.style.setProperty('height',H+'px','important')}catch(_){}
    canvas.style.setProperty('height',H+'px','important');
   }else{
    // For built-in #stage decks: use the page's OWN stageLayout + fitScene so .scene width/left/--fit/top are computed natively
    if(here.closest && here.closest('#stage') && typeof stageLayout==='function'){
     // Position #stage cleanly at (0,0) inside iframe without translate(-50%,-50%)
     const stEl=doc.getElementById('stage');
     if(stEl){
      stEl.style.setProperty('position','relative','important');
      stEl.style.setProperty('left','0px','important');
      stEl.style.setProperty('top','0px','important');
      stEl.style.setProperty('transform','none','important');
      stEl.style.setProperty('width','1600px','important');
      stEl.style.setProperty('height','900px','important');
      stEl.style.setProperty('margin','0','important');
     }
     try{stageLayout(doc,canvas,here)}catch(_){}
     // Ensure stageLayout's position absolute on #stage doesn't push it offscreen (it sets position:absolute; top:0; left:0 -> fine)
     if(stEl){
      stEl.style.setProperty('position','absolute','important');
      stEl.style.setProperty('left','0px','important');
      stEl.style.setProperty('top','0px','important');
      stEl.style.setProperty('transform','none','important');
     }
     // Restore pageEl natural slide position (inset:0) & apply fitScene for .scene native scaling & vertical centering
     canvas.style.setProperty('position','absolute','important');
     canvas.style.setProperty('inset','0px','important');
     canvas.style.setProperty('width','1600px','important');
     canvas.style.setProperty('height','900px','important');
     canvas.style.setProperty('margin','0','important');
     try{fitScene(canvas)}catch(_){}
     // Apply cover --plate background onto page element via inline style so background always renders on canvas root
     try{
      const dp=(here.getAttribute&&here.getAttribute('data-p'))||canvas.getAttribute('data-p');
      if(dp&&typeof backgrounds!=='undefined'&&backgrounds.get(dp)){
       canvas.style.setProperty('background-image','var(--plate)','important');
       canvas.style.setProperty('background-size','cover','important');
       canvas.style.setProperty('background-position','center','important');
       canvas.style.setProperty('background-repeat','no-repeat','important');
       canvas.setAttribute('data-wb-bg','');
      }
     }catch(_){}
     W=1600;H=900;
    }else{
     __cwNormalizePageFrame(doc,canvas,W,H);
    }
   }
   // Preserve model body background when editing whole body
   try{
    if(here===model.body&&model.body.style&&model.body.style.background){
     canvas.style.setProperty('background',model.body.style.background,'important');
    }
   }catch(_){}

   // Image resolution non-blocking
   clearTimeout(window.__cwAssetResolveTimer);
   window.__cwAssetResolveTimer=setTimeout(()=>{try{if(canvas.isConnected)resolveAssetsInDocAsync(doc,canvas)}catch(_){}},200);
  }catch(e){}
 }
 // Asset cache in JS memory (data URIs) with in-flight request coalescing
 const assetDataUriCache=new Map();
 const inflightAssets=new Map();

 function collectUnresolvedUrls(doc, rootEl){
  const urls=new Set();
  try{
   const imgs=(rootEl||doc).querySelectorAll('img[src]');
   imgs.forEach(img=>{
    const s=img.getAttribute('src')||'';
    if(s && !s.startsWith('data:') && !s.startsWith('blob:') && !img.dataset.cwResolved)urls.add(s);
   });
   // CSS background images with url(...) in inline style (only non-data urls)
   const styled=(rootEl||doc).querySelectorAll('[style*="url("]');
   styled.forEach(el=>{
    const st=el.getAttribute('style')||'';
    const m=st.match(/url\(\s*['"]?([^'")]+)['"]?\s*\)/i);
    if(m&&m[1]&&!m[1].startsWith('data:'))urls.add(m[1]);
   });
   // <link rel="stylesheet" href="...css"> — load CSS via host and inline into preview <style>
   const links=doc.querySelectorAll('link[rel~="stylesheet"][href]');
   links.forEach(l=>{
    const href=l.getAttribute('href')||'';
    if(href&&!href.startsWith('data:')&&!l.dataset.cwCssLoaded)urls.add(href);
   });
  }catch(_){}
  return Array.from(urls);
 }

 function applyResolvedUrlsToDoc(doc, rootEl, map){
  if(!map)return;
  try{
   const targetDoc=doc;
   const baseDir=currentBaseDir();
   (rootEl||doc).querySelectorAll('img[src]').forEach(img=>{
    const s=img.getAttribute('data-cw-orig-src')||img.getAttribute('src')||'';
    if(!s||s.startsWith('data:'))return;
    if(map[s]){
     if(!img.getAttribute('data-cw-orig-src'))img.setAttribute('data-cw-orig-src',s);
     img.setAttribute('src',map[s]);
     img.dataset.cwResolved='1';
    }
   });
   (rootEl||doc).querySelectorAll('[style*="url("]').forEach(el=>{
    const st=el.getAttribute('style')||'';
    const m=st.match(/url\(\s*['"]?([^'")]+)['"]?\s*\)/i);
    if(m&&map[m[1]]){
     const repl='url("'+map[m[1]]+'")';
     const nextSt=st.replace(m[0],repl);
     el.setAttribute('style',nextSt);
    }
   });
   // Inline CSS from stylesheets (strip link after inlining once per href)
   doc.querySelectorAll('link[rel~="stylesheet"][href]').forEach(l=>{
    const href=l.getAttribute('href');
    if(href&&map[href]&&typeof map[href]==='string'&&!map[href].startsWith('data:')&&!l.dataset.cwCssLoaded){
     l.dataset.cwCssLoaded='1';
     const stEl=targetDoc.createElement('style');
     stEl.setAttribute('data-cw-inline-css',href);
     stEl.textContent=map[href];
     // Rewrite relative url() inside CSS to data: if present in map:
     l.parentNode.insertBefore(stEl,l.nextSibling);
    }
   });
  }catch(_){}
 }

 function resolveAssetsInDocAsync(doc, rootEl){
  if(!doc)return Promise.resolve();
  const urls=collectUnresolvedUrls(doc,rootEl);
  if(!urls.length)return Promise.resolve();
  const missing=urls.filter(u=>!assetDataUriCache.has(u));
  missing.forEach(u=>{
   if(!inflightAssets.has(u)){
    inflightAssets.set(u,true);
   }
  });
  const toFetch=urls.filter(u=>!assetDataUriCache.has(u));
  // Apply already-cached immediately
  const readyMap={};
  urls.forEach(u=>{if(assetDataUriCache.has(u))readyMap[u]=assetDataUriCache.get(u)});
  applyResolvedUrlsToDoc(doc,rootEl,readyMap);

  if(!toFetch.length||!hasHostBridge())return Promise.resolve();
  const baseDir=currentBaseDir();
  return sendHost('resolveAssetsReq',{urls:toFetch,baseDir},18000).then(res=>{
   if(res&&res.map){
    Object.keys(res.map).forEach(k=>{
     const v=res.map[k];
     // Only cache non-null in persistent map briefly; cache null for 15s to avoid hammering missing files
     if(v)assetDataUriCache.set(k,v);
    });
    applyResolvedUrlsToDoc(doc,rootEl,res.map);
   }
  }).catch(()=>{});
 }

 // Hook render so every canvas render applies visibility & resolves images
 const origRenderStab=render;
 render=function(){
  try{__restoreMirrorStyles()}catch(_){}
  const r=origRenderStab.apply(this,arguments);
  try{
   ensureUniquePageUids();
   fixMirrorCanvas();
   resize();
  }catch(_){}
  return r;
 };

 // Also ensure thumbnails get image resolution inside their iframes (hook mountMini after wb_thumb_fix)
 setTimeout(()=>{
  try{
   if(typeof mountMini==='function'&&!window.__stabMountHooked){
    window.__stabMountHooked=true;
    const origM=mountMini;
    mountMini=function(host){
     const out=origM.apply(this,arguments);
     try{
      const f=host&&host.querySelector('iframe');
      if(f&&f.contentDocument){
       setTimeout(()=>{try{if(f.isConnected&&f.contentDocument)resolveAssetsInDocAsync(f.contentDocument,f.contentDocument.body)}catch(_){}},120);
      }
     }catch(_){}
     return out;
    };
   }
  }catch(_){}
 },400);

 // =====================================================================
 // 6. AUTO RENDER JS-GENERATED PAGES when static DOM is empty / 1 page
 // =====================================================================
 // Reliable safe dynamic renderer (runs page scripts in an isolated iframe to materialize DOM, then returns clean HTML)
 function runDynamicScriptsSafe(rawHtml, delayMs){
  return new Promise(resolve=>{
   const frame=document.createElement('iframe');
   frame.style.cssText='position:fixed;left:-2400px;top:0;width:1440px;height:900px;border:0;opacity:0;pointer-events:none;z-index:-1';
   frame.setAttribute('sandbox','allow-scripts allow-same-origin');
   let done=false;
   const finish=val=>{
    if(done)return;done=true;
    clearTimeout(hardTimer);
    try{frame.remove()}catch(_){}
    resolve(val);
   };
   const hardTimer=setTimeout(()=>finish(null),8000);
   try{
    const cleanSrc=rawHtml.replace(/<meta[^>]+http-equiv\s*=\s*["']?Content-Security-Policy[^>]*>/gi,'');
    frame.srcdoc=cleanSrc;
    frame.onload=()=>{
     setTimeout(()=>{
      if(done)return;
      try{
       const d=frame.contentDocument;
       if(!d||!d.body){finish(null);return}
       const clone=d.documentElement.cloneNode(true);
       clone.querySelectorAll('script').forEach(s=>s.remove());
       clone.querySelectorAll('[inert]').forEach(el=>el.removeAttribute('inert'));
       finish({html:'<!doctype html>\n'+clone.outerHTML});
      }catch(e){finish(null)}
     },delayMs||1200);
    };
    document.body.appendChild(frame);
   }catch(e){finish(null)}
  });
 }

 let autoRenderAttemptedFor=null;
 function maybeAutoRenderDynamicDoc(){
  try{
   if(typeof model==='undefined'||!model)return;
   const key=(filename||'')+'|'+(model.documentElement.outerHTML.length)+'|'+(model.scripts?model.scripts.length:0);
   if(autoRenderAttemptedFor===key)return;
   const hasJs=typeof hasDynamicScripts==='function'&&hasDynamicScripts(model);
   if(!hasJs)return;
   // Interactive WebGL / Canvas apps rely on live scripts to render their <canvas>; never auto-strip their scripts
   if(model.querySelector('canvas')&&!model.querySelector('.slide,.page,[data-slide],[data-page]'))return;
   const staticLen=typeof staticVisibleLength==='function'?staticVisibleLength(model):200;
   const pageCount=roots?roots.length:1;
   const scriptLen=Array.from(model.scripts||[]).reduce((a,s)=>a+((s.type&&/json/i.test(s.type))?0:(s.textContent||'').length),0);
   if(pageCount<=1 && scriptLen>80 && staticLen<1200){
    autoRenderAttemptedFor=key;
    const dlg=document.getElementById('dialog');
    const hd=dlg?dlg.querySelector('#heading'):null;
    if(dlg&&dlg.open&&hd&&hd.textContent.includes('动态')){try{dlg.close()}catch(_){}}

    note('检测到页面内容由 JS 动态生成，正在自动渲染并识别分页…');
    const base=currentBaseDir();
    let rawSrc=toHTML(model,true,false);
    if(base && !/<base\s/i.test(rawSrc)){
     const baseHref='file:///'+base.replace(/\\/g,'/').replace(/ /g,'%20')+'/';
     rawSrc=rawSrc.replace(/<head([^>]*)>/i,'<head$1><base href="'+baseHref+'">');
    }
    runDynamicScriptsSafe(rawSrc,1200).then(result=>{
     try{
      if(!result||!result.html)return;
      const testDoc=new DOMParser().parseFromString(result.html,'text/html');
      testDoc.querySelectorAll('base').forEach(b=>b.remove());
      const cleanHtml='<!doctype html>\n'+testDoc.documentElement.outerHTML;
      const found=smartDetect(testDoc,'auto');
      const afterLen=typeof staticVisibleLength==='function'?staticVisibleLength(testDoc):(testDoc.body.textContent||'').trim().length;
      if(found.list.length<=pageCount&&afterLen<staticLen+80)return;
      const prevHtml=toHTML(model,true,false);
      const beforeSnap=snapshotDoc();
      loadHtmlInternal(cleanHtml,filename,false,{
       selector:found.selector||'auto',
       keepHistory:false, keepKnownPath:true, initialDirty:false, _allowDynamicPrompt:false
      });
      try{beforeSnap.html=prevHtml;beforeSnap.knownPath=knownSavePath;pushBigSnapshot(beforeSnap,'渲染动态页面内容')}catch(_){}
      const undoKey=window.__cwPlatform==='macos'?'⌘Z':'Ctrl+Z';
      note('已自动渲染脚本生成的内容并识别出 '+roots.length+' 页（按 '+undoKey+' 可退回原始代码）');
     }catch(e){console.warn('autoRenderDynamic failed',e)}
    }).catch(()=>{});
   }
  }catch(_){}
 }

 // Expose smart dynamic renderer for the single #runDynamic handler in wb_core.js (eliminates duplicate click listeners)
 window.__runDynamicRenderSmart=function(rawSrc,fname){
  if(typeof model==='undefined'||!model)return;
  note('正在运行脚本生成完整页面内容…');
  const beforeSnap=snapshotDoc();
  runDynamicScriptsSafe(rawSrc||toHTML(model,true,false),1200).then(result=>{
   if(!result||!result.html){note('动态渲染未完成，页面保持不变');return}
   const td=new DOMParser().parseFromString(result.html,'text/html');
   td.querySelectorAll('base').forEach(b=>b.remove());
   const cleanHtml='<!doctype html>\n'+td.documentElement.outerHTML;
   const found=smartDetect(td,'auto');
   loadHtmlInternal(cleanHtml,fname||filename,false,{selector:found.selector||'auto',size:document.getElementById('size')?document.getElementById('size').value:'auto',keepHistory:false,keepKnownPath:true,_allowDynamicPrompt:false});
   try{pushBigSnapshot(beforeSnap,'运行动态页脚本')}catch(_){}
   const undoKey=window.__cwPlatform==='macos'?'⌘Z':'Ctrl+Z';
   note('已生成 '+roots.length+' 页可编辑内容（按 '+undoKey+' 可撤销）');
  });
 };

 // Hook __annoOnLoad? Better: poll check after load finishes (1.2s after model changes)
 let lastModelForDyn=null;
 // Event-driven trigger on load completion (wrapped loadHtmlInternal runs once per load, no 500ms polling)
 if(typeof loadHtmlInternal==='function'&&!window.__dynRenderEvtHooked){
  window.__dynRenderEvtHooked=true;
  const __origLHI=loadHtmlInternal;
  loadHtmlInternal=function(raw,name,isSample,settings){
   lastModelForDyn=null;
   const r=__origLHI.apply(this,arguments);
   setTimeout(()=>{if(!window.__cwUndoInProgress)maybeAutoRenderDynamicDoc()},1000);
   return r;
  };
 }

 // Hook loadHtmlCore to also track filePath on native open (for relative image resolution)
 if(typeof window.__desktopOpenContent==='function'&&!window.__stabOpenWrapped){
  window.__stabOpenWrapped=true;
  const origOpenContent=window.__desktopOpenContent;
  window.__desktopOpenContent=function(content,name,confirmOverwrite,filePath){
   if(filePath)window.__lastLoadedFilePath=filePath;
   return origOpenContent.apply(this,arguments);
  };
 }

 // =====================================================================
 // 7. LARGE-DOCUMENT GUARDRAILS (autosave & undo memory)
 // =====================================================================
 // Throttle autosave full-HTML serialization on large docs:
 setInterval(()=>{
  try{
   if(typeof model==='undefined'||!model)return;
   const isLarge=(model.documentElement.outerHTML.length>1200000);
   if(!isLarge)return;
   // For very large files, trim past stack custom snapshots to at most 10 to prevent >500MB RAM bloat
   if(typeof past!=='undefined'&&Array.isArray(past)){
    const customIdx=[];
    past.forEach((s,i)=>{if(s.kind==='custom')customIdx.push(i)});
    if(customIdx.length>10){
     const toRemove=customIdx.slice(0,customIdx.length-10).reverse();
     toRemove.forEach(i=>past.splice(i,1));
    }
   }
  }catch(_){}
 },15000);

 // =====================================================================
 // 8. Friendly one-click pagination switcher at bottom-left (replaces opaque '分页方式 xxx' text)
 // =====================================================================
 function mountPaginationSwitcher(){
  const kindEl=document.getElementById('kind');
  if(!kindEl)return;
  // Clean up old versions' buttons so nothing stale remains
  const oldBtn=document.getElementById('cwRuleCompact');
  if(oldBtn)oldBtn.remove();
  const oldSel=document.getElementById('cwRuleSelect');
  if(oldSel)oldSel.remove();

  // Ensure original bottom order inside .left: [pages (flex:1)] -> [.movebar (↑↓设置分页)] -> [#kind (bottom small line)]
  const leftEl=kindEl.parentElement;
  const movebar=leftEl?leftEl.querySelector('.movebar'):null;
  if(movebar&&movebar.nextElementSibling!==kindEl)movebar.after(kindEl);

  // Restore original bottom styling of #kind: compact, non-growing, centered small line at the very bottom
  kindEl.style.removeProperty('display');
  kindEl.style.cssText='display:block!important;flex:none!important;width:100%;height:24px;line-height:24px;padding:0 4px;font-size:11.5px;color:#53766d;text-align:center;cursor:pointer;border-radius:5px;user-select:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
  if(kindEl.dataset.cwBound!=='1'){
   kindEl.dataset.cwBound='1';
   kindEl.title='当前分页方式（点击调整，可 Ctrl+Z 撤销）';
   kindEl.onclick=e=>{
    e.stopPropagation();
    toggleRuleDropdown();
   };
  }
  syncKindLabel();
 }

 function ruleLabelText(rVal){
  if(rVal==='auto'||!rVal)return '自动分页';
  if(rVal==='body')return '整份 1 页';
  const map={section:'按 section','.slide':'按 .slide','.page':'按 .page','[data-slide]':'按 data-slide','article':'按 article'};
  if(map[rVal])return map[rVal]+' 分页';
  return '指定规则分页';
 }
 function syncKindLabel(){
  const kindEl=document.getElementById('kind');
  if(!kindEl||typeof model==='undefined'||!model)return;
  const n=(typeof roots!=='undefined'&&roots)?roots.length:0;
  const rVal=(typeof rule!=='undefined')?rule:'auto';
  const txt=ruleLabelText(rVal)+' · '+n+' 页';
  if(kindEl.textContent!==txt){
   kindEl.textContent=txt;
  }
 }

 function closeRuleDropdown(){
  const pop=document.getElementById('cwRuleDropdownPop');
  if(pop)pop.remove();
  document.removeEventListener('pointerdown',__rulePopOutside,true);
  document.removeEventListener('keydown',__rulePopKey,true);
 }
 function __rulePopOutside(e){
  const pop=document.getElementById('cwRuleDropdownPop');
  if(pop&&!pop.contains(e.target)&&e.target!==document.getElementById('kind'))closeRuleDropdown();
 }
 function __rulePopKey(e){
  if(e.key==='Escape'){e.stopPropagation();closeRuleDropdown()}
 }

 function toggleRuleDropdown(){
  if(document.getElementById('cwRuleDropdownPop')){closeRuleDropdown();return}
  const kindEl=document.getElementById('kind');
  if(!kindEl)return;
  const cur=typeof rule!=='undefined'?(rule||'auto'):'auto';
  const opts=[
   ['auto','自动识别（推荐）'],
   ['body','整份文档作为 1 页'],
   ['section','按 section 标签分页'],
   ['.slide','按 .slide 类分页'],
   ['.page','按 .page 类分页'],
   ['[data-slide]','按 data-slide 属性'],
   ['article','按 article 标签分页']
  ];
  const pop=document.createElement('div');
  pop.id='cwRuleDropdownPop';
  pop.style.cssText='position:fixed;z-index:1500;background:#fff;border:1px solid #cfe3da;border-radius:10px;box-shadow:0 10px 30px rgba(12,45,38,.18);padding:5px;width:218px;font:12.5px/1.4 "Microsoft YaHei",system-ui,sans-serif;color:#203b34';
  opts.forEach(([v,t])=>{
   const b=document.createElement('button');
   b.type='button';
   b.style.cssText='display:flex;align-items:center;justify-content:space-between;width:100%;border:0;background:'+(v===cur?'#eaf6f0':'transparent')+';color:'+(v===cur?'#086a56':'#203b34')+';padding:8px 10px;border-radius:6px;cursor:pointer;text-align:left;font-size:12.5px';
   b.textContent=t;
   if(v===cur){const ck=document.createElement('span');ck.textContent='✓';b.appendChild(ck)}
   b.onmouseenter=()=>{if(v!==cur)b.style.background='#f2f8f5'};
   b.onmouseleave=()=>{if(v!==cur)b.style.background='transparent'};
   b.onclick=e=>{
    e.stopPropagation();
    closeRuleDropdown();
    try{applyPaginationRuleChange(v)}catch(err){note('切换分页失败：'+(err.message||err))}
   };
   pop.appendChild(b);
  });
  document.body.appendChild(pop);
  const r=kindEl.getBoundingClientRect(), pr=pop.getBoundingClientRect();
  let left=Math.max(8,Math.min(Math.round(r.left),window.innerWidth-pr.width-8));
  let top=Math.round(r.top-pr.height-6);
  if(top<70)top=Math.min(window.innerHeight-pr.height-8,Math.round(r.bottom+6));
  pop.style.left=left+'px';
  pop.style.top=top+'px';
  setTimeout(()=>{document.addEventListener('pointerdown',__rulePopOutside,true);document.addEventListener('keydown',__rulePopKey,true)},0);
 }

 const origSetupPagesForUi=setupPages;
 setupPages=function(out,newRule){
  const r=origSetupPagesForUi.apply(this,arguments);
  setTimeout(syncKindLabel,0);
  return r;
 };
 // Keep bottom label & #count in lockstep on EVERY list redraw or header update (never stale 3 页 vs 2 页)
 if(typeof drawList==='function'&&!window.__kindSyncDrawHooked){
  window.__kindSyncDrawHooked=true;
  const _origDrawListKind=drawList;
  drawList=function(){
   const r=_origDrawListKind.apply(this,arguments);
   try{syncKindLabel()}catch(_){}
   return r;
  };
 }
 if(typeof update==='function'&&!window.__kindSyncUpdHooked){
  window.__kindSyncUpdHooked=true;
  const _origUpdateKind=update;
  update=function(){
   const r=_origUpdateKind.apply(this,arguments);
   try{syncKindLabel()}catch(_){}
   return r;
  };
 }
 mountPaginationSwitcher();
 setInterval(mountPaginationSwitcher,2000);

 // Clean, lightweight pagination dialog (replaces legacy pagination() with CSS-selector jargon; zero HTML snapshot overhead)
 pagination=function(){
  if(typeof model==='undefined'||!model){note('请先打开课件');return}
  if(here===model.body&&roots.length===1&&(!rule||rule==='body')){
   // whole doc
  }
  const box=ask('调整页面划分方式','只改变左边页面卡片怎么拆分，不会删改内容。选错可随时 Ctrl+Z 撤销。','应用',()=>{
   const next=selField.value;
   applyPaginationRuleChange(next);
   return true;
  });
  const opts=[['auto','自动识别（推荐）'],['body','整份文档作为 1 页'],['section','按 section 标签分页'],['.slide','按 .slide 类分页'],['.page','按 .page 类分页'],['article','按 article 标签分页']];
  const selField=inputField('页面划分方式',(opts.some(o=>o[0]===rule)?rule:'auto'),()=>{},'select',opts).lastChild;
  box.appendChild(selField.parentElement);
 };

 function applyPaginationRuleChange(next){
  if(next===rule||(next==='auto'&&rule==='auto'))return;
  const oldRule=rule||'auto';
  const oldHereUid=(here&&here.getAttribute)?(here.getAttribute('data-wb-uid')||''):'';
  const oldHereIdx=(typeof roots!=='undefined'&&roots)?roots.indexOf(here):0;
  const out=detect(model,next==='auto'?'auto':next);
  if(!out||!out.list||!out.list.length){note('未找到符合该规则的页面');return}
  setupPages(out,next);
  if(next==='auto')rule='auto';
  verNow=++verSeq;changed=verNow;future=[];
  past.push({kind:'rule',label:'切换分页方式',oldRule, newRule:next, oldHereUid,newHereUid:(here&&here.getAttribute)?(here.getAttribute('data-wb-uid')||''):'',oldHereIdx:Math.max(0,oldHereIdx),newHereIdx:Math.max(0,oldHereIdx),vBefore:verNow-1,vAfter:verNow,savedVerBefore:savedVer,savedVerAfter:savedVer});
  if(past.length>150)past.shift();
  try{update()}catch(_){}
  try{syncKindLabel()}catch(_){}
  try{const k=$('kind');if(k){const cur=rule||'auto';k.title='当前分页方式：'+cur+'（点击调整，可 Ctrl+Z 撤销）'}}catch(_){}
  note('已切换分页方式，当前共 '+roots.length+' 页（按 Ctrl+Z 可撤销）');
 }

 window.__stabilityApi={
  detectSmart:(doc,sel)=>smartDetect(doc,sel||'auto'),
  fixMirror:fixMirrorCanvas,
  resolveAssetsInDoc:resolveAssetsInDocAsync,
  clearAssetCache:()=>assetDataUriCache.clear(),
 };
})();
