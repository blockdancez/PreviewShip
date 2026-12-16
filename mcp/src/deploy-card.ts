/**
 * MCP Apps (ui://previewship/deploy-card) 交互卡片 HTML 资源生成器
 * 严格遵循跨端冻结契约：
 * - URI: ui://previewship/deploy-card
 * - MIME: text/html;profile=mcp-app
 * - 体积 < 32,768 字节，100% 零外链 CDN / 零外部网络请求
 * - 内嵌纯离线 ISO/IEC 18004 SVG 二维码编码器，绝不向外部服务发送 <slug>.previewship.net
 * - 完整实现官方 MCP Apps (2026-01-26) iframe 握手生命周期：
 *   ui/initialize -> 消费 hostCapabilities & hostContext -> ui/notifications/initialized
 *   -> ui/notifications/host-context-changed & ui/notifications/tool-result & ui/open-link
 *   （同时保持向后兼容直接注入 ui/notifications/tool-result 与旧宿主原生链接降级）
 */

export const DEPLOY_CARD_URI = 'ui://previewship/deploy-card';
export const DEPLOY_CARD_MIME_TYPE = 'text/html;profile=mcp-app';

const DEPLOY_CARD_HTML = String.raw`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>PreviewShip Deploy Card</title>
<style>
:root{
  --bg:transparent;--card:#ffffff;--fg:#09090b;--muted:#52525b;--border:rgba(15,23,42,.14);
  --url-bg:rgba(15,23,42,.04);--url-bd:rgba(15,23,42,.1);
  --btn:#09090b;--btn-fg:#ffffff;
  --badge-bg:#f4f4f5;--badge-fg:#52525b;
  --ok-bg:#ecfdf5;--ok-fg:#047857;--ok-bd:#a7f3d0;
  --warn-bg:#fffbeb;--warn-fg:#92400e;--warn-bd:#fcd34d;
  --err-bg:#fef2f2;--err-fg:#b91c1c;--err-bd:#fecaca;
  --sans:-apple-system,BlinkMacSystemFont,"Segoe UI","Inter","PingFang SC",sans-serif;
  --mono:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;
}
@media(prefers-color-scheme:dark){
  :root:not([data-theme="light"]){
    --card:#14171f;--fg:#f4f4f5;--muted:#a1a1aa;--border:rgba(255,255,255,.14);
    --url-bg:rgba(255,255,255,.06);--url-bd:rgba(255,255,255,.14);
    --btn:#ffffff;--btn-fg:#09090b;
    --badge-bg:rgba(255,255,255,.09);--badge-fg:#d4d4d8;
    --ok-bg:rgba(16,185,129,.14);--ok-fg:#6ee7b7;--ok-bd:rgba(16,185,129,.35);
    --warn-bg:rgba(245,158,11,.15);--warn-fg:#fde68a;--warn-bd:rgba(245,158,11,.38);
    --err-bg:rgba(239,68,68,.15);--err-fg:#fca5a5;--err-bd:rgba(239,68,68,.38);
  }
}
:root[data-theme="dark"]{
  --card:#14171f;--fg:#f4f4f5;--muted:#a1a1aa;--border:rgba(255,255,255,.14);
  --url-bg:rgba(255,255,255,.06);--url-bd:rgba(255,255,255,.14);
  --btn:#ffffff;--btn-fg:#09090b;
  --badge-bg:rgba(255,255,255,.09);--badge-fg:#d4d4d8;
  --ok-bg:rgba(16,185,129,.14);--ok-fg:#6ee7b7;--ok-bd:rgba(16,185,129,.35);
  --warn-bg:rgba(245,158,11,.15);--warn-fg:#fde68a;--warn-bd:rgba(245,158,11,.38);
  --err-bg:rgba(239,68,68,.15);--err-fg:#fca5a5;--err-bd:rgba(239,68,68,.38);
}
*{box-sizing:border-box}
body{margin:0;padding:8px;font-family:var(--sans);background:var(--bg);color:var(--fg);line-height:1.45;-webkit-font-smoothing:antialiased}
.card{max-width:560px;margin:0 auto;background:var(--card);border:1px solid var(--border);border-radius:10px;padding:16px;box-shadow:0 8px 24px rgba(0,0,0,.06)}
.top{display:flex;align-items:flex-start;justify-content:space-between;gap:14px}
.main{flex:1;min-width:0}
.chips{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.chip{display:inline-flex;align-items:center;gap:5px;font-family:var(--mono);font-size:11px;font-weight:600;padding:3px 8px;border-radius:999px;border:1px solid transparent}
.chip-ok{background:var(--ok-bg);color:var(--ok-fg);border-color:var(--ok-bd)}
.chip-warn{background:var(--warn-bg);color:var(--warn-fg);border-color:var(--warn-bd)}
.chip-err{background:var(--err-bg);color:var(--err-fg);border-color:var(--err-bd)}
.badge{font-family:var(--mono);font-size:11px;padding:2px 8px;border-radius:999px;background:var(--badge-bg);color:var(--badge-fg);border:1px solid var(--border)}
.url-row{margin-top:10px;display:flex;align-items:center;gap:8px;padding:7px 10px;border-radius:6px;background:var(--url-bg);border:1px solid var(--url-bd);font-family:var(--mono);font-size:12px}
.url-text{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.copy-btn{border:1px solid var(--border);background:var(--card);color:var(--fg);font-size:11.5px;padding:3px 9px;border-radius:999px;cursor:pointer;flex-shrink:0}
.copy-ok{border-color:var(--ok-bd);color:var(--ok-fg);background:var(--ok-bg)}
.copy-err{border-color:var(--err-bd);color:var(--err-fg);background:var(--err-bg)}
.notice{margin-top:10px;padding:7px 10px;border-radius:6px;background:var(--err-bg);color:var(--err-fg);border:1px solid var(--err-bd);font-size:12px;display:none}
.notice.show{display:block}
.meta{margin-top:8px;font-size:12px;color:var(--muted)}
.actions{margin-top:12px;display:flex;flex-wrap:wrap;gap:8px}
.btn{background:var(--btn);color:var(--btn-fg);border:1px solid var(--btn);padding:7px 13px;border-radius:6px;font-size:12.5px;font-weight:500;text-decoration:none;cursor:pointer;display:inline-flex;align-items:center;gap:5px}
.btn-out{background:transparent;color:var(--fg);border:1px solid var(--border);padding:7px 12px;border-radius:6px;font-size:12.5px;text-decoration:none;display:inline-flex;align-items:center;gap:5px}
.qr{width:96px;height:96px;flex-shrink:0;padding:5px;background:#ffffff;border:1px solid rgba(15,23,42,.12);border-radius:8px;display:flex;align-items:center;justify-content:center}
.qr svg{width:100%;height:100%;display:block;shape-rendering:crispEdges}
.claim{margin-top:12px;padding:10px 12px;border-radius:8px;background:var(--warn-bg);color:var(--warn-fg);border:1px solid var(--warn-bd);font-size:12px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.claim-btn{background:#92400e;border:1px solid #92400e;color:#ffffff;padding:6px 11px;border-radius:6px;font-size:12px;font-weight:600;text-decoration:none;white-space:nowrap}
.title{margin:10px 0 6px;font-size:15px;font-weight:600;word-break:break-word}
.desc{margin:0;font-size:12.5px;color:var(--muted)}
.skel-line{height:12px;border-radius:6px;background:var(--url-bg);margin-top:10px}
.skel-w60{width:60%}.skel-w90{width:90%}.skel-w45{width:45%}
</style>
</head>
<body>
<div id="root" class="card" data-card-state="skeleton">
  <span class="chip chip-warn">● WAITING FOR DEPLOYMENT RESULT…</span>
  <div class="skel-line skel-w60"></div>
  <div class="skel-line skel-w90"></div>
  <div class="skel-line skel-w45"></div>
</div>
<script>
(function(){
  /* 离线 ISO/IEC 18004 QR Code (Byte Mode, ECC-L, Version 1-10) SVG 编码器，零外部请求 */
  var EXP=new Uint8Array(512),LOG=new Uint8Array(256);
  for(var x=1,i=0;i<255;i++){EXP[i]=x;LOG[x]=i;x<<=1;if(x&256)x^=285;}
  for(var j=255;j<512;j++)EXP[j]=EXP[j-255];
  function gfMul(a,b){return(a&&b)?EXP[LOG[a]+LOG[b]]:0;}
  function rsGen(deg){
    var g=[1];
    for(var i=0;i<deg;i++){
      var next=new Array(g.length+1).fill(0);
      for(var j=0;j<g.length;j++){next[j]^=g[j];next[j+1]^=gfMul(g[j],EXP[i]);}
      g=next;
    }
    return g;
  }
  function rsEncode(data,ecLen){
    var gen=rsGen(ecLen),rem=new Uint8Array(ecLen);
    for(var i=0;i<data.length;i++){
      var factor=data[i]^rem[0];
      rem.copyWithin(0,1);rem[ecLen-1]=0;
      if(factor){for(var j=0;j<ecLen;j++)rem[j]^=gfMul(gen[j+1],factor);}
    }
    return rem;
  }
  /* Version 1..10 (ECC-L): [totalDataCw, ecPerBlock, [[count, dataCw], ...], alignCenters] */
  var VER=[
    null,
    [19,7,[[1,19]],[]],
    [34,10,[[1,34]],[6,18]],
    [55,15,[[1,55]],[6,22]],
    [80,20,[[1,80]],[6,26]],
    [108,26,[[1,108]],[6,30]],
    [136,18,[[2,68]],[6,34]],
    [156,20,[[2,78]],[6,22,38]],
    [194,24,[[2,97]],[6,24,42]],
    [232,30,[[2,116]],[6,26,46]],
    [274,18,[[2,68],[2,69]],[6,28,50]]
  ];
  function bchFormat(mask){
    var d=(1<<3)|mask,r=d;
    for(var i=0;i<10;i++)r=(r<<1)^(((r>>9)&1)*0x537);
    return((d<<10)|r)^0x5412;
  }
  function bchVersion(ver){
    var r=ver;
    for(var i=0;i<12;i++)r=(r<<1)^(((r>>11)&1)*0x1f25);
    return(ver<<12)|r;
  }
  function encodeQrMatrix(text){
    var bytes=Array.from(new TextEncoder().encode(text));
    var ver=0;
    for(var v=1;v<VER.length;v++){
      var ccBits=v<10?8:16;
      if(4+ccBits+bytes.length*8<=VER[v][0]*8){ver=v;break;}
    }
    if(!ver)return null;
    var spec=VER[ver],capCw=spec[0],ecLen=spec[1],groups=spec[2],align=spec[3];
    var bits=[];
    function pushBits(val,len){for(var b=len-1;b>=0;b--)bits.push((val>>>b)&1);}
    pushBits(4,4);pushBits(bytes.length,ver<10?8:16);
    for(var i=0;i<bytes.length;i++)pushBits(bytes[i],8);
    var maxBits=capCw*8;
    for(var t=0;t<4&&bits.length<maxBits;t++)bits.push(0);
    while(bits.length%8)bits.push(0);
    var dataCw=[];
    for(var k=0;k<bits.length;k+=8){
      var byte=0;for(var b=0;b<8;b++)byte=(byte<<1)|bits[k+b];
      dataCw.push(byte);
    }
    var pads=[0xec,0x11],pi=0;
    while(dataCw.length<capCw){dataCw.push(pads[pi&1]);pi++;}
    var dBlocks=[],eBlocks=[],off=0;
    for(var g=0;g<groups.length;g++){
      for(var c=0;c<groups[g][0];c++){
        var blk=dataCw.slice(off,off+groups[g][1]);off+=groups[g][1];
        dBlocks.push(blk);eBlocks.push(rsEncode(blk,ecLen));
      }
    }
    var cw=[];
    var maxD=Math.max.apply(null,dBlocks.map(function(b){return b.length;}));
    for(var i=0;i<maxD;i++)for(var b=0;b<dBlocks.length;b++)if(i<dBlocks[b].length)cw.push(dBlocks[b][i]);
    for(var i=0;i<ecLen;i++)for(var b=0;b<eBlocks.length;b++)cw.push(eBlocks[b][i]);

    var size=ver*4+17;
    var mat=Array.from({length:size},function(){return new Uint8Array(size);});
    var fn=Array.from({length:size},function(){return new Uint8Array(size);});
    function setFn(r,c,v){if(r>=0&&r<size&&c>=0&&c<size){mat[r][c]=v?1:0;fn[r][c]=1;}}
    function drawFinder(r0,c0){
      for(var dr=-1;dr<=7;dr++)for(var dc=-1;dc<=7;dc++){
        var on=(dr>=0&&dr<=6&&dc>=0&&dc<=6)&&(dr===0||dr===6||dc===0||dc===6||(dr>=2&&dr<=4&&dc>=2&&dc<=4));
        setFn(r0+dr,c0+dc,on?1:0);
      }
    }
    drawFinder(0,0);drawFinder(0,size-7);drawFinder(size-7,0);
    for(var i=8;i<size-8;i++){setFn(6,i,(i&1)===0?1:0);setFn(i,6,(i&1)===0?1:0);}
    for(var a=0;a<align.length;a++)for(var b=0;b<align.length;b++){
      var cr=align[a],cc=align[b];
      if(fn[cr][cc])continue;
      for(var dr=-2;dr<=2;dr++)for(var dc=-2;dc<=2;dc++){
        setFn(cr+dr,cc+dc,Math.max(Math.abs(dr),Math.abs(dc))!==1?1:0);
      }
    }
    /* 预留格式区与版本区 */
    for(var i=0;i<9;i++){if(i!==6){setFn(8,i,0);setFn(i,8,0);}}
    for(var i=0;i<8;i++){setFn(8,size-1-i,0);setFn(size-1-i,8,0);}
    setFn(size-8,8,1);
    if(ver>=7){
      var vbits=bchVersion(ver);
      for(var i=0;i<18;i++){
        var bit=(vbits>>>i)&1,r=Math.floor(i/3),c=size-11+(i%3);
        setFn(r,c,bit);setFn(c,r,bit);
      }
    }
    /* 填充数据码字 */
    var bitIdx=0,totalBits=cw.length*8,up=true;
    for(var col=size-1;col>=1;col-=2){
      if(col===6)col=5;
      for(var step=0;step<size;step++){
        var r=up?(size-1-step):step;
        for(var dx=0;dx<2;dx++){
          var c=col-dx;
          if(fn[r][c])continue;
          var bit=bitIdx<totalBits?((cw[bitIdx>>>3]>>>(7-(bitIdx&7)))&1):0;
          mat[r][c]=bit;bitIdx++;
        }
      }
      up=!up;
    }
    /* 评估 8 种掩码选择最小惩罚分 */
    var bestMask=0,bestScore=1e9,bestGrid=null;
    for(var m=0;m<8;m++){
      var g=mat.map(function(row){return new Uint8Array(row);});
      for(var r=0;r<size;r++)for(var c=0;c<size;c++){
        if(fn[r][c])continue;
        var flip=m===0?(r+c)%2===0:m===1?r%2===0:m===2?c%3===0:m===3?(r+c)%3===0:
          m===4?(Math.floor(r/2)+Math.floor(c/3))%2===0:m===5?((r*c)%2+(r*c)%3)===0:
          m===6?(((r*c)%2+(r*c)%3)%2)===0:(((r+c)%2+(r*c)%3)%2)===0;
        if(flip)g[r][c]^=1;
      }
      var fbits=bchFormat(m);
      for(var i=0;i<=5;i++)g[8][i]=(fbits>>>(14-i))&1;
      g[8][7]=(fbits>>>8)&1;g[8][8]=(fbits>>>7)&1;g[7][8]=(fbits>>>6)&1;
      for(var i=9;i<15;i++)g[14-i][8]=(fbits>>>(14-i))&1;
      for(var i=0;i<8;i++)g[8][size-1-i]=(fbits>>>i)&1;
      for(var i=0;i<7;i++)g[size-7+i][8]=(fbits>>>(14-i))&1;
      var score=0;
      for(var r=0;r<size;r++){
        var run=1;
        for(var c=1;c<size;c++){if(g[r][c]===g[r][c-1])run++;else{if(run>=5)score+=run-2;run=1;}}
        if(run>=5)score+=run-2;
      }
      for(var c=0;c<size;c++){
        var run=1;
        for(var r=1;r<size;r++){if(g[r][c]===g[r-1][c])run++;else{if(run>=5)score+=run-2;run=1;}}
        if(run>=5)score+=run-2;
      }
      for(var r=0;r<size-1;r++)for(var c=0;c<size-1;c++){
        var v0=g[r][c];if(v0===g[r][c+1]&&v0===g[r+1][c]&&v0===g[r+1][c+1])score+=3;
      }
      if(score<bestScore){bestScore=score;bestMask=m;bestGrid=g;}
    }
    return bestGrid;
  }
  function qrSvg(url){
    var grid=encodeQrMatrix(url);
    if(!grid)return '';
    var n=grid.length,q=4,tot=n+q*2,d='';
    for(var r=0;r<n;r++){
      for(var c=0;c<n;c++){
        if(grid[r][c])d+='M'+(c+q)+','+(r+q)+'h1v1h-1z';
      }
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+tot+' '+tot+'" role="img" aria-label="QR code for preview URL"><rect width="'+tot+'" height="'+tot+'" fill="#fff"/><path d="'+d+'" fill="#09090b"/></svg>';
  }
  function esc(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
  /* 仅放行 http:// 与 https:// 安全协议 URL，并保留标准无尾斜杠写法以精确匹配预览/认领地址 */
  function safeExternalUrl(url){
    if(typeof url!=='string')return '';
    var trimmed=url.trim();
    if(!trimmed)return '';
    try{
      var u=new URL(trimmed);
      if(u.protocol!=='https:'&&u.protocol!=='http:')return '';
      var normalized=u.toString();
      return(trimmed===normalized||trimmed+'/'===normalized)?trimmed:normalized;
    }catch(_){
      return '';
    }
  }
  function safeHref(url){
    return safeExternalUrl(url)||'#';
  }
  /* 真实复制文本：优先 Clipboard API，失败后回退 textarea + execCommand，两者均失败返回 false */
  function copyText(text){
    var value=String(text==null?'':text);
    function fallbackCopy(){
      if(!document||typeof document.createElement!=='function'||!document.body)return false;
      var ta=null;
      try{
        ta=document.createElement('textarea');
        ta.value=value;
        if(typeof ta.setAttribute==='function')ta.setAttribute('readonly','');
        if(ta.style){
          ta.style.position='fixed';
          ta.style.top='0';
          ta.style.left='-9999px';
          ta.style.opacity='0';
          ta.style.pointerEvents='none';
        }
        document.body.appendChild(ta);
        if(typeof ta.focus==='function')ta.focus();
        if(typeof ta.select==='function')ta.select();
        if(typeof ta.setSelectionRange==='function')ta.setSelectionRange(0,value.length);
        return typeof document.execCommand==='function'&&Boolean(document.execCommand('copy'));
      }catch(_){
        return false;
      }finally{
        if(ta&&ta.parentNode&&typeof ta.parentNode.removeChild==='function'){
          ta.parentNode.removeChild(ta);
        }
      }
    }
    if(navigator&&navigator.clipboard&&typeof navigator.clipboard.writeText==='function'){
      try{
        return Promise.resolve(navigator.clipboard.writeText(value)).then(
          function(){return true;},
          function(){return fallbackCopy();}
        );
      }catch(_){
        return Promise.resolve(fallbackCopy());
      }
    }
    return Promise.resolve(fallbackCopy());
  }
  function fmtSize(bytes){
    if(typeof bytes!=='number'||!isFinite(bytes)||bytes<=0)return '';
    if(bytes<1024*1024)return Math.max(1,Math.round(bytes/1024))+' KB';
    return(bytes/1024/1024).toFixed(1)+' MB';
  }
  function parseTextFallback(text,isError){
    var out={success:!isError};
    if(!text)return out;
    var pUrl=/Preview URL:\s*(https?:\/\/\S+)/i.exec(text);if(pUrl)out.previewUrl=pUrl[1];
    var cUrl=/Claim URL:\s*(https?:\/\/\S+)/i.exec(text);if(cUrl){out.claimUrl=cUrl[1];out.isGuest=true;}
    var exp=/Expires at:\s*([^\n]+)/i.exec(text);if(exp)out.expiresAt=exp[1].trim();
    var acc=/Access:\s*([A-Z]+)/i.exec(text);if(acc)out.visibility=acc[1].toUpperCase();
    var files=/Files:\s*(\d+)/i.exec(text);if(files)out.fileCount=Number(files[1]);
    var code=/Code:\s*([A-Z0-9_]+)/i.exec(text);
    var fail=/Deployment failed:\s*([^\n]+)/i.exec(text);
    if(isError||code||fail){
      out.success=false;
      out.error={code:code?code[1]:'DEPLOY_FAILED',message:fail?fail[1].trim():text.split('\n')[0]};
    }
    if(/safety recheck|review in progress|CONTENT_RISK_RECHECK_PENDING/i.test(text)){
      out.status='BLOCKED';
      out.error=out.error||{code:'CONTENT_RISK_RECHECK_PENDING',message:'Automated safety review in progress.'};
    }
    return out;
  }
  function render(data){
    var root=document.getElementById('root');
    if(!data||typeof data!=='object')return;
    var errCode=data.error&&data.error.code?String(data.error.code):'';
    var risk=data.contentRisk||null;
    var isRecheckPending=(data.status==='BLOCKED'&&errCode==='CONTENT_RISK_RECHECK_PENDING')||
      (!data.success&&risk&&['PENDING','CHECKING','RETRYING'].indexOf(risk.status)>=0);
    var isRiskBlocked=!data.success&&(data.status==='BLOCKED'||errCode==='CONTENT_RISK_HIGH'||(risk&&risk.decision==='HOLD'));

    if(isRecheckPending){
      root.setAttribute('data-card-state','risk-pending');
      var host=data.previewUrl?esc(data.previewUrl.replace(/^https?:\/\//,'')):(data.projectName?esc(data.projectName):'Preview deployment');
      root.innerHTML=
        '<span class="chip chip-warn">● AUTOMATED SAFETY REVIEW IN PROGRESS</span>'+
        '<div class="title">'+host+'</div>'+
        '<p class="desc">Access is temporarily paused while automated safety verification completes (~15–60s). No re-upload is needed.</p>';
      return;
    }

    if(isRiskBlocked){
      root.setAttribute('data-card-state','risk-blocked');
      var reason=(data.error&&data.error.message)||'Access to this preview has been restricted by automated safety review.';
      root.innerHTML=
        '<span class="chip chip-err">● PREVIEW ACCESS RESTRICTED</span>'+
        '<div class="title">'+esc(errCode||'CONTENT_RISK_HIGH')+'</div>'+
        '<p class="desc">'+esc(reason)+'</p>';
      return;
    }

    if(!data.success||!data.previewUrl){
      root.setAttribute('data-card-state','error');
      var code=errCode||'DEPLOY_FAILED';
      var msg=(data.error&&data.error.message)||'Deployment failed. Check the output and retry.';
      var heading=code==='UNBUILT_SOURCE'||code==='MISSING_ENTRY_FILE'?'Build output required before deploy':
        code==='ZIP_TOO_LARGE'?'Upload exceeds size limit':'Deployment could not complete';
      root.innerHTML=
        '<span class="chip chip-err">● DEPLOY FAILED · '+esc(code)+'</span>'+
        '<div class="title">'+esc(heading)+'</div>'+
        '<p class="desc">'+esc(msg)+'</p>';
      return;
    }

    var isGuest=Boolean(data.isGuest);
    var isPwd=data.visibility==='PASSWORD';
    root.setAttribute('data-card-state',isGuest?'guest-ready':(isPwd?'auth-password-ready':'auth-public-ready'));
    var badgeText=isGuest?'24H GUEST · PUBLIC':(isPwd?'PERSISTENT · PASSWORD PROTECTED':'PERSISTENT · PUBLIC');
    var metaParts=[];
    if(typeof data.fileCount==='number'&&data.fileCount>0)metaParts.push(data.fileCount+' files');
    var sz=fmtSize(data.zipSizeBytes);if(sz)metaParts.push(sz);
    metaParts.push('Scan QR to test on mobile');
    var previewHref=safeHref(data.previewUrl);
    var claimHref=safeExternalUrl(data.claimUrl);
    var reviewHref=data.deploymentId?'https://previewship.com/deploy?deploymentId='+encodeURIComponent(String(data.deploymentId)):'https://previewship.com';

    root.innerHTML=
      '<div class="top">'+
        '<div class="main">'+
          '<div class="chips">'+
            '<span class="chip chip-ok">● LIVE PREVIEW</span>'+
            '<span class="badge">'+esc(badgeText)+'</span>'+
          '</div>'+
          '<div class="url-row">'+
            '<span class="url-text" title="'+esc(data.previewUrl)+'">'+esc(data.previewUrl)+'</span>'+
            '<button type="button" id="copy-url-btn" class="copy-btn" aria-live="polite">Copy</button>'+
          '</div>'+
          '<div class="meta">'+esc(metaParts.join(' · '))+'</div>'+
          '<div class="actions">'+
            '<a class="btn" data-external-link="1" href="'+esc(previewHref)+'" target="_blank" rel="noopener noreferrer">Open Preview ↗</a>'+
            (!isGuest?'<a class="btn-out" data-external-link="1" href="'+esc(reviewHref)+'" target="_blank" rel="noopener noreferrer">Review Feedback &amp; Capsule</a>':'')+
          '</div>'+
        '</div>'+
        '<div class="qr" title="Offline SVG QR">'+qrSvg(data.previewUrl)+'</div>'+
      '</div>'+
      (isGuest&&claimHref?
        '<div class="claim">'+
          '<span><strong>Expires in 24h.</strong> Claim to keep this URL permanently, add a password, or enable client review notifications.</span>'+
          '<a class="claim-btn" data-external-link="1" href="'+esc(claimHref)+'" target="_blank" rel="noopener noreferrer">Claim Project →</a>'+
        '</div>':'')+
      '<div id="card-notice" class="notice" role="status" aria-live="polite"></div>';

    /* 为卡片内所有外链 CTA 绑定统一点击拦截：支持 openLinks 的宿主走 ui/open-link，旧宿主保持原生 target="_blank" 降级 */
    if(typeof root.querySelectorAll==='function'){
      var extLinks=root.querySelectorAll('a[data-external-link]');
      for(var li=0;li<extLinks.length;li++){
        (function(anchor){
          if(!anchor||typeof anchor.addEventListener!=='function')return;
          anchor.addEventListener('click',function(ev){
            var rawHref=typeof anchor.getAttribute==='function'?anchor.getAttribute('href'):anchor.href;
            var safeUrl=safeExternalUrl(rawHref);
            if(!safeUrl){
              if(ev&&typeof ev.preventDefault==='function')ev.preventDefault();
              showNotice('Blocked unsupported link protocol.');
              return;
            }
            if(supportsHostOpenLinks()){
              if(ev&&typeof ev.preventDefault==='function')ev.preventDefault();
              requestHostOpenLink(safeUrl);
            }
          });
        })(extLinks[li]);
      }
    }

    var copyBtn=document.getElementById('copy-url-btn');
    if(copyBtn&&typeof copyBtn.addEventListener==='function'){
      var copyTimer=null;
      copyBtn.addEventListener('click',function(){
        if(copyTimer&&typeof clearTimeout==='function'){clearTimeout(copyTimer);copyTimer=null;}
        copyText(data.previewUrl).then(function(ok){
          if(ok){
            copyBtn.textContent='Copied ✓';
            copyBtn.className='copy-btn copy-ok';
            if(typeof copyBtn.setAttribute==='function')copyBtn.setAttribute('data-copy-state','copied');
            copyTimer=setTimeout(function(){
              copyBtn.textContent='Copy';
              copyBtn.className='copy-btn';
              if(typeof copyBtn.removeAttribute==='function')copyBtn.removeAttribute('data-copy-state');
              copyTimer=null;
            },1500);
          }else{
            copyBtn.textContent='Copy failed';
            copyBtn.className='copy-btn copy-err';
            if(typeof copyBtn.setAttribute==='function')copyBtn.setAttribute('data-copy-state','failed');
            copyTimer=setTimeout(function(){
              copyBtn.textContent='Copy';
              copyBtn.className='copy-btn';
              if(typeof copyBtn.removeAttribute==='function')copyBtn.removeAttribute('data-copy-state');
              copyTimer=null;
            },2000);
          }
        });
      });
    }
  }
  /* 切换浅色/深色主题属性 */
  function applyTheme(theme){
    if(theme==='dark'||theme==='light'){
      document.documentElement.setAttribute('data-theme',theme);
    }
  }
  /* 消费宿主下发的 hostContext（同步浅色/深色主题与展示模式，零外链注入） */
  function applyHostContext(ctx){
    if(!ctx||typeof ctx!=='object')return;
    if(ctx.theme)applyTheme(ctx.theme);
    if(typeof ctx.displayMode==='string')document.documentElement.setAttribute('data-display-mode',ctx.displayMode);
  }
  var inIframe=Boolean(window.parent&&window.parent!==window);
  var INIT_ID=1;
  var reqSeq=INIT_ID;
  var initialized=false;
  var hostCapabilities=null;
  var pendingOpenLinks={};
  var noticeTimer=null;
  /* 生成单调递增的 JSON-RPC 请求 ID（从 2 起，避免与 INIT_ID 冲突） */
  function nextId(){
    reqSeq+=1;
    return reqSeq;
  }
  function postToHost(payload){
    if(inIframe)window.parent.postMessage(payload,'*');
  }
  /* 按 MCP Apps 2026-01-26 规范判断当前已握手宿主是否声明支持 openLinks */
  function supportsHostOpenLinks(){
    return Boolean(inIframe&&initialized&&hostCapabilities&&hostCapabilities.openLinks);
  }
  /* 展示轻量非阻塞错误提示（用于 ui/open-link 被宿主拒绝或失败场景） */
  function showNotice(text){
    var el=document.getElementById('card-notice');
    if(!el)return;
    if(noticeTimer&&typeof clearTimeout==='function'){clearTimeout(noticeTimer);noticeTimer=null;}
    el.textContent=text;
    el.className='notice show';
    if(typeof setTimeout==='function'){
      noticeTimer=setTimeout(function(){
        el.textContent='';
        el.className='notice';
        noticeTimer=null;
      },4000);
    }
  }
  function clearNotice(){
    var el=document.getElementById('card-notice');
    if(noticeTimer&&typeof clearTimeout==='function'){clearTimeout(noticeTimer);noticeTimer=null;}
    if(el){el.textContent='';el.className='notice';}
  }
  /* 向宿主发送 JSON-RPC 2.0 ui/open-link 请求并登记待追踪响应 */
  function requestHostOpenLink(url){
    var safeUrl=safeExternalUrl(url);
    if(!safeUrl)return;
    clearNotice();
    var id=nextId();
    pendingOpenLinks[id]=safeUrl;
    postToHost({jsonrpc:'2.0',id:id,method:'ui/open-link',params:{url:safeUrl}});
  }
  /* 监听 MCP Apps JSON-RPC 2.0 握手响应、ui/open-link 响应、宿主上下文变更与工具执行结果通知 */
  window.addEventListener('message',function(ev){
    var msg=ev&&ev.data;
    if(!msg||typeof msg!=='object')return;
    /* 握手第二步：收到对应 id 的 ui/initialize 宿主响应后记录 hostCapabilities、消费 hostContext 并回发 ui/notifications/initialized */
    if(inIframe&&!initialized&&msg.id===INIT_ID&&msg.result&&typeof msg.result==='object'){
      if(ev.source&&ev.source!==window.parent)return;
      initialized=true;
      hostCapabilities=msg.result.hostCapabilities&&typeof msg.result.hostCapabilities==='object'?msg.result.hostCapabilities:{};
      if(msg.result.hostContext)applyHostContext(msg.result.hostContext);
      postToHost({jsonrpc:'2.0',method:'ui/notifications/initialized',params:{}});
      return;
    }
    /* 处理宿主对 ui/open-link 的响应（兼容 JSON-RPC error 与 result.isError 两种失败形态） */
    if(inIframe&&msg.id!==undefined&&Object.prototype.hasOwnProperty.call(pendingOpenLinks,msg.id)){
      if(ev.source&&ev.source!==window.parent)return;
      delete pendingOpenLinks[msg.id];
      var failed=Boolean(msg.error||(msg.result&&msg.result.isError));
      if(failed){
        var errText=(msg.error&&typeof msg.error.message==='string'&&msg.error.message)||
          (msg.result&&typeof msg.result.message==='string'&&msg.result.message)||'';
        showNotice(errText?('Unable to open link: '+errText):'Unable to open link in host. Copy the URL above instead.');
      }else{
        clearNotice();
      }
      return;
    }
    /* 动态响应宿主主题与上下文变更 */
    if(msg.method==='ui/notifications/host-context-changed'&&msg.params){
      applyHostContext(msg.params);
      return;
    }
    /* 响应宿主卸载前确认请求 */
    if(msg.method==='ui/resource-teardown'&&msg.id!==undefined){
      postToHost({jsonrpc:'2.0',id:msg.id,result:{}});
      return;
    }
    /* 渲染工具执行结果（优先 structuredContent，回退文本解析；兼容直接注入通知） */
    if(msg.method==='ui/notifications/tool-result'&&msg.params){
      var p=msg.params;
      if(p.theme)applyTheme(p.theme);
      if(p.structuredContent&&typeof p.structuredContent==='object'){
        render(p.structuredContent);
        return;
      }
      var text=Array.isArray(p.content)&&p.content[0]&&typeof p.content[0].text==='string'?p.content[0].text:'';
      render(parseTextFallback(text,Boolean(p.isError)));
    }
  });
  /* 握手第一步：处于宿主 iframe 内时主动向 window.parent 发送官方 MCP Apps ui/initialize 请求 */
  if(inIframe){
    postToHost({
      jsonrpc:'2.0',
      id:INIT_ID,
      method:'ui/initialize',
      params:{
        protocolVersion:'2026-01-26',
        appInfo:{name:'previewship-deploy-card',version:'1.2.0'},
        appCapabilities:{availableDisplayModes:['inline']}
      }
    });
  }
})();
</script>
</body>
</html>
`;

/** 返回 ui://previewship/deploy-card 静态自包含 HTML（保证严格 < 32,768 字节） */
export function getDeployCardHtml(): string {
  return DEPLOY_CARD_HTML;
}
