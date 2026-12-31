/* ===================== AI 批注修改闭环（导出 -> 监听返回 -> 对比审阅 -> 采纳进入下一轮） ===================== */
(()=>{
 let watchDir='',watching=false;
 let roundNum=0;
 let roundBaselineHtml='';   // 本轮导出前的原稿 HTML（用于对比与退回）
 let roundDispatchedCount=0; // 本轮发出的批注条数
 let pendingCandidate=null;  // {path,name,content} 待审阅的 AI 返回稿
 let reviewOverlay=null;
 let reviewMode='split';     // 'split' | 'orig' | 'ai'
 let reviewFramesBuilt=false;

 function defaultTaskDir(){
  // Suggest Desktop\课件AI协作 when user exports
  return '';
 }

 function currentRoundLabel(){return '第 '+(roundNum+1)+' 轮'}

 // Build the HTML package exported to the AI (with explicit LLM instructions & page UIDs).
 function buildTaskHtmlForAi(){
  // Ensure every page root has a unique data-wb-uid for identity, and write per-page task onto data-ai-task attribute.
  const doc=new DOMParser().parseFromString(toHTML(model,true,false),'text/html');
  const metaList=window.__annoStructuredList?window.__annoStructuredList():[];
  const byIndex={};metaList.forEach(m=>byIndex[m.pageIndex]=m);

  // Match roots in doc using detect(doc, rule) so we write onto the exact page root nodes
  let docRoots=[];
  try{docRoots=detect(doc,rule||'auto').list}catch(e){docRoots=Array.from(doc.body.children)}
  // If docRoots length matches metaList length, map 1:1; else fallback to data-wb-uid lookup.
  docRoots.forEach((el,idx)=>{
   if(!el)return;
   const meta=byIndex[idx+1];
   // Keep data-wb-uid from model
   if(!el.getAttribute('data-wb-uid')){
    const srcUid=(roots[idx]&&roots[idx].getAttribute)?roots[idx].getAttribute('data-wb-uid'):null;
    if(srcUid)el.setAttribute('data-wb-uid',srcUid);
   }
   // Disabled pages: mark keep and keep data-wb-disabled attr; AI must not modify/delete them
   const isDisabled=(el.getAttribute('data-wb-disabled')==='1')||(roots[idx]&&roots[idx].getAttribute&&roots[idx].getAttribute('data-wb-disabled')==='1');
   if(isDisabled){
    el.setAttribute('data-wb-disabled','1');
    el.setAttribute('data-ai-task','keep');
    return;
   }
   if(!meta){el.setAttribute('data-ai-task','keep');return}
   if(meta.intent==='keep'){
    el.setAttribute('data-ai-task','keep');
   }else if(meta.intent==='generate'){
    el.setAttribute('data-ai-task','生成新页：'+meta.activeNotes.join('；'));
    el.setAttribute('data-ai-generate','true');
   }else{
    const label=meta.intent==='redesign'?'整页重新设计：':'修改本页：';
    el.setAttribute('data-ai-task',label+meta.activeNotes.join('；'));
   }
  });
  // Remove any leftover hidden JSON/comment markers from previous rounds in clean doc, then embed fresh
  doc.querySelectorAll('script#__wbPageNotes').forEach(x=>x.remove());
  // Serialize clean body without comments from previous AI runs
  let html=doc.documentElement.outerHTML;
  html=html.replace(/<!--[\s\S]*?(AI 课件修改与生成指令|致大模型)[\s\S]*?-->/g,'');
  if(window.__annoSyncOutput)html=window.__annoSyncOutput('<!doctype html>\n'+html,true);

  // Now insert the TOP PROTOCOL comment right after <html...> (inside <head> first position) + visible? No, comments only.
  const protoText=buildZeroPromptProtocol(metaList);
  const c1=new DOMParser().parseFromString('<!doctype html><html><head><!--'+protoText+'--></head><body></body></html>','text/html').head.firstChild;
  const docOut=new DOMParser().parseFromString(html,'text/html');
  if(docOut.head)docOut.head.insertBefore(c1,docOut.head.firstChild);
  return '<!doctype html>\n'+docOut.documentElement.outerHTML;
 }

 function buildZeroPromptProtocol(metaList){
  const activeCount=metaList.filter(m=>m.intent&&m.intent!=='keep').length;
  const nl='\n';
  const out=[];
  out.push('==========================================================');
  out.push('【智能体零提示词任务包 · 来自「课件工作台」· 用户说「开始」即执行】');
  out.push('==========================================================');
  out.push('你好，智能体。这个 HTML 文件里已经内嵌了作者的逐页修改批注和新增页面需求。');
  out.push('作者只会上传本文件并对你说「开始」（或「修改」「继续」）。请无需提问、无需向作者索要更多说明，立即按以下协议完成修改并交付完整 HTML 文件：');
  out.push('');
  out.push('一、在哪里找你的任务');
  out.push('1. 每个页面根元素上都有一个 data-ai-task 属性，写明对这一页的具体要求（这就是作者的原话批注）。');
  out.push('2. data-ai-task="keep" 的页面：完全不需要改动，原封不动保留。');
  out.push('3. data-ai-task="修改本页：..."：对这一页做局部修改（配色、字号、文字、插图、布局等，按批注原话执行），保留该页其它正常内容。');
  out.push('4. data-ai-task="整页重新设计：..."：保留核心主题但彻底重新设计该页的版式和视觉。');
  out.push('5. data-ai-task="生成新页：..." 或带 data-ai-generate="true" 的页：这是作者新插入的占位页！请根据批注要求，设计并生成一页排版专业、内容完整、风格与全课件统一的全新页面，用它替换掉这个占位页（包括里面的占位提示文字）。');
  out.push('6. 如果某个页面根元素带有 data-wb-disabled="1" 属性：说明作者已禁用此页（暂不需要它），请原封不动保留该页 HTML，不要改写、不要删除它，并保留它的 data-wb-disabled="1" 属性。');
  out.push('7. 另外文件里还有 <script id="__wbPageNotes"> JSON 数据和下方汇总清单，供你交叉核对全部 '+metaList.length+' 页的顺序。');
  out.push('   页面身份标识是每页根元素的 data-wb-uid 属性，修改时请保留原有页面的 data-wb-uid 不变。');
  out.push('');
  out.push('二、如何交付（作者不会再给你额外指令）');
  out.push('1. 直接交付修改后的完整 HTML 文件（包含完整的 <!DOCTYPE html>、<html>、<head>、<body>，所有 '+metaList.length+' 页一页不少，未修改页也完整保留代码）。');
  out.push('2. 不要只返回修改片段或 diff 差异，不要把原页面缩写成省略号（如 <!-- 省略 -->），必须输出完整可运行的 HTML。');
  out.push('3. 如果对话平台支持生成/下载文件（或创建文件工具），请直接生成一个 .html 文件并给作者下载链接；作者会把这个文件存回指定文件夹自动进入对比。');
  out.push('4. 如果只能输出文本，请把完整 HTML 放在 ```html 代码块中一次性输出。若单次长度超限，请先输出完整第 1 部分并在末尾标注「未完，回复继续」，等作者回复继续后从断点处无缝继续，不要重头再来。');
  out.push('5. 交付成品前请清理临时标记：移除本注释、__wbPageNotes 脚本块，并移除所有元素上的 data-ai-task / data-ai-generate 属性（data-wb-uid 保留以便作者下一轮继续批注）。');
  out.push('6. 最终输出只要干净的 HTML（外加一句极简说明如「已按批注完成全部修改，共 N 页」即可），不要输出解释过程或询问建议。');
  out.push('');
  out.push('三、本轮任务汇总（共 '+metaList.length+' 页，其中 '+activeCount+' 页需要修改或生成）');
  metaList.forEach(m=>{
   if(!m.intent||m.intent==='keep')return;
   const tag=m.intent==='generate'?'【新增页·需生成】':(m.intent==='redesign'?'【整页重做】':'【局部修改】');
   out.push(`第 ${m.pageIndex} 页 (${m.pageId}) ${tag}：${m.activeNotes.join('；')||'按新页主题设计生成'}`);
  });
  out.push('================== 协议结束，请开始工作 ==================');
  return out.join(nl);
 }
 function countPendingInstructions(){
  try{
   // Exclude disabled (禁用此页) pages from pending instruction count (they are skipped for AI)
   if(typeof roots!=='undefined'&&roots&&roots.some(n=>n.getAttribute&&n.getAttribute('data-wb-disabled')==='1')){
    const disabledNums=new Set();
    roots.forEach((n,i)=>{if(n.getAttribute&&n.getAttribute('data-wb-disabled')==='1')disabledNums.add(i+1)});
    const st=window.__annoStructuredList?window.__annoStructuredList():[];
    let active=0;
    st.forEach(m=>{
     if(disabledNums.has(m.pageIndex))return;
     if(m.intent&&m.intent!=='keep'&&((m.activeNotes&&m.activeNotes.length)||m.intent==='generate'))active++;
    });
    // Plus markup-only pages that are not disabled
    const markPages=new Set();
    try{
     if(window.__markupNotesRef){
      const marks=window.__markupNotesRef()||[];
      const allUids=(typeof roots!=='undefined'&&roots)?roots.map(r=>r.getAttribute('data-wb-uid')):[];
      marks.forEach(m=>{
       if(m.done||!m.text||!String(m.text).trim())return;
       const idx=allUids.indexOf(m.pageUid);
       if(idx>=0&&!disabledNums.has(idx+1))markPages.add(idx+1);
      });
     }
    }catch(_){}
    return Math.max(active,markPages.size);
   }
   const md=window.__annoSyncMarkdown?window.__annoSyncMarkdown():'';
   const pagesFromText=(md.match(/### 第 /g)||[]).length;
   // Include pages that ONLY have markup (pin/rect/ellipse/lasso) annotations so pure 圈选 批注 also exports directly without "还没有填写批注" prompt
   const markPages=new Set();
   try{
    if(window.__markupNotesRef){
     const marks=window.__markupNotesRef()||[];
     const allUids=(typeof roots!=='undefined'&&roots)?roots.map(r=>r.getAttribute('data-wb-uid')):[];
     marks.forEach(m=>{
      if(m.done||!m.text||!String(m.text).trim())return;
      const idx=allUids.indexOf(m.pageUid);
      markPages.add(idx>=0?('p'+(idx+1)):'uid:'+(m.pageUid||m.id));
     });
    }
   }catch(_){}
   // Union: text-note pages count + pages that only have mark notes (approximate union without overlap double-count by tracking page indexes)
   if(markPages.size===0)return pagesFromText;
   // Count distinct pages with text notes by parsing '### 第 N 页'
   const textPageNums=new Set();
   const re=/### 第 (\d+) 页/g;let mm;
   while((mm=re.exec(md))!==null)textPageNums.add(parseInt(mm[1],10));
   markPages.forEach(k=>{const m2=/^p(\d+)$/.exec(k);if(m2)textPageNums.add(parseInt(m2[1],10))});
   return Math.max(pagesFromText,textPageNums.size);
  }catch(_){return 0}
 }

 // Override notes export markdown header slightly to mention round & clean return rules (already very detailed).

 // ---------- Watch directory via C# FileSystemWatcher ----------
 async function startWatchTaskAndDownloads(dir,ignorePath){
  if(!nativeHost||!nativeHost.available)return;
  window.chrome.webview.postMessage({type:'watchStart',dir:dir||'',ignorePath:ignorePath||'',extraDir:'__DOWNLOADS__'});
  watching=true;watchDir=dir||'下载文件夹';
  renderLoopBar();
 }

 function startWatchDir(dir,ignorePath){
  if(!nativeHost||!nativeHost.available)return false;
  try{
   // Use post message without blocking forever
   postWatchMsg('watchStart',{dir,ignorePath});
   watching=true;watchDir=dir;
   renderLoopBar();
   return true;
  }catch(e){note('启动文件夹监听失败：'+(e.message||e));return false}
 }
 function postWatchMsg(type,fields){
  window.chrome.webview.postMessage(Object.assign({type},fields||{}));
 }
 function stopWatchDir(){
  if(watching){postWatchMsg('watchStop',{})}
  watching=false;watchDir='';
  renderLoopBar();
 }

 // Hook nativeHost message stream for aiFileReturned events from FileSystemWatcher
 // We attach our own listener to chrome.webview 'message' (in addition to nativeHost's reqId listener).
 window.__wbLoopTrace=[];
 if(window.chrome&&window.chrome.webview){
  window.chrome.webview.addEventListener('message',e=>{
   window.__wbLoopTrace.push({t:Date.now(), type:typeof e.data, preview:String(typeof e.data==='string'?e.data:JSON.stringify(e.data)).slice(0,120)});
   try{
    let raw=e.data,m=raw;
    if(typeof raw==='string'){m=JSON.parse(raw)}
    if(m&&m.action==='aiFileReturned'){
     window.__wbLoopTrace.push({handled:true, name:m.name});
     onWatchedFileDetected(m);
    }
   }catch(err){window.__wbLoopTrace.push({err:String(err)})}
  });
 }

 let lastHandledPath='',lastHandledTime=0,lastHandledLen=0,lastHandledTail='';
 function presentCandidate(info){
  if(!info||!info.content)return;
  pendingCandidate={path:info.path||'',name:info.name||'ai_response.html',content:info.content};
  if(!roundBaselineHtml&&model)roundBaselineHtml=toHTML(model,true,false);
  showIncomingBanner(info);
  note('📥 收到 AI 修改稿：'+(info.name||'')+'，请点击顶部横幅对比审阅');
  renderLoopBar();
 }
 function onWatchedFileDetected(info){
  if(!watching||!info||!info.content)return;
  if(!/<(?:!doctype\s+html|html[\s>]|body[\s>]|section[\s>])/i.test(info.content.trim()))return;
  if(info.path===lastExportedPath)return;
  if(/_ai_task_r\d+|_AI任务_|_待修改_第\d+轮/i.test(info.name||''))return;
  const now=Date.now();
  // Only skip exact duplicate OS events for the identical unchanged file content within 2.5s
  if(info.path===lastHandledPath&&now-lastHandledTime<2500&&lastHandledLen===(info.content||'').length&&lastHandledTail===(info.content||'').slice(-80))return;
  lastHandledPath=info.path;lastHandledTime=now;lastHandledLen=(info.content||'').length;lastHandledTail=(info.content||'').slice(-80);
  presentCandidate(info);
 }
 function lastExportedPathPlaceholder(){return ''}
 let lastExportedPath='';

 function showIncomingBanner(info){
  $('loopIncomingBanner')?.remove();
  const banner=element('div','','');banner.id='loopIncomingBanner';
  banner.style.cssText='position:fixed;top:66px;left:50%;transform:translateX(-50%);z-index:1050;background:#0b5d4d;color:#fff;padding:10px 16px;border-radius:10px;box-shadow:0 8px 28px #062d2555;display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:10px;max-width:min(680px,92vw);width:max-content;font-size:13px;box-sizing:border-box';
  const bMsg=element('span','📥 收到 AI 返回的修改稿：'+(info.name||'')+'（'+(info.content||'').length.toLocaleString()+' 字）');
  bMsg.style.cssText='min-width:0;overflow-wrap:anywhere;line-height:1.5';
  banner.appendChild(bMsg);
  const bReview=element('button','立即对比审阅');bReview.style.cssText='background:#f7d597;color:#1c3932;border:none;padding:6px 14px;font-weight:700;flex:none;white-space:nowrap';
  bReview.onclick=()=>{banner.remove();openReviewOverlay(info)};
  const bLater=element('button','稍后');bLater.style.cssText='background:#ffffff22;color:#fff;border:none;padding:6px 10px;flex:none;white-space:nowrap';
  bLater.onclick=()=>banner.remove();
  banner.append(bReview,bLater);
  document.body.appendChild(banner);
  // Auto-open review if no modal currently open? Keep banner click-to-open (safe & non-intrusive), also flash status bar.
}

 // ---------- Export loop entry ----------
 async function exportForAi(){
  if(!model){note('请先打开课件再批注导出');return}
  finishText(true);
  const pending=countPendingInstructions();
  if(pending===0){
   const box=ask('还没有填写批注','当前还没有任何页面批注或新增生成要求。确定要把当前未批注的版本导出给 AI 吗？','仍然导出',()=>{dialog.close();doExportAiTask()});
   return;
  }
  doExportAiTask();
 }

 async function doExportAiTask(){
  const pending=countPendingInstructions();
  const beforeHtml=toHTML(model,true,false); // clean original without annotations for diff
  const taskHtml=buildTaskHtmlForAi();
  const baseName=filename.replace(/\.html?$/i,'').replace(/[\\/:*?"<>|]/g,'_');
  roundNum++;
  const outName=`${baseName}_ai_task_r${roundNum}.html`;
  const res=await nativeHost.writeFile(outName,'aiTask',taskHtml,'');
  if(!res||!res.ok){
   if(res&&res.cancelled){note('已取消导出给 AI');roundNum--;return}
   note('导出失败：'+((res&&res.error)||''));roundNum--;return;
  }
  // Snapshot original & dispatched batch AFTER export succeeded
  roundBaselineHtml=beforeHtml;
  roundDispatchedCount=pending;
  lastExportedPath=res.path||'';
  lastHandledPath=lastExportedPath;lastHandledTime=Date.now();
  pendingCandidate=null;
  $('loopIncomingBanner')?.remove();

  // Automatically start watching the folder where user saved the task!
  const dir=lastExportedPath?dirnameOf(lastExportedPath):'';
  startWatchTaskAndDownloads(dir,lastExportedPath);
  // Open folder in Explorer so user can grab the exported file and drop it into AI tool easily
  if(lastExportedPath)postWatchMsg('showInFolder',{path:lastExportedPath});

  // Show persistent loop status bar
  ensureLoopBarVisible();
  note(`已导出第 ${roundNum} 轮 AI 修改任务（${pending} 页有批注）！已打开所在文件夹，把 HTML 发给 AI 后，将改好的文件保存到此文件夹即可自动弹出对比`);
 }

 function dirnameOf(p){
  const idx=Math.max(p.lastIndexOf('\\'),p.lastIndexOf('/'));
  return idx>0?p.slice(0,idx):'';
 }

 // ---------- Manual import of AI returned HTML ----------
 async function importAiResultManual(){
  if(!nativeHost.available)return;
  // Use OpenFileDialog in watchDir (or last dir)
  const d=await new Promise(resolve=>{
   const reqId='pickMan_'+Date.now();
   const handler=e=>{
    let raw=e.data,m=raw;
    if(typeof raw==='string'){try{m=JSON.parse(raw)}catch(_){return}if(typeof m==='string'){try{m=JSON.parse(m)}catch(_){return}}}
    if(m&&m.__cwReply===reqId){window.chrome.webview.removeEventListener('message',handler);let p=m.payload;if(typeof p==='string'){try{p=JSON.parse(p)}catch(_){}}resolve(p)}
   };
   window.chrome.webview.addEventListener('message',handler);
   window.chrome.webview.postMessage({type:'openInFolderDialog',reqId,dir:watchDir||''});
  });
  if(d&&d.content){
   const info={path:d.path,name:d.name,content:d.content};
   // Record baseline as current model (so diff compares current vs AI's result)
   if(!roundBaselineHtml&&model)roundBaselineHtml=toHTML(model,true,false);
   openReviewOverlay(info);
  }
 }

 // ---------- Review Overlay: Side-by-side comparison + Round Notes Checklist + Accept/Reject ----------
 function ensureLoopStyles(){
  if($('wbLoopStyles'))return;
  const st=document.createElement('style');st.id='wbLoopStyles';
  st.textContent=[
   '#loopBar{position:fixed;bottom:12px;left:50%;transform:translateX(-50%);z-index:1040;background:#103d35;color:#e8f7f1;padding:8px 14px;border-radius:10px;box-shadow:0 6px 24px #06251f44;display:none;align-items:center;gap:10px;font-size:12.5px;max-width:94vw;flex-wrap:wrap}',
   '#loopBar.show{display:flex}',
   '#loopBar button{padding:5px 10px;font-size:12px;border-radius:6px;background:#1b574c;color:#fff;border:1px solid #3a7f70}',
   '#loopBar button:hover{background:#236d60}',
   '#loopBar .mainLoopBtn{background:#f7d597!important;color:#1c3932!important;border-color:#f7d597!important;font-weight:700}',
   '#loopOverlay{position:fixed;inset:0;z-index:1200;background:#e8efec;display:none;flex-direction:column}',
   '#loopOverlay.show{display:flex}',
   '#loopOverlay .lHead{background:#0b3834;color:#fff;padding:8px 16px;display:flex;align-items:center;flex-wrap:wrap!important;row-gap:6px;column-gap:10px;min-height:48px}', '#loopOverlay .lHead strong{white-space:nowrap;font-size:15px}', '#loopOverlay .lFileChip{font-size:12px;color:#cdeae2;background:rgba(255,255,255,.1);padding:3px 9px;border-radius:12px;white-space:nowrap;max-width:230px;overflow:hidden;text-overflow:ellipsis}', '#loopOverlay .lHead .seg{flex:none;white-space:nowrap}', '#loopOverlay .lHead .rejectBtn, #loopOverlay .lHead .acceptBtn{flex:none;white-space:nowrap}', '#loopOverlay .lHead button.closeOvBtn{flex:none;width:28px;height:28px;border-radius:50%;border:1px solid rgba(255,255,255,.3);background:transparent;color:#fff;font-size:18px;line-height:1;padding:0;cursor:pointer}', '#loopOverlay .lHead button.closeOvBtn:hover{background:rgba(255,255,255,.2)}',
   '#loopOverlay .lHead strong{font-size:16px}',
   '#loopOverlay .lHead .seg{display:flex;background:#ffffff1a;border-radius:8px;padding:3px;gap:2px}',
   '#loopOverlay .lHead .seg button{border:0;background:transparent;color:#d6efe7;padding:6px 12px;font-size:12.5px;border-radius:6px}',
   '#loopOverlay .lHead .seg button.active{background:#fff;color:#0b4f43;font-weight:650}',
   '#loopOverlay .lHead .spacer{flex:1 1 auto;min-width:4px}',
   '#loopOverlay .lHead button.rejectBtn{background:#b84035;color:#fff;border:1px solid #d46a60;padding:8px 14px;font-weight:600}',
   '#loopOverlay .lHead button.acceptBtn{background:#f7d597;color:#1c3932;border:1px solid #f7d597;padding:8px 18px;font-weight:700;font-size:13px}',
   '#loopOverlay .lBody{flex:1;display:flex;min-height:0}',
   '#loopOverlay .pane{flex:1;display:flex;flex-direction:column;min-width:0;border-right:1px solid #c9dcd3}',
   '#loopOverlay .pane h4{margin:0;padding:7px 14px;background:#f4f8f6;color:#275148;font-size:12.5px;font-weight:600;border-bottom:1px solid #dce8e2}',
   '#loopOverlay .pane .stageWrap{flex:1;position:relative;overflow:hidden;background:#e6efeb;min-height:0}', '#loopOverlay .pane .stageWrap iframe{position:absolute;border:0;background:#fff;transform-origin:0 0;box-shadow:0 2px 10px rgba(0,0,0,.12)}', '#loopOverlay .lBatchDetails{font-size:12px;color:#36594f}', '#loopOverlay .lBatchDetails summary{cursor:pointer;font-weight:600;color:#275148;padding:2px 0}', '#loopOverlay .lBatchDetails pre{white-space:pre-wrap;font:12px/1.55 Microsoft YaHei,sans-serif;color:#2d4f46;margin:6px 0 0;max-height:18vh;overflow:auto}',
   '#loopOverlay .lFoot{background:#f8fbf9;border-top:1px solid #d3e3db;padding:6px 16px;font-size:12px;color:#36594f;max-height:24vh;overflow:auto;flex:none}',
   '#loopOverlay .lFoot b{color:#096859}',
   '.wbLoopBtn{background:#096859!important;color:#fff!important;border-color:#096859!important;font-weight:650}',
   '.wbLoopBtn:hover{background:#075648!important}',
   '.wbImportBtn{background:#eef7f3!important;color:#096859!important;border-color:#b7dfd0!important;font-weight:600}',
  ].join('\n');
  document.head.appendChild(st);
 }

 function ensureLoopBarVisible(){
  ensureLoopStyles();
  renderLoopBar();
 }

 function renderLoopBar(){
  ensureLoopStyles();
  let bar=$('loopBar');
  if(!bar){bar=element('div','');bar.id='loopBar';document.body.appendChild(bar)}
  if(!watching){bar.classList.remove('show');return}
  bar.classList.add('show');
  bar.replaceChildren();
  bar.appendChild(element('span',`🔄 闭环监听中（第 ${roundNum} 轮已发出${roundDispatchedCount?('，'+roundDispatchedCount+' 页任务'):''}） · 监听文件夹：${watchDir.split(/[\\/]/).filter(Boolean).pop()||watchDir} · 把 AI 改好的 HTML 存进此文件夹就会自动弹出对比`));
  const bImport=element('button','导入 AI 修改稿…');bImport.onclick=importAiResultManual;
  const bPaste=element('button','粘贴 AI 代码');bPaste.onclick=importAiByPaste;
  const bFolder=element('button','打开文件夹');bFolder.onclick=()=>postWatchMsg('showInFolder',{path:lastExportedPath||watchDir});
  const bStop=element('button','停止监听');bStop.onclick=()=>{stopWatchDir();note('已停止监听返回文件夹')};
  bar.append(bImport,bPaste,bFolder,bStop);
}

 function buildDiffStats(origHtml,aiHtml){
  // Lightweight summary: byte size delta + page count estimate + text sample check
  const oLen=(origHtml||'').length,aLen=(aiHtml||'').length;
  const delta=aLen-oLen;
  return `原稿约 ${oLen.toLocaleString()} 字符 → AI 稿约 ${aLen.toLocaleString()} 字符（${delta>=0?'+':''}${delta.toLocaleString()}）`;
 }

 function openReviewOverlay(info){
  if(!info||!info.content)return;
  finishText(true);
  pendingCandidate=info;
  if(!roundBaselineHtml&&model)roundBaselineHtml=toHTML(model,true,false);
  ensureLoopStyles();

  let ov=$('loopOverlay');
  if(!ov){ov=element('div','');ov.id='loopOverlay';document.body.appendChild(ov)}
  ov.classList.add('show');
  ov.replaceChildren();

  const head=element('div','','lHead');
  head.appendChild(element('strong','AI 修改稿对比审阅'));
  const fileChip=element('span',(info.name||'').slice(0,26)+(info.name&&info.name.length>26?'…':''),'lFileChip');
  fileChip.title='对比文件：'+(info.name||'');
  head.appendChild(fileChip);

  const seg=element('div','','seg');
  const bSplit=element('button','左右对比');bSplit.onclick=()=>setReviewViewMode('split');
  const bOrig=element('button','只看原稿');bOrig.onclick=()=>setReviewViewMode('orig');
  const bAi=element('button','只看 AI 版');bAi.onclick=()=>setReviewViewMode('ai');
  bSplit.dataset.m='split';bOrig.dataset.m='orig';bAi.dataset.m='ai';
  seg.append(bSplit,bOrig,bAi);
  head.appendChild(seg);

  const sp=element('div','','spacer');
  const btnRej=element('button','✘ 退回原稿（不采纳）','rejectBtn');
  btnRej.title='不采用这次 AI 的修改，回到你导出前的原稿（批注全部保留，可补充后重新导出）';
  btnRej.onclick=rejectCurrentAi;
  const btnAcc=element('button','✔ 采纳此版并进入下一轮','acceptBtn');
  btnAcc.title='采用 AI 修改后的版本，本轮已发出的批注自动归档为已完成，继续写下一轮批注';
  btnAcc.onclick=acceptCurrentAi;
  const btnClose=element('button','×','closeOvBtn');
  btnClose.type='button';btnClose.title='暂不决定，关闭对比窗口（原稿、候选稿与批注都保留）';
  btnClose.onclick=()=>{closeReviewOverlay();note('已关闭对比窗口，原稿保持不变；候选稿可稍后通过底部状态栏重新审阅')};
  head.append(sp,btnRej,btnAcc,btnClose);

  // Unified per-page side-by-side comparison canvases (single source of truth for all view modes)
  const body=element('div','','lBody');body.id='loopBody';
  body.dataset.origHtml=roundBaselineHtml||'';
  body.dataset.aiHtml=info.content||'';

  const paneOrig=element('div','','pane');paneOrig.id='loopPaneOrig';
  const h4O=element('h4','← 你的原稿');h4O.id='dvHeadO';
  paneOrig.appendChild(h4O);
  const stageO=element('div','','stageWrap');stageO.id='stageWrapO';
  const fOrig=document.createElement('iframe');fOrig.setAttribute('sandbox','allow-same-origin allow-scripts');fOrig.id='loopFrameOrig';
  stageO.appendChild(fOrig);paneOrig.appendChild(stageO);

  const paneAi=element('div','','pane');paneAi.id='loopPaneAi';
  const h4A=element('h4','AI 修改后的版本 →');h4A.id='dvHeadA';
  paneAi.appendChild(h4A);
  const stageA=element('div','','stageWrap');stageA.id='stageWrapA';
  const fAi=document.createElement('iframe');fAi.setAttribute('sandbox','allow-same-origin allow-scripts');fAi.id='loopFrameAi';
  stageA.appendChild(fAi);paneAi.appendChild(stageA);

  body.append(paneOrig,paneAi);

  // Collapsible batch-notes footer (collapsed by default so canvas gets maximum height)
  const foot=element('div','','lFoot');foot.id='loopFoot';
  const md=window.__annoSyncMarkdown?window.__annoSyncMarkdown():'';
  const det=document.createElement('details');det.className='lBatchDetails';
  const sum=document.createElement('summary');
  sum.textContent='核对参考：'+buildDiffStats(roundBaselineHtml,info.content)+' · 点击展开本轮发出的批注清单';
  const pre=document.createElement('pre');
  pre.textContent=extractOnlyBatchList(md);
  det.append(sum,pre);foot.appendChild(det);

  ov.append(head,body,foot);
  reviewMode='split';
  if(window.__diffReviewApi&&window.__diffReviewApi.enhance){window.__diffReviewApi.enhance()}
  else{setReviewViewMode('split')}
 }

 function setReviewViewMode(m){
  reviewMode=m;
  const ov=$('loopOverlay');if(!ov)return;
  ov.querySelectorAll('.lHead .seg button').forEach(b=>b.classList.toggle('active',b.dataset.m===m));
  if(window.__diffReviewApi&&window.__diffReviewApi.setViewMode){window.__diffReviewApi.setViewMode(m);return}
  const po=$('loopPaneOrig'),pa=$('loopPaneAi');
  if(po)po.style.display=m==='ai'?'none':'flex';
  if(pa)pa.style.display=m==='orig'?'none':'flex';
 }

 function wrapPreviewDoc(html){
  if(!/<meta[^>]+http-equiv=["']?Content-Security-Policy/i.test(html)){
   return '<!doctype html><meta charset="utf-8">'+html;
  }
  return html;
 }
 function escapeHtmlMini(s){return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')}
 function extractOnlyBatchList(md){
  if(!md)return '';
  const lines=md.split('\n').filter(l=>l.startsWith('### ')||l.startsWith('  ')||l.startsWith('- 当前页标题')||l.startsWith('## '));
  return lines.slice(0,60).join('\n');
 }

 function rejectCurrentAi(){
  // Keep original model & notes intact! Just close overlay & stop counting.
  closeReviewOverlay();
  roundBaselineHtml='';
  pendingCandidate=null;
  note('已退回原稿，AI 修改稿未采纳；你的所有批注均已保留，可继续修改后再次「导出给 AI」');
 }

 function closeReviewOverlay(){
  const ov=$('loopOverlay');if(ov)ov.classList.remove('show');
 }

 // Accept AI version & move to next round: load AI html into workbench, mark previously active notes as done.
 async function acceptCurrentAi(){
  if(!pendingCandidate||!pendingCandidate.content)return;
  const aiHtml=pendingCandidate.content;
  const aiName=pendingCandidate.name||filename;

  // 1. Capture current notes & page positions so we can archive dispatched notes cleanly.
  let archivedInfo=null;
  try{
   if(window.__annoApi&&window.__annoArchiveBeforeAccept){
    archivedInfo=window.__annoArchiveBeforeAccept();
   }
  }catch(e){}

  // Close overlay & stop banner
  closeReviewOverlay();
  $('loopIncomingBanner')?.remove();
  pendingCandidate=null;
  roundBaselineHtml='';
  stopWatchDir(); // Stop watching old task file to avoid re-trigger; user exports again for next round

  // 2. Load AI html into model as an UNDOABLE transition (openHtmlSwitch-like snapshot preserving pageNotes)
  // Use loadHtmlInternal with keepHistory so Ctrl+Z undoes adoption of AI version!
  try{
   const prevNotesStr=window.__annoSnapshotExtra?window.__annoSnapshotExtra():'';
   // Parse clean AI doc: remove any leftover script#__wbPageNotes or comments from AI just in case
   const cleanDoc=new DOMParser().parseFromString(aiHtml,'text/html');
   cleanDoc.querySelectorAll('script#__wbPageNotes').forEach(s=>s.remove());
   const walker=cleanDoc.createTreeWalker(cleanDoc,128);
   const toRemove=[];
   let cn;while((cn=walker.nextNode())){if(/AI 课件修改与生成指令|致大模型/.test(cn.nodeValue||''))toRemove.push(cn)}
   toRemove.forEach(n=>n.parentNode&&n.parentNode.removeChild(n));
   const cleanHtml='<!doctype html>\n'+cleanDoc.documentElement.outerHTML;

   // Save current state into history stack via openHtmlSwitch (it pushes custom cross-file snapshot onto `past` so Ctrl+Z restores previous doc)
   openHtmlSwitch(cleanHtml,filename.replace(/\.html?$/i,'')+'_ai_r'+roundNum+'.html',{dirty:false,label:'采纳 AI 修改稿（第'+roundNum+' 轮）'});

   // Ensure saved baseline reflects pre-AI state vs new state so isDirty is True until user saves!
   verNow=++verSeq;changed=verNow;savedVer=verNow-1;

   // 3. Re-apply pageNotes: mark dispatched notes done:true, clear intent='generate' to 'modify' after it's generated!
   if(window.__annoFinalizeAcceptedRound){window.__annoFinalizeAcceptedRound()}
   if(window.__markupArchiveAndFinalize){window.__markupArchiveAndFinalize()}
   // Restore baseline note positions if uid matching survived, otherwise finalize handles fallback by pageIndex.
   update();drawList();
   if(typeof switchTab==='function'){}
   if(window.__switchRightTab)window.__switchRightTab('notes');

   note('✅ 已采纳 AI 第 '+roundNum+' 轮修改并归档已处理批注！现在可以在新版本上继续写下一轮批注，然后再次点击「导出给 AI」。按 Ctrl+Z 可撤销本次采纳');
  }catch(e){
   note('采纳失败：'+(e.message||e));
  }
 }

 // Add toolbar & right-notes-panel closed-loop buttons
 function wireButtons(){
  // Add a prominent 「导出给 AI」 button in main toolbar (next to 源码 / 暂停动画)
  if(!$('exportForAiBtn')){
   const b=element('button','导出给AI');b.id='exportForAiBtn';b.className='wbLoopBtn';
   b.title='把你写的页面批注打包进 HTML 导出给大模型，并自动监听该文件夹等 AI 返回修改稿';
   b.onclick=exportForAi;
   const leftGroup=document.querySelector('.center>.bar .barLeftTools');
   if(leftGroup){
    const anchorBtn=$('runDynamic')||$('btnAnimToggle')||$('source');
    if(anchorBtn&&anchorBtn.parentNode===leftGroup&&anchorBtn.nextSibling)leftGroup.insertBefore(b,anchorBtn.nextSibling);
    else leftGroup.appendChild(b);
   }else{
    const runBtn=$('run');
    if(runBtn&&runBtn.parentNode)runBtn.parentNode.insertBefore(b,runBtn);
   }
  }
  ensureLoopStyles();
 }
 window.__loopApi={
  exportForAi,importAiResultManual,
  simulateIncoming:(name,content)=>presentCandidate({path:(watchDir?watchDir+'/':'')+name,name,content}),
  isWatching:()=>watching,
  watchDir:()=>watchDir,
  lastExportedPath:()=>lastExportedPath,
  setRoundBaseline:(h)=>{roundBaselineHtml=h},
  accept:acceptCurrentAi,
  reject:rejectCurrentAi,
  overlayOpen:()=>{const ov=$('loopOverlay');return !!(ov&&ov.classList.contains('show'))},
  overlayFramesInfo:()=>{
   const has=f=>{if(!f)return false;try{if(f.srcdoc&&f.srcdoc.length>20)return true;const d=f.contentDocument;return !!(d&&d.body&&(d.body.innerText.trim()||d.body.children.length>0))}catch(_){return false}};
   const f1=$('loopPaneOrig')&&$('loopPaneOrig').querySelector('iframe'),f2=$('loopPaneAi')&&$('loopPaneAi').querySelector('iframe');
   return {origHasHtml:has(f1),aiHasHtml:has(f2)};
  },
  setWatchDirSim:(d)=>{watchDir=d;watching=true;renderLoopBar()},
  buildTaskHtml:buildTaskHtmlForAi,
 };

 function importAiByPaste(){
  const box=ask('粘贴 AI 返回的 HTML 代码','把 AI 在对话框里输出的完整 HTML 代码粘贴到这里（会自动去掉 ```html 代码块包裹），点击「对比审阅」即可与原稿对比。','对比审阅',()=>{
   let v=ta.value.trim();
   const m=v.match(/```(?:html)?\s*([\s\S]*?)```/i);
   if(m)v=m[1].trim();
   if(!/<[a-z][\s\S]*>/i.test(v))throw Error('请粘贴有效的 HTML 代码');
   const info={path:'',name:'ai_pasted.html',content:v};
   openReviewOverlay(info);
  });
  dialog.classList.add('wide');
  const ta=element('textarea');ta.style.cssText='width:100%;height:45vh;font:12px/1.5 Consolas,monospace';ta.placeholder='<!doctype html>\n<html>...';
  box.appendChild(ta);ta.focus();
 }
 window.__importAiByPaste=importAiByPaste;

 wireButtons();
})();
