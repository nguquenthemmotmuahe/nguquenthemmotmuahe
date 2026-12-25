import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, access } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import * as icons from 'simple-icons';
import subsetFont from 'subset-font';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const path = (...parts) => resolve(root, ...parts);
const cfg = JSON.parse(await readFile(path('profile/config.json'), 'utf8'));
const font = await readFile(path('profile/fonts/JetBrainsMono-Regular.ttf'));
const cardsDir = path('profile/cards');
await mkdir(cardsDir, { recursive: true });
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const hash = value => createHash('sha1').update(String(value)).digest('hex').slice(0, 7);
const seed = value => parseInt(hash(value), 16) / 0xfffffff;
const fmt = n => Number(n).toLocaleString('en-US');
const exists = async p => access(p).then(() => true, () => false);
const dateShift = (date, days) => new Date(Date.parse(date + 'T00:00:00Z') + days * 86400000).toISOString().slice(0,10);
const dateLabel = date => date ? new Date(date + 'T00:00:00Z').toLocaleDateString('en-US', { month:'short', day:'numeric', timeZone:'UTC' }) : '—';
const mon = date => new Date(date + 'T00:00:00Z').toLocaleDateString('en-US', { month:'short', timeZone:'UTC' });
if (!/^[A-Z0-9]{1,8}$/.test(cfg.shortName)) throw new Error('shortName must be 1–8 uppercase A–Z or numeric characters.');
if (cfg.stack.length > 16 || cfg.projects.length !== 4 || cfg.links.length !== 4) throw new Error('Configure up to 16 stack tools, exactly 4 projects and exactly 4 links.');
const safeUrl = value => {
  if (!value) return null;
  const u = new URL(value);
  if (!['https:', 'mailto:'].includes(u.protocol)) throw new Error('Only https and mailto links are allowed.');
  return u.href;
};
for (const p of cfg.projects) safeUrl(p.link);
for (const l of cfg.links) safeUrl(l.url);

// This fixture is deliberately artificial. It is stable and every card that uses it is marked.
function sampleData() {
  const to = '2026-12-25', from = dateShift(to, -364);
  const days = Array.from({ length:365 }, (_, i) => {
    const date = dateShift(from, i);
    const r = seed(date);
    const contributionCount = (i >= 180 && i <= 199) || i >= 359 ? 1 + Math.floor(r * 6) : r > .62 ? 1 + Math.floor(r * 12) : 0;
    return { date, contributionCount, weekday: new Date(date + 'T00:00:00Z').getUTCDay() };
  });
  const totalContributions = days.reduce((n, d) => n+d.contributionCount, 0);
  return { schema:1, login:cfg.username, sample:true, period:{from,to}, days, totalContributions,
    stats:{ commits:totalContributions-52, prs:32, issues:20, stars:14, repos:8, followers:12 },
    languages:[{name:'Python',bytes:440},{name:'C',bytes:255},{name:'JavaScript',bytes:155},{name:'Shell',bytes:80},{name:'Assembly',bytes:45},{name:'Other',bytes:25}] };
}
let data;
try {
  data = JSON.parse(await readFile(path('profile/data/github.json'), 'utf8'));
  if (data.schema !== 1 || data.login.toLowerCase() !== cfg.username.toLowerCase() || !Array.isArray(data.days) || !Array.isArray(data.languages) ||
      !data.period?.from || !data.period?.to || !data.stats || Object.values(data.stats).some(n => !Number.isFinite(n) || n < 0) ||
      data.days.some(d => !/^\d{4}-\d{2}-\d{2}$/.test(d.date) || !Number.isFinite(d.contributionCount) || d.contributionCount < 0)) throw new Error('Invalid cache');
} catch (err) {
  console.log('No usable GitHub data cache. Rendering visibly labeled sample data.');
  data = sampleData();
}
const sample = data.sample === true;

// Seven accent shades. Edge-connected, very uniform plain backgrounds are left as empty cells.
async function portraitPixels() {
  const cached = path('profile/data/avatar.jpg');
  const fallback = path(cfg.avatar.fallback);
  const source = cfg.avatar.source === 'github' && await exists(cached) ? cached : fallback;
  if (!await exists(source)) return null;
  let img = sharp(source).rotate().flatten({ background:'#101820' }).removeAlpha().toColourspace('srgb');
  const meta = await img.metadata();
  const crop = cfg.avatar.crop;
  if (crop) {
    const left = Math.max(0, Math.min(meta.width-1, Math.round(meta.width*crop.left)));
    const top = Math.max(0, Math.min(meta.height-1, Math.round(meta.height*crop.top)));
    const width = Math.max(1, Math.min(meta.width-left, Math.round(meta.width*crop.width)));
    const height = Math.max(1, Math.min(meta.height-top, Math.round(meta.height*crop.height)));
    img = img.extract({ left,top,width,height });
  }
  const { data:rgb, info } = await img.resize(40,40,{fit:'cover',position:'attention'}).raw().toBuffer({resolveWithObject:true});
  const pixels = Array.from({length:1600}, (_,i) => Array.from(rgb.subarray(i*info.channels,i*info.channels+3)));
  const luminance = p => .2126*p[0]+.7152*p[1]+.0722*p[2];
  const border = pixels.filter((_,i) => i<40 || i>=1560 || i%40===0 || i%40===39);
  const bg = [0,1,2].map(c => border.map(p=>p[c]).sort((a,b)=>a-b)[Math.floor(border.length/2)]);
  const distance = p => Math.hypot(p[0]-bg[0],p[1]-bg[1],p[2]-bg[2]);
  const plain = border.filter(p=>distance(p)<25).length/border.length > .76;
  const empty = new Set();
  if (plain) {
    const queue = pixels.map((_,i)=>i).filter(i=>i<40 || i>=1560 || i%40===0 || i%40===39);
    for (let q=0;q<queue.length;q++) {
      const i=queue[q];
      if (empty.has(i)||distance(pixels[i])>32) continue;
      empty.add(i);
      if(i%40>0)queue.push(i-1);
      if(i%40<39)queue.push(i+1);
      if(i>=40)queue.push(i-40);
      if(i<1560)queue.push(i+40);
    }
  }
  const lums=pixels.map(luminance).sort((a,b)=>a-b);
  const lo=lums[64],hi=Math.max(lo+25,lums[1535]);
  return pixels.map((p,i)=>empty.has(i)?0:Math.max(1,Math.min(6,Math.round(Math.pow(Math.max(0,Math.min(1,(luminance(p)-lo)/(hi-lo))),.78)*5)+1)));
}
let portrait;
try { portrait = await portraitPixels(); } catch (e) { console.warn('Avatar could not be decoded:', e.message); portrait = null; }

// SVG building helpers. Each text node contributes its glyphs to that card's embedded font.
const fontCache = new Map();
const animation = `
@keyframes build{0%{opacity:0;transform:scale(.18)}8%{opacity:1;transform:scale(1.06)}12%,84%{opacity:1;transform:scale(1)}94%,100%{opacity:0;transform:scale(.24)}}
@keyframes flip{0%{opacity:0;transform:scaleX(.02)}8%{opacity:1;transform:scaleX(1.07)}12%,84%{opacity:1;transform:scaleX(1)}94%,100%{opacity:0;transform:scaleX(.03)}}
@keyframes drop{0%{opacity:0;transform:translateY(-22px)}10%,84%{opacity:1;transform:translateY(0)}94%,100%{opacity:0;transform:translateY(15px)}}
@keyframes draw{0%{stroke-dashoffset:var(--len)}16%,84%{stroke-dashoffset:0}94%,100%{stroke-dashoffset:var(--len)}}
@keyframes sweep{0%,18%,100%{opacity:0}22%{opacity:.85}29%{opacity:0}}
@keyframes reveal{0%,4%{opacity:0}13%,84%{opacity:1}94%,100%{opacity:0}}
.pop,.flip,.drop,.reveal{transform-box:fill-box;transform-origin:center;animation-duration:12s;animation-delay:var(--d,0s);animation-timing-function:cubic-bezier(.22,.7,.35,1);animation-iteration-count:infinite;animation-fill-mode:backwards}
.pop{animation-name:build}.flip{animation-name:flip}.drop{animation-name:drop}.reveal{animation-name:reveal}.branch{animation:draw 12s linear infinite;stroke-dasharray:var(--len);stroke-dashoffset:0}
.sweep{opacity:0;animation:sweep 12s linear infinite;animation-delay:var(--d,0s)}
@media(prefers-reduced-motion:reduce){.pop,.flip,.drop,.reveal,.branch,.sweep{animation:none!important;opacity:1;transform:none;stroke-dashoffset:0}.sweep{opacity:0}}
`;
const fmtDelay = n => Math.min(2.2, Math.max(0,n)).toFixed(3)+'s';
const group = (markup,delay=0,klass='pop') => '<g class="'+klass+'" style="--d:'+fmtDelay(delay)+'">'+markup+'</g>';
const rect = (x,y,w,h,fill,extra='') => '<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" fill="'+fill+'" '+extra+'/>';
const sq = (x,y,size,fill,delay=null,rx=1.6,klass='pop') => (delay===null?'': '<g class="'+klass+'" style="--d:'+fmtDelay(delay)+'">')+rect(x,y,size,size,fill,'rx="'+rx+'"')+(delay===null?'':'</g>');
const line = (x,y,x2,y2,color,width=1,extra='') => '<path d="M'+x+' '+y+'L'+x2+' '+y2+'" fill="none" stroke="'+color+'" stroke-width="'+width+'" '+extra+'/>';
const wrap = (s,max) => {
  const out=[]; let g='';
  for (const raw of String(s).split(/\s+/)) {
    let words=raw.length>max?raw.match(new RegExp('.{1,'+max+'}','gu')):[raw];
    for (const w of words) { if(g && g.length+1+w.length>max){out.push(g);g='';} g+=(g?' ':'')+w; }
  }
  if(g)out.push(g);return out;
};
const trim = (s,n) => s.length>n?s.slice(0,n-1)+'…':s;
function fallbackIcon(name) {
  const shapes = {
    cpu:'M5 5h14v14H5zM9 9h6v6H9zM8 2v3M12 2v3M16 2v3M8 19v3M12 19v3M16 19v3M2 8h3M2 12h3M2 16h3M19 8h3M19 12h3M19 16h3',
    terminal:'M3 4h18v16H3zM7 9l4 3-4 3M13 15h4',
    debug:'M7 7h10v10H7zM9 4l3 3 3-3M12 7v10M3 9h4M17 9h4M3 15h4M17 15h4M5 20l3-3M19 20l-3-3',
    ida:'M4 19V5h4v14M11 5h5l4 4v6l-4 4h-5zM13 8v8',
    ghidra:'M4 20l2-9 6-7 7 3-3 3 4 3-8 2 2 5M11 8h1M7 16l-3-1',
    code:'M8 6L2 12l6 6m8-12 6 6-6 6m-2-14-4 16',
    mail:'M2 5h20v14H2zM2 6l10 8L22 6',
    siLinkedin:'M3 3h18v18H3zM7 10v7M7 7v.1M11 17v-7m0 3c0-4 6-4 6 0v4',
    siVisualstudiocode:'M3 7l4-3 13 13v4l-4-1L3 7zm0 10 4 3L20 7V3l-4 1L3 17z'
  };
  return shapes[name] || 'M3 4h18v16H3zM7 9l4 3-4 3M13 15h4';
}
function logo(name,x,y,size,color) {
  const icon = icons[name];
  const markup = icon?.path
    ? '<path d="'+esc(icon.path)+'" fill="'+color+'"/>'
    : '<path d="'+fallbackIcon(name)+'" fill="none" stroke="'+color+'" stroke-width="1.5" stroke-linecap="square" stroke-linejoin="miter"/>';
  return '<g transform="translate('+x+' '+y+') scale('+(size/24)+')">'+markup+'</g>';
}
class Card {
  constructor(w,h,t,title,desc='') {
    this.w=w;this.h=h;this.t=t;this.title=title;this.desc=desc;this.glyphs=new Set([...title,...desc]);this.body=[];
  }
  add(...markup) { this.body.push(...markup); }
  text(x,y,s,size=23,options={}) {
    s=String(s);for(const c of s)this.glyphs.add(c);
    return '<text x="'+x+'" y="'+y+'" font-family="JetBrainsMono, Consolas, Courier New, monospace" font-size="'+size+'" fill="'+(options.color||this.t.text)+'" text-anchor="'+(options.anchor||'start')+'"'+(options.weight?' font-weight="'+options.weight+'"':'')+(options.extra?' '+options.extra:'')+'>'+esc(s)+'</text>';
  }
  label(x,y,s,anchor='start') { return this.text(x,y,s,18,{color:this.t.secondary,anchor,extra:'letter-spacing="1.1"'}); }
  titleBar(title, right='') {
    this.add(sq(24,24,12,this.t.accent),sq(40,24,12,this.t.signal),this.text(65,38,title,24,{color:this.t.accent,weight:700}));
    if(right)this.add(this.label(this.w-25,37,right,'end'));
    this.add(line(24,52,this.w-24,52,this.t.border,1));
  }
  sampleMark() { if(sample)this.add(this.text(this.w-23,this.h-17,'Sample data',17,{color:this.t.signal,anchor:'end'})); }
  async svg() {
    const subset = [...this.glyphs].sort().join('');
    if(!fontCache.has(subset))fontCache.set(subset,Buffer.from(await subsetFont(font,subset,{targetFormat:'woff'})).toString('base64'));
    const f = fontCache.get(subset), {w,h,t}=this;
    const css = '@font-face{font-family:JetBrainsMono;src:url(data:font/woff;base64,'+f+') format("woff");font-style:normal;font-weight:normal}'+animation;
    const frame = rect(1,1,w-2,h-2,t.card,'stroke="'+t.border+'" stroke-width="2"')+
      rect(1,1,Math.min(108,w*.26),3,t.accent)+rect(w-83,h-4,82,3,t.signal)+
      '<path d="M'+(w-23)+' 1H'+(w-1)+'V23 M1 '+(h-23)+'V'+(h-1)+'H23" fill="none" stroke="'+t.accent+'" stroke-width="2"/>';
    return '<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'" viewBox="0 0 '+w+' '+h+'" role="img" aria-labelledby="title desc"><title id="title">'+esc(this.title)+'</title><desc id="desc">'+esc(this.desc)+'</desc><style><![CDATA['+css+']]></style>'+frame+this.body.join('')+'</svg>\n';
  }
}

// 5x7 pixel alphabet (including digits for config changes).
const pixelFont = {
 A:['01110','10001','10001','11111','10001','10001','10001'],B:['11110','10001','10001','11110','10001','10001','11110'],
 C:['01111','10000','10000','10000','10000','10000','01111'],D:['11110','10001','10001','10001','10001','10001','11110'],
 E:['11111','10000','10000','11110','10000','10000','11111'],F:['11111','10000','10000','11110','10000','10000','10000'],
 G:['01111','10000','10000','10111','10001','10001','01111'],H:['10001','10001','10001','11111','10001','10001','10001'],
 I:['11111','00100','00100','00100','00100','00100','11111'],J:['00111','00010','00010','00010','10010','10010','01100'],
 K:['10001','10010','10100','11000','10100','10010','10001'],L:['10000','10000','10000','10000','10000','10000','11111'],
 M:['10001','11011','10101','10101','10001','10001','10001'],N:['10001','11001','10101','10011','10001','10001','10001'],
 O:['01110','10001','10001','10001','10001','10001','01110'],P:['11110','10001','10001','11110','10000','10000','10000'],
 Q:['01110','10001','10001','10001','10101','10010','01101'],R:['11110','10001','10001','11110','10100','10010','10001'],
 S:['01111','10000','10000','01110','00001','00001','11110'],T:['11111','00100','00100','00100','00100','00100','00100'],
 U:['10001','10001','10001','10001','10001','10001','01110'],V:['10001','10001','10001','10001','10001','01010','00100'],
 W:['10001','10001','10001','10101','10101','10101','01010'],X:['10001','10001','01010','00100','01010','10001','10001'],
 Y:['10001','10001','01010','00100','00100','00100','00100'],Z:['11111','00001','00010','00100','01000','10000','11111'],
 0:['01110','10001','10011','10101','11001','10001','01110'],1:['00100','01100','00100','00100','00100','00100','01110'],
 2:['01110','10001','00001','00010','00100','01000','11111'],3:['11110','00001','00001','01110','00001','00001','11110'],
 4:['00010','00110','01010','10010','11111','00010','00010'],5:['11111','10000','10000','11110','00001','00001','11110'],
 6:['01110','10000','10000','11110','10001','10001','01110'],7:['11111','00001','00010','00100','01000','01000','01000'],
 8:['01110','10001','10001','01110','10001','10001','01110'],9:['01110','10001','10001','01111','00001','00001','01110']
};

function header(t) {
  const c = new Card(1280,420,t,cfg.name+' — '+cfg.role,cfg.subtitle+'; '+cfg.location);
  c.add(c.label(34,30,'PROFILE / 01'),c.label(1245,30,'GITHUB://'+cfg.username,'end'));
  c.add(rect(30,44,350,350,t.panel,'stroke="'+t.border+'"'),line(400,48,400,394,t.border,2));
  if(portrait) {
    for(let i=0;i<1600;i++){
      const x=i%40,y=Math.floor(i/40),v=portrait[i];
      c.add(sq(38+x*8.35,52+y*8.35,7.2,t.portrait[v],v===0?null:(x+y)*.018,1.3));
    }
  } else {
    for(let y=0;y<40;y++)for(let x=0;x<40;x++)c.add(sq(38+x*8.35,52+y*8.35,7.2,t.squares[0],null,1.3));
    c.add(c.text(205,226,'AVATAR PENDING',19,{color:t.secondary,anchor:'middle'}));
  }
  const startX=429, startY=82, cols=cfg.shortName.length*6-1, pitch=Math.min(26,Math.floor(810/cols)), cell=pitch-4;
  for(let row=0;row<7;row++)for(let col=0;col<cols;col++){
    const letter=Math.floor(col/6), index=col%6;
    const on=index<5 && pixelFont[cfg.shortName[letter]][row][index]==='1';
    const x=startX+col*pitch,y=startY+row*pitch;
    const density=seed('matrix:'+row+':'+col)<.78?0:1;
    c.add(sq(x,y,cell,t.squares[density],null,1.6));
    if(on){
      c.add(sq(x,y,cell,t.accent,.12+col*.028+row*.016,1.6));
      c.add('<g class="sweep" style="--d:'+fmtDelay(col*.022)+'">'+rect(x,y,cell,cell,t.signal,'rx="1.6"')+'</g>');
    }
  }
  const nameBottom=startY+pitch*7;
  c.add(c.text(startX,nameBottom+25,cfg.name,25,{weight:700}));
  const lines=wrap(cfg.role,62).slice(0,2);
  lines.forEach((s,i)=>c.add(c.text(startX,nameBottom+61+i*27,s,22)));
  const subtitleY=nameBottom+61+(lines.length-1)*27+31;
  c.add(c.text(startX,subtitleY,trim(cfg.subtitle,65),19,{color:t.signal}));
  c.add(c.label(startX,391,'[ '+cfg.location+' ]'),sq(1215,375,13,t.signal,.8),sq(1233,375,13,t.accent,1));
  return c;
}
function about(t) {
  const entries=[...cfg.about].sort((a,b)=>b.date.localeCompare(a.date));
  const c=new Card(1280,101+entries.length*58,t,'About — git log --graph',entries.map(x=>x.date+' '+x.message).join('; '));
  c.titleBar('git log --graph --oneline','main / recent commits');
  const bottom=83+(entries.length-1)*58;
  c.add(line(36,83,36,bottom,t.signal,2,'class="branch" style="--len:'+Math.max(1,bottom-83)+'"'));
  entries.forEach((a,i)=>{
    const y=83+i*58, d=.14+i*.24;
    const row= sq(30,y-7,13,i===0?t.accent:t.signal) + c.text(59,y+5,hash(a.message+' '+a.date),21,{color:t.signal})+
      c.text(180,y+5,trim(a.message,64),23)+c.text(1247,y+5,a.date,19,{color:t.secondary,anchor:'end'})+
      (i===0?c.text(181,y+29,'(HEAD -> main)',17,{color:t.accent}):'');
    c.add(group(row,d,'reveal'));
  });return c;
}
function stack(t) {
  const rows=Math.ceil(cfg.stack.length/8);
  const c=new Card(1280,75+rows*137,t,'Technical stack',cfg.stack.map(s=>s.name).join(', '));
  c.titleBar('TOOLCHAIN','security / development');
  cfg.stack.forEach((tool,i)=>{
    const x=24+(i%8)*155,y=66+Math.floor(i/8)*137;
    const tile=rect(x,y,145,126,t.panel,'stroke="'+t.border+'"')+sq(x+7,y+7,8,t.accent)+
      logo(tool.icon,x+50,y+18,45,t.text)+c.text(x+72.5,y+99,trim(tool.name,14),18,{anchor:'middle'});
    c.add(group(tile,(i%8)*.085+Math.floor(i/8)*.4,'flip'));
  });return c;
}
function statCard(t) {
  const s=data.stats, entries=[['Commits',s.commits],['PRs',s.prs],['Issues',s.issues],['Stars',s.stars],['Repos',s.repos]];
  const c=new Card(630,405,t,'GitHub stats'+(sample?' (Sample data)':''),entries.map(x=>x[0]+' '+x[1]).join('; ')+'; Followers '+s.followers);
  c.titleBar('ACTIVITY STATS','public');
  c.add(c.label(24,77,'365-day activity / lifetime public repos'));
  const m=Math.max(1,...entries.map(x=>x[1])), baseY=313, maxH=9;
  entries.forEach(([label,n],i)=>{
    const center=67+i*124, count=n===0?0:Math.max(1,Math.round(Math.log1p(n)/Math.log1p(m)*maxH));
    for(let j=0;j<maxH;j++){
      const rowY=baseY-j*23;
      for(let k=0;k<3;k++)c.add(sq(center-32+k*22,rowY,19,t.squares[0],null,1.7));
      if(j<count)for(let k=0;k<3;k++)c.add(sq(center-32+k*22,rowY,19,t.squares[Math.min(4,1+Math.floor(j*4/Math.max(1,count)))],.13+i*.12+j*.09+k*.02,1.7,'drop'));
    }
    const numberY=baseY-count*23-8;
    c.add(group(rect(center-48,numberY-21,96,27,t.card)+c.text(center,numberY,fmt(n),23,{anchor:'middle',weight:700,color:t.accent}),.7+i*.09,'reveal'));
    c.add(c.text(center,352,label,18,{anchor:'middle'}));
  });
  c.add(c.label(24,386,'Followers '+fmt(s.followers)+'  /  log scale'));
  c.sampleMark(); return c;
}
function languageShare() {
  const source=data.languages.filter(x=>Number.isFinite(x.bytes)&&x.bytes>0).sort((a,b)=>b.bytes-a.bytes||a.name.localeCompare(b.name));
  const top=source.slice(0,6).map(x=>({...x})),rest=source.slice(6).reduce((n,x)=>n+x.bytes,0);
  if(rest)top.push({name:'Other',bytes:rest});
  const total=top.reduce((n,x)=>n+x.bytes,0);
  if(!total)return [];
  const parts=top.map((x,i)=>({...x,index:i,percent:x.bytes/total*100,units:Math.floor(x.bytes/total*100)}));
  const order=[...parts].sort((a,b)=>(b.percent-b.units)-(a.percent-a.units)||a.index-b.index);
  let remain=100-parts.reduce((n,x)=>n+x.units,0);
  for(let i=0;i<remain;i++)order[i%order.length].units++;
  return parts;
}
function languageCard(t) {
  const share=languageShare();
  const c=new Card(630,405,t,'Language distribution'+(sample?' (Sample data)':''),share.map(x=>x.name+' '+x.units+'%').join('; ')||'No public language bytes');
  c.titleBar('LANGUAGE MAP','1 cell = 1%');
  const xs=27,ys=86,p=27,cols=share.flatMap(x=>Array(x.units).fill(t.languages[x.index % t.languages.length]));
  for(let i=0;i<100;i++){
    const x=xs+(i%10)*p,y=ys+Math.floor(i/10)*p;
    c.add(sq(x,y,23,t.squares[0],null,1.5));
    if(cols[i])c.add(sq(x,y,23,cols[i],.06+i*.018,1.5));
  }
  share.forEach((x,i)=>{
    const y=104+i*35;
    c.add(group(sq(331,y-16,16,t.languages[i%t.languages.length])+c.text(357,y,trim(x.name,16),19)+c.text(605,y,x.units+'%',20,{anchor:'end',color:t.accent}),.25+i*.1,'reveal'));
  });
  if(!share.length)c.add(c.text(332,117,'No language data',19,{color:t.secondary}));
  c.add(c.label(27,386,'Bytes / public non-fork repos'));
  c.sampleMark();return c;
}
function computeStreaks() {
  const map=new Map(data.days.map(d=>[d.date,d.contributionCount]));
  const start=data.period.from,end=data.period.to, days=[];
  for(let date=start;date<=end;date=dateShift(date,1))days.push({date,count:map.get(date)||0});
  let best={length:0,start:null,end:null},run={length:0,start:null,end:null};
  for(const d of days){
    if(d.count){if(!run.length)run.start=d.date;run.length++;run.end=d.date;if(run.length>best.length)best={...run};}
    else run={length:0,start:null,end:null};
  }
  let i=days.length-1;
  if(i>=0&&!days[i].count)i--;
  const last=i;while(i>=0&&days[i].count)i--;
  const current=last>i?{length:last-i,start:days[i+1].date,end:days[last].date}:{length:0,start:null,end:null};
  return {days,best,current,total:days.reduce((sum,d)=>sum+d.count,0)};
}
function streak(t) {
  const {days,best,current,total}=computeStreaks();
  const c=new Card(1280,310,t,'Contribution calendar and streaks'+(sample?' (Sample data)':''),fmt(total)+' contributions; '+current.length+' current streak days; '+best.length+' longest streak days.');
  c.titleBar('CONTRIBUTION MATRIX',data.period.from+' / '+data.period.to);
  const firstWeekday=new Date(data.period.from+'T00:00:00Z').getUTCDay(), max=Math.max(1,...days.map(d=>d.count));
  const weeks=Math.ceil((firstWeekday+days.length)/7), pitch=Math.floor(795/weeks), size=pitch-3, gx=40,gy=99;let month='', lastMonthCol=-9;
  days.forEach((d,i)=>{
    const index=i+firstWeekday,col=Math.floor(index/7),row=index%7,x=gx+col*pitch,y=gy+row*pitch;
    const level=d.count?Math.min(4,Math.max(1,Math.ceil(Math.log1p(d.count)/Math.log1p(max)*4))):0;
    c.add(sq(x,y,size,t.squares[0],null,1.7));
    if(level)c.add(sq(x,y,size,t.squares[level],col*.016+row*.012,1.7));
    if(row===0 && mon(d.date)!==month){
      const next=mon(d.date);
      if(col-lastMonthCol>=3 && !(col<2 && mon(dateShift(d.date,14))!==next)){
        month=next;lastMonthCol=col;c.add(c.text(x,88,month,16,{color:t.secondary}));
      }
    }
    if(best.length&&d.date>=best.start&&d.date<=best.end){
      const offset=Math.round((Date.parse(d.date)-Date.parse(best.start))/86400000);
      c.add(group(rect(x,y,size,size,t.signal,'rx="1.4" stroke="'+t.accent+'" stroke-width=".5"'),.8+offset/Math.max(1,best.length-1)*1.3));
    }
  });
  c.add(c.label(gx,gy+7*pitch+31,'Less'));
  t.squares.forEach((v,i)=>c.add(sq(gx+70+i*18,gy+7*pitch+17,14,v)));
  c.add(c.label(gx+172,gy+7*pitch+31,'More'),sq(gx+300,gy+7*pitch+17,14,t.signal),c.label(gx+321,gy+7*pitch+31,'Longest streak'));
  c.add(line(844,64,844,280,t.border,2));
  const statRows=[['TOTAL CONTRIBUTIONS',fmt(total),data.period.from+' – '+data.period.to],['CURRENT STREAK',current.length+' days',current.length?dateLabel(current.start)+' – '+dateLabel(current.end):'No active streak'],['LONGEST STREAK',best.length+' days',best.length?dateLabel(best.start)+' – '+dateLabel(best.end):'No streak']];
  statRows.forEach(([label,val,dates],i)=>{
    const y=80+i*72;c.add(c.label(870,y,label),group(c.text(870,y+31,val,27,{color:i===2?t.signal:t.accent,weight:700}),.2+i*.18,'reveal'),c.text(1247,y+31,dates,16,{anchor:'end',color:t.secondary}));
  });
  c.sampleMark();return c;
}
function projectsHeading(t) { const c=new Card(1280,72,t,'Selected projects'); c.add(sq(24,26,14,t.accent),sq(43,26,14,t.signal),c.text(70,43,'SELECTED PROJECTS',27,{weight:700,color:t.accent}),c.label(1247,42,'PUBLIC REPOSITORIES','end'));return c; }
const languageColors={'Python':'#3776AB','Jupyter Notebook':'#F37626','C':'#A8B9CC','JavaScript':'#F7DF1E','Shell':'#4EAA25'};
function projectCard(t,p,i) {
  const c=new Card(630,278,t,p.name,p.description+'; '+p.language+'; '+p.tags.join(', '));
  c.add(sq(22,23,14,t.accent),c.label(48,37,'REPO / '+String(i+1).padStart(2,'0')),c.label(606,37,'OPEN ↗','end'),line(23,52,607,52,t.border));
  const titleLines=wrap(p.name,34).slice(0,2);
  c.add(group(titleLines.map((s,j)=>c.text(25,83+j*29,s,26,{weight:700})).join(''),.14,'reveal'));
  const descriptionY=titleLines.length===1?123:146;
  wrap(p.description,55).slice(0,2).forEach((s,j)=>c.add(group(c.text(25,descriptionY+j*24,s,19,{color:t.secondary}),.28+j*.08,'reveal')));
  const y=254; c.add(sq(24,y-16,15,languageColors[p.language]||t.signal),c.text(46,y,p.language,19));
  let x=25;
  const tags=p.tags.slice(0,3),tagY=207;
  // Tags are compact square chips. Keep their baseline clear of the language row.
  tags.forEach((tag,j)=>{
    const w=tag.length*9.2+22;
    if(x+w<607){
      c.add(group(rect(x,tagY-18,w,24,t.panel,'stroke="'+t.border+'"')+c.text(x+11,tagY,tag,15,{color:t.signal}),.48+j*.1,'flip'));x+=w+7;
    }
  });
  return c;
}
function linkCard(t,l) {
  const c=new Card(294,100,t,l.name+(l.url?'':' — not configured'));
  c.add(rect(15,17,65,65,t.panel,'stroke="'+t.border+'"'),group(logo(l.icon,31,33,33,l.url?t.accent:t.secondary),.18,'flip'));
  c.add(c.text(93,45,l.name,23,{weight:700}),c.label(93,71,l.url?'CONNECT ↗':'NOT SET'));
  if(l.url)c.add(sq(269,18,9,t.signal,.7));
  return c;
}
function footer(t) {
  const c=new Card(1280,132,t,'git push origin main — Everything up-to-date');
  c.add(c.text(25,37,'$ git push origin main',24,{color:t.accent,weight:700}),c.label(1248,37,'SYSTEM / SYNC','end'));
  for(let i=0;i<52;i++){
    const x=27+i*23.6;
    c.add(sq(x,54,19,t.squares[0],null,1.5),sq(x,54,19,i<49?t.accent:t.signal,.10+i*.032,1.5));
  }
  c.add(group(c.text(26,106,'Everything up-to-date',23,{color:t.signal}),1.65,'reveal'),c.label(1249,105,'✓ COMPLETE','end'));return c;
}

const layouts=[
  {id:'header',make:header,width:100,alt:cfg.name+' — '+cfg.role},
  {id:'about',make:about,width:100,alt:'About me in git log format: '+cfg.about.map(x=>x.message).join('; ')},
  {id:'stack',make:stack,width:100,alt:'Technical stack: '+cfg.stack.map(s=>s.name).join(', ')},
  {id:'stats',make:statCard,width:49,alt:'GitHub activity stats'+(sample?' — Sample data':'')},
  {id:'languages',make:languageCard,width:49,alt:'Language distribution'+(sample?' — Sample data':'')},
  {id:'streak',make:streak,width:100,alt:'Yearly contributions and streaks'+(sample?' — Sample data':'')},
  {id:'projects',make:projectsHeading,width:100,alt:'Selected projects'},
  ...cfg.projects.map((p,i)=>({id:'project-'+(i+1),make:t=>projectCard(t,p,i),width:49,alt:p.name+' — '+p.description,link:p.link})),
  ...cfg.links.map((l,i)=>({id:'link-'+(i+1),make:t=>linkCard(t,l),width:23,alt:l.name+(l.url?'':' (not configured)'),link:l.url})),
  {id:'footer',make:footer,width:100,alt:'git push origin main — Everything up-to-date'}
];
for (const mode of ['light','dark']) {
  for (const entry of layouts) {
    const c=entry.make(cfg.theme[mode]);
    await writeFile(resolve(cardsDir,entry.id+'-'+mode+'.svg'),await c.svg(),'utf8');
  }
}
function picture(entry) {
  const stem='./profile/cards/'+entry.id;
  const w=entry.width+'%';
  const markup='<picture><source media="(prefers-color-scheme: dark)" srcset="'+stem+'-dark.svg"><source media="(prefers-color-scheme: light)" srcset="'+stem+'-light.svg"><img src="'+stem+'-light.svg" width="'+w+'" alt="'+esc(entry.alt)+'"></picture>';
  return entry.link?'<a href="'+esc(safeUrl(entry.link))+'">'+markup+'</a>':markup;
}
const readmeRows=[[layouts[0]],[layouts[1]],[layouts[2]],[layouts[3],layouts[4]],[layouts[5]],[layouts[6]],[layouts[7],layouts[8]],[layouts[9],layouts[10]],[layouts[11],layouts[12],layouts[13],layouts[14]],[layouts[15]]];
const bannerImg='<img src="./'+esc(cfg.banner.path)+'" width="100%" alt="'+esc(cfg.banner.alt)+'">';
const banner='<p align="center">'+(cfg.banner.soundtrack?'<a href="'+esc(safeUrl(cfg.banner.soundtrack))+'">'+bannerImg+'</a>':bannerImg)+'</p>\n'+
  (cfg.banner.soundtrack?'<p align="center"><a href="'+esc(safeUrl(cfg.banner.soundtrack))+'">♫ '+esc(cfg.banner.label)+'</a></p>\n':'');
const readme = banner+'\n<!-- Generated by profile/render.mjs. Edit profile/config.json. -->\n\n'+readmeRows.map(row=>'<p align="center">'+row.map(picture).join(' ')+'</p>').join('\n\n')+'\n';
await writeFile(path('README.md'),readme,'utf8');
// Preview is generated too; both themes always use their own explicit images.
const previewRows=(mode)=>readmeRows.map(row=>'<div class="row">'+row.map(entry=>{
  const image='<img src="profile/cards/'+entry.id+'-'+mode+'.svg" style="width:100%" alt="'+esc(entry.alt)+'">';
  return '<div style="flex:0 0 '+entry.width+'%">'+(entry.link?'<a href="'+esc(safeUrl(entry.link))+'">'+image+'</a>':image)+'</div>';
}).join('')+'</div>').join('');
const preview='<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CUONG — GitHub profile preview</title><style>'+
  '*{box-sizing:border-box}body{margin:0;background:#22262c;color:#f3f4f6;font:15px system-ui,sans-serif}header{position:sticky;top:0;z-index:1;display:flex;gap:8px;flex-wrap:wrap;align-items:center;justify-content:center;background:#1b1f24;padding:12px;border-bottom:1px solid #42464d}button{font:inherit;padding:8px 13px;border:1px solid #687078;color:#f6f8fa;background:#30363d;cursor:pointer}button[aria-pressed=true]{background:#fcee0a;color:#090d12;border-color:#fcee0a}.sheet{width:min(100%,864px);margin:20px auto;padding:24px 16px;border:1px solid #8884}.light{background:#fff;color:#1f2328}.dark{background:#0d1117;color:#e6edf3}.row{display:flex;gap:1%;justify-content:center;margin:0 0 8px}.row img,.banner{display:block;max-width:100%;height:auto}.sheet h2{font:600 14px system-ui;margin:0 0 12px;text-align:center}.song{display:block;text-align:center;color:inherit;margin:9px 0 18px}.hidden{display:none}.info{font-size:12px;color:#c2c7ce}.preview-wrap{padding-bottom:25px}'+
  '</style></head><body><header><strong>Profile preview</strong><button data-mode="both" aria-pressed="true">Both</button><button data-mode="dark" aria-pressed="false">Dark</button><button data-mode="light" aria-pressed="false">Light</button><span class="info">832px README content width · 12s card loops</span></header><main class="preview-wrap">'+
  ['dark','light'].map(mode=>'<section class="sheet '+mode+'" data-sheet="'+mode+'"><h2>'+mode.toUpperCase()+' MODE</h2><a href="'+esc(cfg.banner.soundtrack||'#')+'"><img class="banner" src="'+esc(cfg.banner.path)+'" width="100%" alt="'+esc(cfg.banner.alt)+'"></a><a class="song" href="'+esc(cfg.banner.soundtrack||'#')+'">♫ '+esc(cfg.banner.label)+'</a>'+previewRows(mode)+'</section>').join('')+
  '</main><script>for(const b of document.querySelectorAll("[data-mode]"))b.addEventListener("click",()=>{for(const x of document.querySelectorAll("[data-mode]"))x.setAttribute("aria-pressed",String(x===b));for(const s of document.querySelectorAll("[data-sheet]"))s.classList.toggle("hidden",b.dataset.mode!=="both"&&s.dataset.sheet!==b.dataset.mode)})</script></body></html>';
await writeFile(path('preview.html'),'<!doctype html>\n'+preview,'utf8');
console.log('Rendered',layouts.length*2,'self-contained SVGs, README.md and preview.html.');
