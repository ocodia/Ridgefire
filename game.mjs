import {WATER_WIDTH,WATER_HEIGHT} from './water.mjs';
import {Arena,W,H,C,N,M,G,types,seeded,clamp} from './physics.mjs';
const $=id=>document.getElementById(id);
const canvas=$('field'),ctx=canvas.getContext('2d',{alpha:false});
const terrain=document.createElement('canvas'), backdrop=document.createElement('canvas');
for(const c of [terrain,backdrop]){c.width=W;c.height=H;}
const liquid=document.createElement('canvas'),cloud=document.createElement('canvas');
liquid.width=2*WATER_WIDTH;liquid.height=2*WATER_HEIGHT;cloud.width=24;cloud.height=24;
const wet=liquid.getContext('2d'),cloudCtx=cloud.getContext('2d'),pixels=wet.createImageData(liquid.width,liquid.height);
const glow=cloudCtx.createRadialGradient(12,12,1,12,12,12);
glow.addColorStop(0,'#d5e6de');glow.addColorStop(.37,'#aebfcaac');glow.addColorStop(1,'#8093a000');
cloudCtx.fillStyle=glow;cloudCtx.fillRect(0,0,24,24);
let wetRev=-1;
function paintWater(a){
  const w=a.water;
  if(!w.count)return;
  if(wetRev!==w.rev){
    const data=pixels.data, width=liquid.width,height=liquid.height;
    for(let y=0,i=0;y<height;y++)for(let x=0;x<width;x++,i+=4){
      const fx=(x+.5)/2,fy=WATER_HEIGHT-(y+.5)/2;
      const amt=w.sampleFill(fx,fy);
      if(amt<.28){data[i+3]=0;continue;}
      const rim=w.sampleFill(fx,fy+.49)<.28;
      const cover=Math.min(1,(amt-.28)*3.8+.17);
      data[i]=rim?124:29;data[i+1]=rim?214:132;data[i+2]=rim?219:158;
      data[i+3]=(rim?240:199)*cover;
    }
    wet.putImageData(pixels,0,0);wetRev=w.rev;
  }
  ctx.save();ctx.imageSmoothingEnabled=false;
  ctx.drawImage(liquid,0,H-WATER_HEIGHT*w.scale,W,WATER_HEIGHT*w.scale);
  ctx.restore();
}
function paintSpray(a){
  ctx.save();ctx.fillStyle='#a5eee9';
  for(const p of a.water.droplets){
    const dx=p.vx*.024,dy=p.vy*.024;
    ctx.globalAlpha=Math.min(.96,p.life*4);
    if(Math.abs(dx)+Math.abs(dy)>2.8&&!reduced.matches){
      ctx.strokeStyle='#75ccde';ctx.lineWidth=p.size*.58;ctx.beginPath();
      ctx.moveTo(Math.round(p.x),Math.round(p.y));ctx.lineTo(Math.round(p.x-dx),Math.round(p.y-dy));ctx.stroke();
    }
    ctx.fillRect(Math.round(p.x),Math.round(p.y),p.size,p.size);
  }
  ctx.restore();
}
function paintAir(a){
  ctx.save();
  if(!reduced.matches){
    ctx.strokeStyle='#b7d7d6';
    for(const p of a.wake){
      const k=1-p.life/.38;
      ctx.save();ctx.translate(p.x,p.y);ctx.rotate(p.a);ctx.globalAlpha=.34*(1-k);ctx.lineWidth=1;
      ctx.beginPath();ctx.ellipse(0,0,2+k*3,3+k*10,0,Math.PI*.48,Math.PI*1.52);ctx.stroke();ctx.restore();
    }
  }
  ctx.imageSmoothingEnabled=false;
  for(const p of a.smoke){
    const k=1-p.life/p.max, size=p.size+24*k;
    ctx.globalAlpha=Math.min(.45,k*2.7)*(1-k);
    ctx.drawImage(cloud,Math.round(p.x-size/2),Math.round(p.y-size/2),Math.round(size),Math.round(size));
  }
  ctx.restore();
}
const rock=terrain.getContext('2d'),sky=backdrop.getContext('2d');
const colours=['#65f1da','#ff91ae'];
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
let arena, rev, prevPhase, prevPlayer, wins=[0,0],seed=0, starter=0, trails=[],sound=false,audio;
function drawBackdrop(){
  const r=seeded(seed^0x995ed),g=sky.createLinearGradient(0,0,0,H);
  g.addColorStop(0,'#0d1728');g.addColorStop(.49,'#172e42');g.addColorStop(1,'#284d54');
  sky.fillStyle=g;sky.fillRect(0,0,W,H);
  for(let i=0;i<100;i++){sky.globalAlpha=.22+r()*.62;sky.fillStyle='#cdf5ed';sky.fillRect(r()*W,r()*260,i%9?1:2,i%9?1:2);}
  sky.globalAlpha=1;
  sky.fillStyle='#eed49d';sky.globalAlpha=.78;sky.beginPath();sky.arc(W*.8,99,23,0,Math.PI*2);sky.fill();sky.globalAlpha=1;
  for(let k=0;k<3;k++){
    sky.beginPath();sky.moveTo(0,H);
    for(let x=0;x<=W+12;x+=12){
      const y=245+35*k+Math.sin(x/(56+k*17)+k+seed%7)*(25-k*6)+Math.cos(x/(21+k*13)+k)*11;
      sky.lineTo(x,y);
    }
    sky.lineTo(W,H);sky.closePath();sky.fillStyle=['#1b3147','#203a4b','#254550'][k];sky.fill();
  }
  sky.strokeStyle='#c9fff219';sky.lineWidth=1;
  for(let x=0;x<W;x+=48){sky.beginPath();sky.moveTo(x,0);sky.lineTo(x,H);sky.stroke();}
  for(let y=16;y<H;y+=48){sky.beginPath();sky.moveTo(0,y);sky.lineTo(W,y);sky.stroke();}
}
function drawTerrain(){
  rock.clearRect(0,0,W,H);
  const ground=arena.ground, fill=rock.createLinearGradient(0,215,0,H);
  fill.addColorStop(0,'#25505b');fill.addColorStop(1,'#10212b');rock.fillStyle=fill;
  for(let y=0;y<M;y++){
    let start=-1;
    for(let x=0;x<=N;x++){
      if(x<N&&ground[y*N+x]){if(start<0)start=x;}
      else if(start>=0){rock.fillRect(start*C,y*C,(x-start)*C,C);start=-1;}
    }
  }
  rock.beginPath();
  for(let y=1;y<M;y++)for(let x=0;x<N;x++){
    const i=y*N+x;
    if(!ground[i])continue;
    const px=x*C,py=y*C;
    if(!ground[i-N]){rock.moveTo(px,py);rock.lineTo(px+C,py);}
    if(y<M-1&&!ground[i+N]){rock.moveTo(px,py+C);rock.lineTo(px+C,py+C);}
    if(x>0&&!ground[i-1]){rock.moveTo(px,py);rock.lineTo(px,py+C);}
    if(x<N-1&&!ground[i+1]){rock.moveTo(px+C,py);rock.lineTo(px+C,py+C);}
  }
  rock.strokeStyle='#7ad3cb';rock.lineWidth=1.12;rock.stroke();
  for(let y=1;y<M;y++)for(let x=0;x<N;x++){
    if(!ground[y*N+x]||((x*69+y*109+x*y*7)%43)>2)continue;
    rock.fillStyle=(x+y)%4?'#99f8df32':'#e1b07c55';rock.fillRect(x*C+1,y*C+1,2,1);
  }
}
function tank(t,active){
  if(t.broken||t.y>=H+23)return;
  const colour=t.hp?colours[t.i]:'#82939b', a=t.angle*Math.PI/180;
  ctx.save();ctx.translate(t.x,t.y);
  ctx.save();ctx.rotate(t.tilt);
  ctx.fillStyle='#132b38';ctx.strokeStyle=colour;ctx.lineWidth=2;
  ctx.beginPath();ctx.roundRect(-14,-5,28,11,5);ctx.fill();ctx.stroke();
  ctx.beginPath();ctx.moveTo(-9,-5);ctx.lineTo(-6,-12);ctx.lineTo(6,-12);ctx.lineTo(9,-5);ctx.stroke();
  ctx.fillStyle=colour;for(const x of [-8,0,8])ctx.fillRect(x-1,0,3,2);
  if(!t.hp){ctx.beginPath();ctx.moveTo(-7,-10);ctx.lineTo(5,-1);ctx.moveTo(5,-10);ctx.lineTo(-7,-1);ctx.stroke();}
  ctx.restore();
  if(t.hp){ctx.beginPath();ctx.moveTo(0,-8);ctx.lineTo(Math.cos(a)*20*(t.i?-1:1),-8-Math.sin(a)*20);
  ctx.strokeStyle=colour;ctx.lineWidth=active?4:3;ctx.stroke();}
  ctx.restore();
  if(t.hp){ctx.fillStyle=colour;ctx.font='bold 17px monospace';ctx.textAlign='center';ctx.fillText(active?'▼ P'+(t.i+1):'P'+(t.i+1),t.x,t.y-36);}
}
function paint(now){
  if(rev!==arena.terrainRev){drawTerrain();rev=arena.terrainRev;}
  ctx.drawImage(backdrop,0,0);
  const drift=reduced.matches?0:now*.022*arena.wind;
  ctx.fillStyle='#ffe7bd4f';
  for(let i=0;i<21;i++){
    const x=((i*137+drift)%W+W)%W, y=36+(i*31)%162;
    ctx.fillRect(x,y,4+Math.abs(arena.wind)*2,1.1);
  }
  paintWater(arena);
  ctx.drawImage(terrain,0,0);
  ctx.fillStyle='#447583';for(const b of arena.chunks)for(const [x,y] of b.cells)ctx.fillRect(x,y+b.dy,C,C);
  const a=arena, t=a.tanks[a.player];
  paintAir(a);paintSpray(a);
  if(a.phase==='aim'){
    const s=a.launch(t);ctx.fillStyle=colours[a.player];
    for(let i=1;i<=6;i++){
      const d=i*.055, x=s.x+s.vx*d+2.5*a.wind*d*d,y=s.y+s.vy*d+G*.5*d*d;
      if(a.solid(x,y)||a.water.at(x,y)>.4)break;
      ctx.globalAlpha=1-i*.125;
      ctx.beginPath();ctx.arc(x,y,3,0,Math.PI*2);ctx.fill();
    }
    ctx.globalAlpha=1;
  }
  for(const p of a.tanks)tank(p,p===t&&(a.phase==='aim'||a.phase==='drive'));
  for(const p of a.wreck){
    if(p.gone)continue;
    ctx.save();ctx.translate(Math.round(p.x),Math.round(p.y));ctx.rotate(p.angle);
    ctx.fillStyle=p.colour;ctx.fillRect(-p.w/2,-p.h/2,p.w,p.h);ctx.restore();
  }
  for(const b of trails){ctx.globalAlpha=b.life/.38;ctx.fillStyle='#ffd48d';ctx.fillRect(b.x,b.y,3,3);}
  ctx.globalAlpha=1;
  for(const s of a.shots){ctx.fillStyle='#ffb470';ctx.fillRect(s.x-4,s.y-4,8,8);ctx.fillStyle='#fff4d1';ctx.fillRect(s.x-2,s.y-2,4,4);}
  for(const p of a.dust){ctx.fillStyle=p.size===2?'#ffce89':'#91d7cc';ctx.globalAlpha=Math.min(1,p.life*2.5);ctx.fillRect(p.x,p.y,p.size,p.size);}
  ctx.globalAlpha=1;
  for(const f of a.flashes){
    const progress=1-f.life/.36;
    ctx.beginPath();ctx.arc(f.x,f.y,f.rad*(.27+progress*.86),0,Math.PI*2);
    if(!reduced.matches&&progress<.45){ctx.fillStyle='rgba(255,186,96,'+(.32*(1-progress/.45))+')';ctx.fill();}
    ctx.strokeStyle='rgba(255,220,151,'+(1-progress)+')';ctx.lineWidth=2;ctx.stroke();
  }
}
function beep(freq,duration,vol,style='triangle',end=freq/2){
  if(!sound||!audio||audio.state!=='running')return;
  const t=audio.currentTime,o=audio.createOscillator(),a=audio.createGain();
  o.type=style;o.frequency.setValueAtTime(freq,t);o.frequency.exponentialRampToValueAtTime(end,t+duration);a.gain.setValueAtTime(vol,t);a.gain.exponentialRampToValueAtTime(.0001,t+duration);
  o.connect(a);a.connect(audio.destination);o.start(t);o.stop(t+duration);
}
function controls(){
  const t=arena.tanks[arena.player];
  $('angle').value=t.angle;$('power').value=t.power;
  $('angleValue').value=t.angle+'°';$('powerValue').value=t.power+'%';
  $('shell').replaceChildren(...Object.entries(types).map(([key,v])=>{
    const opt=document.createElement('option');opt.value=key;opt.textContent=key==='he'?v.name:v.name+' ×'+t.ammo[key];opt.disabled=key!=='he'&&!t.ammo[key];return opt;
  }));
  if(t.shell!=='he'&&!t.ammo[t.shell])t.shell='he';
  $('shell').value=t.shell;
}
function hud(){
  if(arena.phase==='drive'){
    const next=arena.driveTime.toFixed(1)+'s';
    if($('driveTime').textContent!==next){$('driveTime').textContent=next;$('driveGauge').value=arena.driveTime;}
  }
  for(const t of arena.tanks){const i=t.i+1,n=$('num'+i);if(n.value!==String(t.hp)){$('hp'+i).value=t.hp;n.value=t.hp;}const score=$('wins'+i),v=wins[t.i]?'·'+wins[t.i]:'';if(score.textContent!==v)score.textContent=v;}
  if(arena.phase===prevPhase&&arena.player===prevPlayer)return;
  prevPhase=arena.phase;prevPlayer=arena.player;
  const colour=colours[arena.player],w=arena.wind;
  document.documentElement.style.setProperty('--active',colour);
  $('wind').textContent=w?'WIND '+(w<0?'←':'→')+' '+Math.abs(w):'WIND · CALM';
  $('wind').ariaLabel=w?'Wind '+Math.abs(w)+' of 7, blowing '+(w<0?'left':'right'):'Wind calm';
  const driving=arena.phase==='drive',aiming=arena.phase==='aim';
  $('controls').disabled=!aiming;$('controls').hidden=driving;
  $('drive').hidden=!aiming;$('driveHint').hidden=!aiming;
  $('drivePanel').hidden=!driving;$('drive').closest('.drivebar').hidden=!driving&&!aiming;
  clearSteering();
  if(arena.phase==='aim'){
    controls();$('turn').textContent='Player '+(arena.player+1)+' to aim';$('tip').textContent='Pass the phone to P'+(arena.player+1)+'.';
    $('result').hidden=true;
  }else if(driving){
    $('turn').textContent='Player '+(arena.player+1)+' driving';$('tip').textContent='Hold a direction. Deep water slows your tracks.';
    $('driveLeft').focus({preventScroll:true});
  }else if(arena.phase==='rollout'){
    $('turn').textContent='Drive ended';$('tip').textContent='Waiting for the tank to settle…';
  }else if(arena.phase==='shot'){
    $('turn').textContent='Shot away';$('tip').textContent='Waiting for the splash and debris to settle…';
  }else{
    const winner=arena.tanks.find(t=>t.hp>0);
    if(winner){wins[winner.i]++;document.documentElement.style.setProperty('--active',colours[winner.i]);$('wins'+(winner.i+1)).textContent='·'+wins[winner.i];}
    $('winner').textContent=winner?'Player '+(winner.i+1)+' wins':'Double knockout';
    $('turn').textContent=$('winner').textContent;$('tip').textContent='Ready for another ridge?';$('result').hidden=false;
    $('again').focus({preventScroll:true});
    beep(380,.38,.055,'triangle',695);
  }
}
function reset(next=seed+1){
  seed=next>>>0;arena=new Arena(seed);arena.player=starter;rev=-1;wetRev=-1;prevPhase='';prevPlayer=-1;trails=[];drawBackdrop();hud();
}
$('angle').addEventListener('input',e=>{arena.tanks[arena.player].angle=Number(e.target.value);$('angleValue').value=e.target.value+'°';});
$('power').addEventListener('input',e=>{arena.tanks[arena.player].power=Number(e.target.value);$('powerValue').value=e.target.value+'%';});
$('shell').addEventListener('change',e=>arena.tanks[arena.player].shell=e.target.value);
function fire(){if(arena.fire()){hud();beep(178,.28,.06,'sawtooth',52);}}
$('fire').addEventListener('click',fire);
let held=new Map(),tapTimer;
function applySteering(){
  const d=[...held.values()].at(-1)??0;
  arena.steer(d);
  $('driveLeft').classList.toggle('is-held',d<0);$('driveRight').classList.toggle('is-held',d>0);
}
function clearSteering(){held.clear();clearTimeout(tapTimer);applySteering();}
function steering(key,dir){
  if(dir)held.set(key,dir);else held.delete(key);
  applySteering();
}
$('drive').addEventListener('click',()=>{if(arena.startDrive())hud();});
$('park').addEventListener('click',()=>{if(arena.endDrive())hud();});
for(const [id,d] of [['driveLeft',-1],['driveRight',1]]){
  const b=$(id), key=e=>'pointer-'+e.pointerId;
  b.addEventListener('pointerdown',e=>{
    if(arena.phase!=='drive'||e.button!==0)return;
    b.setPointerCapture(e.pointerId);steering(key(e),d);
  });
  for(const type of ['pointerup','pointercancel','lostpointercapture'])
    b.addEventListener(type,e=>steering(key(e),0));
  b.addEventListener('contextmenu',e=>e.preventDefault());
  b.addEventListener('click',e=>{
    // Enter, Space and assistive technology can nudge without a held pointer.
    if(e.detail!==0||arena.phase!=='drive')return;
    clearTimeout(tapTimer);steering('tap',d);
    tapTimer=setTimeout(()=>steering('tap',0),180);
  });
}
const directions={ArrowLeft:-1,ArrowRight:1,KeyA:-1,KeyD:1};
window.addEventListener('blur',clearSteering);
document.addEventListener('visibilitychange',()=>{if(document.hidden)clearSteering();});
document.addEventListener('keyup',e=>{if(directions[e.code])steering(e.code,0);});
$('reset').addEventListener('click',()=>reset());
const expand=$('fullscreen'), full=()=>!!(document.fullscreenElement||document.webkitFullscreenElement);
const requestFull=document.documentElement.requestFullscreen??document.documentElement.webkitRequestFullscreen;
const leaveFull=document.exitFullscreen??document.webkitExitFullscreen;
const updateFull=()=>{
  expand.textContent=full()?'Exit fullscreen':'Fullscreen';
  expand.setAttribute('aria-pressed',String(full()));
};
if(requestFull&&leaveFull){
  expand.hidden=false;
  for(const event of ['fullscreenchange','webkitfullscreenchange'])document.addEventListener(event,updateFull);
  expand.addEventListener('click',async()=>{
    try{if(full())await leaveFull.call(document);else await requestFull.call(document.documentElement);}
    catch{ $('tip').textContent='Use your browser’s fullscreen control.'; }
    updateFull();
  });
}
$('again').addEventListener('click',()=>{starter=1-starter;reset();$('angle').focus({preventScroll:true});});
$('sound').addEventListener('click',async()=>{
  const Audio=window.AudioContext||window.webkitAudioContext;
  if(!Audio)return;
  sound=!sound;$('sound').ariaPressed=String(sound);$('sound').textContent=sound?'Sound on':'Sound off';
  if(sound){try{audio??=new Audio();await audio.resume();beep(480,.13,.045);}catch{sound=false;$('sound').ariaPressed='false';$('sound').textContent='Sound off';}}
});
document.addEventListener('keydown',e=>{
  if(arena.phase==='drive'&&directions[e.code]){
    e.preventDefault();if(!e.repeat)steering(e.code,directions[e.code]);return;
  }
  if(!e.repeat&&e.code==='Space'&&!e.target.closest('button,input,select,summary,textarea,a')){e.preventDefault();fire();}
});
const replay=new URLSearchParams(location.search).get('seed');
reset(replay!==null&&/^\d{1,10}$/.test(replay)?Number(replay):Math.floor(Math.random()*0xffffffff));
let then=performance.now(),acc=0,lastTrail=0;
function loop(now){
  acc=Math.min(.09,acc+(now-then)/1000);then=now;
  while(acc>=1/120){
    const original=new Set(arena.flashes);arena.step(1/120);
    if(arena.flashes.some(f=>!original.has(f)))beep(100,.3,.075,'triangle',29);
    for(const p of trails)p.life-=1/120;
    trails=trails.filter(p=>p.life>0);acc-=1/120;
  }
  if(now-lastTrail>22){for(const s of arena.shots)trails.push({x:s.x,y:s.y,life:.38});lastTrail=now;}
  paint(now);hud();requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
if('serviceWorker' in navigator && /^https?:$/.test(location.protocol))
  window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(console.warn),{once:true});
