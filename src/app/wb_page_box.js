/* ===================== 统一页面尺寸测量与舞台归一化 (wb_page_box.js) =====================
 * 核心原则（杜绝反馈死循环）：
 *  1. 尺寸只在一个永不改变大小的隐藏沙盒 iframe (1600×900) 中测量，主画布缩放绝不反推自然尺寸。
 *  2. 测量结果只存内存 WeakMap（绝不写到 model 的 DOM 属性上，导出的 HTML 零污染）。
 *  3. 只缓存沙盒实测值，绝不缓存「按当前画布宽猜的估算值」。
 *  4. 主画布与缩略图共用同一套克隆与布局归一化函数，保证比例和内容一致。
 */
const __cwBoxCache=new WeakMap();
let __cwSandboxFrame=null;

function __cwSigOfNode(n){
 try{return (n.textContent||'').length+'|'+n.childElementCount+'|'+(n.getAttribute('style')||'');}
 catch(_){return '';}
}

// Build a clean clone tree (html shell + body shell + page inside ancestor shells) ready to mount into a real document
function __cwBuildCleanTree(sourceNode){
 const tree=model.documentElement.cloneNode(false);
 const body=model.body.cloneNode(false);
 tree.appendChild(body);

 if(sourceNode===model.body){
  for(const c of sourceNode.childNodes)body.appendChild(c.cloneNode(true));
 }else{
  let content=sourceNode.cloneNode(true);
  for(let p=sourceNode.parentElement;p&&p!==model.body;p=p.parentElement){
   const shell=p.cloneNode(false);
   shell.removeAttribute('style');
   shell.setAttribute('data-cw-mshell','1');
   shell.appendChild(content);
   content=shell;
  }
  body.appendChild(content);
 }
 if(typeof cleanPreview==='function'){
  try{cleanPreview(tree)}catch(_){}
 }
 body.querySelectorAll('script,aside.notes,.speaker-notes,[data-wb-markup-overlay]').forEach(n=>n.remove());
 return {tree,body};
}

function __cwMountTreeInto(doc, built){
 doc.documentElement.className=built.tree.className||'';
 const attrs=Array.from(built.tree.attributes||[]);
 for(const a of Array.from(doc.documentElement.attributes))doc.documentElement.removeAttribute(a.name);
 for(const a of attrs){try{doc.documentElement.setAttribute(a.name,a.value)}catch(_){}}

 doc.head.replaceChildren();
 // Inject FULL original <style> tags from model head (preserving --plate variables, theme vars & background rules verbatim)
 model.querySelectorAll('head style:not([media="print"]),head link[rel="stylesheet"]').forEach(s=>{
  try{doc.head.appendChild(s.cloneNode(true))}catch(_){}
 });
 const neut=(typeof neutralCSS!=='undefined'&&neutralCSS)?neutralCSS:'';
 // Explicitly support --plate background variable with data-wb-bg or direct .slide[data-p] background so covers show their hero image
 let bgRules='';
 if(typeof backgrounds!=='undefined'&&backgrounds&&backgrounds.forEach){
  backgrounds.forEach((ruleStr,p)=>{
   const m=String(ruleStr).match(/--plate\s*:\s*([^;]+)/);
   if(m){bgRules+='.slide[data-p="'+p+'"]{background-image:var(--plate);background-size:cover;background-position:center no-repeat;background-repeat:no-repeat;}\n';}
  });
 }
 const st=doc.createElement('style');
 st.textContent='.reveal,.rv,.fragment{opacity:1!important;visibility:visible!important;transform:none!important}\n'+bgRules+'\n'+neut+'\n';
 doc.head.appendChild(st);

 const bodyEl=doc.importNode(built.body,false);
 ['width','height','min-height','max-height','overflow','overflow-x','overflow-y','transform','margin','margin-top','margin-left','margin-right','margin-bottom','position','top','left','padding'].forEach(prop=>{
  bodyEl.style.removeProperty(prop);
 });
 doc.body.replaceWith(bodyEl);
 Array.from(built.body.childNodes).forEach(n=>doc.body.appendChild(doc.importNode(n,true)));
}

function sourceNodeDatasetP(built){
 try{const el=built.body.querySelector('[data-p]');return el?el.dataset.p:''}catch(_){return ''}
}

function __cwFindClonedPageEl(doc, sourceNode){
 if(sourceNode===model.body)return doc.body;
 let cur=doc.body;
 for(let hop=0;hop<16;hop++){
  const kids=Array.from(cur.children).filter(c=>c.nodeType===1&&c.tagName!=='STYLE'&&c.tagName!=='SCRIPT'&&c.tagName!=='LINK'&&c.tagName!=='TEMPLATE');
  const shellKids=kids.filter(c=>c.hasAttribute('data-cw-mshell'));
  if(shellKids.length){
   // If multiple shells or page siblings exist at this level, pick the one that belongs to our chain (first shell)
   cur=shellKids[0];
   continue;
  }
  // cur is the innermost ancestor shell (or body itself): the page element is one of its direct element children!
  if(!kids.length)return cur||doc.body;
  if(cur===doc.body){
   // When page root sits directly in body (no shells)
   const byTag=kids.find(k=>sourceNode&&k.tagName===sourceNode.tagName);
   return byTag||kids[0];
  }
  const byTag=kids.find(k=>sourceNode&&k.tagName===sourceNode.tagName);
  return byTag||kids[0];
 }
 return cur||doc.body;
}

// Shared layout normalizer: flattens ancestors & positions pageEl at (0,0), hides sibling pages/chrome.
// Does NOT touch pageEl's width/height unless explicit W/H are passed.
function __cwIsNativeStageSlide(doc, pageEl){
 try{return !!(pageEl && pageEl.closest && pageEl.closest('#stage'));}catch(_){return false}
}

// Render a native #stage slide using the page's own stageLayout/fitScene logic so padding, left/right & vertical centering match 100%
function __cwRenderNativeStageSlide(doc, pageEl, sourceNode){
 if(!doc||!pageEl)return {W:1600,H:900};
 // Ensure model's head styles are present (caller already mounted them)
 let st=doc.getElementById('__cwStageNormCss');
 if(!st){st=doc.createElement('style');st.id='__cwStageNormCss';(doc.head||doc.documentElement).appendChild(st)}
 st.textContent=[
  'html,body{margin:0!important;padding:0!important;width:1600px!important;height:900px!important;overflow:hidden!important;background:#06191b!important;transform:none!important;position:relative!important;scrollbar-width:none!important}',
  '.rv,.reveal,.fragment{opacity:1!important;visibility:visible!important;animation:none!important}',
  'body > header,body > footer,body > nav,body > a.skip,.topbar,.ctrl,#strip,.drawer,.keyhint,.notes,aside.notes{display:none!important}',
  'body > #stage{position:relative!important;left:0!important;top:0!important;margin:0!important;width:1600px!important;height:900px!important;transform:none!important}'
 ].join('\n');
 // Hide sibling slides inside #stage, keep shared chrome (.schoolmark etc) as stageLayout expects
 let stgEl=doc.getElementById('stage');
 if(stgEl){
  Array.from(stgEl.children).forEach(ch=>{
   if(ch!==pageEl && (ch.classList.contains('slide') || ch.hasAttribute('data-p')))ch.style.setProperty('display','none','important');
  });
 }
 pageEl.removeAttribute('hidden');pageEl.removeAttribute('inert');
 pageEl.classList.add('active','current');pageEl.classList.remove('past','future');
 // Use original stageLayout if available (uses doc #stage), else manual equivalent
 try{
  if(typeof stageLayout==='function')stageLayout(doc,pageEl,sourceNode||pageEl);
 }catch(_){}
 // Force #stage clean coords (stageLayout sets position:absolute;top:0;left:0;transform:none -> already 0,0)
 if(stgEl){
  stgEl.style.setProperty('position','absolute','important');
  stgEl.style.setProperty('left','0px','important');
  stgEl.style.setProperty('top','0px','important');
  stgEl.style.setProperty('width','1600px','important');
  stgEl.style.setProperty('height','900px','important');
  stgEl.style.setProperty('transform','none','important');
 }
 // Page fills #stage (1600x900)
 pageEl.style.setProperty('position','absolute','important');
 pageEl.style.setProperty('left','0px','important');
 pageEl.style.setProperty('top','0px','important');
 pageEl.style.setProperty('right','0px','important');
 pageEl.style.setProperty('bottom','0px','important');
 pageEl.style.setProperty('width','1600px','important');
 pageEl.style.setProperty('height','900px','important');
 pageEl.style.setProperty('margin','0','important');
 pageEl.style.setProperty('display','block','important');
 pageEl.style.setProperty('visibility','visible','important');
 pageEl.style.setProperty('opacity','1','important');
 // Hero cover background (--plate)
 try{
  const dp=pageEl.getAttribute('data-p');
  if(dp&&typeof backgrounds!=='undefined'&&backgrounds.get(dp)){
   pageEl.style.setProperty('background-image','var(--plate)','important');
   pageEl.style.setProperty('background-size','cover','important');
   pageEl.style.setProperty('background-position','center','important');
   pageEl.style.setProperty('background-repeat','no-repeat','important');
   pageEl.setAttribute('data-wb-bg','');
  }
 }catch(_){}
 // Native fitScene computes --fit & top on :scope>.scene; run AFTER layout has width=1600 so measurements are real
 try{if(typeof fitScene==='function')fitScene(pageEl)}catch(_){}
 try{doc.defaultView.scrollTo(0,0)}catch(_){}
 return {W:1600,H:900};
}

function __cwNormalizePageFrame(doc, pageEl, targetW, targetH){
 if(!doc||!doc.body||!pageEl)return;
 const win=doc.defaultView;

 let st=doc.getElementById('__cwStageNormCss');
 if(!st){st=doc.createElement('style');st.id='__cwStageNormCss';(doc.head||doc.documentElement).appendChild(st)}
 const isWholeBody=pageEl===doc.body;
 st.textContent=[
  'html,body{margin:0!important;padding:0!important;overflow:hidden!important;transform:none!important;position:relative!important;scrollbar-width:none!important}',
  'html::-webkit-scrollbar,body::-webkit-scrollbar{display:none!important;width:0!important;height:0!important}',
  '.reveal,.rv,.fragment{opacity:1!important;visibility:visible!important;transform:none!important}',
  isWholeBody?'':'body > header:not(.cw-overlay):not(.wb-overlay),body > footer,body > nav,body > a.skip,body > .deck-controls,body > .topbar,body > .toolbar,body > .ctrl{display:none!important}',
  '#__wbMarkupLayer,.cw-overlay,.wb-overlay{display:block!important}',
  'aside.notes,.speaker-notes{display:none!important}'
 ].filter(Boolean).join('\n');

 let p=pageEl.parentElement,hop=0;
 while(p&&hop++<15){
  const isBody=p===doc.body;
  const ps=p.style;
  ps.setProperty('position','relative','important');
  ps.setProperty('left','0px','important');
  ps.setProperty('top','0px','important');
  ps.setProperty('right','auto','important');
  ps.setProperty('bottom','auto','important');
  ps.setProperty('margin','0','important');
  ps.setProperty('padding','0','important');
  ps.setProperty('transform','none','important');
  ps.setProperty('border','0','important');
  ps.setProperty('box-shadow','none','important');
  ps.setProperty('overflow','visible','important');
  ps.setProperty('background','transparent','important');
  if(!isBody){
   ps.setProperty('min-height','0','important');
   ps.setProperty('max-height','none','important');
   ps.setProperty('display','block','important');
  }
  if(p.children){
   for(const ch of Array.from(p.children)){
    if(ch===pageEl||ch.contains(pageEl))continue;
    if(ch.tagName==='STYLE'||ch.tagName==='SCRIPT'||ch.tagName==='LINK'||ch.tagName==='TEMPLATE')continue;
    // NEVER hide workbench overlay/annotation/selection/handle layers or anything with known editor IDs/classes
    const cid=ch.id||'';
    const ccls=String(ch.className||'');
    if(ch.tagName==='SVG'||cid==='__wbMarkupLayer'||ccls.includes('cw-')||ccls.includes('wb-')||ccls.includes('studio-')||ccls.includes('handle')||ccls.includes('overlay')||ccls.includes('selection')||ccls.includes('marquee'))continue;
    // Hide known chrome/decorative top-level toolbars & sibling slide/page roots
    if(ch.matches('header,footer,nav,.skip,.toolbar,.topbar,.deck-controls,.ctrl,button,a,aside.notes'))continue;
    const clsL=ccls.toLowerCase();
    if(/(^|\s)(slide|page|lesson-page|slide-page|ppt-page|deck-page|chapter|swiper-slide|carousel-item)(\s|$)/.test(clsL)||ch.hasAttribute('data-slide')||ch.hasAttribute('data-page')){
     ch.style.setProperty('display','none','important');
    }else if(p.hasAttribute('data-cw-mshell')){
     // Direct container track with siblings: hide element siblings that share page tag & similar size class
     if(ch.tagName===pageEl.tagName)ch.style.setProperty('display','none','important');
    }
   }
  }
  // Ensure every shell container is at (0,0) with exact stage size so page height:100% resolves cleanly
  if(!isBody&&targetH>0&&p===pageEl.parentElement){
   p.style.setProperty('width',(targetW||1600)+'px','important');
   p.style.setProperty('height',(targetH||900)+'px','important');
  }
  p=p.parentElement;
 }

 pageEl.removeAttribute('hidden');
 pageEl.removeAttribute('inert');
 pageEl.classList.add('active','current','visible');
 pageEl.classList.remove('past','future','next','is-hidden');

 let disp='block';
 try{disp=win.getComputedStyle(pageEl).display||'block'}catch(_){}
 if(disp==='none')disp='block';

 const ps=pageEl.style;
 ps.setProperty('position','relative','important');
 ps.setProperty('left','0px','important');
 ps.setProperty('top','0px','important');
 ps.setProperty('right','auto','important');
 ps.setProperty('bottom','auto','important');
 ps.setProperty('margin','0','important');
 ps.setProperty('transform','none','important');
 ps.setProperty('display',pageEl.tagName==='SPAN'?'inline-block':disp,'important');
 ps.setProperty('visibility','visible','important');
 ps.setProperty('opacity','1','important');
 if(targetW>0)ps.setProperty('width',Math.round(targetW)+'px','important');
 if(targetH>0){
  ps.setProperty('height',Math.round(targetH)+'px','important');
  ps.setProperty('box-sizing','border-box','important');
  ps.setProperty('overflow','hidden','important');
 }

 doc.body.style.setProperty('width',(targetW||1600)+'px','important');
 doc.body.style.setProperty('height',(targetH||900)+'px','important');
 doc.documentElement.style.setProperty('width',(targetW||1600)+'px','important');
 doc.documentElement.style.setProperty('height',(targetH||900)+'px','important');
 // Carry over model body's computed background (color / gradient) from mirror so dark or gradient themes stay faithful
 try{
  let bgColor=model.body.style.backgroundColor||'', bgImg=model.body.style.backgroundImage||'';
  try{
   if(typeof previewPeers!=='undefined'&&previewPeers&&previewPeers.get){
    const bodyRep=previewPeers.get(model.body);
    if(bodyRep){const bcs=bodyRep.ownerDocument.defaultView.getComputedStyle(bodyRep);if(!bgColor)bgColor=bcs.backgroundColor||'';if(!bgImg||bgImg==='none')bgImg=bcs.backgroundImage||''}
   }
  }catch(_){}
  if(bgColor)doc.body.style.setProperty('background-color',bgColor,'important');
  if(bgImg&&bgImg!=='none')doc.body.style.setProperty('background-image',bgImg,'important');
  // If page itself has no background of its own (transparent), its ancestor shells are transparent so body color shows through
 }catch(_){}
 try{win.scrollTo(0,0);doc.documentElement.scrollTop=0;doc.body.scrollTop=0}catch(_){}
}

function __cwEnsureSandbox(){
 if(__cwSandboxFrame&&__cwSandboxFrame.isConnected)return __cwSandboxFrame;
 const f=document.createElement('iframe');
 f.id='__cwMeasureSandbox';
 f.setAttribute('aria-hidden','true');
 f.tabIndex=-1;
 f.inert=true;
 f.style.cssText='position:fixed;left:-30000px;top:0;width:1600px;height:900px;border:0;visibility:hidden;pointer-events:none;z-index:-2147483648;opacity:0';
 (document.body||document.documentElement).appendChild(f);
 __cwSandboxFrame=f;
 return f;
}

// Single measurement pipeline used by BOTH main canvas (naturalPageBox) and thumbnails
function cwNaturalBoxOf(sourceNode){
 if(!model||!sourceNode||sourceNode===model.body)return null;
 const sig=__cwSigOfNode(sourceNode);
 const hit=__cwBoxCache.get(sourceNode);
 if(hit&&hit.sig===sig)return {W:hit.W,H:hit.H};
 const m=__cwMeasureInSandbox(sourceNode);
 if(m&&m.W>=60&&m.H>=40){
  __cwBoxCache.set(sourceNode,{sig,W:m.W,H:m.H});
  return {W:m.W,H:m.H};
 }
 return null; // Never cache guesses!
}

function __cwMeasureInSandbox(sourceNode){
 const f=__cwEnsureSandbox();
 f.style.width='1600px';f.style.height='900px';
 const doc=f.contentDocument;
 if(!doc||!doc.body)return null;

 // Track original parent layout BEFORE touching DOM (from main mirror replica if available, else from CSS text)
 let origParentDisplay='', origParentFlexDir='';
 try{
  const rep=previewPeers&&previewPeers.get(sourceNode.parentElement);
  if(rep){const cs=rep.ownerDocument.defaultView.getComputedStyle(rep);origParentDisplay=cs.display;origParentFlexDir=cs.flexDirection;}
 }catch(_){}

 const built=__cwBuildCleanTree(sourceNode);
 __cwMountTreeInto(doc,built);
 const pageEl=__cwFindClonedPageEl(doc,sourceNode);
 if(__cwIsNativeStageSlide(doc,pageEl)){
  return __cwRenderNativeStageSlide(doc,pageEl,sourceNode);
 }
 // Non-stage slide: measure original layout inside 1600x900 viewport
 __cwNormalizePageFrame(doc,pageEl,0,0);
 let p=pageEl.parentElement,hop=0;
 while(p&&p!==doc.body&&hop++<12){p.style.setProperty('width','1600px','important');p=p.parentElement}
 return __cwFinishSandboxMeasure(doc,pageEl,sourceNode,'','');
}

function __cwFinishSandboxMeasure(doc,pageEl,sourceNode,origParentDisplay,origParentFlexDir){
 pageEl.style.removeProperty('width');
 // Also neutralize transform scale on pageEl itself ONLY if it looks like a fixed-stage scale (keeps inner layout intact)
 const st0=pageEl.getAttribute('style')||'';
 if(/scale\s*\(/.test(st0)){
  pageEl.style.setProperty('transform','none','important');
 }
 let offsetW=pageEl.offsetWidth||0;
 const stl=sourceNode.getAttribute('style')||'';
 const mw=stl.match(/(?:^|;)\s*width\s*:\s*([\d.]+)px/i);
 const mh=stl.match(/(?:^|;)\s*height\s*:\s*([\d.]+)px/i);

 const isTrackSlide=(origParentDisplay==='__track_row__'||origParentDisplay==='flex')
  ||(/width\s*:\s*[\d.]+\s*%/i.test(stl)&&!/width\s*:\s*100\s*%/i.test(stl)&&Array.from(sourceNode.parentElement?sourceNode.parentElement.children:[]).filter(c=>c.tagName===sourceNode.tagName).length>=2);

 let W=1600,H=900;
 if(mw&&parseFloat(mw[1])>=200)W=Math.round(parseFloat(mw[1]));
 else if(isTrackSlide)W=1600;
 else if(offsetW>=150)W=Math.round(offsetW);

 // Lock width so aspect-ratio & text wrapping compute against this exact W, then read layout height (offsetHeight ignores scale)
 pageEl.style.setProperty('width',W+'px','important');
 const oh=pageEl.offsetHeight||0;

 if(mh&&parseFloat(mh[1])>=100)H=Math.round(parseFloat(mh[1]));
 else if(oh>=240)H=Math.round(oh);
 else H=Math.round(Math.max(540,Math.max(pageEl.scrollHeight||0,oh||0)));

 H=Math.min(H,Math.round(W*3));
 return {W,H};
}
