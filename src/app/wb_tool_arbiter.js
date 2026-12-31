/* ===================== 统一工具互斥调度器 + Word 式格式刷 ===================== */
(()=>{
 // Single source of truth for the currently selected tool:
 //   'cursor' | 'hand' | 'pin' | 'rect' | 'ellipse' | 'lasso' | 'addText' | 'brushPick' | 'brushOnce' | 'brushMulti'
 // INVARIANT: AT MOST ONE tool button has an active visual state at any moment (except #mkHideOverlayBtn which is a view toggle).

 let currentTool='cursor'; // Default = mouse cursor mode
 let brushSample=null;     // Last copied font style object
 let brushSampleInfo='';

 const FONT_PROPS=['font-family','font-size','font-weight','font-style','color','line-height','letter-spacing','text-align','text-decoration'];

 // Custom SVG brush cursor for brush modes (crisp & lightweight)
 const brushSvg='<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28"><path d="M5 25c3 0 4.5-1 5-3 .4-1.5-.5-3-2-3.4-1.5-.3-3.2.5-3.8 2C3.6 22 4 23.6 5 25z" fill="#f97316" stroke="#fff" stroke-width="1.5"/><path d="M9 17L22 4l2.5 2.5L11.5 19.5z" fill="#7dd3fc" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg>';
 const BRUSH_CURSOR='url("data:image/svg+xml;utf8,'+encodeURIComponent(brushSvg)+'") 5 24, copy';

 function getComputedFonts(el){
  if(!el||!el.ownerDocument||!el.ownerDocument.defaultView)return null;
  const cs=el.ownerDocument.defaultView.getComputedStyle(el),out={};
  FONT_PROPS.forEach(k=>out[k]=cs.getPropertyValue(k));
  return out;
 }

 function modelNodeFromEventTarget(target){
  if(!target)return null;
  const tag=target.closest?target.closest('[data-studio-el]'):null;
  if(tag){
   const idx=+tag.getAttribute('data-studio-el');
   if(items[idx])return items[idx];
  }
  return null;
 }

 function selectTool(tool,opts){
  opts=opts||{};
  // Finish any active text writing before switching tool mode (commit text cleanly)
  if(typeof writing!=='undefined'&&writing&&tool!=='__keepWriting'){
   try{finishText(true)}catch(_){}
  }

  currentTool=tool;

  // 1) Reset ALL other modules' internal modes WITHOUT letting them override each other back on:
  //    - Markup drawing tools (pin/rect/ellipse/lasso): 'off' unless tool is one of them
  //    - PS cursor/hand delete-pan mode: 'off' unless tool is cursor/hand
  //    - Format brush / AddText legacy state in wb_format_tool: 'off' (our arbiter takes over addText & brush completely!)
  if(window.__fmtBrushApi)try{window.__fmtBrushApi.setState('off')}catch(_){}

  // Turn off legacy markup tool unless switching to a markup drawing tool:
  if(window.__setMarkupTool){
   const wantMarkup=(tool==='pin'||tool==='rect'||tool==='ellipse'||tool==='lasso')?tool:'off';
   // Call with guard flag so our own listener doesn't re-enter recursively:
   arbiterGuard=true;
   try{window.__setMarkupTool(wantMarkup)}finally{arbiterGuard=false}
  }

  // Set PS internal cursor/hand state directly via its API (pass special silent flag so it doesn't reset us):
  if(window.__psToolsApi){
   psGuard=true;
   try{
    if(tool==='hand')window.__psToolsApi.setMode('hand');
    else if(tool==='cursor')window.__psToolsApi.setMode('cursor');
    else window.__psToolsApi.setMode('off');
   }finally{psGuard=false}
  }

  // Clear markup bar internal inline style remnants from older code so our master active CSS is authoritative
  cleanButtonStyles();

  // Sync button visual states (ONE and ONLY ONE highlighted)
  applyButtonVisuals();

  // Update status scope bar with exact guidance
  updateScopeHint();

  if(!opts.silent){
   const tips={
    cursor:'鼠标模式：可选中/拖动页面元素；点选批注按 Delete 删除',
    hand:'小手模式：按住左键拖动页面移动位置',
    pin:'图钉批注：在页面上点击放置图钉批注',
    rect:'矩形批注：按住左键框选矩形区域写批注',
    ellipse:'椭圆批注：按住左键圈出椭圆区域写批注',
    lasso:'自由圈画：按住左键自由圈出区域写批注',
    addText:'新增文本：在页面上单击左键放置文本框并输入（Esc 取消）',
    brushPick:'格式刷：请点击一段样板文字吸取字体格式',
    brushOnce:'格式刷（单击模式）：点击目标文字刷上格式（刷一次后自动退出）',
    brushMulti:'格式刷（连续模式）：连续点击文字刷格式（按 Esc 或再点格式刷结束）'
   };
   if(tips[tool])note(tips[tool]);
  }
 }

 // Guards to prevent cross-module wrapper recursion from overriding arbiter state
 let arbiterGuard=false,psGuard=false;
 window.__arbiterIsGuarded=()=>arbiterGuard||psGuard;

 function cleanButtonStyles(){
  ['mkPsModeToggle','mkBtnAddText','mkFormatBrush','mkToolPin','mkToolRect','mkToolEllipse','mkToolLasso'].forEach(id=>{
   const el=$(id);if(!el)return;
   // Remove old inline overrides on background/color/borderColor/fontWeight so unified master CSS handles active/inactive cleanly
   el.style.removeProperty('background');
   el.style.removeProperty('border-color');
   el.style.removeProperty('color');
   el.style.removeProperty('font-weight');
   el.style.removeProperty('box-shadow');
   el.classList.remove('activeBrushPick','activeBrushApply','psHandActive');
   // Normalize text label for buttons so width NEVER changes when toggled!
   const lbl=el.querySelector('span');
   if(id==='mkFormatBrush'&&lbl)lbl.textContent='格式刷';
   if(id==='mkBtnAddText'&&lbl)lbl.textContent='新增文本';
  });
 }

 function applyButtonVisuals(){
  const bPs=$('mkPsModeToggle');
  if(bPs){
   // Toggle button icon matches cursor/hand; highlighted ONLY when currentTool is cursor or hand
   const isHand=currentTool==='hand';
   const icSvg=bPs.querySelector('svg');
   if(bPs.dataset.iconType!==(isHand?'hand':'arrow')){
    bPs.innerHTML=isHand
     ?'<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M8.5 11V6a1.4 1.4 0 0 1 2.8 0v4.5m0-3.8a1.4 1.4 0 0 1 2.8 0v4.2m0-3a1.4 1.4 0 0 1 2.8 0v4m0-1.6a1.35 1.35 0 0 1 2.7 0v3.5c0 4-2.4 6.6-6.2 6.6-2.6 0-4-1.2-5.5-3.2l-2.4-3.2a1.4 1.4 0 0 1 2.2-1.7l1.4 1.6"/></svg>'
     :'<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 3.5l6.2 16.2 2.3-6.8 6.6-2.5z"/></svg>';
    bPs.dataset.iconType=isHand?'hand':'arrow';
   }
   const psOn=(currentTool==='cursor'||currentTool==='hand');
   bPs.classList.toggle('isArbiterActive',psOn);
   bPs.classList.toggle('isArbiterHand',currentTool==='hand');
   bPs.title=currentTool==='hand'?'当前：小手模式（按住拖动页面位置）· 点击切回鼠标模式':'当前：鼠标模式（点选/拖动元素，点批注选中）· 点击切换到小手模式';
  }

  const map={
   mkBtnAddText:currentTool==='addText',
   mkFormatBrush:(currentTool==='brushPick'||currentTool==='brushOnce'||currentTool==='brushMulti'),
   mkToolPin:currentTool==='pin',
   mkToolRect:currentTool==='rect',
   mkToolEllipse:currentTool==='ellipse',
   mkToolLasso:currentTool==='lasso',
  };
  Object.keys(map).forEach(id=>{
   const el=$(id);if(!el)return;
   el.classList.toggle('isArbiterActive',map[id]);
   el.classList.toggle('isArbiterBrush',id==='mkFormatBrush'&&map[id]);
  });

  // Format brush precise Word-style tooltip (button text/size stays FIXED):
  const fb=$('mkFormatBrush');
  if(fb){
   if(currentTool==='brushPick')fb.title='格式刷：请点击一段样板文字吸取字体格式（按 Esc 取消）';
   else if(currentTool==='brushOnce')fb.title='格式刷：点击目标文字刷上当前吸取的格式，刷一次后自动结束（双击按钮可连续刷）';
   else if(currentTool==='brushMulti')fb.title='格式刷（连续使用中）：连续点击多段文字刷格式 · 按 Esc 或再点一次格式刷结束';
   else fb.title='格式刷（跟 Word 一样）：\n• 单击：刷一次格式后自动结束\n• 双击：连续刷多段文字（按 Esc 或再点一次结束）\n只改字体样式（字体/字号/颜色/粗细/行距），不动文字位置，支持 Ctrl+Z 撤销。';
  }
 }

 function updateScopeHint(){
  const sc=$('scope');if(!sc)return;
  const m={
   brushPick:'格式刷 ①：请点击一段样板文字吸取它的字体样式（Esc 取消）',
   brushOnce:'格式刷：点击目标文字刷上相同样式（刷一次后自动退出）',
   brushMulti:'格式刷（连续）：连续点击文字刷格式（Esc 或再点格式刷结束）',
   addText:'新增文本：在页面上【单击左键】放置文本框并输入（Esc 取消）',
   hand:'小手模式：按住鼠标左键拖动页面位置',
  };
  if(m[currentTool]){sc.textContent=m[currentTool];sc.style.color=currentTool==='brushPick'?'#c2410c':'#096859'}
  else{
   sc.style.color='';
   if(typeof window.__setScopeShort==='function')window.__setScopeShort();
  }
 }

 // ---------- Font brush application (only font styles, NEVER position) ----------
 function applyBrushToModelNode(mNode){
  if(!brushSample||!mNode)return;
  const values={};
  FONT_PROPS.forEach(k=>{if(brushSample[k])values[k]=brushSample[k]});
  if(!brushSample['text-decoration']||brushSample['text-decoration']==='none')values['text-decoration']='none';
  editStyle(mNode,values,'arbiterBrush-'+idOf(mNode)+'-'+Date.now());
  if(typeof update==='function')update();
 }

 function copyBrushFromModelNode(mNode,repEl){
  const srcEl=repEl||replica.get(mNode)||mNode;
  brushSample=getComputedFonts(srcEl);
  brushSampleInfo=(brushSample['font-family']||'').split(',')[0].replace(/['"]/g,'')+' · '+(brushSample['font-size']||'');
  // Also sync lastUsedStyle in wb_format_tool for new text placement? We'll do it in our own addText placement below.
 }

 // ---------- Add-Text placement (only on click; discard if nothing typed) ----------
 let freshMap=new Map();
 function placeNewTextAt(mx,my){
  if(!model||!here)return;
  if(typeof finishText==='function')finishText(true);
  let repHere=null;
  try{repHere=replica.get(here)}catch(_){}
  if((!repHere||!repHere.isConnected)&&typeof previewPeers!=='undefined'&&previewPeers){
   try{repHere=previewPeers.get(here)}catch(_){}
  }
  if((!repHere||!repHere.isConnected)&&here===model.body&&preview&&preview.contentDocument){
   repHere=preview.contentDocument.body;
  }
  if(!repHere)return;
  const hr=repHere.getBoundingClientRect();
  const relX=Math.max(0,Math.min(0.92,(mx-hr.left)/(hr.width||1)));
  const relY=Math.max(0,Math.min(0.94,(my-hr.top)/(hr.height||1)));

  const PH='输入文字';
  const p=model.createElement('p');
  p.textContent=PH;p.style.cssText='position:relative;line-height:1.55;white-space:pre-wrap';
  // Inherit font family & color from brushSample if present, else page sample text or computed style:
  let fam='',col='';
  if(brushSample){fam=brushSample['font-family']||'';col=brushSample['color']||''}
  else{
   const cand=here.querySelector('p,li,span')||here.querySelector('h2,h3');
   if(cand){const st=cand.getAttribute('style')||'';fam=(st.match(/font-family\s*:\s*([^;]+)/i)||[])[1]||'';col=(st.match(/color\s*:\s*([^;]+)/i)||[])[1]||''}
   if(!col&&preview&&preview.contentWindow){
    try{
     const repCand=(cand&&replica.get(cand))||repHere;
     const cs=preview.contentWindow.getComputedStyle(repCand);
     if(cs&&cs.color)col=cs.color;
     if(!fam&&cs&&cs.fontFamily)fam=cs.fontFamily;
    }catch(_){}
   }
  }
  if(fam)p.style.setProperty('font-family',fam,'important');
  if(col)p.style.setProperty('color',col,'important');

  const histLen=past.length;
  addNode(p);
  editStyle(p,{position:'absolute',left:(relX*100).toFixed(1)+'%',top:(relY*100).toFixed(1)+'%',margin:'0',width:'auto','z-index':'30',fontSize:'24px'},'arbAddTxt-'+Date.now());

  freshMap.set(p,{
   ph:PH,
   rollback:()=>{
    try{const rn=replica.get(p);if(rn&&rn.parentNode)rn.parentNode.removeChild(rn)}catch(_){}
    try{if(p.parentNode)p.parentNode.removeChild(p)}catch(_){}
    if(past.length>histLen)past.length=histLen;
    if(selected===p){selected=null;inspect(null)}
    drawList();render(true);if(typeof update==='function')update();
   }
  });

  setTimeout(()=>{
   try{
    const rn=replica.get(p);
    if(rn&&typeof beginText==='function'){
     const r=rn.getBoundingClientRect();
     beginText(p,{clientX:r.left+10,clientY:r.top+r.height/2});
     setTimeout(()=>{
      try{
       const d=preview.contentDocument,ed=d&&d.querySelector('[data-studio-writing]');
       if(ed){ed.focus({preventScroll:true});const rg=d.createRange();rg.selectNodeContents(ed);const s=d.getSelection();if(s){s.removeAllRanges();s.addRange(rg)}}
      }catch(_){}
     },40);
    }
   }catch(_){}
  },60);
 }

 // Hook finishText once for our arbiter's fresh nodes (use window.__arbiterFreshHooked to avoid double-wrap):
 if(!window.__arbiterFreshHooked){
  window.__arbiterFreshHooked=true;
  const prevFin=finishText;
  finishText=function(accept){
   const w=(typeof writing!=='undefined')?writing:null;
   // Also consult legacy wb_format_tool's fresh rollback map if any exists:
   const legacyMap=window.__freshTextRollbacks;
   const entry=window.__arbiterFreshMapRef?window.__arbiterFreshMapRef.get(w?.el):null;
   const lEntry=w&&legacyMap?legacyMap.get(w.el):null;
   if((entry||lEntry)&&w){
    const txt=(w.editor.innerText||'').trim();
    const ph=entry?entry.ph:lEntry.placeholder;
    const keep=accept&&txt!==''&&txt!==ph;
    prevFin.call(this,accept);
    if(keep){if(entry)freshMap.delete(w.el);else lEntry.commit()}
    else{if(entry)entry.rollback();if(lEntry)lEntry.rollback();note('未输入文字，已自动取消文本框')}
    return;
   }
   return prevFin.apply(this,arguments);
  };
 }
 window.__arbiterFreshMapRef=freshMap;

 // ---------- Unified canvas event handling for arbiter-managed tools ----------
 function onArbiterPointerDown(e){
  if(!model)return;
  if(e.button!==0)return;
  if(arbiterGuard||psGuard)return;

  const inFloatingEditor=e.target&&e.target.closest&&(e.target.closest('#__wbMarkupEditor')||e.target.closest('#__fmtBrushCursorStyle'));
  if(inFloatingEditor)return;

  // Mode A: Format brush (brushPick / brushOnce / brushMulti) -> intercept click on text!
  if(currentTool==='brushPick'||currentTool==='brushOnce'||currentTool==='brushMulti'){
   e.preventDefault();e.stopImmediatePropagation();e.stopPropagation();
   const repEl=e.target&&e.target.closest?e.target.closest('[data-studio-el]'):null;
   const mNode=repEl?modelNodeFromEventTarget(repEl):null;
   if(!mNode||mNode===here){note('请点击一段文字或文本框');return}

   if(currentTool==='brushPick'){
    copyBrushFromModelNode(mNode,repEl);
    const nextMode=(window.__brushMultiWanted)?'brushMulti':'brushOnce';
    selectTool(nextMode,{silent:true});
    note('已吸取格式：'+brushSampleInfo+' · 请点击目标文字应用'+(nextMode==='brushMulti'?'（连续刷，Esc 结束）':'（刷完自动退出）'));
    return;
   }
   // brushOnce / brushMulti -> apply font styles to mNode
   applyBrushToModelNode(mNode);
   try{if(selected===mNode)inspect(mNode)}catch(_){}
   if(currentTool==='brushOnce'){
    // Word single-use: auto-release after 1 application and return to default cursor tool!
    selectTool('cursor',{silent:true});
    note('格式已刷好，格式刷已自动结束（双击格式刷可连续使用）');
   }else{
    note('已刷上格式 · 继续点击其它文字连续刷（Esc 结束）');
   }
   return;
  }

  // Mode B: AddText -> click on canvas places text box (unless clicking inside active editor)
  if(currentTool==='addText'){
   const ed=e.target&&e.target.closest?e.target.closest('[data-studio-writing]'):null;
   if(ed)return;
   e.preventDefault();e.stopImmediatePropagation();e.stopPropagation();
   placeNewTextAt(e.clientX,e.clientY);
   return;
  }
 }

 function bindArbiterCanvas(){
  const w=preview.contentWindow;if(!w||w.__arbiterBound)return;
  w.__arbiterBound=true;
  // Use window capture: registered LAST among window listeners, so to make sure arbiter beats earlier cursor/brush listeners
  // we ALSO put a capture listener on `w` and our arbiter handlers run AFTER fmt & ps? No: we want arbiter FIRST!
  // Solution: override ps & fmt handlers cleanly instead by disabling their tools whenever arbiter is not in their mode!
  // Since selectTool() ALWAYS resets psTool='off' and fmtState='off' for tools that don't belong to them,
  // ps's and fmt's handlers ALREADY see 'off' and return immediately! So only the ACTIVE module's handler is live at any time.
  // Therefore for brush & addText we handle them ourselves and must ensure psTool & fmtBrushState are OFF while in brush/addText!
  w.addEventListener('pointerdown',onArbiterPointerDown,true);
 }

 // Make selectTool also set psTool and fmtState OFF when in brush/addText modes so their handlers DON'T double-handle clicks!
 const origSelectToolInner=selectTool;
 selectTool=function(tool,opts){
  origSelectToolInner(tool,opts);
  if(tool==='brushPick'||tool==='brushOnce'||tool==='brushMulti'||tool==='addText'){
   if(window.__psToolsApi)try{window.__psToolsApi.setMode('off')}catch(_){}
   if(window.__fmtBrushApi)try{window.__fmtBrushApi.setState('off')}catch(_){}
  }
  ['mkBtnAddText','mkFormatBrush','mkToolPin','mkToolRect','mkToolEllipse','mkToolLasso'].forEach(id=>{
   const b=$(id);if(b&&b.dataset.arbiterOwned==='1')b.classList.remove('active');
  });
  cleanButtonStyles();applyButtonVisuals();
  applyArbiterCursor();
 };

 function applyArbiterCursor(){
  const doc=preview.contentDocument;if(!doc||!doc.documentElement)return;
  let st=doc.getElementById('__arbiterCursorStyle');
  if(!st){st=doc.createElement('style');st.id='__arbiterCursorStyle';const _m=doc.head||doc.documentElement;if(_m)_m.appendChild(st)}
  let css='';
  if(currentTool==='brushPick'||currentTool==='brushOnce'||currentTool==='brushMulti')css=BRUSH_CURSOR;
  else if(currentTool==='addText')css='text';
  const root=doc.documentElement;
  root.classList.remove('ps-arbiter-cursor');
  st.textContent='';
  if(css){
   st.textContent='html.ps-arbiter-cursor, html.ps-arbiter-cursor *{cursor:'+css+'!important}';
   root.classList.add('ps-arbiter-cursor');
   const scr=$('screen');if(scr)scr.style.cursor=css;
   const l=doc.getElementById('__wbMarkupLayer');
   if(l){l.style.pointerEvents='none';l.querySelectorAll('g[data-mark-id]').forEach(g=>g.style.pointerEvents='none')}
  }else{
   const scr=$('screen');if(scr)scr.style.cursor='';
  }
 }

 // ---------- Master styles for uniform button size + clear active highlight ----------
 function injectMasterStyles(){
  if($('__arbiterStyle'))return;
  const st=document.createElement('style');st.id='__arbiterStyle';
  st.textContent=[
   /* Uniform fixed sizing for all tools in markup bar — NO size jump on active/text change */
   '#markupBar button{height:26px!important;min-height:26px!important;max-height:26px!important;line-height:1!important;padding:0 9px!important;font-size:11.5px!important;font-weight:500!important;border-width:1px!important;border-style:solid!important;box-sizing:border-box!important}',
   '#markupBar button svg, #markupBar button span{pointer-events:none!important}',
   '#mkFormatBrush{width:80px!important;min-width:80px!important;max-width:80px!important;justify-content:center!important}',
   '#mkBtnAddText{width:86px!important;min-width:86px!important;max-width:86px!important;justify-content:center!important}',
   '#mkBtnAddText.isArbiterActive,#mkFormatBrush.isArbiterActive,#mkToolPin.isArbiterActive,#mkToolRect.isArbiterActive,#mkToolEllipse.isArbiterActive,#mkToolLasso.isArbiterActive{background:#ffeedd!important;color:#b84406!important;border:1.5px solid #eb9251!important;box-shadow:0 0 0 1px #eb9251!important;font-weight:700!important}',
   '#mkFormatBrush.isArbiterBrush{background:#e6f6ee!important;color:#065f46!important;border:1.5px solid #34a37c!important;box-shadow:0 0 0 1px #34a37c!important}',
   '#mkPsModeToggle.isArbiterActive{width:32px!important;padding:0!important;background:#fff1e6!important;color:#c2490b!important;border:1.5px solid #eb9251!important}',
   '#mkPsModeToggle.isArbiterHand{background:#e5f2ff!important;color:#1d4ed8!important;border-color:#3b82f6!important}',
   /* Non-active buttons uniform baseline size (no inline background/color overrides) */
   '#markupBar button:not(.isArbiterActive){box-shadow:none!important}',
   '#mkBtnAddText span,#mkFormatBrush span{white-space:nowrap!important}',
  ].join('\n');
  document.head.appendChild(st);
 }

 // ---------- Button wiring (Word-style format brush: single click vs double click) ----------
 function wireButtonsCleanly(){
  // Replace buttons with clean clones so ONLY our arbiter handlers are attached (zero legacy click handlers left!)
  const replaceClean=(id,newId,buildContent,onClick,onDblClick)=>{
   const old=$(id);if(!old||old.dataset.arbiterOwned==='1')return old;
   const clone=old.cloneNode(true);
   clone.id=newId||id;clone.dataset.arbiterOwned='1';
   if(buildContent)clone.innerHTML=buildContent;
   clone.className='mkToolBtn';clone.classList.remove('active');
   clone.onclick=e=>{e.preventDefault();e.stopPropagation();onClick&&onClick(e)};
   if(onDblClick){
    clone.ondblclick=e=>{e.preventDefault();e.stopPropagation();onDblClick(e)};
   }
   old.parentNode.replaceChild(clone,old);
   return clone;
  };

  const svgWrap=inner=>'<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" style="flex:none">'+inner+'</svg>';

  // Mouse/Hand toggle button: cycles cursor <-> hand only; selects exclusively
  replaceClean('mkPsModeToggle',null,null,
   ()=>{
    selectTool(currentTool==='hand'?'cursor':'hand');
   }
  );

  // Add Text button: toggles addText on, or back to cursor off
  replaceClean('mkBtnAddText',null,
   svgWrap('<path d="M6 4h8M10 4v16M6 20h8"/><path d="M16.5 12h5M19 9.5V14.5" stroke-width="1.6"/>')+'<span>新增文本</span>',
   ()=>{
    if(currentTool==='addText')selectTool('cursor');
    else selectTool('addText');
   }
  );

  // Format brush button:
  // - SINGLE click: if already in a brush mode -> exit brush back to cursor; else enter brush (if already selected text, grab its format immediately & go brushOnce!)
  // - DOUBLE click: enter continuous brush mode (brushMulti). We use a short 240ms click timer to distinguish single vs double click just like Word!
  let lastBrushClickTs=0,lastBrushDblTs=0;
  replaceClean('mkFormatBrush',null,
   svgWrap('<path d="M4 20c2.5 0 4-.8 4.5-2.5.4-1.3-.4-2.6-1.8-2.9-1.3-.3-2.7.4-3.2 1.7C3 17.3 3 18.5 4 20z"/><path d="M7.5 14.5L19 3l2 2L9.5 16.5"/><path d="M17 5l2 2"/>')+'<span>格式刷</span>',
   (ev)=>{
    const now=Date.now();
    if(now-lastBrushDblTs<350)return; // Ignore synthetic click immediately after native dblclick
    // If format brush was ALREADY active and this click comes quickly (or within 600ms of first click), treat as DOUBLE-CLICK -> continuous brush!
    if(now-lastBrushClickTs<650 && (currentTool==='brushPick'||currentTool==='brushOnce'||currentTool==='brushMulti')){
     lastBrushDblTs=now;lastBrushClickTs=0;
     handleBrushDoubleClick();
     return;
    }
    lastBrushClickTs=now;
    handleBrushSingleClick();
   },
   (ev)=>{
    lastBrushDblTs=Date.now();lastBrushClickTs=0;
    handleBrushDoubleClick();
   }
  );

  // Markup shape tools: pin / rect / ellipse / lasso -> single-select exclusive via selectTool
  const drawMap={mkToolPin:'pin',mkToolRect:'rect',mkToolEllipse:'ellipse',mkToolLasso:'lasso'};
  Object.keys(drawMap).forEach(id=>{
   const tool=drawMap[id];
   replaceClean(id,null,null,()=>{
    if(currentTool===tool)selectTool('cursor');
    else selectTool(tool);
   });
  });

  cleanButtonStyles();applyButtonVisuals();
 }

 function handleBrushSingleClick(){
  // If already in a brush mode -> release format brush back to cursor (Word: click active brush again or Esc stops)
  if(currentTool==='brushPick'||currentTool==='brushOnce'||currentTool==='brushMulti'){
   window.__brushMultiWanted=false;
   selectTool('cursor');
   return;
  }
  window.__brushMultiWanted=false;
  // Word behavior: if a text object is ALREADY selected on canvas, grab its format immediately and enter 'brushOnce'!
  if(selected&&selected!==here){
   // Get live computed font from replica (real rendered styles!)
   const rep=replica.get(selected)||selected;
   brushSample=getComputedFonts(rep);
   if(brushSample){
    brushSampleInfo=(brushSample['font-family']||'').split(',')[0].replace(/['"]/g,'')+' · '+(brushSample['font-size']||'');
    selectTool('brushOnce');
    note('已吸取当前选中文字格式：'+brushSampleInfo+' · 点击目标文字刷一次');
    return;
   }
  }
  // Otherwise go to 'brushPick' (user clicks a sample text to pick format first)
  selectTool('brushPick');
 }

 function handleBrushDoubleClick(){
  window.__brushMultiWanted=true;
  // If already have brushSample from previous use, go straight to brushMulti; else enter brushPick -> auto flows into brushMulti after picking
  if(brushSample){
   selectTool('brushMulti');
   note('连续格式刷已开启：点击任意文字刷上上次格式 · 按 Esc 或再点格式刷结束');
  }else if(selected&&selected!==here){
   const rep=replica.get(selected)||selected;
   brushSample=getComputedFonts(rep);
   selectTool('brushMulti');
   note('已吸取选中文字格式并开启连续刷 · 连续点击目标文字（Esc 结束）');
  }else{
   selectTool('brushPick');
   note('连续格式刷：请先点击一段样板文字吸取格式，之后会进入连续刷（Esc 结束）');
  }
 }

 // Keyboard Esc exits brush/addText back to default cursor (and yields when typing text so Esc first cancels text edit)
 window.addEventListener('keydown',e=>{
  if(e.key!=='Escape')return;
  if(currentTool==='brushPick'||currentTool==='brushOnce'||currentTool==='brushMulti'||currentTool==='addText'){
   if(typeof writing!=='undefined'&&writing){return} // Let finishText cancel text edit first; next Esc exits tool
   e.preventDefault();e.stopImmediatePropagation();
   window.__brushMultiWanted=false;
   selectTool('cursor',{silent:true});
   note('已退出工具，回到鼠标模式');
  }
 },true);

 // Maintain invariants via periodic self-check (corrects any stray .active class added by legacy intervals so ONLY one button is active!)
 function enforceSingleActiveInvariant(){
  injectMasterStyles();
  wireButtonsCleanly();
  bindArbiterCanvas();
  const idToTool={mkPsModeToggle:['cursor','hand'],mkBtnAddText:['addText'],mkFormatBrush:['brushPick','brushOnce','brushMulti'],mkToolPin:['pin'],mkToolRect:['rect'],mkToolEllipse:['ellipse'],mkToolLasso:['lasso']};
  Object.keys(idToTool).forEach(id=>{
   const b=$(id);if(!b)return;
   if(b.dataset.arbiterOwned!=='1'){wireButtonsCleanly();return}
   b.classList.remove('active');
   const wantActive=idToTool[id].includes(currentTool);
   b.classList.toggle('isArbiterActive',wantActive);
  });
  const fb=$('mkFormatBrush');if(fb){const sp=fb.querySelector('span');if(sp)sp.textContent='格式刷'}
  const ba=$('mkBtnAddText');if(ba){const sp=ba.querySelector('span');if(sp)sp.textContent='新增文本'}
  if(window.__fmtBrushApi && window.__fmtBrushApi.getState()!=='off'){
   try{window.__fmtBrushApi.setState('off')}catch(_){}
   cleanButtonStyles();applyButtonVisuals();
  }
  const doc=preview.contentDocument;
  if(currentTool==='brushPick'||currentTool==='brushOnce'||currentTool==='brushMulti'||currentTool==='addText'){
   if(doc&&doc.documentElement&&!doc.documentElement.classList.contains('ps-arbiter-cursor'))applyArbiterCursor();
  }
 }

 injectMasterStyles();
 // Start with default cursor mode selected cleanly and bind canvas immediately if already loaded:
 setTimeout(()=>{bindArbiterCanvas();wireButtonsCleanly();selectTool('cursor',{silent:true});},30);
 setInterval(enforceSingleActiveInvariant,160);

 preview.addEventListener('load',()=>{setTimeout(()=>{bindArbiterCanvas();wireButtonsCleanly()},40)});

 window.__arbiterEsc=function(){window.__brushMultiWanted=false;if(typeof writing!=='undefined'&&writing)return;selectTool('cursor',{silent:true});note('已退出工具，回到鼠标模式')};
 window.__arbiterApi={
  getTool:()=>currentTool,
  selectTool:(t)=>selectTool(t,{silent:true}),
  activeButtonIds:()=>{
   const list=[];
   ['mkPsModeToggle','mkBtnAddText','mkFormatBrush','mkToolPin','mkToolRect','mkToolEllipse','mkToolLasso'].forEach(id=>{
    const b=$(id);if(b&&(b.classList.contains('isArbiterActive')||b.classList.contains('active')))list.push(id);
   });
   return list;
  },
 };
})();
