/* ===================== Final UI Wiring: Anti-Jitter, Always-Return, Shortcuts ===================== */
(()=>{
 // ---- 1. Anti-jitter CSS: fixed scrollbar slots, fixed single-line scope bar, sticky right header ----
 const style=document.createElement('style');
 style.textContent=[
  'html,body{scrollbar-gutter:auto!important;margin:0!important;overflow:hidden!important}',
  '#scope{height:28px!important;min-height:28px!important;max-height:28px!important;line-height:28px!important;padding:0 8px!important;font-size:11.5px!important;white-space:nowrap!important;overflow:hidden!important;text-overflow:ellipsis!important;text-align:center;flex:none!important}',
  'footer{height:40px!important;min-height:40px!important;padding:5px 10px!important;flex:none!important}',
  '.right{display:flex;flex-direction:column;overflow:hidden}',
  '.right>.row{height:auto!important;min-height:0!important;padding:10px 12px 9px!important;gap:8px!important;flex:none!important}',
  '.right>.row h2{font-size:14px!important;flex:none}',
  '#btnBackList{margin-left:auto;font-size:12px!important;padding:4px 10px!important;border-radius:6px;background:#096859;color:#fff;border:1px solid #096859;white-space:nowrap;font-weight:600}',
  '#btnBackList:hover{background:#075448}',
  '#btnBackList:disabled{opacity:.35;background:#eef4f1;color:#6a8780;border-color:#dde8e3}',
  '.right .scroll{flex:1 1 0!important;min-height:0!important;overflow-y:auto!important;scrollbar-gutter:stable;overflow-anchor:none}',
  '#pages{scrollbar-gutter:stable}',
  '#fields textarea{overflow-y:auto;resize:vertical}',
  '#btnAnimToggle{margin-left:4px;font-size:12px;color:#096859;font-weight:600;flex:none}',
  '#btnAnimToggle.paused{background:#fff5e4;border-color:#f0d29b;color:#9c5b16}',
  'header{flex-wrap:nowrap!important;overflow:hidden;position:relative!important;z-index:60!important;background:#fff!important;padding:0 14px!important;gap:8px!important}',
  'header #filename{flex:0 1 180px!important;min-width:0!important;max-width:18vw!important;padding-left:12px!important;margin-left:2px!important}',
  'header #homeBtn{flex:none!important}',
  'main{isolation:isolate}',
  'main>.center{overflow:hidden!important}',
  '#space{overflow:auto!important;overscroll-behavior:contain;position:relative;isolation:isolate}',
  '#surface{overflow:hidden!important;isolation:isolate}',
  '@media(min-width:941px){main>.right{position:relative!important;z-index:30!important;background:#fff!important}}',
  '#pageMenu{max-height:min(68dvh,540px)!important;overflow-y:auto!important}',
  'header>button:not(#homeBtn){height:36px!important;min-height:36px!important;max-height:36px!important;padding:0 11px!important;font-size:13px!important;font-weight:500!important;gap:5px!important;border-radius:7px!important;display:inline-flex!important;align-items:center!important;justify-content:center!important;white-space:nowrap!important;flex:none!important;line-height:1!important;box-sizing:border-box!important}',
  'header>button:not(#homeBtn) svg.icon{width:16px!important;height:16px!important;min-width:16px!important;max-width:16px!important;max-height:16px!important;flex:none!important;margin:0!important;display:block!important}',
  '#homeBtn strong{font-size:16px!important;white-space:nowrap}',
  '@media(max-width:1280px){header{padding:0 10px!important;gap:5px!important}header #filename{max-width:12vw!important}header>button:not(#homeBtn),header #btnSettings,header #btnNewWindow{padding:0 8px!important;font-size:12.5px!important;gap:4px!important}#status{display:none!important}}',
  '@media(max-width:1100px){header #filename{display:none!important}header>button#help{font-size:0!important;padding:0 8px!important}header>button#help svg{width:16px;height:16px}header>button:not(#homeBtn),header #btnSettings,header #btnNewWindow{padding:0 7px!important;font-size:12px!important}#saveMoreGroup #project{padding:0 8px!important;font-size:12px!important}}',
  '@media(max-width:960px){header #btnSettings,header #btnNewWindow{font-size:0!important;padding:0 8px!important;gap:0!important}header #btnNewWindow span{display:none!important}#homeBtn strong{font-size:14.5px!important}}',
  '#saveShell svg.icon,#project svg.icon{stroke-width:1.9}',
  '#saveMoreGroup{display:inline-flex!important;align-items:stretch!important;gap:0!important;margin:0!important;padding:0!important;height:36px!important;flex:none!important;position:relative}#saveMoreGroup #project{border-radius:7px 0 0 7px!important;border-right:0!important}',
  '#btnSaveMoreMenu{width:30px!important;padding:0!important;font-size:14px!important;border-radius:0 7px 7px 0!important;border:1px solid var(--br)!important;background:#fff!important;color:#405651!important;line-height:1!important;display:inline-flex!important;align-items:center!important;justify-content:center!important}',
  '#btnSaveMoreMenu:hover{background:#f3f7f5!important;border-color:#cadcd5!important}',
  '#saveMoreDropdown{position:fixed;z-index:1000000;width:336px;max-width:calc(100vw - 16px);background:#fff;border:1px solid #d3e3dc;border-radius:12px;box-shadow:0 12px 36px rgba(12,45,38,.16);padding:6px;display:none;font-family:inherit;box-sizing:border-box;overflow:hidden}',
  '#saveMoreDropdown.open{display:block!important}',
  '#saveMoreDropdown .smItem{display:block!important;width:100%;box-sizing:border-box;text-align:left;background:transparent;border:0;border-radius:8px;padding:10px 12px;margin:2px 0;height:auto!important;min-height:0!important;line-height:1.45;cursor:pointer;white-space:normal!important;justify-content:flex-start!important}',
  '#saveMoreDropdown .smItem:hover{background:#eef7f3}',
  '#saveMoreDropdown .smTitle{font-size:13.5px;font-weight:650;color:#153c33;white-space:normal!important;word-break:break-word;line-height:1.4;display:block}',
  '#saveMoreDropdown .smItem.accent .smTitle{color:#8a5214}',
  '#saveMoreDropdown .smDesc{font-size:11.5px;color:#5f7c73;margin-top:3px;line-height:1.5;white-space:normal!important;word-break:break-word;overflow-wrap:anywhere;display:block}',
  '.bar>button,.bar>.toolset button{font-size:12px!important;white-space:nowrap}',
  '#btnAnimToggle{height:32px!important;padding:0 10px!important;font-size:12px!important}',
  'header #btnSettings{border-color:transparent!important;border-width:0!important;background:#fff!important;color:#49665f!important;padding:0 10px;font-size:13px;font-weight:500!important;gap:5px;box-shadow:none!important;margin:0 0 0 auto!important}',
  'header #btnSettings:hover{background:#f3f7f5!important;border-color:transparent!important;color:#173e35!important}',
  'header #btnSettings+#help{margin-left:0!important}',
  '#exportForAiBtn{height:30px!important;min-height:30px!important;max-height:30px!important;display:inline-flex!important;align-items:center!important;justify-content:center!important;gap:5px!important;white-space:nowrap!important;line-height:1!important;padding:0 10px!important;font-size:12px!important;box-sizing:border-box!important}',
  '#exportForAiBtn svg, #exportForAiBtn svg.icon{width:15px!important;height:15px!important;min-width:15px!important;max-width:15px!important;max-height:15px!important;flex:none!important;margin:0!important;display:block!important}',
  '#dialog .dlgX,#dialog .dlgFootTip{display:none!important}'
 ].join('\n');
 document.head.appendChild(style);

 // ---- 2. Fixed short scope text ----
 function setScopeShort(){
  const sc=$('scope');if(!sc||!model)return;
  const isMac=window.__cwPlatform==='macos';
  if(writing){sc.textContent='正在就地改字 · 按 Esc 退出并返回列表 · '+(isMac?'⌘+Enter':'Ctrl+Enter')+' 完成';return}
  if(selected){sc.textContent='已选中对象 · 点右上「退出并返回」或按 Esc 返回列表';return}
  sc.textContent='单击选中 · 双击改字 · '+(isMac?'⌘Z 撤销 · ⌘S 保存':'Ctrl+Z 撤销 · Ctrl+S 保存');
 }
 window.__setScopeShort=setScopeShort;

 // Back button is rendered inside #rightSubBar by the notes-tabs module; no extra top-bar buttons added.
 let btnBack=null;
 function syncBackBtn(){ }
 window.__syncBackBtn=syncBackBtn;

 function returnToList(){
  try{if(writing)finishText(false)}catch(_){}
  try{inspect(null)}catch(_){}
  if($('objects'))$('objects').value='';
  if(document.activeElement&&document.activeElement.blur&&document.activeElement.closest('#fields'))document.activeElement.blur();
  setTimeout(()=>{try{if(selected&&!writing)inspect(null)}catch(_){}syncBackBtn();setScopeShort()},0);
  syncBackBtn();setScopeShort();
 }
 window.__returnToList=returnToList;

 const _origInspect=inspect;
 inspect=function(el){
  _origInspect.apply(this,arguments);
  syncBackBtn();setScopeShort();
 };


 // ---- 3. SVG Animation controller: pause inside edit canvas for zero-lag editing ----
 let userPausedAnims=false,autoPausedByTyping=false;
 function setSvgAnimationsPaused(flag){
  try{
   const d=preview.contentDocument;if(!d)return;
   d.querySelectorAll('svg').forEach(svg=>{
    try{if(flag&&svg.pauseAnimations)svg.pauseAnimations();else if(!flag&&svg.unpauseAnimations)svg.unpauseAnimations()}catch(_){}
   });
   // Also pause CSS animations via injected style class
   let st=d.getElementById('__wbPauseCss');
   if(flag){
    if(!st){st=d.createElement('style');st.id='__wbPauseCss';st.textContent='*,*::before,*::after{animation-play-state:paused!important}';(d.head||d.documentElement).appendChild(st)}
   }else if(st){st.remove()}
  }catch(_){}
 }
 function isHeavySvgPage(){
  try{return preview.contentDocument&&preview.contentDocument.querySelectorAll('animate,animateMotion,animateTransform').length>40}catch(_){return false}
 }
 function updateAnimBtn(){
  const b=$('btnAnimToggle');if(!b)return;
  const paused=userPausedAnims||autoPausedByTyping;
  b.classList.toggle('paused',paused);
  b.textContent=paused?'▶ 播放':'⏸ 暂停';
  b.title=paused?'画布动画已暂停（编辑更流畅）。点击恢复播放。导出的文件不受影响。':'暂停画布内的动画，避免复杂动画导致编辑卡顿';
 }
 window.__updateAnimBtn=updateAnimBtn;
 window.setSvgAnimationsPaused=setSvgAnimationsPaused;
 // expose userPausedAnims via setter
 window.__pauseCanvasAnims=(v)=>{userPausedAnims=!!v;if(v)setSvgAnimationsPaused(true);else setSvgAnimationsPaused(false);updateAnimBtn()};

 // Auto-pause during inline text editing on heavy pages
 if(typeof beginText==='function'){
  const origBeginText=beginText;
  beginText=function(el,e){
   origBeginText.apply(this,arguments);
   if(writing&&isHeavySvgPage()){
    autoPausedByTyping=true;setSvgAnimationsPaused(true);updateAnimBtn();
   }
   syncBackBtn();setScopeShort();
  };
 }
 if(typeof finishText==='function'){
  const origFinishText=finishText;
  finishText=function(accept){
   const had=!!writing;
   origFinishText.apply(this,arguments);
   if(autoPausedByTyping){
    autoPausedByTyping=false;
    if(!userPausedAnims)setSvgAnimationsPaused(false);
    updateAnimBtn();
   }
   if(had){syncBackBtn();setScopeShort()}
  };
 }

 // Add 「⏸ 暂停动画」 button before #run in toolbar
 if(!$('btnAnimToggle')){
  const btnAnim=element('button','⏸ 暂停动画');btnAnim.id='btnAnimToggle';
  btnAnim.onclick=()=>{
   userPausedAnims=!userPausedAnims;
   if(userPausedAnims)setSvgAnimationsPaused(true);
   else if(!autoPausedByTyping)setSvgAnimationsPaused(false);
   updateAnimBtn();
   note(userPausedAnims?'已暂停画布动画（导出的文件中动画依然正常）':'已恢复画布动画播放');
  };
  const runBtn=$('run');
  if(runBtn&&runBtn.parentNode)runBtn.parentNode.insertBefore(btnAnim,runBtn);
 }
 updateAnimBtn();
 const mainBarEl=document.querySelector('.center>.bar');if(mainBarEl){mainBarEl.addEventListener('wheel',e=>{if(e.deltaY!==0&&!e.ctrlKey){const mx=mainBarEl.scrollLeft;mainBarEl.scrollLeft+=e.deltaY;if(mainBarEl.scrollLeft!==mx)e.preventDefault()}},{passive:false})}

 // ---- 4. Header Save Buttons: Clean 2-button layout + ▾ dropdown menu (merged 4 -> 2+menu) ----
 const header=document.querySelector('header');
 const btnSave=$('save'),btnProj=$('project');

 // Remove old standalone buttons that are being merged into dropdown
 $('saveShell')?.remove();
 $('exportHtml')?.remove();

 // Build compact segmented 「另存为 ▾」 button group right before #save
 let grpSaveMore=$('saveMoreGroup');
 if(!grpSaveMore){
  grpSaveMore=document.createElement('div');grpSaveMore.id='saveMoreGroup';
  btnProj.parentNode.insertBefore(grpSaveMore,btnProj);
  // Move btnProj INTO the group as the left part (keeps id #project working for tests & muscle memory)
  grpSaveMore.appendChild(btnProj);
  // Add the ▾ dropdown arrow button as right half
  const btnArrow=element('button','▾');btnArrow.id='btnSaveMoreMenu';btnArrow.type='button';
  btnArrow.title='更多保存方式（导出副本 / 保存工作台工程文件）';
  btnArrow.setAttribute('aria-label','更多保存方式');
  grpSaveMore.appendChild(btnArrow);

  // Build dropdown menu (fixed positioned, closed by default)
  const menu=document.createElement('div');menu.id='saveMoreDropdown';menu.setAttribute('role','menu');
  menu.innerHTML='';
  const addItem=(title,desc,fn,accent)=>{
   const item=document.createElement('button');item.type='button';item.className='smItem'+(accent?' accent':'');item.setAttribute('role','menuitem');
   const t=document.createElement('div');t.className='smTitle';t.textContent=title;
   const d=document.createElement('div');d.className='smDesc';d.textContent=desc;
   item.append(t,d);
   item.onclick=e=>{e.stopPropagation();closeSaveMoreMenu();fn()};
   menu.appendChild(item);
  };
  addItem('另存为新文件…','保存干净网页到新位置，以后 Ctrl+S 默认存到这里',()=>saveDocument(true),false);
  addItem('导出网页副本…','导出一份干净网页到任意位置，不改变 Ctrl+S 的保存位置',()=>exportHtmlDialog(),false);
  addItem('保存工作台工程文件…','保存带编辑器数据的文件（供以后用本软件再次导入继续改）',()=>saveWorkbenchCopy(),true);
  document.body.appendChild(menu);

  btnArrow.onclick=e=>{e.stopPropagation();toggleSaveMoreMenu(btnArrow)};
  btnProj.onclick=()=>saveDocument(true);
 }

 function closeSaveMoreMenu(){
  const m=$('saveMoreDropdown');if(m)m.classList.remove('open');
  document.removeEventListener('click',closeSaveMoreMenu,false);
 }
 function toggleSaveMoreMenu(anchor){
  const m=$('saveMoreDropdown');if(!m)return;
  if(m.classList.contains('open')){closeSaveMoreMenu();return}
  const r=anchor.getBoundingClientRect();
  m.classList.add('open');
  m.style.left='0px';m.style.right='auto';m.style.top='0px';
  const mw=m.offsetWidth||336,mh=m.offsetHeight||260;
  const left=Math.max(8,Math.min(Math.round(r.right-mw),window.innerWidth-mw-8));
  let top=Math.round(r.bottom+6);
  if(top+mh>window.innerHeight-8)top=Math.max(8,Math.round(r.top)-mh-6);
  m.style.left=left+'px';m.style.top=top+'px';
  setTimeout(()=>document.addEventListener('click',closeSaveMoreMenu,false),0);
 }
 window.__closeSaveMoreMenu=closeSaveMoreMenu;

 // Clean btnProj styles (it's now inside segmented group)
 btnProj.innerHTML='';icon(btnProj,'save');btnProj.removeAttribute('data-i');
 const _psvg=btnProj.querySelector('svg');if(_psvg){_psvg.setAttribute('width','16');_psvg.setAttribute('height','16');_psvg.style.width='16px';_psvg.style.height='16px';}btnProj.appendChild(document.createTextNode('另存为'));
 btnProj.title='另存为 (Ctrl + Shift + S)：把当前修改保存为一份干净网页到新位置，并把以后 Ctrl+S 的默认保存位置改为这个新文件';
 btnProj.onclick=()=>saveDocument(true);

 // Primary Save button: clean green button, icon 'save' consistent with 另存为 icon family (use download icon for distinct shape? Keep save icon or folder? Use save icon and distinct color)
 btnSave.innerHTML='';icon(btnSave,'download');btnSave.removeAttribute('data-i');
 const _ssvg=btnSave.querySelector('svg');if(_ssvg){_ssvg.setAttribute('width','16');_ssvg.setAttribute('height','16');_ssvg.style.width='16px';_ssvg.style.height='16px';}btnSave.appendChild(document.createTextNode('保存'));
 btnSave.title='保存 (Ctrl + S)：把当前修改直接保存为干净网页。首次保存会让你选择文件位置，以后按 Ctrl+S 直接覆盖该文件，不再弹窗。保存后仍可 Ctrl+Z 撤销再重新保存';
 btnSave.onclick=()=>saveDocument(false);

 // Precision hover tooltips for ALL remaining header buttons (exact behavior, file format, side effects)
 if($('open'))$('open').title='打开 (Ctrl + O)：打开本地 HTML 文件或工作台工程文件。当前有未保存修改时会先询问是否保存。';
 if($('help'))$('help').title='查看操作说明、批注圈选方法与快捷键';

 // ---- 5. Universal dialog close (X & Esc) & Preview return ----
 const dlg=$('dialog');
 function closeDialogSafe(){try{if(dlg.open)dlg.close('cancel')}catch(_){}}
 function closePlayerSafe(){
  try{if($('player').open)$('player').close()}catch(_){}
  $('theater').replaceChildren();
  if(model)$('run').focus({preventScroll:true});
 }
 window.__closeDialogSafe=closeDialogSafe;window.__closePlayerSafe=closePlayerSafe;

 // Clean dialog close button: only ONE top-right X button (no bottom text lines at all!)
 // Give elements explicit IDs so repeated showModal calls NEVER stack duplicates.
 const styleDlg=document.createElement('style');
 styleDlg.id='__cwModalDialogBaseCss';
 styleDlg.textContent=[
  // Canonical modal dialog: pinned to viewport center, heading + footer NEVER scroll away; only #content scrolls.
  '#dialog{box-sizing:border-box;position:fixed!important;inset:0!important;margin:auto!important;width:min(500px,calc(100vw - 32px))!important;max-width:calc(100vw - 32px)!important;max-height:88vh!important;padding:0!important;overflow:hidden!important;border:1px solid #dce8e2;background:#fff;color:#133d33;border-radius:14px;box-shadow:0 18px 60px rgba(6,31,32,.22)}',
  '#dialog:not([open]){display:none!important}',
  '#dialog[open]{display:flex!important;flex-direction:column!important}',
  '#dialog>h2#heading{flex:none!important;padding:19px 54px 13px 24px!important;margin:0!important;border-bottom:1px solid #eef4f1!important;font-size:17px!important;font-weight:700!important;line-height:1.35;color:#133d33;box-sizing:border-box}',
  '#dialog>#content{flex:1 1 auto!important;min-height:0!important;padding:4px 24px 16px!important;margin:0!important;overflow-y:auto!important;overflow-x:hidden!important;scrollbar-width:thin;box-sizing:border-box}',
  '#dialog>#warning{flex:none!important;margin:0!important}',
  '#dialog>#warning:empty{display:none!important}',
  '#dialog>#warning:not(:empty){padding:8px 24px!important;background:#fff3f1;color:#b34035;font-size:12.5px;border-top:1px solid #f6d5d0}',
  '#dialog>#actions{flex:none!important;margin:0!important;padding:13px 24px!important;background:#fbfcfb;border-top:1px solid #eef4f1!important;display:flex!important;justify-content:flex-end!important;align-items:center;flex-wrap:wrap;gap:9px!important;box-sizing:border-box}',
  '#dialog>#actions:empty{display:none!important;padding:0!important}',
  '#dialog.wide{width:min(920px,calc(100vw - 40px))!important}',
  '#dialog.mcpGuideDlg{width:min(760px,94vw)!important}',
  '#sourceCode{width:100%!important;height:min(52vh,520px)!important;min-height:180px!important;margin:12px 0 0!important;box-sizing:border-box;border:1px solid #d5e4dd;border-radius:9px;padding:10px 12px}',
  '#dialog label input[type="text"],#dialog label input:not([type]),#dialog label select,#dialog label textarea{box-sizing:border-box;width:100%;margin:6px 0 0;border:1px solid #cfded6;border-radius:7px;padding:8px 10px;font-size:13.5px;color:#1e3f36;background:#fff}',
  '#pageMenu{max-width:min(92vw,340px)!important;box-sizing:border-box}',
  '#pageMenu button{white-space:normal!important;box-sizing:border-box;text-align:left;justify-content:flex-start}',
  '#pageMenu button>*{min-width:0}',
  '#pageMenu button small{flex:none;margin-left:auto;padding-left:8px}',
  '#dialog>#actions>button{max-width:100%;white-space:normal;text-align:center;line-height:1.3;height:auto;min-height:34px;padding:6px 14px}',
  '#dialogCloseX{position:absolute;top:13px;right:14px;width:28px;height:28px;min-height:28px;padding:0!important;border-radius:50%;border:1px solid #e1ebe6;background:#f3f7f5;color:#4f6f64;font-size:18px;line-height:1;display:flex;align-items:center;justify-content:center;z-index:50;box-shadow:none}',
  '#dialogCloseX:hover{background:#e5f3ed;color:#096859;border-color:#b7dccd}',
  '#dialog .dlgX,#dialog .dlgFootTip{display:none!important}',
  '.uiSteps{display:flex;flex-direction:column;gap:8px;margin:12px 0}',
  '.uiStep{display:flex;align-items:flex-start;gap:10px;background:#f6faf8;border:1px solid #e0eee7;border-radius:9px;padding:9px 12px}',
  '.uiStepN{flex:none;width:22px;height:22px;border-radius:50%;background:#096859;color:#fff;font-size:12px;font-weight:700;display:flex;align-items:center;justify-content:center;margin-top:1px}',
  '.uiStepT{font-size:13px;font-weight:650;color:#133d33;margin-bottom:2px}',
  '.uiStepD{font-size:12px;color:#58756b;line-height:1.5}',
 ].join('\n');
 document.head.appendChild(styleDlg);

 const origShow=dlg.showModal.bind(dlg);
 dlg.showModal=function(){
  origShow();
  // Remove any legacy duplicates from earlier runs
  dlg.querySelectorAll('#dlgX,.dlgX,.dlgFootTip').forEach(el=>el.remove());
  let x=$('dialogCloseX');
  if(!x){
   x=document.createElement('button');x.id='dialogCloseX';x.type='button';x.textContent='×';x.title='关闭返回 (Esc)';
   x.onclick=()=>closeDialogSafe();
   dlg.appendChild(x);
  }
 };
 // Clean up legacy nodes if dialog already open
 if(dlg.open){dlg.querySelectorAll('#dlgX,.dlgX,.dlgFootTip').forEach(el=>el.remove())}
 dlg.addEventListener('cancel',e=>{e.preventDefault();closeDialogSafe()});

 const player=$('player');
 player.addEventListener('cancel',e=>{e.preventDefault();closePlayerSafe()});
 $('stop').textContent='返回编辑 (Esc)';
 $('stop').onclick=()=>closePlayerSafe();
 const origPlayerShow=player.showModal.bind(player);
 player.showModal=function(){
  origPlayerShow();
  $('runInfo').textContent=($('runInfo').textContent||'预览')+' · 按 Esc 或「返回编辑」退出';
 };
 const origPlay=play;
 play=function(run){
  origPlay(run);
  const fr=player.querySelector('#theater iframe');
  if(!fr)return;
  const bindInner=()=>{
   try{
    const cw=fr.contentWindow;
    if(cw&&!cw.__cwEscBound){
     cw.__cwEscBound=true;
     cw.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();closePlayerSafe()}},true);
     if(cw.document)cw.document.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();closePlayerSafe()}},true);
    }
   }catch(e){}
  };
  const prevOnload=fr.onload;
  fr.onload=function(ev){try{prevOnload&&prevOnload.call(this,ev)}catch(_){}bindInner()};
  bindInner();
 };

 // ---- 6. One-Esc exit EVERYWHERE (inputs, textareas, canvas inline writer, menus) ----
 function escapeOnce(){
  if(window.__arbiterApi&&['brushPick','brushOnce','brushMulti','addText'].includes(window.__arbiterApi.getTool())){if(window.__arbiterEsc){window.__arbiterEsc()}return}
  if(window.__fmtBrushApi&&window.__fmtBrushApi.getState()!=='off'){window.__fmtBrushApi.setState('off');return}
  if(window.__getMarkupTool&&window.__getMarkupTool()!=='off'){window.__setMarkupTool('off');return}
  if($('player').open){closePlayerSafe();return}
  if(dlg.open){closeDialogSafe();return}
  returnToList();
  if($('pageMenu')&&!$('pageMenu').hidden){try{closePageMenu(true)}catch(_){}}
  if(marked&&marked.size){marked.clear();drawList()}
 }
 window.__escapeOnce=escapeOnce;

 // ---- 5b. Context menu positioning & close safety (never cover top header, never get stuck open) ----
 try{
  const pmEl=$('pageMenu');
  if(pmEl&&!window.__cwMenuSafeBound){
   window.__cwMenuSafeBound=true;
   function repositionPageMenuSafe(){
    if(!pmEl||pmEl.hidden)return;
    const hdr=document.querySelector('header');
    const hdrBottom=hdr?hdr.getBoundingClientRect().bottom:64;
    const vw=window.innerWidth,vh=window.innerHeight;
    // Limit height so it fits below header without scrolling off-screen
    const maxH=Math.max(160,Math.min(540,vh-hdrBottom-20));
    pmEl.style.maxHeight=Math.round(maxH)+'px';
    let top=parseFloat(pmEl.style.top);
    if(!isFinite(top))top=hdrBottom+8;
    const h=Math.min(pmEl.offsetHeight,maxH);
    if(top<hdrBottom+6)top=hdrBottom+6;
    if(top+h>vh-8)top=Math.max(hdrBottom+6,vh-h-8);
    pmEl.style.top=Math.round(top)+'px';
    // For narrow-screen bottom-sheet media query where top:auto!important is forced, disable that so header is never covered
    const cs=getComputedStyle(pmEl);
    if(cs.bottom!=='auto'&&cs.top==='auto'||pmEl.style.getPropertyPriority('left')==='important'&&window.innerWidth<=520){
     pmEl.style.setProperty('left',Math.max(8,Math.round((vw-Math.min(360,vw-16))/2))+'px','important');
     pmEl.style.setProperty('width',Math.min(360,vw-16)+'px','important');
     pmEl.style.setProperty('right','auto','important');
     pmEl.style.setProperty('bottom','auto','important');
     pmEl.style.setProperty('top',Math.round(Math.max(hdrBottom+6,Math.min(top,vh-h-8)))+'px','important');
    }
   }
   const _origPlaceCW=placePageMenu;
   placePageMenu=function(origin,point){
    _origPlaceCW.apply(this,arguments);
    repositionPageMenuSafe();
    // Re-clamp after async menu item injections (disabled-pages / annotations wrappers insert after origManage returns)
    [10,40,90].forEach(ms=>setTimeout(repositionPageMenuSafe,ms));
   };
   // Safe close even if internal menuOrigin got out of sync
   window.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&pmEl&&!pmEl.hidden){
     // Let original menuKeys handle if bound, else force hide
     setTimeout(()=>{if(pmEl&&!pmEl.hidden){try{pmEl.hidden=true;$('menuShade').hidden=true;pmEl.replaceChildren();document.querySelector('.left').classList.remove('hasContext');if(typeof listPanel!=='undefined')listPanel.classList.remove('hasContext')}catch(_){}}},30);
    }
   },true);
   window.addEventListener('blur',()=>{try{if(pmEl&&!pmEl.hidden)closePageMenu(false)}catch(_){}});
  }
 }catch(_){}
 window.addEventListener('keydown',e=>{
  if(e.key!=='Escape'||e.isComposing)return;
  if(typeof document!=='undefined'&&document.getElementById('cwExitOverlay'))return; // unified exit dialog handles its own Esc/Enter
  e.preventDefault();e.stopImmediatePropagation();e.stopPropagation();
  escapeOnce();
 },true);

 // Also intercept keyup Escape on inputs to avoid default beep / residual behavior
 window.addEventListener('keyup',e=>{if(e.key==='Escape'){e.stopPropagation()}},true);

 // Inside canvas iframe: Esc exits inline writing AND deselects cleanly
 const origBind=bindCanvas;
 bindCanvas=function(){
  origBind.apply(this,arguments);
  const w=preview.contentWindow;
  if(w&&!w.__cwEscBound){
   w.__cwEscBound=true;
   w.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&!e.isComposing){
     e.preventDefault();e.stopImmediatePropagation();
     returnToList();
     return;
    }
    const mod=e.ctrlKey||e.metaKey,k=(e.key||'').toLowerCase();
    if(mod&&k==='z'&&!e.shiftKey){e.preventDefault();e.stopImmediatePropagation();doUndo()}
    else if((mod&&k==='z'&&e.shiftKey)||(mod&&k==='y')){e.preventDefault();e.stopImmediatePropagation();doRedo()}
    else if(mod&&k==='s'){e.preventDefault();e.stopImmediatePropagation();saveDocument(false)}
   },true);
  }
 };

 // ---- 7. Global Save / Undo / Redo shortcuts ----
 window.addEventListener('keydown',e=>{
  if(e.isComposing||e.key==='Escape')return;
  const mod=e.ctrlKey||e.metaKey,k=(e.key||'').toLowerCase();
  if(mod&&k==='s'){
   e.preventDefault();e.stopImmediatePropagation();
   if(model){if(e.shiftKey)saveDocument(true);else saveDocument(false)}
   return;
  }
  if(dlg.open&&!$('player').open)return;
  if(mod&&k==='z'&&!e.shiftKey){
   if(e.target&&e.target.id==='find')return;
   e.preventDefault();e.stopImmediatePropagation();doUndo();return;
  }
  if((mod&&k==='z'&&e.shiftKey)||(mod&&k==='y')){
   e.preventDefault();e.stopImmediatePropagation();doRedo();return;
  }
 },true);

 window.__undoApi={
  undo:doUndo,redo:doRedo,save:()=>saveDocument(false),saveAs:()=>saveDocument(true),
  isDirty:()=>isDirty(),histLengths:()=>({past:past.length,future:future.length}),
  knownPath:()=>knownSavePath,getModelHtml:()=>model?toHTML(model):null,
  selectedTag:()=>$('tag').textContent,hasSelected:()=>!!selected,writing:()=>!!writing,
  scopeText:()=>$('scope').textContent,
  animPaused:()=>{try{const s=preview.contentDocument.querySelector('svg');return s?s.animationsPaused():false}catch(_){return false}},
  horseCards:()=>model?model.querySelectorAll('article.horse-card').length:0,
  sumRows:()=>model?model.querySelectorAll('#summaryBody tr').length:0,
  openRaw:(html,name,initialDirty)=>{loadHtmlInternal(html,name||'test.html',false,{keepHistory:false,initialDirty:!!initialDirty,_allowDynamicPrompt:false,noAutoRender:true});knownSavePath='';update();},
  dlgState:()=>({open:dialog.open,heading:$('heading').textContent,hasX:!!$('dlgX')}),
 };
})();
