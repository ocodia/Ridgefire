import {bindMotionInputs,gameKeyCommand,aimKeyStep} from './motion-input.mjs?v=61';
import {BattlefieldCamera,MAX_ZOOM,worldPoint} from './camera.mjs?v=61';
import {GpuScene} from './gpu-scene.mjs?v=61';
import {Rain} from './rain.mjs?v=61';
import {Atmosphere,vapourGrid} from './atmosphere.mjs?v=61';
import {Sky} from './sky.mjs?v=61';
import {WATER_WIDTH,WATER_HEIGHT} from './water.mjs?v=61';
import {Arena,ROCK,CLAY,SAND,GRAVEL,TOPSOIL,TURF,SILT,natural,infantryLimp,W,H,C,N,M,G,DRIVE_SECONDS,normaliseTurnSeconds,HELI_FUEL,HELI_HP,WAKE_LIFETIME,TANKS_PER_TEAM,tankTrackPose,types,strikeColumns,seeded,clamp} from './physics.mjs?v=61';
const $=id=>document.getElementById(id);
const canvas=$('field'),ctx=canvas.getContext('2d',{alpha:true});
const gpuCanvas=$('gpuScene'),query=new URLSearchParams(location.search);
let gpu=null,gpuState=query.get('gpu')==='off'?'CPU comparison':'Starting WebGPU';
const perf={samples:[],sim:0,wet:0,air:0,draw:0,next:0};
const settings=$('settings'),settingsToggle=settings.querySelector('summary'),turnLength=$('turnLength');
const TURN_LENGTH_KEY='ridgefire.turnSeconds';
let turnSeconds=DRIVE_SECONDS;
const rainMode=$('rainMode'),rainSeverity=$('rainSeverity'),rainSeverityValue=$('rainSeverityValue');
function updateRainControls(){
  rain.setOverride(rainMode.value,Number(rainSeverity.value));
  rainSeverityValue.value=rainSeverity.value+'×';
}
rainMode.addEventListener('change',updateRainControls);
rainSeverity.addEventListener('input',updateRainControls);
try{const saved=localStorage.getItem(TURN_LENGTH_KEY);if(saved!==null)turnSeconds=normaliseTurnSeconds(Number(saved));}catch{}
turnLength.value=turnSeconds;
const camera=new BattlefieldCamera(),pan=$('pan'),focusUnit=$('focusUnit'),fitMap=$('fitMap');
const zoomIn=$('zoomIn'),zoomOut=$('zoomOut'),zoomValue=$('zoomValue');
const pointers=new Map();
let view,paintedView,preferredZoom=1,autoCamera=true,drag=null,airSupportShot=false;
let inspection=null;
canvas.addEventListener('pointerleave',()=>{
  if(inspection?.mouse)inspection=null;
});
function syncCameraControls(shown){
  const max=Math.round(shown.maxX),px=clamp(Math.round(shown.x),0,max);
  if(Number(pan.max)!==max)pan.max=max;
  if(Number(pan.value)!==px)pan.value=px;
  if(pan.disabled!==!max)pan.disabled=!max;
  const canZoomIn=preferredZoom<MAX_ZOOM,canZoomOut=preferredZoom>camera.minZoom;
  if(zoomIn.disabled===canZoomIn)zoomIn.disabled=!canZoomIn;
  if(zoomOut.disabled===canZoomOut)zoomOut.disabled=!canZoomOut;
  const percent=Math.round(shown.zoom*100)+'%';
  if(zoomValue.value!==percent)zoomValue.value=percent;
}
function followCamera(enabled=true){
  autoCamera=enabled;
  focusUnit.setAttribute('aria-pressed',String(enabled));
}
function sizeCamera(){
  const width=Math.max(1,canvas.clientWidth),height=Math.max(1,canvas.clientHeight);
  if(width===camera.width&&height===camera.height)return;
  const atMinimum=preferredZoom===camera.minZoom;
  const centre=view?worldPoint(view,{x:view.width/2,y:view.height/2}):{x:W/2,y:H/2};
  camera.resize(width,height);
  preferredZoom=atMinimum?camera.minZoom:Math.max(preferredZoom,camera.minZoom);
  canvas.width=gpuCanvas.width=width;
  canvas.height=gpuCanvas.height=height;
  ctx.imageSmoothingEnabled=false;
  view=paintedView=camera.at(centre,{x:width/2,y:height/2},preferredZoom);
  inspection=null;clearCameraGesture();
}
function cameraStep(dt,immediate=false){
  if(!autoCamera||arena.strikeMode&&!immediate)return;
  const blend=immediate||reduced.matches?1:1-Math.exp(-dt*10);
  if(arena.phase==='shot'){
    let actions=arena.shots.length?arena.shots:arena.bullets;
    if(!actions.length){
      const impact=arena.flashes.at(-1)??(airSupportShot?arena.airImpacts.at(-1):null);
      if(impact)actions=[impact];
    }
    if(actions.length){
      view=camera.track(view,actions,preferredZoom,blend);
      return;
    }
    if(!immediate)return;
  }
  const unit=arena.activeUnit,target=camera.ground(unit.x,unit.y,preferredZoom);
  const x=view.x+(view.w-target.w)/2,y=view.y+(view.h-target.h)/2;
  view=camera.frame(x+(target.x-x)*blend,y+(target.y-y)*blend,preferredZoom);
}
function zoomBy(factor,anchor){
  const current=anchor&&autoCamera?paintedView:view;
  const zoom=clamp((anchor?current.zoom:preferredZoom)*factor,camera.minZoom,MAX_ZOOM);
  if(zoom===(anchor?current.zoom:preferredZoom))return;
  preferredZoom=zoom;
  if(anchor)followCamera(false);
  const screen=anchor??{x:current.width/2,y:current.height/2};
  view=camera.at(worldPoint(current,screen),screen,zoom);
  if(autoCamera&&!arena.strikeMode)cameraStep(0,true);
}
pan.addEventListener('input',()=>{
  followCamera(false);preferredZoom=paintedView.zoom;
  view=camera.frame(Number(pan.value),paintedView.y,preferredZoom);
});
zoomIn.addEventListener('click',()=>zoomBy(1.25));
zoomOut.addEventListener('click',()=>zoomBy(1/1.25));
fitMap.addEventListener('click',()=>{
  followCamera(false);preferredZoom=camera.minZoom;
  view=camera.frame(0,H,preferredZoom);
});
focusUnit.addEventListener('click',()=>{followCamera();cameraStep(0,true);});
canvas.addEventListener('wheel',e=>{
  if(settings.open||!e.deltaY)return;
  e.preventDefault();
  const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?canvas.clientHeight:1);
  zoomBy(Math.exp(-clamp(delta,-160,160)*.003),screenPoint(e));
},{passive:false});

function screenPoint(e){
  const rect=canvas.getBoundingClientRect();
  return {x:(e.clientX-rect.left)*canvas.width/rect.width,y:(e.clientY-rect.top)*canvas.height/rect.height};
}
function gesture(){
  const [a,b]=pointers.values();
  return b?{x:(a.x+b.x)/2,y:(a.y+b.y)/2,distance:Math.max(1,Math.hypot(b.x-a.x,b.y-a.y))}:a;
}
function clearCameraGesture(){
  const captured=[...pointers.keys()];
  pointers.clear();drag=null;canvas.classList.remove('dragging');
  for(const id of captured)if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);
}
function startDrag(moved,shown=paintedView){
  const start=gesture();
  drag={start,point:worldPoint(shown,start),zoom:shown.zoom,moved,arena,phase:arena.phase};
}
canvas.addEventListener('pointerdown',e=>{
  if(e.button!==0||settings.open||pointers.size>=2||
    pointers.size&&(e.pointerType!=='touch'||gesture().type!=='touch'))return;
  pointers.set(e.pointerId,{...screenPoint(e),type:e.pointerType});
  canvas.setPointerCapture(e.pointerId);
  startDrag(pointers.size===2);
  if(pointers.size===2){followCamera(false);inspection=null;canvas.classList.add('dragging');}
});
canvas.addEventListener('pointermove',e=>{
  const point=screenPoint(e);
  if(!pointers.has(e.pointerId)){
    if(!drag&&e.pointerType==='mouse')inspection={mouse:true,...point};
    return;
  }
  pointers.set(e.pointerId,{...point,type:e.pointerType});
  const current=gesture();
  if(!drag.moved&&Math.hypot(current.x-drag.start.x,current.y-drag.start.y)<6)return;
  drag.moved=true;
  inspection=null;
  followCamera(false);canvas.classList.add('dragging');
  const zoom=drag.start.distance?drag.zoom*current.distance/drag.start.distance:drag.zoom;
  view=camera.at(drag.point,current,zoom);preferredZoom=view.zoom;
});
for(const type of ['pointerup','pointercancel','lostpointercapture'])
  canvas.addEventListener(type,e=>{
    if(!pointers.has(e.pointerId))return;
    const screen=screenPoint(e);
    if(type==='pointerup'&&!drag.moved&&Math.hypot(screen.x-drag.start.x,screen.y-drag.start.y)<6
      &&arena===drag.arena&&arena.phase===drag.phase&&!settings.open){
      const point=worldPoint(paintedView,screen);
      if(screen.x>=0&&screen.x<canvas.width&&screen.y>=0&&screen.y<canvas.height&&point.x>=0&&point.x<W){
        if(arena.strikeMode)setStrikeTarget(point.x);
        else if(arena.buildMode&&arena.buildShape==='shelter'){
          $('shelterOffset').value=4*Math.round((point.x-arena.activeUnit.x)/4);updateBuildInputs();
        }
        else{
          if(e.pointerType!=='mouse')inspection={...point,until:performance.now()+2600};
          if(arena.phase==='aim')chooseFieldUnit(point,e.pointerType==='touch');
        }
      }
    }
    pointers.delete(e.pointerId);
    if(pointers.size)startDrag(true,view);
    else clearCameraGesture();
  });
window.addEventListener('blur',clearCameraGesture);
const cameraResize=new ResizeObserver(sizeCamera);
cameraResize.observe(canvas);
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
function paintWater(a,camera,viewW){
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
const materialColours={2:'#78817f',3:'#ad8c63',4:'#588485',5:'#65757b',6:'#a7e5e7',7:'#aabbab',8:'#db9e5f',9:'#d8ba74',10:'#52795e',
  1:'#513d41',[ROCK]:'#68769b',[CLAY]:'#b6743b',[SAND]:'#edbf64',[GRAVEL]:'#606374',
  [SILT]:'#797545',[TOPSOIL]:'#362426',[TURF]:'#6a4930'};

// World-aligned patterns keep exposed faces stationary through terrain redraws.
function groundPattern(mat){
  const tile=document.createElement('canvas');
  tile.width=192;tile.height=96;
  const g=tile.getContext('2d'),r=seeded(mat*7919);
  g.fillStyle=materialColours[mat];g.fillRect(0,0,tile.width,tile.height);
  if(mat===ROCK){
    // Stagger the joints and wrap them across the texture edges.
    const joints=Array.from({length:6},()=>Array.from({length:8},()=>
      [Math.floor(r()*16),Math.floor(r()*10)]));
    const point=(x,y)=>{
      const [dx,dy]=joints[(y+6)%6][(x+8)%8];
      return [x*24+dx,y*16+dy];
    };
    for(let y=-1;y<6;y++)for(let x=-1;x<8;x++){
      const a=point(x,y),b=point(x+1,y),c=point(x+1,y+1),d=point(x,y+1);
      g.beginPath();g.moveTo(...a);g.lineTo(...b);g.lineTo(...c);g.lineTo(...d);g.closePath();
      g.fillStyle=['#4d587e','#667da2','#586989','#818cae'][(x+8+3*(y+6))%4];
      g.fill();g.strokeStyle='#25304a';g.stroke();
      g.beginPath();g.moveTo(a[0]+1,a[1]+1);g.lineTo(b[0]-1,b[1]+1);
      g.strokeStyle='#cad8faad';g.stroke();
      if((x+y)%3===0){
        g.beginPath();g.moveTo(...d);g.lineTo((a[0]+c[0])/2,b[1]+5);g.lineTo(...b);
        g.strokeStyle='#334356';g.stroke();
      }
    }
  }
  // Use different silhouettes as well as colour at the four-pixel cell scale.
  if(mat===SAND||mat===SILT){
    const layers=mat===SAND?
      ['#c58c40','#ffe498','#fff1bf']:['#4a523a','#98915a','#b6ad78'];
    for(let y=0;y<tile.height;y+=8){
      const phase=r()*Math.PI*2;
      for(let x=0;x<tile.width;x+=2){
        const bend=Math.round(1.4*Math.sin(x*Math.PI/16+phase));
        const row=y+2+bend;
        g.fillStyle=layers[0];g.fillRect(x,row,2,1);
        g.fillStyle=layers[1];g.fillRect(x,row+2,2,1);
        if(r()<.18){g.fillStyle=layers[2];g.fillRect(x,row+3,2,1);}
      }
    }
  }
  if(mat===GRAVEL){
    for(let y=0;y<tile.height;y+=4)for(let x=0;x<tile.width;x+=6){
      const px=x+Math.floor(r()*3),w=2+Math.floor(r()*4);
      g.fillStyle='#333846';g.fillRect(px,y,w,4);
      g.fillStyle=r()<.55?'#929ba3':'#bea891';g.fillRect(px,y,w,2);
      g.fillStyle='#e0d6bd';g.fillRect(px+1,y,1,1);
    }
  }
  if(mat===TOPSOIL||mat===TURF){
    for(let x=0;x<tile.width;x+=6)for(let y=0;y<tile.height;y+=4){
      const dx=x+Math.floor(r()*4);
      g.fillStyle=r()<.5?'#b37a44':'#825234';
      g.fillRect(dx,y,1,2);g.fillRect(dx+1,y+2,1,2);
    }
  }
  for(let i=0;i<(mat===SAND?900:340);i++){
    const x=Math.floor(r()*tile.width),y=Math.floor(r()*tile.height);
    const w=mat===1||mat===CLAY?1+Math.floor(r()*4):1;
    g.fillStyle=r()<.5?'#130e2166':'#ffde9944';
    g.fillRect(x,y,w,(mat===1||mat===CLAY)&&w===3?2:1);
  }
  return rock.createPattern(tile,'repeat');
}
const terrainFills={...materialColours};
for(const mat of [1,ROCK,CLAY,SAND,GRAVEL,TOPSOIL,TURF,SILT])terrainFills[mat]=groundPattern(mat);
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
        ctx.fillRect(c.x+(reduced.matches?0:a.leafOffset(c)),c.y,w,c.h);
      }
    }
  }
}
function paintLeaves(a,camera,viewW){
  if(reduced.matches)return;
  ctx.save();
  for(const leaf of a.leaves){
    if(leaf.x<camera||leaf.x>camera+viewW)continue;
    ctx.globalAlpha=Math.min(1,leaf.life*2);
    ctx.fillStyle=['#6e9b58','#8bb169','#acba69'][leaf.tone];
    const w=1+Math.abs(Math.cos(leaf.angle))*3;
    ctx.fillRect(Math.round(leaf.x),Math.round(leaf.y),Math.round(w),leaf.fallen?1:2);
  }
  ctx.restore();
}
const unitLabel=t=>t.kind==='helicopter'?'H1':t.kind==='tank'?'T'+(t.slot+1):'I'+(t.slot-TANKS_PER_TEAM+1);
const unitName=t=>t.kind==='helicopter'?'Helicopter':t.kind==='tank'?'Tank '+(t.slot+1):'Infantry '+(t.slot-TANKS_PER_TEAM+1);
const colours=['#65f1da','#ff91ae'];
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
let arena, rev, prevPhase, prevPlayer, prevUnit, prevDrowned, wins=[0,0],seed=0, starter=0, atmosphere,highSky,rain,sound=false,audio;
let skyStars;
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
  const tile=document.createElement('canvas');tile.width=tile.height=384;
  const stars=tile.getContext('2d');
  stars.fillStyle='#c2dbe9';
  for(let i=0;i<24;i++){
    stars.globalAlpha=.16+r()*.50;
    stars.fillRect(Math.floor(r()*384),Math.floor(r()*384),i%9?1:2,i%9?1:2);
  }
  skyStars=ctx.createPattern(tile,'repeat');
}
const hollows=[];
function paintHollows(a,camera,viewW){
  for(const {x,top,bottom} of hollows){
    if(x<camera-C||x>camera+viewW)continue;
    const ridge=Math.round(10+5*Math.sin(x/13)+3*Math.sin(x/5));
    const tooth=Math.round(3+7*Math.max(0,Math.cos(x*.41))**5);
    for(let y=top;y<bottom;y+=C){
      if(a.water.at(x+2,y+2)>.2)continue;
      ctx.fillStyle=y<top+tooth?'#070b17':y>=bottom-ridge?'#202e45':'#111829';
      ctx.fillRect(x,y,C,C);
      if(y===bottom-C){
        ctx.fillStyle='#344159';ctx.fillRect(x,y+2,C,2);
        if(x%12===0){ctx.fillStyle='#52627b';ctx.fillRect(x,y+1,2,1);}
      }
    }
  }
}
function drawTerrain(){
  rock.clearRect(0,0,W,H);
  for(const p of arena.tunnelPosts.values()){
    const h=p.bottom-p.top;
    rock.fillStyle='#996941';rock.fillRect(p.x-2,p.top,4,h);
    rock.fillStyle='#d9a371';rock.fillRect(p.x-1,p.top,1,h);
    rock.fillStyle='#b98555';rock.fillRect(p.x-4,p.top,8,2);rock.fillRect(p.x-4,p.bottom-2,8,2);
  }
  for(const l of arena.shelterLadders){
    if(!arena.ladderIntact(l))continue;
    rock.fillStyle=l.shaft?'#b59f76':'#a58160';
    for(const dx of [-5,4])rock.fillRect(l.x+dx,l.top,2,l.bottom-l.top);
    rock.fillStyle=l.shaft?'#edce91':'#d0ab7f';
    for(let y=l.top+4;y<l.bottom-1;y+=6)rock.fillRect(l.x-5,y,11,1);
  }
  const ground=arena.ground;
  // These spans are also used for tunnels cut during play. Open shafts see sky.
  hollows.length=0;
  for(let x=0;x<N;x++){
    let roof=-1;
    for(let y=0;y<M;y++){
      const mat=ground[y*N+x];
      if(!mat)continue;
      if(roof>=0&&y>roof+1)hollows.push({x:x*C,top:(roof+1)*C,bottom:y*C});
      roof=natural(mat)||mat===8?y:-1;
    }
  }
  const depth=rock.createLinearGradient(0,245,0,H);
  depth.addColorStop(0,'#170f2000');depth.addColorStop(1,'#100d1f88');
  for(let y=1;y<M;y++)for(let x=0;x<N;x++){
    const mat=ground[y*N+x];
    if(!mat)continue;
    let end=x+1;
    if(natural(mat))while(end<N&&ground[y*N+end]===mat)end++;
    rock.fillStyle=terrainFills[mat];rock.fillRect(x*C,y*C,(end-x)*C,C);
    if(mat===1){rock.fillStyle=depth;rock.fillRect(x*C,y*C,(end-x)*C,C);}
    if(mat===2&&(x+y*3)%5===0){rock.fillStyle='#293d45';rock.fillRect(x*C,y*C+3,C,1);}
    x=end-1;
  }
  rock.beginPath();
  for(let y=1;y<M;y++)for(let x=0;x<N;x++){
    const i=y*N+x;
    if(!natural(ground[i]))continue;
    const px=x*C,py=y*C;
    if(ground[i]===TURF&&!ground[i-N]){
      const tuft=(x*17+y*7+x*y)%13;
      rock.fillStyle='#52863d';rock.fillRect(px,py,C,4);
      rock.fillStyle=tuft<6?'#c4e96d':'#8ed95a';
      rock.fillRect(px,py,C,2);
      if(tuft<5)rock.fillRect(px+tuft%3,py-1,1,2);
    }else if(!ground[i-N]){rock.moveTo(px,py);rock.lineTo(px+C,py);}
    if(y<M-1&&!ground[i+N]){rock.moveTo(px,py+C);rock.lineTo(px+C,py+C);}
    if(x>0&&!ground[i-1]){rock.moveTo(px,py);rock.lineTo(px,py+C);}
    if(x<N-1&&!ground[i+1]){rock.moveTo(px+C,py);rock.lineTo(px+C,py+C);}
  }
  rock.strokeStyle='#edc49a99';rock.lineWidth=1;rock.stroke();
  for(const l of arena.shelterLadders){
    if(l.shaft||!arena.ladderIntact(l))continue;
    rock.fillStyle='#654e3f';rock.fillRect(l.x-5,l.top,10,3);
    rock.fillStyle='#ddba88';rock.fillRect(l.x-2,l.top+1,4,1);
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
  const chunter=reduced.matches?0:t.engineShake??0;
  ctx.save();ctx.translate(t.x,bodyY-chunter);
  const lurch=reduced.matches?0:(t.engineStumble??0)*t.facing*.13;
  ctx.save();ctx.rotate(t.tilt+lurch);ctx.scale(t.facing,1);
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
function paintTankSparks(a,camera,viewW){
  if(reduced.matches)return;
  ctx.save();
  ctx.lineWidth=1.4;
  for(const p of a.engineSparks){
    if(p.x<camera-12||p.x>camera+viewW+12)continue;
    const fade=p.life/p.max,x=Math.round(p.x),y=Math.round(p.y);
    ctx.globalAlpha=fade;
    ctx.strokeStyle=fade>.65?'#fff0ab':'#e99b50';
    ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x-p.vx*.05,y-p.vy*.05);ctx.stroke();
  }
  ctx.restore();
}
function infantry(t,active,time){
  if(!t.hp||t.broken||t.y>=H+16)return;
  const colour=colours[t.i],facing=t.facing,phase=(t.roll??0)*.42;
  const stride=t.hopping?facing*2.4:Math.sin(phase)*3;
  const walking=active&&arena.phase==='drive'&&Math.abs(arena.driveVx)>4&&
    !t.air&&!t.swimming&&!t.ladder&&!t.digging;
  const limp=walking&&!reduced.matches?infantryLimp(t):0;
  const weightShift=limp*Math.max(0,Math.cos(phase*facing));
  const leftStep=stride*(facing<0?1-.65*limp:1);
  const rightStep=stride*(facing>0?1-.65*limp:1);
  ctx.save();ctx.translate(Math.round(t.x),Math.round(t.y));
  const prone=arena.infantryProne(t);
  const injury=clamp(1-t.hp/60,0,1);
  const recoil=reduced.matches?0:t.rifleLean??0;
  if(prone){ctx.translate(recoil*7,-4);ctx.rotate(Math.sign(t.blastSpin||t.facing)*Math.PI/2);ctx.translate(0,8);}
  else if(t.blastAir&&t.blastAngle&&!reduced.matches){ctx.translate(0,-9);ctx.rotate(t.blastAngle);ctx.translate(0,9);}
  else if(!reduced.matches&&!t.ladder){
    const sway=injury**2*(.16*Math.sin(time*5+t.id)+.06*Math.sin(time*8));
    ctx.translate(0,weightShift*1.6);
    ctx.rotate(recoil+sway-facing*weightShift*.19);
  }
  ctx.strokeStyle=colour;ctx.fillStyle='#122a37';ctx.lineWidth=1.7;ctx.lineCap='round';
  ctx.beginPath();ctx.roundRect(-3.5,-13,7,9,2);ctx.fill();ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-2,-5);ctx.lineTo(-3+leftStep,-Math.max(0,stride)*limp*.8);
  ctx.moveTo(2,-5);ctx.lineTo(3-rightStep,-Math.max(0,-stride)*limp*.8);
  ctx.stroke();
  ctx.fillStyle=colour;ctx.beginPath();ctx.arc(0,-16,3.25,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='#122a37';ctx.fillRect(facing<0?-3:0,-16,3,1);
  const a=t.angle*Math.PI/180;
  ctx.strokeStyle=colour;ctx.lineWidth=t.shell==='rocket'?2.55:1.5;ctx.beginPath();
  if(!prone&&(t.digging||active&&arena.phase==='drive'&&arena.digMode)){
    const stroke=t.digging&&!reduced.matches?Math.sin(t.digSwing)*.6:0;
    const bladeY=-7+6*(stroke+(t.digPitch??0)*.48);
    ctx.strokeStyle='#d7bc86';ctx.moveTo(facing,-11);ctx.lineTo(facing*9,bladeY);ctx.stroke();
    ctx.fillStyle='#bcd0d2';ctx.fillRect(facing*10-2,bladeY-2,4,4);
    ctx.fillStyle='#6f8791';ctx.fillRect(facing*10-2,bladeY+2,4,1);
  }else if(!prone){ctx.moveTo(0,-8);ctx.lineTo(Math.cos(a)*10*facing,-8-Math.sin(a)*10);ctx.stroke();}
  ctx.restore();
  if(t.swimming){
    const line=t.waterline;
    ctx.save();ctx.strokeStyle='#a1e1db';ctx.globalAlpha=.65;ctx.lineWidth=1;
    ctx.beginPath();ctx.moveTo(t.x-8,line);ctx.lineTo(t.x+8,line);ctx.stroke();ctx.restore();
  }
  ctx.fillStyle=colour;ctx.textAlign='center';ctx.font=(active?'bold 13':'10')+'px monospace';
  ctx.fillText((active?'▼ ':'')+unitLabel(t)+(t.submerged?' · UNDER':arena.unitBenched(t)||t.dazed>0?' · DAZED':''),t.x,t.y-(prone?14:29));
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
  const key=[arena.terrainRev,arena.water.rev,arena.buildShape,arena.buildAngle,arena.buildLength,arena.shelterWidth,arena.shelterHeight,arena.shelterOffset,(arena.driveTime*10)|0,
    ...arena.tanks.map(u=>[Math.round(u.x),Math.round(u.y),u.hp]),t.facing,t.air,t.swimming].join(',');
  if(!planCache||planCache.key!==key)planCache={key,plan:arena.buildPreview()};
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
let aimCache=null;
function paintAimGuide(a,t,shown){
  const waterTick=Math.floor((a.floatTime??0)*8);
  const key=[a.terrainRev,t.id,t.shell,t.angle,t.power,t.facing,t.x,t.y,
    t.kind==='helicopter'?t.vx:0,t.kind==='helicopter'?t.vy:0,a.firingWind,waterTick].join('/');
  if(aimCache?.key!==key){
    const offsets=t.shell==='split'?[-66,0,66]:[0];
    const traces=t.shell==='flame'?[-.21,0,.21].map(offset=>{
      const {x0,y0,x,y}=a.flamePath(t,offset);
      return {path:[{x:x0,y:y0},{x,y}],bounces:[]};
    }):
      offsets.map(offset=>a.aimTrace(t,0,a.firingWind,offset));
    const scatter=[];
    if(t.shell!=='flame')for(const offset of offsets){
      for(const bias of [-1,-.66,-.33,.33,.66,1]){
        const {impact}=a.aimTrace(t,bias,a.firingWind,offset,false);
        if(impact)scatter.push(impact);
      }
    }
    const calm=t.shell==='flame'||!a.firingWind?null:a.aimTrace(t,0,0,0,false).impact;
    aimCache={key,traces,scatter,calm};
  }
  const {traces,scatter,calm}=aimCache,rgb=t.shell==='flame'?'#ffc47e':colours[t.i];
  ctx.save();
  ctx.lineCap='round';ctx.lineJoin='round';
  for(const trace of traces){
    if(trace.path.length<2)continue;
    const [start,...rest]=trace.path;
    ctx.beginPath();ctx.moveTo(start.x,start.y);
    for(const p of rest)ctx.lineTo(p.x,p.y);
    ctx.setLineDash([1,9]);ctx.lineWidth=4;ctx.strokeStyle='#0b1723';
    ctx.globalAlpha=.85;ctx.stroke();
    ctx.lineWidth=2;ctx.strokeStyle=rgb;ctx.globalAlpha=.86;ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.fillStyle=rgb;ctx.strokeStyle=rgb;ctx.lineWidth=1.2;
  ctx.globalAlpha=.55;
  for(const {x,y} of scatter){
    ctx.fillRect(x-1,y-1,2,2);
    ctx.beginPath();ctx.moveTo(x-3,y+3);ctx.lineTo(x+3,y+3);ctx.stroke();
  }
  for(const trace of traces){
    ctx.globalAlpha=.65;
    for(const {x,y} of trace.bounces){
      ctx.beginPath();ctx.moveTo(x-3,y-3);ctx.lineTo(x,y);ctx.lineTo(x+3,y-3);ctx.stroke();
    }
    if(!trace.impact)continue;
    const {x,y}=trace.impact;
    ctx.globalAlpha=.92;
    ctx.beginPath();ctx.arc(x,y,5,0,2*Math.PI);ctx.stroke();
    ctx.fillRect(x-1,y-1,2,2);
  }
  const target=traces[Math.floor(traces.length/2)]?.impact;
  if(calm&&target&&Math.abs(target.x-calm.x)>=4){
    const {x,y}=target,side=Math.sign(a.firingWind);
    const row=clamp(y-15,16,H-12);
    const tail=x-side*Math.min(Math.abs(x-calm.x),50);
    ctx.strokeStyle='#ffd99a';ctx.globalAlpha=.86;
    ctx.beginPath();ctx.moveTo(tail,row);ctx.lineTo(x,row);
    ctx.lineTo(x-side*4,row-3);ctx.moveTo(x,row);ctx.lineTo(x-side*4,row+3);ctx.stroke();
    ctx.fillStyle='#ffd99a';ctx.fillRect(tail-1,row-1,2,2);
  }
  const {x:left,y:top,w,h,scale}=shown,pad=18/scale;
  const right=left+w,bottom=top+h;
  if(target&&(target.x<left||target.x>right||target.y<top||target.y>bottom)){
    const x=clamp(target.x,left+pad,right-pad),y=clamp(target.y,top+pad,bottom-pad);
    const size=6/scale;
    ctx.translate(x,y);ctx.rotate(Math.atan2(target.y-y,target.x-x));
    ctx.strokeStyle=rgb;ctx.globalAlpha=.85;
    ctx.lineWidth=1.5/scale;
    ctx.beginPath();ctx.moveTo(-size,-size*.8);ctx.lineTo(0,0);ctx.lineTo(-size,size*.8);ctx.stroke();
  }
  ctx.restore();
}
function paintStrikePreview(a){
  const columns=strikeColumns($('strikeType').value,Number($('strikeTarget').value));
  if(!columns.length)return;
  const half={split:22,bunker:12,fire:18}[$('strikeType').value];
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
const groundNames={1:'Soil',[ROCK]:'Fractured rock',[CLAY]:'Clay',[SAND]:'Sand',
  [GRAVEL]:'Gravel',[SILT]:'Silt',[TOPSOIL]:'Topsoil',[TURF]:'Turf'};
const groundInfo=$('groundInfo');
function inspectGround(a,t,shown,now){
  let i=-1;
  if(inspection?.until<now)inspection=null;
  if(inspection&&!a.shovelHeld&&!a.buildMode&&!a.strikeMode){
    const {x,y}=inspection.mouse?worldPoint(shown,inspection):inspection;
    if(x>=0&&x<W&&y>=0&&y<H&&x>=shown.x&&x<shown.x+shown.w&&y>=shown.y&&y<shown.y+shown.h)
      i=Math.floor(y/C)*N+Math.floor(x/C);
  }
  if(!natural(a.ground[i])&&a.phase==='drive'&&a.digMode&&t.kind==='infantry'){
    const dir=a.driveDir||t.facing;
    const x=t.x+(a.digDown&&!a.driveDir?0:dir*6);
    const from=t.y+(a.digDown?t.foot:-18);
    const y=a.surface(x,from);
    if(y<=t.y+18)i=y/C*N+Math.floor(x/C);
    if(a.shovelHeld&&natural(a.ground[a.digCell]))i=a.digCell;
  }
  const mat=a.ground[i];
  const hidden=!natural(mat)||a.phase==='over';
  if(groundInfo.hidden!==hidden)groundInfo.hidden=hidden;
  if(hidden)return;
  const contact=a.water.contacts.get(i);
  const wet=contact?.mat===mat?contact.wet:0;
  const percent=Math.round(wet*100);
  const name=mat===SILT&&wet>=.5?'Mud':groundNames[mat];
  const [label,reading,meter]=groundInfo.children;
  if(label.textContent!==name){
    label.textContent=name;
    groundInfo.style.setProperty('--sample',materialColours[mat]);
  }
  const text=percent+'% saturated';
  if(reading.textContent!==text){reading.textContent=text;meter.value=percent;}
  ctx.strokeStyle='#fff4bf';ctx.lineWidth=1;
  ctx.strokeRect(i%N*C-1.5,Math.floor(i/N)*C-1.5,C+3,C+3);
}
function paintSky(shown){
  const {x,y,w,scale}=shown,parallax=x*.72;
  ctx.save();ctx.setTransform(scale,0,0,scale,-parallax*scale,-y*scale);
  if(y<0){
    const gradient=ctx.createLinearGradient(0,-900,0,0);
    gradient.addColorStop(0,'#081020');gradient.addColorStop(1,'#0d1728');
    ctx.fillStyle=gradient;ctx.fillRect(parallax,y,w,-y);
    ctx.fillStyle=skyStars;ctx.fillRect(parallax,y,w,-y);
  }
  ctx.drawImage(backdrop,0,0);
  if(parallax<0)ctx.drawImage(backdrop,0,0,1,H,parallax,0,-parallax,H);
  if(parallax+w>W)ctx.drawImage(backdrop,W-1,0,1,H,W,0,parallax+w-W,H);
  highSky.paint(ctx);
  ctx.restore();
}
const smokePuff=document.createElement('canvas');
smokePuff.width=smokePuff.height=16;
const puff=smokePuff.getContext('2d'),smokeTint=puff.createRadialGradient(7,8,1,8,8,8);
smokeTint.addColorStop(0,'#b0c2d7d9');
smokeTint.addColorStop(.53,'#95adc48c');
smokeTint.addColorStop(1,'#8095b000');
puff.fillStyle=smokeTint;puff.fillRect(0,0,16,16);
function paintShellSmoke(wake,{x,y,w,h}){
  ctx.save();
  for(const p of wake){
    const life=p.life/WAKE_LIFETIME,radius=8+(1-life)*9;
    if(p.x+radius<x||p.x-radius>x+w||p.y+radius<y||p.y-radius>y+h)continue;
    ctx.globalAlpha=.65*life**1.4;
    ctx.drawImage(smokePuff,p.x-radius,p.y-radius,2*radius,2*radius);
  }
  ctx.restore();
}
function paint(now,dt){
  if(rev!==arena.terrainRev){drawTerrain();rev=arena.terrainRev;}
  let gpuView=null;
  if(gpu){
    try{gpuView=gpu.draw(arena,view,highSky.time,dt,reduced.matches);}
    catch(e){gpuFallback(gpu,e.message);}
  }
  const shown=paintedView=gpuView??view;
  const {x:camera,y:top,w:viewW,scale}=shown;
  syncCameraControls(shown);
  if(gpuView)ctx.clearRect(0,0,canvas.width,canvas.height);
  else paintSky(shown);
  ctx.save();ctx.setTransform(scale,0,0,scale,-camera*scale,-top*scale);
  const a=arena, t=a.activeUnit,time=now/1000;
  paintHollows(a,camera,viewW);

  if(!gpuView&&top+shown.h>0)paintWater(a,camera,viewW);
  ctx.drawImage(terrain,0,0);
  // Moisture changes independently of geometry, including while water sleeps.
  ctx.save();
  for(const [i,p] of a.water.contacts){
    const x=i%N*C;
    if(!natural(p.mat)||x<camera-C||x>camera+viewW||p.mat!==a.ground[i])continue;
    const y=Math.floor(i/N)*C;
    const exposed=!a.ground[i-N];
    // Narrow seep routes stay inside the soil. Broader wet patches show
    // through, with glints reserved for surfaces exposed to air.
    if(!exposed){
      const col=i%N;
      const left=col>0?(a.water.contacts.get(i-1)?.wet??0):0;
      const right=col<N-1?(a.water.contacts.get(i+1)?.wet??0):0;
      if(Math.min(left,right)<.08)continue;
    }
    ctx.globalAlpha=Math.sqrt(p.wet);
    ctx.fillStyle=p.mat===SILT?'#342725b8':'#17233785';
    ctx.fillRect(x,y,C,C);
    if(p.wet>.06&&exposed){
      ctx.fillStyle=p.wet>=.8?'#aef4ff':'#65cfff';
      ctx.fillRect(x,y+1,Math.ceil(C*p.wet),p.wet>=.6?2:1);
      if(p.wet>=.8)ctx.fillRect(x+1,y+3,1,1);
    }
  }
  ctx.restore();
  for(const b of arena.chunks)for(const [x,y,mat] of b.cells){ctx.fillStyle=materialColours[mat]??'#447583';ctx.fillRect(x,y+b.dy,C,C);}
  if(a.phase==='drive'&&!a.strikeMode&&!a.buildMode&&(t.kind!=='infantry'||a.infantryMode()==='fire')&&t.hp&&!t.digging&&!a.infantryStunned(t)&&t.shell!=='dynamite'&&!(t.kind==='helicopter'&&t.landed))
    paintAimGuide(a,t,shown);
  paintTrees(a,camera,viewW);
  paintLeaves(a,camera,viewW);
  for(const pad of a.helipads)if(a.padReady(pad)){
    ctx.fillStyle=colours[pad.team];ctx.textAlign='center';ctx.font='10px monospace';
    ctx.fillText('HELIPAD',pad.x,pad.y+14);
  }
  if(!reduced.matches){
    if(!gpuView&&top+shown.h>vapourGrid.top)atmosphere.paint(ctx);
    if(a.wake.length)paintShellSmoke(a.wake,shown);
  }
  paintSpray(a);
  for(const f of a.fireEffects())if(f.x>=camera-12&&f.x<=camera+viewW+12)paintFlame(f.x,f.y+(f.timber?9:0),f.fuel,time,f.x+f.y);
  if(a.strikeMode&&a.phase==='drive')paintStrikePreview(a);
  else if(a.buildMode&&a.phase==='drive'){
    const {cells,tiles,reason}=currentBuildPlan();
    ctx.save();ctx.globalAlpha=.68;
    for(const i of cells){
      ctx.fillStyle=reason?'#ff889c':tiles?(tiles.get(i)===3?'#edb680':'#c0cbc5'):'#c8ffe0';
      ctx.fillRect((i%N)*C,Math.floor(i/N)*C,C,C);
    }
    ctx.restore();
  }else if(a.fillMode&&a.canFill(t)){
    const trace=a.soilGuide(t);
    ctx.save();ctx.strokeStyle='#deb083';ctx.globalAlpha=.45;ctx.setLineDash([2,5]);
    ctx.beginPath();for(const [i,p] of trace.entries())i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y);
    ctx.stroke();ctx.restore();
  }
  ctx.save();ctx.strokeStyle='#cbf5f0';ctx.globalAlpha=.8;ctx.lineWidth=1;
  for(const b of a.bubbles){
    const x=Math.round(b.x),y=Math.round(b.y),r=b.size;
    if(r<1.65)ctx.strokeRect(x-1,y-1,2,2);
    else {ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.stroke();}
  }
  ctx.restore();
  for(const e of a.evaporators){
    if(e.x<camera-20||e.x>camera+viewW+20)continue;
    const x=Math.round(e.x),y=Math.round(e.y);
    ctx.fillStyle='#172833';ctx.fillRect(x-6,y-9,12,9);
    ctx.strokeStyle=colours[e.team];ctx.lineWidth=1;
    ctx.strokeRect(x-6.5,y-9.5,13,9);
    ctx.fillStyle=e.steam>.1?'#ebfbe4':'#96bccc';
    ctx.fillRect(x-3,y-7,6,2);ctx.fillRect(x-4,y-3,8,1);
  }
  for(const p of a.soilSpray){
    const x=Math.round(p.x),y=Math.round(p.y);
    ctx.fillStyle='#dea873';ctx.fillRect(x-1,y-1,p.size,p.size);
    if(p.size>2){ctx.fillStyle='#9f7250';ctx.fillRect(x-1,y+1,2,1);}
  }
  // Keep the controlled unit visible when two units cross or share a spot.
  for(const h of a.tanks){
    const passenger=h.rope?a.tanks[h.rope.unit]:h===t&&a.phase==='drive'?a.ropeTarget(h):null;
    if(!passenger)continue;
    ctx.save();ctx.strokeStyle=h.rope?'#c4beaa':colours[h.i];ctx.lineWidth=1.3;
    if(!h.rope){ctx.setLineDash([3,3]);ctx.globalAlpha=.72;}
    ctx.beginPath();ctx.moveTo(h.x,h.y+7);ctx.lineTo(passenger.x,passenger.y-a.ropeHook(passenger));ctx.stroke();ctx.restore();
  }
  const paintUnit=p=>p.kind==='tank'?tank:p.kind==='helicopter'?helicopter:infantry;
  for(const p of a.tanks)if(p!==t)paintUnit(p)(p,false,time);
  paintUnit(t)(t,a.phase==='aim'||a.phase==='drive',time);
  paintTankSparks(a,camera,viewW);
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
  rain.paint(ctx,shown,reduced.matches);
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
    const size=Math.max(2/scale,s.type==='grenade'||s.type==='heliBomb'?3:4);
    ctx.fillStyle=s.type==='grenade'?'#a2dd9d':s.type==='bunker'?'#e0d8ff':s.type==='airburst'?'#ffe4b1':s.type==='fireDrop'?'#ff7256':'#ffb470';ctx.fillRect(s.x-size,s.y-size,size*2,size*2);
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
  inspectGround(a,t,shown,now);
  ctx.restore();
}
function beep(freq,duration,vol,style='triangle',end=freq/2,delay=0){
  if(!sound||!audio||audio.state!=='running')return;
  const t=audio.currentTime+delay,o=audio.createOscillator(),a=audio.createGain();
  o.type=style;o.frequency.setValueAtTime(freq,t);o.frequency.exponentialRampToValueAtTime(end,t+duration);a.gain.setValueAtTime(vol,t);a.gain.exponentialRampToValueAtTime(.0001,t+duration);
  o.connect(a);a.connect(audio.destination);o.start(t);o.stop(t+duration);
}
function weaponControls(){
  const t=arena.activeUnit,planting=t.shell==='dynamite';
  const bomb=t.shell==='heliBomb',stunned=arena.infantryStunned(t);
  $('angle').disabled=planting||bomb;
  $('power').disabled=planting||bomb||t.shell==='rifle'||t.shell==='flame';
  $('fire').disabled=stunned||planting&&!arena.canPlant()||t.kind==='helicopter'&&!arena.canFireHelicopter();
  const label=planting?'PLANT':bomb?'DROP':'FIRE';
  if($('fire').textContent!==label)$('fire').textContent=label;
}
function controls(){
  const t=arena.activeUnit,keys=arena.rounds(t);
  const available=key=>!(key in t.ammo)||t.ammo[key]>0;
  if(!keys.includes(t.shell)||!available(t.shell))t.shell=keys.find(available)??keys[0];
  $('angle').min=t.kind==='helicopter'?'-80':t.kind==='infantry'?'-35':'5';
  $('angle').max=t.kind==='helicopter'?'80':'175';
  $('angle').setAttribute('aria-keyshortcuts',t.kind==='helicopter'?'I K':'W S ArrowUp ArrowDown I K');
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
    button.title=passenger?'Drop passenger (G)':target?'Pick up '+unitName(target)+' (G)':'Hover above friendly infantry or tanks to pick them up';
    const fuel='Fuel '+Math.ceil(t.fuel/HELI_FUEL*100)+'%'+(t.landed?' · Landed':'')+(passenger?' · Carrying '+unitLabel(passenger):target?' · '+unitLabel(target)+' in reach':'');
    if($('flightReadout').textContent!==fuel)$('flightReadout').textContent=fuel;
    const stock=[t.id,t.ammo.heliMissile,t.ammo.heliBomb,t.serviceSerial].join(':');
    if(stock!==seenFlightStock){seenFlightStock=stock;controls();}
    const disabled=!arena.canFireHelicopter(t);
    if($('fire').disabled!==disabled)$('fire').disabled=disabled;
  }else seenFlightStock='';
  const stunned=arena.infantryStunned(t);
  const building=running&&!!arena.buildMode,targeting=running&&!!arena.strikeMode;
  const infantry=running&&t.kind==='infantry',selectedMode=infantry?arena.infantryMode():null;
  const filling=selectedMode==='fill'&&!targeting,excavating=selectedMode==='excavate'&&!targeting;
  const modeRow=$('infantryModes');
  modeRow.hidden=!infantry;
  modeRow.closest('.controls').classList.toggle('infantry-tools',infantry);
  for(const button of infantryModeButtons){
    button.ariaPressed=String(!targeting&&button.dataset.infantryMode===selectedMode);
    button.disabled=!infantry||stunned||!!arena.charge;
  }
  const weapons=$('controls'),deck=$('buildDeck');
  weapons.hidden=!running||building||targeting||excavating;weapons.disabled=weapons.hidden||!!arena.charge||stunned;
  weapons.classList.toggle('fill-controls',filling);
  $('power').closest('label').hidden=filling;
  $('shell').closest('label').hidden=filling;
  $('fire').hidden=filling;
  $('fillSoil').hidden=!filling;
  $('fillSoil').disabled=!filling||!arena.canFill(t);
  $('fillSoil').classList.toggle('is-held',arena.fillHeld);
  deck.hidden=!building;deck.disabled=!building;
  $('strikeDeck').hidden=!targeting;$('strikeDeck').disabled=!targeting;
  $('strikeMode').hidden=!running||flying;
  $('strikeMode').disabled=stunned||!!arena.charge||arena.airCalls[arena.player]===0;
  $('buildMode').disabled=stunned||!!arena.charge;

  const evaporator=$('evaporator');
  evaporator.hidden=!running||t.kind!=='infantry'||building||targeting;
  const evapStock=arena.evaporatorStock[t.i],evapLabel='EVAP ×'+evapStock;
  if(evaporator.textContent!==evapLabel)evaporator.textContent=evapLabel;
  evaporator.disabled=evaporator.hidden||!arena.evaporatorSite(t);
  const evapHelp=evapStock?'Place a persistent puddle evaporator at your feet (V)':'No evaporators left for this team';
  if(evaporator.title!==evapHelp){evaporator.title=evapHelp;evaporator.setAttribute('aria-label',evapHelp);}

  if(running&&!flying&&t.shell!=='dynamite'&&$('fire').disabled!==!!stunned)$('fire').disabled=!!stunned;
  if(running&&t.shell==='dynamite'){
    const disabled=!arena.canPlant();if($('fire').disabled!==disabled)$('fire').disabled=disabled;
  }
  const stock='AIR ×'+arena.airCalls[arena.player];
  if($('strikeMode').textContent!==stock)$('strikeMode').textContent=stock;
  $('strikeMode').ariaPressed=String(targeting);

  if(running){
    const next=arena.driveTime.toFixed(1)+'s';
    if($('driveTime').textContent!==next){$('driveTime').textContent=next;$('driveGauge').value=arena.driveTime;}
    const tip=stunned?(t.blastAir?'Knocked off your feet.':'Dazed · misses the next team turn.') :arena.charge?'Dynamite: '+Math.ceil(arena.charge.left)+'s. Move clear.':targeting?'J / L to move target, Q to change strike, Space to call.':building?(currentBuildPlan().reason||(arena.buildShape==='shelter'?'Click to position. Space builds a storey and spends turn time.':'Set angle and length. Place ends your turn.')):flying?(t.fuel<=0?'Fuel empty. The helicopter is descending.':t.landed?'Hold Rise to take off. One attack ends the turn.':t.rope?'Drop now, or end the turn to keep carrying.':'Hover above friendly infantry or tanks to pick them up (G). Land on the helipad to resupply.'):t.submerged?'Submerged! Reach air before ending the turn.':t.kind==='tank'?'A / D to drive · ↑ / ↓ quick aim · W / S fine aim · J / L power.':t.swimming?'Enter hops while your head is above water · ↓ dives.':filling?'Aim with W / S or I / K. Hold Space to spray. A / D turns while spraying.':excavating?'Hold Space to use the shovel. A / D digs sideways; S digs down.':t.shell==='dynamite'?'Plant at your feet, then move clear before the five-second fuse runs out.':arena.ladderAt(t)?'Hold W or ↑ to climb up; ↓ to climb down. A / D steps off.':'↑ / ↓ quick aim · W / S fine aim · Enter to jump.';
    if($('tip').textContent!==tip)$('tip').textContent=tip;
  }
  const hopDisabled=!running||!arena.canHop();
  const climbing=running&&!targeting&&!!arena.ladderAt(t);
  for(const button of ladderButtons){
    button.hidden=!infantry||!building||targeting;
    button.disabled=button.hidden||!arena.shaftLadderPlan(t,Number(button.dataset.ladderDirection));
  }
  $('climbKeys').hidden=!climbing;
  const shelter=building&&arena.buildShape==='shelter';
  $('shapeChoice').hidden=!building||t.kind!=='infantry';
  $('buildDeck').classList.toggle('shelter-deck',shelter);
  $('buildDeck').classList.toggle('with-shapes',building&&t.kind==='infantry');
  for(const control of document.querySelectorAll('.shelter-range'))control.hidden=!shelter;
  for(const control of document.querySelectorAll('.beam-range'))control.hidden=shelter;
  const plan=building?currentBuildPlan():null;
  const label=shelter?(plan?.cost?'BUILD '+plan.cost.toFixed(1)+'s':'BUILD'):'PLACE';
  if($('placeBuild').textContent!==label)$('placeBuild').textContent=label;
  const canPlace=building&&!plan.reason;
  if($('placeBuild').disabled===canPlace)$('placeBuild').disabled=!canPlace;
  const swimming=running&&t.kind==='infantry'&&t.swimming&&!targeting;
  const waterHop=running&&t.kind==='infantry'&&!targeting&&arena.waterTakeoff(t)!==null;
  const sloping=running&&t.kind==='infantry'&&arena.digMode&&!swimming;
  $('waterKeys').hidden=!running||sloping&&!waterHop||flying||climbing;
  $('hop').textContent=swimming||waterHop?'WATER HOP':'HOP';
  $('waterKeys').classList.toggle('swimming',swimming);
  $('swimDown').hidden=!swimming;
  $('swimDown').classList.toggle('is-held',!!arena.swimDown);
  $('digSlope').hidden=!sloping||climbing;
  $('shovel').hidden=!sloping||climbing;
  $('shovel').disabled=!arena.canShovel();
  $('shovel').classList.toggle('is-held',arena.shovelHeld);
  $('drivePanel').classList.toggle('infantry-movement',infantry);
  $('digUp').classList.toggle('is-held',!!arena.digUp);
  $('digDown').classList.toggle('is-held',!!arena.digDown);
  $('buildMode').ariaPressed=String(building);
  if($('hop').disabled!==hopDisabled)$('hop').disabled=hopDisabled;

  const ready=arena.phase==='aim';
  for(const u of arena.tanks){
    const node=document.querySelector('[data-unit="'+u.id+'"]'),hp=u.hp/(u.kind==='tank'?100:u.kind==='helicopter'?HELI_HP:60);
    const label='P'+(u.i+1)+' · '+unitName(u)+' · '+u.hp+' HP'+(u.carriedBy!=null?' · On rope':u.hp&&arena.unitBenched(u)?' · Dazed, sitting out':'');
    if(node.title!==label){
      node.title=label;node.setAttribute('aria-label',label);
      node.style.setProperty('--hp',hp*100+'%');node.classList.toggle('wrecked',!u.hp);node.classList.toggle('benched',arena.unitBenched(u));
    }
    const selected=u===t&&arena.phase!=='over',disabled=!ready||u.i!==arena.player||!arena.canCommand(u);
    if(node.disabled!==disabled)node.disabled=disabled;
    node.classList.toggle('selected',selected);
    if(node.getAttribute('aria-pressed')!==String(selected))node.setAttribute('aria-pressed',String(selected));
  }
  if(!running&&arena.charge){
    const tip='Dynamite: '+Math.ceil(arena.charge.left)+'s. Waiting for detonation…';
    if($('tip').textContent!==tip)$('tip').textContent=tip;
  }
  const tips=arena.phase==='aim'||running
    ?building?(shelter?'J/L width · I/K height · U/O position · Space build · Esc back':'J/L angle · I/K length · Space place · Esc back')
      :targeting?'J/L target · Q strike type · Space call · Esc back'
      :t.kind==='tank'?'A/D drive · ↑/↓ quick aim · W/S fine aim · J/L power · Q round · B build · R air · Space fire · X end'
      :t.kind==='helicopter'?'WASD fly · I/K aim · J/L power · Q round · G rope · Space fire/drop · X end'
      :filling?'W/S or I/K aim · Enter jump · Hold Space spray · A/D move or turn · E excavate · B build · T fire'
      :excavating?'Hold Space shovel · A/D direction · W/S slope · W/↑ climb up · ↓ climb down · Enter jump · B build · F fill · T fire · X end'
      :'A/D move · ↑/↓ quick aim · W/S fine aim · Enter jump · J/L power · Q round · Space fire · E excavate · B build · F fill · X end'+(climbing?' · W/↑ climb up · ↓ climb down':swimming?' · ↓ dive':'')
    :'';
  const hint=$('unitKeys');if(hint.textContent!==tips)hint.textContent=tips;
  hint.hidden=!tips;
  const newPhase=arena.phase!==prevPhase||arena.player!==prevPlayer;
  if(newPhase)airSupportShot=arena.phase==='shot'&&arena.shots.some(shot=>shot.owner<0);
  const w=Math.round(arena.wind);
  const windLabel=w?'WIND '+(w<0?'←':'→')+' '+Math.abs(w):'WIND · CALM';
  const detail=w?'Wind '+Math.abs(w)+' of 7, blowing '+(w<0?'left':'right'):'Wind calm';
  if($('wind').textContent!==windLabel){$('wind').textContent=windLabel;$('wind').ariaLabel=detail;}
  if(!newPhase&&t.id===prevUnit&&arena.drownedUnit===prevDrowned)return;
  if(arena.player!==prevPlayer||running&&newPhase)followCamera();
  prevPhase=arena.phase;prevPlayer=arena.player;prevUnit=t.id;prevDrowned=arena.drownedUnit;
  document.documentElement.style.setProperty('--active',colours[arena.player]);
  for(let i=0;i<2;i++)$('wins'+(i+1)).textContent=wins[i]?'·'+wins[i]:'';
  $('drive').hidden=!ready;
  $('buildMode').hidden=!running||flying||infantry;
  $('drivePanel').classList.toggle('tank-controls',t.kind==='tank');
  $('drivePanel').classList.toggle('flight-controls',flying);
  $('drivePanel').hidden=!running;$('drive').closest('.drivebar').hidden=!running&&!ready;
  resetMotion();
  const name='P'+(t.i+1)+' · '+unitName(t);
  canvas.setAttribute('aria-label',ready?'Battlefield. Selected unit: '+name:'Battlefield with two squads, waterways, a bridge and buildings');
  if(ready){
    $('turn').textContent=name+' selected';$('tip').textContent='P'+(t.i+1)+': 1–9 or tap to select · Enter to start · ? for keys.';
    $('result').hidden=true;if(newPhase)$('drive').focus({preventScroll:true});
  }else if(running){
    controls();$('buildAngle').value=arena.buildAngle;$('buildLength').value=arena.buildLength;
    for(const id of ['shelterWidth','shelterHeight','shelterOffset'])$(id).value=arena[id];
    $('buildShape').value='shelter';updateBuildInputs();$('turn').textContent=name;$('driveGauge').max=arena.driveBudget;$('driveGauge').value=arena.driveTime;
    canvas.focus({preventScroll:true});
  }else if(arena.drownedUnit){
    $('turn').textContent=name+' drowned';$('tip').textContent='Waiting for the battlefield to settle…';
  }else if(arena.phase==='rollout'){
    $('turn').textContent='Turn ended';$('tip').textContent='Waiting for the battlefield to settle…';
  }else if(arena.phase==='shot'){
    $('turn').textContent=arena.flames.length?'Flame burst':arena.shots.some(s=>s.type==='airburst'||s.type==='fireDrop'||s.type==='bunker')?'Air support inbound':'Shot away';$('tip').textContent='Waiting for the battlefield to settle…';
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
  inspection=null;clearCameraGesture();planCache=aimCache=null;
  seed=next>>>0;arena=new Arena(seed,{squads:true,starter,turnSeconds});
  preferredZoom=1;followCamera();cameraStep(0,true);
  roster();rev=-1;wetRev=-1;prevPhase='';prevPlayer=-1;atmosphere=new Atmosphere(seed,arena.wind,gpu);highSky=gpu?{time:0}:new Sky(seed,arena.wind);rain=new Rain(seed);updateRainControls();drawBackdrop();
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
    canvas.focus({preventScroll:true});beep(410,.09,.034,'triangle',300);
  }else if(kind==='rifle')beep(280,.046,.047,'square',81);
  else if(kind==='flame')beep(102,.46,.035,'triangle',61);
  else beep(178,.28,.06,'sawtooth',52);
}
$('fire').addEventListener('click',fire);
const infantryModeButtons=[...document.querySelectorAll('[data-infantry-mode]')];
let held=new Map(),pitchHeld=new Map(),diveHeld=new Set(),flightHeld=new Map(),climbHeld=new Map(),fillHeld=new Set(),shovelHeld=new Set();
function useShovel(key,dir){
  if(dir)shovelHeld.add(key);else shovelHeld.delete(key);
  arena.setShovel(shovelHeld.size>0);
}
function fillSoil(key,dir){
  if(dir)fillHeld.add(key);else fillHeld.delete(key);
  arena.setFill(fillHeld.size>0);
}
function climb(key,dir){
  if(dir)climbHeld.set(key,dir);else climbHeld.delete(key);
  arena.steerClimb([...climbHeld.values()].at(-1)??0);
}
const canClimb=()=>arena.phase==='drive'&&!arena.strikeMode&&!!arena.ladderAt();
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
  held.clear();pitchHeld.clear();diveHeld.clear();flightHeld.clear();climbHeld.clear();fillHeld.clear();shovelHeld.clear();arena.setFill(false);arena.setShovel(false);arena.steerClimb(0);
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
  if(arena.strikeMode){clearSteering();setStrikeTarget(view.x+view.w/2);}
  else followCamera();
  hud();
}
$('strikeTarget').max=W;
$('strikeTarget').addEventListener('input',e=>{
  const x=Number(e.target.value);setStrikeTarget(x);followCamera(false);
  view=camera.ground(x,arena.surface(x),preferredZoom);
});
$('strikeMode').addEventListener('click',toggleStrike);
$('callStrike').addEventListener('click',()=>{
  if(arena.callStrike($('strikeType').value,Number($('strikeTarget').value))){
    followCamera();hud();beep(230,.25,.055,'triangle',420);
  }
});
function updateBuildInputs(){
  arena.buildAngle=Number($('buildAngle').value);arena.buildLength=Number($('buildLength').value);
  arena.buildShape=arena.activeUnit.kind==='infantry'?$('buildShape').value:'beam';
  for(const id of ['shelterWidth','shelterHeight','shelterOffset']){
    arena[id]=Number($(id).value);$(id+'Value').value=arena[id];
  }
  $('buildAngleValue').value=arena.buildAngle+'°';$('buildLengthValue').value=arena.buildLength;
}
for(const id of ['buildAngle','buildLength','shelterWidth','shelterHeight','shelterOffset'])$(id).addEventListener('input',()=>{updateBuildInputs();hud();});
$('buildShape').addEventListener('change',()=>{updateBuildInputs();hud();});
function toggleBuild(){if(arena.toggleBuild()){planCache=null;hud();}}
$('buildMode').addEventListener('click',toggleBuild);
$('placeBuild').addEventListener('click',()=>{if(arena.placeBuild()){hud();beep(160,.13,.045,'triangle',95);}});
function chooseInfantryMode(mode){
  if(!arena.setInfantryMode(mode))return;
  resetMotion();planCache=null;hud();canvas.focus({preventScroll:true});
}
for(const button of infantryModeButtons)
  button.addEventListener('click',()=>chooseInfantryMode(button.dataset.infantryMode));
function deployEvaporator(){
  if(arena.deployEvaporator()){hud();beep(270,.1,.035,'triangle',120);}
}
$('evaporator').addEventListener('click',deployEvaporator);
const ladderButtons=[...document.querySelectorAll('[data-ladder-direction]')];
function placeShaftLadder(dir){
  if(arena.placeShaftLadder(dir)){hud();beep(185,.1,.04,'triangle',105);}
}
for(const button of ladderButtons)
  button.addEventListener('click',()=>placeShaftLadder(Number(button.dataset.ladderDirection)));
$('hop').addEventListener('click',()=>{if(arena.hop())hud();});
$('park').addEventListener('click',()=>{if(arena.endDrive())hud();});
const inDrive=()=>arena.phase==='drive',inFlight=()=>inDrive()&&arena.activeUnit.kind==='helicopter';
const resetMotion=bindMotionInputs(document,window,[
  {button:$('driveLeft'),axis:'horizontal',dir:-1,apply:steering,allowed:inDrive,ms:180},
  {button:$('driveRight'),axis:'horizontal',dir:1,apply:steering,allowed:inDrive,ms:180},
  {button:$('flightUp'),axis:'vertical',dir:-1,apply:flight,allowed:inFlight,ms:260},
  {button:$('flightDown'),axis:'vertical',dir:1,apply:flight,allowed:inFlight,ms:260},
  {button:$('climbUp'),axis:'climb',dir:-1,apply:climb,allowed:canClimb,ms:750},
  {button:$('climbDown'),axis:'climb',dir:1,apply:climb,allowed:canClimb,ms:750},
  {button:$('shovel'),axis:'shovel',dir:1,apply:useShovel,allowed:()=>arena.canShovel(),ms:350},
  {button:$('fillSoil'),axis:'fill',dir:1,apply:fillSoil,allowed:()=>arena.canFill(),ms:220}
],clearSteering);
const verticalArrows={ArrowUp:-1,ArrowDown:1};
const pitchKeys={...verticalArrows,KeyW:-1,KeyS:1};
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
document.addEventListener('keyup',e=>{if(directions[e.code])steering(e.code,0);if(pitchKeys[e.code]){pitch(e.code,0);flight(e.code,0);climb(e.code,0);}if(diveHeld.has(e.code))dive(e.code,false);if(e.code==='Space'){fillSoil(e.code,0);useShovel(e.code,0);}});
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
const keyHelp=$('keyHelp');
function showKeys(){
  if(keyHelp.open)return;
  resetMotion();keyHelp.showModal();
}
$('keyboardHelp').addEventListener('click',showKeys);
function nudge(id,amount){
  const control=$(id);
  if(control.matches(':disabled'))return;
  const value=clamp(Number(control.value)+amount,Number(control.min),Number(control.max));
  if(Number(control.value)===value)return;
  control.value=value;control.dispatchEvent(new Event('input',{bubbles:true}));
}
function cycleOption(id){
  const select=$(id),options=[...select.options],start=select.selectedIndex;
  if(select.matches(':disabled'))return;
  for(let i=1;i<=options.length;i++){
    const option=options[(start+i)%options.length];
    if(!option.disabled){
      select.value=option.value;select.dispatchEvent(new Event('change',{bubbles:true}));return;
    }
  }
}
document.addEventListener('keydown',e=>{
  if(keyHelp.open)return;
  if(settings.open){
    if(e.code==='Escape'){e.preventDefault();closeSettings(true);}
    return;
  }
  const target=e.target instanceof Element?e.target:null;
  const editing=!!target?.closest('input,select,textarea,[contenteditable]');
  const nativeAction=editing||!!target?.closest('button,summary,a');
  if((!nativeAction||target===$('shovel'))&&e.code==='Space'&&arena.canShovel()&&
    !e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.isComposing&&!e.defaultPrevented){
    e.preventDefault();if(!e.repeat)useShovel('Space',1);return;
  }
  if(!editing&&!nativeAction&&e.code==='Space'&&arena.phase==='drive'&&arena.fillMode&&!arena.strikeMode&&
    !e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.isComposing&&!e.defaultPrevented){
    e.preventDefault();if(!e.repeat)fillSoil('Space',1);return;
  }
  if(!editing&&e.code==='Escape'&&arena.phase==='drive'&&!arena.strikeMode&&(arena.fillMode||arena.digMode)){
    e.preventDefault();chooseInfantryMode('fire');return;
  }
  const mode=arena.strikeMode?'strike':arena.buildMode?'build':arena.digMode?'excavate':'';
  const unit=arena.activeUnit,vertical=e.code==='KeyW'?-1:verticalArrows[e.code];
  const climbing=!!vertical&&arena.phase==='drive'&&unit.kind==='infantry'&&
    (climbHeld.has(e.code)||(canClimb()&&(!arena.shovelHeld||!arena.driveDir)&&arena.ladderAt(unit,vertical)));
  const diving=e.code==='ArrowDown'&&unit.kind==='infantry'&&(unit.swimming||diveHeld.has(e.code));
  const command=gameKeyCommand(e,{phase:arena.phase,kind:unit.kind,mode,editing,nativeAction,verticalReserved:climbing||diving});
  if(command){
    e.preventDefault();
    if(e.repeat&&!['adjustBuild','shotAngle','shotPower','strikeTarget','pan'].includes(command))return;
    const go=id=>$(id).click(),large=e.shiftKey?4:1;
    switch(command){
      case 'showKeys':showKeys();break;
      case 'focusUnit':go('focusUnit');break;
      case 'pan':
        followCamera(false);preferredZoom=view.zoom;
        view=camera.frame(view.x+(e.code==='BracketLeft'?-1:1)*view.w*.22*large,view.y,preferredZoom);
        break;
      case 'zoomIn':zoomBy(1.25);break;
      case 'zoomOut':zoomBy(1/1.25);break;
      case 'fitMap':go('fitMap');break;
      case 'pickUnit':{
        const unit=arena.team(arena.player)[Number(e.code.at(-1))-1];
        if(unit)chooseUnit(unit.id);
        break;
      }
      case 'hop':if(arena.hop())hud();break;
      case 'startTurn':go('drive');break;
      case 'rematch':go('again');break;
      case 'endTurn':go('park');break;
      case 'cancelMode':if(mode==='excavate'||mode==='build'&&arena.activeUnit.kind==='infantry')chooseInfantryMode('fire');else go(mode==='strike'?'strikeMode':'buildMode');canvas.focus({preventScroll:true});break;
      case 'confirmAction':go(mode==='strike'?'callStrike':mode==='build'?'placeBuild':'fire');break;
      case 'cycleRound':if(mode==='strike'||!arena.infantryMode()||arena.infantryMode()==='fire')cycleOption(mode==='strike'?'strikeType':'shell');break;
      case 'strikeTarget':nudge('strikeTarget',(['ArrowLeft','KeyA','KeyJ'].includes(e.code)?-1:1)*24*large);break;
      case 'shotAngle':nudge('angle',aimKeyStep(e.code,e.shiftKey));break;
      case 'shotPower':nudge('power',(e.code==='KeyL'?1:-1)*large);break;
      case 'adjustBuild':
        if(arena.buildShape==='shelter'){
          if(e.code==='KeyJ'||e.code==='KeyL')nudge('shelterWidth',(e.code==='KeyJ'?-1:1)*4*large);
          else if(e.code==='KeyI'||e.code==='KeyK')nudge('shelterHeight',(e.code==='KeyI'?1:-1)*4*large);
          else nudge('shelterOffset',(e.code==='KeyU'?-1:1)*8*large);
        }else if(e.code==='KeyJ'||e.code==='KeyL')nudge('buildAngle',(e.code==='KeyJ'?-1:1)*5*large);
        else if(e.code==='KeyI'||e.code==='KeyK')nudge('buildLength',(e.code==='KeyI'?1:-1)*4*large);
        break;
    }
    return;
  }
  if(e.ctrlKey||e.metaKey||e.altKey||e.isComposing||e.defaultPrevented||editing)return;
  if(arena.phase==='drive'){
    if(arena.activeUnit.kind==='helicopter'&&pitchKeys[e.code]){e.preventDefault();if(!e.repeat)flight(e.code,pitchKeys[e.code]);return;}
    if(e.code==='KeyG'&&arena.activeUnit.kind==='helicopter'){e.preventDefault();if(!e.repeat&&arena.toggleRope())hud();return;}
    if(e.code==='KeyR'){e.preventDefault();if(!e.repeat)toggleStrike();return;}
    if(arena.activeUnit.kind==='infantry'&&['KeyE','KeyB','KeyF','KeyT'].includes(e.code)){
      e.preventDefault();if(!e.repeat)chooseInfantryMode({KeyE:'excavate',KeyB:'build',KeyF:'fill',KeyT:'fire'}[e.code]);return;
    }
    if(e.code==='KeyB'){e.preventDefault();if(!e.repeat)toggleBuild();return;}
    if(e.code==='KeyH'&&arena.activeUnit.kind==='infantry'){e.preventDefault();if(!e.repeat)placeShaftLadder(e.shiftKey?1:-1);return;}
    if(e.code==='KeyV'&&arena.activeUnit.kind==='infantry'){e.preventDefault();if(!e.repeat)deployEvaporator();return;}
    if(climbing){
      e.preventDefault();if(!e.repeat)climb(e.code,vertical);return;
    }
    if(diving){
      e.preventDefault();dive(e.code,true);return;
    }
    if(arena.activeUnit.kind==='infantry'&&arena.digMode&&!arena.activeUnit.swimming&&pitchKeys[e.code]){e.preventDefault();if(!e.repeat)pitch(e.code,pitchKeys[e.code]);return;}
  }
  if(arena.phase==='drive'&&directions[e.code]){
    e.preventDefault();if(!e.repeat)steering(e.code,directions[e.code]);return;
  }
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
sizeCamera();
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
    const original=new Set(arena.flashes),serial=arena.shotSerial;
    arena.step(1/120,rainAt);
    perf.sim+=performance.now()-start;
    if(sound&&arena.phase!=='over'){
      for(const engine of arena.enginePulses){
        const distance=Math.abs(engine.x-view.x-view.w/2);
        if(distance>view.w/2)continue;
        const level=((engine.moving?.013:.006)+engine.damage*.02)*(1-.65*distance/(view.w/2));
        beep(54+engine.damage*13,.105,level,'sawtooth',34);
        if(engine.damage>.55)beep(72,.035,level*.58,'triangle',37,.048);
      }
    }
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
