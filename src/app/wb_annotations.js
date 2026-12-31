/* ===================== Page Annotations (批注给 AI 修改/生成) ===================== */
(()=>{
 const ANN_COMMENT_RE=/<!--\s*WB-ANNOTATIONS:([A-Za-z0-9+/=\s]+?)\s*-->/;

 // Per-page store keyed by persistent pageId (data-wb-pageid or fallback generated uid attached to model node).
 let pageNotes=new Map(); // key = pageUid (string) -> {pageId, intent: 'modify'|'redesign'|'generate', notes:[{id,text,done,ts}], general:string, updatedAt}
 let docInstruction='';   // 整体修改要求（应用到整份文档）
 let activeTab='object';  // 'object' | 'notes'
 let uidSeq=1;

 // Persistent per-node page UID: stored as attribute data-wb-uid in model HTML (invisible, harmless, survives reorder/export/save)
 function ensureUid(node){
  if(!node)return '';
  let id=node.getAttribute('data-wb-uid');
  if(!id){
   // Read from embedded annotations first if present? Node-level data-wb-uid persists naturally in HTML!
   id='pg_'+Date.now().toString(36)+'_'+(uidSeq++)+'_'+Math.random().toString(36).slice(2,6);
   try{node.setAttribute('data-wb-uid',id)}catch(_){}
  }
  return id;
 }

 function ensureAllUids(){
  if(!model||!roots)return;
  roots.forEach(n=>ensureUid(n));
 }

 function getNoteEntry(node,create=false){
  const uid=ensureUid(node);
  if(!pageNotes.has(uid)){
   if(!create)return null;
   pageNotes.set(uid,{uid,intent:node&&node.__isNewGenerated?'generate':'modify',notes:[],updatedAt:Date.now()});
  }
  return pageNotes.get(uid);
 }

 // Migrate annotations cleanly on loadHtmlCore by reading embedded JSON in doc or data-wb-notes map in HTML
 function loadNotesFromDoc(doc){
  pageNotes=new Map();docInstruction='';
  // Method A: embedded <script id="__wbPageNotes" type="application/json">
  let embedded=null;
  try{
   const el=doc.querySelector('script#__wbPageNotes[type="application/json"]');
   if(el)embedded=JSON.parse(el.textContent||'{}');
  }catch(_){}
  if(!embedded||!embedded.pages){
   // Method B: HTML comment WB-ANNOTATIONS:<base64> inside html
   try{
    const walker=doc.createTreeWalker(doc,128); // NodeFilter.SHOW_COMMENT
    let cn;
    while((cn=walker.nextNode())){
     const m=ANN_COMMENT_RE.exec(cn.nodeValue||'');
     if(m){
      const b64=m[1].replace(/\s+/g,'');
      const bin=atob(b64);
      const bytes=new Uint8Array(bin.length);
      for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);
      const txt=new TextDecoder('utf-8').decode(bytes);
      embedded=JSON.parse(txt);
      if(embedded)break;
     }
    }
   }catch(e){console.warn('Failed to read embedded annotations',e)}
  }
  if(embedded){
   docInstruction=String(embedded.docInstruction||'');
   if(embedded.pages&&Array.isArray(embedded.pages)){
    embedded.pages.forEach(p=>{
     if(p&&p.uid){
      pageNotes.set(p.uid,{
       uid:p.uid,
       intent:['modify','redesign','generate'].includes(p.intent)?p.intent:'modify',
       notes:Array.isArray(p.notes)?p.notes.filter(n=>n&&typeof n.text==='string').map(n=>({id:String(n.id||Math.random().toString(36).slice(2,9)),text:n.text,done:!!n.done,ts:n.ts||Date.now()})):[],
       updatedAt:p.updatedAt||Date.now()
      });
     }
    });
   }
  }
  // Also migrate any inline data-wb-note attribute from older docs
  if(doc.body){
   doc.body.querySelectorAll('[data-wb-note]').forEach(el=>{
    const txt=el.getAttribute('data-wb-note');
    if(txt){const ent=getNoteEntry(el,true);if(!ent.notes.some(n=>n.text===txt))ent.notes.push({id:'m'+Math.random().toString(36).slice(2,8),text:txt,done:false,ts:Date.now()})}
   });
  }
 }

 // Export: embed annotations into HTML output so LLM sees them (and browser users don't).
 // Embedding format:
 //  1. JSON data island <script id="__wbPageNotes" type="application/json">{...}<\/script> (used by workbench on reopen)
 //  2. HTML comment <!-- AI-PAGE-INSTRUCTIONS ... --> right before </head> or at start of body with rich LLM-readable instructions!
 function embedNotesIntoHTML(html,forAi=false){
  ensureAllUids();
  const items=buildStructuredAnnotationList();

  // Strip old embedded script/comments from html string before appending fresh ones
  // Parse via DOMParser on a detached doc for safety
  const doc=new DOMParser().parseFromString(html,'text/html');
  doc.querySelectorAll('script#__wbPageNotes,style[data-wb-anno-badge]').forEach(e=>e.remove());

  const disabledPageIds=new Set();
  try{roots.forEach(n=>{if(n.getAttribute&&n.getAttribute('data-wb-disabled')==='1')disabledPageIds.add(n.getAttribute('data-wb-uid'))})}catch(_){}
  const payloadPages=forAi
   ? items.map(p=>({pageIndex:p.pageIndex,pageId:p.pageId,intent:disabledPageIds.has(p.pageId)?'keep':p.intent,disabled:disabledPageIds.has(p.pageId)||undefined,notes:disabledPageIds.has(p.pageId)?[]:p.activeNotes.map(t=>({text:t,done:false})),activeNotes:disabledPageIds.has(p.pageId)?[]:p.activeNotes}))
   : items;
  const payload={
   version:1,
   generator:'课件工作台',
   exportedAt:new Date().toISOString(),
   pageCount:roots.length,
   docInstruction:docInstruction||'',
   pages:payloadPages,
  };
  const jsonText=JSON.stringify(payload,null,2).replace(/</g,'\\u003c');
  const s=document.createElement('script');s.type='application/json';s.id='__wbPageNotes';s.textContent=jsonText;
  doc.body.appendChild(s);

  // Keep a tiny readable summary comment in head for quick human inspection (main zero-prompt protocol is added by wb_loop)
  const commentNode=doc.createComment(' 本文件包含「课件工作台」页面批注数据（见 __wbPageNotes JSON）。通过工作台「导出给 AI 修改」可生成完整自解释任务包。 ');
  if(doc.head)doc.head.insertBefore(commentNode,doc.head.firstChild);

  // Serialize cleanly
  return '<!doctype html>\n'+doc.documentElement.outerHTML;
 }

 function stripNotesFromLiveModel(){
  // Ensure live preview/model doesn't display any visual badges (annotations live in data/script, not visual clutter)
  return;
 }

 // Build page-by-page structured items in current page order.
 function buildStructuredAnnotationList(){
  ensureAllUids();
  const result=[];
  roots.forEach((node,idx)=>{
   const ent=pageNotes.get(node.getAttribute('data-wb-uid'));
   const hasContent=ent&&(ent.notes.length>0||(ent.intent&&ent.intent!=='modify'));
   const summary=(cleanText(node)||'').slice(0,80);
   const activeNotesList=hasContent?ent.notes.filter(n=>!n.done):[];
   const effIntent=(hasContent&&(ent.intent==='generate'||activeNotesList.length>0))?(ent.intent||'modify'):'keep';
   result.push({
    pageIndex:idx+1,
    pageId:node.getAttribute('data-wb-uid')||'',
    tag:node.tagName?node.tagName.toLowerCase():'div',
    selectorClass:node.className&&typeof node.className==='string'?node.className.slice(0,80):'',
    pageTitle:pageTitle(node).slice(0,60),
    currentTextSummary:summary,
    status:effIntent==='keep'?'keep':(effIntent==='generate'?'generate':(effIntent==='redesign'?'redesign':'modify')),
    intent:effIntent,
    notes:hasContent?ent.notes.map(n=>({text:n.text,done:!!n.done})):[],
    activeNotes:activeNotesList.map(n=>n.text),
   });
  });
  return result;
 }

 function activePendingCount(){
  let c=0;
  pageNotes.forEach(ent=>{c+=ent.notes.filter(n=>!n.done).length;if(ent.intent==='generate')c+=0});
  // Count generate pages too
  roots.forEach(node=>{
   const ent=pageNotes.get(node.getAttribute('data-wb-uid'));
   if(ent&&ent.intent==='generate')c++;
  });
  return c;
 }

 function countPagesWithNotes(){
  let c=0;
  roots.forEach(node=>{
   const ent=pageNotes.get(node.getAttribute('data-wb-uid'));
   if(ent&&(ent.intent==='generate'||ent.notes.some(n=>!n.done)))c++;
  });
  return c;
 }

 function buildLlmMarkdown(forCopy=true){
  const list=buildStructuredAnnotationList();
  const lines=[];
  lines.push('# 课件修改与生成任务单（由「课件工作台」导出）');
  lines.push('');
  lines.push('## 给大模型的执行要求（重要，请严格遵守）');
  lines.push('');
  lines.push('1. 你将收到一份 HTML 网页（课件）。本任务单按「当前页面顺序」给出每一页的处理指令。HTML 中本任务单上方的数据或页面 DOM 顺序与 `pageIndex` 一一对应。');
  lines.push('2. **`intent` 字段含义**：');
  lines.push('   - `keep`：该页**保持不变**（没有批注，保留原样，不要擅自删除或重写其内容）。');
  lines.push('   - `modify`：**局部修改**该页：保留页面整体结构与风格，仅按 `notes` 中列出的未完成批注修改对应文字、配色、布局或元素。');
  lines.push('   - `redesign`：**整页重新设计**：保留该页表达的核心主题，但根据 `notes` 中的要求重新设计页面布局与视觉呈现。');
  lines.push('   - `generate`：**新增页面（待生成）**：这是作者新插入的占位空页，需要你**根据 `notes` 里的设计描述，生成一页与整套课件风格一致、排版精美、内容完整的全新页面**插入到 `pageIndex` 指定位置。');
  lines.push('3. 标注 `done: true`（已完成）的批注只是历史记录，**不需要再执行**；只处理 `done: false` 的批注与 `generate` 页。');
  lines.push('4. 页面分页 DOM 选择器说明：当前工作台按页面根节点识别分页。请根据 HTML 中重复出现的页面根节点（例如 `section.page`、`.slide` 或对应 `pageTag`/`selectorClass` 标记的元素）定位第 N 页。`pageId`（对应元素属性 `data-wb-uid`）是该页的唯一身份标识，**请保留每页的 `data-wb-uid` 属性不变**，以便再次导入工作台时批注能对应到页。');
  lines.push('5. **完成后请清理**：修改并生成完毕后，请移除 `<script id="__wbPageNotes">` 数据块与顶部的「AI 课件修改与生成指令」注释块（或将其中的批注标记为已完成），保持 HTML 干净可演示。');
  if(docInstruction.trim()){
   lines.push('');
   lines.push('## 整体修改要求（适用于所有被修改和新生成的页面）');
   lines.push(docInstruction.trim());
  }
  lines.push('');
  lines.push('## 逐页批注明细（共 '+list.length+' 页，当前有 '+countPagesWithNotes()+' 页含批注/生成任务）');
  lines.push('');
  for(const p of list){
   if(p.intent==='keep'||(p.activeNotes.length===0&&p.intent!=='generate'))continue; // only list pages with active pending tasks
   lines.push('### 第 '+p.pageIndex+' 页 —— '+({modify:'局部修改',redesign:'整页重做',generate:'【新增页面 · 请设计生成】'}[p.intent]||p.intent));
   lines.push('- 页面标识 `pageId` / `data-wb-uid`：`'+p.pageId+'`');
   lines.push('- 页面根标签 / 类名：`' + p.tag + (p.selectorClass?' .'+p.selectorClass.split(/\s+/).join(' .'):'') + '`');
   lines.push('- 当前页标题：'+(p.pageTitle||'（无标题）'));
   lines.push('- 当前内容摘要：'+(p.currentTextSummary||'（空白新增页）'));
   const todo=p.notes.filter(n=>!n.done);
   if(todo.length){
    lines.push('- 需要执行的批注（请逐条落实）：');
    todo.forEach((n,i)=>lines.push('  '+(i+1)+'. '+n.text));
   }
   lines.push('');
  }
  // Also provide compact JSON block for precise programmatic consumption by LLMs
  lines.push('---');
  lines.push('附：机器可读 JSON（包含全部 '+list.length+' 页的完整顺序与状态，便于你精确定位每一页）：');
  lines.push('```json');
  lines.push(JSON.stringify({docInstruction,pageCount:list.length,pages:list.map(p=>({pageIndex:p.pageIndex,pageId:p.pageId,intent:p.intent,notes:p.activeNotes}))},null,2));
  lines.push('```');
  return lines.join('\n');
 }

 // Mark an inserted page as "待 AI 生成" and open its notes tab!
 window.__markNewPageForGeneration=function(newNode){
  if(!newNode||!model)return;
  const uid=ensureUid(newNode);
  // Mark intent = generate
  pageNotes.set(uid,{uid,intent:'generate',notes:pageNotes.get(uid)?.notes||[],updatedAt:Date.now()});
  // Put a subtle placeholder text into the new blank page so user sees it in canvas & can edit later (not an instruction visible to LLM as final text, it's placeholder)
  // Only if it's an empty new page (no h2/p children) add placeholder h2/p
  // Set clean placeholder texts for the newly inserted page so it's clearly an AI-generation slot.
  const oldH=newNode.querySelector('h2,h1,h3');
  if(oldH)oldH.textContent='【待生成新页面】请在右侧批注写下内容要求';
  const oldP=newNode.querySelector('p');
  if(oldP)oldP.textContent='本页为新增占位页，AI 将按右侧批注要求生成全新页面替换此占位。';
  switchTab('notes');
  // Focus the main note textarea if visible
  setTimeout(()=>{const ta=$('wbNoteMainInput');if(ta){ta.focus();ta.placeholder='例如：生成一页三栏对比表，左边是旧方案缺点，中间是本方案优势，右边是落地路线图，商务蓝配色…';ta.value='';}},60);
 };

 // Expose hooks for loadHtmlCore / addNode / addPage
 window.__annoOnLoad=function(doc){
  // Strip old workbench-embedded JSON script from live editing model? Keep script#__wbPageNotes in model harmless (non-running JSON), but keep clean:
  if(doc){
   loadNotesFromDoc(doc);
   ensureAllUids();
  }
  renderTabUI();
  drawBadges();
 };
 window.__annoSyncOutput=embedNotesIntoHTML;
 window.__annoStructuredList=buildStructuredAnnotationList;
 window.__annoSyncMarkdown=buildLlmMarkdown;
 window.__annoSnapshotExtra=function(){
  const obj={docInstruction};
  const map={};
  pageNotes.forEach((v,k)=>{map[k]=JSON.parse(JSON.stringify(v))});
  obj.pages=map;
  return JSON.stringify(obj);
 };
 window.__annoRestoreExtra=function(str){
  try{
   const o=JSON.parse(str||'{}');
   docInstruction=String(o.docInstruction||'');
   pageNotes=new Map(Object.entries(o.pages||{}));
   refreshAnnoUI(true);
  }catch(e){}
 };
 // For undo/redo of annotation edits: capture before changing notes
 function refreshAnnoUI(rebuildPanel){
  if(rebuildPanel){
   const box=$('wbNotesPanel');
   const prevScroll=box?box.scrollTop:0;
   if(activeTab==='notes')drawNotesPanelContent();
   const nb=$('wbNotesPanel');
   if(nb)nb.scrollTop=prevScroll; // keep scroll position stable so buttons don't jump under cursor
  }
  drawTabBadgeOnly();
  drawBadgesOnly();
 }
 window.__refreshAnnoUI=refreshAnnoUI;

 function annoUndoable(label,fn){
  try{
   if(typeof pushBigSnapshot==='function'&&model){
    const extraBefore=window.__annoSnapshotExtra();
    fn();
    const extraAfter=window.__annoSnapshotExtra();
    if(extraBefore!==extraAfter){
     pushAnnoHistory(extraBefore,extraAfter,label||'编辑批注');
    }
   }else{
    fn();
   }
  }catch(e){
   console.error('批注操作异常',e);
   note('批注操作出错：'+(e.message||e));
  }finally{
   // ALWAYS refresh UI immediately on every click (both button states and list content).
   refreshAnnoUI(true);
   update();
  }
 }

 function pushAnnoHistory(extraBefore,extraAfter,label){
  if(histLocked)return;
  const prevV=verNow,vAfter=++verSeq;verNow=vAfter;changed=vAfter;
  past.push({kind:'anno',label:label||'编辑批注',extraBefore,extraAfter,vBefore:prevV,vAfter});
  if(past.length>150)past.shift();
  future=[];update();
 }
 window.__annoTravel=function(step,undo){
  const target=undo?step.extraBefore:step.extraAfter;
  window.__annoRestoreExtra(target);
  verNow=undo?step.vBefore:step.vAfter;changed=verNow;update();
 };

 // ---------- UI Rendering ----------
 function injectStyles(){
  const st=document.createElement('style');
  st.textContent=[
   '.right>.row{display:flex;flex-direction:column;align-items:stretch!important;height:auto!important;min-height:0!important;padding:10px 12px 9px!important;gap:8px!important;border-bottom:1px solid var(--br)}',
   '.right>.row #tag,.right>.row #btnBackList{display:none!important}',
   '.rightSubBar{display:none;align-items:center;justify-content:space-between;gap:6px;width:100%}',
   '.rightSubBar.visible{display:flex}',
   '.wbSelChip{background:#e6f4ee;color:#096859;font-size:11px;padding:3px 8px;border-radius:5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:130px}',
   '#btnBackRow{height:28px!important;min-height:28px!important;padding:0 10px!important;font-size:11.5px!important;background:#fff;color:#096859;border:1px solid #bfe2d5;border-radius:6px;white-space:nowrap;font-weight:600;flex:none}',
   '#btnBackRow:hover{background:#e6f5ee}',
   '.wbTabs{display:flex;flex-wrap:nowrap;gap:3px;background:#eff4f2;padding:3px;border-radius:8px;width:100%;box-sizing:border-box}',
   '.wbTabs button{flex:1 1 0;min-width:0;border:0;background:transparent;padding:0 5px;font-size:12px;border-radius:6px;font-weight:500;color:#536f67;height:30px;min-height:30px;justify-content:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
   '.wbTabs button.active{background:#fff;color:#096859;font-weight:650;box-shadow:0 1px 3px #0b33260d}',
   '.wbTabs button .cnt{background:#f5a623;color:#fff;border-radius:9px;font-size:10px;padding:0 5px;margin-left:4px;line-height:15px;display:inline-block}',
   '#wbNotesPanel{display:none;padding:12px 14px 20px}',
   '.wbFoldBox>summary::-webkit-details-marker{display:none}', '.wbFoldBox>summary{cursor:pointer;user-select:none}',
   'body.wbNotesMode #panel{display:none}',
   'body.wbNotesMode #wbNotesPanel{display:block}',
   '.wbCardBox{border:1px solid #dce8e2;border-radius:10px;padding:12px;margin-bottom:12px;background:#fbfdfc}',
   '.wbCardBox h3{font-size:13px;margin:0 0 6px;color:#0f3f34}',
   '.wbIntentSeg{display:grid;grid-template-columns:1fr 1fr 1fr;gap:4px;margin:8px 0 10px}',
   '.wbIntentSeg button{font-size:11.5px;padding:6px 4px;border-radius:6px;background:#f3f6f5;border-color:#e1eae5}',
   '.wbIntentSeg button.sel{background:#e3f4ed;border-color:#5cb79f;color:#075d4d;font-weight:650}',
   '.wbIntentSeg button.selGen{background:#fff4de;border-color:#f0c978;color:#8f5410;font-weight:650}',
   '.wbNoteItem{display:flex!important;flex-direction:row!important;gap:8px!important;align-items:flex-start!important;background:#fff;border:1px solid #dce8e2;border-radius:8px;padding:9px 10px;margin-top:8px;width:100%;box-sizing:border-box;text-align:left}',
   '.wbNoteItem.done{background:#f4f7f5;border-style:dashed}',
   '.wbNoteItem.done textarea{text-decoration:line-through;color:#7b918a}',
   '.wbNoteItem input[type=checkbox]{display:inline-block!important;width:16px!important;min-width:16px!important;max-width:16px!important;height:16px!important;min-height:16px!important;flex:0 0 16px!important;margin:3px 0 0!important;padding:0!important;accent-color:#0c7c68;border:0;border-radius:3px}',
   '.wbNoteItem textarea{display:block!important;flex:1 1 auto!important;width:auto!important;min-width:0!important;border:0!important;background:transparent!important;padding:2px 0!important;font-size:13px!important;line-height:1.55!important;min-height:46px!important;max-height:180px;resize:vertical;margin:0!important;box-shadow:none!important;outline:none!important;border-radius:0!important;color:#1c3935!important}',
   '.wbNoteItem textarea:focus{outline:none!important;box-shadow:none!important;background:#f4faf7!important;border-radius:4px!important}',
   '#wbNoteMainInput{min-height:110px;font-size:13px;background:#fff;line-height:1.6}',
   '.wbSmallRow{display:flex;gap:7px;margin-top:8px;flex-wrap:wrap}',
   '.wbSmallRow button{font-size:12px;padding:6px 10px;flex:1}',
   '.wbHint{font-size:11.5px;color:#638078;line-height:1.65;margin-top:8px}',
   '.pageCard .wbAnnoDot{display:inline-flex;align-items:center;justify-content:center;background:#f6a92b;color:#fff;font-size:10px;font-weight:700;border-radius:9px;padding:0 5px;line-height:15px;margin-left:4px;flex:none}',
   '.pageCard .wbAnnoGen{background:#f59e0b}',
   '.wbPagePos{font-size:11.5px;color:#6c877f;background:#eef4f1;padding:3px 7px;border-radius:5px;display:inline-block;margin-bottom:6px}',
   '.stepFlow{display:grid;grid-template-columns:repeat(4,1fr);gap:5px;margin:10px 0 10px}',
   '.stepItem{background:#fff;border:1px solid #d6ebe2;border-radius:8px;padding:7px 3px 6px;text-align:center}',
   '.stepItem .num{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:50%;background:#0d8a72;color:#fff;font-size:11px;font-weight:700;margin-bottom:4px}',
   '.stepItem .stTxt{font-size:11px;font-weight:600;color:#254a3f;white-space:nowrap;display:block}',
   '.mcpSteps{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:12px 0}',
   '.mcpStep{background:#f7faf8;border:1px solid #dcebe4;border-radius:10px;padding:12px 12px 10px}',
   '.mcpStep .mNum{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:50%;background:#096859;color:#fff;font-size:12px;font-weight:700;margin-bottom:8px}',
   '.mcpStep .mTitle{font-weight:650;font-size:13.5px;color:#123b32;margin-bottom:5px}',
   '.mcpStep .mDesc{font-size:12px;color:#56736a;line-height:1.55}',
   '.codeBox{background:#102d28;color:#d7f5e9;border-radius:10px;padding:14px 16px;font:13.5px/1.65 Consolas,monospace;margin-top:12px;white-space:pre-wrap;word-break:break-all;overflow:visible;max-height:none;min-height:0;height:auto;width:100%;box-sizing:border-box}',
   '.mcpGuideDlg{width:min(760px,94vw)!important;max-height:92vh!important;padding:24px 26px!important}',
   '.mcpGuideDlg .mcpStep{padding:14px 14px 12px!important}',
   '.mcpGuideDlg .mcpStep .mTitle{font-size:14px!important;margin-bottom:6px!important}',
   '.mcpGuideDlg .mcpStep .mDesc{font-size:13px!important;color:#47645b!important}',
   '.mcpGuideDlg #actions{margin-top:16px!important}',
   '.mcpGuideDlg #actions button{height:36px!important;min-height:36px!important;padding:0 18px!important;font-size:13px!important}',
   '.pillOk{display:inline-flex;align-items:center;gap:5px;font-size:11px;padding:3px 9px;border-radius:20px;background:#e3f6ee;color:#0b7a62;font-weight:600}',
   'body.hasAnnoExport #annoCountBadge{display:inline-flex}',
  ].join('\n');
  document.head.appendChild(st);
 }

 function renderTabUI(){
  // Insert tabs into right header (left of #btnBackList)
  const rightRow=document.querySelector('.right>.row');
  if(!rightRow)return;
  if(!$('wbTabs')){
   const tabs=element('div','','wbTabs');tabs.id='wbTabs';
   const bObj=button('对象编辑',()=>switchTab('object'));bObj.id='tabObjEdit';bObj.type='button';
   const bNote=button('本页批注',()=>switchTab('notes'));bNote.id='tabPageNotes';bNote.type='button';
   tabs.append(bObj,bNote);

   // Second row (only shown when an object is selected in object-edit mode)
   const sub=element('div','','rightSubBar');sub.id='rightSubBar';
   const chip=element('span','已选中对象','wbSelChip');chip.id='wbSelChip';
   const backB=button('← 返回列表 (Esc)',()=>{if(window.__returnToList)window.__returnToList()});
   backB.id='btnBackRow';backB.type='button';
   sub.append(chip,backB);

   const h2Old=rightRow.querySelector('h2'),tagOld=$('tag');if(h2Old)h2Old.style.display='none';if(tagOld){tagOld.style.display='none'}rightRow.replaceChildren(...(h2Old?[h2Old]:[]),tabs,sub,...(tagOld?[tagOld]:[]));
  }
  $('tabObjEdit').classList.toggle('active',activeTab==='object');
  const np=countPagesWithNotes();
  $('tabPageNotes').innerHTML='本页批注'+(np?('<span class="cnt">'+np+'</span>'):'');

  // Update sub bar visibility & text
  const sub=$('rightSubBar');
  if(sub){
   const showSub=activeTab==='object'&&(!!selected||!!(typeof writing!=='undefined'&&writing));
   sub.classList.toggle('visible',showSub);
   if(showSub){
    const chip=$('wbSelChip');
    if(chip){
     const tg=$('tag');const tagTxt=tg?tg.textContent:'对象';
     const lbl=(objectLabel(selected)||tagTxt).replace(/^整组　/,'');
     chip.textContent=tagTxt+' · '+lbl.slice(0,10);
     chip.title=lbl;
    }
   }
  }

  // Build #wbNotesPanel next to #panel inside .right
  const rightEl=document.querySelector('.right');
  if(rightEl&&!$('wbNotesPanel')){
   const p=element('div','','wbCardBox');p.id=''; // dummy
   const box=document.createElement('div');box.id='wbNotesPanel';box.className='scroll';
   rightEl.appendChild(box);
  }

  if(activeTab!=='notes'||!model)return;
  drawNotesPanelContent();
 }

 function switchTab(tab,opts){
  activeTab=tab;
  document.body.classList.toggle('wbNotesMode',tab==='notes');
  renderTabUI();
  // Only focus the input box when explicitly requested (e.g. user chose '批注此页' from context menu).
  // Plain tab click never steals focus from whatever the user was doing (typing shortcut / editing canvas).
  if(tab==='notes'&&opts&&opts.focusInput){
   setTimeout(()=>{const ta=$('wbNoteMainInput');if(ta)ta.focus({preventScroll:true})},60);
  }
 }
 function openMcpGuideDialog(){
  closePageMenu();
  $('heading').textContent='本地智能体接管（MCP）';
  $('warning').textContent='';dialog.className='wide mcpGuideDlg';
  const box=$('content');box.replaceChildren();
  const steps=element('div','','mcpSteps');
  [
   ['1','加配置','复制下方 JSON 配置到任意支持 MCP 的智能体（Claude / Cursor / ZCode 等）并重启它。'],
   ['2','直接说需求','例如「帮我做一份带动画和粒子特效的 5 页课件」或写好批注后说「开始」。'],
   ['3','自动搭+自检','智能体能精细增改元素、加 CSS/Canvas 特效、自己截图看效果，满意后导出独立 HTML。']
  ].forEach(([n,t,d])=>{
   const st=element('div','','mcpStep');
   st.append(element('div',n,'mNum'),element('div',t,'mTitle'),element('div',d,'mDesc'));
   steps.appendChild(st);
  });
  box.appendChild(steps);
  const codeBox=element('div','正在获取配置…','codeBox');codeBox.style.minHeight='84px';
  box.appendChild(codeBox);
  const applyCfg=(cfgStr)=>{
   codeBox.textContent=cfgStr;
   codeBox.dataset.cfgReady='1';
   window.__mcpGuideCurrentCfg=cfgStr;
  };
  // Fetch deployed MCP script path from C# (auto-deployed on startup to %LOCALAPPDATA%\CoursewareWorkbench\mcp\)
  if(window.chrome&&window.chrome.webview){
   const reqId='mcpCfg_'+Date.now();
   const onMsg=e=>{
    let m=e.data;if(typeof m==='string'){try{m=JSON.parse(m)}catch(_){return}}
    if(m&&m.__cwReply===reqId){
     window.chrome.webview.removeEventListener('message',onMsg);
     let p=m.payload;if(typeof p==='string'){try{p=JSON.parse(p)}catch(_){}}
     if(p&&p.configJson){
      let pretty=p.configJson;try{pretty=JSON.stringify(JSON.parse(p.configJson),null,2)}catch(_){}
      applyCfg(pretty);
     }else{
      applyCfg('{"mcpServers":{"courseware-workbench":{"command":"node","args":["未检测到路径，请重开软件"]}}}');
     }
    }
   };
   window.chrome.webview.addEventListener('message',onMsg);
   window.chrome.webview.postMessage({type:'getMcpInfo',reqId});
  }else{
   applyCfg('{"mcpServers":{"courseware-workbench":{"command":"node","args":["courseware_workbench_mcp.js"]}}}');
  }
  const doneBtn=button('知道了',()=>dialog.close('ok'),'main');
  const bCopy=button('复制配置',()=>{
   const txt=window.__mcpGuideCurrentCfg||codeBox.textContent;
   if(navigator.clipboard)navigator.clipboard.writeText(txt).catch(()=>{});
   try{const r=document.createRange();r.selectNodeContents(codeBox);const s=getSelection();s.removeAllRanges();s.addRange(r);document.execCommand('copy')}catch(_){}
   note('MCP 配置已复制！粘贴到智能体的 MCP 配置文件中并重启即可');
  });
  const bSave=button('保存配置文件',()=>{
   const txt=window.__mcpGuideCurrentCfg||codeBox.textContent;
   nativeHost.writeFile('courseware-mcp-config.json','export',txt,'').then(r=>{if(r&&r.ok)note('已保存配置文件')});
  });
  $('actions').replaceChildren(bSave,bCopy,doneBtn);
  if(!dialog.open)dialog.showModal();
 }

 window.__switchRightTab=switchTab;

 function drawNotesPanelContent(){
  const box=$('wbNotesPanel');if(!box||!model)return;
  box.replaceChildren();

  // 1) Quick action bar pinned at top: most-used export / import buttons reachable immediately
  const quickBar=element('div','','wbCardBox');
  quickBar.style.cssText='padding:8px 10px;margin-bottom:10px;background:#f3faf6;border-color:#bfe4d5';
  const r1=element('div','','wbSmallRow');
  const bExp=button('导出给AI',()=>{if(window.__loopApi)window.__loopApi.exportForAi()});
  bExp.className='main';bExp.style.cssText='background:#096859!important;color:#fff!important;border-color:#096859!important;font-weight:650;font-size:12px;white-space:nowrap;padding:0 10px;flex:1.3';
  const bImp=button('导入修改稿',()=>{if(window.__loopApi)window.__loopApi.importAiResultManual()});
  bImp.style.cssText='background:#eef7f3;color:#096859;border-color:#b7dfd0;font-weight:600;font-size:12px';
  r1.append(bExp,bImp);quickBar.appendChild(r1);
  box.appendChild(quickBar);

  // 2) Current page annotation card FIRST on first screen
  const node=here;
  const idx=roots.indexOf(node)+1;
  const card=element('div','','wbCardBox');
  card.style.borderColor='#8dcbb8';card.style.background='#ffffff';
  const posLine=element('div','当前第 '+idx+' / '+roots.length+' 页','wbPagePos');
  card.appendChild(posLine);
  card.appendChild(element('h3',pageTitle(node).slice(0,40)||'本页'));

  const ent=getNoteEntry(node,true);
  const seg=element('div','','wbIntentSeg');
  const modes=[['modify','局部修改'],['redesign','整页重做'],['generate','新增/生成']];
  modes.forEach(([val,label])=>{
   const b=button(label,()=>{
    annoUndoable('修改批注类型',()=>{const en=getNoteEntry(node,true);en.intent=val;en.updatedAt=Date.now()});
    const tipMsg=val==='modify'?'第 '+(roots.indexOf(node)+1)+' 页已设为「局部修改」':(val==='redesign'?'第 '+(roots.indexOf(node)+1)+' 页已设为「整页重做」':'第 '+(roots.indexOf(node)+1)+' 页已设为「新增/生成」');
    note(tipMsg);
   });
   b.type='button';
   if(ent.intent===val)b.classList.add('sel',val==='generate'?'selGen':'sel');
   seg.appendChild(b);
  });
  card.appendChild(seg);

  if(ent.notes.length){
   ent.notes.forEach(n=>{
    const row=element('div','','wbNoteItem'+(n.done?' done':''));
    const cb=document.createElement('input');cb.type='checkbox';cb.checked=!!n.done;cb.title='标记为已完成（AI 会跳过已完成的批注）';
    cb.onchange=()=>{annoUndoable('更新批注状态',()=>{n.done=cb.checked})};
    const ta=element('textarea');ta.value=n.text;ta.rows=2;
    ta.oninput=()=>{n.text=ta.value;ent.updatedAt=Date.now();debouncedAnnoSnapshot();drawBadgesOnly()};
    const del=button('×',()=>{annoUndoable('删除批注',()=>{ent.notes=ent.notes.filter(x=>x!==n)})},'delNote');
    del.type='button';del.title='删除这条批注';
    if(n.done){const wrap=element('div','','');wrap.style.cssText='flex:1;min-width:0';wrap.appendChild(element('div','✓ 已采纳完成 · AI 不再重复执行','wbNoteBadgeDone'));wrap.appendChild(ta);row.append(cb,wrap,del)}else{row.append(cb,ta,del)}
    card.appendChild(row);
   });
  }else{
   const emptyHint=element('p',ent.intent==='generate'?'写下这页要放什么、什么风格':'还没写批注，直接在下方输入吧','wbHint');
   card.appendChild(emptyHint);
  }

  card.appendChild(element('label','添加一条批注 / 生成要求'));
  const mainTa=element('textarea');mainTa.id='wbNoteMainInput';
  mainTa.placeholder=ent.intent==='generate'
   ?'例如：设计一页产品定价三档表格，突出中间专业版，附一句行动号召…'
   :'例如：标题不够醒目改成大号深色，把这三段话改成左右对比图…';
  card.appendChild(mainTa);
  const addRow=element('div','','wbSmallRow');
  const btnAdd=button('添加批注',()=>addNoteFromMain(mainTa,ent));btnAdd.id='wbBtnAddNote';
  btnAdd.type='button';btnAdd.className='main';
  const btnClearDone=button('清除已完成',()=>{
   if(!ent.notes.some(n=>n.done))return note('本页没有已完成的批注');
   annoUndoable('清除已完成批注',()=>{ent.notes=ent.notes.filter(n=>!n.done)});
  });
  btnClearDone.type='button';
  addRow.append(btnAdd,btnClearDone);
  card.appendChild(addRow);
  mainTa.addEventListener('keydown',e=>{
   if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();e.stopPropagation();addNoteFromMain(mainTa,ent)}
  });

  const pTip=element('p','橙色数字 = 批注条数 · 页面调序批注跟着走','wbHint');
  card.appendChild(pTip);
  box.appendChild(card);

  // 3) Point/region markup notes list (only rendered once)
  if(window.__markupRenderSection)try{window.__markupRenderSection()}catch(e){}

  // 4) Quick jump to pages with notes (if any)
  const listPagesWithNotes=[];
  roots.forEach((n,i)=>{
   const en=pageNotes.get(n.getAttribute('data-wb-uid'));
   if(en&&(en.notes.length>0||en.intent!=='modify'))listPagesWithNotes.push([i,n,en]);
  });
  if(listPagesWithNotes.length){
   const jCard=element('div','','wbCardBox');
   jCard.appendChild(element('h3','全部批注页快速跳转'));
   listPagesWithNotes.forEach(([i,n,en])=>{
    const b=button('第 '+(i+1)+' 页 · '+({modify:'修改',redesign:'重做',generate:'生成'}[en.intent]||'批注')+' ('+en.notes.filter(x=>!x.done).length+' 条)',()=>{
     if(here!==n)navigate(n);
     switchTab('notes');
    });
    b.style.cssText='width:100%;justify-content:flex-start;margin-top:5px;font-size:12px;padding:6px 9px;text-align:left';
    jCard.appendChild(b);
   });
   box.appendChild(jCard);
  }

  // 5) Secondary settings folded into clean collapsible cards below (zero functionality lost)
  const gDet=document.createElement('details');gDet.className='wbCardBox wbFoldBox';gDet.style.cssText='padding:10px 12px';
  const gSum=document.createElement('summary');gSum.textContent='整体修改要求（应用到整份课件）';
  gSum.style.cssText='cursor:pointer;font-size:12.5px;font-weight:600;color:#275148;list-style:none;display:flex;align-items:center;justify-content:space-between';
  const gArrow=element('span','▾');gArrow.style.cssText='color:#6a8d81;font-size:11px';gSum.appendChild(gArrow);
  gDet.addEventListener('toggle',()=>{gArrow.textContent=gDet.open?'▴':'▾'});
  gDet.appendChild(gSum);
  const gCard=element('div','');gCard.style.cssText='margin-top:8px';
  const gTa=element('textarea');gTa.id='wbDocInstruction';gTa.placeholder='例如：整体保持浅色商务风，所有新生成的页面沿用原课件的字体与主色…';
  gTa.value=docInstruction;gTa.rows=3;
  gTa.style.cssText='width:100%;min-height:92px;background:#fff;font-size:13px;resize:vertical;line-height:1.6';
  gTa.oninput=()=>{docInstruction=gTa.value;debouncedAnnoSnapshot()};
  gCard.appendChild(gTa);gDet.appendChild(gCard);box.appendChild(gDet);

  const aiDet=document.createElement('details');aiDet.className='wbCardBox wbFoldBox';aiDet.style.cssText='padding:10px 12px';
  const aiSum=document.createElement('summary');aiSum.textContent='AI 协作流程与本地 MCP 接入';
  aiSum.style.cssText='cursor:pointer;font-size:12.5px;font-weight:600;color:#275148;list-style:none;display:flex;align-items:center;justify-content:space-between';
  const aiArrow=element('span','▾');aiArrow.style.cssText='color:#6a8d81;font-size:11px';aiSum.appendChild(aiArrow);
  aiDet.addEventListener('toggle',()=>{aiArrow.textContent=aiDet.open?'▴':'▾'});
  aiDet.appendChild(aiSum);
  const aiWrap=element('div','');aiWrap.style.cssText='margin-top:8px;display:flex;flex-direction:column;gap:10px';

  // MCP compact card
  const mcpCard=element('div','','wbCardBox');
  mcpCard.style.cssText='border-color:#cde7dc;background:#f6fbf9;padding:10px 12px;margin:0';
  const mcpTop=element('div','');mcpTop.style.cssText='display:flex;align-items:center;justify-content:space-between;margin-bottom:7px';
  {const _h=element('h3','');_h.innerHTML='<svg class="wbH3Icon" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="#096859" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;margin-right:4px;display:inline-block"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg><span>本地智能体直连</span>';_h.style.margin='0';mcpTop.appendChild(_h)}
  const bHow=button('MCP 配置',()=>{if(window.__openSettings)window.__openSettings('mcp')},'');
  bHow.type='button';bHow.style.cssText='font-size:11px;padding:0 8px;height:24px;min-height:24px;border-radius:5px';
  mcpTop.appendChild(bHow);mcpCard.appendChild(mcpTop);
  const pillLine=element('div','');pillLine.id='wbMcpStatusText';pillLine.className='pillOk';
  pillLine.textContent='MCP 本地桥已开启 · 可直接接管';
  mcpCard.appendChild(pillLine);aiWrap.appendChild(mcpCard);

  // Online AI loop flow cards
  const topCard=element('div','','wbCardBox');
  topCard.style.cssText='background:linear-gradient(180deg,#f3faf6,#ffffff);margin:0';
  {const _h=element('h3','');_h.innerHTML='<svg class="wbH3Icon" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="#096859" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;margin-right:4px;display:inline-block"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z"/></svg><span>在线 AI 循环修改</span>';topCard.appendChild(_h)}
  const flow=element('div','','stepFlow');
  [['1','写批注'],['2','导出给AI'],['3','AI改存回'],['4','对比采纳']].forEach(([n,t])=>{
   const it=element('div','','stepItem');
   it.append(element('span',n,'num'),element('span',t,'stTxt'));
   flow.appendChild(it);
  });
  topCard.appendChild(flow);aiWrap.appendChild(topCard);

  aiDet.appendChild(aiWrap);box.appendChild(aiDet);
 }

 function addNoteFromMain(ta,ent){
  const txt=(ta.value||'').trim();
  if(!txt){note('请先输入批注内容再点击「添加批注」');ta.focus();return}
  const targetNode=here;
  annoUndoable('添加批注',()=>{
   const realEnt=getNoteEntry(targetNode,true);
   realEnt.notes.push({id:'n'+Date.now().toString(36)+Math.random().toString(36).slice(2,5),text:txt,done:false,ts:Date.now()});
   realEnt.updatedAt=Date.now();
  });
  note('已添加批注到第 '+(roots.indexOf(targetNode)+1)+' 页（可用 Ctrl+Z 撤销）');
  setTimeout(()=>{const ta2=$('wbNoteMainInput');if(ta2){ta2.focus({preventScroll:true})}},20);
 }

 let debounceTimer=null,debounceBefore=null;
 function debouncedAnnoSnapshot(){
  if(!debounceBefore)debounceBefore=window.__annoSnapshotExtra();
  clearTimeout(debounceTimer);
  debounceTimer=setTimeout(()=>{
   if(debounceBefore&&debounceBefore!==window.__annoSnapshotExtra()){
    pushAnnoHistory(debounceBefore,window.__annoSnapshotExtra(),'批注内容');
   }
   debounceBefore=null;drawTabBadgeOnly();drawBadgesOnly();
  },900);
 }
 function drawBadgesOnly(){
  // Update page list badge lightweight without full drawList on every keystroke
  if(!model)return;
  roots.forEach(node=>{
   const card=cardMap.get(node);if(!card)return;
   const badge=card.querySelector('.wbAnnoDot');
   const ent=pageNotes.get(node.getAttribute('data-wb-uid'));
   const cnt=ent?(ent.notes.filter(n=>!n.done).length+(ent.intent==='generate'?1:0)):0;
   if(cnt>0){
    let b=badge;if(!b){b=element('b','','wbAnnoDot');const st=card.querySelector('strong');if(st)st.after(b)}
    if(b){b.textContent=cnt;b.classList.toggle('wbAnnoGen',ent.intent==='generate');b.title='本页有 '+cnt+' 条待处理批注 / 生成要求'}
   }else if(badge){badge.remove()}
  });
 }
 function drawTabBadgeOnly(){
  const b=$('tabPageNotes');if(!b)return;
  const np=countPagesWithNotes();
  b.innerHTML='批注'+(np?'<span class="cnt">'+np+'</span>':'');
 }
 function drawBadges(){
  drawBadgesOnly();drawTabBadgeOnly();
 }
 window.__annoDrawListExtra=drawBadges;

 async function copyToClipboard(text){
  try{
   await navigator.clipboard.writeText(text);
   note('已复制批注指令到剪贴板！直接粘贴给大模型，并附上导出的 HTML 文件即可');
  }catch(e){
   // Fallback textarea copy via native prompt dialog
   const box=ask('复制批注给 AI','按 Ctrl + A 全选、Ctrl + C 复制下方文本，粘贴给大模型：','已复制，关闭',()=>{});
   dialog.classList.add('wide');
   const t=element('textarea');t.style.cssText='width:100%;height:50vh;font:12px/1.5 Consolas,monospace';t.value=text;t.readOnly=true;
   box.appendChild(t);t.select();
  }
 }
 async function downloadNotesMd(){
  const md=buildLlmMarkdown(true);
  const fname=filename.replace(/\.html?$/i,'')+'_notes.md';
  const res=await nativeHost.writeFile(fname,'markdown',md,'');
  if(res&&res.ok)note('已下载批注单：'+res.name);
  else if(res&&res.cancelled)note('已取消下载批注单');
 }

 // Hook drawList() to refresh badges & tab badge on list redraws
 if(typeof drawList==='function'){
  const origDrawList=drawList;
  drawList=function(){
   const r=origDrawList.apply(this,arguments);
   // Don't call origDrawList when it triggers closePageMenu? safe.
   if(typeof drawBadgesOnly==='function')setTimeout(drawBadgesOnly,0);
   return r;
  };
 }
 // Hook inspect(el) so clicking canvas objects switches to 对象编辑 automatically if in notes tab? Better: keep user tab choice, but update panel header position if in notes mode.
 if(typeof inspect==='function'){
  const prevInspect=window.__origInspectForAnno||inspect;
 }
 // Hook navigate so 批注 panel refreshes to show the newly opened page's notes
 if(typeof navigate==='function'){
  const origNav=navigate;
  navigate=function(n){
   origNav.apply(this,arguments);
   if(activeTab==='notes')drawNotesPanelContent();
  };
 }
 // Also refresh when roots change (sort / structure / travel). Hook update() to refresh notes panel page indicator lightly.
 const origUpdate2=update;
 update=function(){
  origUpdate2.apply(this,arguments);
  if(activeTab==='notes'&&model&&$('wbNotesPanel')){
   // Refresh only if displayed page pos changed or content stale (avoid stomping active textarea focus)
   if(document.activeElement&&document.activeElement.closest('#wbNotesPanel'))return;
   drawNotesPanelContent();
  }
 };

 // Add context menu item 「批注此页…」 via hook on pageMenu open
 const origManagePages=managePages;
 managePages=function(node,origin,point,keyboard){
  origManagePages.apply(this,arguments);
  const pm=$('pageMenu');
  if(!pm||pm.hidden)return;
  // Add button before last rule / at top after header
  if(!pm.querySelector('[data-command="annoPage"]')){
   const item=button('批注此页 / 给 AI 指令',()=>{
    closePageMenu(true);
    // Ensure current page becomes the target node so annotation applies to THIS page
    if(here!==node)navigate(node);
    switchTab('notes',{focusInput:true});
    setTimeout(()=>{const ta=$('wbNoteMainInput');if(ta)ta.focus()},50);
   });
   item.type='button';item.dataset.command='annoPage';item.setAttribute('role','menuitem');
   icon(item,'edit');
   const firstRule=pm.querySelector('.menuRule');
   if(firstRule)firstRule.before(item);else pm.appendChild(item);
  }
 };


 // Refresh right sub bar (selection tag + back button) on inspect() changes
 if(typeof inspect==='function'){
  const _prevInspect4Anno=inspect;
  inspect=function(el){
   _prevInspect4Anno.apply(this,arguments);
   renderTabUI();
  };
 }

 // Context menu positioning: keep 100% inside viewport (hard clamp top & bottom)
 if(typeof placePageMenu==='function'&&!window.__pmClamped){
  window.__pmClamped=true;
  const _origPlace2=placePageMenu;
  const clampMenu=()=>{
   const pm=$('pageMenu');if(!pm||pm.hidden)return;
   pm.style.maxHeight=Math.max(200,window.innerHeight-16)+'px';
   const vh=window.innerHeight,h=pm.offsetHeight;
   let top=parseFloat(pm.style.top)||0;
   if(top+h>vh-8)top=vh-h-8;
   if(top<8)top=8;
   pm.style.top=Math.round(top)+'px';
  };
  placePageMenu=function(origin,point){
   _origPlace2.apply(this,arguments);
   clampMenu();
   setTimeout(clampMenu,30);
  };
 }
 injectStyles();
 // Init tab badge immediately
 renderTabUI();

 // Archive dispatched notes: capture list of active notes per (uid, pageIndex) before switching document to AI's version.
 let _roundArchiveCache=null;
 window.__annoArchiveBeforeAccept=function(){
  ensureAllUids();
  const snapshotPages=[];
  roots.forEach((n,idx)=>{
   const ent=pageNotes.get(n.getAttribute('data-wb-uid'));
   snapshotPages.push({
    uid:n.getAttribute('data-wb-uid'),
    intent:(ent&&ent.intent)||'modify',
    notes:ent?ent.notes.map(x=>({text:x.text,done:true})):[],
   });
  });
  _roundArchiveCache=snapshotPages;
  return snapshotPages;
 };
 window.__annoFinalizeAcceptedRound=function(){
  const cache=_roundArchiveCache||[];
  _roundArchiveCache=null;
  pageNotes=new Map();
  const newRoots=model?roots:[];
  newRoots.forEach((n,idx)=>{
   const uid=ensureUid(n);
   const prev=cache[idx] || cache.find(x=>x.uid===uid) || null;
   if(prev && prev.notes.length){
    pageNotes.set(uid,{
     uid,
     intent:'modify',
     notes:prev.notes.map((x,i)=>({id:'arc_'+Date.now()+'_'+idx+'_'+i,text:x.text,done:true,ts:Date.now()})),
     updatedAt:Date.now()
    });
   }
  });
  renderTabUI();drawNotesPanelContent();drawBadges();
 };


 // ---- Hooks used by MCP client (via wb_mcp_client.js) ----
 window.__annoGetDocInstruction=()=>docInstruction||'';
 window.__mcpSetPageNote=function(node,intent,noteText){
  if(!node)return;
  const ent=getNoteEntry(node,true);
  annoUndoable('设置批注',()=>{
   ent.intent=['modify','redesign','generate'].includes(intent)?intent:'modify';
   if(noteText)ent.notes.push({id:'mcp_'+Date.now()+Math.random().toString(36).slice(2,5),text:noteText,done:false,ts:Date.now()});
   ent.updatedAt=Date.now();
  });
 };
 window.__mcpMarkNotesDoneOnNode=function(node){
  if(!node)return 0;
  const ent=pageNotes.get(node.getAttribute('data-wb-uid'));
  if(!ent)return 0;
  let c=0;
  annoUndoable('标记批注完成',()=>{
   ent.notes.forEach(n=>{if(!n.done){n.done=true;c++}});
   if(ent.intent==='generate'){ent.intent='modify';c++}
   ent.updatedAt=Date.now();
  });
  return c;
 };
 window.__mcpMarkAllNotesDone=function(onlyPageIds){
  if(!model)return 0;
  const onlySet=onlyPageIds&&onlyPageIds.length?new Set(onlyPageIds):null;
  let c=0;
  annoUndoable('标记批注完成',()=>{
   roots.forEach(node=>{
    if(onlySet&&!onlySet.has(node.getAttribute('data-wb-uid')))return;
    const ent=pageNotes.get(node.getAttribute('data-wb-uid'));
    if(!ent)return;
    ent.notes.forEach(n=>{if(!n.done){n.done=true;c++}});
    if(ent.intent==='generate'){ent.intent='modify';c++}
   });
  });
  return c;
 };

 window.__refreshAnnoPanelFull=function(){
  // Only rebuild when user is NOT actively typing inside a note textarea or main input, so typing is never interrupted.
  const act=document.activeElement;
  if(act&&(act.tagName==='TEXTAREA'||act.tagName==='INPUT')&&act.closest('#wbNotesPanel'))return;
  drawNotesPanelContent();
  if(window.__markupRenderSection)window.__markupRenderSection();
  drawBadges();
 };

 window.__annoApi={
  buildMarkdown:()=>buildLlmMarkdown(true),
  embedHtml:embedNotesIntoHTML,
  snapshotExtra:window.__annoSnapshotExtra,
  restoreExtra:window.__annoRestoreExtra,
  counts:()=>({pagesWithNotes:countPagesWithNotes(),pending:activePendingCount(),totalPages:roots.length}),
  switchTab,addNote:(text)=>{const ent=getNoteEntry(here,true);annoUndoable('添加批注',()=>{ent.notes.push({id:'t'+Date.now(),text,done:false,ts:Date.now()})})},
  setIntent:(intent)=>{const ent=getNoteEntry(here,true);annoUndoable('设置批注类型',()=>{ent.intent=intent})},
  markNewPageForGeneration:window.__markNewPageForGeneration,
  notesPanelVisible:()=>document.body.classList.contains('wbNotesMode'),
 };
})();
