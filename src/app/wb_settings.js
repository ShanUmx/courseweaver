/* ===================== 统一设置中心 (wb_settings.js) =====================
 * 位置：顶部工具栏右侧常驻「设置」按钮（起始页、空白页、编辑态均可见）。
 * 职责：把所有「配置 / 接入」集中在一处（MCP 接入、动效与预览、保存与备份），风格沿用软件原有对话框与卡片规范。
 */
(()=>{
 const $=id=>document.getElementById(id);

 function hostReq(type,fields,timeoutMs){
  return new Promise(resolve=>{
   if(!window.chrome||!window.chrome.webview){resolve(null);return}
   const reqId='st_'+Date.now()+'_'+Math.floor(Math.random()*99999);
   const timer=setTimeout(()=>{window.chrome.webview.removeEventListener('message',h);resolve(null)},timeoutMs||20000);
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

 let activeSection='mcp';
 let cachedInfo=null;

 // Preferences for animation & motion (persisted in localStorage, safe)
 const PREFS_KEY='cw_settings_prefs_v1';
 function loadPrefs(){
  try{const s=JSON.parse(localStorage.getItem(PREFS_KEY)||'{}');return Object.assign({motionEnabled:true,previewScripts:true},s)}catch(_){return {motionEnabled:true,previewScripts:true}}
 }
 function savePrefs(p){try{localStorage.setItem(PREFS_KEY,JSON.stringify(p))}catch(_){}}
 function applyMotionPref(){
  try{
   const p=loadPrefs();
   document.documentElement.classList.toggle('cw-motion-off',!p.motionEnabled);
  }catch(_){}
 }
 applyMotionPref();

 // Sync startRun preference: when user disables scripts in Settings, play static preview; default keeps scripts on
 if(typeof window.__mcpPlayEnhanced==='function'){
  try{
   startRun=function(){
    const p=loadPrefs();
    window.__mcpPlayEnhanced(!!p.previewScripts);
   };
   if($('run'))$('run').onclick=()=>startRun();
  }catch(_){}
 }

 function injectSettingsStyles(){
  if(document.getElementById('__cwSettingsCss'))return;
  const st=document.createElement('style');st.id='__cwSettingsCss';
  st.textContent=[
   'header #btnSettings{border-color:transparent!important;background:transparent!important;color:#49665f!important;display:inline-flex!important;align-items:center;justify-content:center;gap:5px;font-size:13px;height:36px!important;min-height:36px!important;max-height:36px!important;padding:0 10px;border-radius:7px!important;flex:none!important;box-shadow:none!important;margin:0 0 0 auto!important;font-weight:400!important}',
   'header #btnSettings:hover{background:#f3f7f5!important;border-color:transparent!important;color:#173e35!important}',
   'header #btnSettings svg.icon{width:16px!important;height:16px!important;min-width:16px!important;max-width:16px!important;display:block!important;stroke-width:1.8}',
   'body.home header #btnSettings{display:inline-flex!important}',
   // Single source of truth for Settings dialog layout: flex column with 3 non-overlapping regions (heading / body / footer).
   '#dialog.cwSettingsDlg{position:fixed!important;inset:0!important;box-sizing:border-box;width:min(780px,94vw)!important;max-height:88vh!important;padding:0!important;margin:auto!important;overflow:hidden!important;border:1px solid #dce8e2!important;border-radius:14px!important;background:#fff!important}',
   '#dialog.cwSettingsDlg:not([open]){display:none!important}',
   '#dialog.cwSettingsDlg[open]{display:flex!important;flex-direction:column!important}',
   '#dialog.cwSettingsDlg>#heading{flex:none!important;padding:18px 24px 13px!important;margin:0!important;border-bottom:1px solid #eef4f1!important;font-size:17px!important;font-weight:700!important;color:#123b31;line-height:1.3}',
   '#dialog.cwSettingsDlg>#content{flex:1 1 auto!important;min-height:0!important;padding:0!important;margin:0!important;overflow:hidden!important;display:flex!important;flex-direction:column!important}',
   '#dialog.cwSettingsDlg>#warning{display:none!important}',
   '#dialog.cwSettingsDlg>#actions{position:static!important;flex:none!important;left:auto!important;bottom:auto!important;right:auto!important;margin:0!important;padding:13px 24px!important;background:#fbfcfb!important;border-top:1px solid #eef4f1!important;justify-content:flex-end!important;display:flex!important;gap:10px}',
   '#dialog.cwSettingsDlg #dialogCloseX{top:13px!important;right:18px!important}',
   '.cwSetWrap{display:flex!important;flex:1 1 auto!important;min-height:0!important;height:min(500px,calc(88vh - 128px))!important;max-height:calc(88vh - 128px)!important;overflow:hidden!important;box-sizing:border-box}',
   '.cwSetNav{width:196px;flex:none;background:#f6faf8;border-right:1px solid #e4ede8;padding:16px 10px;display:flex;flex-direction:column;gap:4px;overflow-y:auto;box-sizing:border-box}',
   '.cwSetNavBtn{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;box-sizing:border-box;text-align:left;padding:10px 12px;border-radius:8px;border:0;background:transparent;color:#2b5449;font-size:13.5px;font-weight:550;cursor:pointer;flex:none}',
   '.cwSetNavBtn:hover{background:#eaf4ef}',
   '.cwSetNavBtn.active{background:#dff1e9;color:#076452;font-weight:650}',
   '.cwSetDot{width:7px;height:7px;border-radius:50%;background:#10b981;flex:none}',
   '.cwSetDot.off{background:#cbd5d0}',
   '.cwSetBody{flex:1 1 auto!important;min-width:0;min-height:0;padding:18px 22px 24px!important;overflow-y:auto!important;overflow-x:hidden!important;height:auto!important;scrollbar-width:thin;box-sizing:border-box}',
   '.cwSetSecTitle{font-size:17px;font-weight:700;color:#123b31;margin:0 0 4px}',
   '.cwSetSecSub{font-size:12.5px;color:#638178;margin:0 0 16px;line-height:1.5}',
   '.cwSetCard{background:#fff;border:1px solid #e1ece6;border-radius:11px;padding:12px 14px;margin-bottom:11px}',
   '.cwSetCardHead{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px;flex-wrap:wrap}',
   '.cwSetCardTitle{font-size:14px;font-weight:650;color:#163d33;display:flex;align-items:center;gap:8px}',
   '.cwSetPill{font-size:11.5px;padding:3px 9px;border-radius:20px;font-weight:600;display:inline-flex;align-items:center;gap:5px}',
   '.cwSetPill.on{background:#e5f7ef;color:#0a7a5c}',
   '.cwSetPill.off{background:#f1f5f3;color:#6c877e}',
   '.cwSetCodeBox{background:#f6faf8;border:1px solid #dcebe3;border-radius:8px;padding:11px 13px;font:12px/1.5 "SF Mono",Menlo,Consolas,"Courier New",monospace;color:#1d4d3e;white-space:pre-wrap;word-break:break-all;margin-top:8px;height:auto!important;max-height:none!important;overflow:visible!important}',
   '.cwSetBtnRow{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;align-items:center}',
   '.cwSetBtn{display:inline-flex;align-items:center;justify-content:center;min-height:33px;padding:0 13px;border-radius:7px;font-size:12.5px;font-weight:550;cursor:pointer;border:1px solid #d5e4dc;background:#fff;color:#245045;box-sizing:border-box}',
   '.cwSetBtn:hover{background:#f2f8f5;border-color:#bcd6ca}',
   '.cwSetBtn.main{background:#096859;border-color:#096859;color:#fff}',
   '.cwSetBtn.main:hover{background:#075548;border-color:#075548}',
   '.cwSetClientRow{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 0;border-top:1px solid #eef4f1}',
   '.cwSetClientRow:first-child{border-top:0;padding-top:2px}',
   '.cwSetClientRow>div:first-child{flex:1;min-width:0}',
   '.cwSetClientRow>.cwSetBtn{flex:none;white-space:nowrap}',
   '.cwSetClientName{font-size:13.5px;font-weight:650;color:#163d33}',
   '.cwSetClientPath{font-size:11px;color:#7b968d;margin-top:3px;overflow-wrap:anywhere;word-break:break-all}',
   '.cwSetClientNote{font-size:11px;color:#b4691a;margin-top:3px;line-height:1.45}',
   '.cwSetHintLine{font-size:12px;color:#52766a;margin-top:8px;line-height:1.5}',
   '.cwSetOkLine{font-size:12px;color:#0a7a5c;margin-top:8px;font-weight:600;line-height:1.5;word-break:break-all}',
   '.cwSetToggleRow{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:12px 0;border-bottom:1px solid #eef4f1}',
   '.cwSetToggleRow:last-child{border-bottom:0}',
   '.cwSetToggleInfo strong{display:block;font-size:13.5px;color:#163d33;font-weight:600}',
   '.cwSetToggleInfo span{display:block;font-size:12px;color:#6c877e;margin-top:3px;line-height:1.45}',
   '.cwSwitch{width:40px;height:22px;border-radius:11px;background:#d3e1da;position:relative;cursor:pointer;border:0;flex:none;transition:background .15s;padding:0}',
   '.cwSwitch::after{content:"";position:absolute;top:3px;left:3px;width:16px;height:16px;border-radius:50%;background:#fff;transition:transform .18s;box-shadow:0 1px 3px rgba(0,0,0,.15)}',
   '.cwSwitch.on{background:#0b8a72}',
   '.cwSwitch.on::after{transform:translateX(18px)}',
   '.cwPathLine{font-size:11.5px;color:#5f7c72;overflow-wrap:anywhere;word-break:break-all;background:#f5f9f7;border:1px solid #e3efe9;border-radius:6px;padding:7px 9px;margin-top:6px;font-family:"SF Mono",Menlo,Consolas,monospace;box-sizing:border-box;width:100%;max-width:100%;line-height:1.5}',
   '@media(max-width:720px){.cwSetWrap{flex-direction:column}.cwSetNav{width:100%;flex-direction:row;overflow-x:auto;overflow-y:hidden;border-right:0;border-bottom:1px solid #e4ede8;padding:8px}.cwSetNavBtn{width:auto;white-space:nowrap;padding:8px 11px}}'
  ].join('\n');
  document.head.appendChild(st);
 }

 function mountSettingsButton(){
  const hdr=document.querySelector('header');
  if(!hdr)return;
  if($('btnSettings'))return;
  const btn=document.createElement('button');
  btn.id='btnSettings';btn.type='button';
  btn.title='设置（MCP 智能体接入、动效与预览、保存与备份）';
  btn.setAttribute('aria-label','设置');
  btn.innerHTML='<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/></svg><span>设置</span>';
  btn.onclick=e=>{e.stopPropagation();openSettings('mcp')};
  const helpBtn=$('help');
  if(helpBtn&&helpBtn.parentNode===hdr)hdr.insertBefore(btn,helpBtn);
  else hdr.appendChild(btn);
 }

 function renderBody(bodyEl){
  bodyEl.replaceChildren();
  if(activeSection==='mcp')renderMcpSection(bodyEl);
  else if(activeSection==='motion')renderMotionSection(bodyEl);
  else renderSaveSection(bodyEl);
 }

 function sectionHeader(bodyEl,title,sub){
  const h=document.createElement('h3');h.className='cwSetSecTitle';h.textContent=title;bodyEl.appendChild(h);
  const p=document.createElement('p');p.className='cwSetSecSub';p.textContent=sub;bodyEl.appendChild(p);
 }

 function renderMcpSection(bodyEl){
  sectionHeader(bodyEl,'智能体与 MCP','把下方配置复制给任意支持 MCP 的智能体，或直接点「一键接入」自动写入它的配置文件，就能让智能体搭建页面、加特效、自己截图看效果。');
  const card1=document.createElement('div');card1.className='cwSetCard';
  const head1=document.createElement('div');head1.className='cwSetCardHead';
  const t1=document.createElement('div');t1.className='cwSetCardTitle';t1.textContent='一键接入本机已安装的智能体';
  head1.appendChild(t1);
  const infoPill=document.createElement('span');infoPill.className='cwSetPill on';infoPill.textContent='MCP 桥接运行中';
  head1.appendChild(infoPill);card1.appendChild(head1);

  const listWrap=document.createElement('div');
  listWrap.innerHTML='<div class="cwSetHintLine">正在检测本机已安装的智能体客户端…</div>';
  card1.appendChild(listWrap);
  const msgLine=document.createElement('div');msgLine.className='cwSetOkLine';msgLine.style.display='none';card1.appendChild(msgLine);

  const bRefresh=document.createElement('button');bRefresh.type='button';bRefresh.className='cwSetBtn';bRefresh.textContent='重新检测';bRefresh.style.marginTop='8px';
  bRefresh.onclick=()=>{cachedInfo=null;loadInfoInto(card1)};
  card1.appendChild(bRefresh);
  bodyEl.appendChild(card1);

  // Manual JSON config card
  const card2=document.createElement('div');card2.className='cwSetCard';
  const t2=document.createElement('div');t2.className='cwSetCardTitle';t2.textContent='手动复制 JSON 配置（通用所有 MCP 客户端）';card2.appendChild(t2);
  const codeBox=document.createElement('div');codeBox.className='cwSetCodeBox';codeBox.textContent='正在读取配置…';card2.appendChild(codeBox);

  const row=document.createElement('div');row.className='cwSetBtnRow';
  const bCopy=document.createElement('button');bCopy.type='button';bCopy.className='cwSetBtn main';bCopy.textContent='复制配置';
  bCopy.onclick=()=>{
   const txt=codeBox.textContent;
   let copied=false;
   if(navigator.clipboard){try{navigator.clipboard.writeText(txt)}catch(_){}}
   try{const r=document.createRange();r.selectNodeContents(codeBox);const s=getSelection();s.removeAllRanges();s.addRange(r);document.execCommand('copy');s.removeAllRanges();copied=true}catch(_){}
   bCopy.textContent='已复制 ✓';setTimeout(()=>{bCopy.textContent='复制配置'},1800);
   try{note('MCP 配置已复制到剪贴板')}catch(_){}
  };
  const bSave=document.createElement('button');bSave.type='button';bSave.className='cwSetBtn';bSave.textContent='保存配置文件到本地';
  bSave.onclick=()=>{try{nativeHost.writeFile('courseware-mcp-config.json','export',codeBox.textContent,'').then(r=>{if(r&&r.ok)note('已保存配置文件')})}catch(_){}};
  row.append(bCopy,bSave);card2.appendChild(row);

  // Script path + open folder button
  const tPath=document.createElement('div');tPath.className='cwSetCardTitle';tPath.style.marginTop='16px';tPath.textContent='MCP 服务脚本位置';card2.appendChild(tPath);
  const pLine=document.createElement('div');pLine.className='cwPathLine';pLine.textContent='';card2.appendChild(pLine);
  const row2=document.createElement('div');row2.className='cwSetBtnRow';
  const bReveal=document.createElement('button');bReveal.type='button';bReveal.className='cwSetBtn';bReveal.textContent=(window.__cwPlatform==='macos')?'在访达中显示':'打开文件所在文件夹';
  bReveal.onclick=async ()=>{const p=pLine.textContent.trim();if(p)await hostReq('revealInExplorerReq',{path:p},5000)};
  row2.appendChild(bReveal);card2.appendChild(row2);
  bodyEl.appendChild(card2);

  loadInfoInto(card1,codeBox,pLine);
 }

 async function loadInfoInto(card1,codeBox,pLine){
  const info=await hostReq('getAppSettingsInfo',{},10000);
  if(info&&info.ok){cachedInfo=info}
  const d=cachedInfo;
  if(!d||!d.ok)return;
  if(codeBox)codeBox.textContent=d.configJson||'';
  if(pLine)pLine.textContent=d.serverPath||'';
  const pill=card1.querySelector('.cwSetPill');
  if(pill){
   if(d.bridgeRunning){pill.className='cwSetPill on';pill.textContent='MCP 桥接运行中 · 端口 '+(d.bridgePort||'')}
   else{pill.className='cwSetPill off';pill.textContent='MCP 桥接未启动'}
  }

  // Populate detected clients
  let listWrap=card1.querySelector('.cwSetClientList');
  if(!listWrap){listWrap=document.createElement('div');listWrap.className='cwSetClientList';const old=listWrap.parentNode;card1.insertBefore(listWrap,card1.children[1])}
  const placeholder=card1.querySelector('.cwSetHintLine');
  if(placeholder&&placeholder.textContent.includes('正在检测'))placeholder.remove();

  listWrap.replaceChildren();
  const clients=Array.isArray(d.clients)?d.clients:[];
  if(!clients.length){
   const hint=document.createElement('div');hint.className='cwSetHintLine';
   hint.textContent='未自动识别到本机客户端目录（支持 WorkBuddy、ZCode、Cursor、Claude Code、Claude Desktop、Codex、CodeBuddy、Gemini 等）。可直接在下方复制 JSON 配置粘贴到你的智能体配置文件中。';
   listWrap.appendChild(hint);
   return;
  }
  clients.forEach(c=>{
   const row=document.createElement('div');row.className='cwSetClientRow';
   const left=document.createElement('div');
   const name=document.createElement('div');name.className='cwSetClientName';
   name.textContent=c.name+(c.configured?(c.needsTrust?'  · 待确认信任':(c.configuredEnabled===false?'  · 已写入（未启用）':'  ✓ 已接入')):'');
   if(c.configured&&!c.needsTrust&&c.configuredEnabled!==false)name.style.color='#0a7a5c';
   const pathEl=document.createElement('div');pathEl.className='cwSetClientPath';pathEl.textContent=c.configPath||'';
   left.append(name,pathEl);
   if(c.note){
    const noteEl=document.createElement('div');noteEl.className='cwSetClientNote';noteEl.textContent=c.note;left.appendChild(noteEl);
   }
   const isReady=!!(c.configured&&!c.needsTrust&&c.configuredEnabled!==false);
   const btn=document.createElement('button');btn.type='button';btn.className='cwSetBtn'+(isReady?'':' main');
   btn.textContent=isReady?'重新写入':'一键接入';
   btn.onclick=async ()=>{
    btn.disabled=true;btn.textContent='正在写入…';
    const r=await hostReq('applyMcpToClientReq',{clientId:c.id},15000);
    btn.disabled=false;
    const msgLine=card1.querySelector('.cwSetOkLine');
    if(r&&r.ok){
     btn.textContent='已接入 ✓';btn.classList.remove('main');name.textContent=c.name+'  ✓ 已接入';name.style.color='#0a7a5c';
     if(msgLine){msgLine.style.display='block';msgLine.style.color='#0a7a5c';msgLine.textContent='已成功写入 '+r.name+'：'+r.path+'（原有配置已自动备份保留）。'+(r.hint||'')}
     try{note('已接入 '+r.name)}catch(_){}
     try{btn.scrollIntoView({block:'nearest',behavior:'smooth'})}catch(_){}
    }else{
     btn.textContent='重新尝试';
     if(msgLine){msgLine.style.display='block';msgLine.style.color='#b34035';msgLine.textContent='写入失败：'+((r&&r.error)||'请使用下方手动复制配置');setTimeout(()=>{msgLine.style.color='#0a7a5c'},50)}
     try{msgLine.scrollIntoView({block:'nearest',behavior:'smooth'})}catch(_){}
    }
   };
   row.append(left,btn);
   listWrap.appendChild(row);
  });
 }

 function renderMotionSection(bodyEl){
  sectionHeader(bodyEl,'动效与预览','控制软件界面的过渡动效、画布动画播放和预览时的脚本互动。');
  const prefs=loadPrefs();
  const card=document.createElement('div');card.className='cwSetCard';

  function toggleRow(title,desc,isOn,onToggle){
   const row=document.createElement('div');row.className='cwSetToggleRow';
   const info=document.createElement('div');info.className='cwSetToggleInfo';
   const strong=document.createElement('strong');strong.textContent=title;
   const span=document.createElement('span');span.textContent=desc;
   info.append(strong,span);
   const sw=document.createElement('button');sw.type='button';sw.className='cwSwitch'+(isOn?' on':'');sw.setAttribute('role','switch');sw.setAttribute('aria-checked',String(!!isOn));
   sw.onclick=()=>{const next=!sw.classList.contains('on');sw.classList.toggle('on',next);sw.setAttribute('aria-checked',String(next));onToggle(next)};
   row.append(info,sw);card.appendChild(row);
  }

  toggleRow('界面过渡动效','开启后弹窗、切换标签和按钮拥有平滑细腻的过渡动画；关闭则全部立即切换（不影响功能）。',prefs.motionEnabled,next=>{
   prefs.motionEnabled=next;savePrefs(prefs);applyMotionPref();
  });

  // Canvas animation toggle: reads live #btnAnimToggle state so both places always match
  const animPaused=(typeof document.getElementById('btnAnimToggle')!=='undefined'&&document.getElementById('btnAnimToggle'))?document.getElementById('btnAnimToggle').classList.contains('paused'):false;
  toggleRow('画布内页面 / SVG 动画播放','关闭后编辑画布中的循环动画暂停（减少闪烁与卡顿），不影响导出的成品文件。',!animPaused,next=>{
   try{const b=document.getElementById('btnAnimToggle');if(b)b.click()}catch(_){}
  });

  toggleRow('预览时运行脚本与互动','开启后点「预览」或 MCP 打开预览时执行页面脚本、Canvas 特效与外部库；关闭则看纯静态页面。',prefs.previewScripts,next=>{
   prefs.previewScripts=next;savePrefs(prefs);
  });

  bodyEl.appendChild(card);
 }

 function renderSaveSection(bodyEl){
  const isMac=window.__cwPlatform==='macos';
  sectionHeader(bodyEl,'存储与备份',isMac
   ?'自主选择软件存放自动备份和缓存的目录。默认遵循 Apple 规范存放在 ~/Library/Application Support/CourseWeaver/Data，也可切换到外接磁盘或关闭本地备份。'
   :'自主选择软件存放自动备份和缓存的目录。未设置存储目录时，软件不会往 C 盘写入自动备份、缓存或最近记录。');
  // Card 0: Data storage directory
  const card0=document.createElement('div');card0.className='cwSetCard';
  const ch=document.createElement('div');ch.className='cwSetCardHead';
  const t0=document.createElement('div');t0.className='cwSetCardTitle';t0.textContent='数据存储位置';ch.appendChild(t0);
  const pill=document.createElement('span');pill.className='cwSetPill';ch.appendChild(pill);card0.appendChild(ch);
  const pCur=document.createElement('div');pCur.className='cwPathLine';pCur.textContent='正在读取…';card0.appendChild(pCur);
  const hint=document.createElement('div');hint.className='cwSetHintLine';card0.appendChild(hint);
  const r0=document.createElement('div');r0.className='cwSetBtnRow';
  const bPick=document.createElement('button');bPick.type='button';bPick.className='cwSetBtn main';bPick.textContent='选择存储目录…';
  const bDisable=document.createElement('button');bDisable.type='button';bDisable.className='cwSetBtn';bDisable.textContent='暂不保存缓存';
  r0.append(bPick,bDisable);card0.appendChild(r0);

  async function refreshDirUi(){
   const st=await hostReq('getDataDirStatusReq',{},5000);
   const dir=st&&st.dir?st.dir:'';
   if(st&&st.enabled&&dir){
    pill.className='cwSetPill on';pill.textContent='已启用本地存储';
    pCur.textContent=dir;
    hint.textContent=isMac
     ?'自动备份草稿、图片缓存和最近打开列表保存在此目录内（标准 macOS Application Support 目录或您自定义的文件夹）。'
     :'自动备份草稿、图片缓存和最近打开列表保存在此目录内（不会写入 C 盘）。浏览器内核临时运行文件存放在系统临时目录并在退出后自动清理。';
   }else{
    pill.className='cwSetPill off';pill.textContent=isMac?'未启用本地存储':'未启用本地存储（保护 C 盘）';
    pCur.textContent='暂不写入本地备份/缓存/最近记录';
    hint.textContent=isMac
     ?'当前不会保存自动备份或最近记录到硬盘；您手动点击「保存 / ⌘S」导出的 HTML 文件仍会正常保存到您选择的位置。'
     :'当前不会保存自动备份或最近记录到硬盘；您手动点击「保存 / Ctrl+S」导出的 HTML 文件仍会正常保存到您选择的位置。';
   }
  }
  bPick.onclick=async ()=>{
   bPick.disabled=true;bPick.textContent='请选择…';
   const r=await hostReq('pickDataDirReq',{},120000);
   bPick.disabled=false;bPick.textContent='选择存储目录…';
   if(r&&r.ok){try{note('数据存储目录已设置为：'+r.dir)}catch(_){}refreshDirUi()}
  };
  bDisable.onclick=async ()=>{
   await hostReq('disableDataDirReq',{},8000);
   try{note('已关闭本地自动备份与缓存写入')}catch(_){}
   refreshDirUi();
  };
  refreshDirUi();
  bodyEl.appendChild(card0);

  const card1=document.createElement('div');card1.className='cwSetCard';
  const t1=document.createElement('div');t1.className='cwSetCardTitle';t1.textContent='文件保存规则';card1.appendChild(t1);
  const steps=document.createElement('div');steps.className='uiSteps';
  const kMod=isMac?'⌘':'Ctrl+';
  [['保存 ('+kMod+'S)','首次保存请你选位置；之后按 '+kMod+'S 直接存回原位置。'],
   ['另存为 ('+(isMac?'⌘⇧S':'Ctrl+Shift+S')+')','把当前内容存成一份新文件，不影响原文件。'],
   ['导出的脚本','默认保留脚本、CSS 动画与互动效果，浏览器单独打开也能运行。']].forEach(([t,d])=>{
   const s=document.createElement('div');s.className='uiStep';
   const st=document.createElement('div');st.style.flex='1';
   const a=document.createElement('div');a.className='uiStepT';a.textContent=t;
   const b=document.createElement('div');b.className='uiStepD';b.textContent=d;
   st.append(a,b);s.appendChild(st);steps.appendChild(s);
  });
  card1.appendChild(steps);bodyEl.appendChild(card1);
 }

 function openSettings(section){
  injectSettingsStyles();
  activeSection=section||'mcp';
  const dlg=$('dialog');if(!dlg)return;
  // If exit dialog is open, don't stack over it
  if($('cwExitOverlay'))return;
  try{if(typeof closePageMenu==='function')closePageMenu()}catch(_){}
  $('heading').textContent='设置';
  $('warning').textContent='';
  dlg.className='wide cwSettingsDlg';
  const box=$('content');box.replaceChildren();

  const wrap=document.createElement('div');wrap.className='cwSetWrap';
  const nav=document.createElement('div');nav.className='cwSetNav';
  const bodyEl=document.createElement('div');bodyEl.className='cwSetBody';

  const items=[
   {id:'mcp',label:'智能体与 MCP'},
   {id:'motion',label:'动效与预览'},
   {id:'save',label:'存储与备份'},
  ];
  function renderNav(){
   nav.replaceChildren();
   items.forEach(it=>{
    const b=document.createElement('button');b.type='button';b.className='cwSetNavBtn'+(activeSection===it.id?' active':'');
    const sp=document.createElement('span');sp.textContent=it.label;b.appendChild(sp);
    if(it.id==='mcp'){const dot=document.createElement('span');dot.className='cwSetDot'+(cachedInfo&&!cachedInfo.bridgeRunning?' off':'');b.appendChild(dot)}
    b.onclick=()=>{activeSection=it.id;renderNav();renderBody(bodyEl)};
    nav.appendChild(b);
   });
  }
  renderNav();renderBody(bodyEl);
  wrap.append(nav,bodyEl);
  box.appendChild(wrap);

  $('actions').replaceChildren();
  const doneBtn=document.createElement('button');doneBtn.type='button';doneBtn.textContent='完成';doneBtn.className='main';
  doneBtn.onclick=()=>{try{dlg.close('ok')}catch(_){dlg.removeAttribute('open')}};
  $('actions').appendChild(doneBtn);

  if(!dlg.open)dlg.showModal();
 }

 // Override legacy guide dialog to open Settings -> MCP section (single source of truth)
 window.openMcpGuideDialog=openSettings;
 try{window.__openSettings=openSettings}catch(_){}
 // Rebind right-panel "怎么接入？" button dynamically via MutationObserver + interval fallback so existing buttons point here too
 function rebindGuideButtons(){
  document.querySelectorAll('button').forEach(b=>{
   if(b.textContent&&(b.textContent.trim()==='怎么接入？'||b.textContent.trim()==='MCP 配置')&&b.dataset.cwSetBound!=='1'){
    b.dataset.cwSetBound='1';
    b.onclick=e=>{e.stopPropagation();openSettings('mcp')};
   }
  });
 }

 // Boot & mount button in header (works on home screen too)
 mountSettingsButton();
 rebindGuideButtons();
 setInterval(()=>{mountSettingsButton();rebindGuideButtons()},1500);
 window.__settingsApi={open:openSettings,mount:mountSettingsButton,isOpen:()=>{const d=$('dialog');return !!(d&&d.open&&d.classList.contains('cwSettingsDlg'))},section:()=>activeSection};
// ===================== First-Run Data Storage Dialog (unified HTML card style) =====================
async function showFirstRunDataDirDialog(){
 if(document.getElementById('cwFirstRunDataDlg'))return;
 const drvRes=await hostReq('getAvailableDrivesReq',{},4000);
 const drives=(drvRes&&Array.isArray(drvRes.drives))?drvRes.drives.filter(d=>d&&!/^C:/i.test(d)):[];
 const stRes=await hostReq('getDataDirStatusReq',{},3000);
 if(stRes&&stRes.asked)return; // already chosen before

 const st=document.createElement('style');st.id='__cwFirstRunDlgCss';
 st.textContent=[
  'dialog.cwFirstRunDlg{position:fixed!important;inset:0!important;margin:auto!important;z-index:99990!important;box-sizing:border-box;width:min(520px,calc(100vw - 32px))!important;max-height:88vh!important;padding:0!important;border:1px solid #dce8e2!important;border-radius:16px!important;background:#fff;color:#153c33;box-shadow:0 24px 64px rgba(9,45,37,.22)!important;overflow-x:hidden!important;overflow-y:auto!important}',
  '.cwFrHead{padding:24px 26px 0;display:flex;align-items:center;gap:12px}',
  '.cwFrIco{width:40px;height:40px;border-radius:12px;background:#e7f6f0;color:#096859;display:grid;place-items:center;flex:none}',
  '.cwFrTitle{font-size:18px;font-weight:700;color:#123a30;margin:0;line-height:1.35}',
  '.cwFrBody{padding:12px 26px 0}',
  '.cwFrDesc{font-size:13px;color:#53766b;line-height:1.65;margin:0}',
  '.cwFrDrivesLabel{font-size:12.5px;font-weight:600;color:#2d5b4d;margin:16px 0 8px}',
  '.cwFrGrid{display:flex;gap:9px;flex-wrap:wrap}',
  '.cwFrDriveBtn{flex:1;min-width:120px;padding:11px 12px;border-radius:10px;border:1.5px solid #cfe5da;background:#f6fbf9;text-align:left;cursor:pointer;transition:border-color .15s,background .15s}',
  '.cwFrDriveBtn:hover,.cwFrDriveBtn.sel{border-color:#0b8a72;background:#eaf7f1}',
  '.cwFrDriveBtn strong{display:block;font-size:14px;color:#0c4f40}',
  '.cwFrDriveBtn span{display:block;font-size:11px;color:#6a8b80;margin-top:2px}',
  '.cwFrCustomRow{display:flex;gap:8px;margin-top:12px;align-items:center}',
  '.cwFrInput{flex:1;height:36px;padding:0 11px;border:1px solid #d3e3da;border-radius:8px;font:13px "Microsoft YaHei",sans-serif;color:#163d33;box-sizing:border-box;background:#fff}',
  '.cwFrInput:focus{outline:2px solid rgba(11,138,114,.22);border-color:#0b8a72}',
  '.cwFrWarn{font-size:12px;color:#b34035;margin-top:10px;display:none;background:#fff4f2;border-radius:6px;padding:7px 10px}',
  '.cwFrFoot{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:20px 26px 22px}',
  '.cwFrSkip{height:36px;padding:0 12px;border:0;background:transparent;color:#6b877d;font-size:12.5px;cursor:pointer;border-radius:7px}',
  '.cwFrSkip:hover{background:#f2f7f4;color:#3f6457}',
  '.cwFrGroup{display:flex;gap:9px}',
  '.cwFrBtn{height:36px;padding:0 16px;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;border:1px solid #d5e4dc;background:#fff;color:#2a5145}',
  '.cwFrBtn.primary{background:#096859;border-color:#096859;color:#fff;padding:0 20px}',
  '.cwFrBtn.primary:hover{background:#075548}'
 ].join('\n');
 document.head.appendChild(st);

 const dlg=document.createElement('dialog');
 dlg.id='cwFirstRunDataDlg';dlg.className='cwFirstRunDlg';
 let selectedDir=drives.length?(drives[0]+'CoursewareData'):'';
 dlg.innerHTML=[
  '<div class="cwFrHead">',
   '<div class="cwFrIco"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></svg></div>',
   '<h2 class="cwFrTitle">选择数据存储位置</h2>',
  '</div>',
  '<div class="cwFrBody">',
   '<p class="cwFrDesc">为保护您的 <b>C 盘</b> 空间，软件的自动备份草稿、图片缓存、最近记录等辅助文件需要存放在您指定的位置（不保存课件文件本身——课件仍由您按 Ctrl+S 自行决定存在哪里）。</p>',
   '<div class="cwFrDrivesLabel">推荐存放在非系统盘（点击一键选择）：</div>',
   '<div class="cwFrGrid" id="cwFrDriveGrid"></div>',
   '<div class="cwFrCustomRow">',
    '<input type="text" class="cwFrInput" id="cwFrCustomInput" placeholder="或输入自定义目录，如 D:\\MyData\\Workbench" />',
    '<button type="button" class="cwFrBtn" id="cwFrBrowseBtn">浏览…</button>',
   '</div>',
   '<div class="cwFrWarn" id="cwFrWarn"></div>',
  '</div>',
  '<div class="cwFrFoot">',
   '<button type="button" class="cwFrSkip" id="cwFrSkipBtn">暂不设置（不保留自动备份）</button>',
   '<div class="cwFrGroup">',
    '<button type="button" class="cwFrBtn primary" id="cwFrConfirmBtn">确认使用此目录</button>',
   '</div>',
  '</div>'
 ].join('');

 const grid=dlg.querySelector('#cwFrDriveGrid');
 const customInput=dlg.querySelector('#cwFrCustomInput');
 customInput.value=selectedDir;
 const setSel=(dir)=>{
  customInput.value=dir;
  grid.querySelectorAll('.cwFrDriveBtn').forEach(b=>b.classList.toggle('sel',b.dataset.dir===dir));
 };
 drives.forEach(d=>{
  const b=document.createElement('button');b.type='button';b.className='cwFrDriveBtn'+(d===drives[0]?' sel':'');b.dataset.dir=d+'CoursewareData';
  b.innerHTML='<strong>'+d.split(':')[0]+' 盘</strong><span>'+d+'CoursewareData</span>';
  b.onclick=()=>setSel(d+'CoursewareData');
  grid.appendChild(b);
 });
 if(!drives.length){
  const info=document.createElement('div');info.style.cssText='font-size:12px;color:#6a8b80';info.textContent='可点击下方「浏览…」选择任意非 C 盘文件夹';grid.appendChild(info);
 }

 dlg.querySelector('#cwFrBrowseBtn').onclick=async ()=>{
  const r=await hostReq('pickDataDirReq',{directPath:''},120000);
  if(r&&r.ok&&r.dir){setSel(r.dir);try{dlg.close();dlg.remove()}catch(_){}try{note('数据存储目录已设置为：'+r.dir)}catch(_){}}
 };
 customInput.oninput=()=>{
  const v=customInput.value.trim();
  grid.querySelectorAll('.cwFrDriveBtn').forEach(b=>b.classList.toggle('sel',b.dataset.dir===v));
 };
 dlg.querySelector('#cwFrSkipBtn').onclick=async ()=>{
  await hostReq('disableDataDirReq',{},5000);
  try{dlg.close();dlg.remove()}catch(_){}
  try{note('已选择暂不设置：不保存自动备份与最近打开记录')}catch(_){}
 };
 dlg.querySelector('#cwFrConfirmBtn').onclick=async ()=>{
  const v=customInput.value.trim();
  const warn=dlg.querySelector('#cwFrWarn');
  if(!v){warn.style.display='block';warn.textContent='请先选择一个目录，或点击左下角「暂不设置」。';return}
  if(/^C:/i.test(v)){
   // Politely warn & require explicit confirmation for C: drive via inline confirm state
   const btn=dlg.querySelector('#cwFrConfirmBtn');
   if(btn.dataset.cConfirm!=='1'){
    warn.style.display='block';warn.textContent='您输入的是 C 盘目录，长期缓存可能占用系统盘空间。确定要用 C 盘请再点一次「确认」，或改选 D/E 盘。';
    btn.dataset.cConfirm='1';btn.textContent='确认使用此 C 盘目录';
    return;
   }
  }
  btnLoading(true);
  const r=await hostReq('pickDataDirReq',{directPath:v},15000);
  btnLoading(false);
  if(r&&r.ok){
   try{dlg.close();dlg.remove()}catch(_){}
   try{note('数据存储位置已设置为：'+r.dir)}catch(_){}
  }else{
   warn.style.display='block';warn.textContent='无法使用该目录：'+((r&&r.error)||'目录不可用或被取消');
  }
  function btnLoading(on){const btn=dlg.querySelector('#cwFrConfirmBtn');btn.disabled=on;btn.textContent=on?'正在设置…':'确认使用此目录'}
 };

 document.body.appendChild(dlg);
 // NON-MODAL show(): no backdrop, does NOT block clicks on canvas outside the card!
 dlg.show();
 // Auto-close gracefully if user opens/edits a document, clicks outside the card, or presses Esc
 const autoDismiss=(e)=>{
  if(!dlg.isConnected){document.removeEventListener('pointerdown',autoDismiss,true);return}
  if(e&&dlg.contains(e.target))return; // clicks inside card keep it open
  try{dlg.close()}catch(_){}
  try{dlg.remove()}catch(_){}
  document.removeEventListener('pointerdown',autoDismiss,true);
  document.removeEventListener('keydown',onEsc,true);
 };
 const onEsc=(ev)=>{if(ev.key==='Escape'){try{dlg.close()}catch(_){};try{dlg.remove()}catch(_){};document.removeEventListener('pointerdown',autoDismiss,true);document.removeEventListener('keydown',onEsc,true)}};
 setTimeout(()=>{document.addEventListener('pointerdown',autoDismiss,true)},120);
 document.addEventListener('keydown',onEsc,true);
 // Also auto-dismiss if a model becomes loaded (user opened/created a document via any path)
 const mo=new MutationObserver(()=>{
  if(typeof model!=='undefined'&&model){
   try{mo.disconnect()}catch(_){}
   try{dlg.close()}catch(_){};try{dlg.remove()}catch(_){}
   document.removeEventListener('pointerdown',autoDismiss,true);
   document.removeEventListener('keydown',onEsc,true);
  }
 });
 mo.observe(document.body,{attributes:true,attributeFilter:['class']});
}

window.__showFirstRunDataDirDialog=showFirstRunDataDirDialog;
// Non-interrupting first-run prompt: only show modal when user is idle on the home screen with no dialogs open.
// If user already opened/created a document or is interacting, NEVER pop a modal over their work — show a light toast instead.
let __firstRunPromptShown=false;
function userIsBusy(){
 try{
  if(document.querySelector('dialog[open]'))return true;
  if(typeof model!=='undefined'&&model)return true; // document already open -> don't interrupt
  if(document.body.classList.contains('home')===false)return true;
 }catch(_){}
 return false;
}
async function tryFirstRunDataPrompt(){
 if(__firstRunPromptShown)return;
 try{
  const st=await hostReq('getDataDirStatusReq',{},3000);
  if(!st||st.asked){__firstRunPromptShown=true;return}
  if(userIsBusy()){
   // Do NOT mark asked; user can set it anytime in Settings -> 存储与备份.
   // Only show a gentle non-blocking toast once per session after startup (and not repeatedly over other toasts).
   __firstRunPromptShown=true;
   if(!document.getElementById('cwDataHintPill')){
    const pill=document.createElement('div');pill.id='cwDataHintPill';
    pill.style.cssText='position:fixed;right:18px;bottom:58px;z-index:500;background:#fff;border:1px solid #cfe5da;color:#2c5c4d;border-radius:10px;padding:8px 12px;font-size:12px;box-shadow:0 6px 20px rgba(12,45,38,.10);display:flex;align-items:center;gap:10px;cursor:pointer';
    pill.innerHTML='<span>未设置数据目录（当前不往硬盘写备份）</span><b style="color:#0a7a5c">去设置</b><span style="color:#9ab2a9;margin-left:2px">×</span>';
    pill.title='点击设置自动备份存储目录（也可暂不设置）';
    pill.onclick=e=>{
     if(e.target.tagName==='SPAN'&&e.target.textContent==='×'){pill.remove();return}
     pill.remove();openSettings('save');
    };
    document.body.appendChild(pill);
    setTimeout(()=>{try{pill.remove()}catch(_){}},7000);
   }
   return;
  }
  __firstRunPromptShown=true;
  await showFirstRunDataDirDialog();
 }catch(_){}
}
setTimeout(tryFirstRunDataPrompt,2600);
})();
