# -*- coding: utf-8 -*-
"""
Clean single-source builder for 课件工作台 desktop assets.
Reads the original HTML workbench file and composes:
  - wb_core.js : native bridge, fast unified undo stack (incremental + snapshot steps), Word-like save, dynamic render
  - wb_ui.js   : anti-jitter layout lock, always-returnable panels (X / Esc / Back button), global shortcuts
Never modifies the original source HTML.
"""
import os
import re

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC_HTML = os.path.join(ROOT_DIR, "src", "base.html")
MODULE_DIR = os.path.join(ROOT_DIR, "src", "app")
OUT_DIR = os.path.join(ROOT_DIR, "build")
APP_HTML = os.path.join(OUT_DIR, "app.html")
ICON_PATH = os.path.join(OUT_DIR, "app.ico")
os.makedirs(OUT_DIR, exist_ok=True)


def replace_once(text, old, new):
    n = text.count(old)
    if n != 1:
        raise SystemExit(f"Patch anchor mismatch: expected 1 occurrence, found {n}: {old[:120]!r}")
    return text.replace(old, new, 1)


def esc_js(src):
    return re.sub(r"</script", r"<\/script", src, flags=re.I)


def replace_range(text, start_marker, end_marker, replacement):
    i = text.index(start_marker)
    j = text.index(end_marker, i)
    return text[:i] + replacement + text[j:]


def build_html():
    with open(SRC_HTML, "rb") as f:
        text = f.read().decode("utf-8")

    wb_core = open(os.path.join(MODULE_DIR, "wb_core.js"), encoding="utf-8").read()
    wb_ui = open(os.path.join(MODULE_DIR, "wb_ui.js"), encoding="utf-8").read()
    wb_anno = open(os.path.join(MODULE_DIR, "wb_annotations.js"), encoding="utf-8").read()
    wb_loop = open(os.path.join(MODULE_DIR, "wb_loop.js"), encoding="utf-8").read()
    wb_mcp_client = open(os.path.join(MODULE_DIR, "wb_mcp_client.js"), encoding="utf-8").read()
    wb_markup = open(os.path.join(MODULE_DIR, "wb_markup.js"), encoding="utf-8").read()
    wb_ps_tools = open(os.path.join(MODULE_DIR, "wb_ps_tools.js"), encoding="utf-8").read()
    wb_format_tool = open(os.path.join(MODULE_DIR, "wb_format_tool.js"), encoding="utf-8").read()
    wb_tool_arbiter = open(os.path.join(MODULE_DIR, "wb_tool_arbiter.js"), encoding="utf-8").read()
    wb_recent = open(os.path.join(MODULE_DIR, "wb_recent.js"), encoding="utf-8").read()
    wb_pro_suite = open(os.path.join(MODULE_DIR, "wb_pro_suite.js"), encoding="utf-8").read()
    wb_diff_review = open(os.path.join(MODULE_DIR, "wb_diff_review.js"), encoding="utf-8").read()
    wb_locate_page = open(os.path.join(MODULE_DIR, "wb_locate_page.js"), encoding="utf-8").read()
    wb_page_box = open(os.path.join(MODULE_DIR, "wb_page_box.js"), encoding="utf-8").read()
    wb_thumb_fix = open(os.path.join(MODULE_DIR, "wb_thumb_fix.js"), encoding="utf-8").read()
    wb_stability = open(os.path.join(MODULE_DIR, "wb_stability.js"), encoding="utf-8").read()
    wb_mcp_pro = open(os.path.join(MODULE_DIR, "wb_mcp_pro.js"), encoding="utf-8").read()
    wb_disabled_pages = open(os.path.join(MODULE_DIR, "wb_disabled_pages.js"), encoding="utf-8").read()
    wb_motion = open(os.path.join(MODULE_DIR, "wb_motion.js"), encoding="utf-8").read()
    wb_settings = open(os.path.join(MODULE_DIR, "wb_settings.js"), encoding="utf-8").read()
    wb_multiwindow = open(os.path.join(MODULE_DIR, "wb_multiwindow.js"), encoding="utf-8").read()

    # 1. Remove external Cloudflare beacon -> 100% offline.
    text, n = re.subn(
        r'<script type="module" src="https://static\.cloudflareinsights\.com/[^"]*"[^>]*></script>\s*',
        "",
        text,
    )
    assert n == 1

    # 2. Branding.
    text = replace_once(text, "<title>HTML 工作台</title>", "<title>课件工作台</title>")
    text = replace_once(text, "<strong>HTML 工作台</strong>", "<strong>课件工作台</strong>")
    text = replace_once(
        text,
        "document.body.className='home';document.title='HTML 工作台';$('choose').focus()",
        "document.body.className='home';document.title='课件工作台';$('choose').focus()",
    )
    text = replace_once(
        text,
        "$('filename').textContent=name;$('filename').title=name;document.title=name+' · HTML 工作台';",
        "$('filename').textContent=name;$('filename').title=name;document.title=name+' · 课件工作台';",
    )

    # 3. Preserve SVG SMIL animation elements (horse animations!) in edit canvas and export.
    text = replace_once(
        text,
        "noscript,template,foreignObject,animate,animateMotion,animateTransform,set,style[media=print]",
        "noscript,template,foreignObject,style[media=print]",
    )

    # 3b. CRITICAL anti-jitter fix: original ResizeObserver(resize).observe($('space')) self-triggers at ~267 layouts/sec
    # because resize() resizes #space's child and toggles scrollbars on #space. Observe stable outer .center instead, debounced to rAF.
    text = replace_once(
        text,
        "new ResizeObserver(resize).observe($('space'));",
        "(()=>{const target=document.querySelector('.center')||document.body;let scheduled=false,lastW=0,lastH=0;const run=()=>{scheduled=false;if(!model)return;const r=target.getBoundingClientRect();if(Math.abs(r.width-lastW)<1&&Math.abs(r.height-lastH)<1)return;lastW=r.width;lastH=r.height;resize()};new ResizeObserver(()=>{if(!scheduled){scheduled=true;requestAnimationFrame(run)}}).observe(target);window.addEventListener('resize',()=>{lastW=0;resize()})})();",
    )

    # 4. Add 「运行动态页」 toolbar button.
    text = replace_once(
        text,
        '<button id="source" aria-label="编辑源码" data-i="code">源码</button>',
        '<button id="source" aria-label="编辑源码" data-i="code">源码</button><button id="runDynamic" data-i="play" title="运行内嵌脚本生成完整内容后再编辑（适合动态报表、SVG动画页）" hidden>运行动态页</button>',
    )

    # 5. Brand header logo.
    new_logo = (
        r'\1<svg viewBox="0 0 36 36" aria-hidden="true">'
        r'<defs><linearGradient id="lgBrand" x1="0" y1="0" x2="1" y2="1">'
        r'<stop offset="0" stop-color="#1da98c"/><stop offset="1" stop-color="#0a5f50"/>'
        r'</linearGradient></defs>'
        r'<rect x="1" y="1" width="34" height="34" rx="9" fill="url(#lgBrand)"/>'
        r'<rect x="8" y="7" width="20" height="8" rx="2.5" transform="rotate(-8 18 11)" fill="#8ed6c1"/>'
        r'<rect x="8" y="11" width="21" height="15" rx="3" fill="#ffffff"/>'
        r'<rect x="11" y="14" width="10" height="2.4" rx="1.2" fill="#0e7a67"/>'
        r'<rect x="11" y="17.5" width="6" height="1.8" rx="0.9" fill="#7cc7b4"/>'
        r'<circle cx="26" cy="25" r="5.4" fill="#f4a259" stroke="#fff" stroke-width="1.8"/>'
        r'<path d="M24 26.6l3.8-3.8" stroke="#fff" stroke-width="1.7" stroke-linecap="round"/>'
        r'</svg>'
    )
    text, logo_n = re.subn(r'(<button id="homeBtn"[^>]*>)<svg viewBox="0 0 36 36"[^>]*>.*?</svg>', new_logo, text, count=1, flags=re.S)
    assert logo_n == 1

    # Ensure newly inserted pages get a fresh unique data-wb-uid (never inherit from cloned page).
    text = replace_once(
        text,
        "node.removeAttribute('id');node.removeAttribute('aria-current');",
        "node.removeAttribute('id');node.removeAttribute('data-wb-uid');node.removeAttribute('data-ai-task');node.removeAttribute('data-ai-generate');node.removeAttribute('data-wb-disabled');node.removeAttribute('data-ai-target-note');node.removeAttribute('aria-current');",
    )

    # Disable legacy #kind text write in setupPages (wb_stability.js syncKindLabel owns #kind label in lockstep with #count)
    if "$('kind').textContent='分页方式　'+out.mode;" in text:
        text = text.replace("$('kind').textContent='分页方式　'+out.mode;", "/*origKindWriteDisabled*/", 1)

    # 6. setupPages must NOT wipe undo stacks past/future.
    text = replace_once(
        text,
        "$('find').value='';$('pages').scrollTop=0;past=[];future=[];drawList();render()",
        "$('find').value='';$('pages').scrollTop=0;drawList();render()",
    )

    # 7. Replace update() .. detect() with unified timeline update/record/travel/doUndo/doRedo.
    update_block = r"""function update(){
 if(!model)return;
 const dirty=isDirty();
 $('status').textContent=dirty?'未保存':'已保存';
 $('status').classList.toggle('unsaved',dirty);
 $('undo').disabled=!past.length;$('redo').disabled=!future.length;
 const i=roots.indexOf(here);
 $('back').disabled=i<=0;$('next').disabled=i>=roots.length-1;
 const vis=visible(),idx=vis.indexOf(idOf(here));
 $('up').disabled=idx<=0;$('down').disabled=idx<0||idx===vis.length-1;
 $('position').textContent=(i+1)+' / '+roots.length;$('position').title=pageTitle(here);
 $('status').title=(dirty?'有未保存修改':'已保存')+' · 保存路径：'+(knownSavePath||'尚未指定（首次保存选择位置）')+' · Ctrl+S 保存，Ctrl+Z 撤销';
}
function record(action,token=''){
 const top=past.at(-1),time=performance.now();
 if(token&&top&&top.kind!=='custom'&&top.token===token&&top.page===here&&!future.length&&time-top.time<900){
  top.forward=action.forward;top.after=++verSeq;top.time=time;
 }else{
  past.push({kind:'inc',back:action.back,forward:action.forward,target:action.target,structure:action.structure,sort:action.sort,anchor:action.anchor,page:here,token,time,before:verNow,after:++verSeq});
  if(past.length>150)past.shift();
 }
 verNow=past.at(-1).after;changed=verNow;future=[];update()
}
function travel(from,to,undo){
 if(!from.length||pageGesture||histLocked)return;
 finishText(true);
 const step=from.pop();
 if(step.kind==='custom'){
  travelCustom(step,undo);
  to.push(step);
  update();
  return;
 }
 (undo?step.back:step.forward)();
 to.push(step);verNow=undo?step.before:step.after;changed=verNow;
 if(!step.sort&&!step.structure){here=step.page;selected=step.target&&here.contains(step.target)?step.target:null}
 if(!model)return;
 if(!roots.includes(here))here=roots[0];
 drawList(!step.sort);if(step.sort)syncOrder();else render(true);
 inspect(selected);
 update();
}
function doUndo(){travel(past,future,true)}
function doRedo(){travel(future,past,false)}
window.doUndo=doUndo;window.doRedo=doRedo;
"""
    text = replace_range(text, "function update(){", "function detect(doc,selector='auto'){", update_block)

    # 8. Replace loadHtml() with loadHtmlCore + history-aware loadHtmlInternal.
    text = replace_range(text, "function loadHtml(raw,name,isSample=false,rawChange=false,settings={}){", "async function readFile(file){",
        r"""function loadHtmlCore(raw,name,isSample=false,rawChange=false,settings={}){
 if(typeof raw!=='string')throw Error('工作台项目缺少 HTML 正文。');
 if(!raw.trim())throw Error('文件内容为空。');
 const doc=new DOMParser().parseFromString(raw,'text/html');
 if(!doc.body||doc.body.localName!=='body')throw Error('此文件没有可编辑的正文。');
 const packed=doc.querySelector('script#base[type="application/json"]'),seed=doc.querySelector('script#seed[type="application/json"]');
 if(packed&&seed&&doc.querySelector('#manager')&&!rawChange){
  if(settings.project)throw Error('请打开原始网页，避免在工作台内嵌套工作台。');
  const base=JSON.parse(packed.textContent),savedPlan=JSON.parse(seed.textContent);
  if(typeof base.deck!=='string'||savedPlan.plans||Object.keys(savedPlan.pages||{}).length)
   throw Error('这份旧工作台包含独立编辑数据，请先导出课堂演示 HTML 再导入，以免遗漏修改。');
  loadHtmlInternal(base.deck,base.sourceName||name.replace(/(_可编辑工作台|_工作台).*?\.html?$/i,'.html'),false,{project:true,keepHistory:false});
  note('已从旧工作台提取原始网页。导出后只包含网页内容。');return
 }
 const data=doc.querySelector('script#example[type="application/json"]');
 if(data&&doc.querySelector('#pages')&&doc.querySelector('#screen')){
  if(!rawChange&&!settings.project){
   const old=JSON.parse(data.textContent);
   const project=typeof old==='string'?{html:old,name:'sample.html',sample:true}:old;
   if(!project?.html)throw Error('这是空白工作台，请打开需要编辑的 HTML 文件。');
   if(project?.html)return loadHtmlInternal(project.html,project.name||name,!!project.sample,{...project,project:true,keepHistory:false})
  }
  throw Error('请选择工作台内的原始网页，避免嵌套编辑器。')
 }
 let selector=settings.selector||'auto',out;
 try{out=detect(doc,selector)}catch(e){out=detect(doc,'body');selector='body';note(e.message+' 已按整页载入。')}
 pageGesture?.cancel();finishText(false);model=doc;filename=String(name||'untitled.html');example=isSample;allowPlay=false;
 document.body.className='home'===document.body.className?'home':document.body.className;
 document.body.classList.remove('home','nav','zen');zoom=1;compact=!!settings.compact;
 idMap=new WeakMap();counter=0;changed=rawChange?++serial:0;
 const prevSavedVer=savedVer;
 if(settings.deferRender){
  roots=out.list;rule=selector;here=roots[0];selected=null;
 }else{
  setupPages(out,selector);
 }
 $('runDynamic').hidden=!hasDynamicScripts(doc);
 if(window.__annoOnLoad)window.__annoOnLoad(doc);if(window.__markupOnDocLoad)window.__markupOnDocLoad(doc);
 if(!settings.deferRender&&Number.isInteger(settings.page)&&settings.page>0)navigate(roots[Math.min(settings.page,roots.length-1)]);
 if(typeof window.__applyPerfMode==='function')window.__applyPerfMode();
 update();
}
function loadHtml(raw,name,isSample=false,rawChange=false,settings={}){
 loadHtmlInternal(raw,name,isSample,{...settings,keepHistory:false});
}
function loadHtmlInternal(raw,name,isSample,settings){
 settings=settings||{};
 const keepHist=!!settings.keepHistory;
 const prevPast=past,prevFuture=future,prevSavedVer=savedVer,prevKnownPath=knownSavePath,prevVerNow=verNow;
 loadHtmlCore(raw,name,isSample,!!settings.legacyRawChange,settings);
 if(keepHist){
  past=prevPast;future=prevFuture;savedVer=prevSavedVer;
  if(settings.keepKnownPath)knownSavePath=prevKnownPath;else knownSavePath='';
  if(settings.keepVer)verNow=prevVerNow;
  changed=verNow;
 }else{
  past=[];future=[];knownSavePath='';
  verNow=++verSeq;changed=verNow;
  savedVer=settings.initialDirty?(verNow-1):verNow;
 }
 $('runDynamic').hidden=!hasDynamicScripts(model);
 if(typeof applyPerfAndRefresh==='function')applyPerfAndRefresh();
 resetList();render();drawList();update();
 if(!settings.project&&!settings.noAutoRender&&settings._allowDynamicPrompt!==false&&hasDynamicScripts(model)){
  maybeOfferDynamicPrompt();
 }
}

""")
    # NOTE: loadHtmlCore sets savedVer twice via setupPages? setupPages doesn't touch savedVer; loadHtmlCore sets savedVer at end. Fine.

    # 9. Replace pagination(), editSource(), saveProject(), saveFile() with undoable versions (between saveProject and help).
    text = replace_range(text, "function saveProject(){", "function help(){",
        r"""function saveProject(){saveWorkbenchCopy()}
function saveFile(){exportHtmlDialog()}
function pagination(){
 let choice,field;
 const box=ask('设置分页','只改变页面的划分方式，不删除内容。应用后随时可按 Ctrl+Z 撤销。','应用分页',()=>{
  const next=choice.value==='custom'?field.value.trim():choice.value;
  if(!next)throw Error('请输入分页选择器。');
  const out=detect(model,next);
  if(next!==rule){
   const snapBefore=snapshotDoc();snapBefore.verBefore=verNow;snapBefore.savedVer=savedVer;
   setupPages(out,next);
   pushBigSnapshot(snapBefore,'设置分页');
  }
  return true
 });
 const options=[['auto','自动识别'],['body','整份文档作为一页'],['section','按 section 分页'],['article','按 article 分页'],['.slide','按 .slide 分页'],['.page','按 .page 分页'],['custom','自定义 CSS 选择器']];
 const type=options.some(([v])=>v===rule)?rule:'custom';
 const sel=inputField('分页方式',type,v=>{css.hidden=v!=='custom'},'select',options);
 const css=inputField('页面选择器',type==='custom'?rule:'main > section',()=>{});css.hidden=type!=='custom';
 choice=sel.lastChild;field=css.lastChild;box.append(sel,css)
}
function editSource(){
 let text,original='';
 const box=ask('编辑 HTML 源码','修改 HTML 代码。应用后所有撤销记录保留，按 Ctrl+Z 可退回。','应用源码',()=>{
  if(text.dataset.loading==='1'){throw Error('源码正在载入，请稍候 1 秒再点应用。')}
  if(text.value!==original){
   const snap=snapshotDoc();snap.verBefore=verNow;snap.savedVer=savedVer;
   loadHtmlInternal(text.value,filename,false,{selector:rule,page:roots.indexOf(here),size:$('size').value,compact,keepHistory:true,keepKnownPath:true});
   verNow=++verSeq;changed=verNow;
   pushBigSnapshot(snap,'编辑源码');
  }
 });
 dialog.classList.add('wide');
 text=element('textarea');text.id='sourceCode';text.setAttribute('aria-label','HTML 源码');
 text.placeholder='正在准备源码编辑器…';text.spellcheck=false;text.dataset.loading='1';text.readOnly=true;
 box.append(text);
 setTimeout(()=>{
  try{
   if(!text.isConnected)return;
   original=toHTML(model);
   text.value=original;text.readOnly=false;text.dataset.loading='0';text.placeholder='';
  }catch(e){text.placeholder='载入失败：'+(e.message||e)}
 },40);
}
""")

    # 10. replace editSource pushBigSnapshot verNow bug (it increments verNow twice) -> keep clean:
    # In pushBigSnapshot it uses beforeSnap.verBefore, and sets verNow = vAfter. In editSource we already set verNow=++verSeq so pushBigSnapshot uses prevVer = beforeSnap.verBefore (the exact pre-edit version!). So undo restores exact pre-edit verNow (== savedVer if clean)! Perfect.

    # 11. readFile input fallback -> undoable open
    text = replace_once(
        text,
        "  const open=()=>{loadHtml(content,file.name)};\n  if(changed!==saved)ask('打开新文件？','本次修改尚未保存。打开新文件会清空当前编辑记录。','继续打开',open);\n  else open()",
        "  const open=()=>{openHtmlSwitch(content,file.name,{prompt:true})};\n  openWithConfirm(open);",
    )

    # 12. Original keys(): remove legacy Ctrl+S / Ctrl+Z handlers (handled globally in wb_ui.js), keep arrows & Escape fallback.
    text = replace_range(text, "function keys(e){", "let exitTimer;",
        r"""function keys(e){
 if(menuKeys(e))return;
 if($('player').open||dialog.open||e.isComposing)return;
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='o'){e.preventDefault();$('open').click();return}
 if(!model)return;
 if(pageGesture){if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();pageGesture.cancel()}return}
 const mod=e.ctrlKey||e.metaKey,key=e.key.toLowerCase();
 if(e.target.closest?.('input,select,textarea,[contenteditable]'))return;
 if(!mod&&!e.altKey&&['arrowleft','arrowright'].includes(key)){e.preventDefault();$(key==='arrowleft'?'back':'next').click()}
 if(key==='escape'){if(marked.size){marked.clear();drawList()}inspect(null)}
}
""")

    # 13. Button bindings for undo/redo/project/save and blank/paste/homeBtn/choose.
    text = replace_once(text, "$('project').onclick=saveProject;$('save').onclick=saveFile;", "")
    text = replace_once(text, "$('undo').onclick=()=>travel(past,future,true);$('redo').onclick=()=>travel(future,past,false);",
                        "$('undo').onclick=()=>doUndo();$('redo').onclick=()=>doRedo();")

    text = replace_range(text, "$('blank').onclick=()=>loadHtml(", "$('addPage').onclick=()=>addPage();",
        r"""function freshBlankHtml(){
 return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>未命名文档</title>
<style>*{box-sizing:border-box}body{margin:0;color:#153e36;background:white;font:18px/1.7 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",system-ui,sans-serif}.page{padding:8vw;min-height:100vh;position:relative;break-after:page}.page:last-child{break-after:auto}h1,h2{font-size:clamp(30px,5vw,68px);line-height:1.28}p{font-size:clamp(16px,2.3vw,30px)}img{max-width:100%}</style></head>
<body><section class="page"></section></body></html>`
}
function goFreshBlank(){
 openHtmlSwitch(freshBlankHtml(),'untitled.html',{dirty:true,label:'新建空白页'});
}
$('blank').onclick=()=>{if(model)openWithConfirm(goFreshBlank);else goFreshBlank()};
$('paste').onclick=()=>{
 const b=ask('粘贴 HTML 源码','可以粘贴网页全文或一段 HTML。载入后按 Ctrl+Z 可撤销。','开始编辑',()=>{
  if(!area.value.trim())throw Error('请先粘贴内容。');
  const v=area.value;
  openWithConfirm(()=>openHtmlSwitch(v,'pasted.html',{dirty:true,label:'粘贴HTML'}));
 });
 dialog.classList.add('wide');const area=element('textarea');area.id='sourceCode';area.placeholder='<main>…</main>';area.spellcheck=false;b.append(area);area.focus()
};
$('choose').onclick=()=>$('open').click();$('homeBtn').onclick=dismissProject;
""")

    # 14. dismissProject -> home is itself an undoable custom step (Ctrl+Z on home brings document back).
    text = replace_range(text, "function dismissProject(){", "function inspectDocument(){",
        r"""function dismissProject(){
 if(!model)return;
 const end=()=>{
  const prev=snapshotDoc();prev.verBefore=verNow;prev.savedVer=savedVer;prev.knownPath=knownSavePath;
  const keepPast=past.slice(),keepFuture=future.slice();
  pageGesture?.cancel();finishText(false);
  model=null;selected=null;roots=[];here=null;
  marked.clear();items=[];replica.clear();previewPeers.clear();cardMap.clear();fullMap=frameSource=cacheDoc=oldCanvas=lastSelect=null;
  backgrounds.clear();baseStyle='';styleList=[];allowPlay=false;codeDriven=false;deck=false;
  miniIO.disconnect();$('pages').replaceChildren();$('fields').replaceChildren();$('objects').replaceChildren();
  if(mirror){mirror.body.replaceChildren();mirror.head.querySelectorAll('style').forEach(el=>el.remove())}
  $('htmlFile').value='';$('imageFile').value='';$('imageFile').onchange=null;
  document.body.className='home';document.title='课件工作台';$('choose').focus();
  // Push home transition onto the SAME undo timeline so Ctrl+Z restores the document AND its undo history!
  const homeSnap={home:true,filePath:knownSavePath,verBefore:verNow,savedVer:savedVer};
  past.length=0;past.push(...keepPast);
  const vBefore=verNow,vAfter=++verSeq;verNow=vAfter;
  homeSnap.verAfter=vAfter;homeSnap.verAfterRestore=vAfter;
  prev.home=false;
  // Store step with custom metadata: undo restores prev + its history; redo returns home + its history.
  past.push({kind:'homeSwitch',backSnap:prev,homeSnap,vBefore,vAfter,savedVerBefore:prev.savedVer,savedVerAfter:prev.savedVer});
  // Keep future empty for new branch; undo of homeSwitch handled specially below via travel override
  future=[];update();
  if(!$('homeUndoTip')){
   const tip=element('div','提示：按 Ctrl+Z 可撤销返回，回到刚才的课件','sub');
   tip.id='homeUndoTip';tip.style.cssText='text-align:center;margin-top:12px;font-size:12px;color:#3c6e60;font-weight:600';
   const dz=document.getElementById('dropzone');if(dz)dz.appendChild(tip);
  }
 };
 if(isDirty()){
  ask('返回起始页？','还有修改没保存。直接返回后按 Ctrl+Z 也能找回当前文档。','返回起始页（可撤销）',end);
  $('actions').prepend(button('先保存并返回',()=>{dialog.close();saveDocument(false).then(ok=>{if(ok)end()})}));
 }else end();
}
""")

    # Handle homeSwitch step type cleanly inside travelCustom (used by travel for kind === 'custom', so also accept 'homeSwitch'):
    # Override travel in wb_ui.js? Better: patch our update_block's travel kind check to handle 'homeSwitch' via travelCustom with extension.
    travel_override = r"""
function travel(from,to,undo){
 if(!from.length||pageGesture||histLocked)return;
 finishText(true);
 const step=from.pop();
 if(step.kind==='mark'){to.push(step);if(window.__markupTravel)window.__markupTravel(step,undo);return}
 if(step.kind==='anno'){
  to.push(step);
  if(window.__annoTravel)window.__annoTravel(step,undo);
  return;
 }
 if(step.kind==='rule'){
  to.push(step);
  const targetRule=undo?step.oldRule:step.newRule;
  const targetUid=undo?step.oldHereUid:step.newHereUid;
  const targetIdx=undo?step.oldHereIdx:step.newHereIdx;
  const savedPast=past.slice(),savedFuture=future.slice();
  try{
   finishText(true);
   histLocked=true;
   const out=detect(model,targetRule||'auto');
   // Use the real setupPages pipeline so inspectDocument(), cardMap, kind label & layout stay 100% consistent
   setupPages(out,targetRule||'auto');
  }finally{histLocked=false}
  // setupPages resets past/future & sets here=roots[0]; restore stack and reselect original target page
  past=savedPast;future=savedFuture;
  let targetNode=null;
  if(targetUid)targetNode=roots.find(n=>n.getAttribute&&n.getAttribute('data-wb-uid')===targetUid);
  if(!targetNode&&typeof targetIdx==='number'&&targetIdx>=0)targetNode=roots[Math.min(targetIdx,roots.length-1)];
  if(targetNode)here=targetNode;
  rule=targetRule||'auto';
  verNow=undo?step.vBefore:step.vAfter;changed=verNow;
  if(undo&&step.savedVerBefore!==undefined)savedVer=step.savedVerBefore;
  if(!undo&&step.savedVerAfter!==undefined)savedVer=step.savedVerAfter;
  try{inspect(null)}catch(_){}
  drawList(true);render(false,true);update();
  return;
 }
 if(step.kind==='custom'){
  const savedSaveVer=savedVer;
  histLocked=true;
  try{restoreSnapshot(undo?step.beforeSnap:step.afterSnap)}finally{histLocked=false}
  to.push(step);
  verNow=undo?step.vBefore:step.vAfter;changed=verNow;
  if(undo&&step.savedVerBefore!==undefined)savedVer=step.savedVerBefore;
  if(!undo&&step.savedVerAfter!==undefined)savedVer=step.savedVerAfter;
  if((undo?step.beforeSnap:step.afterSnap)&&step.kind==='custom'&&(undo?step.beforeSnap:step.afterSnap).filePath!==undefined){
   knownSavePath=(undo?step.beforeSnap:step.afterSnap).filePath;
  }
  update();return;
 }
 if(step.kind==='homeSwitch'){
  // Undo: return from home to document; Redo: return from document to home
  histLocked=true;
  try{
   if(undo){restoreSnapshot(step.backSnap)}
   else{restoreSnapshot(step.homeSnap)}
  }finally{histLocked=false}
  to.push(step);
  verNow=undo?step.vBefore:step.vAfter;changed=verNow;
  if(undo)savedVer=step.savedVerBefore;
  update();return;
 }
 const prevHere=here, prevIdx=roots.indexOf(here);
 (undo?step.back:step.forward)();
 to.push(step);verNow=undo?step.before:step.after;changed=verNow;
 if(!model)return;
 // Resync roots against real DOM after structural OR node add/remove/replace steps (prevents ghost roots & desynced cards/exports)
 try{
  const out=detect(model,rule||'auto');
  if(out&&out.list&&out.list.length){
   roots=out.list;
  }else if(!out||!out.list||!out.list.length){
   roots=[model.body];
  }
 }catch(_){}
 if(!step.sort&&!step.structure){
  let cand=null;
  if(step.target&&step.target.isConnected){
   cand=roots.find(r=>r===step.target)||roots.find(r=>r.contains(step.target));
  }
  if(!cand&&step.page&&step.page.isConnected&&(roots.includes(step.page)||step.page===model.body))cand=step.page;
  if(!cand&&prevHere&&prevHere.isConnected&&(roots.includes(prevHere)||prevHere===model.body))cand=prevHere;
  if(!cand&&roots.length)cand=roots[Math.max(0,Math.min(roots.length-1,prevIdx<0?0:prevIdx))];
  here=cand||here;
  selected=step.target&&here&&here.contains(step.target)?step.target:null;
 }else{
  if(step.target&&step.target.isConnected&&(roots.includes(step.target)||here===step.target))here=step.target;
  if(!roots.includes(here)){
   let cand=null;
   if(step.target&&step.target.isConnected)cand=roots.find(r=>r===step.target||r.contains(step.target));
   here=cand||roots[Math.max(0,Math.min(roots.length-1,prevIdx<0?0:prevIdx))]||roots[0]||here;
  }
 }
 try{inspectDocument()}catch(_){}
 try{clearCards()}catch(_){}
 drawList(!step.sort);if(step.sort)syncOrder();else render(true);
 inspect(selected);
 update();
}
function doUndo(){travel(past,future,true)}
function doRedo(){travel(future,past,false)}
window.doUndo=doUndo;window.doRedo=doRedo;
"""
    # Replace doUndo/doRedo in update_block with travel_override:
    idx_do = text.index("function doUndo(){travel(past,future,true)}")
    idx_det = text.index("function detect(doc,selector='auto'){", idx_do)
    text = text[:idx_do] + travel_override + "\n" + text[idx_det:]

    # 15. Replace verbose help() dialog with clean visual card guide
    help_new = r"""function help(){
 closePageMenu();
 $('heading').textContent='使用说明';
 $('warning').textContent='';dialog.className='';
 const box=$('content');box.replaceChildren();
 const mkSteps=(title,items)=>{
  box.appendChild(element('h3',title)).style.cssText='margin:14px 0 6px;font-size:14px;color:#096859';
  const wrap=element('div','','uiSteps');wrap.style.margin='6px 0 4px';
  items.forEach((it,i)=>{
   const s=element('div','','uiStep');
   const tx=element('div','');tx.append(element('div',it[0],'uiStepT'),element('div',it[1],'uiStepD'));
   s.append(element('span',String(i+1),'uiStepN'),tx);wrap.appendChild(s);
  });
  box.appendChild(wrap);
 };
 mkSteps('写批注与定点圈选',[
  ['写批注','右侧切到「本页批注」，选好修改类型后写意见即可。'],
  ['定点打击','用图钉 / 矩形 / 椭圆 / 圈画圈住要改的部分，AI 只改圈中的元素。'],
  ['直接改字','开启「T 直接改字」后单击文字直接改（平时双击文字也能改）。'],
 ]);
 mkSteps('两种 AI 修改方式',[
  ['本地智能体 MCP','配好 MCP 后直接对智能体说「开始」，它直接修改工作台里的页面。'],
  ['在线 AI 网页版','导出给 AI → 对它说「开始」→ 下载回文件自动对比 → 采纳进入下一轮。'],
 ]);
 mkSteps('常用快捷键',[
  ['撤销与保存','Ctrl+Z 撤销（保存后也可撤销再保存） · Ctrl+S 保存 · Esc 返回。'],
 ]);
 $('actions').replaceChildren(button('知道了',()=>dialog.close('ok'),'main'));
 if(!dialog.open)dialog.showModal();
}
"""
    text = replace_range(text, "function help(){", "function startRun(){", help_new)

    text = replace_once(
        text,
        "const initial=JSON.parse($('example').textContent);",
        esc_js(wb_core) + chr(10) + esc_js(wb_anno) + chr(10) + esc_js(wb_ui) + chr(10) + esc_js(wb_loop) + chr(10) + esc_js(wb_mcp_client) + chr(10) + esc_js(wb_markup) + chr(10) + esc_js(wb_ps_tools) + chr(10) + esc_js(wb_format_tool) + chr(10) + esc_js(wb_tool_arbiter) + chr(10) + esc_js(wb_recent) + chr(10) + esc_js(wb_pro_suite) + chr(10) + esc_js(wb_diff_review) + chr(10) + esc_js(wb_locate_page) + chr(10) + esc_js(wb_page_box) + chr(10) + esc_js(wb_thumb_fix) + chr(10) + esc_js(wb_stability) + chr(10) + esc_js(wb_mcp_pro) + chr(10) + esc_js(wb_disabled_pages) + chr(10) + esc_js(wb_motion) + chr(10) + esc_js(wb_settings) + chr(10) + esc_js(wb_multiwindow) + chr(10) + "const initial=JSON.parse($('example').textContent);",
    )

    # FINAL SAFETY: move preview.srcdoc initialization to right after preview const declaration so late UI code can never block canvas init.
    m_src = re.search(r"preview\.srcdoc=`[^`]+`;", text)
    assert m_src, "preview.srcdoc statement missing"
    srcdoc_stmt = m_src.group(0)
    text = text[:m_src.start()] + srcdoc_stmt + text[m_src.end():]
    decl_anchor = "const preview=$('screen'),dialog=$('dialog')"
    di = text.index(decl_anchor)
    line_end = text.index("\n", di)
    boot_line = (
        "\n/* EARLY_PREVIEW_SRCDOC_BOOTSTRAP */"
        + srcdoc_stmt
        + "preview.addEventListener('load',function(){if(model&&(!mirror||mirror!==preview.contentDocument)){mirror=preview.contentDocument;cacheDoc=null;try{bindCanvas()}catch(e){}render()}},true);"
    )
    text = text[:line_end] + boot_line + text[line_end:]


    # Smart Auto-Fit: compute best scale from actual page natural dimensions (not hardcoded 100% on viewport width)
    old_resize_block = """function resize(){
 const w=$('space').clientWidth,h=$('space').clientHeight;if(!model||w<2||h<2)return;
 const layout=$('size').value,W=({wide:1600,desktop:1366,phone:390})[layout]||w;
 const base=layout==='wide'?Math.min(w/W,h/900):Math.min(1,w/W);
 scale=base*zoom;const H=layout==='wide'?900:Math.floor(h/base);
 const cw=Math.round(W*scale),ch=Math.round(H*scale);
 Object.assign($('surface').style,{width:cw+'px',height:ch+'px'});
 Object.assign(preview.style,{width:W+'px',height:H+'px',left:Math.max(0,(w-cw)/2)+'px',top:Math.max(0,(h-ch)/2)+'px',transform:'scale('+scale+')'});
 $('fit').textContent=Math.round(100*zoom)+'%';$('out').disabled=zoom<=.4;$('in').disabled=zoom>=4;
 fitScene(previewPeers.get(here))
}
function magnify(v){
 const box=$('space'),x=(box.scrollLeft+box.clientWidth/2)/Math.max(box.scrollWidth,1),y=(box.scrollTop+box.clientHeight/2)/Math.max(box.scrollHeight,1);
 zoom=Math.max(.4,Math.min(4,Math.round(v*10)/10));resize();
 box.scrollLeft=x*box.scrollWidth-box.clientWidth/2;box.scrollTop=y*box.scrollHeight-box.clientHeight/2
}"""
    new_resize_block = r"""function naturalPageBox(){
 if(typeof deck!=='undefined'&&deck){
  // Read the real stage design size from #stage (e.g. 1600×900) instead of hardcoded 1920×1080 which caused white strips on 1600×900 decks
  let sw=1600,sh=900;
  try{
   const stEl=model.querySelector('#stage');
   if(stEl){
    const stl=stEl.getAttribute('style')||'';
    const mw=stl.match(/(?:^|;)\s*width\s*:\s*([\d.]+)px/i), mh=stl.match(/(?:^|;)\s*height\s*:\s*([\d.]+)px/i);
    if(mw&&mh&&parseFloat(mw[1])>200){sw=parseFloat(mw[1]);sh=parseFloat(mh[1]);}
   }
  }catch(_){}
  return {W:Math.round(sw),H:Math.round(sh),kind:'slide'};
 }
 if(here&&here!==model.body&&typeof cwNaturalBoxOf==='function'){
  try{const b=cwNaturalBoxOf(here);if(b&&b.W>40&&b.H>40)return {W:Math.round(b.W),H:Math.round(b.H),kind:'slide'}}catch(_){}
 }
 // Flow page (body-as-page or non-slide): use available space width so text reflows naturally
 const box=$('space'),vw=Math.max(200,box?box.clientWidth||800:800),vh=Math.max(150,box?box.clientHeight||600:600);
 return {W:Math.round(Math.max(480,vw-16)),H:Math.round(Math.max(200,vh-16)),kind:'flow'};
}
function resize(){
 const box=$('space');if(!model||!box)return;
 const w=box.clientWidth,h=box.clientHeight;if(w<2||h<2)return;
 const layout=$('size').value||'auto';
 const availW=Math.max(80,w-16),availH=Math.max(80,h-16);
 let W,H,base;
 if(layout==='wide'){
  // 16:9 canvas: frame width = 1600 (unless slide needs fixed 1920 design width)
  W=1600;H=900;
  const nat=naturalPageBox();
  if(nat.kind==='slide'&&nat.W>=1400){W=nat.W;H=Math.round(W*9/16)}
  base=Math.min(availW/W,availH/H);
 }else if(layout==='desktop'||layout==='phone'){
  // Desktop: 1366px wide frame; Phone: 390px wide frame -> real responsive CSS viewport width!
  W=(layout==='phone')?390:1366;
  base=Math.min(1,availW/W);
  H=Math.max(200,Math.round(availH/base));
 }else{
  // Auto fit: slide uses natural slide dims; flow page uses available width & natural/viewport height
  const nat=naturalPageBox();
  if(nat.kind==='slide'){W=nat.W;H=nat.H;base=Math.min(availW/W,availH/H,2.0)}
  else{
   W=Math.round(Math.max(480,availW));
   const measuredH=(typeof window.__cwMeasuredFlowHeight==='number'&&window.__cwMeasuredFlowHeight>availH)?Math.min(6000,Math.round(window.__cwMeasuredFlowHeight)):availH;
   H=measuredH;
   base=1;
  }
 }
 const scale=Math.max(0.05,Math.min(8,base*zoom));
 const cw=Math.max(1,Math.round(W*scale)),ch=Math.max(1,Math.round(H*scale));
 const surf=$('surface');
 // Position #surface cleanly inside #space flow (no reparenting, auto margins center when smaller)
 surf.style.setProperty('position','relative');
 surf.style.setProperty('display','block');
 surf.style.setProperty('width',cw+'px');
 surf.style.setProperty('height',ch+'px');
 surf.style.setProperty('min-width','0');
 surf.style.setProperty('min-height','0');
 surf.style.setProperty('margin-left',cw<w-4?Math.max(4,Math.floor((w-cw)/2)-2)+'px':'0px');
 surf.style.setProperty('margin-right',cw<w-4?'0px':'0px');
 surf.style.setProperty('margin-top',ch<h-4?Math.max(4,Math.floor((h-ch)/2)-4)+'px':'4px');
 surf.style.setProperty('margin-bottom','4px');
 surf.style.setProperty('box-shadow','0 2px 14px rgba(8,32,27,.08)');
 if(preview.parentElement!==surf)surf.appendChild(preview);
 preview.style.setProperty('position','absolute');
 preview.style.setProperty('left','0px');
 preview.style.setProperty('top','0px');
 preview.style.setProperty('width',W+'px');
 preview.style.setProperty('height',H+'px');
 preview.style.setProperty('margin','0');
 preview.style.setProperty('transform-origin','0 0');
 const curTf=preview.style.transform||'';
 const panM=curTf.match(/translate\([^)]+\)/);
 preview.style.setProperty('transform',(panM?panM[0]+' ':'')+'scale('+scale+')');
 if($('space').style.overflow!=='auto')$('space').style.setProperty('overflow','auto');
 $('fit').textContent=Math.round(100*scale)+'%';
 $('fit').title='适应窗口 · 当前缩放 '+Math.round(100*scale)+'% · 点击恢复适应窗口 · Ctrl+0';
 $('out').disabled=zoom<=.21;$('in').disabled=zoom>=4.99;
 const isFixedSlide=(naturalPageBox().kind==='slide');
 const szSel=$('size');
 if(szSel){
  ['desktop','phone'].forEach(val=>{
   const o=Array.from(szSel.options).find(x=>x.value===val);
   if(o)o.hidden=isFixedSlide;
  });
  // If currently on desktop/phone while page is a fixed slide, gracefully switch back to 'auto' (full page visible) so user never gets stuck cropped
  if(isFixedSlide&&(layout==='desktop'||layout==='phone')&&!window.__keepPresetOverride){
   szSel.value='auto';
   // Re-run resize once with auto
   setTimeout(()=>{try{resize()}catch(_){}},0);
   return;
  }
 }
 window.__lastFitInfo={W,H,base:Number(base.toFixed(4)),scale:Number(scale.toFixed(4)),cw,ch,spaceW:w,spaceH:h,kind:layout};
}
function magnify(v){
 const box=$('space'),x=(box.scrollLeft+box.clientWidth/2)/Math.max(box.scrollWidth||1,1),y=(box.scrollTop+box.clientHeight/2)/Math.max(box.scrollHeight||1,1);
 zoom=Math.max(0.2,Math.min(5,Math.round(v*100)/100));
 resize();
 box.scrollLeft=x*box.scrollWidth-box.clientWidth/2;
 box.scrollTop=y*box.scrollHeight-box.clientHeight/2;
}"""
    assert text.count(old_resize_block) == 1, "resize block not unique"
    text = text.replace(old_resize_block, new_resize_block, 1)

    # Re-fit once more at end of render() (after replica nodes exist & activated so measurements are real)
    old_render_tail = """ if(!keep)$('space').scrollTo(0,0);
 if(!quick)syncMini()
}"""
    new_render_tail = """ if(!keep)$('space').scrollTo(0,0);
 resize();
 if(!quick)syncMini()
}"""
    assert text.count(old_render_tail) == 1, "render tail not unique"
    text = text.replace(old_render_tail, new_render_tail, 1)

    # Fit button & size selector & Ctrl+0 shortcut
    old_fit_handler = "$('in').onclick=()=>magnify(zoom+.2);$('out').onclick=()=>magnify(zoom-.2);$('fit').onclick=()=>magnify(1);"
    new_fit_handler = "$('in').onclick=()=>magnify(zoom+.2);$('out').onclick=()=>magnify(zoom-.2);$('fit').onclick=()=>{zoom=1;resize();$('space').scrollTo(0,0);if(window.__psToolsApi)try{window.__psToolsApi.resetPan()}catch(_){} };"
    assert text.count(old_fit_handler) == 1
    text = text.replace(old_fit_handler, new_fit_handler, 1)

    # Ctrl+0 -> fit to window
    if "e.key==='0'" not in text:
        old_keys = "function keys(e){\n if(menuKeys(e))return;"
        new_keys = "function keys(e){\n if(menuKeys(e))return;\n if((e.ctrlKey||e.metaKey)&&e.key==='0'){e.preventDefault();zoom=1;resize();$('space').scrollTo(0,0);if(window.__psToolsApi)try{window.__psToolsApi.resetPan()}catch(_){};return}"
        assert text.count(old_keys) == 1
        text = text.replace(old_keys, new_keys, 1)

    # Reset zoom=1 on opening a new document so auto-fit starts at best ratio (not leftover manual zoom from previous file)
    old_load_zoom = "document.body.classList.remove('home','nav','zen');zoom=1;compact=!!settings.compact;"
    assert text.count(old_load_zoom) == 1

    # Remove redundant leading resize() in render() so layout runs only once per switch (after DOM rebuild)
    _old_rlead = "const py=keep?$('panel').scrollTop:0;" + chr(10) + " resize();"
    if _old_rlead in text:
        text = text.replace(_old_rlead, "const py=keep?$('panel').scrollTop:0;", 1)
    # Prefetch thumbnails slightly ahead of viewport so edge thumbnails are never blank
    text = text.replace("{root:$('pages'),rootMargin:'145px 0px'}", "{root:$('pages'),rootMargin:'320px 0px'}")
    # Default to keeping scripts/animations ON when exporting a code-driven document (users expect effects to survive export)
    _old_allow_chk = "allow=element('input');allow.type='checkbox';allow.checked=allowPlay;"
    if _old_allow_chk in text:
        text = text.replace(_old_allow_chk, "allow=element('input');allow.type='checkbox';allow.checked=allowPlay||codeDriven||hasDynamicScripts(model);", 1)

    # --- Fix blank page insertion deadlock & enable multi-blank-page creation ---
    # 1) freshBlankHtml: produce explicit page marker on body (<meta name="cw-blank-deck" content="1">) and give the initial section an explicit page class
    _old_blank_body = "<body><section class=\"page\"></section></body></html>`"
    assert _old_blank_body in text, "freshBlankHtml body anchor not found"
    text = text.replace(_old_blank_body, "<body><section class=\"page\" data-wb-page=\"1\"></section></body></html>`", 1)

    # 2) Never disable #addPage when here===model.body (whole-doc mode): clicking + auto-splits into pages instead of silently doing nothing
    _old_add_dis = "$('addPage').disabled=here===model.body; $('addPage').title=here===model.body?'整页模式下请先设置分页':'在当前页后插入一页';"
    assert _old_add_dis in text, "addPage disabled anchor not found"
    text = text.replace(_old_add_dis, "$('addPage').disabled=false; $('addPage').title='在当前页后插入一页空白页';", 1)

    # 3) Wrap addPage() so whole-doc body anchor seamlessly converts to section pages & inserts, with undo support
    _old_add_fn_head = "function addPage(copy=false,anchor=here){\n if(!model||!roots.includes(anchor)||anchor===model.body||(copy&&deck))return;"
    assert _old_add_fn_head in text, "addPage head anchor not found"
    _new_add_fn_head = """function addPage(copy=false,anchor=here){
 if(!model)return;
 if(here===model.body||anchor===model.body){
  // Whole-document mode (or single unsplit doc): convert current body content into Page 1 and insert a new blank Page 2 after it
  structural(()=>{
   const kids=Array.from(model.body.children).filter(c=>!['SCRIPT','STYLE','META','LINK','BASE'].includes(c.tagName));
   // Only use clean page-split when body has top-level section/article blocks; otherwise wrap all body content into Page 1 shell
   const docTag=(model.body.classList&&model.body.classList.contains('page'))?null:'section';
   let firstPage=null;
   const existingPages=kids.filter(c=>/^(SECTION|ARTICLE)$/.test(c.tagName));
   if(existingPages.length>=1&&!model.body.hasAttribute('data-wb-whole-wrapper')){
    // Body already has page-like blocks -> split by those blocks via detect
    rule='body > section';
   }else{
    // Wrap current content into a first page section so nothing is lost
    const wrap=model.createElement('section');wrap.className='page wb-blank-page';wrap.setAttribute('data-wb-page','1');
    // If CSS had min-height:100vh etc., keep clean readable page frame
    while(model.body.firstChild)wrap.appendChild(model.body.firstChild);
    model.body.appendChild(wrap);
    firstPage=wrap;
   }
   const baseRoot=(firstPage?firstPage:(existingPages[0]||model.body.firstElementChild))||model.body;
   const blank=model.createElement('section');
   blank.className=baseRoot.className&&baseRoot!==model.body?baseRoot.className:'page';
   blank.setAttribute('data-wb-page','1');
   blank.removeAttribute('style');
   blank.appendChild(model.createElement('h2')).textContent='新页面';
   baseRoot.after(blank);
   here=blank;
   // Re-derive roots for new page structure
   try{const out=detect(model,'auto');if(out&&out.list&&out.list.length){roots=out.list;}}catch(_){}
   if(!roots.includes(blank)){try{const out=detect(model,blank.parentElement===model.body?'body > section':rule||'auto');if(out&&out.list)roots=out.list}catch(_){}}
   if(!roots.includes(blank))roots.push(blank);
   here=roots.includes(blank)?blank:roots[roots.length-1];
  });
  return;
 }
 if(!roots.includes(anchor)){
  try{const out=detect(model,rule||'auto');if(out&&out.list)roots=out.list}catch(_){}
 }
 if(!roots.includes(anchor)||(copy&&deck))return;"""
    text = text.replace(_old_add_fn_head, _new_add_fn_head, 1)

    # 4) Context menu when node===model.body (single whole page): also offer 「在下方插入一页」 & 「复制此页」 instead of locking them out
    _cm_cmd = "command('stack','设置分页',pagination);command('code','编辑源码',editSource);"
    assert _cm_cmd in text, "context menu command anchor not found"
    text = text.replace(_cm_cmd, "command('insert','在下方插入一页',()=>addPage(false,node));" + _cm_cmd, 1)
    text = text.replace("当前按整份网页编辑。设置分页后可移动、复制或删除页面。", "当前页面可直接点击下方「+」或右键「在下方插入一页」继续新建空白页。")

    # Remove 「本地运行」 indicator badge from header per user request (no script depends on #offline)
    _off_span = '<span id="offline"><i></i>本地运行</span>'
    if _off_span in text:
        text = text.replace(_off_span, '<!--cwOfflineBadgeRemoved-->', 1)

    with open(APP_HTML, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)
    print(f"Wrote {APP_HTML} ({len(text)} chars)")


def build_icon():
    """Render icon.svg with headless Edge and wrap as PNG-backed .ico using Python stdlib only (no Pillow/playwright)."""
    import struct
    import subprocess
    import tempfile

    svg_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "icon.svg")
    html_tmp = os.path.join(OUT_DIR, "_icon_render.html")
    png_path = os.path.join(OUT_DIR, "icon_256.png")
    svg = open(svg_path, encoding="utf-8").read()
    with open(html_tmp, "w", encoding="utf-8") as f:
        f.write(
            "<!doctype html><html><head><meta charset=\"utf-8\">"
            "<style>html,body{margin:0;padding:0;background:transparent;overflow:hidden}"
            "svg{display:block;width:256px;height:256px}</style></head><body>"
            + svg + '</body></html>'
        )

    candidates = [
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    ]
    edge = next((p for p in candidates if os.path.exists(p)), None)
    if not edge:
        if os.path.exists(ICON_PATH):
            return
        raise SystemExit("Microsoft Edge not found; cannot render icon.ico")

    profile_dir = tempfile.mkdtemp(prefix="cw_icon_")
    try:
        subprocess.check_call([
            edge, "--headless=new", "--disable-gpu", "--no-sandbox",
            "--default-background-color=00000000",
            "--window-size=256,256",
            "--user-data-dir=" + profile_dir,
            "--screenshot=" + png_path,
            "file:///" + html_tmp.replace(chr(92), "/"),
        ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=60)
    finally:
        try: os.remove(html_tmp)
        except Exception: pass

    with open(png_path, "rb") as f:
        png = f.read()
    if png[:8] != b"\x89PNG\r\n\x1a\n":
        raise SystemExit("Icon render did not produce valid PNG")

    header = struct.pack("<HHH", 0, 1, 1)
    entry = struct.pack("<BBBBHHII", 0, 0, 0, 0, 1, 32, len(png), 6 + 16)
    with open(ICON_PATH, "wb") as f:
        f.write(header + entry + png)
    print(f"Wrote {ICON_PATH} from icon.svg")

if __name__ == "__main__":
    import sys
    build_html()
    if "--html-only" not in sys.argv and sys.platform != "darwin":
        build_icon()
