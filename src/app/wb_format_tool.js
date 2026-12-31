/* ===================== 新增文本（单击放置文本框）+ 格式刷 ===================== */
(()=>{
 let brushState='off'; // 'off' | 'pickSrc' | 'apply' | 'addText'
 let sampleStyle=null,sampleSummary='';
 let lastUsedStyle=null;

 const FONT_PROPS=['font-family','font-size','font-weight','font-style','color','line-height','letter-spacing','text-align','text-decoration'];

 const BRUSH_SVG_CUR='url("data:image/svg+xml;utf8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2228%22%20height%3D%2228%22%20viewBox%3D%220%200%2028%2028%22%3E%3Cpath%20d%3D%22M5%2025c3%200%204.5-1%205-3%20.4-1.5-.5-3-2-3.4-1.5-.3-3.2.5-3.8%202C3.6%2022%204%2023.6%205%2025z%22%20fill%3D%22%23f97316%22%20stroke%3D%22%23fff%22%20stroke-width%3D%221.5%22%2F%3E%3Cpath%20d%3D%22M9%2017L22%204l2.5%202.5L11.5%2019.5z%22%20fill%3D%22%237dd3fc%22%20stroke%3D%22%23fff%22%20stroke-width%3D%221.5%22%20stroke-linejoin%3D%22round%22%2F%3E%3C%2Fsvg%3E") 5 24, copy';


 function getComputedFontProps(el){
  if(!el||!el.ownerDocument||!el.ownerDocument.defaultView)return null;
  const cs=el.ownerDocument.defaultView.getComputedStyle(el),out={};
  FONT_PROPS.forEach(k=>{out[k]=cs.getPropertyValue(k)});
  return out;
 }

 function injectStyles(){
  if($('__fmtToolStyle'))return;
  const st=document.createElement('style');st.id='__fmtToolStyle';
  st.textContent=[
   '#mkFormatBrush.activeBrushPick{background:#fff7ed!important;border-color:#fb923c!important;color:#c2410c!important;font-weight:700}',
   '#mkFormatBrush.activeBrushApply{background:#e6f7ef!important;border-color:#34d399!important;color:#065f46!important;font-weight:700;box-shadow:inset 0 0 0 1px #34d399}',
  ].join('\n');
  document.head.appendChild(st);
 }

 function updateButtonUI(){
  const b=$('mkFormatBrush');
  if(b){
   b.classList.toggle('activeBrushPick',brushState==='pickSrc');
   b.classList.toggle('activeBrushApply',brushState==='apply');
   const sp=b.querySelector('span');
   if(sp)sp.textContent=brushState==='pickSrc'?'点样板文字…':(brushState==='apply'?'格式刷中…':'格式刷');
  }
  const ba=$('mkBtnAddText');
  if(ba){
   const on=brushState==='addText';
   ba.classList.toggle('active',on);
   ba.style.background=on?'#e2f4ec':'';ba.style.borderColor=on?'#4aad94':'';ba.style.color=on?'#075d4d':'';
   ba.title=on?'新增文本放置中：在页面上【单击左键】创建文本框并输入（按 Esc 取消不新建）'
              :'新增文本：点击后鼠标变为键入光标，在页面上【单击左键】放置文本框并输入文字（不点击不新建）';
  }
 }

 function applyCursor(){
  const doc=preview.contentDocument;if(!doc)return;
  let st=doc.getElementById('__fmtBrushCursorStyle');
  if(!st){st=doc.createElement('style');st.id='__fmtBrushCursorStyle';(doc.head||doc.documentElement).appendChild(st)}
  const root=doc.documentElement;
  root.classList.remove('ps-fmt-pick','ps-fmt-apply','ps-add-text');
  if(brushState==='pickSrc'||brushState==='apply'){
   st.textContent='html.ps-fmt-pick, html.ps-fmt-pick *, html.ps-fmt-apply, html.ps-fmt-apply *{cursor:'+BRUSH_SVG_CUR+'!important}';
   root.classList.add(brushState==='pickSrc'?'ps-fmt-pick':'ps-fmt-apply');
   root.style.setProperty('--fmt-cursor',BRUSH_SVG_CUR);
  }else if(brushState==='addText'){
   // I-beam typing cursor across the ENTIRE canvas (even over existing text or cards!)
   st.textContent='html.ps-add-text, html.ps-add-text *, html.ps-add-text p, html.ps-add-text h1, html.ps-add-text h2, html.ps-add-text div, html.ps-add-text section, html.ps-add-text span{cursor:text!important}';
   root.classList.add('ps-add-text');
   const ml=doc.getElementById('__wbMarkupLayer');if(ml){ml.dataset.wasPe=ml.style.pointerEvents;ml.style.pointerEvents='none';ml.querySelectorAll('g[data-mark-id]').forEach(g=>g.style.pointerEvents='none')}
   const scr=$('screen');if(scr)scr.style.cursor='text';
  }else{
   st.textContent='';
   const ml=doc.getElementById('__wbMarkupLayer');if(ml){ml.style.pointerEvents='';ml.querySelectorAll('g[data-mark-id]').forEach(g=>g.style.pointerEvents='')}
   const scr=$('screen');if(scr)scr.style.cursor='';
  }
 }

 function setBrushState(st){
  if(st!=='off'&&typeof writing!=='undefined'&&writing&&typeof finishText==='function')finishText(true);
  brushState=st;
  // If entering any brush/addText mode, turn off markup drawing tools so they don't draw shapes on click
  if(st!=='off'&&window.__getMarkupTool&&window.__getMarkupTool()!=='off'&&window.__setMarkupTool){
   window.__setMarkupTool('off');
  }
  updateButtonUI();applyCursor();
  const sc=$('scope');
  if(sc){
   if(st==='pickSrc'){sc.textContent='格式刷 ①：在页面上点击一段满意的文字作为样板（Esc 取消）';sc.style.color='#c2410c'}
   else if(st==='apply'){sc.textContent='格式刷 ②：连续点击要改的文字即可刷上相同样式（Esc 退出）';sc.style.color='#096859'}
   else if(st==='addText'){sc.textContent='新增文本：在页面任意位置【单击左键】创建文本框并输入（按 Esc 取消，不新建）';sc.style.color='#096859'}
   else{sc.style.color='';if(typeof window.__setScopeShort==='function')window.__setScopeShort()}
  }
 }

 function modelNodeForReplica(repEl){
  if(!repEl)return null;
  const tagged=repEl.closest('[data-studio-el]');
  if(tagged){const idx=+tagged.getAttribute('data-studio-el');if(items[idx])return items[idx]}
  return null;
 }

 // Create text node AT clicked position and enter typing immediately
 function createTextAtMirrorPoint(mx,my){
  if(!model||!here)return;
  if(typeof finishText==='function')finishText(true);
  let repHere=null;
  try{repHere=replica.get(here)}catch(_){}
  if((!repHere||!repHere.isConnected)&&typeof previewPeers!=='undefined'&&previewPeers){try{repHere=previewPeers.get(here)}catch(_){}}
  if((!repHere||!repHere.isConnected)&&here===model.body&&preview&&preview.contentDocument)repHere=preview.contentDocument.body;
  if(!repHere)return;
  const hr=repHere.getBoundingClientRect();
  const relX=Math.max(0,Math.min(0.92,(mx-hr.left)/(hr.width||1)));
  const relY=Math.max(0,Math.min(0.94,(my-hr.top)/(hr.height||1)));

  const PLACEHOLDER='输入文字';
  const p=model.createElement('p');
  p.setAttribute('data-wb-fresh','1'); // Temporary marker (removed once user types something)
  p.textContent=PLACEHOLDER;
  p.style.cssText='position:relative;line-height:1.55;white-space:pre-wrap';
  let base=null;
  if(lastUsedStyle)base={...lastUsedStyle};
  else{
   const cand=here.querySelector('p,li,span,div')||here.querySelector('h1,h2,h3');
   if(cand){
    const st=cand.getAttribute('style')||'';
    const readProp=(name)=>{const m=st.match(new RegExp('(?:^|;)\\s*'+name+'\\s*:\\s*([^;]+)','i'));return m?m[1].trim():''};
    const fam=readProp('font-family'),col=readProp('color');
    if(fam)base={'font-family':fam};if(col){base=base||{};base['color']=col}
   }
  }
  if(base){
   if(base['font-family'])p.style.setProperty('font-family',base['font-family'],'important');
   if(base['color'])p.style.setProperty('color',base['color'],'important');
  }

  // Push current past.length so if user doesn't type, we roll back ALL history entries created by this placement (addNode + editStyle + text edit)!
  const histMark=past.length;

  addNode(p);
  editStyle(p,{position:'absolute',left:(relX*100).toFixed(1)+'%',top:(relY*100).toFixed(1)+'%',margin:'0',width:'auto','z-index':'30',fontSize:(base&&base['font-size'])?base['font-size']:'24px'},'placeFresh-'+Date.now());

  // Tag replica too
  const tagReplica=()=>{try{const rn=replica.get(p);if(rn)rn.setAttribute('data-wb-fresh','1')}catch(_){}};

  // Store rollback closure on node via map (non-serialized WeakMap-like via property on function)
  window.__freshTextRollbacks=window.__freshTextRollbacks||new Map();
  window.__freshTextRollbacks.set(p,{
   placeholder:PLACEHOLDER,
   rollback:()=>{
    // Remove node from model & replica & DOM silently, and truncate history entries created during placement!
    try{const rn=replica.get(p);if(rn&&rn.parentNode)rn.parentNode.removeChild(rn)}catch(_){}
    try{if(p.parentNode)p.parentNode.removeChild(p)}catch(_){}
    if(past.length>histMark)past.length=histMark;
    if(selected===p){selected=null;inspect(null)}
    drawList();render(true);if(typeof update==='function')update();
   },
   commit:()=>{
    try{p.removeAttribute('data-wb-fresh');const rn=replica.get(p);if(rn)rn.removeAttribute('data-wb-fresh')}catch(_){}
    window.__freshTextRollbacks.delete(p);
   }
  });

  setTimeout(()=>{
   tagReplica();
   try{
    const repNode=replica.get(p);
    if(repNode&&typeof beginText==='function'){
     const r=repNode.getBoundingClientRect();
     beginText(p,{clientX:r.left+10,clientY:r.top+r.height/2});
     setTimeout(()=>{
      tagReplica();
      try{
       const docM=preview.contentDocument,ed=docM&&docM.querySelector('[data-studio-writing]');
       if(ed){
        ed.focus({preventScroll:true});
        const rg=docM.createRange();rg.selectNodeContents(ed);const sel=docM.getSelection();
        if(sel){sel.removeAllRanges();sel.addRange(rg)}
       }
      }catch(_){}
     },40);
    }
   }catch(e){}
  },60);
 }

 // Hook finishText globally (lexical binding in outer IIFE) so exiting a fresh empty textbox discards it completely!
 if(!window.__freshFinishHooked){
  window.__freshFinishHooked=true;
  const origFinish=finishText;
  finishText=function(accept){
   // Check if the element currently being edited is a fresh placement node
   const curWriting=(typeof writing!=='undefined')?writing:null;
   if(curWriting&&curWriting.el){
    const wbEl=curWriting.el;
    const rollbacks=window.__freshTextRollbacks;
    const entry=rollbacks&&rollbacks.get(wbEl);
    if(entry){
     const rawVal=(curWriting.editor.innerText||'').replace(/\r\n/g,'\n').replace(/\n$/,'');
     const userTyped=accept&&rawVal.trim()!==''&&rawVal.trim()!==entry.placeholder;
     origFinish.call(this,accept); // commit or discard text edit normally
     if(userTyped){
      entry.commit();
     }else{
      // User clicked away without typing / pressed Escape -> remove textbox & its undo records!
      entry.rollback();
      note('未输入文字，已自动取消本次文本框');
     }
     return;
    }
   }
   return origFinish.apply(this,arguments);
  };
 }

 // Also override Escape inside canvas while typing into a fresh node: Escape should cancel & discard the fresh empty box!
 window.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&typeof writing!=='undefined'&&writing&&window.__freshTextRollbacks&&window.__freshTextRollbacks.has(writing.el)){
   e.preventDefault();e.stopImmediatePropagation();
   finishText(false); // triggers our rollback via wrapper above
   if(brushState==='addText')setBrushState('off');
  }
 },true);

 // ---------- Ctrl + 滚轮: 放大/缩小选中文本框及字体（合并连续滚动为一次撤销） ----------
 function findTextNodeAtMirrorPoint(mx,my){
  if(!model)return null;
  // Use document.elementFromPoint in preview iframe -> map via data-studio-el to model element
  const doc=preview.contentDocument;if(!doc)return null;
  // Temporarily let svgLayer not interfere
  let el=doc.elementFromPoint(mx,my);
  // Walk up to nearest meaningful text block (has direct text nodes or is p/h1..h6/li/span/div with text, skip page root here)
  let cur=el;
  while(cur&&cur!==doc.body&&cur!==doc.documentElement){
   // Check if cur corresponds to a model object (tagged data-studio-el)
   if(cur.hasAttribute&&cur.hasAttribute('data-studio-el')){
    // Check if it directly contains text or is a leaf-ish text element
    const idx=+cur.getAttribute('data-studio-el');
    const mNode=items[idx];
    if(mNode&&mNode!==here&&mNode!==model.body){
     // Must have text content (avoid scaling giant layout divs that contain whole slides)
     const txt=(mNode.textContent||'').trim();
     if(txt.length>0&&txt.length<500){
      // Prefer inner-most element that directly owns text nodes (so clicking inside <p><strong>xx</strong></p> scales <p> or <strong>)
      return mNode;
     }
    }
   }
   cur=cur.parentElement;
  }
  return null;
 }

 let syntheticWheelInProgress=false;

 function scaleElementFontAndBox(node,factor){
  if(!node)return;
  const rep=replica.get(node)||node,win=rep.ownerDocument.defaultView,cs=win.getComputedStyle(rep);
  const curFs=parseFloat(cs.fontSize)||parseFloat(node.style.fontSize)||24;
  const nextFs=Math.max(8,Math.min(220,Math.round(curFs*factor*10)/10));
  const values={'font-size':nextFs+'px'};
  if(node.style.width){
   const curW=parseFloat(node.style.width)||parseFloat(cs.width);
   values['width']=Math.max(40,Math.min(3000,Math.round(curW*factor)))+'px';
  }
  if(node.style.height){
   values['height']=Math.max(20,Math.round(parseFloat(node.style.height)*factor))+'px';
  }
  editStyle(node,values,'ctrlWheelFont-'+idOf(node));
 }

 function attachWheelZoom(){
  const doc=preview.contentDocument,w=preview.contentWindow;
  if(!doc||!w||w.__ctxWheelBound)return;
  w.__ctxWheelBound=true;
  doc.addEventListener('wheel',e=>{
   if(!e.ctrlKey&&!e.metaKey)return;
   if(!model)return;

   // Check if currently editing a textbox -> scale that active textbox
   let node=(typeof writing!=='undefined'&&writing&&writing.el&&here.contains(writing.el))?writing.el:null;
   // Otherwise check what the cursor is HOVERING over at wheel position:
   if(!node){
    node=findTextNodeAtMirrorPoint(e.clientX,e.clientY);
   }
   // Require that hovered node is NOT an outer full-page wrapper (size relative to page < 80% of page area, or tagged text object)
   if(node&&node!==here){
    try{
     const rep=replica.get(node);
     const hereRep=replica.get(here)||(typeof previewPeers!=='undefined'&&previewPeers&&previewPeers.get(here))||(preview&&preview.contentDocument&&preview.contentDocument.body);
     if(rep&&hereRep){
      const nr=rep.getBoundingClientRect(),hr=hereRep.getBoundingClientRect();
      // If node covers almost entire page (>88% area of page), treat as clicking blank HTML page (zoom whole page)
      if(nr.width*nr.height > 0.88*hr.width*hr.height)node=null;
     }
    }catch(_){}
   }

   if(!node){
    // Cursor over blank page area: do NOT intercept -> let native bindCanvas wheel handler call magnify() once cleanly!
    return;
   }

   // Cursor is over a specific text / textbox -> scale font & stop native wheel from zooming whole page
   e.preventDefault();e.stopImmediatePropagation();e.stopPropagation();
   if(writing&&typeof finishText==='function')finishText(true);
   const factor=e.deltaY<0?1.08:(1/1.08);
   scaleElementFontAndBox(node,factor);
  },{capture:true,passive:false});
 }

 function applyStyleToNode(targetNode){
  if(!targetNode||!sampleStyle)return;
  const values={};
  FONT_PROPS.forEach(k=>{if(sampleStyle[k])values[k]=sampleStyle[k]});
  if(!sampleStyle['text-decoration']||sampleStyle['text-decoration']==='none')values['text-decoration']='none';
  editStyle(targetNode,values,'fmtBrush-'+idOf(targetNode)+'-'+Date.now());
  if(selected===targetNode&&typeof inspect==='function'){try{inspect(targetNode)}catch(_){}}
  lastUsedStyle={...sampleStyle};
  if(typeof update==='function')update();
 }

 function attachCapture(){
  const w=preview.contentWindow;if(!w)return;
  if(w.__fmtCapV2)return;
  w.__fmtCapV2=true;

  w.addEventListener('pointerdown',e=>{
   if(brushState==='off')return;
   if(e.button!==0)return;

   if(brushState==='addText'){
    // If clicking inside an active contenteditable box that is ALREADY being edited, just place caret (don't spawn another box).
    const ed=e.target&&e.target.closest?e.target.closest('[data-studio-writing]'):null;
    if(ed)return;
    e.preventDefault();e.stopImmediatePropagation();e.stopPropagation();
    createTextAtMirrorPoint(e.clientX,e.clientY);
    return;
   }

   e.preventDefault();e.stopImmediatePropagation();e.stopPropagation();
   const repTarget=e.target&&e.target.closest?e.target.closest('[data-studio-el]'):e.target;

   if(brushState==='pickSrc'){
    if(!repTarget)return;
    const fp=getComputedFontProps(repTarget);sampleStyle=fp;
    const fam=(fp['font-family']||'').split(',')[0].replace(/['"]/g,'');
    sampleSummary=fam+' · '+(fp['font-size']||'')+' · '+(fp['color']||'');
    lastUsedStyle={...fp};
    note('已取样板格式：'+sampleSummary+' · 现在点击其它文字刷上此格式');
    setBrushState('apply');
    return;
   }
   if(brushState==='apply'){
    if(!repTarget)return;
    const mNode=modelNodeForReplica(repTarget);
    if(!mNode)return;
    applyStyleToNode(mNode);
    note('已刷上样板字体格式（Ctrl+Z 可撤销）· 继续点击可连续刷，Esc 结束');
    try{inspect(mNode)}catch(_){}
   }
  },true);

  w.addEventListener('keydown',e=>{
   if(e.key==='Escape'&&brushState!=='off'){
    e.preventDefault();e.stopImmediatePropagation();
    if(brushState==='addText'&&typeof writing!=='undefined'&&writing){try{finishText(true)}catch(_){}}
    setBrushState('off');
    note('已退出当前工具');
   }
  },true);
 }

 function replaceButtons(){
  const oldBtn=$('mkToolDirectText');
  if(oldBtn&&!oldBtn.dataset.replacedAsAddText){
   const clone=oldBtn.cloneNode(true);
   clone.id='mkBtnAddText';clone.classList.remove('active');
   clone.dataset.replacedAsAddText='1';
   const svgHtml=oldBtn.querySelector('svg')?oldBtn.querySelector('svg').outerHTML:
     '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4h8M10 4v16M6 20h8"/><path d="M16.5 12h5M19 9.5V14.5" stroke-width="1.6"/></svg>';
   clone.innerHTML=svgHtml+'<span>新增文本</span>';
   clone.style.gap='6px';
   clone.onclick=(e)=>{
    e.preventDefault();e.stopPropagation();
    if(brushState==='addText')setBrushState('off');
    else enterAddTextMode();
   };
   oldBtn.parentNode.replaceChild(clone,oldBtn);
  }
  if(!$('mkFormatBrush')&&$('mkBtnAddText')){
   const anchor=$('mkBtnAddText');
   const fb=element('button','','');fb.id='mkFormatBrush';fb.type='button';
   const brushSvg='<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20c2.5 0 4-.8 4.5-2.5.4-1.3-.4-2.6-1.8-2.9-1.3-.3-2.7.4-3.2 1.7C3 17.3 3 18.5 4 20z"/><path d="M7.5 14.5L19 3l2 2L9.5 16.5"/><path d="M17 5l2 2"/></svg>';
   fb.innerHTML=brushSvg+'<span>格式刷</span>';fb.style.gap='6px';
   fb.onclick=e=>{
    e.preventDefault();e.stopPropagation();
    if(brushState==='off')setBrushState('pickSrc');
    else setBrushState('off');
   };
   anchor.after(fb);
  }
  updateButtonUI();attachCapture();
 }

 function enterAddTextMode(){
  setBrushState('addText');
  note('新增文本：鼠标已变为文字光标，在页面上【单击左键】创建文本框直接输入（按 Esc 取消不新建）');
 }

 injectStyles();replaceButtons();attachWheelZoom();
 preview.addEventListener('load',()=>{setTimeout(()=>{replaceButtons();applyCursor();attachWheelZoom()},40)});
 setInterval(()=>{
  if(!$('mkBtnAddText')||!$('mkFormatBrush'))replaceButtons();
  attachCapture();attachWheelZoom();
  if(brushState!=='off'){
   const doc=preview.contentDocument;
   if(doc&&doc.documentElement){
    const want=brushState==='pickSrc'?'ps-fmt-pick':(brushState==='apply'?'ps-fmt-apply':'ps-add-text');
    if(!doc.documentElement.classList.contains(want))applyCursor();
   }
  }
 },700);

 window.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&brushState!=='off'){e.preventDefault();e.stopImmediatePropagation();setBrushState('off')}
 },true);

 window.__fmtBrushApi={getState:()=>brushState,setState:setBrushState,addNewText:enterAddTextMode,getLastStyle:()=>lastUsedStyle?{...lastUsedStyle}:null};
})();
