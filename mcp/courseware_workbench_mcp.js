#!/usr/bin/env node
/**
 * 课件工作台 MCP Server v2 (stdio transport, zero external npm dependencies)
 *
 * Bridges MCP stdio clients to the running "courseweaver.exe" desktop app via 127.0.0.1 HTTP bridge.
 * Also embeds a headless Chromium engine (Edge / Chrome via CDP over Node built-in WebSocket) for:
 *   - live_render_screenshot: render current whole HTML (or supplied html) with REAL JavaScript & CSS animations running,
 *     optionally execute JS snippets, capture console errors, and return native MCP image content blocks.
 *
 * Port discovery:
 *   1) CW_BRIDGE_PORT env override (and optional 2nd arg CW_ALLOW_MULTI_INSTANCE not needed here)
 *   2) %LOCALAPPDATA%\CoursewareWorkbench\bridge_port.txt
 *   3) fallback range 17863..17868 + live-probed active bridges
 */
'use strict';

const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const { spawn } = require('child_process');

// ---------------- Tool definitions ----------------
const TOOLS = [
  {
    name: 'list_windows',
    description: '【多窗口/多标签管理】列出当前所有正在打开的课件工作台目标（每个独立窗口、同一窗口里的每个标签页都会单独列出，包含窗口编号 winNum、标签序号 tabIndex、tabLabel、windowId、打开的文件名/标题、页数、当前页、未保存状态、MCP 端口）。当用户开了多个标签或窗口、或你想确认要改哪一份课件时，先调用本工具查看。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'set_target_window',
    description: '【指定目标窗口/标签】绑定接下来所有操作要修改的那个具体目标（精确到标签页）。参数可传 windowId（即 tabId，来自 list_windows）或 port（该标签的 MCP 端口号）。一旦绑定，后续所有读写操作只会发往这一个标签——哪怕它在后台标签里被切走也不会改到同窗口的其他标签；若该标签被关闭，会报错停下而绝不会改到其他标签上。同时打开多个标签/窗口且未绑定时必须先绑定再执行其他工具。',
    inputSchema: {
      type: 'object',
      properties: {
        windowId: { type: 'string', description: '目标窗口唯一 ID（来自 list_windows）' },
        port: { type: 'number', description: '可选，目标窗口的桥接端口号' },
      },
    },
  },
  {
    name: 'activate_target_window',
    description: '把当前绑定的目标窗口（或指定的 windowId 窗口）置顶显示到屏幕最前面，方便用户亲眼确认智能体正在修改哪个窗口。无参数时默认置顶当前绑定的目标窗口。',
    inputSchema: { type: 'object', properties: { windowId: { type: 'string' } }, additionalProperties: true },
  },

  {
    name: 'get_workbench_status',
    description: '获取课件工作台当前状态：文件名、总页数、当前页、是否有未保存修改、MCP 端口与支持的搭建/特效/截图能力清单。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'list_pages',
    description: '列出所有页面的序号、标题、pageId(data-wb-uid)、批注意图、未完成批注、定点批注 markupNotes。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'get_page_html',
    description: '读取指定页的完整 HTML（含内部 script/style），同时让工作台跳到该页。',
    inputSchema: {
      type: 'object',
      properties: {
        pageIndex: { type: 'number', description: '页码，从 1 开始' },
        pageId: { type: 'string', description: '可选，data-wb-uid（优先于 pageIndex）' },
      },
    },
  },
  {
    name: 'update_page_html',
    description: '替换指定页整段 HTML（保留 data-wb-uid）。支持内嵌 <style> 动画和 <script> 脚本（脚本在「运行预览」与导出文件中生效；页面内局部修改也可用 edit_page 工具）。',
    inputSchema: {
      type: 'object',
      properties: {
        pageIndex: { type: 'number' }, pageId: { type: 'string' },
        html: { type: 'string', description: '该页根元素的完整 HTML 字符串' },
      },
      required: ['html'],
    },
  },
  {
    name: 'insert_page',
    description: '在指定位置后插入新页面（支持带 CSS 动画、Canvas/JS 特效、外链图片的完整 HTML 片段）。',
    inputSchema: {
      type: 'object',
      properties: {
        afterPageIndex: { type: 'number', description: '插入到哪一页后面（0 表示插到最前；不传则插到最后）' },
        html: { type: 'string', description: '新页面的完整 HTML 片段，如 <section class="slide">...</section>' },
        title: { type: 'string' }, intent: { type: 'string' }, note: { type: 'string' },
      },
    },
  },
  {
    name: 'edit_page',
    description: '【精细页面搭建】不整页覆盖，只按 CSS 选择器增删改页面内部元素。actions 数组内每项支持：\n- setHtml: {action:"setHtml", selector, html} 替换选中元素内部 HTML\n- replaceHtml: {action:"replaceHtml", selector, html} 整体替换选中元素\n- insertHtml: {action:"insertHtml", selector, html, position:"beforebegin"|"afterbegin"|"beforeend"|"afterend"} 插入 HTML\n- setText: {action:"setText", selector, text}\n- setAttr: {action:"setAttr", selector, attr, value}\n- removeAttr: {action:"removeAttr", selector, attr}\n- setStyle: {action:"setStyle", selector, styles:{background:"#111",color:"#fff",...}}\n- appendStyleTag: {action:"appendStyleTag", css} 追加页内 <style>（支持 @keyframes 等特效）\n- appendScript: {action:"appendScript", code} 追加可执行 <script>（在运行预览/导出时执行）\n- addClass / removeClass: {action:"addClass"|"removeClass", selector, className}\n- remove: {action:"remove", selector}\n每项支持 all:true 应用到所有匹配元素。',
    inputSchema: {
      type: 'object',
      properties: {
        pageIndex: { type: 'number', description: '目标页码（1 起），默认当前页' },
        pageId: { type: 'string' },
        selector: { type: 'string', description: '可选，指定页内上下文根选择器' },
        actions: { type: 'array', items: { type: 'object' }, description: '按顺序执行的编辑动作数组' },
        switchTo: { type: 'boolean', description: '完成后是否跳到此页（默认 true）' },
      },
      required: ['actions'],
    },
  },
  {
    name: 'manage_styles',
    description: '【全局/页面样式管理】向 <head> 添加、替换或删除自定义 CSS（自动使用专用 <style id="..."> 容器管理，可重复更新不堆积），支持导入 Google Fonts 字体链接、定义全局 @keyframes 动画、主题变量。action: "upsert" | "remove" | "list"，styleId 默认 "mcp-custom"。',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['upsert', 'remove', 'list'] },
        styleId: { type: 'string', description: '样式块 ID，默认 mcp-custom' },
        css: { type: 'string', description: '要写入的 CSS 内容（action=upsert 时必填）' },
        fontsHref: { type: 'string', description: '可选：外部字体/样式表 URL（如 Google Fonts CDN），写入 <link rel="stylesheet"> 供导出/预览加载' },
        fontsId: { type: 'string', description: '可选：字体 link 的管理 ID（与 styleId 配合）' },
      },
    },
  },
  {
    name: 'manage_page',
    description: '【页面结构管理】action 支持：\n- "duplicate" 克隆某页（afterPageIndex 插入位置）\n- "delete" 删除某页\n- "move" 把 fromPage 移到 toPage\n- "reorder" 按 order 数组（原页码数组）整体重排\n- "replaceDocument" 用完整 HTML 替换整份课件（可传完整 <!doctype html>...，自动提取 <head> 样式、<script>、背景与分页，可一步搭建全套带动效课件）',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['duplicate', 'delete', 'move', 'reorder', 'replaceDocument'] },
        pageIndex: { type: 'number' }, pageId: { type: 'string' },
        afterPageIndex: { type: 'number' }, fromPage: { type: 'number' }, toPage: { type: 'number' },
        order: { type: 'array', items: { type: 'number' } },
        html: { type: 'string', description: 'replaceDocument 时的完整 HTML 文档' },
        name: { type: 'string', description: 'replaceDocument 时可选的文件名' },
      },
      required: ['action'],
    },
  },
  {
    name: 'batch',
    description: '【原子批量操作】一次调用执行多个工具动作（嵌套调用上述任意编辑工具，如 edit_page / update_page_html / insert_page / manage_styles），全部成功才合并为一次撤销记录（用户一次 Ctrl+Z 即可全部回退）；若任意一步失败，自动回滚到 batch 前的完整状态，不产生半成品修改。steps: [{tool, args}, ...]，最多 40 步。',
    inputSchema: {
      type: 'object',
      properties: {
        steps: { type: 'array', items: { type: 'object' }, description: '步骤数组，每项 {tool:"...", args:{...}}' },
        stopOnError: { type: 'boolean', description: 'true（默认）=任一步失败立即停止并回滚未落盘的文档修改（外部副作用如已写盘文件不回滚）；false=跳过失败步骤继续执行剩余步骤，结果合并为一次撤销' },
        label: { type: 'string', description: '撤销记录说明文字' },
      },
      required: ['steps'],
    },
  },
  {
    name: 'inline_local_images',
    description: '把页面中引用的本地图片（相对路径或本地文件路径，如 ./img/a.png 或 C:\\xxx.png）自动解析并转为内嵌 data URI，使导出的 HTML 发给别人或移动到其他文件夹后图片依然完整显示。插入大量本地图片后建议调用一次。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'open_new_workbench_window',
    description: '新开一个工作标签或独立窗口。默认新开独立窗口（不影响当前窗口）；传 asTab:true 则在当前窗口里新增一个标签页。支持传 filePath 打开磁盘 HTML 文件，或 html 直接载入 HTML 代码。',
    inputSchema: { type: 'object', properties: { filePath: { type: 'string', description: '可选：要打开的本地 .html 文件完整路径' }, asTab: { type: 'boolean', description: 'true=在当前窗口新建标签页；false（默认）=打开独立新窗口' }, html: { type: 'string', description: '可选：直接载入的 HTML 源码字符串' } }, additionalProperties: false },
  },
  {
    name: 'open_preview',
    description: '在作者工作台中打开「运行预览」窗口（启用 JavaScript、CSS 动画与外部 CDN/图片资源），方便用户现场观看特效；支持 pageIndex 跳转到指定页展示。',
    inputSchema: {
      type: 'object',
      properties: {
        pageIndex: { type: 'number', description: '打开预览后定位到哪一页（支持自动点击翻页或跳转）' },
        runScripts: { type: 'boolean', description: '是否启用脚本运行（默认 true）' },
      },
    },
  },
  {
    name: 'close_preview',
    description: '关闭作者界面上的预览窗口，返回编辑界面。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'capture_screenshot',
    description: '【截图返回图片】截取工作台画面并作为图片返回（可直接在智能体对话中查看）。mode: "live"（默认推荐，用独立无头浏览器真实运行 JS/CSS 动画渲染当前页，可执行脚本、等待动画延迟、支持任意宽高如 1920x1080 或手机视口 390x844，零窗口遮挡）| "canvas"（截取工作台当前编辑画布）| "window"（截取工作台整个窗口界面）。可传 pageIndex 跳页、selector 只截某个元素。',
    inputSchema: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['live', 'canvas', 'window'] },
        pageIndex: { type: 'number', description: '目标页码（live/canvas 模式可用）' },
        selector: { type: 'string', description: '可选 CSS 选择器，只截取匹配的第一个元素（live 模式支持）' },
        width: { type: 'number', description: 'live 模式视口宽度（默认 1600）' },
        height: { type: 'number', description: 'live 模式视口高度（默认 900）' },
        waitMs: { type: 'number', description: '截图前等待毫秒数（等动画/脚本执行，默认 600）' },
        evalJs: { type: 'string', description: '可选：截图前在页面中执行的 JS 代码（如触发特效、点击按钮）' },
        html: { type: 'string', description: '可选：不截当前课件，改截你传入的这段完整 HTML（试看草稿特效）' },
      },
    },
  },
  {
    name: 'eval_in_live',
    description: '【无头运行验证】在独立无头浏览器里用真实 JS 引擎运行当前课件（或指定 html），执行任意 JavaScript 表达式/函数（如读取动画 transform、检查元素数量、触发点击翻页），并返回控制台日志、JS 报错列表、页面 HTML 长度与执行结果。适合在截图前后验证特效脚本零报错运行。',
    inputSchema: {
      type: 'object',
      properties: {
        pageIndex: { type: 'number' },
        html: { type: 'string' },
        expression: { type: 'string', description: '要执行的 JS 表达式（可用 Promise）' },
        width: { type: 'number' }, height: { type: 'number' }, waitMs: { type: 'number' },
      },
      required: ['expression'],
    },
  },
  {
    name: 'save_workbench',
    description: '保存当前课件 HTML 到磁盘（返回真实保存结果 ok/path；未指定过保存路径时会弹系统另存对话框让作者选）。若传 saveAsPath 则直接保存到指定完整路径不弹窗（用于智能体自动落盘导出）。导出文件默认保留脚本。',
    inputSchema: {
      type: 'object',
      properties: {
        saveAsPath: { type: 'string', description: '可选：直接写盘的目标绝对路径（.html 结尾），不弹窗' },
      },
    },
  },
  {
    name: 'mark_notes_done',
    description: '把已处理完的批注标记为已完成。',
    inputSchema: { type: 'object', properties: { pageIndex: { type: 'number' }, pageIds: { type: 'array', items: { type: 'string' } } } },
  },
  {
    name: 'set_page_note',
    description: '给指定页添加一条批注或设置批注类型。',
    inputSchema: { type: 'object', properties: { pageIndex: { type: 'number' }, intent: { type: 'string' }, note: { type: 'string' } }, required: ['note'] },
  },
  {
    name: 'navigate_to_page',
    description: '让工作台跳到指定页。',
    inputSchema: { type: 'object', properties: { pageIndex: { type: 'number' } }, required: ['pageIndex'] },
  },
  {
    name: 'undo',
    description: '撤销上一次操作（Ctrl+Z）。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'get_whole_html',
    description: '获取当前完整课件的独立 HTML（含脚本与样式）。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'set_active_page',
    description: '把某页设为作者当前查看页（导航并滚动到可见位置）。',
    inputSchema: { type: 'object', properties: { pageIndex: { type: 'number' } }, required: ['pageIndex'] },
  },
];

// ---------------- Multi-window Safe Bridge Router ----------------
let boundTargetWindow = null; // { windowId, port, explicit }
let lastKnownWindowIds = null;

function httpGetJson(url, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
        catch (_) { resolve(null); }
      });
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
  });
}

function postJson(port, urlPath, payload, timeoutMs = 125000) {
  return new Promise((resolve) => {
    const data = Buffer.from(JSON.stringify(payload || {}), 'utf8');
    const req = http.request(
      { host: '127.0.0.1', port, path: urlPath, method: 'POST', timeout: timeoutMs,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': data.length } },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          try { resolve({ okHttp: true, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) }); }
          catch (e) { resolve({ okHttp: false, error: '非 JSON 响应: ' + e.message }); }
        });
      }
    );
    req.on('timeout', () => { req.destroy(); resolve({ okHttp: false, timeout: true, error: '请求超时' }); });
    req.on('error', (err) => resolve({ okHttp: false, error: err.message }));
    req.write(data);
    req.end();
  });
}

function getPortsDir() {
  // MCP script is deployed at <EXE_dir>\mcp\courseware_workbench_mcp.js -> window reg files at <EXE_dir>\mcp\ports\
  const beside = path.join(__dirname, 'ports');
  try { if (fs.existsSync(beside)) return beside; } catch (_) {}
  try { return path.join(process.cwd(), 'ports'); } catch (_) { return beside; }
}

function isPidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (_) { return false; }
}

async function discoverLiveWindows() {
  const candidates = new Map(); // windowId -> info
  const scanDirs = [];
  try { scanDirs.push(getPortsDir()); } catch (_) {}
  // Also include ports dir from main release folder or macOS Application Support if MCP script invoked from elsewhere
  try {
    const baseDirs = [__dirname, path.join(__dirname, '..', 'release', 'mcp')];
    if (process.platform === 'darwin') {
      baseDirs.push(path.join(os.homedir(), 'Library', 'Application Support', 'CourseWeaver', 'mcp'));
    }
    for (const b of baseDirs) {
      const pd = path.join(b, 'ports');
      if (!scanDirs.includes(pd)) scanDirs.push(pd);
    }
  } catch (_) {}

  for (const dir of scanDirs) {
    let files = [];
    try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')); } catch (_) {}
    for (const f of files) {
      try {
        const obj = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
        if (!obj || !obj.windowId || !obj.port) continue;
        if (obj.pid && !isPidAlive(Number(obj.pid))) continue;
        // Dedupe by windowId keeping most recently updated
        if (!candidates.has(obj.windowId)) candidates.set(obj.windowId, obj);
        else if (String(obj.updatedAt || '') > String(candidates.get(obj.windowId).updatedAt || '')) candidates.set(obj.windowId, obj);
      } catch (_) {}
    }
  }

  // Also fallback probe standard port range for any older instance without registry file
  const envPort = parseInt(process.env.CW_BRIDGE_PORT || '', 10);
  const probePorts = [];
  if (envPort) probePorts.push(envPort);
  for (let p = 17863; p <= 17878; p++) probePorts.push(p);
  await Promise.all(probePorts.map(async (port) => {
    const h = await httpGetJson('http://127.0.0.1:' + port + '/health', 600);
    if (h && h.ok && h.windowId && !candidates.has(h.windowId)) {
      candidates.set(h.windowId, { windowId: h.windowId, port: h.port || port, pid: h.pid || 0, title: h.title || '' });
    }
  }));

  // Enrich each live window with workbench status (fileName, pageCount, currentPage, isDirty)
  const wins = [];
  for (const [wid, info] of candidates.entries()) {
    const h = await httpGetJson('http://127.0.0.1:' + info.port + '/health', 700);
    if (!h || !h.ok || h.windowId !== wid) continue; // verify port really belongs to THIS window
    let st = null;
    try {
      const r = await postJson(info.port, '/exec', { tool: 'get_workbench_status', args: {} }, 4000);
      if (r.okHttp && r.body) st = r.body;
    } catch (_) {}
    wins.push({
      windowId: wid,
      tabId: info.tabId || h.tabId || wid,
      winNum: info.winNum || h.winNum || null,
      tabIndex: info.tabIndex || null,
      tabCount: info.tabCount || null,
      isActiveTab: h.isActiveTab !== undefined ? h.isActiveTab : (info.isActiveTab !== undefined ? info.isActiveTab : null),
      customTitle: (info.customTitle && String(info.customTitle).trim()) ? info.customTitle : null,
      tabLabel: (info.customTitle && String(info.customTitle).trim()) ? (info.tabLabel ? (info.customTitle + ' · ' + info.tabLabel) : info.customTitle) : info.tabLabel || (info.winNum ? ('窗口 ' + info.winNum + (info.tabIndex ? ('·标签 ' + info.tabIndex) : '')) : (info.shortTag || '')),
      port: info.port,
      pid: info.pid || h.pid || null,
      title: (info.title || h.title || '').replace(/ \[窗口 [^\]]*\]$/, ''),
      windowTitle: info.title || h.title || '',
      fileName: st && !st.isHome ? st.fileName : (st && st.isHome ? null : st.fileName || null),
      isHome: st ? !!st.isHome : null,
      pageCount: st ? st.pageCount : null,
      currentPage: st ? st.currentPageIndex : null,
      isDirty: st ? st.isDirty : null,
      mcpToolCount: 20,
    });
  }
  wins.sort((a, b) => a.windowId.localeCompare(b.windowId, undefined, { numeric: true }));
  return wins;
}

async function resolveBridgeTarget(tool, args) {
  // Special handling handled outside: list_windows / set_target_window
  if (boundTargetWindow && !boundTargetWindow.explicit) {
    // If binding was automatic (when only 1 window existed), re-check live window count: if a 2nd window appeared, unbind & require explicit choice!
    const winsNow = await discoverLiveWindows();
    if (winsNow.length !== 1 || winsNow[0].windowId !== boundTargetWindow.windowId) {
      boundTargetWindow = null; // drop automatic binding so user must confirm target among multiple windows
    }
  }

  if (boundTargetWindow) {
    // Verify bound window still alive AND port still belongs to that exact windowId (never hijacked by another process!)
    const h = await httpGetJson('http://127.0.0.1:' + boundTargetWindow.port + '/health', 1500);
    if (h && h.ok && h.windowId === boundTargetWindow.windowId) {
      return { ok: true, port: boundTargetWindow.port, windowId: boundTargetWindow.windowId };
    }
    // Re-check via registry in case port changed (window restarted bridge on new port)
    const wins = await discoverLiveWindows();
    const found = wins.find((w) => w.windowId === boundTargetWindow.windowId);
    if (found) {
      boundTargetWindow.port = found.port;
      return { ok: true, port: found.port, windowId: found.windowId };
    }
    return {
      ok: false, targetWindowClosed: true, windowId: boundTargetWindow.windowId,
      error: '你指定的目标标签页/窗口（' + boundTargetWindow.windowId + '）已被关闭或不存在。为防止误改其他标签或窗口，已停止所有操作且没有触碰其它标签！如需继续，请调用 list_windows 查看剩余目标并重新 set_target_window。',
    };
  }

  // Not bound yet: check how many windows are open
  const wins = await discoverLiveWindows();
  if (wins.length === 0) {
    return { ok: false, error: '当前没有运行中的「课件工作台」窗口。请先打开课件工作台（或调用 list_windows 确认），再让智能体操作。' };
  }
  if (wins.length > 1) {
    // STRICT SAFETY: refuse to execute on an arbitrary window when multiple windows exist!
    return {
      ok: false, needTargetWindow: true, windowCount: wins.length,
      windows: wins.map((w) => ({ windowId: w.windowId, tabLabel: w.tabLabel, winNum: w.winNum, tabIndex: w.tabIndex, fileName: w.fileName, pageCount: w.pageCount, title: w.title })),
      error: '检测到当前同时打开了 ' + wins.length + ' 个可编辑目标（多个窗口或同窗口多个标签）。为避免改错工程，我不会自动猜测目标：请先调用 list_windows 查看详情，向用户确认（或根据用户指定的文件名/windowId 匹配）后调用 set_target_window 绑定目标，再执行其他修改。',
    };
  }
  // Only ONE window open -> convenient zero-friction direct connection (auto-bind for consistency)
  boundTargetWindow = { windowId: wins[0].windowId, port: wins[0].port, explicit: false };
  return { ok: true, port: wins[0].port, windowId: wins[0].windowId };
}

// ---------------- Zero-dependency Headless Chromium Engine (CDP via Node WebSocket) ----------------
const CDP_ENGINES = { liveRender: null, liveEval: null };

function findBrowserExe() {
  const cands = [process.env.CW_HEADLESS_BROWSER];
  if (process.platform === 'darwin') {
    const homeApps = path.join(os.homedir(), 'Applications');
    cands.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
      '/Applications/Arc.app/Contents/MacOS/Arc',
      path.join(homeApps, 'Google Chrome.app/Contents/MacOS/Google Chrome'),
      path.join(homeApps, 'Microsoft Edge.app/Contents/MacOS/Microsoft Edge'),
      path.join(homeApps, 'Chromium.app/Contents/MacOS/Chromium')
    );
  } else {
    cands.push(
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
    );
  }
  for (const p of cands.filter(Boolean)) { try { if (fs.existsSync(p)) return p; } catch (_) {} }
  return null;
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function getFreePort() {
  return new Promise((resolve) => {
    const net = require('net');
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const p = srv.address().port;
      srv.close(() => resolve(p));
    });
  });
}

class CdpSession {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.seq = 0;
    this.pending = new Map();
    this.consoleLogs = [];
    this.exceptions = [];
  }
  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('CDP WebSocket connect timeout')), 10000);
      this.ws.addEventListener('open', () => { clearTimeout(t); resolve(); });
      this.ws.addEventListener('error', (e) => { clearTimeout(t); reject(new Error('CDP WS error: ' + (e.message || 'unknown'))); });
    });
    this.ws.addEventListener('message', (ev) => {
      let m;
      try { m = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString('utf8')); } catch (_) { return; }
      if (m.id && this.pending.has(m.id)) {
        const { resolve, reject } = this.pending.get(m.id);
        this.pending.delete(m.id);
        if (m.error) reject(new Error(m.error.message || JSON.stringify(m.error)));
        else resolve(m.result || {});
        return;
      }
      if (m.method === 'Runtime.consoleAPICalled') {
        const p = m.params || {};
        const txt = (p.args || []).map((a) => a.value !== undefined ? String(a.value) : (a.description || a.type || '')).join(' ');
        this.consoleLogs.push({ level: p.type, text: txt.slice(0, 800) });
        if (this.consoleLogs.length > 80) this.consoleLogs.shift();
      } else if (m.method === 'Runtime.exceptionThrown') {
        const d = (m.params && m.params.exceptionDetails) || {};
        const desc = (d.exception && (d.exception.description || d.exception.value)) || d.text || 'unknown exception';
        this.exceptions.push(String(desc).slice(0, 600));
      } else if (m.method === 'Log.entryAdded') {
        const e = (m.params && m.params.entry) || {};
        if (e.level === 'error') this.consoleLogs.push({ level: 'network/error', text: String(e.text || '').slice(0, 400) + (e.url ? ' @ ' + e.url : '') });
      }
    });
    await this.call('Page.enable');
    await this.call('Runtime.enable');
    await this.call('Log.enable');
  }
  call(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.seq;
      this.pending.set(id, { resolve, reject });
      try { this.ws.send(JSON.stringify({ id, method, params })); }
      catch (e) { this.pending.delete(id); reject(e); }
    });
  }
  close() {
    try { if (this.ws) this.ws.close(); } catch (_) {}
    this.ws = null;
  }
}

async function acquireEngine(kind, port) {
  let eng = CDP_ENGINES[kind];
  if (eng && eng.proc && eng.proc.exitCode === null) {
    try {
      // ping via /json/version
      await fetchJson('http://127.0.0.1:' + eng.port + '/json/version', 1500);
      return eng;
    } catch (_) {
      try { eng.proc.kill(); } catch (_) {}
      CDP_ENGINES[kind] = null;
    }
  }
  const browser = findBrowserExe();
  if (!browser) throw new Error('未找到 Microsoft Edge 或 Google Chrome，无法使用无头预览引擎');
  const userDataDir = path.join(os.tmpdir(), 'cw_mcp_headless_' + kind + '_' + process.pid + '_' + Math.random().toString(36).slice(2, 7));
  fs.mkdirSync(userDataDir, { recursive: true });
  const args = [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--disable-background-networking', '--disable-sync',
    '--disable-features=Translate,MediaRouter,OptimizationHints',
    '--allow-file-access-from-files', '--autoplay-policy=no-user-gesture-required',
    '--window-size=1600,900',
    '--user-data-dir=' + userDataDir,
    '--remote-debugging-port=0', // port chosen dynamically via DevToolsActivePort file to avoid collisions
    'about:blank',
  ];
  const proc = spawn(browser, args, { stdio: 'ignore', windowsHide: true });
  let chosenPort = 0;
  for (let i = 0; i < 100; i++) {
    await sleep(100);
    if (proc.exitCode !== null) throw new Error('无头浏览器启动失败，退出码 ' + proc.exitCode);
    try {
      const pfile = path.join(userDataDir, 'DevToolsActivePort');
      if (fs.existsSync(pfile)) {
        const lines = fs.readFileSync(pfile, 'utf8').split(/\r?\n/);
        chosenPort = parseInt((lines[0] || '').trim(), 10) || 0;
        if (chosenPort) {
          const list = await fetchJson('http://127.0.0.1:' + chosenPort + '/json/list', 2000);
          if (Array.isArray(list) && list.length) break;
        }
      }
    } catch (_) {}
  }
  if (!chosenPort) { try { proc.kill(); } catch (_) {} throw new Error('无头浏览器 DevTools 端口启动超时'); }

  eng = { proc, port: chosenPort, userDataDir, kind };
  CDP_ENGINES[kind] = eng;
  return eng;
}

function fetchJson(url, timeoutMs) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { timeout: timeoutMs || 3000 }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
        catch (e) { reject(e); }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('fetch timeout')); });
  });
}

async function openFreshTabSession(eng) {
  let target = null;
  try {
    target = await fetchJson('http://127.0.0.1:' + eng.port + '/json/new?about:blank', 4000, 'PUT');
  } catch (_) {}
  // Node fetch fallback for PUT if http.get used above failed
  if (!target || !target.webSocketDebuggerUrl) {
    try {
      const r = await fetch('http://127.0.0.1:' + eng.port + '/json/new?about:blank', { method: 'PUT' });
      target = await r.json();
    } catch (_) {}
  }
  if (!target || !target.webSocketDebuggerUrl) {
    const list = await fetchJson('http://127.0.0.1:' + eng.port + '/json/list', 3000);
    const page = (list || []).find((t) => t.type === 'page');
    if (!page) throw new Error('无头浏览器没有可用的页面目标');
    target = page;
  }
  const sess = new CdpSession(target.webSocketDebuggerUrl);
  await sess.connect();
  sess.targetId = target.id;
  return sess;
}

async function closeTabSession(eng, sess) {
  try {
    sess.close();
    if (sess.targetId) {
      try { await fetch('http://127.0.0.1:' + eng.port + '/json/close/' + sess.targetId); } catch (_) {}
    }
  } catch (_) {}
}

// Ensure script execution in HTML: remove restrictive CSP meta that blocks scripts/CDN
function prepareLiveHtml(rawHtml) {
  let h = String(rawHtml || '');
  if (!/<html[\s>]/i.test(h)) {
    h = '<!doctype html><html><head><meta charset="utf-8"></head><body>' + h + '</body></html>';
  }
  // Remove any injected static CSP meta (from editor's static reading mode or from earlier previews) that blocks JS/external assets
  h = h.replace(/<meta[^>]*http-equiv\s*=\s*["']?content-security-policy["']?[^>]*>/gi, (m) => {
    return '';
  });
  // Strip workbench-only scripts (editor UI scripts if full workbench file passed) — keep user scripts intact
  return h;
}

// Build a standalone single-slide document so live screenshot shows ONE page cleanly at target viewport
// Strategy: wrap the whole deck in an iframe? No, better: inject a tiny isolation CSS+script that hides all pages except target index
// using the workbench's own detected selector info returned from get_whole_html / list_pages.
async function getIsolatedPageHtml(pageIndex, explicitHtml) {
  let html = explicitHtml;
  let pageCount = 1;
  let selectorInfo = null;
  if (!html) {
    const rt = await resolveBridgeTarget('get_whole_html', {});
    if (!rt.ok) throw new Error(rt.error || '未绑定目标窗口');
    const r = await postJson(rt.port, '/exec', { tool: 'get_whole_html', args: {}, expectedWindowId: rt.windowId }, 60000);
    const whole = (r && r.okHttp && r.body) ? r.body : null;
    if (!whole || !whole.ok || typeof whole.html !== 'string') {
      throw new Error((whole && whole.error) || '获取课件 HTML 失败');
    }
    html = whole.html;
  }
  // Query selector info from the same bound window if pageIndex specified
  if (pageIndex) {
    const rtL = await resolveBridgeTarget('list_pages', {});
    let st = null;
    if (rtL.ok) { const rl = await postJson(rtL.port, '/exec', { tool: 'list_pages', args: {}, expectedWindowId: rtL.windowId }, 30000); if (rl.okHttp) st = rl.body; }
    if (st && st.ok && Array.isArray(st.pages) && st.pages.length) {
      pageCount = st.pages.length;
      // Find what selector group corresponds to page roots by inspecting first page tag+class
      const target = st.pages[Math.max(0, Math.min(st.pages.length - 1, pageIndex - 1))];
      selectorInfo = { targetPage: pageIndex - 1, tag: (target.tag || 'section').toLowerCase(), cls: target.selectorClass || '', pageId: target.pageId || '' };
    }
  }
  html = prepareLiveHtml(html);
  return { html, pageCount, selectorInfo };
}

function injectPageIsolationScript(html, pageIndexZero, width, height) {
  // Script runs AFTER document parse (placed right before </body>) and hides all sibling pages except index.
  // Also re-runs after a short timeout in case inline scripts render deck asynchronously.
  const idx = typeof pageIndexZero === 'number' && pageIndexZero >= 0 ? pageIndexZero : -1;
  const script = `
<script data-mcp-live-isolator="1">
(function(){
  function pickPages(){
    var sels = ['.reveal .slides > section','.slide','.swiper-slide','[data-slide]','[data-p]','.page','.lesson-page','.slide-page','main > section','body > section'];
    for (var i=0;i<sels.length;i++){
      try{
        var list = Array.from(document.querySelectorAll(sels[i])).filter(function(e){
          return !e.closest('template,script') && e.parentElement && !e.parentElement.closest(sels[i]);
        });
        if (list.length >= 2) return list;
      }catch(_){}
    }
    return [];
  }
  window.__mcpShowSlide = function(idx){
    var pages = pickPages();
    if (!pages.length || idx < 0) return pages.length;
    pages.forEach(function(p, i){
      if (i === idx) {
        p.removeAttribute('hidden'); p.removeAttribute('inert');
        p.classList.add('active','current','visible');
        p.style.setProperty('opacity','1','important');
        p.style.setProperty('visibility','visible','important');
        // Keep display flex/block: read computed? force block only if display none
        if (getComputedStyle(p).display === 'none') p.style.setProperty('display','block','important');
      } else {
        p.setAttribute('data-mcp-hidden-page','1');
        p.style.setProperty('display','none','important');
      }
    });
    // If inside horizontal track with transform, neutralize track transform & centering offsets so slide idx sits at 0,0
    pages.forEach(function(p, i){
      if (i !== idx) return;
      // Reset top-level parent transforms (tracks) so page aligns to viewport top-left
      var par = p.parentElement;
      if (par && par !== document.body && par !== document.documentElement) {
        var cs = getComputedStyle(par);
        if (cs.display === 'flex' && (cs.flexDirection === 'row' || cs.flexDirection === '')) {
          par.style.setProperty('transform','none','important');
          par.style.setProperty('margin','0','important');
          par.style.setProperty('left','0','important');
        }
      }
      var r = p.getBoundingClientRect();
      if (Math.abs(r.left) > 2 || Math.abs(r.top) > 2 || r.top < -10) {
        // Only adjust position for non-absolute standard pages without destroying internal absolute children
        var st = p.getAttribute('data-mcp-pos-saved');
        p.style.setProperty('position','relative','important');
        p.style.setProperty('left','0px','important');
        p.style.setProperty('top','0px','important');
        p.style.setProperty('margin','0','important');
        p.style.setProperty('transform','none','important');
      }
    });
    window.scrollTo(0,0);
    return pages.length;
  };
  if (${idx} >= 0) {
    setTimeout(function(){ window.__mcpShowSlide(${idx}); }, 40);
    setTimeout(function(){ window.__mcpShowSlide(${idx}); }, 350);
    window.__mcpShowSlide(${idx});
  }
})();
</script>`;
  if (/<\/body>/i.test(html)) return html.replace(/<\/body>/i, script + '</body>');
  return html + script;
}

async function handleLiveScreenshot(args) {
  const eng = await acquireEngine('liveRender');
  const sess = await openFreshTabSession(eng);
  try {
    const width = Math.max(200, Math.min(3840, parseInt(args.width, 10) || 1600));
    const height = Math.max(200, Math.min(3840, parseInt(args.height, 10) || 900));
    await sess.call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });

    let htmlToLoad = '';
    let info = null;
    if (args.html && String(args.html).trim()) {
      info = { html: prepareLiveHtml(args.html), pageCount: 0, selectorInfo: null };
    } else {
      info = await getIsolatedPageHtml(args.pageIndex);
    }
    htmlToLoad = injectPageIsolationScript(info.html, args.pageIndex ? args.pageIndex - 1 : -1, width, height);

    // Navigate via data:text/html? Better: write temp html file & file:// load (supports larger payloads & external file images!)
    const tmpHtml = path.join(eng.userDataDir, 'shot_' + Date.now() + '.html');
    fs.writeFileSync(tmpHtml, htmlToLoad, 'utf8');
    await sess.call('Page.navigate', { url: pathToFileURL(tmpHtml).href });

    // Wait for load event + specified animation delay
    await sleep(Math.min(15000, Math.max(50, args.waitMs !== undefined ? Number(args.waitMs) : 700)));

    // Re-apply slide isolation once more after scripts may have run
    if (args.pageIndex) {
      await sess.call('Runtime.evaluate', { expression: 'window.__mcpShowSlide && window.__mcpShowSlide(' + (args.pageIndex - 1) + ')' });
    }

    if (args.evalJs && String(args.evalJs).trim()) {
      const evRes = await sess.call('Runtime.evaluate', { expression: String(args.evalJs), awaitPromise: true, returnByValue: true });
      if (evRes.exceptionDetails) {
        sess.exceptions.push('evalJs exception: ' + ((evRes.exceptionDetails.exception && evRes.exceptionDetails.exception.description) || evRes.exceptionDetails.text || ''));
      }
      await sleep(120);
    }

    let clip = null;
    let boxInfo = null;
    if (args.selector && String(args.selector).trim()) {
      const r = await sess.call('Runtime.evaluate', {
        expression: '(()=>{const el=document.querySelector(' + JSON.stringify(String(args.selector)) + ');if(!el)return null;el.scrollIntoView({block:"center",inline:"center"});const r=el.getBoundingClientRect();return {x:r.left,y:r.top,width:r.width,height:r.height}})()',
        returnByValue: true,
      });
      boxInfo = r.result ? r.result.value : null;
      if (boxInfo && boxInfo.width > 0 && boxInfo.height > 0) {
        clip = { x: Math.max(0, boxInfo.x), y: Math.max(0, boxInfo.y), width: Math.min(width, boxInfo.width), height: Math.min(height, boxInfo.height), scale: 1 };
      }
    }

    const shotParams = { format: 'png', captureBeyondViewport: true };
    if (clip) shotParams.clip = clip;
    const shot = await sess.call('Page.captureScreenshot', shotParams);
    const b64 = shot.data || '';
    // Cleanup temp html
    try { fs.unlinkSync(tmpHtml); } catch (_) {}

    const textPayload = {
      ok: true,
      mode: 'live-headless',
      width, height,
      selector: args.selector || null,
      box: boxInfo,
      pageIndex: args.pageIndex || null,
      consoleErrors: sess.exceptions.slice(0, 10),
      consoleMessages: sess.consoleLogs.slice(-20),
      imageBytesApprox: Math.round(b64.length * 0.75),
    };
    return { ok: true, base64: b64, meta: textPayload };
  } finally {
    await closeTabSession(eng, sess);
  }
}

async function handleLiveEval(args) {
  const eng = await acquireEngine('liveEval');
  const sess = await openFreshTabSession(eng);
  try {
    const width = Math.max(200, Math.min(3840, parseInt(args.width, 10) || 1600));
    const height = Math.max(200, Math.min(3840, parseInt(args.height, 10) || 900));
    await sess.call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });

    let info;
    if (args.html && String(args.html).trim()) info = { html: prepareLiveHtml(args.html), pageCount: 0 };
    else info = await getIsolatedPageHtml(args.pageIndex);
    const htmlToLoad = injectPageIsolationScript(info.html, args.pageIndex ? args.pageIndex - 1 : -1, width, height);
    const tmpHtml = path.join(eng.userDataDir, 'eval_' + Date.now() + '.html');
    fs.writeFileSync(tmpHtml, htmlToLoad, 'utf8');
    await sess.call('Page.navigate', { url: pathToFileURL(tmpHtml).href });
    await sleep(Math.min(15000, Math.max(50, args.waitMs !== undefined ? Number(args.waitMs) : 800)));

    const r = await sess.call('Runtime.evaluate', {
      expression: '(async()=>{ const __r = await (async()=>{ return (' + String(args.expression) + '); })(); return __r === undefined ? null : __r; })()',
      awaitPromise: true,
      returnByValue: true,
    });
    const evalError = r.exceptionDetails
      ? ((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text || 'evaluation error')
      : null;
    try { fs.unlinkSync(tmpHtml); } catch (_) {}
    return {
      ok: !evalError,
      value: r.result ? (r.result.value !== undefined ? r.result.value : r.result.description) : null,
      evalError,
      consoleErrors: sess.exceptions.slice(0, 10),
      consoleMessages: sess.consoleLogs.slice(-20),
    };
  } finally {
    await closeTabSession(eng, sess);
  }
}

async function handleToolCall(name, args) {
  args = args || {};
  // Direct headless browser tools (run in MCP server process, do not touch workbench windows unless fetching current HTML)
  if (name === 'capture_screenshot' && (!args.mode || args.mode === 'live')) {
    return await handleLiveScreenshot(args);
  }
  if (name === 'eval_in_live') {
    return await handleLiveEval(args);
  }
  if (name === 'list_windows') {
    const wins = await discoverLiveWindows();
    return {
      ok: true,
      count: wins.length,
      currentBoundWindowId: boundTargetWindow ? boundTargetWindow.windowId : null,
      windows: wins,
      hint: wins.length > 1
        ? '当前有多个可编辑目标（独立窗口或同窗口的不同标签页）。请向用户确认要改哪一个（或根据用户提到的文件名/窗口编号匹配 tabLabel），调用 set_target_window(windowId=...) 绑定后再执行修改操作。'
        : (wins.length === 1 ? '当前只有 1 个目标标签，可直接调用其他工具（会自动连接该唯一标签）。' : '当前没有打开的窗口。'),
    };
  }

  if (name === 'set_target_window') {
    const wins = await discoverLiveWindows();
    let target = null;
    if (args.windowId) target = wins.find((w) => w.windowId === String(args.windowId).trim());
    else if (args.port) target = wins.find((w) => Number(w.port) === Number(args.port));
    if (!target) {
      return { ok: false, error: '未找到指定的目标窗口（windowId=' + (args.windowId || '') + '）。当前存活窗口：' + wins.map((w) => w.windowId + ' (' + (w.fileName || w.title) + ')').join('、'), availableWindows: wins };
    }
    boundTargetWindow = { windowId: target.windowId, port: target.port, explicit: true };
    return {
      ok: true,
      boundWindow: target,
      message: '已成功锁定目标窗口：' + (target.fileName || target.title || target.windowId) + '（windowId=' + target.windowId + '，端口 ' + target.port + '）。后续所有读取与修改只会作用于这一个窗口，绝不会串改其他窗口。',
    };
  }

  if (name === 'activate_target_window') {
    const targetWid = args.windowId || (boundTargetWindow && boundTargetWindow.windowId) || '';
    if (!targetWid) return { ok: false, error: '尚未绑定目标窗口，请先调用 set_target_window 或传入 windowId 参数。' };
    const r = await postJson(targetWid === (boundTargetWindow && boundTargetWindow.windowId) ? boundTargetWindow.port : 0, '/exec', { tool: 'activate_window', args: {}, expectedWindowId: targetWid }, 8000);
    if (r.okHttp && r.body && r.body.ok) return { ok: true, windowId: targetWid, message: '已将目标窗口置顶到前台。' };
    // Fallback direct route via resolveBridgeTarget with explicit port lookup
    const wins = await discoverLiveWindows();
    const w = wins.find((x) => x.windowId === targetWid);
    if (!w) return { ok: false, error: '目标窗口不存在：' + targetWid };
    const r2 = await postJson(w.port, '/exec', { tool: 'activate_window', args: {}, expectedWindowId: targetWid }, 8000);
    if (r2.okHttp && r2.body) return r2.body;
    return { ok: false, error: '无法激活目标窗口' };
  }

  // Strict target resolution for ALL normal tools
  const rt = await resolveBridgeTarget(name, args);
  if (!rt.ok) return rt;

  // Pass expectedWindowId so C# rejects any accidental mismatch
  const bridgeBody = { tool: name, args, expectedWindowId: rt.windowId };
  const r = await postJson(rt.port, '/exec', bridgeBody, 125000);
  let res;
  if (!r.okHttp || !r.body) {
    res = { ok: false, error: '与目标窗口 (' + rt.windowId + ') 通信失败：' + (r.error || '无响应') + '。未对其它窗口执行任何操作。' };
  } else {
    res = r.body;
    // If C# says windowMismatch, surface loudly and clear invalid binding if needed
    if (res && res.windowMismatch) {
      return Object.assign({}, res, { ok: false, error: '安全拦截：目标窗口与请求不符，已拒绝执行。请重新调用 list_windows 确认当前窗口。' });
    }
  }

  // Special case: open_new_workbench_window handled via postMessage from web side if needed
  if (res && res.ok && res._imageBase64) {
    const meta = Object.assign({}, res, { targetWindowId: rt.windowId });
    delete meta._imageBase64;
    return { ok: true, base64: res._imageBase64, meta };
  }
  // Attach target window confirmation into JSON responses so AI always knows which window was touched
  if (res && typeof res === 'object' && !Array.isArray(res)) {
    if (res.windowId === undefined) res.targetWindowId = rt.windowId;
  }
  return res;
}

// ---------------- MCP stdio JSON-RPC server ----------------
let buffer = Buffer.alloc(0);
let pendingCalls = 0;

function sendMessage(obj) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  process.stdout.write(body.toString('utf8') + '\n');
}

function removeDirWithRetry(dir, attempts) {
  if (!dir) return;
  for (let i = 0; i < attempts; i++) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
      if (!fs.existsSync(dir)) return;
    } catch (_) {}
    // Synchronous short wait so file handles released by dying browser processes get freed
    const end = Date.now() + 300;
    while (Date.now() < end) {}
  }
}

function cleanupStaleHeadlessDirs() {
  try {
    const tmp = os.tmpdir();
    const now = Date.now();
    for (const entry of fs.readdirSync(tmp)) {
      if (!entry.startsWith('cw_mcp_headless_')) continue;
      const full = path.join(tmp, entry);
      try {
        const st = fs.statSync(full);
        if (now - st.mtimeMs > 24 * 60 * 60 * 1000) removeDirWithRetry(full, 2);
      } catch (_) {}
    }
  } catch (_) {}
}
try { cleanupStaleHeadlessDirs(); } catch (_) {}

function cleanupEnginesAndExit() {
  // First ask browser processes to exit, then remove their temp profile dirs on %TEMP% so C: is not polluted
  const dirs = [];
  for (const k of Object.keys(CDP_ENGINES)) {
    const eng = CDP_ENGINES[k];
    if (eng && eng.proc) {
      try { eng.proc.kill(); } catch (_) {}
      if (eng.userDataDir) dirs.push(eng.userDataDir);
    }
    CDP_ENGINES[k] = null;
  }
  const end = Date.now() + 600;
  while (Date.now() < end) {}
  for (const d of dirs) removeDirWithRetry(d, 5);
}
process.on('exit', cleanupEnginesAndExit);
process.on('SIGINT', () => { cleanupEnginesAndExit(); process.exit(0); });
process.on('SIGTERM', () => { cleanupEnginesAndExit(); process.exit(0); });

const INSTRUCTIONS = [
  '你已连接到「课件工作台」。你可以像前端工程师一样完整搭建页面、样式与动效特效，并通过截图亲眼自检：',
  '0. 多窗口安全规则（极其重要）：若用户可能打开了多个工作台窗口，先调用 list_windows 查看所有窗口；当存在 2 个及以上窗口时，系统会拒绝未绑定窗口的修改请求以防串改！你必须根据用户指定的文件名向用户确认或匹配后，调用 set_target_window(windowId) 锁定唯一目标窗口再修改（一旦目标窗口被关闭，操作会报错停下绝不会误改其他窗口）。可用 activate_target_window 让目标窗口置顶给用户确认。',
  '1. 查看现状：get_workbench_status + list_pages（了解页数、批注、当前页）。若工作台未打开文件，可用 manage_page(action="replaceDocument", html=完整HTML) 一步创建整份课件。',
  '2. 搭建与精细修改：局部修改用 edit_page（选择器级 setText/setHtml/insertHtml/setAttr/setStyle/appendStyleTag/appendScript/addClass/remove 等）；整页重构用 update_page_html 或 insert_page；全局 CSS/@keyframes/Google Fonts 用 manage_styles；页面克隆/删除/移动/重排/整份替换用 manage_page；多步修改强烈建议打包进一次 batch(steps=[...])：合并为一次撤销（一次 Ctrl+Z 全回退），任一步出错自动回滚不留半成品。',
  '3. 本地图片内嵌：若页面引用了本地图片路径，完成后调用 inline_local_images 把图片内嵌进 HTML，确保发出去不失效。',
  '4. 动效与特效支持：支持 CSS @keyframes、transition、Canvas/WebGL 脚本、内嵌 <script>、外部 CDN 脚本/图片/字体。注意：编辑画布为了保持可编辑性会禁用脚本；特效脚本在「运行预览」、capture_screenshot(mode="live") 和导出的 HTML 文件中真实运行。',
  '5. 视觉自检闭环（重要）：做完搭建或改完动画后，务必调用 capture_screenshot(mode="live", pageIndex=页码, width=1600, height=900, waitMs=动画时间, evalJs=可选触发代码) 获取真实渲染图片（你可以直接看到图片），再用 eval_in_live(expression=...) 检查 JS 控制台零报错、动画 transform 是否在变化。不满意就继续用 edit_page 调整，直到画面漂亮且脚本零报错。',
  '6. 给用户看效果与保存：用 open_preview(pageIndex) 在作者屏幕上打开带动效的实时预览供作者观看；确认满意后调用 save_workbench(saveAsPath="D:/Courseware/output.html") 导出独立 HTML 文件（无工作台外壳、脚本完整保留）。处理批注完成后调用 mark_notes_done。',
].join('\n');

function handleLine(line) {
  line = line.trim();
  if (!line) return;
  let msg;
  try { msg = JSON.parse(line); } catch (e) { return; }
  if (!msg.method) return;

  const reply = (result) => { if (msg.id !== undefined) sendMessage({ jsonrpc: '2.0', id: msg.id, result }); };
  const replyError = (code, message) => { if (msg.id !== undefined) sendMessage({ jsonrpc: '2.0', id: msg.id, error: { code, message } }); };

  switch (msg.method) {
    case 'initialize':
      reply({
        protocolVersion: (msg.params && msg.params.protocolVersion) || '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'courseware-workbench', version: '2.1.0' },
        instructions: INSTRUCTIONS,
      });
      break;
    case 'notifications/initialized':
    case 'initialized':
      break;
    case 'ping':
      reply({});
      break;
    case 'tools/list':
      reply({ tools: TOOLS });
      break;
    case 'tools/call': {
      const name = (msg.params && msg.params.name) || '';
      const args = (msg.params && msg.params.arguments) || {};
      pendingCalls++;
      handleToolCall(name, args)
        .then((res) => {
          pendingCalls--;
          const content = [];
          if (res && res.base64) {
            content.push({ type: 'image', data: res.base64, mimeType: 'image/png' });
            content.push({ type: 'text', text: JSON.stringify(res.meta || { ok: true }, null, 2) });
          } else {
            content.push({ type: 'text', text: JSON.stringify(res, null, 2) });
          }
          reply({
            content,
            isError: !!(res && res.ok === false),
          });
        })
        .catch((err) => {
          pendingCalls--;
          reply({ content: [{ type: 'text', text: JSON.stringify({ ok: false, error: String((err && err.stack) || err) }) }], isError: true });
        });
      break;
    }
    default:
      if (msg.id !== undefined) replyError(-32601, 'Method not found: ' + msg.method);
  }
}

function processBuffer() {
  while (buffer.length > 0) {
    const headerEnd = buffer.indexOf('\r\n\r\n');
    if (headerEnd !== -1) {
      const header = buffer.slice(0, headerEnd).toString('utf8');
      const m = header.match(/Content-Length:\s*(\d+)/i);
      if (m) {
        const len = parseInt(m[1], 10);
        if (buffer.length < headerEnd + 4 + len) return;
        const body = buffer.slice(headerEnd + 4, headerEnd + 4 + len).toString('utf8');
        buffer = buffer.slice(headerEnd + 4 + len);
        try { handleLine(body); } catch (_) {}
        continue;
      }
    }
    const nl = buffer.indexOf('\n');
    if (nl === -1) return;
    const line = buffer.slice(0, nl).toString('utf8');
    buffer = buffer.slice(nl + 1);
    if (line.trim()) handleLine(line);
  }
}

process.stdin.on('data', (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  processBuffer();
});
process.stdin.on('end', () => {
  if (pendingCalls === 0) { cleanupEnginesAndExit(); process.exit(0); }
  const t = setInterval(() => { if (pendingCalls === 0) { clearInterval(t); cleanupEnginesAndExit(); process.exit(0); } }, 200);
  setTimeout(() => { cleanupEnginesAndExit(); process.exit(0); }, 8000);
});
process.on('uncaughtException', (err) => {
  try { fs.appendFileSync(path.join(os.tmpdir(), 'cw_mcp_err.log'), String((err && err.stack) || err) + '\n'); } catch (_) {}
});
