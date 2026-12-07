/* 把「视频数据/」里的抖音来客 xlsx 汇总成两份线上数据：
     data/rank.js    每店每天条数 —— 门店手机页「排行」用
     data/videos.js  视频明细（**不含成交金额**）—— 总部看板打开就有，不用再在页面上导入
                     （2026-09-24 用户：「那你一起同步了」，并选定「除成交金额外都传」）
   成交金额只在本机「视频数据导入」导入 xlsx 后才有，看板上本机数据会盖在线上数据上面。

   以下是原来只做排行时的说明：
   门店视频发布排行：把「视频数据/」里的抖音来客 xlsx 汇总成 data/rank.js，给门店手机页用。
   （2026-09-24 用户：门店页底部「今天」标签换成门店视频发布排行，本周 / 本月可切换）

   为什么要这一步：视频数据只存在总部电脑浏览器的 localStorage 里，店员手机上没有，
   手机页没数可排。所以发布时把各店「每天发了几条」算好，跟着网页一起推上去。

   **线上只放每店每天的条数**，不放视频标题、链接、播放、成交 —— 仓库是公开的，
   「视频数据/」文件夹本身在 .gitignore 里，不会被推上去。

   用法：把「生意经_视频列表_*.xlsx」丢进项目根目录的「视频数据/」，
         node tools/build_rank.js     （发布到线上.command 会自动跑）
   解析沿用 core.js 的 rowsToVideos（同一套列名 / 品牌号排除 / 发布时间解析），
   多个文件按视频ID去重，跟总部看板导入的口径一致。 */
const fs = require('fs'), vm = require('vm'), path = require('path');
const XLSX = require('../vendor/xlsx.full.min.js');
const root = path.join(__dirname, '..');
const dir = path.join(root, '视频数据');
const out = path.join(root, 'data', 'rank.js');
const outV = path.join(root, 'data', 'videos.js');

// core.js 顶层会碰 document / setTimeout（浏览器里的加载逻辑），给空壳就行
const ctx = { window: {}, console: console, document: { querySelector: () => null },
              setTimeout: () => 0 };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(root, 'assets/core.js'), 'utf8'), ctx);
const HY = ctx.window.HY;

const files = fs.existsSync(dir)
  ? fs.readdirSync(dir).filter(f => /\.xlsx$/i.test(f) && !/^(~\$|\.)/.test(f)) : [];
if (!files.length) {
  console.log('   「视频数据」文件夹里没有 xlsx，排行沿用上次的数据');
  process.exit(0);
}

const videos = {};
let rangeTo = '';
// 累积不清空（2026-12-07）：「视频数据/」里只剩最新一份导出时，线上原有的视频也要保留，
// 不然发布一次就把 11 月及以前的数据全冲掉了（12-07 出过这事：3750 条 → 226 条）。
// 做法：先把现有 data/videos.js 里的明细当底，再让文件夹里的 xlsx 按视频ID覆盖（新导出的播放数更新）。
// 底里每份表的清单（files）也保留，同名的被这次新读到的覆盖。
let oldFiles = [], oldAccounts = {};
if (fs.existsSync(outV)) {
  try {
    const octx = { window: {} }; vm.createContext(octx);
    vm.runInContext(fs.readFileSync(outV, 'utf8'), octx);
    const old = octx.window.HY_VIDEOS_PUB || {};
    (old.videos || []).forEach(v => { videos[v.id] = v; if (v.rangeTo > rangeTo) rangeTo = v.rangeTo; });
    oldFiles = old.files || []; oldAccounts = old.accounts || {};
    console.log('   沿用线上已有的视频：' + (old.videos || []).length + ' 条');
  } catch (e) { console.log('   ⚠️ 读不了现有 videos.js，只用文件夹里的表：' + e.message); }
}
// 每份表单独留一份清单（总部看板「已上传的数据表格」列表 + 下载用），同样不含成交金额。
// 行里只存 [视频ID, 播放, 有效播放(, 这份表里的标题)]：同一条视频在不同导出里播放数不同，
// 标题偶尔也不同（后一份导出里变空），不同时才带第 4 位；其余字段查 videos 明细
const fileList = [], accounts = Object.assign({}, oldAccounts);
files.sort().forEach(f => {
  const wb = XLSX.read(fs.readFileSync(path.join(dir, f)), { type: 'buffer' });
  // raw:false 让大数按显示文本出来，19 位视频ID 才不会精度丢失（同 board.js）
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '', raw: false });
  const r = HY.rowsToVideos(rows);
  r.videos.forEach(v => { videos[v.id] = v; if (v.rangeTo > rangeTo) rangeTo = v.rangeTo; });
  const rg = {}, st = {};
  r.videos.forEach(v => { if (v.rangeFrom) rg[v.rangeFrom + '~' + v.rangeTo] = 1; st[v.store] = 1;
                          if (v.account) accounts[v.store] = v.account; });
  // 更新时间：抖音来客导出的文件名自带「_20261020_0943」，取它；改过名的退回文件修改时间
  const m = f.match(/_(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})/);
  const mt = fs.statSync(path.join(dir, f)).mtime, p2 = n => String(n).padStart(2, '0');
  const time = m ? m[1] + '-' + m[2] + '-' + m[3] + ' ' + m[4] + ':' + m[5]
    : mt.getFullYear() + '-' + p2(mt.getMonth() + 1) + '-' + p2(mt.getDate()) + ' ' + p2(mt.getHours()) + ':' + p2(mt.getMinutes());
  fileList.push({ name: f, time: time, ranges: Object.keys(rg).sort(), stores: Object.keys(st).length,
                  rows: r.videos.map(v => [v.id, v.play, v.validPlay]), titles: r.videos.map(v => v.title) });
  console.log('   ' + f + '：' + r.videos.length + ' 条');
});

const counts = {};
let n = 0;
Object.keys(videos).forEach(k => {
  const v = videos[k];
  if (!v.pubDate) return;
  const c = counts[v.store] = counts[v.store] || {};
  c[v.pubDate] = (c[v.pubDate] || 0) + 1;
  n++;
});
// 数据截至：取导出的统计范围终点（20260915 -> 2026-09-15）
const upto = /^\d{8}$/.test(rangeTo)
  ? rangeTo.slice(0, 4) + '-' + rangeTo.slice(4, 6) + '-' + rangeTo.slice(6) : '';

// 更新时间 = 这次生成的时间（门店排行页上显示「更新于」）
const now = new Date(), p2 = x => String(x).padStart(2, '0');
const updated = now.getFullYear() + '-' + p2(now.getMonth() + 1) + '-' + p2(now.getDate()) +
  ' ' + p2(now.getHours()) + ':' + p2(now.getMinutes());
fs.writeFileSync(out,
  '/* 由 tools/build_rank.js 生成，别手改。每店每天发布的视频条数 */\n' +
  'window.HY_RANK = ' + JSON.stringify({ updated: updated, upto: upto, counts: counts }) + ';\n');
// 明细：去掉成交金额（直接成交 / 总成交价值），其余字段抖音上本来就公开
const pub = Object.keys(videos).map(k => {
  const v = videos[k];
  return { id: v.id, store: v.store, title: v.title, url: v.url, pubDate: v.pubDate, pubTs: v.pubTs,
           play: v.play, validPlay: v.validPlay, rangeFrom: v.rangeFrom, rangeTo: v.rangeTo };
}).sort((a, b) => a.pubTs - b.pubTs || (a.id < b.id ? -1 : 1));   // 固定顺序：没变就不产生 git 改动
fileList.forEach(f => {
  f.rows.forEach((r, i) => { if (f.titles[i] !== videos[r[0]].title) r.push(f.titles[i]); });
  delete f.titles;
});
// 以前发布过、这次文件夹里已经没有的表：清单照旧保留（同名的以这次新读的为准）
const nowNames = {}; fileList.forEach(f => { nowNames[f.name] = 1; });
oldFiles.forEach(f => { if (!nowNames[f.name]) fileList.push(f); });
fs.writeFileSync(outV,
  '/* 由 tools/build_rank.js 生成，别手改。视频明细（不含成交金额） */\n' +
  'window.HY_VIDEOS_PUB = ' + JSON.stringify({ upto: upto, videos: pub, files: fileList, accounts: accounts }) + ';\n');
console.log('   看板视频明细：' + pub.length + ' 条（不含成交金额）');
console.log('   排行数据：' + Object.keys(counts).length + ' 店 ' + n + ' 条视频' + (upto ? '，数据截至 ' + upto : ''));
