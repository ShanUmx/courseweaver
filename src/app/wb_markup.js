/* ===================== 页面图钉与圈选批注引擎（定点打击） ===================== */
(()=>{
 // Tool modes: 'off' | 'directText' | 'pin' | 'rect' | 'ellipse' | 'lasso'
 let toolMode='off';
 let svgLayer=null,svgInner=null;
 let drawing=null; // {type, x0, y0, pts:[{x,y}], cur:{x,y}} in mirror client coordinates
 let floatingEditor=null;
 let editingId=null;
 let layerRaf=0;

 const COLORS={pin:'#f59e0b',rect:'#f97316',ellipse:'#ec4899',lasso:'#8b5cf6',done:'#94a3b8'};

 function getHereUid(){
  if(!model||!here)return '';
  if(typeof ensureUid==='function')return ensureUid(here);
  return here.getAttribute('data-wb-uid')||'';
 }

 // Each note: {id, kind:'pin'|'rect'|'ellipse'|'lasso', pageUid, rel:{x,y,w,h} (fractions 0..1 relative to here root), pts:[[rx,ry]...], text, done, targetDesc, ts}
 let markNotes=[];
 window.__markupNotesRef=()=>markNotes;

 function genId(){return 'm_'+Date.now().toString(36)+Math.random().toString(36).slice(2,7)}

 function bindMarkupPersistence(){
  // Hook __annoSnapshotExtra / __annoRestoreExtra by wrapping them so annotations participate in global undo/redo & save.
  if(window.__markupPatched)return;
  window.__markupPatched=true;

  const origSnapExtra=window.__annoSnapshotExtra||function(){return '{}'};
  const origRestoreExtra=window.__annoRestoreExtra||function(){};
  window.__annoSnapshotExtra=function(){
   let base={};
   try{base=JSON.parse(origSnapExtra()||'{}')}catch(_){base={}}
   base.__markup=markNotes;
   return JSON.stringify(base);
  };
  window.__annoRestoreExtra=function(str){
   try{origRestoreExtra(str)}catch(_){}
   try{
    const o=JSON.parse(str||'{}');
    // Only sync markNotes when snapshot explicitly carries __markup array; NEVER wipe existing marks on plain text-note restore!
    if(o&&Array.isArray(o.__markup))markNotes=o.__markup;
   }catch(_){}
   renderOverlays();
   if(window.__markupRefreshNotesPanel)window.__markupRefreshNotesPanel();
  };

  // Preserve markNotes across page re-opens: loadHtmlCore resets __markup only if doc has embedded __markupNotes
  // We hook loadHtmlCore via wrapper on window (internal loadHtmlCore is lexical; instead hook loadNotesFromDoc via JSON script tag already parsed in __annoOnLoad).
  // Simpler: expose window.__markupOnDocLoad(doc) and call it from loadHtmlCore via anchor in prepare_assets.py.
  window.__markupOnDocLoad=function(doc){
   markNotes=[];
   if(!doc)return;
   try{
    const sEl=doc.querySelector('script#__wbMarkupNotes[type="application/json"]');
    if(sEl){const arr=JSON.parse(sEl.textContent||'[]');if(Array.isArray(arr))markNotes=arr}
   }catch(e){}
   renderOverlays();
   refreshPanelIfOpen();
  };
 }

 function ensureSvgLayer(){
  const doc=preview.contentDocument;
  if(!doc||!doc.documentElement)return null;
  // Layer must live in doc (re-attached if preview reloads or render cleared body)
  svgLayer=doc.getElementById('__wbMarkupLayer');
  if(!svgLayer||!svgLayer.isConnected){
   svgLayer=doc.createElementNS('http://www.w3.org/2000/svg','svg');
   svgLayer.setAttribute('id','__wbMarkupLayer');
   svgLayer.setAttribute('xmlns','http://www.w3.org/2000/svg');
   Object.assign(svgLayer.style,{
    position:'fixed',left:'0',top:'0',width:'100vw',height:'100vh',
    zIndex:'2147483000',pointerEvents:'none',overflow:'visible',background:'transparent'
   });
   svgInner=doc.createElementNS('http://www.w3.org/2000/svg','g');
   svgLayer.appendChild(svgInner);
   (doc.body||doc.documentElement).appendChild(svgLayer);
  }
  // Update pointer-events based on active tool
  const active=toolMode!=='off'&&toolMode!=='directText';
  svgLayer.style.pointerEvents=active?'auto':'none';
  svgLayer.style.cursor=''; // cursor shape controlled centrally by tool cursor rules (pen/pin/crosshair)
  return svgLayer;
 }

 function hereRectInMirror(){
  if(!model||!mirror||!here)return null;
  // Find replica node of here inside preview document (supports whole-document body mode)
  let repNode=null;
  try{repNode=replica.get(here)}catch(_){}
  if((!repNode||!repNode.isConnected)&&typeof previewPeers!=='undefined'&&previewPeers){
   try{repNode=previewPeers.get(here)}catch(_){}
  }
  if((!repNode||!repNode.isConnected)&&here===model.body&&preview&&preview.contentDocument){
   repNode=preview.contentDocument.body;
  }
  if(!repNode||!repNode.isConnected)return null;
  const r=repNode.getBoundingClientRect();
  return {left:r.left,top:r.top,width:r.width||1,height:r.height||1};
 }

 // Convert mirror client point -> rel (0..1) relative to current page root
 function pointToRel(clientX,clientY){
  const r=hereRectInMirror();
  if(!r)return {x:0,y:0};
  return {x:(clientX-r.left)/r.width,y:(clientY-r.top)/r.height};
 }
 function relToClient(rx,ry){
  const r=hereRectInMirror();
  if(!r)return {x:0,y:0};
  return {x:r.left+rx*r.width,y:r.top+ry*r.height};
 }

 function scheduleRenderOverlays(){
  cancelAnimationFrame(layerRaf);
  layerRaf=requestAnimationFrame(renderOverlays);
 }
 window.__markupRenderOverlays=renderOverlays;

 function renderOverlays(){
  const doc=preview.contentDocument;
  if(!doc)return;
  ensureSvgLayer();
  if(!svgInner)return;
  svgInner.replaceChildren();

  const hereUid=getHereUid();
  // Group active markers by order for numbering per page
  const pageMarks=markNotes.filter(m=>m.pageUid===hereUid);
  pageMarks.forEach((m,idx)=>{
   const nNum=idx+1;
   const color=m.done?COLORS.done:(COLORS[m.kind]||'#f97316');
   drawOneMark(m,color,nNum,idx);
  });

  // Draw live drawing preview while dragging
  if(drawing){
   drawLiveDrawing();
  }
 }

 function drawOneMark(m,color,nNum,idx){
  const ns='http://www.w3.org/2000/svg',doc=preview.contentDocument;
  const g=doc.createElementNS(ns,'g');
  g.style.cursor='pointer';
  g.style.pointerEvents=toolMode!=='off'&&toolMode!=='directText'?'none':'auto'; // clickable when not actively drawing
  g.setAttribute('data-mark-id',m.id);

  let badgePos=null;
  if(m.kind==='rect'||m.kind==='ellipse'){
   const a=relToClient(m.rel.x,m.rel.y),b=relToClient(m.rel.x+m.rel.w,m.rel.y+m.rel.h);
   const x=Math.min(a.x,b.x),y=Math.min(a.y,b.y),w=Math.abs(b.x-a.x),h=Math.abs(b.y-a.y);
   if(m.kind==='rect'){
    const el=doc.createElementNS(ns,'rect');
    el.setAttribute('x',x);el.setAttribute('y',y);el.setAttribute('width',Math.max(4,w));el.setAttribute('height',Math.max(4,h));
    el.setAttribute('rx',6);styleShape(el,color,m.done);g.appendChild(el);
   }else{
    const el=doc.createElementNS(ns,'ellipse');
    el.setAttribute('cx',x+w/2);el.setAttribute('cy',y+h/2);el.setAttribute('rx',Math.max(2,w/2));el.setAttribute('ry',Math.max(2,h/2));
    styleShape(el,color,m.done);g.appendChild(el);
   }
   badgePos={x:x,y:y};
  }else if(m.kind==='lasso'&&m.pts&&m.pts.length>1){
   const pts=m.pts.map(p=>relToClient(p[0],p[1]));
   let d='M'+pts[0].x.toFixed(1)+','+pts[0].y.toFixed(1);
   for(let i=1;i<pts.length;i++)d+='L'+pts[i].x.toFixed(1)+','+pts[i].y.toFixed(1);
   d+='Z';
   const path=doc.createElementNS(ns,'path');
   path.setAttribute('d',d);styleShape(path,color,m.done);g.appendChild(path);
   badgePos=pts[0];
  }else if(m.kind==='pin'){
   const p=relToClient(m.rel.x,m.rel.y);
   badgePos={x:p.x,y:p.y};
   // Pin stem / circle badge drawn via circle + number (clean at any zoom)
   const ring=doc.createElementNS(ns,'circle');
   ring.setAttribute('cx',p.x);ring.setAttribute('cy',p.y);ring.setAttribute('r',13);
   ring.setAttribute('fill',color);ring.setAttribute('stroke','#fff');ring.setAttribute('stroke-width','2.5');
   ring.setAttribute('filter','drop-shadow(0 2px 4px rgba(0,0,0,.25))');
   g.appendChild(ring);
  }

  if(badgePos){
   const label=doc.createElementNS(ns,'text');
   if(m.kind!=='pin'){
    const bg=doc.createElementNS(ns,'rect');
    bg.setAttribute('x',badgePos.x-1);bg.setAttribute('y',badgePos.y-22);bg.setAttribute('width',24);bg.setAttribute('height',19);bg.setAttribute('rx',5);
    bg.setAttribute('fill',color);g.appendChild(bg);
    label.setAttribute('x',badgePos.x+11);label.setAttribute('y',badgePos.y-8);label.setAttribute('text-anchor','middle');
   }else{
    label.setAttribute('x',badgePos.x);label.setAttribute('y',badgePos.y+4);label.setAttribute('text-anchor','middle');
   }
   label.textContent=m.done?'✓':nNum;
   label.setAttribute('fill','#fff');label.setAttribute('font-size','11.5');label.setAttribute('font-weight','700');
   label.setAttribute('font-family','system-ui,sans-serif');
   g.appendChild(label);

   // Tooltip via SVG <title>
   const title=doc.createElementNS(ns,'title');
   const kindName={pin:'图钉批注',rect:'矩形区域批注',ellipse:'椭圆区域批注',lasso:'圈画批注'}[m.kind]||'批注';
   title.textContent=`【${kindName}${m.done?'（已完成）':' #'+nNum}】`+(m.text||'(无文字)')+'\n点击编辑此批注';
   g.appendChild(title);

   g.addEventListener('pointerdown',e=>{
    if(toolMode!=='off'&&toolMode!=='directText')return;
    e.preventDefault();e.stopImmediatePropagation();
    const r=g.getBoundingClientRect();
    openFloatingEditorFor(m.id,e.clientX,e.clientY);
   },true);
  }
  svgInner.appendChild(g);
 }

 function styleShape(el,color,done){
  el.setAttribute('fill',done?'rgba(148,163,184,0.06)':'rgba(249,115,22,0.13)');
  el.setAttribute('stroke',color);
  el.setAttribute('stroke-width','2.5');
  el.setAttribute('stroke-dasharray',done?'5 4':'');
  el.style.pointerEvents='visiblePainted';
 }

 function drawLiveDrawing(){
  const doc=preview.contentDocument,ns='http://www.w3.org/2000/svg';
  if(!drawing)return;
  const color=COLORS[drawing.type]||'#f97316';
  if(drawing.type==='pin')return;
  let el;
  if(drawing.type==='rect'){
   el=doc.createElementNS(ns,'rect');
   const x=Math.min(drawing.x0,drawing.cur.x),y=Math.min(drawing.y0,drawing.cur.y);
   const w=Math.abs(drawing.cur.x-drawing.x0),h=Math.abs(drawing.cur.y-drawing.y0);
   el.setAttribute('x',x);el.setAttribute('y',y);el.setAttribute('width',w);el.setAttribute('height',h);el.setAttribute('rx',6);
  }else if(drawing.type==='ellipse'){
   el=doc.createElementNS(ns,'ellipse');
   const cx=(drawing.x0+drawing.cur.x)/2,cy=(drawing.y0+drawing.cur.y)/2;
   el.setAttribute('cx',cx);el.setAttribute('cy',cy);
   el.setAttribute('rx',Math.abs(drawing.cur.x-drawing.x0)/2);el.setAttribute('ry',Math.abs(drawing.cur.y-drawing.y0)/2);
  }else if(drawing.type==='lasso'&&drawing.pts.length){
   el=doc.createElementNS(ns,'path');
   let d='M'+drawing.pts[0].x+','+drawing.pts[0].y;
   for(let i=1;i<drawing.pts.length;i++)d+='L'+drawing.pts[i].x+','+drawing.pts[i].y;
   el.setAttribute('d',d);
  }
  if(el){
   el.setAttribute('fill',toolFillPreview(drawing.type));
   el.setAttribute('stroke',color);el.setAttribute('stroke-width','2.5');el.setAttribute('stroke-dasharray','6 4');
   svgInner.appendChild(el);
  }
 }
 function toolFillPreview(kind){return kind==='lasso'?'rgba(139,92,246,0.10)':'rgba(249,115,22,0.10)'}

 // ---------- Hit testing: which elements in page fall inside this shape/point? ----------
 function elementsInRegion(kind,relBox,pts){
  if(!model||!here)return [];
  // Get candidate leaf-ish items (units) or their replica rects in canvas
  const candidates=[];
  try{
   const pool=items.length?items:toArray(here.querySelectorAll('h1,h2,h3,h4,p,li,img,table,div,section,article,span'));
   for(const el of pool){
    if(!el||!replica.get(el))continue;
    // Skip containers that contain other candidate text blocks if they are huge wrappers (keep leaf text & imgs & cards)
    const rep=replica.get(el);
    const r=rep.getBoundingClientRect();
    if(r.width<6||r.height<6)continue;
    candidates.push({el,box:{x:r.left,y:r.top,w:r.width,h:r.height},rel:{x:(r.left-hereRectInMirror().left)/hereRectInMirror().width,y:(r.top-hereRectInMirror().top)/hereRectInMirror().height,w:r.width/hereRectInMirror().width,h:r.height/hereRectInMirror().height}});
   }
  }catch(e){}

  const inside=(cx,cy,box)=>cx>=box.x&&cx<=box.x+box.w&&cy>=box.y&&cy<=box.y+box.h;

  let regionRel;
  if(kind==='pin'){regionRel={x:relBox.x,y:relBox.y,w:0,h:0}}
  else{regionRel=relBox}

  let matched=candidates.filter(c=>{
   if(kind==='pin'){
    const px=relBox.x,py=relBox.y;
    return px>=c.rel.x&&px<=c.rel.x+c.rel.w&&py>=c.rel.y&&py<=c.rel.y+c.rel.h;
   }
   // Overlap ratio > 15% of element or center inside region
   const ox=Math.max(0,Math.min(c.rel.x+c.rel.w,regionRel.x+regionRel.w)-Math.max(c.rel.x,regionRel.x));
   const oy=Math.max(0,Math.min(c.rel.y+c.rel.h,regionRel.y+regionRel.h)-Math.max(c.rel.y,regionRel.y));
   const overlapArea=ox*oy,elArea=Math.max(1e-6,c.rel.w*c.rel.h);
   const centerIn=inside(c.rel.x+c.rel.w/2,c.rel.y+c.rel.h/2,regionRel);
   return centerIn||overlapArea/elArea>0.22;
  });

  // Filter out oversized outer wrappers if they contain specific matched items AND have multiple children
  // Strategy: keep deepest meaningful elements (those that do NOT contain any other matched element with significant text), plus images/tables.
  const elSet=new Set(matched.map(m=>m.el));
  const leafOnly=matched.filter(m=>{
   if(m.el.tagName==='IMG'||m.el.tagName==='TABLE')return true;
   let hasChildInside=false;
   elSet.forEach(other=>{
    if(other!==m.el&&m.el.contains(other))hasChildInside=true;
   });
   // If this element contains other matched items, only keep it if it's a specific card (area < 45% of page) and no direct text
   if(hasChildInside){
    const area=m.rel.w*m.rel.h;
    const directTxt=(typeof txtNode==='function')?txtNode(m.el).length>0:false;
    if(!directTxt)return false;
    if(area>0.35)return false;
   }
   return true;
  });

  // Sort by visual reading order (top, then left), cap at 12 elements per shape so we don't tag half the page accidentally
  leafOnly.sort((a,b)=>(a.rel.y-b.rel.y)||(a.rel.x-b.rel.x));
  return leafOnly.slice(0,12).map(m=>{
   const el=m.el;
   const txt=(typeof txtNode==='function'?txtNode(el).map(n=>n.nodeValue).join(' '):el.textContent||'').replace(/\s+/g,' ').trim().slice(0,50);
   return {
    tag:el.tagName?el.tagName.toLowerCase():'div',
    className:typeof el.className==='string'?el.className.slice(0,60):'',
    textSnippet:txt||el.alt||'(图形元素)',
    _el:el
   };
  });
 }

 // Build human & LLM friendly positional description of a mark
 function describeMarkPosition(m,hitEls){
  const r=m.rel;
  const horiz=r.x<0.33?'左侧':(r.x<0.66?'中部':'右侧');
  const vert=(r.y+r.h/2)<0.33?'上部':((r.y+r.h/2)<0.66?'中部':'下部');
  const posTxt=`页面${vert}${horiz}区域（相对位置 x:${(r.x*100).toFixed(0)}%~${((r.x+r.w)*100).toFixed(0)}%, y:${(r.y*100).toFixed(0)}%~${((r.y+r.h)*100).toFixed(0)}%）`;
  const kindTxt={pin:'图钉定位',rect:'矩形框选',ellipse:'椭圆圈选',lasso:'自由圈画'}[m.kind]||'框选';
  const sampleTxt=hitEls&&hitEls.length?('圈内包含：'+hitEls.slice(0,5).map(h=>`【${h.tag}${h.textSnippet?' · '+h.textSnippet.slice(0,22):''}】`).join('、')):'';
  return {kindTxt,posTxt,sampleTxt};
 }

 // ---------- Floating editor on canvas for writing a mark note ----------
 function closeFloatingEditor(){
  if(floatingEditor){floatingEditor.remove();floatingEditor=null}
  editingId=null;
 }

 function openFloatingEditorFor(markId,mirrorX,mirrorY){
  closeFloatingEditor();
  const m=markNotes.find(x=>x.id===markId);
  if(!m)return;
  editingId=m.id;

  // Create editor in TOP-LEVEL document (outside preview iframe) so canvas click/pointer capture blockers never swallow button clicks!
  floatingEditor=document.createElement('div');
  floatingEditor.id='__wbMarkupEditor';
  floatingEditor.style.cssText='position:fixed;z-index:999999;width:300px;background:#ffffff;border:1.5px solid #0e8570;border-radius:12px;box-shadow:0 14px 40px rgba(6,50,40,.30);padding:12px 13px;font:13px/1.5 "Microsoft YaHei",system-ui,sans-serif;color:#1b3936;pointer-events:auto;user-select:text';

  const head=document.createElement('div');
  head.style.cssText='display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;font-weight:650;color:#096859;font-size:13px';
  const kindLabel={pin:'📍 图钉批注',rect:'▭ 矩形批注',ellipse:'◯ 椭圆批注',lasso:'✎ 圈画批注'}[m.kind]||'批注';
  head.appendChild(document.createTextNode(kindLabel+(m.done?'（已完成）':'')));
  const bClose=document.createElement('button');bClose.type='button';bClose.textContent='×';
  bClose.title='关闭（不保存当前未提交的输入）';
  bClose.style.cssText='border:0;background:#f0f5f3;color:#527368;width:24px;height:24px;border-radius:50%;cursor:pointer;line-height:1;font-size:15px;padding:0';
  bClose.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();closeFloatingEditor()});
  head.appendChild(bClose);
  floatingEditor.appendChild(head);

  const hitInfo=document.createElement('div');
  hitInfo.style.cssText='font-size:11.5px;color:#5d7b72;background:#f2f7f4;border-radius:5px;padding:5px 7px;margin-bottom:8px;line-height:1.45';
  const sampleNames=(m.hitElements||[]).slice(0,3).map(h=>h.text||h.tag).join('、');
  hitInfo.textContent=m.kind==='pin'?'定位：此处图钉落点':(`已圈定 ${m.hitCount||0} 个元素`+(sampleNames?('：'+sampleNames.slice(0,38)+(sampleNames.length>38?'…':'')):''));
  floatingEditor.appendChild(hitInfo);

  const ta=document.createElement('textarea');
  ta.placeholder='写下这一块要怎么改（例：只把圈住的这句改成红色加粗、卡片间距拉大…）';
  ta.value=m.text||'';
  ta.style.cssText='width:100%;height:74px;box-sizing:border-box;border:1px solid #cbdcd5;border-radius:7px;padding:7px 9px;font:13px/1.5 "Microsoft YaHei",sans-serif;resize:vertical;background:#fbfcfb;color:#1b3936;display:block';
  floatingEditor.appendChild(ta);

  const btns=document.createElement('div');btns.style.cssText='display:flex;gap:6px;margin-top:10px;justify-content:flex-end;flex-wrap:wrap';
  const mkBtn=(t,bg,color,fn)=>{
   const b=document.createElement('button');b.textContent=t;b.type='button';
   b.style.cssText=`padding:0 11px;height:30px;min-height:30px;font-size:12px;border-radius:6px;border:1px solid #d5e4dd;background:${bg};color:${color};cursor:pointer;font-weight:600;display:inline-flex;align-items:center;justify-content:center`;
   b.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();fn()},false);
   return b;
  };
  const mid=m.id;
  btns.appendChild(mkBtn('删除','#fff5f2','#b53c2c',()=>{
   mutateMarkNotes('删除定点批注',()=>{markNotes=markNotes.filter(x=>x.id!==mid)});
   closeFloatingEditor();renderOverlays();refreshPanelIfOpen();
  }));
  if(!m.done){
   btns.appendChild(mkBtn('标为已完成','#f3f6f5','#4b6b61',()=>{
    const v=ta.value.trim();
    mutateMarkNotes('更新批注',()=>{const live=markNotes.find(x=>x.id===mid);if(live){live.text=v||live.text;live.done=true}});
    closeFloatingEditor();renderOverlays();refreshPanelIfOpen();
   }));
  }
  const saveB=mkBtn(m.text?'保存修改':'添加批注','#096859','#ffffff',()=>{
   const v=ta.value.trim();
   if(!v){ta.focus();note('请先输入这条批注的内容');return}
   let savedCount=0;
   mutateMarkNotes('编辑定点批注',()=>{
    const live=markNotes.find(x=>x.id===mid);
    if(live){live.text=v;live.ts=Date.now();live.done=false;savedCount=live.hitCount||0}
   });
   closeFloatingEditor();renderOverlays();refreshPanelIfOpen();
   note('已保存定点批注（圈定 '+savedCount+' 个目标元素）');
  });
  btns.appendChild(saveB);
  floatingEditor.appendChild(btns);

  ta.addEventListener('keydown',e=>{
   e.stopPropagation();
   if(e.key==='Escape'){e.preventDefault();closeFloatingEditor()}
   if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();saveB.click()}
  },false);

  document.body.appendChild(floatingEditor);

  // Convert mirror client coords (mirrorX, mirrorY) -> top-level viewport client coords
  const scrRect=$('screen').getBoundingClientRect();
  const t=document.getElementById('screen');
  const scaleX=(t.clientWidth||scrRect.width)/(scrRect.width||1); // scale factor is preview.style transform scale
  let factor=1;
  try{const mtf=new DOMMatrixReadOnly(getComputedStyle(t).transform);factor=mtf.a||1}catch(_){}
  const pageX=scrRect.left+mirrorX*factor,pageY=scrRect.top+mirrorY*factor;
  const vw=window.innerWidth||1200,vh=window.innerHeight||800;
  const fx=Math.max(12,Math.min(pageX+16,vw-312)),fy=Math.max(70,Math.min(pageY-10,vh-260));
  floatingEditor.style.left=fx+'px';floatingEditor.style.top=fy+'px';
  setTimeout(()=>{try{ta.focus();if(m.text)ta.select()}catch(_){}},30);
 }

 // Undoable mutation of markNotes list (uses fast annotation-only history entries with kind 'mark')
 function mutateMarkNotes(label,fn){
  const before=JSON.stringify(markNotes);
  fn();
  const after=JSON.stringify(markNotes);
  if(before===after)return;
  if(typeof past!=='undefined'&&typeof verSeq!=='undefined'){
   const vBefore=verNow,vAfter=++verSeq;verNow=vAfter;changed=verNow;
   past.push({kind:'mark',label:label||'标注批注',before,after,vBefore,vAfter});
   if(past.length>150)past.shift();
   future=[];
  }
  if(typeof update==='function')update();
 }

 // Undo/Redo integration for kind==='mark'
 window.__markupTravel=function(step,undo){
  markNotes=JSON.parse(undo?step.before:step.after);
  scheduleRenderOverlays();refreshPanelIfOpen();
 };

 // Commit a drawn region: compute hit elements and open editor
 function commitDrawing(){
  const d=drawing;drawing=null;
  if(!d){scheduleRenderOverlays();return}
  const hereUid=getHereUid();
  let relBox=null,ptsRel=null;

  if(d.type==='pin'){
   const rp=pointToRel(d.x0,d.y0);
   relBox={x:rp.x,y:rp.y,w:0,h:0};
  }else if(d.type==='rect'||d.type==='ellipse'){
   const a=pointToRel(Math.min(d.x0,d.cur.x),Math.min(d.y0,d.cur.y));
   const b=pointToRel(Math.max(d.x0,d.cur.x),Math.max(d.y0,d.cur.y));
   relBox={x:a.x,y:a.y,w:b.x-a.x,h:b.y-a.y};
   // Minimum tiny box guard
   if(relBox.w<0.008||relBox.h<0.012){
    // Treat tiny click as a pin instead so user never loses a click!
    relBox={x:(a.x+b.x)/2,y:(a.y+b.y)/2,w:0,h:0};
    openNewMarkForRegion('pin',relBox,null);
    return;
   }
  }else if(d.type==='lasso'){
   ptsRel=d.pts.map(p=>{const rp=pointToRel(p.x,p.y);return [rp.x,rp.y]});
   if(ptsRel.length<3){openNewMarkForRegion('pin',pointToRel(d.x0,d.y0),null);return}
   let minX=1,maxX=0,minY=1,maxY=0;
   ptsRel.forEach(([x,y])=>{minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y)});
   relBox={x:minX,y:minY,w:maxX-minX,h:maxY-minY};
  }

  openNewMarkForRegion(d.type,relBox,ptsRel);
 }

 function openNewMarkForRegion(kind,relBox,ptsRel){
  const hitEls=elementsInRegion(kind==='lasso'?'rect':kind,relBox,ptsRel);
  const newM={
   id:genId(),kind,pageUid:getHereUid(),rel:relBox,pts:ptsRel,
   text:'',done:false,hitCount:hitEls.length,
   hitElements:hitEls.map(h=>({tag:h.tag,className:h.className,text:h.textSnippet})), // descriptors only (no DOM refs stored in history)
   ts:Date.now()
  };
  // Tag model elements immediately? No! Model stays clean until export; we resolve elements dynamically at export/render time via hit-desc snapshot.
  // Store a lightweight selector/path snapshot of hit elements so they can be found even after canvas re-render:
  newM.targetPaths=hitEls.map(h=>elementPathInHere(h._el));
  mutateMarkNotes('添加标注',()=>{markNotes.push(newM)});
  renderOverlays();

  const p=relToClient(relBox.x+(kind==='pin'?0:relBox.w/2),relBox.y+(kind==='pin'?0:relBox.h));
  openFloatingEditorFor(newM.id,p.x,p.y);
  // Focus textarea immediately and set placeholder for next input
  note(kind==='pin'?'已放置图钉，请输入这处要改什么':('已框选 '+newM.hitCount+' 个元素，输入批注后点击「添加批注」'));
 }

 // Robust CSS-like structural path relative to `here` model root so we can find exact elements in model at export time
 function elementPathInHere(el){
  if(!el||!model)return '';
  const path=[];
  let cur=el;
  while(cur&&cur!==here){
   const parent=cur.parentElement;
   if(!parent)break;
   const idx=Array.prototype.indexOf.call(parent.children,cur);
   path.unshift(cur.tagName.toLowerCase()+':nth-child('+(idx+1)+')');
   cur=parent;
  }
  return path.join(' > ');
 }

 function resolveTargetElementsInModel(m,doc){
  // doc is the target model HTML document (either live model or parsed export doc)
  const rootEls=detect(doc,rule||'auto').list;
  let targetRoot=doc.body;
  // Find page root matching m.pageUid via data-wb-uid
  targetRoot=toArray(doc.querySelectorAll('[data-wb-uid]')).find(el=>el.getAttribute('data-wb-uid')===m.pageUid)||rootEls.find(r=>{
   // fallback by pageIndex stored? store pageIndex too
   return false;
  })||here||doc.body;
  if(m.pageIndexFallback!==undefined&&rootEls[m.pageIndexFallback])targetRoot=rootEls[m.pageIndexFallback];

  const found=[];
  (m.targetPaths||[]).forEach(p=>{
   if(!p)return;
   try{
    const el=targetRoot.querySelector(p);
    if(el)found.push(el);
   }catch(e){}
  });
  // If nothing matched via exact path (e.g. AI restructured), fallback to text snippet matching inside page root:
  if(!found.length&&(m.hitElements||[]).length){
   const wanted=m.hitElements.map(h=>h.text).filter(t=>t&&t.length>=3);
   toArray(targetRoot.querySelectorAll('h1,h2,h3,h4,p,li,span,div,td,button')).forEach(el=>{
    if(found.length>=m.hitElements.length)return;
    const t=(el.textContent||'').replace(/\s+/g,' ').trim();
    if(t.length>120) return;
    if(wanted.some(w=>t.includes(w.slice(0,14))))found.push(el);
   });
  }
  return found;
 }

 // ---------- Persistence & Embedding for AI ----------
 // Export markup notes for AI: writes data-ai-target-note onto matched elements + embeds JSON script block + adds protocol rules
 function injectMarkupIntoAiHtml(htmlString){
  const doc=new DOMParser().parseFromString(htmlString,'text/html');
  // Strip any stale markup data/scripts from previous rounds first
  doc.querySelectorAll('script#__wbMarkupNotes,[data-ai-target-note]').forEach(el=>{
   if(el.tagName==='SCRIPT')el.remove();else el.removeAttribute('data-ai-target-note');
  });
  // Remove stale markup protocol comment blocks
  const walker=doc.createTreeWalker(doc,128);
  const rmC=[];let cn;while((cn=walker.nextNode())){if(/页面圈选\/图钉定点批注协议/.test(cn.nodeValue||''))rmC.push(cn)}
  rmC.forEach(n=>n.parentNode&&n.parentNode.removeChild(n));

  const _disUids=new Set();
  try{if(typeof roots!=='undefined'&&roots)roots.forEach(n=>{if(n.getAttribute&&n.getAttribute('data-wb-disabled')==='1')_disUids.add(n.getAttribute('data-wb-uid'))})}catch(_){}
  const active=markNotes.filter(m=>!m.done&&m.text&&m.text.trim()&&!_disUids.has(m.pageUid));
  const detailed=[];

  // First ensure page roots have data-wb-uid matching model
  if(model&&roots){
   roots.forEach((n,idx)=>{
    const uid=n.getAttribute('data-wb-uid')||'';
    if(!uid)return;
    // Match page root in doc by index via detect
    try{
     const rList=detect(doc,rule||'auto').list;
     if(rList[idx]&&!rList[idx].hasAttribute('data-wb-uid'))rList[idx].setAttribute('data-wb-uid',uid);
    }catch(e){}
   });
  }

  active.forEach((m,idx)=>{
   const num=idx+1;
   // Compute pageIndex (1-based current page order)
   let pageIdx1=0;
   if(model&&roots){
    const rIdx=roots.findIndex(r=>r.getAttribute('data-wb-uid')===m.pageUid);
    if(rIdx>=0)pageIdx1=rIdx+1;
    m.pageIndexFallback=rIdx>=0?rIdx:m.pageIndexFallback;
   }
   const targetEls=resolveTargetElementsInModel(m,doc);
   targetEls.forEach(el=>{
    const prev=el.getAttribute('data-ai-target-note');
    const tag=`[定点批注#${num}] ${m.text.trim()}`;
    el.setAttribute('data-ai-target-note',prev?prev+' | '+tag:tag);
   });
   const d=describeMarkPosition(m,m.hitElements||[]);
   detailed.push({
    markNumber:num,
    pageIndex:pageIdx1||null,
    kind:m.kind,
    kindLabel:d.kindTxt,
    position:d.posTxt,
    regionHint:d.sampleTxt,
    matchedElementCount:targetEls.length,
    instruction:m.text.trim()
   });
  });

  // Embed JSON of all markup notes (for workbench reopen & MCP & LLM cross-check)
  // All markNotes (including done, for user history) stored in __wbMarkupNotes
  const sAll=doc.createElement('script');sAll.type='application/json';sAll.id='__wbMarkupNotes';
  sAll.textContent=JSON.stringify(markNotes).replace(/</g,'\\u003c');
  (doc.body||doc.documentElement).appendChild(sAll);

  // Also append active detailed list to __wbPageNotes JSON? Keep separate script block for clarity.
  const sActive=doc.createElement('script');sActive.type='application/json';sActive.id='__wbTargetMarkupTasks';
  sActive.textContent=JSON.stringify(detailed).replace(/</g,'\\u003c');
  (doc.body||doc.documentElement).appendChild(sActive);

  // Add prominent protocol comment for point/area notes right before </head>
  if(detailed.length){
   const nl='\n';
   const pLines=[];
   pLines.push('【页面圈选/图钉定点批注协议 · 定点打击，只改圈中的地方】');
   pLines.push('作者在本课件上使用了图钉、矩形、椭圆或圈画笔标记了 '+detailed.length+' 处需要定点修改的位置。');
   pLines.push('定位规则（双保险，请同时参考）：');
   pLines.push('1. 被圈中的 DOM 元素上已经直接挂好了属性 data-ai-target-note="[定点批注#N] 具体要求"。只修改带此属性的元素，未挂此属性的元素一律不要改动！');
   pLines.push('2. 每处定点批注还标注了所在页码（pageIndex）和页面相对位置（上下左右区域百分比）以及圈内原文，请对照确认，避免改错地方。');
   pLines.push('3. 修改完成后，请移除所有元素上的 data-ai-target-note 属性以及 script#__wbMarkupNotes、script#__wbTargetMarkupTasks（这些是本工作台的临时标记，成品网页不需要）。');
   pLines.push('');
   pLines.push('定点批注明细清单：');
   detailed.forEach(d=>{
    pLines.push(`- 定点批注#${d.markNumber}（第 ${d.pageIndex||'?'} 页 · ${d.kindLabel} · ${d.position}）→ 要求：${d.instruction}（${d.regionHint}）`);
   });
   const cm=doc.createComment(nl+pLines.join(nl).replace(/-->/g,'--＞')+nl);
   if(doc.head)doc.head.appendChild(cm);else doc.documentElement.appendChild(cm);
  }

  return '<!doctype html>\n'+doc.documentElement.outerHTML;
 }

 // When user accepts AI's version in the closed loop, archive all active mark notes as done!
 window.__markupArchiveAndFinalize=function(){
  if(!markNotes.length)return;
  markNotes.forEach(m=>m.done=true);
  scheduleRenderOverlays();refreshPanelIfOpen();
 };

 // ---------- Toolbar & UI wiring ----------
 function setToolMode(mode){
  if(toolMode===mode&&mode!=='off')mode='off';
  closeFloatingEditor();
  toolMode=mode;
  const ids={pin:'mkToolPin',rect:'mkToolRect',ellipse:'mkToolEllipse',lasso:'mkToolLasso',directText:'mkToolDirectText'};
  Object.keys(ids).forEach(k=>{
   const b=$(ids[k]);
   if(b)b.classList.toggle('active',toolMode===k);
  });
  if(toolMode!=='off'){
   const names={pin:'【📍 图钉批注】已开启：在页面上点击要批注的位置打点 · Esc 退出',rect:'【▭ 矩形批注】已开启：在页面上按住拖拽框出区域 · Esc 退出',ellipse:'【◯ 椭圆批注】已开启：在页面上拉出椭圆圈住区域 · Esc 退出',lasso:'【✎ 自由圈画】已开启：按住鼠标画出任意区域 · Esc 退出',directText:'【T 直接改字】已开启：直接单击文字即可就地修改 · Esc 退出'};
   const scope=$('scope');
   if(scope){scope.textContent='标注模式：可在画布上连续标记 · 按 Esc 退出标注工具';scope.style.color='#c85a10'}
  }else{
   const scope=$('scope');
   if(scope){scope.style.color='';scope.style.fontWeight='';scope.onclick=null;scope.style.cursor=''}
   if(window.__setScopeShort)window.__setScopeShort();
  }
  renderOverlays();
 }
 window.__setMarkupTool=setToolMode;
 window.__getMarkupTool=()=>toolMode;

 function injectToolbar(){
  if($('markupBar'))return;
  const style=document.createElement('style');
  style.textContent=[
   '.bar{flex-wrap:nowrap!important;overflow-x:auto!important;overflow-y:hidden!important;scrollbar-width:thin;height:46px!important;min-height:46px!important;max-height:46px!important}',
   '.bar>*{flex:none!important}',
   '.bar button{white-space:nowrap!important;flex:none!important;height:32px!important;min-height:32px!important;padding:0 9px!important;font-size:12.5px!important;line-height:1!important}',
   '.bar .toolset{flex:none!important;display:flex!important;gap:2px!important}',
   '.bar i{flex:none!important;margin:0 3px!important}',
   '#markupBar{display:flex;align-items:center;gap:5px;height:38px;min-height:38px;padding:4px 10px;background:#fbfaf6;border-bottom:1px solid #ece3d3;overflow-x:auto;overflow-y:hidden;flex:none;scrollbar-width:thin}',
   '#markupBar .mkSep{width:1px;height:20px;background:#e8dccb;margin:0 4px;flex:none}',
   '#markupBar .mkToolBtn{height:28px!important;min-height:28px!important;max-height:28px!important;padding:0 10px!important;font-size:12px!important;border-radius:6px;background:#fff;color:#3f554e;border:1px solid #e2dcd2;white-space:nowrap;flex:none;display:inline-flex;align-items:center;justify-content:center;gap:4px;box-sizing:border-box;line-height:1}',
   '#markupBar .mkToolBtn:hover{background:#fff6ea;border-color:#e9b784;color:#a85212}',
   '#markupBar .mkToolBtn.active{background:#ffeedd!important;color:#b84406!important;border-color:#eb9251!important;font-weight:700;box-shadow:inset 0 0 0 1px #eb9251}',
   '#markupBar .mkQuickBtn{height:28px!important;min-height:28px!important;padding:0 9px!important;font-size:11.5px!important;border-radius:6px;background:#fff;border:1px solid #e2dcd2;color:#5e5345;flex:none;white-space:nowrap}',
   '#markupBar .mkQuickBtn:hover{background:#f5efe6}',
   'body.mkBarCollapsed #markupBar{display:flex}',
   '#mkToggleBarBtn.mkOn{background:#fff1e0!important;border-color:#f0b477!important;color:#b8520d!important;font-weight:600}',
   '@media(max-width:1260px){.bar button{padding:0 7px!important;font-size:12px!important}}',
  ].join('\n');
  document.head.appendChild(style);

  // Create second-row markup bar right after main .bar inside .center
  const mainBar=document.querySelector('.center>.bar')||document.querySelector('.bar');
  if(!mainBar)return;

  const mkBar=element('div','');mkBar.id='markupBar';

  const tools=[
   ['directText','mkToolDirectText','T 直接改字','开启后单击文字即可直接改字（按 Esc 退出）'],
   ['pin','mkToolPin','📍 图钉批注','在页面某处点击钉一个批注标记（定点批注，Esc 退出）'],
   ['rect','mkToolRect','▭ 矩形批注','按住鼠标拖出矩形框住一块区域写批注（Esc 退出）'],
   ['ellipse','mkToolEllipse','◯ 椭圆批注','按住鼠标拉出椭圆圈住区域写批注（Esc 退出）'],
   ['lasso','mkToolLasso','✎ 自由圈画','按住鼠标自由画出任意区域（不规则圈选批注，Esc 退出）'],
  ];
  tools.forEach(([mode,id,text,title])=>{
   const b=element('button',text,'mkToolBtn');b.id=id;b.type='button';b.title=title;
   b.onclick=()=>setToolMode(mode);
   mkBar.appendChild(b);
  });

  const sep=document.createElement('span');sep.className='mkSep';
  mkBar.appendChild(sep);


  const bClearAll=element('button','隐藏标记','mkQuickBtn');bClearAll.type='button';
  bClearAll.title='临时隐藏画布上的橙色标记框（不删除批注）';
  bClearAll.id='mkHideOverlayBtn';
  let overlayHidden=false;
  bClearAll.onclick=()=>{
   overlayHidden=!overlayHidden;
   bClearAll.textContent=overlayHidden?'显示标记':'隐藏标记';
   bClearAll.classList.toggle('active',overlayHidden);
   const doc=preview.contentDocument;
   const layer=doc&&doc.getElementById('__wbMarkupLayer');
   if(layer)layer.style.opacity=overlayHidden?'0':'1';
   bClearAll.style.background=overlayHidden?'#eee':'';
  };
  mkBar.appendChild(bClearAll);

  mainBar.after(mkBar);

  // Annotation tool bar is permanently visible (no toggle button by user request).

  // Update active tool button highlight in setToolMode (it looks up ids via $ — now inside #markupBar, works seamlessly)
 }

 // Bind pointer events on preview window for drawing & direct-text-click
 function bindCanvasMarkupEvents(){
  const w=preview.contentWindow,doc=preview.contentDocument;
  if(!w||!doc)return;
  if(w.__markupBound)return;
  w.__markupBound=true;

  // Capture events BEFORE original bindCanvas handlers (original handlers are on w in capture phase too,
  // so check w.__markupBound early or attach with highest priority via svgLayer element events!)
  // Attaching on document in capture phase runs in registration order; since bindCanvas already ran, w's original listeners are already registered!
  // Therefore we ALSO stop propagation at capture on `doc`? Original w listeners are on WINDOW (parent of document).
  // Events bubble/capture order: window(capture) -> document(capture) -> body -> ... -> svgLayer(target) -> ...
  // Original w listener runs BEFORE document! So we MUST wrap original handlers or stop them via window listener registered FIRST.
  // Solution: register on w with capture AND monkey-patch stopImmediatePropagation? Cleaner: in original canvas pointerdown, when tool is active on svgLayer, e.target is svgLayer so hit(e) returns null -> original code does `inspect(null);return` without dragging! Let's verify:
  // Original pointerdown: const el=hit(e); e.preventDefault(); if(!el...){inspect(null);return} -> NO DRAG GESTURE STARTED when clicking svgLayer! Perfect, zero interference!
  w.addEventListener('pointerdown',e=>{
   if(toolMode==='directText'){
    // Single click to edit text directly when directText mode active.
    // Note: preview canvas sits inside a scaled iframe; coordinates passed to beginText must be in MIRROR client coords
    // and we must keep focus inside mirror's contenteditable (beginText focuses editor, but subsequent click events must not blur it).
    const node=e.target&&e.target.closest?e.target.closest('[data-studio-el]'):null;
    if(node&&model){
     e.preventDefault();e.stopImmediatePropagation();
     const itemsArr=items||[];
     const idx=+node.getAttribute('data-studio-el');
     const modelEl=itemsArr[idx];
     if(modelEl&&typeof beginText==='function'){
      // Do NOT call inspect() before beginText if it causes re-render focus steal; beginText handles writing directly.
      beginText(modelEl,e);
      // Ensure focus is truly inside mirror's active contenteditable editor and text is selected so typing replaces cleanly:
      setTimeout(()=>{
       try{
        const docM=preview.contentDocument;
        const ed=docM&&docM.querySelector('[data-studio-writing]');
        if(ed){
         if(docM.defaultView&&docM.defaultView.focus)docM.defaultView.focus();
         ed.focus({preventScroll:true});
         // Place caret / select contents inside editor:
         const range=docM.createRange();range.selectNodeContents(ed);
         const sel=docM.getSelection();if(sel){sel.removeAllRanges();sel.addRange(range)}
        }
       }catch(_){}
      },20);
     }
    }
    return;
   }
   if(toolMode==='off')return;

   e.preventDefault();e.stopImmediatePropagation();e.stopPropagation();
   if(e.button!==0)return;
   if(writing&&typeof finishText==='function')finishText(true);

   // Close any open floating editor
   if(floatingEditor&&!floatingEditor.contains(e.target)){closeFloatingEditor()}

   if(toolMode==='pin'){
    const rp=pointToRel(e.clientX,e.clientY);
    openNewMarkForRegion('pin',{x:rp.x,y:rp.y,w:0,h:0},null);
    return;
   }
   // rect / ellipse / lasso start
   drawing={type:toolMode,x0:e.clientX,y0:e.clientY,cur:{x:e.clientX,y:e.clientY},pts:[{x:e.clientX,y:e.clientY}]};
   renderOverlays();
  },true);

  w.addEventListener('pointermove',e=>{
   if(!drawing)return;
   e.preventDefault();e.stopImmediatePropagation();
   drawing.cur={x:e.clientX,y:e.clientY};
   if(drawing.type==='lasso'){
    const last=drawing.pts[drawing.pts.length-1];
    if(!last||Math.hypot(e.clientX-last.x,e.clientY-last.y)>3)drawing.pts.push({x:e.clientX,y:e.clientY});
   }
   renderOverlays();
  },true);

  const endDraw=e=>{
   if(!drawing)return;
   e.preventDefault();e.stopImmediatePropagation();
   if(e.type==='pointerup'){
    drawing.cur={x:e.clientX,y:e.clientY};
    commitDrawing();
   }else{
    drawing=null;renderOverlays();
   }
  };
  w.addEventListener('pointerup',endDraw,true);
  w.addEventListener('pointercancel',e=>{if(drawing){drawing=null;renderOverlays()}},true);

  // Scroll/zoom/resize repositions overlays relative to page
  w.addEventListener('scroll',()=>scheduleRenderOverlays(),{passive:true});
  w.addEventListener('keydown',e=>{
   if(e.key==='Escape'){closeFloatingEditor();if(toolMode!=='off'){e.preventDefault();e.stopImmediatePropagation();setToolMode('off')}}
  },true);
 }

 // Global Escape to exit tool even if focus is in top document
 window.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&toolMode!=='off'){e.preventDefault();e.stopImmediatePropagation();closeFloatingEditor();setToolMode('off')}
 },true);

 // Hook render / navigate / resize to keep overlays aligned with current page
 if(typeof render==='function'){
  const origRender=render;
  render=function(){
   const r=origRender.apply(this,arguments);
   const prevHereForMark=here;setTimeout(()=>{bindCanvasMarkupEvents();renderOverlays();if(floatingEditor&&here!==prevHereForMark)closeFloatingEditor()},30);
   return r;
  };
 }
 preview.addEventListener('load',()=>{setTimeout(()=>{bindCanvasMarkupEvents();renderOverlays()},80)});

 // Inject markup notes into AI task HTML when exported via exportForAi / saveDocument.
 // Hook __annoSyncOutput so EVERY export path automatically includes point/region annotations for AI!
 if(typeof window.__annoSyncOutput==='function'&&!window.__markupSyncWrapped){
  window.__markupSyncWrapped=true;
  const prevSync=window.__annoSyncOutput;
  window.__annoSyncOutput=function(html,forAi){
   let out=prevSync(html,forAi);
   if(forAi){out=injectMarkupIntoAiHtml(out)}
   else{
    // For ordinary save (not AI task), embed ONLY script#__wbMarkupNotes so reopening restores marks, WITHOUT injecting data-ai-target-note into user's clean saved HTML!
    const d=new DOMParser().parseFromString(out,'text/html');
    d.querySelectorAll('script#__wbMarkupNotes').forEach(x=>x.remove());
    const s=d.createElement('script');s.type='application/json';s.id='__wbMarkupNotes';s.textContent=JSON.stringify(markNotes).replace(/</g,'\\u003c');
    (d.body||d.documentElement).appendChild(s);
    out='<!doctype html>\n'+d.documentElement.outerHTML;
   }
   return out;
  };
 }

 // Also hook into wb_loop.js buildTaskHtmlForAi (which calls __annoSyncOutput(html,true) -> our wrapper runs! Perfect).

 // Add 「定点/圈选批注」 section into notes tab panel so user can see & edit all marks of current page in a list
 function buildMarkSectionInNotesPanel(){
  const box=$('wbNotesPanel');const oldSec=$('wbMarkupSection');if(oldSec)oldSec.remove();if(!box||activeTabIsNotes()===false)return;
  const hereUid=getHereUid();
  const myMarks=markNotes.filter(m=>m.pageUid===hereUid);
  if(!myMarks.length)return;

  const sec=element('div','','wbCardBox');sec.id='wbMarkupSection';
  sec.style.cssText='border-color:#f3c99d;background:#fffdf9';
  sec.appendChild(element('h3',`🎯 本页定点/圈选批注（${myMarks.filter(m=>!m.done).length} 条待处理）`));
  myMarks.forEach((m,idx)=>{
   const row=element('div','wbMarkItem'+(m.done?' done':''));
   row.style.cssText+='';
   const line1=element('div','','');
   line1.style.cssText='display:flex;justify-content:space-between;align-items:center;font-size:11.5px;color:#8c5418;margin-bottom:4px;font-weight:600';
   const kindTag={pin:'📍 图钉',rect:'▭ 矩形',ellipse:'◯ 椭圆',lasso:'✎ 圈画'}[m.kind]||'标注';
   line1.appendChild(element('span',`${kindTag} #${idx+1}${m.done?' · 已完成':''} · 圈住 ${m.hitCount||0} 个元素`));
   const btns=element('span','','');
   btns.style.cssText='display:flex;gap:5px';
   const bEdit=button('改',()=>editMarkInline(idx,myMarks),'');bEdit.type='button';
   bEdit.style.cssText='padding:1px 7px;font-size:11px;height:22px;min-height:22px';
   const bDel=button('×',()=>{
    mutateMarkNotes('删除定点批注',()=>{markNotes=markNotes.filter(x=>x.id!==m.id)});
    renderOverlays();refreshPanelIfOpen();
   });bDel.type='button';bDel.title='删除这条标注';
   bDel.style.cssText='padding:0 6px;font-size:12px;height:22px;min-height:22px;color:#b3402e';
   btns.append(bEdit,bDel);
   line1.appendChild(btns);
   row.appendChild(line1);
   row.appendChild(element('div',m.text||'（未填写批注文字）','sub')).style.cssText='font-size:12px;color:#2a4b43;line-height:1.5;white-space:pre-wrap';
   row.onclick=e=>{if(e.target.closest('button'))return;editMarkInline(idx,myMarks)};
   sec.appendChild(row);
  });
  const tip=element('p','小技巧：图钉点在具体文字上、或用小框只圈住要改的那几行字，AI 修改最精准。点画布上的橙色标记可直接编辑。','wbHint');
  tip.style.cssText='font-size:11px;color:#86694b;margin-top:8px;line-height:1.5';
  sec.appendChild(tip);

  // Insert before the first 本页 card (the bordered one) or after top cards (position 3)
  const cards=box.querySelectorAll('.wbCardBox');
  if(cards.length>=3)cards[2].before(sec);else box.appendChild(sec);
 }

 function activeTabIsNotes(){return document.body.classList.contains('wbNotesMode')}

 function editMarkInline(idx,myMarks){
  const m=myMarks[idx];if(!m)return;
  const box=ask(`编辑定点批注 #${idx+1}`,({pin:'图钉位置',rect:'矩形框选区域',ellipse:'椭圆圈选区域',lasso:'自由圈画区域'}[m.kind])+'内包含 '+ (m.hitCount||0)+' 个元素。修改批注内容：','保存',()=>{
   if(!ta.value.trim())throw Error('批注内容不能为空');
   mutateMarkNotes('编辑定点批注',()=>{m.text=ta.value.trim();m.done=false});
   renderOverlays();refreshPanelIfOpen();
  });
  const ta=element('textarea');ta.value=m.text||'';ta.style.cssText='width:100%;min-height:90px;margin-top:10px;font-size:13px';
  box.appendChild(ta);ta.focus();
 }
 window.__markupRenderSection=buildMarkSectionInNotesPanel;
 function refreshPanelIfOpen(){
  if(activeTabIsNotes()&&window.__refreshAnnoPanelFull)window.__refreshAnnoPanelFull();
 }
 window.__markupRefreshNotesPanel=refreshPanelIfOpen;

 // Hook drawNotesPanelContent via MutationObserver on #wbNotesPanel? Instead expose clean hook:
 // Wrap window.__refreshAnnoPanelFull called by wb_annotations at the end of drawNotesPanelContent.
 bindMarkupPersistence();


 // ---- Hard-fix 3-column layout to Flexbox (eliminates CSS Grid column mismatch & right-panel overlap) ----
 (function applyFlexMainLayout(){
  if(document.getElementById('__flexMainLayoutCss'))return;
  const st=document.createElement('style');st.id='__flexMainLayoutCss';
  st.textContent=`
   body:not(.home) main{
    display:flex!important;
    flex-direction:row!important;
    flex:1 1 0!important;
    min-height:0!important;
    width:100%!important;
    position:relative!important;
    grid-template-columns:none!important;
   }
   body:not(.home) main > .left{
    flex:0 0 clamp(218px,17.5vw,270px)!important;
    width:clamp(218px,17.5vw,270px)!important;
    min-width:0!important;
    max-width:270px!important;
   }
   body:not(.home) main > .center{
    flex:1 1 0!important;
    min-width:0!important;
    width:auto!important;
    position:relative!important;
   }
   body:not(.home) main > .right{
    flex:0 0 clamp(260px,21.5vw,320px)!important;
    width:clamp(260px,21.5vw,320px)!important;
    min-width:0!important;
    max-width:320px!important;
    overflow:hidden!important;
    box-sizing:border-box!important;
    display:flex!important;
    flex-direction:column!important;
   }
   /* Sidebar visibility by clean body classes (replaces grid hacks) */
   body:not(.home) body.nav main,
   body:not(.home) body.nav.zen main{grid-template-columns:none!important}
   body:not(.home).leftHidden main > .left{display:none!important}
   body:not(.home).rightHidden main > .right{display:none!important}
   /* Legacy class fallback */
   body:not(.home).nav:not(.zen) main > .left{display:none!important}
   body:not(.home).zen main > .right{display:none!important}

   /* Right panel top row MUST stay strictly inside .right bounds, never overflow left/right */
   .right > .row{
    position:relative!important;
    width:100%!important;
    max-width:100%!important;
    box-sizing:border-box!important;
    margin:0!important;
    overflow:hidden!important;
    flex:0 0 auto!important;
   }
   #wbTabs{
    width:100%!important;
    max-width:100%!important;
    min-width:0!important;
    box-sizing:border-box!important;
   }
   #wbTabs button{
    min-width:0!important;
    overflow:hidden!important;
    text-overflow:ellipsis!important;
    white-space:nowrap!important;
    max-width:100%!important;
   }
   .right .scroll{width:100%!important;max-width:100%!important;box-sizing:border-box!important}
  `;
  document.head.appendChild(st);
 })();

 // Update panel toggle functions to use explicit body classes leftHidden / rightHidden (no CSS grid dependency)
 window.setLeftPanelVisible=function(show){
  if(show)document.body.classList.remove('leftHidden','nav');
  else document.body.classList.add('leftHidden');
  [20,80,180,300].forEach(ms=>setTimeout(()=>{if(typeof resize==='function')resize()},ms));
 };
 window.setRightPanelVisible=function(show){
  if(show)document.body.classList.remove('rightHidden','zen');
  else document.body.classList.add('rightHidden','zen');
  [20,80,180,300].forEach(ms=>setTimeout(()=>{if(typeof resize==='function')resize()},ms));
 };
 window.toggleLeftPanelClean=function(){
  const isHidden=document.body.classList.contains('leftHidden')||getComputedStyle(document.querySelector('.left')).display==='none';
  window.setLeftPanelVisible(isHidden);
 };
 window.toggleRightPanelClean=function(){
  const isHidden=document.body.classList.contains('rightHidden')||getComputedStyle(document.querySelector('.right')).display==='none';
  window.setRightPanelVisible(isHidden);
 };



 // ---- MASTER Toolbar & Panel Layout (clean absolute positioning: zero overlap, zero scrollbar, zero duplicate text) ----
 (function applyMasterToolbarCss(){
  if(document.getElementById('__masterToolbarCss'))return;
  const st=document.createElement('style');st.id='__masterToolbarCss';
  st.textContent=[
   /* Authoritative Flex main columns */
   'body:not(.home) main{display:flex!important;flex-direction:row!important;width:100%!important;flex:1 1 0!important;min-height:0!important;grid-template-columns:none!important;position:relative!important}',
   'body:not(.home) main > .left{flex:0 0 clamp(218px,17.5vw,270px)!important;width:clamp(218px,17.5vw,270px)!important;min-width:0!important;max-width:270px!important}',
   'body:not(.home) main > .center{flex:1 1 0%!important;min-width:0!important;width:auto!important;position:relative!important}',
   'body:not(.home) main > .right{flex:0 0 clamp(260px,21.5vw,320px)!important;width:clamp(260px,21.5vw,320px)!important;min-width:0!important;max-width:320px!important;overflow:hidden!important;display:flex!important;flex-direction:column!important;box-sizing:border-box!important}',
   'body.leftHidden main > .left,body.nav:not(.zen) main > .left{display:none!important}',
   'body.rightHidden main > .right,body.zen main > .right{display:none!important}',

   /* Main bar: clean flexbox container (zero overlap between left tools and right tools at any width) */
   '.center>.bar{display:flex!important;flex-direction:row!important;align-items:center!important;justify-content:space-between!important;position:relative!important;width:100%!important;max-width:100%!important;height:44px!important;min-height:44px!important;max-height:44px!important;padding:0 8px!important;margin:0!important;gap:6px!important;overflow:hidden!important;box-sizing:border-box!important;background:#fff}',
   '.center>.bar .barLeftTools{position:static!important;flex:1 1 auto!important;min-width:0!important;max-width:none!important;height:30px!important;display:flex!important;align-items:center!important;gap:3px!important;flex-wrap:nowrap!important;overflow-x:auto!important;overflow-y:hidden!important;scrollbar-width:none!important;-ms-overflow-style:none!important}',
   '.center>.bar .barLeftTools::-webkit-scrollbar{display:none!important;width:0!important;height:0!important}',
   '.center>.bar .barRightTools{position:static!important;height:30px!important;width:auto!important;display:flex!important;align-items:center!important;gap:4px!important;flex:none!important;margin:0!important;padding:0 0 0 6px!important;border-left:1px solid #dfe9e4!important;background:#fff!important;z-index:5!important}',
   '.center>.bar button{float:none!important;height:30px!important;min-height:30px!important;max-height:30px!important;font-size:12px!important;padding:0 7px!important;margin:0!important;line-height:1!important;white-space:nowrap!important;flex:none!important;display:inline-flex!important;align-items:center!important;justify-content:center!important;box-sizing:border-box!important}',
   '.center>.bar button svg.icon{width:15px!important;height:15px!important;flex:none!important}',
   '.center>.bar i{display:block!important;width:1px!important;height:18px!important;margin:0 2px!important;flex:none!important}',
   '.center>.bar #menu{width:28px!important;padding:0!important}',
   '.center>.bar #exportForAiBtn{font-size:12px!important;padding:0 8px!important}',
   /* Disable ALL pseudo-element text on buttons (prevents double 右栏 / 导出AI labels) */
   '.center>.bar button::before,.center>.bar button::after{content:none!important;display:none!important}',

   /* Second-row markup bar: clean single row, scrolls horizontally only if very narrow */
   '#markupBar{display:flex!important;flex-direction:row!important;align-items:center!important;flex-wrap:nowrap!important;width:100%!important;max-width:100%!important;height:36px!important;min-height:36px!important;max-height:36px!important;padding:0 8px!important;margin:0!important;gap:4px!important;overflow-x:auto!important;overflow-y:hidden!important;scrollbar-width:none!important;box-sizing:border-box!important;background:#fbfaf5!important;border-bottom:1px solid #eee5d6!important;position:relative!important}',
   '#markupBar .mkToolBtn{height:26px!important;min-height:26px!important;max-height:26px!important;font-size:11.5px!important;padding:0 9px!important;flex:none!important}',
   '#markupBar .mkSep{flex:none!important;height:18px!important;margin:0 4px!important}',
   '#markupBar #mkHideOverlayBtn{margin-left:auto!important;height:26px!important;min-height:26px!important;font-size:11px!important;padding:0 9px!important;flex:none!important}',
   'body.mkBarCollapsed #markupBar{display:flex!important}',

   /* Left panel header: single-line nowrap */
   '.left>.row h2{white-space:nowrap!important;font-size:14px!important}',
   '.left>.row{flex-wrap:nowrap!important}',
   '#btnCloseLeftBar{display:none!important}',

   /* Right panel header strictly inside right panel */
   '.right>.row{width:100%!important;max-width:100%!important;box-sizing:border-box!important;margin:0!important;padding:10px 12px 9px!important;overflow:hidden!important;flex:none!important}',
   '#wbTabs{width:100%!important;max-width:100%!important;box-sizing:border-box!important}'
  ].join('\\n');
  document.head.appendChild(st);
 })();

 // Unified left/right panel visibility with clean classes (compatible with CSS above)
 window.setLeftPanelVisible=function(show){
  document.body.classList.toggle('leftHidden',!show);
  if(show)document.body.classList.remove('nav');
  else document.body.classList.add('nav');
  [20,80,180].forEach(ms=>setTimeout(()=>{if(typeof resize==='function')resize()},ms));
 };
 window.setRightPanelVisible=function(show){
  document.body.classList.toggle('rightHidden',!show);
  if(show)document.body.classList.remove('zen');
  else document.body.classList.add('zen');
  [20,80,180].forEach(ms=>setTimeout(()=>{if(typeof resize==='function')resize()},ms));
 };
 window.toggleLeftPanelClean=function(){
  const shown=(function(){const l=document.querySelector('.left');return !!(l&&getComputedStyle(l).display!=='none'&&l.getBoundingClientRect().width>0)})();
  window.setLeftPanelVisible(!shown);
 };
 window.toggleRightPanelClean=function(){
  const shown=(function(){const r=document.querySelector('.right');return !!(r&&getComputedStyle(r).display!=='none'&&r.getBoundingClientRect().width>0)})();
  window.setRightPanelVisible(!shown);
 };
 (function bindCleanPanelToggles(){
  const bind=()=>{
   const m=$('menu'),p=$('props');
   if(m){m.onclick=(e)=>{if(e&&e.stopImmediatePropagation)e.stopImmediatePropagation();window.toggleLeftPanelClean()};m.title='收起 / 展开左侧页面栏 (Ctrl+B)'}
   if(p){p.onclick=(e)=>{if(e&&e.stopImmediatePropagation)e.stopImmediatePropagation();window.toggleRightPanelClean()};p.title='收起 / 展开右侧栏 (Ctrl+Shift+B)'}
  };
  bind();setTimeout(bind,200);
  window.addEventListener('keydown',e=>{
   if(e.ctrlKey&&!e.altKey&&(e.key||'').toLowerCase()==='b'&&model){
    e.preventDefault();e.stopImmediatePropagation();
    if(e.shiftKey)window.toggleRightPanelClean();else window.toggleLeftPanelClean();
   }
  },true);
 })();

 // Fix annotation tool toggle highlight without relying on old style overrides
 (function fixAnimButtonLabel(){
  const sync=()=>{
   const b=$('btnAnimToggle');if(!b)return;
   const paused=b.classList.contains('paused');
   const want=paused?'播放':'暂停';
   if(!b.textContent.includes(want)){b.textContent=paused?'▶ 播放':'⏸ 暂停'}
  };
  setInterval(sync,800);
 })();

 // Execute main toolbar button grouping & clean labels (after master CSS is injected)
 (function groupMainBarButtonsNow(){
  const mainBar=document.querySelector('.center>.bar');
  if(!mainBar)return;
  if(!mainBar.querySelector('.barLeftTools')||!mainBar.querySelector('.barRightTools')){
   const leftWrap=document.createElement('div');leftWrap.className='barLeftTools';
   const rightWrap=document.createElement('div');rightWrap.className='barRightTools';
   Array.from(mainBar.children).forEach(ch=>{
    if(ch.id==='run'||ch.id==='props')rightWrap.appendChild(ch);
    else leftWrap.appendChild(ch);
   });
   mainBar.replaceChildren(leftWrap,rightWrap);
  }
  // Remove any legacy buttons
  mainBar.querySelectorAll('#mkToggleBarBtn').forEach(el=>el.remove());
  // Ensure #exportForAiBtn lives inside .barLeftTools (never floating between absolute left/right groups)
  const aiExpBtn=$('exportForAiBtn');
  if(aiExpBtn&&aiExpBtn.parentElement===mainBar){const lg=mainBar.querySelector('.barLeftTools');if(lg)lg.appendChild(aiExpBtn);}

  const setBtn=(id,ic,txt,title)=>{
   const b=$(id);if(!b)return;
   b.innerHTML='';
   if(ic)icon(b,ic);
   if(txt)b.appendChild(document.createTextNode(txt));
   if(title)b.title=title;
  };
  setBtn('menu','sidebar','','收起 / 展开左侧页面栏 (Ctrl+B)');
  setBtn('undo','undo','','撤销 (Ctrl+Z)');
  setBtn('redo','redo','','重做 (Ctrl+Shift+Z)');
  setBtn('newText','text','文字','添加文字对象');
  setBtn('newImage','image','图片','添加图片');
  setBtn('source','code','源码','编辑 HTML 源码');
  setBtn('btnAnimToggle','play','暂停','暂停 / 播放画布动画（不影响导出）');
  setBtn('runDynamic','play','运行','运行动态页脚本');
  setBtn('exportForAiBtn','download','导出给AI','导出给AI：将你写的批注与定点圈选打包进 HTML 交给 AI，你只说一句「开始」');
  setBtn('run','play','预览','预览网页');
  setBtn('props','panel','右栏','收起 / 展开右侧栏 (Ctrl+Shift+B)');

  // Bind clean click handlers
  if($('menu'))$('menu').onclick=(e)=>{e&&e.stopImmediatePropagation();window.toggleLeftPanelClean()};
  if($('props'))$('props').onclick=(e)=>{e&&e.stopImmediatePropagation();window.toggleRightPanelClean()};
  if($('btnAnimToggle')){
   $('btnAnimToggle').onclick=(e)=>{
    e&&e.stopImmediatePropagation();
    const b=$('btnAnimToggle');
    const wasPaused=b.classList.contains('paused')||b.textContent.includes('播放');
    const nextPaused=!wasPaused;
    b.classList.toggle('paused',nextPaused);
    if(window.__pauseCanvasAnims)window.__pauseCanvasAnims(nextPaused);
    b.textContent=nextPaused?'▶ 播放':'⏸ 暂停';
    note(nextPaused?'已暂停画布动画（编辑更流畅）':'已恢复画布动画播放');
   };
  }

  // Mouse wheel horizontal scrolling on left group (only if overflow occurs)
  const lw=mainBar.querySelector('.barLeftTools');
  if(lw&&!lw.__wBound){lw.__wBound=true;lw.addEventListener('wheel',e=>{if(e.deltaY&&!e.ctrlKey){const o=lw.scrollLeft;lw.scrollLeft+=e.deltaY;if(lw.scrollLeft!==o)e.preventDefault()}},{passive:false})}
 })();


 // Inject final authoritative stylesheet LAST in document order so cascade order always favors it
 (function injectLastWinningStyles(){
  const put=()=>{
   let st=document.getElementById('__ultimateToolbarCss');
   if(!st){st=document.createElement('style');st.id='__ultimateToolbarCss';}
   st.textContent=`
    .center>.bar{display:flex!important;flex-direction:row!important;align-items:center!important;justify-content:space-between!important;position:relative!important;overflow:hidden!important;height:44px!important;min-height:44px!important;max-height:44px!important;padding:0 8px!important;gap:6px!important}
    .center>.bar .barLeftTools{position:static!important;flex:1 1 auto!important;min-width:0!important;max-width:none!important;margin:0!important;display:flex!important;flex-wrap:nowrap!important;height:30px!important;align-items:center!important;gap:3px!important;overflow-x:auto!important;overflow-y:hidden!important;float:none!important;scrollbar-width:none!important}
    .center>.bar .barRightTools{position:static!important;flex:none!important;margin:0!important;width:auto!important;min-width:0!important;height:30px!important;padding:0 0 0 6px!important;display:flex!important;flex-direction:row!important;align-items:center!important;gap:4px!important;border-left:1px solid #dfe9e4!important;background:#fff!important;z-index:2!important;box-shadow:none!important}
    .center>.bar .barRightTools button{font-size:12px!important;padding:0 8px!important;height:30px!important;min-height:30px!important}
    .center>.bar .barLeftTools button{font-size:12px!important;padding:0 6px!important;height:30px!important;min-height:30px!important;gap:4px!important}
    .center>.bar .barLeftTools #menu,.center>.bar .barLeftTools #undo,.center>.bar .barLeftTools #redo{width:28px!important;padding:0!important}
    .center>.bar .barLeftTools #btnLocatePage{padding:0 7px!important}
    #exportForAiBtn{min-width:0!important;width:auto!important;height:30px!important;max-height:30px!important;padding:0 8px!important;font-size:12px!important;flex:none!important}
    #markupBar{overflow-x:auto!important;overflow-y:hidden!important;height:36px!important;max-height:36px!important;padding:0 8px!important;gap:4px!important;scrollbar-width:none!important}
    #markupBar .mkToolBtn{font-size:11.5px!important;padding:0 8px!important}
    #markupBar #mkHideOverlayBtn{margin-left:auto!important;font-size:11px!important;padding:0 7px!important;flex:none!important}
    @media(max-width:1280px){
     .center>.bar .barLeftTools{gap:2px!important}
     .center>.bar .barLeftTools button{font-size:11.5px!important;padding:0 5px!important;gap:3px!important}
     #markupBar .mkToolBtn{font-size:11px!important;padding:0 6px!important}
     #markupBar #mkHideOverlayBtn{font-size:10.5px!important;padding:0 6px!important}
    }
    @media(max-width:1060px){
     #markupBar .mkToolBtn{font-size:10.5px!important;padding:0 5px!important}
    }
    /* Hide scrollbar chrome cleanly without hiding toolbars */
    .bar::-webkit-scrollbar,.barLeftTools::-webkit-scrollbar,#markupBar::-webkit-scrollbar,#pages::-webkit-scrollbar:horizontal{display:none!important;width:0!important;height:0!important}
    .mkSep{display:none!important}
    .bar,.barLeftTools,#markupBar{scrollbar-width:none!important}
   `;
   document.documentElement.appendChild(st); // Appending to <html> root (after body) gives highest DOM order
  };
  put();setTimeout(put,100);setTimeout(put,500);
 })();

 // Ensure markup label and hint text are always present and visible

 // Distinct vector icons for every tool button in markup bar
 (function applyDistinctToolIcons(){
  const svgWrap = inner => '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" style="flex:none;display:inline-block">' + inner + '</svg>';
  // Cohesive, carefully proportioned vector line icons
  const ICONS={
   // Text cursor (I-beam with subtle selection caret & T-bar)
   mkToolDirectText: svgWrap('<path d="M6 4h8M10 4v16M6 20h8"/><path d="M16.5 12h5M19 9.5V14.5" stroke-width="1.6"/>'),
   // Classic map-pin teardrop with inner circle
   mkToolPin: svgWrap('<path d="M12 21.5s6.8-6.2 6.8-11.3a6.8 6.8 0 1 0-13.6 0C5.2 15.3 12 21.5 12 21.5z"/><circle cx="12" cy="10" r="2.5"/>'),
   // Clean rounded rectangle frame with small top-left square anchor handle (signals frame/draw box)
   mkToolRect: svgWrap('<rect x="4" y="5" width="16" height="14" rx="2"/><rect x="2.2" y="3.2" width="3.6" height="3.6" rx="0.8" fill="currentColor" stroke="none"/><rect x="18.2" y="17.2" width="3.6" height="3.6" rx="0.8" fill="currentColor" stroke="none"/>'),
   // Clean ellipse with small oval centerpoint accent
   mkToolEllipse: svgWrap('<ellipse cx="12" cy="12" rx="9" ry="6.5"/><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"/>'),
   // Elegant smooth bezier lasso loop with curling tail and small loop node dot
   mkToolLasso: svgWrap('<path d="M12 19l7-7 3 3-7 7-3-3z"/><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z"/><path d="M2 2l7.586 7.586"/><circle cx="11" cy="11" r="2"/>'),
   // Refined eye icon for hiding/showing marks
   mkHideOverlayBtn: svgWrap('<path d="M2.2 12s3.6-6.2 9.8-6.2 9.8 6.2 9.8 6.2-3.6 6.2-9.8 6.2S2.2 12 2.2 12z"/><circle cx="12" cy="12" r="2.7"/>'),
  };
  const CLEAN_LABELS={mkToolPin:'图钉批注',mkToolRect:'矩形批注',mkToolEllipse:'椭圆批注',mkToolLasso:'自由圈画',mkToolDirectText:'直接改字'};
  const apply=()=>{
   Object.keys(ICONS).forEach(id=>{
    const b=document.getElementById(id);if(!b)return;
    let txt;
    if(id==='mkHideOverlayBtn'){
     const tmp=document.createElement('span');tmp.innerHTML=b.innerHTML;
     tmp.querySelectorAll('svg').forEach(x=>x.remove());
     txt=tmp.textContent.trim()||'隐藏标记';
    }else{
     txt=CLEAN_LABELS[id];
    }
    b.innerHTML=ICONS[id]+'<span>'+txt+'</span>';
    b.style.gap='6px';
   });
  };
  apply();setTimeout(apply,200);
 })();


 // Initial setup on startup
 injectToolbar();
 setTimeout(()=>{injectToolbar();bindCanvasMarkupEvents();renderOverlays()},300);
 setInterval(()=>{ensureSvgLayer();if(toolMode==='off'){/* keep overlays synced after zoom */}},2000);

 // Expose API for tests & external use
 window.__markupApi={
  setTool:setToolMode,
  getTool:()=>toolMode,
  getNotes:()=>markNotes,
  addMarkAtRel:(kind,rel,text,pts)=>{
   const hitEls=elementsInRegion(kind==='lasso'?'rect':kind,rel,pts);
   const m={id:genId(),kind,pageUid:getHereUid(),rel,pts:pts||null,text,done:false,hitCount:hitEls.length,hitElements:hitEls.map(h=>({tag:h.tag,className:h.className,text:h.textSnippet})),targetPaths:hitEls.map(h=>elementPathInHere(h._el)),ts:Date.now()};
   mutateMarkNotes('添加定点批注',()=>{markNotes.push(m)});
   renderOverlays();refreshPanelIfOpen();if(typeof update==='function')update();
   return m.id;
  },
  deleteMark:(id)=>{mutateMarkNotes('删除定点批注',()=>{markNotes=markNotes.filter(x=>x.id!==id)});renderOverlays();refreshPanelIfOpen()},
  archiveAllDone:()=>{window.__markupArchiveAndFinalize()},
  exportWithMarkup:(html,forAi)=>injectMarkupIntoAiHtml(html),
  injectAiHtml:(html)=>injectMarkupIntoAiHtml(html),
  renderOverlays,
 };
})();
