/* ===================== PS 式设计：指针/小手切换 + 虚线框选批量删批注（默认鼠标模式） ===================== */
(()=>{
 let psTool='cursor'; // Default to cursor mode on open
 let selectedIds=new Set();
 let panState=null,selBoxState=null,marqueePending=null,panOff={x:0,y:0};
 let spaceKeyHeld=false,isGrabbingNow=false;

 const CURSOR_PNG='url("data:image/svg+xml;utf8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2228%22%20height%3D%2228%22%20viewBox%3D%220%200%2028%2028%22%3E%3Cpath%20d%3D%22M3%202l8%2020%203-8%208-3z%22%20fill%3D%22%230d8a72%22%20stroke%3D%22%23ffffff%22%20stroke-width%3D%222%22%20stroke-linejoin%3D%22round%22%2F%3E%3Ccircle%20cx%3D%2218%22%20cy%3D%2219%22%20r%3D%226%22%20fill%3D%22none%22%20stroke%3D%22%23ef4444%22%20stroke-width%3D%222.2%22%2F%3E%3Cline%20x1%3D%2218%22%20y1%3D%2211%22%20x2%3D%2218%22%20y2%3D%2215%22%20stroke%3D%22%23ef4444%22%20stroke-width%3D%222%22%2F%3E%3Cline%20x1%3D%2218%22%20y1%3D%2223%22%20x2%3D%2218%22%20y2%3D%2227%22%20stroke%3D%22%23ef4444%22%20stroke-width%3D%222%22%2F%3E%3Cline%20x1%3D%2210%22%20y1%3D%2219%22%20x2%3D%2214%22%20y2%3D%2219%22%20stroke%3D%22%23ef4444%22%20stroke-width%3D%222%22%2F%3E%3Cline%20x1%3D%2222%22%20y1%3D%2219%22%20x2%3D%2226%22%20y2%3D%2219%22%20stroke%3D%22%23ef4444%22%20stroke-width%3D%222%22%2F%3E%3C%2Fsvg%3E") 5 3, crosshair';
 const HAND_PNG='grab';
 const GRAB_PNG='grabbing';

 const CROSSHAIR_CURSOR="url(\"data:image/svg+xml;utf8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2232%22%20height%3D%2232%22%20viewBox%3D%220%200%2032%2032%22%3E%3Cpath%20d%3D%22M16%203%20V29%20M3%2016%20H29%22%20stroke%3D%22%23ffffff%22%20stroke-width%3D%224.2%22%20stroke-linecap%3D%22square%22%2F%3E%3Cpath%20d%3D%22M16%203%20V29%20M3%2016%20H29%22%20stroke%3D%22%23111827%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22square%22%2F%3E%3Ccircle%20cx%3D%2216%22%20cy%3D%2216%22%20r%3D%224.5%22%20fill%3D%22none%22%20stroke%3D%22%23ffffff%22%20stroke-width%3D%223.5%22%2F%3E%3Ccircle%20cx%3D%2216%22%20cy%3D%2216%22%20r%3D%224.5%22%20fill%3D%22none%22%20stroke%3D%22%23111827%22%20stroke-width%3D%221.4%22%2F%3E%3C%2Fsvg%3E\") 16 16, crosshair";
 const TOOL_CURSORS={PIN:"url(\"data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIzMiIgaGVpZ2h0PSIzMiIgdmlld0JveD0iMCAwIDMyIDMyIj48cGF0aCBkPSJNMTYgMzAuNCBDMTMuNiAyNy4xIDcuNSAxOS41IDcuNSAxMi42IEE4LjUgOC41IDAgMSAxIDI0LjUgMTIuNiBDMjQuNSAxOS41IDE4LjQgMjcuMSAxNiAzMC40IFoiIGZpbGw9IiNkYzI2MjYiIHN0cm9rZT0iI2ZmZmZmZiIgc3Ryb2tlLXdpZHRoPSIzLjQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiLz48cGF0aCBkPSJNMTYgMzAuNCBDMTMuNiAyNy4xIDcuNSAxOS41IDcuNSAxMi42IEE4LjUgOC41IDAgMSAxIDI0LjUgMTIuNiBDMjQuNSAxOS41IDE4LjQgMjcuMSAxNiAzMC40IFoiIGZpbGw9IiNkYzI2MjYiIHN0cm9rZT0iIzk5MWIxYiIgc3Ryb2tlLXdpZHRoPSIxLjMiIHN0cm9rZS1saW5lam9pbj0icm91bmQiLz48cGF0aCBkPSJNMTEgOC41IEE1LjYgNS42IDAgMCAxIDE3IDYuMiIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjZmNhNWE1IiBzdHJva2Utd2lkdGg9IjIuMiIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIi8+PGNpcmNsZSBjeD0iMTYiIGN5PSIxMi42IiByPSIzLjYiIGZpbGw9IiNmZmZmZmYiLz48L3N2Zz4=\") 16 30, default",RECT:"url(\"data:image/svg+xml;utf8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2232%22%20height%3D%2232%22%20viewBox%3D%220%200%2032%2032%22%3E%3Crect%20x%3D%224%22%20y%3D%224%22%20width%3D%2224%22%20height%3D%2224%22%20rx%3D%224%22%20fill%3D%22rgba(255%2C255%2C255%2C0.7)%22%20stroke%3D%22%23ffffff%22%20stroke-width%3D%224.5%22%20stroke-dasharray%3D%226%203%22%2F%3E%3Crect%20x%3D%224%22%20y%3D%224%22%20width%3D%2224%22%20height%3D%2224%22%20rx%3D%224%22%20fill%3D%22none%22%20stroke%3D%22%23f97316%22%20stroke-width%3D%222.2%22%20stroke-dasharray%3D%226%203%22%2F%3E%3Crect%20x%3D%222.5%22%20y%3D%222.5%22%20width%3D%225%22%20height%3D%225%22%20rx%3D%221%22%20fill%3D%22%23f97316%22%20stroke%3D%22%23fff%22%20stroke-width%3D%221%22%2F%3E%3C%2Fsvg%3E\") 4 4, crosshair",ELLIPSE:"url(\"data:image/svg+xml;utf8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2232%22%20height%3D%2232%22%20viewBox%3D%220%200%2032%2032%22%3E%3Cellipse%20cx%3D%2216%22%20cy%3D%2216%22%20rx%3D%2213%22%20ry%3D%229.5%22%20fill%3D%22rgba(255%2C255%2C255%2C0.6)%22%20stroke%3D%22%23ffffff%22%20stroke-width%3D%224.5%22%20stroke-dasharray%3D%225%203%22%2F%3E%3Cellipse%20cx%3D%2216%22%20cy%3D%2216%22%20rx%3D%2213%22%20ry%3D%229.5%22%20fill%3D%22none%22%20stroke%3D%22%23ec4899%22%20stroke-width%3D%222.2%22%20stroke-dasharray%3D%225%203%22%2F%3E%3C%2Fsvg%3E\") 16 16, crosshair",LASSO:"url(\"data:image/svg+xml;utf8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2232%22%20height%3D%2232%22%20viewBox%3D%220%200%2032%2032%22%3E%3Cellipse%20cx%3D%2214%22%20cy%3D%2212%22%20rx%3D%2210%22%20ry%3D%227.2%22%20transform%3D%22rotate(-18%2014%2012)%22%20fill%3D%22rgba(139%2C92%2C246%2C0.10)%22%20stroke%3D%22%23ffffff%22%20stroke-width%3D%224.5%22%2F%3E%3Cellipse%20cx%3D%2214%22%20cy%3D%2212%22%20rx%3D%2210%22%20ry%3D%227.2%22%20transform%3D%22rotate(-18%2014%2012)%22%20fill%3D%22none%22%20stroke%3D%22%238b5cf6%22%20stroke-width%3D%222.2%22%2F%3E%3Cpath%20d%3D%22M11%2019%20Q15%2024%2023%2028%22%20fill%3D%22none%22%20stroke%3D%22%23ffffff%22%20stroke-width%3D%225%22%20stroke-linecap%3D%22round%22%2F%3E%3Cpath%20d%3D%22M11%2019%20Q15%2024%2023%2028%22%20fill%3D%22none%22%20stroke%3D%22%238b5cf6%22%20stroke-width%3D%222.6%22%20stroke-linecap%3D%22round%22%2F%3E%3C%2Fsvg%3E\") 11 19, crosshair"};
 const PEN_CURSOR="url(\"data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIzMiIgaGVpZ2h0PSIzMiIgdmlld0JveD0iMCAwIDMyIDMyIj48ZyBmaWxsPSIjZmZmZmZmIiBzdHJva2U9IiNmZmZmZmYiIHN0cm9rZS13aWR0aD0iMi4yIiBzdHJva2UtbGluZWpvaW49InJvdW5kIj48cGF0aCBkPSJNMTAuNDMgNi44MiBMMjAuODIgMTcuOTIgUTIwLjI5IDIwLjI5IDE3LjkyIDIwLjgyIEw2LjgyIDEwLjQzIFoiLz48cGF0aCBkPSJNMi40IDIuNCBMOS4xNSA1LjgzIEw1LjgzIDkuMTUgWiIvPjwvZz48cGF0aCBkPSJNMTAuNDMgNi44MiBMMjAuODIgMTcuOTIgUTIwLjI5IDIwLjI5IDE3LjkyIDIwLjgyIEw2LjgyIDEwLjQzIFoiIGZpbGw9IiMxZTI5M2IiIHN0cm9rZT0iIzBmMTcyYSIgc3Ryb2tlLXdpZHRoPSIwLjg1IiBzdHJva2UtbGluZWpvaW49InJvdW5kIi8+PHBhdGggZD0iTTEwLjIxIDkuMDEgTDE4Ljk4IDE4LjA2IiBzdHJva2U9IiM2NDc0OGIiIHN0cm9rZS13aWR0aD0iMC44IiBzdHJva2UtbGluZWNhcD0icm91bmQiLz48cGF0aCBkPSJNOS4xNSA1LjU1IEwxMC40MyA2LjgyIEw2LjgyIDEwLjQzIEw1LjU1IDkuMTUgWiIgZmlsbD0iI2Y1OWUwYiIgc3Ryb2tlPSIjOTI0MDBlIiBzdHJva2Utd2lkdGg9IjAuNSIgc3Ryb2tlLWxpbmVqb2luPSJyb3VuZCIvPjxwYXRoIGQ9Ik0yLjQgMi40IEw5LjE1IDUuODMgTDUuODMgOS4xNSBaIiBmaWxsPSIjZmRlNjhhIiBzdHJva2U9IiM5MjQwMGUiIHN0cm9rZS13aWR0aD0iMC42NSIgc3Ryb2tlLWxpbmVqb2luPSJyb3VuZCIvPjxwYXRoIGQ9Ik0yLjQgMi40IEw1LjgzIDkuMTUiIHN0cm9rZT0iI2Y1OWUwYiIgc3Ryb2tlLXdpZHRoPSIwLjU1Ii8+PHBhdGggZD0iTTIuNjk5OTk5OTk5OTk5OTk5NyAyLjY5OTk5OTk5OTk5OTk5OTcgTDUuNjUgNS42NSIgc3Ryb2tlPSIjOTI0MDBlIiBzdHJva2Utd2lkdGg9IjAuNDUiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIvPjxjaXJjbGUgY3g9IjYuMDEiIGN5PSI2LjAxIiByPSIwLjUiIGZpbGw9IiM5MjQwMGUiLz48L3N2Zz4=\") 2.4 2.4, default";
 const ARROW_ICON='<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 3.5l6.2 16.2 2.3-6.8 6.6-2.5z"/></svg>';
 const HAND_ICON='<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M8.5 11V6a1.4 1.4 0 0 1 2.8 0v4.5m0-3.8a1.4 1.4 0 0 1 2.8 0v4.2m0-3a1.4 1.4 0 0 1 2.8 0v4m0-1.6a1.35 1.35 0 0 1 2.7 0v3.5c0 4-2.4 6.6-6.2 6.6-2.6 0-4-1.2-5.5-3.2l-2.4-3.2a1.4 1.4 0 0 1 2.2-1.7l1.4 1.6"/></svg>';

 if(window.__setMarkupTool){
  const origSet=window.__setMarkupTool;
  window.__setMarkupTool=function(mode){
   if(mode&&mode!=='off'){psTool='off';isGrabbingNow=false;}
   const r=origSet.apply(this,arguments);
   setTimeout(()=>{syncToolbarButtons();applyCanvasCursor();renderSelectionOverlays()},10);
   syncToolbarButtons();applyCanvasCursor();
   return r;
  };
 }

 function setPsTool(mode){
  closeMarkupFloating();
  if(psTool===mode&&mode!=='cursor')mode='off';
  psTool=mode;isGrabbingNow=false;
  if(mode==='cursor'||mode==='hand'){
   const curM=window.__getMarkupTool?window.__getMarkupTool():'off';
   if(curM!=='off'&&window.__setMarkupTool)window.__setMarkupTool('off');
  }else{
   selectedIds.clear();panState=null;selBoxState=null;
  }
  updateBatchBar();updatePanVisual();syncToolbarButtons();applyCanvasCursor();renderSelectionOverlays();
  if(mode==='hand')note('小手模式：按住左键拖动页面移动位置 · 点箭头图标或按 V 切回鼠标');
  else if(mode==='cursor')note('鼠标模式：单击批注选中（'+(window.__cwPlatform==='macos'?'⌘':'Ctrl')+' 多选 / 拉虚线框多选），按 Delete 或点按钮删除');
  else if(typeof window.__setScopeShort==='function')window.__setScopeShort();
 }

 function closeMarkupFloating(){const ed=document.getElementById('__wbMarkupEditor');if(ed)ed.remove()}

 function syncToolbarButtons(){
  const b=$('mkPsModeToggle');
  if(b){
   const isHand=psTool==='hand';
   b.innerHTML=isHand?HAND_ICON:ARROW_ICON;
   b.title=isHand?'当前：小手模式（按住拖动页面位置）· 点击切回鼠标指针 · 快捷键 H / V':
           (psTool==='cursor'?'当前：鼠标模式（可选中/拖动页面元素；点批注选中，Ctrl+拖动框选批注，Delete 删除批注）· 点击切到小手 · 快捷键 V / H':'当前：普通编辑（双击文字改字）· 点击切回鼠标模式');
   b.classList.toggle('active',psTool==='cursor');
   b.classList.toggle('psHandActive',isHand);
  }
  const curM=window.__getMarkupTool?window.__getMarkupTool():'off';
  const map={pin:'mkToolPin',rect:'mkToolRect',ellipse:'mkToolEllipse',lasso:'mkToolLasso',directText:'mkToolDirectText'};
  Object.keys(map).forEach(k=>{const b2=$(map[k]);if(b2)b2.classList.toggle('active',curM===k)});
 }

 function currentToolCursorCss(){
  // Authoritative single source of truth: arbiter's currentTool (fallback to psTool + markup tool if arbiter absent)
  const at=window.__arbiterApi&&window.__arbiterApi.getTool?window.__arbiterApi.getTool():null;
  if(at){
   if(at==='cursor')return CURSOR_PNG;
   if(at==='hand')return isGrabbingNow?GRAB_PNG:HAND_PNG;
   if(at==='pin')return TOOL_CURSORS.PIN;
   if(at==='rect'||at==='ellipse')return CROSSHAIR_CURSOR;
   if(at==='lasso')return PEN_CURSOR;
   if(at==='addText')return 'text';
   if(at==='brushPick'||at==='brushOnce'||at==='brushMulti')return ''; // brush cursor handled by arbiter
   return '';
  }
  if(psTool==='cursor')return CURSOR_PNG;
  if(psTool==='hand')return isGrabbingNow?GRAB_PNG:HAND_PNG;
  const m=window.__getMarkupTool?window.__getMarkupTool():'off';
  if(m==='pin')return TOOL_CURSORS.PIN;
  if(m==='rect'||m==='ellipse')return CROSSHAIR_CURSOR;
  if(m==='lasso')return PEN_CURSOR;
  if(m==='directText')return 'text';
  return '';
 }

 function applyCanvasCursor(){
  const doc=preview.contentDocument;if(!doc)return;
  injectCursorStyles(doc);
  const root=doc.documentElement;if(!root)return;
  const css=currentToolCursorCss();
  root.style.setProperty('--ps-cursor-val',css||'auto');
  root.classList.toggle('ps-active-tool-cursor',!!css);
  const scr=$('screen');
  if(scr)scr.style.cursor=css||'auto';
  const m=window.__getMarkupTool?window.__getMarkupTool():'off';
  ensureOverlayInteractive(psTool!=='off'||(m!=='off'&&m!=='directText'));
 }

 function injectCursorStyles(doc){
  if(!doc||(!doc.head&&!doc.documentElement))return;
  let st=doc.getElementById('__psPngCursorStyle');
  if(!st){
   st=doc.createElement('style');st.id='__psPngCursorStyle';
   st.textContent=[
    'html.ps-active-tool-cursor, html.ps-active-tool-cursor *, html.ps-active-tool-cursor svg, html.ps-active-tool-cursor g, html.ps-active-tool-cursor rect, html.ps-active-tool-cursor circle, html.ps-active-tool-cursor ellipse, html.ps-active-tool-cursor path, html.ps-active-tool-cursor p, html.ps-active-tool-cursor h1, html.ps-active-tool-cursor h2, html.ps-active-tool-cursor div, html.ps-active-tool-cursor section, html.ps-active-tool-cursor span{cursor:var(--ps-cursor-val)!important}',
    'html.ps-active-tool-cursor #__wbMarkupLayer g[data-mark-id]{transition:opacity .1s}',
   ].join('\n');
   (doc.head||doc.documentElement).appendChild(st);
  }
 }

 function ensureOverlayInteractive(allow){
  try{
   const doc=preview.contentDocument;if(!doc)return;
   const layer=doc.getElementById('__wbMarkupLayer');
   if(!layer)return;
   if(psTool==='cursor'){
    // In cursor mode: overlay background passes clicks through to page elements (select & drag!), badges receive clicks for selecting marks.
    layer.style.pointerEvents='none';
    layer.querySelectorAll('g[data-mark-id]').forEach(g=>{g.style.pointerEvents='all'});
   }else if(allow){
    layer.style.pointerEvents='auto';
   }else{
    layer.style.pointerEvents='none';
   }
  }catch(_){}
 }

 // Persistent cursor enforcement across iframe srcdoc reloads (opening a new file wipes document styles!)
 (function persistentCursorEnforcer(){
  let lastDoc=null,lastModelRef=null,lastTickApply=0;
  setInterval(()=>{
   try{
    if(model&&model!==lastModelRef){
     lastModelRef=model;
     const curM=window.__getMarkupTool?window.__getMarkupTool():'off';
     if(curM==='off'){psTool='cursor';isGrabbingNow=false;panOff={x:0,y:0};updatePanVisual();syncToolbarButtons()}
    }else if(!model){lastModelRef=null}
    const doc=preview.contentDocument;
    if(doc&&doc.documentElement){
     if(doc!==lastDoc){lastDoc=doc;bindPsEvents();injectCursorStyles(doc)}
     const now=Date.now();
     if(now-lastTickApply>250){lastTickApply=now;applyCanvasCursor()}
    }
   }catch(_){}
  },100);
  preview.addEventListener('load',()=>{setTimeout(()=>{bindPsEvents();applyCanvasCursor()},20)});
 })();

 function getCleanBaseTransform(){
  const scr=$('screen');if(!scr)return 'scale(1)';
  return (scr.style.transform||'scale(1)').replace(/translate\([^)]*\)\s*/g,'').replace(/translate3d\([^)]*\)\s*/g,'').trim()||'scale(1)';
 }
 function updatePanVisual(){
  const scr=$('screen');if(!scr)return;
  scr.style.transform='translate('+Math.round(panOff.x)+'px,'+Math.round(panOff.y)+'px) '+getCleanBaseTransform();
 }
 (function watchScreenTransform(){
  const scr=$('screen');if(!scr)return;
  new MutationObserver(()=>{
   if(!(scr.style.transform||'').includes('translate(')&&(panOff.x!==0||panOff.y!==0))updatePanVisual();
  }).observe(scr,{attributes:true,attributeFilter:['style']});
 })();
 document.addEventListener('click',e=>{if(e.target&&e.target.closest&&e.target.closest('#fit')){panOff={x:0,y:0};setTimeout(updatePanVisual,30)}},false);
 const sizeSel=$('size');if(sizeSel)sizeSel.addEventListener('change',()=>{panOff={x:0,y:0};updatePanVisual()});

 function getPageMarks(){
  if(!window.__markupApi||!model)return [];
  const uid=here?here.getAttribute('data-wb-uid'):'';
  return window.__markupApi.getNotes().filter(m=>m.pageUid===uid);
 }
 function markClientRect(m){
  let rep=null;
  try{rep=replica.get(here)}catch(_){}
  if((!rep||!rep.isConnected)&&typeof previewPeers!=='undefined'&&previewPeers){try{rep=previewPeers.get(here)}catch(_){}}
  if((!rep||!rep.isConnected)&&here===model.body&&preview&&preview.contentDocument)rep=preview.contentDocument.body;
  if(!rep||!rep.isConnected)return null;
  const hr=rep.getBoundingClientRect(),r=m.rel||{x:0,y:0,w:0,h:0};
  const x=hr.left+r.x*hr.width,y=hr.top+r.y*hr.height,w=(r.w||0)*hr.width,h=(r.h||0)*hr.height;
  return {x:Math.min(x,x+w),y:Math.min(y,y+h),w:Math.abs(w),h:Math.abs(h),cx:x+w/2,cy:y+h/2};
 }
 function findMarkAtPoint(mx,my,tol){
  const t=tol||16;let hits=[];
  for(const m of getPageMarks()){
   const r=markClientRect(m);if(!r)continue;
   const inside=m.kind==='pin'?Math.hypot(mx-r.cx,my-r.cy)<=22:(mx>=r.x-t&&mx<=r.x+r.w+t&&my>=r.y-t&&my<=r.y+r.h+t);
   if(inside)hits.push({m,area:Math.max(100,(r.w||20)*(r.h||20))});
  }
  hits.sort((a,b)=>a.area-b.area);
  return hits.length?hits[0].m:null;
 }
 function rectsOverlap(a,b){return !(a.x+a.w<b.x||b.x+b.w<a.x||a.y+a.h<b.y||b.y+b.h<a.y)}

 function getTopSelSvg(){
  let svg=document.getElementById('__psTopSelSvg');
  if(!svg){
   svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
   svg.setAttribute('id','__psTopSelSvg');
   Object.assign(svg.style,{position:'fixed',left:'0',top:'0',width:'100vw',height:'100vh',zIndex:'2147483600',pointerEvents:'none',overflow:'visible',margin:'0'});
   document.body.appendChild(svg);
  }
  return svg;
 }
 function mirrorToScreen(x,y){
  const scr=$('screen');if(!scr)return {x,y};
  const r=scr.getBoundingClientRect();
  const doc=preview.contentDocument;
  const cw=doc&&doc.documentElement?(doc.documentElement.clientWidth||r.width):r.width;
  const ch=doc&&doc.documentElement?(doc.documentElement.clientHeight||r.height):r.height;
  const sx=r.width/cw||1, sy=r.height/ch||1;
  return {x:r.left+x*sx, y:r.top+y*sy};
 }
 function renderSelectionOverlays(){
  const topSvg=getTopSelSvg();
  while(topSvg.firstChild)topSvg.removeChild(topSvg.firstChild);
  // Also clean legacy in-iframe selection shapes if any remain
  try{const old=preview.contentDocument&&preview.contentDocument.querySelectorAll('[data-ps-selection]');if(old)old.forEach(n=>n.remove())}catch(_){}
  const ns='http://www.w3.org/2000/svg';

  for(const m of getPageMarks()){
   if(!selectedIds.has(m.id))continue;
   const r=markClientRect(m);if(!r)continue;
   const tl=mirrorToScreen(r.x,r.y), br=mirrorToScreen(r.x+r.w, r.y+r.h);
   const bx=Math.min(tl.x,br.x), by=Math.min(tl.y,br.y), bw=Math.abs(br.x-tl.x), bh=Math.abs(br.y-tl.y);
   if(m.kind==='pin'){
    const c=docEl(ns,'circle');
    const cpt=mirrorToScreen(r.cx,r.cy);
    c.setAttribute('cx',cpt.x);c.setAttribute('cy',cpt.y);c.setAttribute('r',19);
    c.setAttribute('fill','rgba(37,99,235,0.20)');c.setAttribute('stroke','#2563eb');c.setAttribute('stroke-width','2.5');
    topSvg.appendChild(c);
   }else{
    const rect=docEl(ns,'rect');
    rect.setAttribute('x',bx-4);rect.setAttribute('y',by-4);rect.setAttribute('width',Math.max(4,bw+8));rect.setAttribute('height',Math.max(4,bh+8));
    rect.setAttribute('rx',5);rect.setAttribute('fill','rgba(37,99,235,0.12)');rect.setAttribute('stroke','#2563eb');rect.setAttribute('stroke-width','2');
    topSvg.appendChild(rect);
   }
  }

  if(selBoxState){
   const r=selBoxState;
   const tl=mirrorToScreen(Math.min(r.x0,r.x1),Math.min(r.y0,r.y1));
   const br=mirrorToScreen(Math.max(r.x0,r.x1),Math.max(r.y0,r.y1));
   const rect=docEl(ns,'rect');
   rect.setAttribute('id','__psMarqueeRect');
   rect.setAttribute('x',tl.x);rect.setAttribute('y',tl.y);
   rect.setAttribute('width',Math.max(1,br.x-tl.x));rect.setAttribute('height',Math.max(1,br.y-tl.y));
   rect.setAttribute('fill','rgba(37,99,235,0.12)');rect.setAttribute('stroke','#1d4ed8');
   rect.setAttribute('stroke-width','1.8');rect.setAttribute('stroke-dasharray','6 4');
   topSvg.appendChild(rect);
  }
 }
 function docEl(ns,tag){return document.createElementNS(ns,tag)}

 function updateBatchBar(){
  let bar=$('psBatchBar');
  if(selectedIds.size===0){if(bar)bar.remove();return}
  if(!bar){
   bar=document.createElement('div');bar.id='psBatchBar';
   bar.style.cssText='position:fixed;z-index:999998;left:50%;top:64px;transform:translateX(-50%);background:#1d4ed8;color:#fff;padding:8px 14px;border-radius:10px;box-shadow:0 8px 26px rgba(29,78,216,.35);display:flex;align-items:center;gap:8px;font:13px "Microsoft YaHei",sans-serif;flex-wrap:wrap;max-width:90vw';
   const cnt=document.createElement('span');cnt.className='psCount';cnt.style.fontWeight='600';

   const bEdit=document.createElement('button');bEdit.type='button';bEdit.textContent='修改批注';
   bEdit.style.cssText='background:#ffffff;color:#1d4ed8;border:0;border-radius:6px;padding:6px 11px;font-weight:600;cursor:pointer;font-size:12px';
   bEdit.onclick=()=>editFirstSelectedNote();

   const bDel=document.createElement('button');bDel.type='button';bDel.textContent='删除选中批注 (Delete)';
   bDel.id='psBtnBatchDelete';
   bDel.style.cssText='background:#ef4444;color:#fff;border:0;border-radius:6px;padding:6px 12px;font-weight:600;cursor:pointer;font-size:12px';
   bDel.onclick=()=>deleteSelectedMarks();

   const bCancel=document.createElement('button');bCancel.type='button';bCancel.textContent='取消选择 (Esc)';
   bCancel.style.cssText='background:#ffffff25;color:#fff;border:0;border-radius:6px;padding:6px 10px;cursor:pointer;font-size:12px';
   bCancel.onclick=()=>{selectedIds.clear();updateBatchBar();refreshMarksCleanAndRender()};

   bar.append(cnt,bEdit,bDel,bCancel);document.body.appendChild(bar);
  }
  bar.querySelector('.psCount').textContent='已选中 '+selectedIds.size+' 个批注';
 }

 // Edit the first selected annotation in a clean prompt dialog
 function editFirstSelectedNote(){
  const ids=Array.from(selectedIds);
  if(!ids.length)return;
  const id=ids[0];
  const live=window.__markupApi.getNotes();
  const target=live.find(x=>x.id===id);
  if(!target)return;

  closePageMenuSafe();
  $('heading').textContent=ids.length>1?('编辑选中批注（共 '+ids.length+' 条，当前编辑第 1 条）'):'编辑选中的批注';
  $('warning').textContent='';dialog.className='';
  const box=$('content');box.replaceChildren();
  const ta=element('textarea');ta.value=target.text||'';ta.style.cssText='width:100%;min-height:110px;margin-top:12px;font-size:14px;line-height:1.6';
  box.appendChild(ta);box.appendChild(element('p','修改后会立即生效。如已导出给 AI，请重新点击「导出给AI」。','sub')).style.marginTop='8px';
  const bSave=button('保存修改',()=>{
   const v=ta.value.trim();
   if(!v){$('warning').textContent='批注内容不能为空';return}
   target.text=v;target.ts=Date.now();target.done=false;
   dialog.close('ok');
   refreshMarksCleanAndRender();
   note('批注内容已更新');
  },'main');
  $('actions').replaceChildren(button('取消',()=>dialog.close('cancel')),bSave);
  if(!dialog.open)dialog.showModal();
  setTimeout(()=>{ta.focus();ta.select()},30);
 }
 function closePageMenuSafe(){try{if(typeof closePageMenu==='function')closePageMenu()}catch(_){}}

 function deleteMarksByIds(ids){
  if(!ids||!ids.length)return;
  const set=new Set(ids),live=window.__markupApi?window.__markupApi.getNotes():[];
  const before=JSON.parse(JSON.stringify(live)),after=before.filter(m=>!set.has(m.id));
  if(before.length===after.length)return;
  try{
   if(typeof past!=='undefined'&&typeof verNow!=='undefined'){
    const vB=verNow,vA=++verSeq;verNow=vA;changed=verNow;
    past.push({kind:'mark',label:'删除批注',before:JSON.stringify(before),after:JSON.stringify(after),vBefore:vB,vAfter:vA});
    if(past.length>150)past.shift();future=[];
   }
  }catch(e){}
  for(let i=live.length-1;i>=0;i--){if(set.has(live[i].id))live.splice(i,1)}
  selectedIds.clear();updateBatchBar();refreshMarksCleanAndRender();
  if(typeof update==='function')update();
  note('已删除 '+ids.length+' 个批注标记 · Ctrl+Z 可一次撤回');
 }
 function deleteSelectedMarks(){deleteMarksByIds(Array.from(selectedIds))}
 function deleteSingleMark(m){if(m)deleteMarksByIds([m.id])}
 function refreshMarksCleanAndRender(){
  try{
   const layer=preview.contentDocument&&preview.contentDocument.getElementById('__wbMarkupLayer');
   if(layer)layer.querySelectorAll('[data-ps-selection]').forEach(el=>el.remove());
   if(window.__markupRenderOverlays)window.__markupRenderOverlays();
  }catch(e){}
  renderSelectionOverlays();
  if(document.body.classList.contains('wbNotesMode')&&window.__refreshAnnoPanelFull)window.__refreshAnnoPanelFull();
 }

 function capturePtr(e){try{const t=preview.contentDocument.documentElement;if(t&&t.setPointerCapture)t.setPointerCapture(e.pointerId)}catch(_){}}
 function releasePtr(e){try{const t=preview.contentDocument.documentElement;if(t&&t.releasePointerCapture&&t.hasPointerCapture&&t.hasPointerCapture(e.pointerId))t.releasePointerCapture(e.pointerId)}catch(_){}}

 function onPointerDown(e){
  if(window.__fmtBrushApi&&window.__fmtBrushApi.getState()!=='off')return;
  if(!model||e.button!==0||psTool==='off')return;
  if(e.target&&e.target.closest&&e.target.closest('#__wbMarkupEditor'))return;

  if(psTool==='hand'){
   e.preventDefault();e.stopImmediatePropagation();
   if(writing&&typeof finishText==='function')finishText(true);
   capturePtr(e);panState={x0:e.clientX,y0:e.clientY,ox0:panOff.x,oy0:panOff.y};isGrabbingNow=true;applyCanvasCursor();
   return;
  }

  if(psTool==='cursor'){
   // Route 1: Click landed directly on a mark badge (<g data-mark-id>) OR within a mark's hit radius:
   const gBadge=e.target&&e.target.closest?e.target.closest('[data-mark-id]'):null;
   const markHit=gBadge ? getPageMarks().find(m=>m.id===gBadge.getAttribute('data-mark-id')) : findMarkAtPoint(e.clientX,e.clientY,7);

   if(markHit){
    e.preventDefault();e.stopImmediatePropagation();
    // Select this mark (support Ctrl/Shift toggle for multi-select), never move underlying page element
    if(e.ctrlKey||e.metaKey||e.shiftKey){
     if(selectedIds.has(markHit.id))selectedIds.delete(markHit.id);else selectedIds.add(markHit.id);
    }else{
     if(!selectedIds.has(markHit.id))selectedIds=new Set([markHit.id]);
    }
    updateBatchBar();
    try{if(window.__markupRenderOverlays)window.__markupRenderOverlays()}catch(_){}
    renderSelectionOverlays();
    ensureOverlayInteractive(false);
    return;
   }

   // Route 2: Force marquee with Ctrl / Alt / Shift held anywhere on canvas -> draw dashed marquee to batch-select marks
   if(e.ctrlKey||e.metaKey||e.altKey||e.shiftKey){
    e.preventDefault();e.stopImmediatePropagation();
    if(writing&&typeof finishText==='function')finishText(true);
    beginMarquee(e, true);
    return;
   }

   // Route 3: Click on blank page area (slide background / body / non-element wrapper) -> left-drag draws dashed marquee to batch-select marks!
   // Click on a specific page element (text/image/card with data-studio-el that is not the page root) -> pass through to native canvas so element can be selected & dragged!
   if(isBlankCanvasPoint(e)){
    // Do not immediately block single click (let native inspect(null) run on mouseup if no drag),
    // but record pending marquee so movement > 5px starts the dashed selection box cleanly.
    marqueePending={x:e.clientX,y:e.clientY,pointerId:e.pointerId,ctrl:false};
    if(selectedIds.size){
     selectedIds.clear();updateBatchBar();
     setTimeout(()=>{try{if(window.__markupRenderOverlays)window.__markupRenderOverlays()}catch(_){};renderSelectionOverlays()},20);
    }
    return;
   }

   if(selectedIds.size){
    selectedIds.clear();updateBatchBar();
    setTimeout(()=>{try{if(window.__markupRenderOverlays)window.__markupRenderOverlays()}catch(_){}},30);
   }
   return;
  }
 }

 function isBlankCanvasPoint(e){
  try{
   const doc=preview.contentDocument;if(!doc)return true;
   const t=e.target;
   if(!t||t===doc.body||t===doc.documentElement||t.id==='__wbMarkupLayer')return true;
   // Find page root replica element
   let repHere=null;
   try{repHere=replica.get(here)}catch(_){}
   if((!repHere||!repHere.isConnected)&&typeof previewPeers!=='undefined'&&previewPeers){try{repHere=previewPeers.get(here)}catch(_){}}
   if((!repHere||!repHere.isConnected)&&here===model.body&&preview&&preview.contentDocument)repHere=preview.contentDocument.body;
   // Original canvas editable element index (data-studio-el)
   const stEl=t.closest?t.closest('[data-studio-el]'):null;
   if(!stEl)return true; // Clicked wrapper/gap with no studio element -> blank for marquee purposes
   if(stEl===repHere)return true; // Clicked directly on page root (padding/background of slide) -> blank
   // If the studio element is a big container (covers >80% of page area) and user clicked its own background (not a leaf child with text/image), treat as blank:
   const r=stEl.getBoundingClientRect();
   if(repHere){const hr=repHere.getBoundingClientRect();if(r.width>hr.width*0.85&&r.height>hr.height*0.85)return true}
   return false;
  }catch(_){return true}
 }

 function beginMarquee(e, force){
  capturePtr(e);
  selBoxState={x0:e.clientX,y0:e.clientY,x1:e.clientX,y1:e.clientY,startX:e.clientX,startY:e.clientY,dragging:!!force};
  marqueePending=null;
  const scr=$('screen');if(scr)scr.style.cursor='crosshair';
  try{preview.style.cursor='crosshair'}catch(_){}
  applyCanvasCursor();
  renderSelectionOverlays();
 }
 function onPointerMove(e){
  if(psTool==='hand'&&panState){
   e.preventDefault();e.stopImmediatePropagation();
   panOff={x:panState.ox0+(e.clientX-panState.x0),y:panState.oy0+(e.clientY-panState.y0)};updatePanVisual();return;
  }
  if(psTool==='cursor'&&marqueePending&&!selBoxState){
   if(Math.hypot(e.clientX-marqueePending.x,e.clientY-marqueePending.y)>5){
    const mp=marqueePending;marqueePending=null;
    if(writing&&typeof finishText==='function')finishText(true);
    capturePtr(e);
    selBoxState={x0:mp.x,y0:mp.y,x1:e.clientX,y1:e.clientY,startX:mp.x,startY:mp.y,dragging:true};
    try{e.preventDefault();e.stopImmediatePropagation()}catch(_){}
    try{preview.style.cursor='crosshair'}catch(_){}
    renderSelectionOverlays();
    return;
   }
  }
  if(psTool==='cursor'&&selBoxState){
   e.preventDefault();e.stopImmediatePropagation();
   selBoxState.x1=e.clientX;selBoxState.y1=e.clientY;
   if(Math.hypot(e.clientX-selBoxState.startX,e.clientY-selBoxState.startY)>5)selBoxState.dragging=true;
   const bx={x:Math.min(selBoxState.x0,selBoxState.x1),y:Math.min(selBoxState.y0,selBoxState.y1),w:Math.abs(selBoxState.x1-selBoxState.x0),h:Math.abs(selBoxState.y1-selBoxState.y0)};
   const nextSel=new Set();
   for(const m of getPageMarks()){
    const r=markClientRect(m);if(!r)continue;
    const box={x:m.kind==='pin'?r.cx-6:r.x,y:m.kind==='pin'?r.cy-6:r.y,w:m.kind==='pin'?12:r.w,h:m.kind==='pin'?12:r.h};
    if(rectsOverlap(bx,box))nextSel.add(m.id);
   }
   selectedIds=nextSel;renderSelectionOverlays();updateBatchBar();
  }
 }

 function onPointerUp(e){
  if(psTool==='hand'&&panState){
   e.preventDefault();e.stopImmediatePropagation();releasePtr(e);isGrabbingNow=false;panState=null;applyCanvasCursor();return;
  }
  if(marqueePending){marqueePending=null}
  if(psTool==='cursor'&&selBoxState){
   e.preventDefault();e.stopImmediatePropagation();releasePtr(e);
   const st=selBoxState;selBoxState=null;
   try{preview.style.cursor='';const scr=$('screen');if(scr)scr.style.cursor=''}catch(_){}
   setTimeout(applyCanvasCursor,30);
   updateBatchBar();
   try{if(window.__markupRenderOverlays)window.__markupRenderOverlays()}catch(_){}
   renderSelectionOverlays();
   ensureOverlayInteractive(false);
   if(selectedIds.size)note('已框选 '+selectedIds.size+' 个批注 · 按 Delete 键或点上方按钮删除');
  }
 }
 function bindPsEvents(){
  const w=preview.contentWindow;if(!w)return;
  const doc=preview.contentDocument;if(!doc||w.__psPngBound)return;
  w.__psPngBound=true;
  w.addEventListener('pointerdown',onPointerDown,true);
  w.addEventListener('pointermove',onPointerMove,true);
  w.addEventListener('pointerup',onPointerUp,true);
  // Also listen on top-level window so dragging past iframe edge still draws/ends the marquee box
  if(!window.__psTopPtrBound){
   window.__psTopPtrBound=true;
   const toLocal=(ev)=>{
    try{const scr=document.getElementById('screen');if(!scr)return null;const sr=scr.getBoundingClientRect();const d=preview.contentDocument;if(!d)return null;
     const sx=d.documentElement.clientWidth/Math.max(1,sr.width), sy=d.documentElement.clientHeight/Math.max(1,sr.height);
     return {clientX:(ev.clientX-sr.left)*sx, clientY:(ev.clientY-sr.top)*sy, target:d.body};
    }catch(_){return null}
   };
   window.addEventListener('pointermove',ev=>{
    if(psTool==='cursor'&&(selBoxState||marqueePending)){
     // Only forward if event did NOT originate inside preview iframe (preview iframe events bubble to own window, not top window, except composed)
     const lp=toLocal(ev);if(!lp)return;
     onPointerMove(lp);
    }
   },true);
   window.addEventListener('pointerup',ev=>{
    if(selBoxState||marqueePending){const lp=toLocal(ev);onPointerUp(lp||ev)}
   },true);
  }
  w.addEventListener('pointercancel',()=>{panState=null;selBoxState=null;marqueePending=null;isGrabbingNow=false;try{preview.style.cursor=''}catch(_){}applyCanvasCursor();renderSelectionOverlays()},true);
  w.addEventListener('keydown',onPsKeyDown,true);
  w.addEventListener('keyup',onPsKeyUp,true);
 }
 function onPsKeyDown(e){
  if(window.__fmtBrushApi&&window.__fmtBrushApi.getState()!=='off')return;
  if(e.isComposing||e.ctrlKey||e.metaKey||e.altKey)return;
  if(e.target&&e.target.closest&&e.target.closest('input,textarea,[contenteditable],select'))return;
  if(e.code==='Space'&&model){e.preventDefault();e.stopImmediatePropagation();if(!spaceKeyHeld){spaceKeyHeld=true;window.__prevPsBeforeSpace=psTool;psTool='hand';syncToolbarButtons();applyCanvasCursor()}return}
  if((e.key==='Delete'||e.key==='Backspace')&&selectedIds.size>0){e.preventDefault();e.stopImmediatePropagation();deleteSelectedMarks();return}
  const k=(e.key||'').toLowerCase();
  if(k==='v'&&model){e.preventDefault();e.stopImmediatePropagation();if(psTool!=='cursor')setPsTool('cursor');return}
  if(k==='h'&&model){e.preventDefault();e.stopImmediatePropagation();if(psTool!=='hand')setPsTool('hand');return}
  if(e.key==='Escape'&&psTool!=='off'){e.preventDefault();e.stopImmediatePropagation();if(selectedIds.size){selectedIds.clear();updateBatchBar();refreshMarksCleanAndRender()}else setPsTool('off')}
 }
 function onPsKeyUp(e){if(e.code==='Space'&&spaceKeyHeld){spaceKeyHeld=false;psTool=window.__prevPsBeforeSpace||'cursor';syncToolbarButtons();applyCanvasCursor()}}
 window.addEventListener('keydown',onPsKeyDown,true);
 window.addEventListener('keyup',onPsKeyUp,true);

 document.addEventListener('click',e=>{
  const b=e.target&&e.target.closest?e.target.closest('#markupBar button.mkToolBtn'):null;
  if(b&&b.id!=='mkPsModeToggle'&&b.id!=='mkBtnAddText'&&b.id!=='mkFormatBrush'&&psTool!=='off'){psTool='off';isGrabbingNow=false;setTimeout(()=>{if(!window.__fmtBrushApi||window.__fmtBrushApi.getState()==='off')applyCanvasCursor()},15)}
 },true);


 // Immediate cursor update when markup tool mode changes (pin/rect/ellipse/lasso/directText)
 if(window.__setMarkupTool){
  const origSm=window.__setMarkupTool;
  window.__setMarkupTool=function(m){
   const r=origSm.apply(this,arguments);
   applyCanvasCursor();
   return r;
  };
 }

 function injectPsToolbarButton(){
  const mb=$('markupBar');
  if(!mb||$('mkPsModeToggle'))return;
  const st=document.createElement('style');st.id='wbPsToolsStyle';
  st.textContent=[
   '#mkPsModeToggle{width:32px!important;height:28px!important;min-height:28px!important;padding:0!important;font-size:0!important;line-height:0!important;border-radius:6px;border:1px solid #c9dfd5;background:#fff;color:#0b5f50;display:inline-flex!important;align-items:center!important;justify-content:center!important;flex:none;cursor:pointer}',
   '#mkPsModeToggle:hover{background:#eef8f3;border-color:#7ab8a3}',
   '#mkPsModeToggle.active{background:#fff1e6!important;color:#c2490b!important;border-color:#f3a468!important}',
   '#mkPsModeToggle.psHandActive{background:#e5f2ff!important;color:#1d4ed8!important;border-color:#93c5fd!important}',
   '#mkPsModeToggle svg{display:block!important;width:16px!important;height:16px!important;margin:0!important;flex:none!important}',
   '#markupBar .psSep1{width:1px!important;height:18px!important;background:#e5dccb!important;margin:0 2px!important;flex:none!important;display:block!important}'
  ].join('\n');
  document.head.appendChild(st);
  const btn=element('button','','');btn.id='mkPsModeToggle';btn.type='button';
  btn.onclick=(e)=>{e&&e.stopImmediatePropagation&&e.stopImmediatePropagation();if(psTool==='cursor')setPsTool('hand');else setPsTool('cursor')};
  mb.prepend(btn);
  const sep=document.createElement('span');sep.className='psSep1';btn.after(sep);
  syncToolbarButtons();applyCanvasCursor();bindPsEvents();
  preview.addEventListener('load',()=>{setTimeout(()=>{bindPsEvents();applyCanvasCursor()},50)});
 }

 setTimeout(injectPsToolbarButton,30);
 setTimeout(injectPsToolbarButton,200);
 setInterval(()=>{bindPsEvents();syncToolbarButtons();},1500);


 // Keep mark badges clickable while overlay background passes clicks to page elements in cursor mode
 setInterval(()=>{
  if(psTool==='cursor')ensureOverlayInteractive(false);
 },300);

 window.__psToolsApi={
  getMode:()=>psTool,setMode:setPsTool,getSelectedIds:()=>Array.from(selectedIds),deleteSelected:deleteSelectedMarks,
  selectByIds:ids=>{selectedIds=new Set(ids);updateBatchBar();refreshMarksCleanAndRender()},
  getPan:()=>({...panOff}),resetPan:()=>{panOff={x:0,y:0};updatePanVisual()},
 };
})();
