import {bindMotionInputs} from './motion-input.mjs?v=16';
import {GpuScene} from './gpu-scene.mjs?v=16';
import {Rain} from './rain.mjs?v=16';
import {Atmosphere} from './atmosphere.mjs?v=16';
import {Sky} from './sky.mjs?v=16';
import {WATER_WIDTH,WATER_HEIGHT} from './water.mjs?v=16';
import {Arena,W,H,C,N,M,G,DRIVE_SECONDS,normaliseTurnSeconds,HELI_FUEL,HELI_HP,TANKS_PER_TEAM,tankTrackPose,types,strikeColumns,seeded,clamp} from './physics.mjs?v=16';
const $=id=>document.getElementById(id);
const canvas=$('field'),ctx=canvas.getContext('2d',{alpha:true});
const gpuCanvas=$('gpuScene'),query=new URLSearchParams(location.search);
let gpu=null,gpuState=query.get('gpu')==='off'?'CPU comparison':'Starting WebGPU';
const perf={samples:[],sim:0,wet:0,air:0,draw:0,next:0};
const settings=$('settings'),settingsToggle=settings.querySelector('summary'),turnLength=$('turnLength');
const TURN_LENGTH_KEY='ridgefire.turnSeconds';
let turnSeconds=DRIVE_SECONDS;
try{const saved=localStorage.getItem(TURN_LENGTH_KEY);if(saved!==null)turnSeconds=normaliseTurnSeconds(Number(saved));}catch{}
turnLength.value=turnSeconds;
const viewW=canvas.width,maxPan=W-viewW,pan=$('pan'),focusUnit=$('focusUnit');
pan.max=maxPan;
let cameraX=0,autoCamera=true,drag=null;
const centreOn=x=>clamp(x-viewW/2,0,maxPan);
function setCamera(x){
  cameraX=clamp(x,0,maxPan);
  const px=Math.round(cameraX);
  if(Number(pan.value)!==px)pan.value=px;
}
function followCamera(){
  autoCamera=true;
  focusUnit.setAttribute('aria-pressed','true');
}
function manualCamera(){
  autoCamera=false;
  focusUnit.setAttribute('aria-pressed','false');
}
function cameraStep(dt){
  if(!autoCamera||arena.strikeMode)return;
  const current=arena.activeUnit;
  const action=arena.phase==='shot'?(arena.shots[0]??arena.bullets[0]??arena.flashes.at(-1)):null;
  if(arena.phase==='shot'&&!action)return;
  const target=centreOn(action?.x??current.x);
  setCamera(reduced.matches?target:cameraX+(target-cameraX)*(1-Math.exp(-dt*10)));
}
pan.addEventListener('input',()=>{manualCamera();setCamera(Number(pan.value));});
focusUnit.addEventListener('click',()=>{followCamera();setCamera(centreOn(arena.activeUnit.x));});
canvas.addEventListener('pointerdown',e=>{
  if(e.button!==0||drag||settings.open)return;
  drag={id:e.pointerId,start:e.clientX,startY:e.clientY,x:cameraX,moved:false,arena,phase:arena.phase};
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove',e=>{
  if(drag?.id!==e.pointerId)return;
  const dx=e.clientX-drag.start;
  if(Math.hypot(dx,e.clientY-drag.startY)>=6)drag.moved=true;
  if(!canvas.classList.contains('dragging')&&Math.abs(dx)<6)return;
  const rect=canvas.getBoundingClientRect(),scale=Math.min(rect.width/viewW,rect.height/H);
  if(!scale)return;
  manualCamera();canvas.classList.add('dragging');
  setCamera(drag.x-dx/scale);
});
for(const type of ['pointerup','pointercancel','lostpointercapture'])
  canvas.addEventListener(type,e=>{
    if(drag?.id!==e.pointerId)return;
    if(type==='pointerup'&&!drag.moved&&Math.hypot(e.clientX-drag.start,e.clientY-drag.startY)<6
      &&arena===drag.arena&&arena.phase===drag.phase&&!settings.open){
      const point=fieldPoint(e);
      if(point){
        if(arena.strikeMode)setStrikeTarget(point.x);
        else if(arena.phase==='aim')chooseFieldUnit(point,e.pointerType==='touch');
      }
    }
    drag=null;canvas.classList.remove('dragging');
  });
// The canvas is letterboxed and paints with a rounded camera offset.
function fieldPoint(e){
  const rect=canvas.getBoundingClientRect(),scale=Math.min(rect.width/viewW,rect.height/H);
  if(!scale)return null;
  const x=(e.clientX-rect.left-(rect.width-viewW*scale)/2)/scale;
  const y=(e.clientY-rect.top-(rect.height-H*scale)/2)/scale;
  return x>=0&&x<=viewW&&y>=0&&y<=H?{x:x+Math.round(cameraX),y,scale}:null;
}
function chooseUnit(id){
  if(arena.selectUnit(id)){followCamera();hud();}
}
function chooseFieldUnit({x,y,scale},touch){
  const padding=Math.min(21,(touch?10:4)/scale);
  let best=null,score=Infinity;
  for(const u of arena.tanks){
    if(!u.hp||u.broken||u.carriedBy!=null)continue;
    const tank=u.kind==='tank';
    const bodyY=tank?tankTrackPose(u,(px,from)=>arena.surface(px,from)).y:u.y;
    if(bodyY>H+20)continue;
    const heli=u.kind==='helicopter';
    const rx=tank?21:heli?25:10,top=tank?-30:heli?-18:-21,bottom=tank||heli?10:2;
    const dx=Math.abs(x-u.x),dy=y-bodyY;
    const body=dx<=rx+padding&&dy>=top-padding&&dy<=bottom+padding
      ?Math.hypot(dx/rx,(dy-(top+bottom)/2)/((bottom-top)/2)):Infinity;
    const labelDy=Math.abs(dy+(tank?42:heli?29:33)),labelWidth=tank?15:12;
    const label=dx<=labelWidth+padding&&labelDy<=8+padding
      ?Math.hypot(dx/labelWidth,labelDy/8):Infinity;
    const distance=Math.min(body,label);
    if(distance<score||(distance===score&&distance<Infinity&&u===arena.activeUnit)){
      best=u;score=distance;
    }
  }
  if(best?.i===arena.player)chooseUnit(best.id);
}
const terrain=document.createElement('canvas'), backdrop=document.createElement('canvas');
for(const c of [terrain,backdrop]){c.width=W;c.height=H;}
const liquid=document.createElement('canvas');
liquid.width=2*WATER_WIDTH;liquid.height=2*WATER_HEIGHT;
const wet=liquid.getContext('2d'),pixels=wet.createImageData(liquid.width,liquid.height);
let wetRev=-1,wetLeft=-1,wetRight=-1;
function paintWater(a,camera){
  const w=a.water;
  if(!w.count)return;
  const start=performance.now(),width=liquid.width,height=liquid.height;
  const lo=Math.max(0,Math.floor((camera/3)/16)*16),hi=Math.min(width,Math.ceil(((camera+viewW)/3)/16)*16);
  if(wetRev!==w.rev||wetLeft!==lo||wetRight!==hi){
    const data=pixels.data;
    for(let y=0;y<height;y++)for(let x=lo,i=(y*width+lo)*4;x<hi;x++,i+=4){
      const fx=(x+.5)/2,fy=WATER_HEIGHT-(y+.5)/2;
      const amt=w.sampleFill(fx,fy);
      if(amt<.28){data[i+3]=0;continue;}
      const rim=w.sampleFill(fx,fy+.49)<.28;
      const cover=Math.min(1,(amt-.28)*3.8+.17);
      data[i]=rim?124:29;data[i+1]=rim?214:132;data[i+2]=rim?219:158;
      data[i+3]=(rim?240:199)*cover;
    }
    wet.putImageData(pixels,0,0,lo,0,hi-lo,height);wetRev=w.rev;wetLeft=lo;wetRight=hi;
  }
  ctx.save();ctx.imageSmoothingEnabled=false;
  ctx.drawImage(liquid,lo,0,hi-lo,height,lo*3,H-WATER_HEIGHT*w.scale,(hi-lo)*3,WATER_HEIGHT*w.scale);
  perf.wet+=performance.now()-start;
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
const rock=terrain.getContext('2d'),sky=backdrop.getContext('2d');
const materialColours={2:'#78817f',3:'#ad8c63',4:'#588485',5:'#65757b',6:'#a7e5e7',7:'#aabbab',8:'#db9e5f',9:'#d8ba74',10:'#52795e'};
const leafColours=['#31594b','#406b55','#537c60'];
function paintTrees(a,camera,viewW){
  for(const t of a.trees){
    if(t.down||t.x<camera-24||t.x>camera+viewW+24)continue;
    for(const c of t.cells){
      if(!c.hp)continue;
      ctx.fillStyle=c.burn?'#70563c':c.wood?'#745a47':leafColours[c.tone];
      if(c.wood){
        ctx.fillRect(c.x,c.y,c.w,c.h);
        ctx.fillStyle='#977457';ctx.fillRect(c.x+1,c.y+6,1,Math.max(0,c.h-8));
      }else{
        const w=c.hp===c.max?c.w:c.w-2;
        ctx.fillRect(c.x,c.y,w,c.h);
      }
    }
  }
}
const unitLabel=t=>t.kind==='helicopter'?'H1':t.kind==='tank'?'T'+(t.slot+1):'I'+(t.slot-TANKS_PER_TEAM+1);
const unitName=t=>t.kind==='helicopter'?'Helicopter':t.kind==='tank'?'Tank '+(t.slot+1):'Infantry '+(t.slot-TANKS_PER_TEAM+1);
const colours=['#65f1da','#ff91ae'];
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
let arena, rev, prevPhase, prevPlayer, prevUnit, prevDrowned, wins=[0,0],seed=0, starter=0, atmosphere,highSky,rain,sound=false,audio;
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
  sky.strokeStyle='#c9fff209';sky.lineWidth=1;
  for(let x=0;x<W;x+=48){sky.beginPath();sky.moveTo(x,0);sky.lineTo(x,H);sky.stroke();}
  for(let y=16;y<H;y+=48){sky.beginPath();sky.moveTo(0,y);sky.lineTo(W,y);sky.stroke();}
}
function drawTerrain(){
  rock.clearRect(0,0,W,H);
  for(const p of arena.tunnelPosts.values()){
    const h=p.bottom-p.top;
    rock.fillStyle='#996941';rock.fillRect(p.x-2,p.top,4,h);
    rock.fillStyle='#d9a371';rock.fillRect(p.x-1,p.top,1,h);
    rock.fillStyle='#b98555';rock.fillRect(p.x-4,p.top,8,2);rock.fillRect(p.x-4,p.bottom-2,8,2);
  }
  const ground=arena.ground, fill=rock.createLinearGradient(0,215,0,H);
  fill.addColorStop(0,'#25505b');fill.addColorStop(1,'#10212b');rock.fillStyle=fill;
  for(let y=0;y<M;y++){
    let start=-1;
    for(let x=0;x<=N;x++){
      if(x<N&&ground[y*N+x]){if(start<0)start=x;}
      else if(start>=0){rock.fillRect(start*C,y*C,(x-start)*C,C);start=-1;}
    }
  }
  for(let y=1;y<M;y++)for(let x=0;x<N;x++){
    const mat=ground[y*N+x];
    if(mat>1){
      rock.fillStyle=materialColours[mat];rock.fillRect(x*C,y*C,C,C);
      if(mat===2&&(x+y*3)%5===0){rock.fillStyle='#293d45';rock.fillRect(x*C,y*C+3,C,1);}
    }
  }
  rock.beginPath();
  for(let y=1;y<M;y++)for(let x=0;x<N;x++){
    const i=y*N+x;
    if(ground[i]!==1)continue;
    const px=x*C,py=y*C;
    if(!ground[i-N]){rock.moveTo(px,py);rock.lineTo(px+C,py);}
    if(y<M-1&&!ground[i+N]){rock.moveTo(px,py+C);rock.lineTo(px+C,py+C);}
    if(x>0&&!ground[i-1]){rock.moveTo(px,py);rock.lineTo(px,py+C);}
    if(x<N-1&&!ground[i+1]){rock.moveTo(px+C,py);rock.lineTo(px+C,py+C);}
  }
  rock.strokeStyle='#7ad3cb';rock.lineWidth=1.12;rock.stroke();
  for(let y=1;y<M;y++)for(let x=0;x<N;x++){
    if(ground[y*N+x]!==1||((x*69+y*109+x*y*7)%43)>2)continue;
    rock.fillStyle=(x+y)%4?'#99f8df32':'#e1b07c55';rock.fillRect(x*C+1,y*C+1,2,1);
  }
}
function paintTrack(t,rig,colour){
  const {top,lower,wheels}=rig;
  ctx.save();ctx.lineJoin='round';ctx.lineCap='round';
  ctx.fillStyle='#10212c';ctx.strokeStyle=colour;ctx.lineWidth=1.45;
  ctx.beginPath();ctx.moveTo(top[0].x,top[0].y);
  for(const p of top.slice(1))ctx.lineTo(p.x,p.y);
  const last=lower.at(-1),first=lower[0];
  ctx.quadraticCurveTo(Math.max(top.at(-1).x,last.x)+5,(top.at(-1).y+last.y)/2,last.x,last.y);
  for(let i=lower.length-2;i>=0;i--)ctx.lineTo(lower[i].x,lower[i].y);
  ctx.quadraticCurveTo(Math.min(top[0].x,first.x)-5,(top[0].y+first.y)/2,top[0].x,top[0].y);
  ctx.closePath();ctx.fill();ctx.stroke();
  const spin=(t.roll??0)*.33;
  for(let i=0;i<wheels.length;i++){
    const p=wheels[i];
    ctx.fillStyle=p.contact?'#274b55':'#1a3341';ctx.lineWidth=1;
    ctx.beginPath();ctx.arc(p.x,p.y,p.r,0,2*Math.PI);ctx.fill();ctx.stroke();
    ctx.strokeStyle=colour;ctx.globalAlpha=.66;
    ctx.beginPath();ctx.moveTo(p.x+.9*Math.cos(spin+i),p.y+.9*Math.sin(spin+i));
    ctx.lineTo(p.x+2.15*Math.cos(spin+i),p.y+2.15*Math.sin(spin+i));ctx.stroke();
    ctx.globalAlpha=1;
  }
  // The small moving shoes make the belt read as a track, not a row of tyres.
  ctx.strokeStyle=colour;ctx.lineWidth=1.05;ctx.globalAlpha=.78;
  const phase=(t.tread??0)*.5;
  for(const [belt,dir] of [[lower,1],[top,-1]]){
    let distance=0,next=(phase*dir+6)%3.3;
    for(let i=1;i<belt.length;i++){
      const a=belt[i-1],b=belt[i],dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
      if(!len)continue;
      while(next<=distance+len){
        const f=(next-distance)/len,x=a.x+dx*f,y=a.y+dy*f;
        ctx.beginPath();ctx.moveTo(x+dy/len,y-dx/len);ctx.lineTo(x-dy/len,y+dx/len);ctx.stroke();
        next+=3.3;
      }
      distance+=len;
    }
  }
  ctx.restore();
}
function tank(t,active){
  if(t.broken||t.y>=H+23)return;
  const colour=t.hp?colours[t.i]:'#82939b',a=t.angle*Math.PI/180;
  const rig=tankTrackPose(t,(x,from)=>arena.surface(x,from)),bodyY=rig.y;
  paintTrack(t,rig,colour);
  ctx.save();ctx.translate(t.x,bodyY);
  ctx.save();ctx.rotate(t.tilt);ctx.scale(t.facing,1);
  ctx.fillStyle='#172e3d';ctx.strokeStyle=colour;ctx.lineWidth=1.45;ctx.lineJoin='round';
  ctx.beginPath();
  ctx.moveTo(-12,-2);ctx.lineTo(-10,-6);ctx.lineTo(-6,-6);ctx.lineTo(-4,-11.5);
  ctx.lineTo(5,-11.5);ctx.lineTo(8,-6);ctx.lineTo(12,-5);ctx.lineTo(12,-2);
  ctx.closePath();ctx.fill();ctx.stroke();
  ctx.restore();
  if(t.hp){ctx.beginPath();ctx.moveTo(0,-8);ctx.lineTo(Math.cos(a)*20*t.facing,-8-Math.sin(a)*20);
  ctx.strokeStyle=colour;ctx.lineWidth=active?3.6:2.7;ctx.stroke();}
  ctx.restore();
  if(t.hp){ctx.fillStyle=colour;ctx.font='bold 17px monospace';ctx.textAlign='center';ctx.fillText((active?'▼ ':'')+unitLabel(t)+(t.submerged?(arena.player===t.i&&(arena.phase==='drive'||arena.phase==='rollout')?' · AIR!':' · UNDER') : ''),t.x,bodyY-36);}
}
function infantry(t,active){
  if(t.broken||t.y>=H+16)return;
  const colour=colours[t.i],facing=t.facing,step=t.hopping?facing*2.4:Math.sin((t.roll??0)*.42)*3;
  ctx.save();ctx.translate(Math.round(t.x),Math.round(t.y));
  if(t.blastAir&&t.blastAngle&&!reduced.matches){ctx.translate(0,-9);ctx.rotate(t.blastAngle);ctx.translate(0,9);}
  ctx.strokeStyle=colour;ctx.fillStyle='#122a37';ctx.lineWidth=1.7;ctx.lineCap='round';
  ctx.beginPath();ctx.roundRect(-3.5,-13,7,9,2);ctx.fill();ctx.stroke();
  ctx.beginPath();ctx.moveTo(-2,-5);ctx.lineTo(-3+step,0);ctx.moveTo(2,-5);ctx.lineTo(3-step,0);ctx.stroke();
  ctx.fillStyle=colour;ctx.beginPath();ctx.arc(0,-16,3.25,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='#122a37';ctx.fillRect(facing<0?-3:0,-16,3,1);
  const a=t.angle*Math.PI/180;
  ctx.strokeStyle=colour;ctx.lineWidth=t.shell==='rocket'?2.55:1.5;ctx.beginPath();
  if(t.digging){
    const swing=(reduced.matches?0:Math.sin(t.digSwing)*.6)+(t.digPitch??0)*.48,side=facing;
    ctx.moveTo(1*side,-10);ctx.lineTo(8*side,-8+6*swing);ctx.stroke();
    ctx.fillStyle='#d7bc86';ctx.fillRect(side*9-1,-10+6*swing,3,4);
  }else{ctx.moveTo(0,-8);ctx.lineTo(Math.cos(a)*10*facing,-8-Math.sin(a)*10);ctx.stroke();}
  ctx.restore();
  if(t.swimming){
    const line=t.waterline;
    ctx.save();ctx.strokeStyle='#a1e1db';ctx.globalAlpha=.65;ctx.lineWidth=1;
    ctx.beginPath();ctx.moveTo(t.x-8,line);ctx.lineTo(t.x+8,line);ctx.stroke();ctx.restore();
  }
  ctx.fillStyle=colour;ctx.textAlign='center';ctx.font=(active?'bold 13':'10')+'px monospace';
  ctx.fillText((active?'▼ ':'')+unitLabel(t)+(t.submerged?' · UNDER':''),t.x,t.y-29);
}
function helicopter(t,active,time){
  if(!t.hp||t.broken)return;
  const colour=colours[t.i];
  ctx.save();ctx.translate(t.x,t.y);
  ctx.rotate(t.tilt);ctx.scale(t.facing,1);
  ctx.lineWidth=1.6;ctx.lineJoin='round';ctx.strokeStyle=colour;ctx.fillStyle='#142e3d';
  ctx.beginPath();ctx.moveTo(-5,3);ctx.lineTo(-23,-1);ctx.lineTo(-27,-6);ctx.lineTo(-23,-7);ctx.lineTo(-18,-3);
  ctx.lineTo(-9,-3);ctx.lineTo(-3,-7);ctx.lineTo(10,-7);ctx.lineTo(16,-3);
  ctx.lineTo(19,2);ctx.lineTo(14,5);ctx.lineTo(-5,5);ctx.closePath();ctx.fill();ctx.stroke();
  ctx.fillStyle=colour;ctx.globalAlpha=.55;ctx.fillRect(5,-5,8,5);ctx.globalAlpha=1;
  ctx.beginPath();ctx.moveTo(-2,5);ctx.lineTo(-4,9);ctx.moveTo(9,5);ctx.lineTo(10,9);
  ctx.moveTo(-8,9);ctx.lineTo(15,9);ctx.moveTo(-1,-7);ctx.lineTo(-1,-12);ctx.stroke();
  const w=t.landed||reduced.matches?19:16+6*Math.cos(time*34);
  ctx.fillRect(-1-w,-13,w*2,2);ctx.restore();
  ctx.fillStyle=colour;ctx.textAlign='center';ctx.font='bold 12px monospace';
  ctx.fillText((active?'▼ ':'')+unitLabel(t),t.x,t.y-25);
}
function readyBeacon(t,now){
  if(!t.hp)return;
  const pulse=reduced.matches?0:(1+Math.sin(now*.0032))*.5;
  const x=t.x,y=(t.rideY??t.y)-(t.kind==='tank'?4:8),r=(t.kind==='tank'||t.kind==='helicopter'?21:14)+pulse*2.5;
  ctx.save();ctx.strokeStyle=colours[t.i];ctx.lineWidth=2;ctx.globalAlpha=.78+pulse*.20;
  ctx.beginPath();
  for(const i of [-1,1])for(const j of [-1,1]){
    ctx.moveTo(x+i*(r-6),y+j*r);ctx.lineTo(x+i*r,y+j*r);ctx.lineTo(x+i*r,y+j*(r-6));
  }
  ctx.stroke();ctx.restore();
}
let planCache=null;
function currentBuildPlan(){
  const t=arena.activeUnit;
  const key=[arena.terrainRev,arena.water.rev,arena.buildAngle,arena.buildLength,
    ...arena.tanks.map(u=>[Math.round(u.x),Math.round(u.y),u.hp]),t.facing,t.air,t.swimming].join(',');
  if(!planCache||planCache.key!==key)planCache={key,plan:arena.buildPlan()};
  return planCache.plan;
}
function paintFlame(x,y,heat,time,phase=0){
  const flicker=reduced.matches?0:Math.sin(time*15+phase)*1.8;
  const h=Math.round(4+heat*10+flicker),px=Math.round(x),py=Math.round(y);
  ctx.globalAlpha=.45+heat*.42;ctx.fillStyle='#ff7a4d';
  ctx.fillRect(px-3,py-h*.65,6,h*.65);
  ctx.fillRect(px+(flicker>0?0:-2),py-h,3,h*.45);
  ctx.fillStyle='#ffd58e';ctx.fillRect(px-1,py-h*.52,3,h*.5);
  ctx.globalAlpha=1;
}
function paintStrikePreview(a){
  const columns=strikeColumns($('strikeType').value,Number($('strikeTarget').value));
  if(!columns.length)return;
  const half=$('strikeType').value==='split'?22:18;
  ctx.save();ctx.strokeStyle='#ffd59b';ctx.fillStyle='#ffd59b';ctx.lineWidth=1.2;
  ctx.globalAlpha=.10;ctx.fillRect(columns[0]-half,0,columns.at(-1)-columns[0]+2*half,H);
  ctx.globalAlpha=.68;ctx.setLineDash([4,5]);
  for(const x of columns){
    const y=Math.min(H-2,a.surface(x));
    ctx.beginPath();ctx.moveTo(x,9);ctx.lineTo(x,y);ctx.stroke();
    ctx.beginPath();ctx.ellipse(x,y-3,half,5,0,0,Math.PI*2);ctx.stroke();
  }
  ctx.restore();
}
function paint(now,dt){
  if(rev!==arena.terrainRev){drawTerrain();rev=arena.terrainRev;}
  const camera=Math.round(cameraX),parallax=Math.round(camera*.72);
  let accelerated=false;
  if(gpu){
    try{accelerated=gpu.draw(arena,camera,parallax,highSky.time,dt,reduced.matches);}
    catch(e){gpuFallback(gpu,e.message);}
  }
  if(accelerated)ctx.clearRect(0,0,viewW,H);
  else{
    ctx.save();ctx.translate(-parallax,0);
    ctx.drawImage(backdrop,0,0);
    highSky.paint(ctx);
    ctx.restore();
  }
  ctx.save();ctx.translate(-camera,0);
  if(!accelerated)paintWater(arena,camera);
  ctx.drawImage(terrain,0,0);
  for(const b of arena.chunks)for(const [x,y,mat] of b.cells){ctx.fillStyle=materialColours[mat]??'#447583';ctx.fillRect(x,y+b.dy,C,C);}
  const a=arena, t=a.activeUnit;
  paintTrees(a,camera,viewW);
  for(const pad of a.helipads)if(a.padReady(pad)){
    ctx.fillStyle=colours[pad.team];ctx.textAlign='center';ctx.font='10px monospace';
    ctx.fillText('HELIPAD',pad.x,pad.y+14);
  }
  if(!accelerated&&!reduced.matches)atmosphere.paint(ctx);
  paintSpray(a);
  const time=now/1000;
  for(const f of a.fireEffects())if(f.x>=camera-12&&f.x<=camera+viewW+12)paintFlame(f.x,f.y+(f.timber?9:0),f.fuel,time,f.x+f.y);
  if(a.strikeMode&&a.phase==='drive')paintStrikePreview(a);
  else if(a.buildMode&&a.phase==='drive'){
    const {cells,reason}=currentBuildPlan();
    ctx.save();ctx.fillStyle=reason?'#ff889c':'#c8ffe0';ctx.globalAlpha=.63;
    for(const i of cells)ctx.fillRect((i%N)*C,Math.floor(i/N)*C,C,C);
    ctx.restore();
  }else if(a.phase==='drive'&&t.hp&&!t.digging&&t.shell==='flame'){
    const ray=a.flamePath(t);
    ctx.save();ctx.strokeStyle='#ffac64';ctx.globalAlpha=.74;ctx.setLineDash([4,4]);
    ctx.beginPath();ctx.moveTo(ray.x0,ray.y0);ctx.lineTo(ray.x,ray.y);ctx.stroke();ctx.restore();
  }else if(a.phase==='drive'&&t.hp&&!t.digging&&t.shell==='rifle'){
    const points=a.rifleGuide(t);
    ctx.save();ctx.setLineDash([6,4]);ctx.beginPath();
    ctx.moveTo(points[0].x,points[0].y);
    for(let i=1;i<points.length;i++)ctx.lineTo(points[i].x,points[i].y);
    ctx.strokeStyle='#0b1624';ctx.lineWidth=4;ctx.stroke();
    ctx.strokeStyle=colours[t.i];ctx.lineWidth=1.5;ctx.stroke();ctx.restore();
  }else if(a.phase==='drive'&&t.hp&&!t.digging&&t.shell!=='dynamite'){
    const s=a.launch(t);ctx.fillStyle=colours[a.player];
    for(let i=1;i<=6;i++){
      const d=i*.055,light=t.shell==='rocket'||t.shell==='heliMissile';
      const x=s.x+s.vx*d+(light?.9:2.5)*a.wind*d*d,y=s.y+s.vy*d+G*(light?.24:.5)*d*d;
      if(a.solid(x,y)||a.water.at(x,y)>.4)break;
      ctx.globalAlpha=1-i*.125;
      ctx.beginPath();ctx.arc(x,y,3,0,Math.PI*2);ctx.fill();
    }
    ctx.globalAlpha=1;
  }
  ctx.save();ctx.strokeStyle='#cbf5f0';ctx.globalAlpha=.8;ctx.lineWidth=1;
  for(const b of a.bubbles){
    const x=Math.round(b.x),y=Math.round(b.y),r=b.size;
    if(r<1.65)ctx.strokeRect(x-1,y-1,2,2);
    else {ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.stroke();}
  }
  ctx.restore();
  // Keep the controlled unit visible when two units cross or share a spot.
  for(const h of a.tanks){
    const passenger=h.rope?a.tanks[h.rope.unit]:h===t&&a.phase==='drive'?a.ropeTarget(h):null;
    if(!passenger)continue;
    ctx.save();ctx.strokeStyle=h.rope?'#c4beaa':colours[h.i];ctx.lineWidth=1.3;
    if(!h.rope){ctx.setLineDash([3,3]);ctx.globalAlpha=.72;}
    ctx.beginPath();ctx.moveTo(h.x,h.y+7);ctx.lineTo(passenger.x,passenger.y-11);ctx.stroke();ctx.restore();
  }
  const paintUnit=p=>p.kind==='tank'?tank:p.kind==='helicopter'?helicopter:infantry;
  for(const p of a.tanks)if(p!==t)paintUnit(p)(p,false,time);
  paintUnit(t)(t,a.phase==='aim'||a.phase==='drive',time);
  if(a.phase==='aim')readyBeacon(t,now);
  for(const u of a.tanks)if(u.hp&&u.burn>.08)paintFlame(u.x+4,u.y-2,u.burn*.82,time,u.id*2.5);
  for(const p of a.wreck){
    if(p.gone||p.x<camera-30||p.x>camera+viewW+30)continue;
    ctx.save();ctx.translate(Math.round(p.x),Math.round(p.y));ctx.rotate(p.angle);
    ctx.fillStyle=p.colour;ctx.strokeStyle='#142632';ctx.lineWidth=.85;
    ctx.globalAlpha=a.water.at(p.x,p.y)>.45?.67:1;
    if(p.part==='wheel'){
      ctx.beginPath();ctx.arc(0,0,p.w/2,0,Math.PI*2);ctx.fill();ctx.stroke();
      ctx.fillStyle='#344d59';ctx.fillRect(-.65,-.65,1.3,1.3);
    }else if(p.part==='helmet'||p.part==='turret'||p.part==='track'){
      ctx.beginPath();ctx.roundRect(-p.w/2,-p.h/2,p.w,p.h,p.part==='helmet'?2.1:1.4);
      ctx.fill();ctx.stroke();
      if(p.part==='track'){
        ctx.strokeStyle='#b5c3c1';ctx.beginPath();
        for(let x=-p.w/2+2;x<p.w/2-1;x+=3){ctx.moveTo(x,-p.h*.35);ctx.lineTo(x,p.h*.35);}
        ctx.stroke();
      }
    }else{
      ctx.fillRect(-p.w/2,-p.h/2,p.w,p.h);
      if(p.w>5&&p.h>3)ctx.strokeRect(-p.w/2,-p.h/2,p.w,p.h);
    }
    ctx.restore();
  }
  for(const p of a.chips){
    ctx.save();ctx.translate(Math.round(p.x),Math.round(p.y));ctx.rotate(p.angle);
    ctx.globalAlpha=Math.min(1,p.life*2.2)*(p.wet?.56:1);
    ctx.fillStyle=p.colour;ctx.fillRect(-p.w/2,-p.h/2,p.w,p.h);ctx.restore();
  }
  rain.paint(ctx,reduced.matches);
  for(const f of a.flames){
    if(f.age<f.delay||!f.length)continue;
    const p=(f.age-f.delay)/.27;
    for(let i=0;i<4;i++){
      const d=p-i*.06;
      if(d<=0)continue;
      const x=Math.round(f.x0+(f.x-f.x0)*d),y=Math.round(f.y0+(f.y-f.y0)*d);
      const radius=1.5+2.5*d;
      ctx.fillStyle=i===0?'#ffe6a1':i===1?'#ffb05a':'#f67542';
      ctx.fillRect(x-radius,y-radius,radius*2,radius*2);
    }
  }
  if(a.bullets.length){
    ctx.save();ctx.strokeStyle='#ffe0a3';ctx.lineWidth=1.45;ctx.lineCap='round';
    for(const b of a.bullets){
      const trail=Math.min(b.age,.017);
      ctx.beginPath();ctx.moveTo(b.x-b.vx*trail,b.y-b.vy*trail);ctx.lineTo(b.x,b.y);ctx.stroke();
    }
    ctx.restore();
  }
  if(a.charge){
    const {x,y,left}=a.charge;
    ctx.fillStyle='#ef786e';ctx.fillRect(x-5,y-4,10,5);
    ctx.fillStyle='#fff1b1';ctx.fillRect(x+4,y-6,2,2);
    ctx.save();ctx.font='bold 12px monospace';ctx.textAlign='center';ctx.lineWidth=3;
    const label=Math.ceil(left)+'s';ctx.strokeStyle='#0b1624';ctx.strokeText(label,x,y-10);
    ctx.fillText(label,x,y-10);ctx.restore();
  }
  for(const s of a.shots){
    const size=s.type==='grenade'||s.type==='heliBomb'?3:4;
    ctx.fillStyle=s.type==='grenade'?'#a2dd9d':s.type==='airburst'?'#ffe4b1':s.type==='fireDrop'?'#ff7256':'#ffb470';ctx.fillRect(s.x-size,s.y-size,size*2,size*2);
    ctx.fillStyle='#fff4d1';ctx.fillRect(s.x-1,s.y-1,2,2);
  }
  for(const p of a.splatter){
    if(p.x<camera-8||p.x>camera+viewW+8)continue;
    ctx.globalAlpha=Math.min(1,p.life*1.8)*(p.wet?.48:p.rest?.65:1);
    ctx.fillStyle=p.colour;
    ctx.fillRect(Math.round(p.x),Math.round(p.y),p.rest&&!p.chunk?p.size+2:p.size,p.rest&&!p.chunk?1:p.size);
  }
  for(const p of a.dust){ctx.fillStyle=materialColours[p.material]??(p.size===2?'#ffce89':'#91d7cc');ctx.globalAlpha=Math.min(1,p.life*2.5);ctx.fillRect(p.x,p.y,p.size,p.size);}
  ctx.globalAlpha=1;
  for(const f of a.flashes){
    const progress=1-f.life/.36;
    ctx.beginPath();ctx.arc(f.x,f.y,f.rad*(.27+progress*.86),0,Math.PI*2);
    if(!reduced.matches&&progress<.45){ctx.fillStyle='rgba(255,186,96,'+(.32*(1-progress/.45))+')';ctx.fill();}
    ctx.strokeStyle='rgba(255,220,151,'+(1-progress)+')';ctx.lineWidth=2;ctx.stroke();
  }
  ctx.restore();
}
function beep(freq,duration,vol,style='triangle',end=freq/2){
  if(!sound||!audio||audio.state!=='running')return;
  const t=audio.currentTime,o=audio.createOscillator(),a=audio.createGain();
  o.type=style;o.frequency.setValueAtTime(freq,t);o.frequency.exponentialRampToValueAtTime(end,t+duration);a.gain.setValueAtTime(vol,t);a.gain.exponentialRampToValueAtTime(.0001,t+duration);
  o.connect(a);a.connect(audio.destination);o.start(t);o.stop(t+duration);
}
function weaponControls(){
  const t=arena.activeUnit,planting=t.shell==='dynamite';
  const bomb=t.shell==='heliBomb';
  $('angle').disabled=planting||bomb;
  $('power').disabled=planting||bomb||t.shell==='rifle'||t.shell==='flame';
  $('fire').disabled=planting&&!arena.canPlant()||t.kind==='helicopter'&&!arena.canFireHelicopter();
  const label=planting?'PLANT':bomb?'DROP':'FIRE';
  if($('fire').textContent!==label)$('fire').textContent=label;
}
function controls(){
  const t=arena.activeUnit,keys=arena.rounds(t);
  const available=key=>!(key in t.ammo)||t.ammo[key]>0;
  if(!keys.includes(t.shell)||!available(t.shell))t.shell=keys.find(available)??keys[0];
  $('angle').min=t.kind==='helicopter'?'-80':t.kind==='infantry'?'-35':'5';
  $('angle').max=t.kind==='helicopter'?'80':'175';
  $('angle').value=t.angle;$('power').value=t.power;
  $('angleValue').value=t.angle+'°';$('powerValue').value=t.power+'%';
  $('shell').replaceChildren(...keys.map(key=>{
    const opt=document.createElement('option');opt.value=key;opt.textContent=(types[key].short??types[key].name)+(key in t.ammo?' ×'+t.ammo[key]:'');opt.disabled=!available(key);return opt;
  }));
  $('shell').value=t.shell;
  weaponControls();
}
function roster(){
  for(let i=0;i<2;i++){
    const side=$('squad'+i);side.replaceChildren(...arena.team(i).map(t=>{
      const node=document.createElement('button');node.type='button';node.className='unit-chip';
      node.dataset.unit=t.id;
      const name=document.createElement('span');name.className='unit-name';name.textContent=unitLabel(t);node.append(name);
      node.addEventListener('click',()=>chooseUnit(t.id));
      return node;
    }));
  }
}
let seenFlightStock='';
function hud(){
  const t=arena.activeUnit,running=arena.phase==='drive',flying=running&&t.kind==='helicopter';
  $('flightKeys').hidden=!flying;
  $('flightReadout').hidden=!flying;
  $('ropeControls').hidden=!flying;
  if(flying){
    const passenger=t.rope?arena.tanks[t.rope.unit]:null;
    const target=arena.ropeTarget(t);
    const button=$('ropeAction'),label=passenger?'DROP':'PICK UP';
    if(button.textContent!==label)button.textContent=label;
    button.disabled=!passenger&&!target;
    button.title=passenger?'Drop passenger (G)':target?'Pick up '+unitName(target)+' (G)':'Hover above friendly infantry to pick them up';
    const fuel='Fuel '+Math.ceil(t.fuel/HELI_FUEL*100)+'%'+(t.landed?' · Landed':'')+(passenger?' · Carrying '+unitLabel(passenger):target?' · '+unitLabel(target)+' in reach':'');
    if($('flightReadout').textContent!==fuel)$('flightReadout').textContent=fuel;
    const stock=[t.id,t.ammo.heliMissile,t.ammo.heliBomb,t.serviceSerial].join(':');
    if(stock!==seenFlightStock){seenFlightStock=stock;controls();}
    const disabled=!arena.canFireHelicopter(t);
    if($('fire').disabled!==disabled)$('fire').disabled=disabled;
  }else seenFlightStock='';
  const building=running&&!!arena.buildMode,targeting=running&&!!arena.strikeMode;
  const weapons=$('controls'),deck=$('buildDeck');
  weapons.hidden=!running||building||targeting;weapons.disabled=weapons.hidden||!!arena.charge;
  deck.hidden=!building;deck.disabled=!building;
  $('strikeDeck').hidden=!targeting;$('strikeDeck').disabled=!targeting;
  $('strikeMode').hidden=!running||flying;
  $('strikeMode').disabled=!!arena.charge||arena.airCalls[arena.player]===0;
  $('buildMode').disabled=!!arena.charge;
  if(running&&t.shell==='dynamite'){
    const disabled=!arena.canPlant();if($('fire').disabled!==disabled)$('fire').disabled=disabled;
  }
  const stock='AIR ×'+arena.airCalls[arena.player];
  if($('strikeMode').textContent!==stock)$('strikeMode').textContent=stock;
  $('strikeMode').ariaPressed=String(targeting);

  if(running){
    const next=arena.driveTime.toFixed(1)+'s';
    if($('driveTime').textContent!==next){$('driveTime').textContent=next;$('driveGauge').value=arena.driveTime;}
    const tip=arena.charge?'Dynamite: '+Math.ceil(arena.charge.left)+'s. Move clear.':targeting?'Click the map or move the Target slider. Call uses your turn.':building?(currentBuildPlan().reason||'Set angle and length. Place uses your turn.'):flying?(t.fuel<=0?'Fuel empty. The helicopter is descending.':t.landed?'Hold Rise to take off. One attack ends the turn.':t.rope?'Drop now, or end the turn to keep carrying.':'Hover above friendly infantry to pick them up (G). Land on the helipad to resupply.'):t.submerged?'Submerged! Reach air before ending the turn.':t.kind==='tank'?'Hold left or right to drive and grind through soil and buildings.':t.swimming?'Swimming. Hold Down to dive; release to rise.':arena.digMode?'Dig mode: hold left or right to cut through soil or walls. Add up or down to angle the cut.':t.shell==='dynamite'?'Plant at your feet, then move clear before the five-second fuse runs out.':'Up to hop. E toggles Dig mode.';
    if($('tip').textContent!==tip)$('tip').textContent=tip;
  }
  const hopDisabled=!running||!arena.canHop();
  const canPlace=building&&!currentBuildPlan().reason;
  if($('placeBuild').disabled===canPlace)$('placeBuild').disabled=!canPlace;
  const swimming=running&&t.kind==='infantry'&&t.swimming&&!building&&!targeting;
  const sloping=running&&t.kind==='infantry'&&arena.digMode&&!swimming;
  $('waterKeys').hidden=!running||sloping||flying;
  $('waterKeys').classList.toggle('swimming',swimming);
  $('swimDown').hidden=!swimming;
  $('swimDown').classList.toggle('is-held',!!arena.swimDown);
  $('digSlope').hidden=!sloping;
  $('digUp').classList.toggle('is-held',!!arena.digUp);
  $('digDown').classList.toggle('is-held',!!arena.digDown);
  $('buildMode').ariaPressed=String(building);
  if($('hop').disabled!==hopDisabled)$('hop').disabled=hopDisabled;
  $('digMode').ariaPressed=String(!!arena.digMode);
  const ready=arena.phase==='aim';
  for(const u of arena.tanks){
    const node=document.querySelector('[data-unit="'+u.id+'"]'),hp=u.hp/(u.kind==='tank'?100:u.kind==='helicopter'?HELI_HP:60);
    const label='P'+(u.i+1)+' · '+unitName(u)+' · '+u.hp+' HP'+(u.carriedBy!=null?' · On rope':'');
    if(node.title!==label){
      node.title=label;node.setAttribute('aria-label',label);
      node.style.setProperty('--hp',hp*100+'%');node.classList.toggle('wrecked',!u.hp);
    }
    const selected=u===t&&arena.phase!=='over',disabled=!ready||u.i!==arena.player||!u.hp||u.carriedBy!=null;
    if(node.disabled!==disabled)node.disabled=disabled;
    node.classList.toggle('selected',selected);
    if(node.getAttribute('aria-pressed')!==String(selected))node.setAttribute('aria-pressed',String(selected));
  }
  if(!running&&arena.charge){
    const tip='Dynamite: '+Math.ceil(arena.charge.left)+'s. Waiting for detonation…';
    if($('tip').textContent!==tip)$('tip').textContent=tip;
  }
  const newPhase=arena.phase!==prevPhase||arena.player!==prevPlayer;
  if(!newPhase&&t.id===prevUnit&&arena.drownedUnit===prevDrowned)return;
  if(arena.player!==prevPlayer||running&&newPhase)followCamera();
  prevPhase=arena.phase;prevPlayer=arena.player;prevUnit=t.id;prevDrowned=arena.drownedUnit;
  document.documentElement.style.setProperty('--active',colours[arena.player]);
  for(let i=0;i<2;i++)$('wins'+(i+1)).textContent=wins[i]?'·'+wins[i]:'';
  const w=arena.wind;
  $('wind').textContent=w?'WIND '+(w<0?'←':'→')+' '+Math.abs(w):'WIND · CALM';
  $('wind').ariaLabel=w?'Wind '+Math.abs(w)+' of 7, blowing '+(w<0?'left':'right'):'Wind calm';
  $('drive').hidden=!ready;
  $('digMode').hidden=!running||t.kind!=='infantry';$('buildMode').hidden=!running||flying;
  $('drivePanel').classList.toggle('tank-controls',t.kind==='tank');
  $('drivePanel').classList.toggle('flight-controls',flying);
  $('drivePanel').hidden=!running;$('drive').closest('.drivebar').hidden=!running&&!ready;
  resetMotion();
  const name='P'+(t.i+1)+' · '+unitName(t);
  canvas.setAttribute('aria-label',ready?'Battlefield. Selected unit: '+name:'Battlefield with two squads, waterways, a bridge and buildings');
  if(ready){
    $('turn').textContent=name+' selected';$('tip').textContent='P'+(t.i+1)+': tap a unit or use the squad bar, then start your turn.';
    $('result').hidden=true;if(newPhase)$('drive').focus({preventScroll:true});
  }else if(running){
    controls();$('buildAngle').value=arena.buildAngle;$('buildLength').value=arena.buildLength;updateBuildInputs();$('turn').textContent=name;$('driveGauge').max=arena.driveBudget;$('driveGauge').value=arena.driveTime;
    $('driveLeft').focus({preventScroll:true});
  }else if(arena.drownedUnit){
    $('turn').textContent=name+' drowned';$('tip').textContent='Waiting for the battlefield to settle…';
  }else if(arena.phase==='rollout'){
    $('turn').textContent='Turn ended';$('tip').textContent='Waiting for the battlefield to settle…';
  }else if(arena.phase==='shot'){
    $('turn').textContent=arena.flames.length?'Flame burst':arena.shots.some(s=>s.type==='airburst'||s.type==='fireDrop')?'Air support inbound':'Shot away';$('tip').textContent='Waiting for the battlefield to settle…';
  }else{
    const winner=arena.winner;
    if(winner!==undefined){wins[winner]++;document.documentElement.style.setProperty('--active',colours[winner]);$('wins'+(winner+1)).textContent='·'+wins[winner];}
    $('winner').textContent=winner===undefined?'Draw':'Player '+(winner+1)+' wins';
    $('turn').textContent=$('winner').textContent;$('tip').textContent='Ready for another match?';$('result').hidden=false;
    $('again').focus({preventScroll:true});
    beep(380,.38,.055,'triangle',695);
  }
}
function reset(next=crypto.getRandomValues(new Uint32Array(1))[0]){
  planCache=null;seed=next>>>0;arena=new Arena(seed,{squads:true,starter,turnSeconds});followCamera();setCamera(centreOn(arena.activeUnit.x));roster();rev=-1;wetRev=-1;prevPhase='';prevPlayer=-1;atmosphere=new Atmosphere(seed,arena.wind,gpu);highSky=gpu?{time:0}:new Sky(seed,arena.wind);rain=new Rain(seed);drawBackdrop();
  if(gpu)try{gpu.reset(backdrop,seed,arena.wind);}catch(e){gpuFallback(gpu,e.message);}
  hud();
}
$('angle').addEventListener('input',e=>{arena.activeUnit.angle=Number(e.target.value);$('angleValue').value=e.target.value+'°';});
$('power').addEventListener('input',e=>{arena.activeUnit.power=Number(e.target.value);$('powerValue').value=e.target.value+'%';});
$('shell').addEventListener('change',e=>{arena.activeUnit.shell=e.target.value;weaponControls();});
function fire(){
  const kind=arena.activeUnit.shell;
  if(!arena.fire())return;
  hud();
  if(kind==='dynamite'){
    $('shell').selectedOptions[0].textContent='Dynamite ×'+arena.activeUnit.ammo.dynamite;
    $('driveLeft').focus({preventScroll:true});beep(410,.09,.034,'triangle',300);
  }else if(kind==='rifle')beep(280,.046,.047,'square',81);
  else if(kind==='flame')beep(102,.46,.035,'triangle',61);
  else beep(178,.28,.06,'sawtooth',52);
}
$('fire').addEventListener('click',fire);
let held=new Map(),pitchHeld=new Map(),diveHeld=new Set(),flightHeld=new Map();
function flight(key,dir){
  if(dir)flightHeld.set(key,dir);else flightHeld.delete(key);
  arena.steerFlight([...flightHeld.values()].at(-1)??0);
}
function applySteering(){
  const d=[...held.values()].at(-1)??0;
  arena.steer(d);
  $('driveLeft').classList.toggle('is-held',d<0);$('driveRight').classList.toggle('is-held',d>0);
}
function pitch(key,value){
  if(value)pitchHeld.set(key,value);else pitchHeld.delete(key);
  arena.setDigPitch([...pitchHeld.values()].at(-1)??0);
}
function dive(key,pressed){
  if(pressed)diveHeld.add(key);else diveHeld.delete(key);
  arena.setSwimDown(diveHeld.size>0);
}
function clearSteering(){
  held.clear();pitchHeld.clear();diveHeld.clear();flightHeld.clear();
  arena.steerFlight(0);
  arena.setDigPitch(0);arena.setSwimDown(false);applySteering();
}
function steering(key,dir){
  if(dir)held.set(key,dir);else held.delete(key);
  applySteering();
}
$('drive').addEventListener('click',()=>{if(arena.startDrive())hud();});
$('ropeAction').addEventListener('click',()=>{if(arena.toggleRope())hud();});
function setStrikeTarget(x){
  const slider=$('strikeTarget');
  slider.value=4*Math.round(clamp(x,0,W)/4);
  $('strikePos').value=Math.round(Number(slider.value)*100/W)+'%';
}
function toggleStrike(){
  if(!arena.toggleStrike())return;
  if(arena.strikeMode){clearSteering();setStrikeTarget(cameraX+viewW/2);}
  else followCamera();
  hud();
}
$('strikeTarget').max=W;
$('strikeTarget').addEventListener('input',e=>{const x=Number(e.target.value);setStrikeTarget(x);manualCamera();setCamera(centreOn(x));});
$('strikeMode').addEventListener('click',toggleStrike);
$('callStrike').addEventListener('click',()=>{
  if(arena.callStrike($('strikeType').value,Number($('strikeTarget').value))){
    followCamera();hud();beep(230,.25,.055,'triangle',420);
  }
});
function updateBuildInputs(){
  arena.buildAngle=Number($('buildAngle').value);arena.buildLength=Number($('buildLength').value);
  $('buildAngleValue').value=arena.buildAngle+'°';$('buildLengthValue').value=arena.buildLength;
}
for(const id of ['buildAngle','buildLength'])$(id).addEventListener('input',()=>{updateBuildInputs();hud();});
function toggleBuild(){if(arena.toggleBuild()){planCache=null;hud();}}
$('buildMode').addEventListener('click',toggleBuild);
$('placeBuild').addEventListener('click',()=>{if(arena.placeBuild()){hud();beep(160,.13,.045,'triangle',95);}});
$('digMode').addEventListener('click',()=>{if(arena.toggleDig())hud();});
$('hop').addEventListener('click',()=>{if(arena.hop())hud();});
$('park').addEventListener('click',()=>{if(arena.endDrive())hud();});
const inDrive=()=>arena.phase==='drive',inFlight=()=>inDrive()&&arena.activeUnit.kind==='helicopter';
const resetMotion=bindMotionInputs(document,window,[
  {button:$('driveLeft'),axis:'horizontal',dir:-1,apply:steering,allowed:inDrive,ms:180},
  {button:$('driveRight'),axis:'horizontal',dir:1,apply:steering,allowed:inDrive,ms:180},
  {button:$('flightUp'),axis:'vertical',dir:-1,apply:flight,allowed:inFlight,ms:260},
  {button:$('flightDown'),axis:'vertical',dir:1,apply:flight,allowed:inFlight,ms:260}
],clearSteering);
const pitchKeys={ArrowUp:-1,KeyW:-1,ArrowDown:1,KeyS:1};
for(const [id,d] of [['digUp',-1],['digDown',1]]){
  const b=$(id),key=e=>'slope-'+e.pointerId;
  b.addEventListener('pointerdown',e=>{
    if(!arena.digMode||e.button!==0)return;
    b.setPointerCapture(e.pointerId);pitch(key(e),d);
  });
  for(const type of ['pointerup','pointercancel','lostpointercapture'])
    b.addEventListener(type,e=>pitch(key(e),0));
}
const diveButton=$('swimDown');
diveButton.addEventListener('pointerdown',e=>{
  if(e.button!==0||!arena.activeUnit.swimming)return;
  diveButton.setPointerCapture(e.pointerId);dive('dive-'+e.pointerId,true);
});
for(const type of ['pointerup','pointercancel','lostpointercapture'])
  diveButton.addEventListener(type,e=>dive('dive-'+e.pointerId,false));
diveButton.addEventListener('contextmenu',e=>e.preventDefault());
diveButton.addEventListener('keydown',e=>{
  if(e.code==='Space'||e.code==='Enter'){e.preventDefault();e.stopPropagation();dive(e.code,true);}
});
diveButton.addEventListener('blur',()=>{dive('Space',false);dive('Enter',false);});
const directions={ArrowLeft:-1,ArrowRight:1,KeyA:-1,KeyD:1};
document.addEventListener('keyup',e=>{if(directions[e.code])steering(e.code,0);if(pitchKeys[e.code]){pitch(e.code,0);flight(e.code,0);}if(diveHeld.has(e.code))dive(e.code,false);});
function closeSettings(restoreFocus=false){
  settings.open=false;
  if(restoreFocus)settingsToggle.focus({preventScroll:true});
}
turnLength.addEventListener('change',()=>{
  turnSeconds=normaliseTurnSeconds(turnLength.valueAsNumber);
  turnLength.value=turnSeconds;arena.turnSeconds=turnSeconds;
  try{localStorage.setItem(TURN_LENGTH_KEY,String(turnSeconds));}catch{}
});
settings.addEventListener('toggle',()=>{if(settings.open)resetMotion();});
document.addEventListener('pointerdown',e=>{
  if(settings.open&&!settings.contains(e.target))closeSettings();
});
document.addEventListener('focusin',e=>{
  if(settings.open&&!settings.contains(e.target))closeSettings();
});
$('reset').addEventListener('click',()=>{closeSettings();reset();});
const reloadGame=$('reloadGame'),reloadGameStatus=$('reloadGameStatus');
const cleanBuildUrl=new URL(location.href);
if(cleanBuildUrl.searchParams.has('reloadBuild')){
  cleanBuildUrl.searchParams.delete('reloadBuild');
  try{history.replaceState(history.state,'',cleanBuildUrl);}catch{}
}
reloadGame.addEventListener('click',async()=>{
  if(!window.confirm('Reload Ridgefire? This restarts the match but keeps saved preferences.'))return;
  reloadGame.disabled=true;
  reloadGameStatus.hidden=false;
  reloadGameStatus.textContent='Checking for the latest build…';
  const target=new URL(location.href);
  target.searchParams.set('reloadBuild',String(Date.now()));
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),8000);
  try{
    const response=await fetch(target.href,{cache:'reload',signal:controller.signal});
    if(!response.ok||response.redirected||!(await response.text()).includes('id="reloadGame"'))
      throw new Error('Build unavailable');
    location.replace(target.href);
  }catch{
    reloadGameStatus.textContent='Could not reach the latest build. Your match is still open.';
    reloadGame.disabled=false;
  }finally{clearTimeout(timeout);}
});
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
    closeSettings(true);
    try{if(full())await leaveFull.call(document);else await requestFull.call(document.documentElement);}
    catch{ $('tip').textContent='Use your browser’s fullscreen control.'; }
    updateFull();
  });
}
$('again').addEventListener('click',()=>{starter=1-starter;reset();$('drive').focus({preventScroll:true});});
$('sound').addEventListener('click',async()=>{
  const Audio=window.AudioContext||window.webkitAudioContext;
  if(!Audio)return;
  sound=!sound;$('sound').ariaPressed=String(sound);$('sound').textContent=sound?'Sound on':'Sound off';
  if(sound){try{audio??=new Audio();await audio.resume();beep(480,.13,.045);}catch{sound=false;$('sound').ariaPressed='false';$('sound').textContent='Sound off';}}
});
document.addEventListener('keydown',e=>{
  if(settings.open){
    if(e.code==='Escape'){e.preventDefault();closeSettings(true);}
    return;
  }
  if(arena.phase==='drive'&&!e.target.closest('input,select')){
    if(arena.activeUnit.kind==='helicopter'&&pitchKeys[e.code]){e.preventDefault();if(!e.repeat)flight(e.code,pitchKeys[e.code]);return;}
    if(e.code==='KeyG'&&arena.activeUnit.kind==='helicopter'){e.preventDefault();if(!e.repeat&&arena.toggleRope())hud();return;}
    if(e.code==='KeyR'){e.preventDefault();if(!e.repeat)toggleStrike();return;}
    if(e.code==='Escape'&&arena.strikeMode){e.preventDefault();toggleStrike();return;}
    if(e.code==='KeyB'){e.preventDefault();if(!e.repeat)toggleBuild();return;}
    if(e.code==='KeyE'){e.preventDefault();if(!e.repeat&&arena.toggleDig())hud();return;}
    if(arena.activeUnit.kind==='infantry'&&pitchKeys[e.code]===1&&(!arena.digMode||arena.activeUnit.swimming)){
      e.preventDefault();dive(e.code,true);return;
    }
    if(arena.activeUnit.kind==='infantry'&&arena.digMode&&!arena.activeUnit.swimming&&pitchKeys[e.code]){e.preventDefault();if(!e.repeat)pitch(e.code,pitchKeys[e.code]);return;}
  }
  if(arena.phase==='drive'&&['ArrowUp','KeyW'].includes(e.code)&&!e.target.closest('input,select')){
    e.preventDefault();if(!e.repeat&&arena.hop())hud();return;
  }
  if(arena.phase==='drive'&&directions[e.code]&&!e.target.closest('input,select')){
    e.preventDefault();if(!e.repeat)steering(e.code,directions[e.code]);return;
  }
  if(!e.repeat&&e.code==='Space'&&!e.target.closest('button,input,select,summary,textarea,a')){e.preventDefault();fire();}
});
function gpuFallback(scene,reason){
  if(scene!==gpu)return;
  gpu=null;gpuCanvas.hidden=true;gpuState='CPU fallback';
  $('perf').title=reason??'WebGPU unavailable';
  scene.dispose();atmosphere=new Atmosphere(seed,arena.wind);highSky=new Sky(seed,arena.wind);wetRev=-1;
}
async function startGpu(){
  if(query.get('gpu')==='off')return;
  try{
    gpu=await GpuScene.open(gpuCanvas,gpuFallback);
    gpu.reset(backdrop,seed,arena.wind);
    atmosphere=new Atmosphere(seed,arena.wind,gpu);highSky={time:0};
    gpuCanvas.hidden=false;gpuState='WebGPU visuals';
  }catch(e){
    if(gpu)gpuFallback(gpu,e.message);
    else{gpuState='CPU fallback';$('perf').title=e.message;}
  }
}
const replay=query.get('seed');
reset(replay!==null&&/^\d{1,10}$/.test(replay)?Number(replay):Math.floor(Math.random()*0xffffffff));
void startGpu();
let then=performance.now(),acc=0,airClock=0,rainClock=0;
const rainAt=x=>rain.at(x);
function loop(now){
  const raw=now-then,dt=Math.min(.09,raw/1000);acc=Math.min(.09,acc+dt);then=now;
  if(raw>0&&raw<500)perf.samples.push(raw);
  while(acc>=1/120){
    if(++rainClock%2===0&&arena.phase!=='over')rain.step(arena,1/60);
    const start=performance.now();
    const original=new Set(arena.flashes),serial=arena.shotSerial;arena.step(1/120,rainAt);
    perf.sim+=performance.now()-start;
    if(arena.shotSerial!==serial)beep(280,.046,.047,'square',81);
    if(arena.flashes.some(f=>!original.has(f)))beep(100,.3,.075,'triangle',29);
    if(!reduced.matches){
      const start=performance.now();
      if(++airClock%4===0)atmosphere.step(arena);
      if(gpu)highSky.time+=1/120;else highSky.step(atmosphere.wind,1/120);
      perf.air+=performance.now()-start;
    }
    acc-=1/120;
  }
  const frameStart=performance.now();
  cameraStep(dt);paint(now,dt);hud();
  perf.draw+=performance.now()-frameStart;
  if(now>=perf.next&&perf.samples.length>=12){
    const n=perf.samples.length,average=perf.samples.reduce((a,b)=>a+b,0)/n;
    const p95=perf.samples.sort((a,b)=>a-b)[Math.min(n-1,Math.floor(n*.95))];
    const ms=x=>(x/n).toFixed(1);
    $('perf').textContent=gpuState+' · '+Math.round(1000/average)+' fps · p95 '+p95.toFixed(0)+' ms';
    $('perf').dataset.backend=gpu?'gpu':'cpu';
    $('perf').dataset.shown=String(gpu?.submissions??0);
    if(gpuState!=='CPU fallback')$('perf').title='Per frame: simulation '+ms(perf.sim)+' ms; air/sky '+ms(perf.air)+' ms; paint '+ms(perf.draw)+' ms; CPU water paint '+ms(perf.wet)+' ms.';
    perf.samples.length=0;perf.sim=perf.wet=perf.air=perf.draw=0;perf.next=now+800;
  }requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
if('serviceWorker' in navigator && /^https?:$/.test(location.protocol))
  window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).catch(console.warn),{once:true});
