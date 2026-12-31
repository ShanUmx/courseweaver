/* ===================== 浏览器式多标签页 + 独立窗口 (wb_multiwindow.js) =====================
 * - 顶部窗口边缘（原生标题栏下方）有浏览器式标签栏：+ 新建、× 关闭、Ctrl+T / Ctrl+W / Ctrl+Tab / Ctrl+1-9。
 * - 双击 EXE / 双击 HTML 默认在已有窗口里打开为新标签页；用户可随时「拆出为独立窗口」或把其它窗口合并成标签。
 * - 每个标签页有独立的 MCP 身份（tabId 即绑定用 windowId）与独立桥接端口，AI 只会改绑定的那一个标签。
 */
(()=>{
 const $=id=>document.getElementById(id);

 function hostReq(type,fields,timeoutMs){
  return new Promise(resolve=>{
   if(!window.chrome||!window.chrome.webview){resolve(null);return}
   const reqId='mw_'+Date.now()+'_'+Math.floor(Math.random()*99999);
   const timer=setTimeout(()=>{window.chrome.webview.removeEventListener('message',h);resolve(null)},timeoutMs||30000);
   const h=e=>{
    let m=e.data;if(typeof m==='string'){try{m=JSON.parse(m)}catch(_){return}if(typeof m==='string'){try{m=JSON.parse(m)}catch(_){return}}}
    if(m&&m.__cwReply===reqId){
     clearTimeout(timer);window.chrome.webview.removeEventListener('message',h);
     let p=m.payload;if(typeof p==='string'){try{p=JSON.parse(p)}catch(_){}}
     resolve(p);
    }
   };
   window.chrome.webview.addEventListener('message',h);
   window.chrome.webview.postMessage(Object.assign({type:type,reqId:reqId},fields||{}));
  });
 }

 async function createNewTab(){
  const r=await hostReq('createTabReq',{filePath:''},20000);
  if(r&&r.ok){try{note('已新建标签页')}catch(_){}}
 }

 async function openHtmlInNewTab(){
  const res=await hostReq('pickReq',{},120000);
  if(!res||!res.path){
   if(res&&res.error)try{note('选择文件失败：'+res.error)}catch(_){}
   return;
  }
  const r=await hostReq('openInNewTabReq',{filePath:res.path},20000);
  if(r&&r.ok){try{note('已在新标签页打开「'+res.name+'」')}catch(_){}}
 }

 async function openBlankInNewWindow(){
  const r=await hostReq('openNewWindowReq',{filePath:''},10000);
  if(r&&r.ok){try{note('已打开独立新窗口，当前窗口保持不变')}catch(_){}}
 }

 async function openHtmlInNewWindow(){
  const res=await hostReq('pickReq',{},120000);
  if(!res||!res.path){
   if(res&&res.error)try{note('选择文件失败：'+res.error)}catch(_){}
   return;
  }
  const r=await hostReq('openNewWindowReq',{filePath:res.path},10000);
  if(r&&r.ok){try{note('已在新窗口打开「'+res.name+'」，当前窗口不受影响')}catch(_){}}
 }

 async function detachCurrentTabToWindow(){
  const r=await hostReq('detachTabReq',{},15000);
  if(r&&r.ok){try{note('已将当前标签拆出为独立窗口')}catch(_){}}
 }

 async function showMergeDialog(){
  const info=await hostReq('listLiveWindowsReq',{},8000);
  const wins=(info&&Array.isArray(info.windows))?info.windows:[];
  const dlg=$('dialog');if(!dlg)return;
  $('heading').textContent='合并窗口标签到本窗口';
  $('warning').textContent='';dlg.className='';
  const box=$('content');box.replaceChildren();
  const p=element('p','把另一个窗口里的所有页签合并到当前窗口顶部标签栏中（未保存的内容与批注会一并带过来）。','sub');
  box.appendChild(p);
  if(!wins.length){
   box.appendChild(element('p','当前没有其他已打开的工作台窗口可合并。','sub'));
  }else{
   const list=element('div','','uiSteps');list.style.marginTop='12px';
   wins.forEach(w=>{
    const row=element('div','','uiStep');row.style.display='flex';row.style.alignItems='center';row.style.justifyContent='space-between';row.style.gap='10px';
    const infoEl=element('div','');infoEl.style.flex='1';infoEl.style.minWidth='0';
    const t=element('div','窗口 '+w.winNum);t.className='uiStepT';t.style.fontWeight='700';
    const d=element('div',String(w.title||''));d.className='uiStepD';d.style.wordBreak='break-all';
    infoEl.append(t,d);
    const btn=element('button','合并进本窗口','main');btn.type='button';btn.className='main';btn.style.flex='none';
    btn.onclick=async ()=>{
     btn.disabled=true;btn.textContent='正在合并…';
     const mr=await hostReq('mergeWindowIntoMeReq',{fromWinNum:Number(w.winNum)},180000);
     if(mr&&mr.ok&&(mr.merged||0)>0){
      try{dlg.close()}catch(_){}
      try{note('已将 '+mr.merged+' 个标签合并到本窗口')}catch(_){}
     }else{
      btn.disabled=false;btn.textContent='重试';
      try{note('合并未完成（对方窗口可能已关闭或没有可合并的标签）')}catch(_){}
     }
    };
    row.append(infoEl,btn);list.appendChild(row);
   });
   box.appendChild(list);
  }
  $('actions').replaceChildren(button('关闭',()=>dialog.close(),'main'));
  if(!dlg.open)dlg.showModal();
 }

 function injectCss(){
  if(document.getElementById('__cwMwCss'))return;
  const st=document.createElement('style');st.id='__cwMwCss';
  st.textContent=[
   'header #btnNewWindow{border-color:transparent!important;background:#fff!important;color:#405651!important;display:inline-flex!important;align-items:center;gap:5px;height:36px!important;min-height:36px!important;font-size:13px;padding:0 11px;border-radius:7px!important;flex:none!important;box-shadow:none!important;margin:0!important}',
   '@media(max-width:1280px){header #btnSettings,header #btnNewWindow{padding:0 8px!important;font-size:12.5px!important;gap:4px!important}}',
   '@media(max-width:1100px){header #btnSettings,header #btnNewWindow{padding:0 7px!important;font-size:12px!important}}',
   '@media(max-width:960px){header #btnSettings,header #btnNewWindow{font-size:0!important;padding:0 8px!important;gap:0!important}header #btnNewWindow span{display:none!important}}',
   'header #btnNewWindow:hover{background:#f3f7f5!important;color:#173e35!important}',
   'header #btnNewWindow svg.icon{width:16px!important;height:16px!important;display:block!important;flex:none!important}',
   'body.home header #btnNewWindow{display:inline-flex!important}',
   '#cwWinBadge{display:inline-flex!important;align-items:center;font-size:11px;font-weight:600;color:#4b7d70;background:#eef7f3;border:1px solid #d3ebe1;border-radius:6px;padding:0 7px!important;height:22px!important;line-height:1;white-space:nowrap;width:auto!important;min-width:0!important;max-width:none!important;cursor:default;flex:none!important;user-select:none;box-sizing:border-box}',
   '#cwWinMenu{position:fixed;z-index:1000002;width:324px;max-width:calc(100vw - 16px);background:#fff;border:1px solid #d6e5de;border-radius:11px;box-shadow:0 12px 34px rgba(12,45,38,.18);padding:6px;display:none;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",system-ui,sans-serif;box-sizing:border-box;overflow:hidden;text-align:left}',
   '#cwWinMenu.open{display:block!important}',
   '#cwWinMenu .mwSec{font-size:11px;color:#7c968d;padding:6px 12px 3px;font-weight:600}',
   '#cwWinMenu .mwSep{height:1px;background:#edf3f0;margin:5px 6px}',
   '#cwWinMenu button{display:flex!important;align-items:flex-start!important;justify-content:flex-start!important;gap:11px!important;width:100%!important;box-sizing:border-box!important;text-align:left!important;padding:9px 12px!important;margin:0!important;border:0!important;background:transparent!important;border-radius:8px!important;cursor:pointer!important;color:#173e35!important;font-size:13px!important;line-height:1.45!important;white-space:normal!important;height:auto!important;min-height:0!important}',
   '#cwWinMenu button:hover{background:#eff7f3!important}',
   '#cwWinMenu button>div:last-child{flex:1 1 auto!important;min-width:0!important;display:block!important;text-align:left!important}',
   '#cwWinMenu button b{display:block!important;font-weight:600!important;font-size:13px!important;white-space:normal!important;word-break:break-word!important;line-height:1.4!important;text-align:left!important}',
   '#cwWinMenu button small{display:block!important;font-size:11.5px!important;color:#6b877e!important;margin-top:3px!important;font-weight:400!important;white-space:normal!important;word-break:break-word!important;line-height:1.45!important;text-align:left!important}',
   '#cwWinMenu .mIco{width:26px!important;height:26px!important;min-width:26px!important;max-width:26px!important;border-radius:7px!important;background:#eaf6f0!important;color:#096859!important;display:flex!important;align-items:center!important;justify-content:center!important;flex:none!important;font-weight:700!important;font-size:14px!important;line-height:1!important;margin:1px 0 0!important;padding:0!important;text-align:center!important}'
  ].join('\n');
  document.head.appendChild(st);
 }

 async function showRenameTabPrompt(){
  const id=await hostReq('getWindowIdentityReq',{},3000);
  const cur=(typeof window.__cwTabCustomTitle==='string'&&window.__cwTabCustomTitle)?window.__cwTabCustomTitle:((document.getElementById('filename')&&document.body.className.indexOf('home')<0)?document.getElementById('filename').textContent.trim():'');
  const box=ask('重命名当前标签','只改标签上显示的名字，不会修改你的磁盘文件名。清空后确认即可恢复默认名称。','确认改名',()=>{
   const v=inp.value.trim();
   hostReq('renameTabReq',{tabId:(id&&id.tabId)||'',newName:v},5000);
   return true;
  });
  const f=inputField('标签名称',cur,()=>{});
  const inp=f.lastChild;
  inp.setAttribute('placeholder','输入标签显示名称…');
  box.appendChild(f);
  setTimeout(()=>{try{inp.focus();inp.select()}catch(_){}},40);
 }

 function closeWinMenu(){const m=$('cwWinMenu');if(m)m.classList.remove('open')}

 function updateBadgeFromHost(){
  hostReq('getWindowIdentityReq',{},3000).then(r=>{
   if(r&&r.ok&&r.windowNum){
    const badge=$('cwWinBadge');
    if(badge){
     badge.textContent='窗口 '+r.windowNum;
     badge.dataset.windowId=r.windowId||'';
     badge.title='当前窗口：窗口 '+r.windowNum+'（本窗口可有多个标签页，顶部标签栏可切换 / 新建 / 拆出）';
    }
   }
  });
 }

 function mount(){
  injectCss();
  const hdr=document.querySelector('header');if(!hdr)return;
  if(!$('btnNewWindow')){
   const btn=document.createElement('button');
   btn.id='btnNewWindow';btn.type='button';
   const isMac=window.__cwPlatform==='macos';
   btn.title='标签页与窗口：新建标签页 ('+(isMac?'⌘T':'Ctrl+T')+')、打开 HTML 到新标签页、拆出独立窗口';
   btn.setAttribute('aria-label','标签页');
   btn.innerHTML='<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 9h5l2-4M10 9v10"/></svg><span>标签页</span>';
   const helpBtn=$('help');
   if(helpBtn&&helpBtn.parentNode===hdr)hdr.insertBefore(btn,helpBtn);
   else hdr.appendChild(btn);

   btn.onclick=e=>{
    e.stopPropagation();
    let m=$('cwWinMenu');
    if(!m){
     m=document.createElement('div');m.id='cwWinMenu';m.setAttribute('role','menu');
     m.innerHTML=[
      '<div class="mwSec">标签页（像浏览器一样，在一个窗口里并排切换）</div>',
      '<button type="button" id="cwMwTabBtn"><div class="mIco">＋</div><div><b>新建空白标签页（'+(isMac?'⌘T':'Ctrl+T')+'）</b><small>就在当前窗口新开一个标签，互不影响</small></div></button>',
      '<button type="button" id="cwMwHtmlTabBtn"><div class="mIco">⇥</div><div><b>打开 HTML 到新标签页…</b><small>同一窗口里同时改两份文件</small></div></button>',
      '<div class="mwSep"></div>',
      '<div class="mwSec">独立窗口（并排放在桌面上对照看）</div>',
      '<button type="button" id="cwMwRenameTabBtn"><div class="mIco">✎</div><div><b>重命名当前标签</b><small>只改标签显示名称（不改磁盘文件名）</small></div></button>',
      '<button type="button" id="cwMwDetachBtn"><div class="mIco">↗</div><div><b>当前标签拆出为独立窗口</b><small>把当前页签原封不动拿出来单独成窗</small></div></button>',
      '<button type="button" id="cwMwWinBtn"><div class="mIco">▢</div><div><b>新建空白独立窗口（'+(isMac?'⌘N':'Ctrl+N')+'）</b><small>另开一个全新的桌面窗口（编号递增，不重号）</small></div></button>',
      '<button type="button" id="cwMwWinHtmlBtn"><div class="mIco">↥</div><div><b>打开 HTML 到独立窗口…</b><small>在单独的新窗口里打开另一份课件</small></div></button>',
      '<div class="mwSep"></div>',
      '<button type="button" id="cwMwMergeBtn"><div class="mIco">⇤</div><div><b>合并其他窗口的标签到本窗口…</b><small>把散开的独立窗口收拢成标签页</small></div></button>'
     ].join('');
     document.body.appendChild(m);
     m.querySelector('#cwMwTabBtn').onclick=e=>{e.stopPropagation();closeWinMenu();createNewTab()};
     m.querySelector('#cwMwHtmlTabBtn').onclick=e=>{e.stopPropagation();closeWinMenu();openHtmlInNewTab()};
     m.querySelector('#cwMwRenameTabBtn').onclick=e=>{e.stopPropagation();closeWinMenu();showRenameTabPrompt()};
     m.querySelector('#cwMwDetachBtn').onclick=e=>{e.stopPropagation();closeWinMenu();detachCurrentTabToWindow()};
     m.querySelector('#cwMwWinBtn').onclick=e=>{e.stopPropagation();closeWinMenu();openBlankInNewWindow()};
     m.querySelector('#cwMwWinHtmlBtn').onclick=e=>{e.stopPropagation();closeWinMenu();openHtmlInNewWindow()};
     m.querySelector('#cwMwMergeBtn').onclick=e=>{e.stopPropagation();closeWinMenu();showMergeDialog()};
    }
    const isOpen=m.classList.contains('open');
    if(isOpen){m.classList.remove('open');return}
    m.classList.add('open');
    m.style.left='0px';m.style.top='0px';
    const mw=m.offsetWidth||324,mh=m.offsetHeight||380;
    const r=btn.getBoundingClientRect();
    const left=Math.max(8,Math.min(Math.round(r.left)-8,window.innerWidth-mw-8));
    let top=Math.round(r.bottom+6);
    if(top+mh>window.innerHeight-8)top=Math.max(8,Math.round(r.top)-mh-6);
    m.style.top=top+'px';
    m.style.left=left+'px';
    setTimeout(()=>document.addEventListener('click',closeWinMenu,{once:true}),0);
   };
  }

  if(!$('cwWinBadge')){
   const badge=document.createElement('span');badge.id='cwWinBadge';
   const mTag=(document.title||'').match(/\[窗口\s*([^\]]+)\]/);
   badge.textContent=mTag?('窗口 '+mTag[1].trim()):'窗口';
   const homeBtn=$('homeBtn');
   if(homeBtn&&homeBtn.parentNode===hdr)homeBtn.after(badge);
   else hdr.prepend(badge);
  }
  updateBadgeFromHost();
 }

 window.__cwOpenNewWindowFromAi=async function(htmlPath){
  const r=await hostReq('openNewWindowReq',{filePath:htmlPath||''},10000);
  return r&&r.ok;
 };

 // DOM capture fallback for browser-tab shortcuts (handles synthetic key events & input-focused states).
 // Physical keyboard presses are intercepted earlier at Win32 message filter, so they never double-fire here.
 let __cwLastKeyTs=0;
 window.addEventListener('keydown',e=>{
  if(!(e.ctrlKey||e.metaKey)||e.altKey)return;
  const k=(e.key||'').toLowerCase(), code=e.code||'';
  if(code==='ControlLeft'||code==='ControlRight')return;
  const now=Date.now();
  if(now-__cwLastKeyTs<120)return;
  if(code==='KeyN'&&!e.shiftKey){
   e.preventDefault();e.stopPropagation();__cwLastKeyTs=now;openBlankInNewWindow();
  }else if(code==='KeyT'&&!e.shiftKey){
   e.preventDefault();e.stopPropagation();__cwLastKeyTs=now;createNewTab();
  }else if(code==='KeyW'&&!e.shiftKey){
   e.preventDefault();e.stopPropagation();__cwLastKeyTs=now;
   (async()=>{
    const id=await hostReq('getWindowIdentityReq',{},2000);
    if(id&&id.tabId)await hostReq('closeTabReq',{tabId:id.tabId},10000);
   })();
  }else if(code==='Tab'){
   if(e.ctrlKey&&!e.metaKey){
    e.preventDefault();e.stopPropagation();__cwLastKeyTs=now;
    hostReq('switchTabReq',{relative:e.shiftKey?-1:1},3000);
   }
  }else if(code.indexOf('Digit')===0&&code.length===6){
   const n=parseInt(code.slice(5),10);
   if(n>=1&&n<=9){
    e.preventDefault();e.stopPropagation();__cwLastKeyTs=now;
    hostReq('switchTabReq',{index:n-1},3000);
   }
  }
 },true);

 window.__multiWindowApi={
  openBlank:openBlankInNewWindow,
  openHtml:openHtmlInNewWindow,
  newTab:createNewTab,
  renameTab:(name,tabId)=>hostReq('renameTabReq',{newName:name,tabId:tabId||''},5000),
  openInNewTab:async p=>hostReq('openInNewTabReq',{filePath:p||''},20000),
  detachTab:detachCurrentTabToWindow,
  getIdentity:()=>hostReq('getWindowIdentityReq',{},3000),
  refreshBadge:updateBadgeFromHost,
  mount
 };

 mount();
 setInterval(updateBadgeFromHost,2500);
})();
