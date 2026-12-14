import {Water} from './water.mjs?v=16';
export const W=2880,H=512,C=4,N=W/C,M=H/C,G=218;
export const DRIVE_SECONDS=30,MIN_TURN_SECONDS=10,MAX_TURN_SECONDS=120;
export function normaliseTurnSeconds(value){
  return Number.isFinite(value)?Math.max(MIN_TURN_SECONDS,Math.min(MAX_TURN_SECONDS,Math.round(value))):DRIVE_SECONDS;
}
export const TANKS_PER_TEAM=2,INFANTRY_PER_TEAM=6,SQUAD_SIZE=TANKS_PER_TEAM+INFANTRY_PER_TEAM+1;
export const HELI_FUEL=55,HELI_HP=80,HELIPAD=9;
const ROPE_REACH=76,INFANTRY_FATAL_IMPACT=240;
// Relative gameplay weight, not real-world masses or blast units.
const BLAST_WEIGHT={infantry:1,helicopter:2.5,tank:4.5};
export const DROWN_RATE=4;
const FLAME_REACH=132,FLAME_TIME=.27;
// Arcade HP per second at full heat; infantry can escape a brief exposure.
const FIRE_DAMAGE={tank:2.8,infantry:28,helicopter:7};
const crushable=mat=>mat===2||mat===3||mat===4||mat===6||mat===BUILD_MATERIAL;
const diggable=mat=>mat===1||mat===5||mat===TIMBER||crushable(mat);
const structureFuel=mat=>mat===2||mat===3||mat===BUILD_MATERIAL||mat===TIMBER;
const fireSteps=[[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[1,-1],[-1,1],[1,1]];
export const BUILD_MIN=24,BUILD_MAX=192,BUILD_MATERIAL=7,TIMBER=8;
export const clamp=(v,a,b)=>Math.max(a,Math.min(v,b));
// The lower run is sampled independently of the rigid hull. Travel is
// limited so the belt can follow ruts without stretching into a ravine.
const trackSole=[[-12,4.5],[-10,6],[-8,6],[-6,6],[-4,6],[-2,6],[0,6],[2,6],[4,6],[6,6],[8,6],[10,6],[12,4.5]];
const roadWheelIndices=[1,3,6,9,11];
export function tankTrackPose(t,surface){
  const restY=t.rideY??t.y,c=Math.cos(t.tilt),s=Math.sin(t.tilt);
  let seat=Infinity;
  const points=trackSole.map(([u,v])=>{
    const x=t.x+u*c-v*s,dy=u*s+v*c;
    const raw=t.air||t.swimming?Infinity:surface(x,Math.min(restY+dy-12,t.y-18));
    const floor=raw-dy>=t.y-13&&raw-dy<=t.y+22?raw:Infinity;
    if(Number.isFinite(floor))seat=Math.min(seat,floor-dy-.7);
    return {x,dy,floor};
  });
  // A small preload lets the first bogie compress instead of lifting the hull.
  const y=Number.isFinite(seat)?seat+1.35:restY;
  const lower=points.map(({x,dy,floor})=>{
    const neutral=y+dy;
    const bottom=Number.isFinite(floor)?clamp(floor-.65,neutral-4.5,neutral+6):neutral;
    return {x,y:bottom,contact:Number.isFinite(floor)&&Math.abs(bottom-floor+.65)<.01};
  });
  const top=[-12,-6,0,6,12].map(u=>({x:t.x+u*c+3*s,y:y+u*s-3*c}));
  const wheels=roadWheelIndices.map((i,j)=>{
    const bottom=lower[i],r=j===0||j===roadWheelIndices.length-1?2.6:2.85;
    return {x:bottom.x,y:bottom.y-r,r,contact:bottom.contact};
  });
  return {y,top,lower,wheels};
}
export function tankBodyY(t,surface){return tankTrackPose(t,surface).y;}

export const DYNAMITE_FUSE=5;
export const types={
  he:{name:'HE',radius:49,damage:75},
  dig:{name:'Digger',radius:43,damage:55},
  split:{name:'Split',radius:29,damage:39},
  grenade:{name:'Grenade',radius:37,damage:48},
  dynamite:{name:'Dynamite',radius:49,damage:75},
  rocket:{name:'Bazooka',radius:44,damage:61},
  heliMissile:{name:'Missile',radius:41,damage:61},
  heliBomb:{name:'Bomb',radius:48,damage:72},
  rifle:{name:'Rifle',radius:0,damage:4},
  flame:{name:'Flamethrower',short:'Flame'},
  airburst:{name:'Split strike',radius:27,damage:31}
};
const ROTOR_WASH_REACH=60,INFANTRY_GRENADE_SPLASH=1.75;
const lethalHelicopterImpact=new Set(['he','dig','split','rocket']);
const inHelicopterHull=(t,x,y)=>Math.hypot((t.x-x)/19,(t.y-y-1)/9)<1;
const strikeOffsets={fire:[-38,0,38],split:[-88,-44,0,44,88]};
export function strikeColumns(kind,x){
  const offsets=strikeOffsets[kind];
  if(!Array.isArray(offsets)||!Number.isFinite(x))return [];
  const edge=Math.abs(offsets[0])+8,c=clamp(x,edge,W-edge);
  return offsets.map(offset=>c+offset);
}
export function seeded(seed){
  let s=seed>>>0;
  return ()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296;};
}
export class Arena{
  constructor(seed, {water=true,squads=false,forest=true,starter=0,turnSeconds=DRIVE_SECONDS}={}){
    this.turnSeconds=normaliseTurnSeconds(turnSeconds);
    this.rand=seeded(seed); this.ground=new Uint8Array(N*M);

    this.charge=null;this.airCalls=[2,2];this.fires=[];this.airImpacts=[];
    this.structureFires=new Map();this.structureFireClock=0;this.caveIns=new Set();this.tunnelPosts=new Map();
    this.chunks=[];this.dust=[];this.flashes=[];this.shots=[];this.smoke=[];this.wake=[];this.wreck=[];this.chips=[];this.splatter=[];
    this.water=new Water(N,M,C,this.ground);this.waterGroundRev=0;
    this.chipRandom=seeded(seed^0x5380c2);
    this.trackRandom=seeded(seed^0x3bc971);this.bubbles=[];
    this.fx=seeded(seed^0xacef1238);
    this.washRandom=seeded(seed^0xbe11c7);
    this.treeRandom=seeded(seed^0x1726e91);this.trees=[];this.treeBins=[];this.treeFires=new Set();
    this.treeClock=0;this.treeGroundRev=0;

    this.terrainRev=0;this.wind=this.nextWind();this.phase='aim';this.player=0;
    const r=this.rand, a=r()*6.28,b=r()*6.28,d=r()*6.28;
    const spawns=[193+r()*120,W-157-r()*120];
    for(let x=0;x<N;x++){
      const px=x*C;
      let y=305+53*Math.sin(px*.010+a)+23*Math.sin(px*.023+b)+12*Math.sin(px*.048+d);
      for(const s of spawns){
        const q=clamp((Math.abs(px-s)-16)/45,0,1);
        y=290+q*(y-290);
      }
      for(let j=Math.floor(y/C);j<M;j++)this.ground[j*N+x]=1;
    }
    if(water&&!squads){
      const count=r()<.51?1:2;
      for(let k=0;k<count;k++){
        const cx=count===1?W/2+(r()-.5)*120:W/2-139+k*278+(r()-.5)*40;
        const half=(count===1?108:55)+r()*25, level=78+Math.floor(r()*10),depth=9+Math.floor(r()*13);
        const left=Math.floor((cx-half)/C),right=Math.floor((cx+half)/C);
        for(let x=left-8;x<=right+8;x++){
          const old=this.surface(x*C)/C;
          const q=clamp((x-left)/(right-left),0,1);
          const bank=x<left?left-x:x>right?x-right:0;
          const shape=level-2+Math.round(Math.sin(Math.PI*q)**.85*depth);
          const row=bank?Math.round(shape+(old-shape)*bank/8):shape;
          for(let y=0;y<M;y++)this.ground[y*N+x]=y>=row?1:0;
        }
        this.water.pool(left,right,level);
      }
    }
    this.squads=squads;this.helipads=[];
    this.bullets=[];this.burstQueue=[];this.flames=[];this.flameScorched=new Set();this.surfaceWear=new Map();this.shotSerial=0;this.turnCursor=[0,0];
    const squadStarts=squads?this.buildSquadMap(seed,water):null;
    if(squads)this.player=starter;
    this.water.finish();
    const loadouts=Array.from({length:2},()=>({dig:2,split:2,grenade:4,rocket:3,flame:4,dynamite:2}));
    const starts=squadStarts??spawns.map(x=>[x]);
    this.tanks=starts.flatMap((xs,i)=>xs.map((x,slot)=>{
      const kind=!squads||slot<TANKS_PER_TEAM?'tank':slot===SQUAD_SIZE-1?'helicopter':'infantry';
      const heli=kind==='helicopter',foot=kind==='tank'?8:heli?10:2;
      return {x,y:this.surface(x)-foot,vy:0,hp:kind==='tank'?100:heli?HELI_HP:60,
        i,slot,id:i*(squads?SQUAD_SIZE:1)+slot,kind,foot,facing:i?-1:1,wet:false,submerged:false,drown:0,bubbleClock:0,tread:0,rideY:null,
        angle:kind==='tank'?54:heli?0:32,power:kind==='tank'?68:56,shell:kind==='tank'?'he':heli?'heliMissile':'rifle',
        ammo:heli?{heliMissile:3,heliBomb:2}:loadouts[i],air:false,tilt:0,
        ...(heli?{fuel:HELI_FUEL,vx:0,landed:true,serviceSerial:0}:{})};
    }));
    if(squads&&forest)this.growGroves();
  }
  get activeUnit(){
    return this.tanks[this.squads?this.player*SQUAD_SIZE+this.turnCursor[this.player]:this.player];
  }
  team(i){return this.tanks.filter(t=>t.i===i);}
  get winner(){return [0,1].find(i=>this.tanks.some(t=>t.i===i&&t.hp>0));}
  hasLostTeam(){return [0,1].some(i=>!this.tanks.some(t=>t.i===i&&t.hp>0));}
  rounds(t){
    if(t.kind==='helicopter')return ['heliMissile','heliBomb'];
    return t.kind==='infantry'?['rifle','grenade','rocket','flame','dynamite']:['he','dig','split'];
  }
  selectUnit(id){
    if(!this.squads||this.phase!=='aim')return false;
    const unit=this.tanks.find(t=>t.id===id&&t.i===this.player&&t.hp>0&&t.carriedBy==null);
    if(!unit)return false;
    this.turnCursor[this.player]=unit.slot;
    return true;
  }
  advanceTurn(){
    this.drownedUnit=null;
    if(this.hasLostTeam()){this.phase='over';return;}
    if(this.squads){
      const units=this.team(this.player),from=this.turnCursor[this.player];
      for(let j=1;j<=units.length;j++){
        const slot=(from+j)%units.length;
        if(units[slot].hp>0&&units[slot].carriedBy==null){this.turnCursor[this.player]=slot;break;}
      }
      const other=1-this.player,roster=this.team(other);
      for(let j=0;j<roster.length;j++){
        const slot=(this.turnCursor[other]+j)%roster.length;
        if(roster[slot].hp>0&&roster[slot].carriedBy==null){this.turnCursor[other]=slot;break;}
      }
    }
    this.player=1-this.player;this.wind=this.nextWind(this.wind);this.phase='aim';
  }
  buildSquadMap(seed,water){
    const r=seeded(seed^0xd23fe6ab), snap=x=>Math.round(x/C)*C;
    const range=(lo,hi)=>snap(lo+r()*(hi-lo));
    const profile=Math.floor(r()*3);
    this.mapProfile=['Highlands','Terraces','Lowlands'][profile];
    const centre=range(W*.465,W*.535),half=range(140,180),level=range(358,394);
    const left=centre-half,right=centre+half,shore=level-range(20,32);
    const basins=[{x:centre,half,level,shore,bed:level+range(48,64),blend:1.62}];
    const spans=[left,right],dir=[-1,1];
    for(let team=0;team<2;team++){
      const edge=spans[team],sign=dir[team];
      if(profile===2||r()<(profile===0?.30:.63)){
        const waterline=range(340,377);
        basins.push({x:edge+sign*range(875,889),half:range(44,56),level:waterline,
          shore:waterline-20,bed:waterline+range(27,40),blend:1.52});
      }
    }
    const starts=spans.map((edge,i)=>[range(524,552),range(282,306),range(745,769),
      range(218,234),range(62,76)].map(d=>edge+dir[i]*d));
    const reserves=seeded(seed^0x071c2e59);
    for(let team=0;team<2;team++){
      for(const d of [486,803,1091])starts[team].push(spans[team]+dir[team]*snap(d+(reserves()-.5)*8));
    }
    const lots=spans.flatMap((edge,i)=>{
      const positions=[range(141,149),range(386,410),range(633,649)];
      if(r()<.66)positions.push(range(1000,1020));
      const roles=['shed','hall','tower'];
      if(r()<.5)[roles[1],roles[2]]=[roles[2],roles[1]];
      return positions.map((d,j)=>{
        const kind=roles[j]??(r()<.5?'shed':'hall');
        return {x:edge+dir[i]*d,kind,w:kind==='tower'?range(52,68):kind==='hall'?range(88,108):range(56,72)};
      });
    });
    const heights=new Float32Array(N);
    const pitch=profile===0?156:profile===1?205:265;
    const anchors=Array.from({length:Math.ceil(W/pitch)+2},(_,i)=>{
      if(profile===0)return (i%2?range(218,296):range(318,370));
      if(profile===1)return range(248,362);
      return range(302,365);
    });
    const smooth=t=>t*t*(3-2*t),bandAngle=r()*Math.PI*2;
    for(let col=0;col<N;col++){
      const x=col*C,u=x/pitch,i=Math.floor(u),f=u-i;
      const t=profile===1?smooth(clamp((f-.24)/.38,0,1)):smooth(f);
      let h=anchors[i]+(anchors[i+1]-anchors[i])*t;
      if(profile!==1){
        const detail=profile===0?9:4;
        h+=Math.sin(x/35+bandAngle)*detail+Math.sin(x/14)*detail*.28;
      }
      for(const basin of basins){
        const q=Math.abs(x-basin.x)/basin.half;
        if(q>=basin.blend)continue;
        const shape=basin.shore+(basin.bed-basin.shore)*Math.max(0,1-q*q)**.86;
        h+=(shape-h)*smooth(clamp((basin.blend-q)/(basin.blend-1.06),0,1));
      }
      heights[col]=snap(h);
    }
    const padXs=[40,W-40];
    this.helipads=padXs.map((x,team)=>{
      const base=heights[x/C];
      return {x,team,base,y:base-44};
    });
    const pads=starts.flat().map(x=>({lo:x-15,hi:x+15,y:heights[x/C],feather:24}));
    for(const {x,base} of this.helipads)pads.push({lo:x-24,hi:x+24,y:base,feather:14});
    for(const lot of lots){
      lot.lo=snap(lot.x-lot.w/2);
      lot.floor=heights[lot.x/C];
      pads.push({lo:lot.lo-4,hi:lot.lo+lot.w+4,y:lot.floor,feather:18});
    }
    for(let col=0;col<N;col++){
      const x=col*C;
      let h=heights[col];
      for(const {lo,hi,y,feather} of pads){
        const edge=Math.max(lo-x,0,x-hi);
        if(edge<feather)h+=(y-h)*smooth(1-edge/feather);
      }
      const row=snap(h)/C;heights[col]=row*C;
      for(let y=0;y<M;y++)this.ground[y*N+col]=y>=row?1:0;
    }
    if(water)for(const b of basins)this.water.pool((b.x-b.half)/C,(b.x+b.half)/C,b.level/C);
    const rect=(x,y,w,h,material)=>{
      for(let yy=y/C;yy<(y+h)/C;yy++)for(let xx=x/C;xx<(x+w)/C;xx++)
        this.ground[yy*N+xx]=material;
    };
    const deck=shore-range(22,33);
    for(const x of [left-16,centre,right+8]){
      const base=Math.max(...Array.from(heights.slice(x/C,(x+8)/C)));
      rect(x,deck+4,8,base-deck-4,4);
    }
    rect(left-20,deck,right-left+44,4,4);
    for(const {lo:x,w,floor,kind} of lots){
      const levels=kind==='tower'?3:kind==='hall'?2:1;
      const storey=kind==='shed'?32:kind==='hall'?44:36;
      const beam=(y,inset=0)=>rect(x+inset,y,w-2*inset,C,3);
      for(let k=0;k<levels;k++){
        const bottom=floor-k*storey,top=bottom-storey;
        const inset=kind==='tower'&&k===2?8:0;
        const post=k?inset:kind==='hall'?12:kind==='tower'?8:4;
        const thickness=kind==='shed'?4:8;
        beam(top,inset);
        rect(x+post,top+C,thickness,storey-C,2);
        rect(x+w-post-thickness,top+C,thickness,storey-C,2);
        if(k>0&&w>42){
          const frame=kind==='hall'?C:0;
          rect(x+post+thickness,snap(top+storey/2)+frame,w-2*(post+thickness),C,6);
        }
      }
    }
    for(const {x,y,base,team} of this.helipads){
      // One-storey service building. The roof pad rides on ordinary,
      // destructible structure rather than being pinned in the air.
      rect(x-24,y,48,C,HELIPAD);
      rect(x-24,y+C,48,C,3);
      for(const wall of [x-20,x+12])rect(wall,y+2*C,8,base-y-2*C,2);
      rect(x-12,y+24,24,C,6);
      rect(x-20,base-C,40,C,4);
      starts[team].push(x);
    }
    return starts;
  }
  growGroves(){
    const r=this.treeRandom;
    for(let i=0;i<8;i++){
      const start=86+i*(W-172)/8,span=(W-172)/8;
      const mid=start+span*(.25+r()*.50),gap=25+r()*12;
      for(let j=-2;j<=2;j++){
        const target=mid+j*gap+(r()-.5)*8;
        for(const offset of [0,-12,12,-24,24,-36,36]){
          const x=Math.round((target+offset)/C)*C,y=this.surface(x);
          if(x<64||x>=W-64||!Number.isFinite(y))continue;
          if(this.tanks.some(t=>Math.abs(t.x-x)<23)||this.trees.some(t=>Math.abs(t.x-x)<23))continue;
          if(this.water.at(x,y-6)>.28||[-14,-7,0,7,14].some(dx=>{
            const floor=this.surface(x+dx);
            return this.material(x+dx,floor)!==1||Math.abs(floor-y)>13;
          }))continue;
          this.addTree(x,y,41+r()*24);break;
        }
      }
    }
  }
  addTree(x,y,height){
    const r=this.treeRandom,top=Math.round((y-height)/4)*4;
    const tree={x,y,top,down:false,cells:[]};
    const cell=(px,py,w,h,tone,hp,wood=false)=>{
      tree.cells.push({tree,x:px,y:py,w,h,tone,hp,max:hp,burn:0,heat:0,wood});
    };
    cell(x-2,top+13,5,y-top-13,0,12,true);
    for(let row=0;row<5;row++){
      const spread=[0,1,1,2,2][row],lean=row<2?Math.round((r()-.5)*2)*3:0;
      for(let col=-spread;col<=spread;col++){
        if(row===4&&Math.abs(col)>1&&r()<.4)continue;
        const px=x+col*7-3+lean,py=top+row*6+(col&&r()<.30?2:0);
        cell(px,py,7,7,Math.floor(r()*3),3);
      }
    }
    this.trees.push(tree);
    for(let col=Math.max(0,Math.floor((x-23)/C));col<=Math.min(N-1,Math.floor((x+23)/C));col++)
      (this.treeBins[col]??=[]).push(tree);
    return tree;
  }
  treeAt(x,y){
    for(const t of this.treeBins[Math.floor(x/C)]??[]){
      if(t.down||y<t.top||y>=t.y)continue;
      for(let i=t.cells.length-1;i>=0;i--){
        const c=t.cells[i];
        if(c.hp>0&&x>=c.x&&x<c.x+c.w&&y>=c.y&&y<c.y+c.h)return c;
      }
    }
    return null;
  }
  lightTree(c){
    if(c.hp<=0||c.burn||this.water.at(c.x+c.w/2,c.y+c.h/2)>.4)return;
    c.burn=1;this.treeFires.add(c);
  }
  damageTree(c,amount,dir=0){
    if(c.hp<=0)return;
    c.hp=Math.max(0,c.hp-amount);
    if(c.hp)return;
    this.treeFires.delete(c);c.burn=0;
    if(c.wood){this.fellTree(c.tree,dir);return;}
    const r=this.treeRandom;
    for(let i=0;i<3&&this.dust.length<370;i++)this.dust.push({
      x:c.x+r()*c.w,y:c.y+r()*c.h,vx:dir*(17+r()*36)+(r()-.5)*50,vy:-r()*38,
      size:2,life:.45+r()*.53,material:10
    });
  }
  fellTree(t,dir=1){
    if(t.down)return;
    t.down=true;
    const r=this.treeRandom,side=dir||((r()<.5)?-1:1),burnt=t.cells[0].heat>1;
    for(const c of t.cells){
      if(!c.wood&&c.hp>0)this.damageTree(c,c.hp,side);
      this.treeFires.delete(c);c.burn=c.hp=0;
    }
    for(let i=0;i<3;i++)this.wreck.push({
      part:'branch',x:t.x+side*i*3,y:t.y-9-i*9,vx:side*(28+r()*31),vy:-15-r()*31,
      angle:side*.65,spin:side*(2+r()*4),w:8+r()*7,h:3+i*.45,
      colour:burnt?'#50433b':i===0?'#8a6b50':'#6e573f',age:0,rest:false
    });
  }
  blastTrees(x,y,rad){
    for(const t of this.trees){
      if(t.down||Math.abs(t.x-x)>rad+21||y<t.top-rad||y>t.y+rad)continue;
      for(const c of t.cells){
        if(c.hp<=0)continue;
        const d=Math.hypot(x-clamp(x,c.x,c.x+c.w),y-clamp(y,c.y,c.y+c.h));
        if(d>=rad)continue;
        this.damageTree(c,d<rad*.46?c.wood?12:3:d<rad*.76?2:1,Math.sign(t.x-x));
        if(c.hp>0&&d<rad*.79)this.lightTree(c);
      }
    }
  }
  updateTrees(dt,rainAt){
    if(this.treeGroundRev!==this.terrainRev){
      this.treeGroundRev=this.terrainRev;
      for(const t of this.trees)if(!t.down&&!this.solid(t.x,t.y+1))this.fellTree(t);
    }
    if(!this.treeFires.size){this.treeClock=0;return;}
    this.treeClock+=dt;
    if(this.treeClock<.12)return;
    const elapsed=this.treeClock;this.treeClock=0;
    const spread=[];
    for(const c of this.treeFires){
      const px=c.x+c.w/2,py=c.y+c.h/2,rain=rainAt(px);
      c.burn=clamp(c.burn+elapsed*(.14-rain*1.6),0,1);
      if(c.burn<=.05||this.water.at(px,py)>.42){c.burn=0;this.treeFires.delete(c);continue;}
      const previous=c.heat;
      c.heat+=elapsed*c.burn*Math.max(.1,1-rain);
      if(previous<.45&&c.heat>=.45&&rain<.5){
        for(const t of this.treeBins[Math.floor(px/C)]??[])for(const n of t.cells){
          if(n===c||n.hp<=0||n.burn)continue;
          const dx=Math.max(c.x-n.x-n.w,n.x-c.x-c.w,0),dy=Math.max(c.y-n.y-n.h,n.y-c.y-c.h,0);
          if(dx<=7&&dy<=7)spread.push(n);
        }
      }
      if(c.heat>=(c.wood?3.7:1.65+c.tone*.2))this.damageTree(c,c.hp);
    }
    for(const c of spread)this.lightTree(c);
  }
  bulldozeTree(t,front,dir,dt){
    for(const tree of this.treeBins[Math.floor(front/C)]??[]){
      if(tree.down||Math.abs(front-tree.x)>4||t.y+6<tree.top+13||t.y-8>tree.y)continue;
      if(dir&&!t.air){
        tree.push=(tree.push??0)+dt;
        if(tree.push>=.32){this.fellTree(tree,dir);return false;}
      }
      return true;
    }
    return false;
  }
  material(x,y){return this.solid(x,y)?this.ground[Math.floor(y/C)*N+Math.floor(x/C)]:0;}
  hitUnit(x,y,s){
    return this.tanks.find(t=>t.hp>0&&(t.id!==s.owner||s.age>.25)
      &&(t.kind==='helicopter'
        ?inHelicopterHull(t,x,y)
        :Math.hypot(t.x-x,t.y-(t.kind==='tank'?4:7)-y)<(t.kind==='tank'?15:8)));
  }
  shatterPane(x,y,vx){
    if(this.material(x,y)!==6)return;
    this.ground[Math.floor(y/C)*N+Math.floor(x/C)]=0;this.terrainRev++;
    for(let k=0;k<5&&this.dust.length<430;k++){
      this.grit(x,y,vx*.11,-24);this.dust.at(-1).material=6;
    }
  }
  buildingCover(x,y,t){
    if(!this.squads)return 1;
    const dx=t.x-x,dy=t.y-7-y,steps=Math.ceil(Math.hypot(dx,dy)/4);
    for(let i=1;i<steps;i++){
      const mat=this.material(x+dx*i/steps,y+dy*i/steps);
      if(mat>=2&&mat<=5||mat===BUILD_MATERIAL||mat===TIMBER)return .45;
    }
    return 1;
  }
  hurt(t,damage,x,y,effect="hit"){
    if(!t.hp)return;
    const hp=t.hp;t.hp=Math.max(0,t.hp-damage);
    if(!t.hp)this.breakUnit(t,x,y,effect);
    else if(t.kind==='tank')this.chipTank(t,x,hp-t.hp);
    else for(let j=0;j<4&&this.dust.length<420;j++)this.grit(t.x,t.y-8,(t.x-x)*2,-28);
  }
  solid(x,y){
    return x>=0&&x<W&&y>=0&&y<H&&!!this.ground[Math.floor(y/C)*N+Math.floor(x/C)];
  }
  surface(x,from=0){
    if(x<0||x>=W)return Infinity;
    for(let y=Math.max(0,Math.floor(from/C));y<M;y++)
      if(this.ground[y*N+Math.floor(x/C)])return y*C;
    return Infinity;
  }
  nextWind(old=0){
    let n=Math.round((this.rand()-.5)*14);
    if(n===old)n=n===7?6:n+1;
    return n;
  }
  launch(t,angle=t.angle,power=t.power){
    const a=angle*Math.PI/180, dir=t.facing, vx=Math.cos(a)*dir,vy=-Math.sin(a);
    if(t.kind==='helicopter'){
      if(t.shell==='heliBomb')return {x:t.x,y:t.y+7,vx:t.vx*.8,vy:Math.max(22,t.vy+28),type:t.shell,age:0,owner:t.id};
      const speed=170+power*3.1;
      return {x:t.x+vx*22,y:t.y+vy*22,vx:vx*speed+t.vx*.35,vy:vy*speed,type:t.shell,age:0,owner:t.id};
    }
    const inf=t.kind==='infantry',offset=inf?10:21;
    const speed=t.shell==='grenade'?45+power*3.35:t.shell==='rocket'?175+power*4.4:65+power*5.05;
    return {x:t.x+vx*offset,y:t.y-8+vy*offset,vx:vx*speed,vy:vy*speed,type:t.shell,age:0,owner:t.id};

  }
  rifleRound(t,spread=0,i=0){
    const angle=t.angle*Math.PI/180+spread,dir=t.facing,speed=760+(i%3)*35;
    return {x:t.x,y:t.y-8,vx:Math.cos(angle)*dir*speed,
      vy:-Math.sin(angle)*speed,owner:t.id,age:0,delay:i*.049};
  }
  traceRifleStep(b,dt){
    b.vx+=this.wind*9*dt;b.vy+=110*dt;
    const dx=b.vx*dt,dy=b.vy*dt,slices=Math.ceil(Math.hypot(dx,dy)/1.5);
    for(let i=1;i<=slices;i++){
      const x=b.x+dx*i/slices,y=b.y+dy*i/slices;
      if(x<0||x>=W||y<0||y>=H)return {x,y};
      const mat=this.material(x,y);
      if(mat)return {x,y,mat};
      const tree=this.treeAt(x,y);
      if(tree)return {x,y,tree};
      if(this.water.at(x,y)>.40)return {x,y,wet:true};
      const victim=this.hitUnit(x,y,b);
      if(victim)return {x,y,victim};
    }
    b.x+=dx;b.y+=dy;
    return null;
  }
  rifleGuide(t){
    const round=this.rifleRound(t),points=[{x:round.x,y:round.y}];
    // Preview the centre shot, not the full spread or subsequent erosion.
    for(let i=0;i<42;i++){
      const hit=this.traceRifleStep(round,1/120);
      const {x,y}=hit??round;points.push({x,y});
      if(hit)break;
    }
    return points;
  }
  flamePath(t,spread=0,length=FLAME_REACH){
    const a=t.angle*Math.PI/180+spread,dx=Math.cos(a)*t.facing,dy=-Math.sin(a);
    const x0=t.x,y0=t.y-8,posts=[...this.tunnelPosts.values()].filter(p=>Math.abs(p.x-x0)<=length);
    for(let d=0;d<=length;d+=3){
      const x=x0+d*dx,y=y0+d*dy;
      const ray={x0,y0,x,y,length:d};
      if(x<0||x>=W||y<0||y>=H||this.water.at(x,y)>.36)return {...ray,blocked:true};
      const mat=this.material(x,y);
      if(mat)return {...ray,hot:true,mat};
      const tree=this.treeAt(x,y);
      if(tree)return {...ray,hot:true,tree};
      const post=posts.find(p=>Math.abs(p.x-x)<2&&y>=p.top&&y<=p.bottom);
      if(post)return {...ray,hot:true,post:post.roof};
      const victim=this.hitUnit(x,y,{owner:t.id,age:0});
      if(victim)return {...ray,hot:true,victim};
    }
    return {x0,y0,x:x0+dx*length,y:y0+dy*length,length};
  }
  updateFlames(dt){
    let live=0;
    for(const f of this.flames){
      f.age+=dt;
      if(f.age<FLAME_TIME+f.delay){this.flames[live++]=f;continue;}
      if(!f.hot||this.water.at(f.x,f.y)>.36)continue;
      if(f.post!==undefined)this.lightStructure(f.post);
      if(f.victim?.hp&&this.water.at(f.victim.x,f.victim.y-8)<.36)
        f.victim.burn=Math.max(f.victim.burn??0,1.2);
      const bucket=Math.floor(f.x/9)+Math.floor(f.y/9)*W;
      if(this.flameScorched.has(bucket))continue;
      this.flameScorched.add(bucket);
      if(f.tree)this.lightTree(f.tree);
      if(structureFuel(f.mat))this.lightStructure(this.fireCell(Math.floor(f.x/C),Math.floor(f.y/C)));
      else if(f.mat===1||f.mat===5)this.ignite(f.x,f.y,false);
      this.plume(f.x,f.y,2,8,true);
    }
    this.flames.length=live;
  }
  canPlant(){
    const t=this.activeUnit;
    return this.phase==='drive'&&t.kind==='infantry'&&t.hp>0&&t.ammo.dynamite>0&&!t.air&&!t.swimming&&!this.charge&&!this.strikeMode&&!this.buildMode;
  }
  plant(){
    if(!this.canPlant())return false;
    const t=this.activeUnit;
    t.ammo.dynamite--;
    this.charge={x:t.x,y:t.y+t.foot-3,left:DYNAMITE_FUSE};
    return true;
  }
  canFireHelicopter(t=this.activeUnit){
    return this.phase==='drive'&&t.kind==='helicopter'&&t.hp>0&&!t.landed&&t.ammo[t.shell]>0;
  }
  fire(){
    const t=this.activeUnit;
    if(t.kind==='helicopter'){
      if(!this.canFireHelicopter(t))return false;
      t.ammo[t.shell]--;this.shots.push(this.launch(t));
      this.endDrive();this.phase='shot';return true;
    }
    if(t.shell==='dynamite')return this.plant();
    if(this.charge)return false;
    if(this.strikeMode||this.buildMode||this.phase!==(this.squads?'drive':'aim')||!t.hp||!this.rounds(t).includes(t.shell))return false;
    if(t.shell in t.ammo&&!t.ammo[t.shell])return false;
    if(t.shell in t.ammo)t.ammo[t.shell]--;
    if(t.shell==='flame'){
      this.flameScorched.clear();
      this.flames=[0,-.07,.07,-.15,.15,-.21,.21].flatMap((spread,i)=>
        [0,1,2].map(j=>({...this.flamePath(t,spread,FLAME_REACH-i*5),age:0,delay:j*.085+i*.009})));
    }else if(t.shell==='rifle'){
      const fan=[0,-.024,.021,-.05,.048,-.016,.033,-.034,.059,-.061];
      this.burstQueue=fan.map((spread,i)=>this.rifleRound(t,spread,i));
      this.updateRifle(0);
    }else this.shots.push(this.launch(t));
    t.digging=false;this.tunnel=null;this.digMode=false;this.digDown=false;this.digUp=false;
    this.driveDir=this.driveVx=0;this.phase='shot';this.quiet=0;return true;
  }
  toggleStrike(){
    if(this.charge||!this.squads||this.phase!=='drive'||!this.activeUnit.hp||this.activeUnit.kind==='helicopter'||this.airCalls[this.player]<1)return false;
    this.strikeMode=!this.strikeMode;
    if(this.strikeMode){
      this.buildMode=this.digMode=this.digDown=this.digUp=false;
      this.activeUnit.digging=false;this.tunnel=null;this.driveDir=this.driveVx=0;
    }
    return true;
  }
  callStrike(kind,target){
    if(!this.strikeMode||!this.squads||this.phase!=='drive'||!this.activeUnit.hp||this.airCalls[this.player]<1)return false;
    const columns=strikeColumns(kind,target);
    if(!columns.length)return false;
    this.airCalls[this.player]--;this.strikeMode=false;
    for(const [i,x] of columns.entries()){
      // Choreographed arcade drops: each marked column gets one independent
      // impact. Terrain, water or a unit can intercept it.
      this.shots.push({x,y:-22-i*25,vx:0,vy:475,type:kind==='split'?'airburst':'fireDrop',age:0,owner:-1});
    }
    this.airImpacts.length=0;
    this.driveDir=this.driveVx=0;this.phase='shot';this.quiet=0;return true;
  }
  *fireEffects(){
    yield* this.fires;
    yield* this.structureFires.values();
    for(const c of this.treeFires)yield {x:c.x+c.w/2,y:c.y+c.h-1,fuel:c.burn*.6};
    for(const [i,post] of this.tunnelPosts){
      const fire=this.structureFires.get(i);
      if(fire)yield {x:post.x,y:post.bottom-12,fuel:fire.fuel*.8,timber:true};
    }
  }
  fireCell(col,row){
    return col>=0&&col<N&&row>=0&&row<M-2?row*N+col:-1;
  }
  structureWet(x,y){
    const w=this.water;
    return w.at(x,y-3)>.4||w.at(x-3,y+1)>.4||
      w.at(x+3,y+1)>.4||w.at(x,y+5)>.4;
  }
  timberPostWet(i){
    const post=this.tunnelPosts.get(i);
    return !!post&&this.water.at(post.x,(post.top+post.bottom)/2)>.46;
  }
  lightStructure(i){
    if(!structureFuel(this.ground[i])||this.structureFires.has(i))return;
    const x=(i%N)*C+2,y=Math.floor(i/N)*C;
    if(!this.structureWet(x,y)&&!this.timberPostWet(i))this.structureFires.set(i,{x,y,fuel:1,age:0,wear:0,spread:false,timber:this.ground[i]===TIMBER});
  }
  updateStructureFires(dt,rainAt){
    if(!this.structureFires.size){this.structureFireClock=0;return;}
    this.structureFireClock+=dt;
    if(this.structureFireClock<.1)return;
    const elapsed=this.structureFireClock;
    this.structureFireClock=0;
    let changed=false;
    const next=new Set();
    for(const [i,f] of this.structureFires){
      const mat=this.ground[i];
      if(!structureFuel(mat)||this.structureWet(f.x,f.y)||this.timberPostWet(i)){this.structureFires.delete(i);continue;}
      const rain=rainAt(f.x);
      f.fuel=clamp(f.fuel+elapsed*(.11-.88*rain),0,1);
      if(f.fuel<=.06){this.structureFires.delete(i);continue;}
      f.age+=elapsed*f.fuel;
      if(!f.spread&&f.age>=.34&&rain<.55&&f.fuel>.36){
        f.spread=true;
        const col=i%N,row=Math.floor(i/N);
        for(const [dx,dy] of fireSteps){
          const neighbour=this.fireCell(col+dx,row+dy);
          if(structureFuel(this.ground[neighbour]))next.add(neighbour);
          // A flame can cross one missing tile, but never spreads across soil.
          else if(this.ground[neighbour]===0&&(!dx||!dy)){
            const across=this.fireCell(col+dx*2,row+dy*2);
            if(structureFuel(this.ground[across]))next.add(across);
          }
        }
      }
      // Supports last longer than roof/deck tiles, then give way to rubble.
      f.wear+=elapsed*f.fuel*Math.max(0,1-rain*1.4);
      if(f.wear<(mat===2?2.5:mat===TIMBER?1.3:1.75))continue;
      if(mat===TIMBER)this.caveIns.add(i);
      this.ground[i]=0;this.structureFires.delete(i);this.surfaceWear.delete(i);changed=true;
      if((i%3)===0&&this.dust.length<380){
        this.grit(f.x,f.y,0,-13);this.dust.at(-1).material=5;
      }
    }
    for(const i of next)if(rainAt((i%N)*C+2)<.55)this.lightStructure(i);
    if(changed){this.terrainRev++;this.detach();}
  }
  lightBlastEdge(x,y,rad){
    const outer=rad+14,candidates=[];
    for(let row=Math.max(0,Math.floor((y-outer)/C));row<Math.min(M-2,Math.ceil((y+outer)/C));row++){
      for(let col=Math.max(0,Math.floor((x-outer)/C));col<Math.min(N,Math.ceil((x+outer)/C));col++){
        const i=row*N+col;
        if(!structureFuel(this.ground[i]))continue;
        const px=col*C+2,py=row*C+2,d=Math.hypot(px-x,py-y);
        if(d<=outer&&!this.structureWet(px,py-2))candidates.push({i,px,py,d});
      }
    }
    candidates.sort((a,b)=>a.d-b.d);
    const lit=[];
    for(const c of candidates){
      if(lit.some(p=>Math.hypot(c.px-p.px,c.py-p.py)<10))continue;
      this.lightStructure(c.i);lit.push(c);
      if(lit.length===4)break;
    }
  }
  ignite(x,y,splash=true){
    // Heat at a portal can reach exposed timber, but not through the hillside.
    const visible=(lx,ly)=>{
      const d=Math.hypot(lx-x,ly-y);
      if(d>28||this.solid(lx,ly))return false;
      for(let j=2;j<d-1;j+=2)
        if(this.solid(x+(lx-x)*j/d,y-2+(ly-y+2)*j/d))return false;
      return true;
    };
    for(const t of this.trees)if(!t.down&&Math.abs(t.x-x)<40)for(const c of t.cells)
      if(c.hp>0&&visible(c.x+c.w/2,clamp(y,c.y+1,c.y+c.h-1)))this.lightTree(c);
    if(splash)for(const [i,post] of this.tunnelPosts)
      if(visible(post.x,clamp(y-3,post.top+1,post.bottom-2)))this.lightStructure(i);
    const col=Math.floor(x/C),row=Math.floor(y/C);
    if(splash)for(let ty=row-7;ty<=row+7;ty++)for(let tx=col-7;tx<=col+7;tx++){
      const i=this.fireCell(tx,ty);
      if(this.ground[i]!==TIMBER)continue;
      if(visible(tx*C+2,(ty+1)*C+1))this.lightStructure(i);
    }
    const victim=this.tanks.find(t=>t.hp&&Math.abs(t.x-x)<9&&Math.abs(t.y-y)<24);
    if(splash&&victim&&this.water.at(x,y)<.4)victim.burn=Math.max(victim.burn??0,1);
    for(let dx=splash?-16:0;dx<=(splash?16:0);dx+=8){
      const px=x+dx;
      if(px<2||px>=W-2)continue;
      const floor=this.surface(px,Math.max(0,y-20));
      if(floor>y+22||this.water.at(px,floor-3)>.4)continue;
      const py=floor-1;
      const cell=this.fireCell(Math.floor(px/C),Math.floor(floor/C));
      if(structureFuel(this.ground[cell])){this.lightStructure(cell);continue;}
      const existing=this.fires.find(f=>Math.abs(f.x-px)<5&&Math.abs(f.y-py)<5);
      if(existing){existing.fuel=Math.max(existing.fuel,1);continue;}
      if(this.fires.length<48)this.fires.push({x:px,y:py,fuel:1,wear:0});
    }
    this.plume(x,y,4,12,true);
  }
  updateFires(dt,rainAt){
    this.updateStructureFires(dt,rainAt);
    const active=this.phase!=='aim';
    let live=0,changed=false;
    for(const f of this.fires){
      const cellY=f.y+2,mat=this.material(f.x,cellY);
      const wet=this.water.at(f.x,f.y-3)>.40;
      const rain=rainAt(f.x);
      // Rain can put fires out during the handoff; HP and structure wear
      // wait for the gameplay clock rather than punishing a slow handoff.
      f.fuel-=dt*((active?.115:0)+rain*.39+(wet?1.9:0));
      if(f.fuel<=0||!mat)continue;
      if(!wet&&active&&mat===4){
        f.wear+=dt*f.fuel;
        if(f.wear>.95){
          const row=Math.floor(cellY/C),i=row*N+Math.floor(f.x/C);
          if(this.ground[i]===mat){
            this.ground[i]=0;this.surfaceWear.delete(i);
            this.grit(f.x,f.y,-8,-23);this.dust.at(-1).material=mat;changed=true;
          }
          f.wear=0;
          const below=this.surface(f.x,cellY+C);
          if(below<=f.y+9)f.y=below-1;
          else continue;
        }
      }
      this.fires[live++]=f;
    }
    this.fires.length=live;
    if(changed){this.terrainRev++;this.detach();}
    for(const t of this.tanks){
      if(!t.hp)continue;
      const wet=t.submerged||this.water.at(t.x,t.y-5)>.36;
      const rain=rainAt(t.x),foot=t.y+t.foot;
      const near=f=>f.fuel>.14&&Math.abs(f.x-t.x)<14&&
        (Math.abs(f.y-foot)<14||Math.abs(f.y-(t.y-8))<12);
      let touching=!wet&&this.fires.some(near);
      if(!wet&&!touching&&this.structureFires.size){
        const left=Math.max(0,Math.floor((t.x-14)/C)),right=Math.min(N-1,Math.floor((t.x+14)/C));
        for(let row=Math.max(0,Math.floor((t.y-20)/C));!touching&&row<=Math.min(M-3,Math.floor((foot+14)/C));row++)
          for(let col=left;col<=right;col++){
            const f=this.structureFires.get(row*N+col);
            if(f&&near(f)){touching=true;break;}
          }
      }
      const extinguish=(active?.44:0)+rain*1.75+(wet?4.4:0);
      let heat=Math.max(0,(t.burn??0)-dt*extinguish);
      if(touching&&active)heat=Math.max(heat,1-rain*.67);
      if(!heat){t.burn=0;t.burnDamage=0;continue;}
      t.burn=heat;
      if(!active||wet)continue;
      t.burnDamage=(t.burnDamage??0)+dt*heat*FIRE_DAMAGE[t.kind];
      const damage=Math.floor(t.burnDamage);
      if(!damage)continue;
      t.burnDamage-=damage;t.hp=Math.max(0,t.hp-damage);
      if(!t.hp)this.breakUnit(t);
    }
  }
  updateRifle(dt){
    if(!this.burstQueue.length&&!this.bullets.length)return;
    let queued=0,broke=false;
    for(const shot of this.burstQueue){
      shot.delay-=dt;
      if(shot.delay>1e-8){this.burstQueue[queued++]=shot;continue;}
      this.bullets.push(shot);this.shotSerial++;
    }
    this.burstQueue.length=queued;
    let alive=0;
    for(const b of this.bullets){
      b.age+=dt;
      if(b.age>.7)continue;
      const hit=this.traceRifleStep(b,dt);
      if(!hit){this.bullets[alive++]=b;continue;}
      const {x,y,mat,wet,victim,tree}=hit;
      if(mat===6){this.shatterPane(x,y,b.vx);broke=true;}
      else if(mat){if(this.chipSurface(x,y,mat,b.vx))broke=true;}
      else if(tree)this.damageTree(tree,1,Math.sign(b.vx));
      else if(wet)this.water.chipSplash(x,y,Math.sign(b.vx));
      else if(victim)this.hurt(victim,types.rifle.damage,x-Math.sign(b.vx)*9,y,"rifle");
    }
    this.bullets.length=alive;
    if(broke)this.detach();
  }
  chipSurface(x,y,mat,vx){
    const col=Math.floor(x/C),row=Math.floor(y/C),k=row*N+col,previous=this.surfaceWear.get(k);
    const hits=previous?.mat===mat?previous.hits+1:1;
    if(this.dust.length<420){
      this.grit(x,y,-Math.sign(vx)*42,-20);
      const p=this.dust.at(-1);p.material=mat;p.size=2;p.life=.28;
    }
    if(row>=M-2)return false;
    // Soil and loose rubble flake away; framing and masonry take repeat hits.
    if(hits<(mat===1||mat===5?1:mat===2?3:2)){
      this.surfaceWear.set(k,{hits,mat});return false;
    }
    this.surfaceWear.delete(k);
    if(mat===TIMBER)this.caveIns.add(k);
    this.ground[k]=0;this.terrainRev++;return true;
  }
  startDrive(){
    if(this.phase!=='aim'||!this.activeUnit.hp||this.activeUnit.carriedBy!=null)return false;
    this.strikeMode=false;this.buildMode=false;this.buildAngle=0;this.buildLength=96;
    this.activeUnit.digging=false;this.digMode=false;this.digDown=false;this.digUp=false;this.digGrade=null;this.trenchClock=0;this.tunnel=null;this.tunnelDir=0;
    this.swimDown=false;this.phase='drive'; this.driveTime=this.turnSeconds;this.driveBudget=this.turnSeconds;this.flightY=0; this.driveDir=0; this.driveVx=0; this.quiet=0; this.trackBite=0; this.trackDust=0; this.crushClock=0; this.crushColumn=-1;
    return true;
  }
  steerFlight(pitch){
    this.flightY=this.phase==='drive'&&this.activeUnit.kind==='helicopter'?Math.sign(pitch):0;
  }
  padReady(pad){
    return [-8,0,8].every(dx=>this.material(pad.x+dx,pad.y)===HELIPAD);
  }
  ropeTarget(h=this.activeUnit){
    if(h.kind!=='helicopter'||!h.hp||h.landed||h.rope)return null;
    let target=null,best=Infinity;
    for(const t of this.team(h.i)){
      if(t.kind!=='infantry'||!t.hp||t.carriedBy!=null)continue;
      const dx=t.x-h.x,dy=t.y-11-(h.y+7),d=Math.hypot(dx,dy);
      if(dy<6||Math.abs(dx)>20||d>ROPE_REACH||d>=best)continue;
      const steps=Math.ceil(d/2);
      let clear=true;
      for(let i=1;i<=steps;i++)if(this.solid(h.x+dx*i/steps,h.y+7+dy*i/steps)){clear=false;break;}
      if(clear){target=t;best=d;}
    }
    return target;
  }
  toggleRope(){
    const h=this.activeUnit;
    if(this.phase!=='drive'||h.kind!=='helicopter'||!h.hp)return false;
    if(h.rope){this.releaseRope(h);return true;}
    const t=this.ropeTarget(h);
    if(!t)return false;
    const dx=t.x-h.x,dy=t.y-11-(h.y+7);
    h.rope={unit:t.id,angle:Math.atan2(dx,dy),spin:0,length:Math.hypot(dx,dy),lastVx:h.vx,lastVy:h.vy,vx:0,vy:0};
    t.carriedBy=h.id;t.air=true;t.hopping=t.waterHop=t.swimming=t.submerged=t.digging=false;
    t.tilt=t.vy=t.drown=0;t.rideY=null;
    return true;
  }
  releaseRope(h){
    const rope=h.rope;
    if(!rope)return;
    const t=this.tanks[rope.unit];h.rope=null;
    if(!t)return;
    t.carriedBy=null;
    if(t.hp){
      t.air=true;t.dropVx=clamp(rope.vx,-135,135);t.vy=clamp(rope.vy,-85,125);
    }
  }
  swingRope(h,dt){
    const rope=h.rope;
    if(!rope)return;
    const t=this.tanks[rope.unit];
    if(!t?.hp||!h.hp){this.releaseRope(h);return;}
    const ax=clamp((h.vx-rope.lastVx)/dt,-260,260);
    const ay=clamp((h.vy-rope.lastVy)/dt,-150,150);
    const length=Math.max(20,rope.length);
    rope.spin+=(-(G-ay)*Math.sin(rope.angle)/length-ax*Math.cos(rope.angle)/length-1.7*rope.spin)*dt;
    rope.angle=clamp(rope.angle+rope.spin*dt,-1.04,1.04);
    if(Math.abs(rope.angle)===1.04)rope.spin*=.55;
    rope.lastVx=h.vx;rope.lastVy=h.vy;
    rope.length+=(ROPE_REACH-rope.length)*(1-Math.exp(-2*dt));
    const dx=Math.sin(rope.angle),dy=Math.cos(rope.angle);
    let x=h.x,y=h.y+7;
    // Reel in against terrain instead of passing the rope through walls or roofs.
    for(let d=2;d<=rope.length;d+=2){
      const px=h.x+dx*d,py=h.y+7+dy*d;
      if(px<4||px>W-4||[-3,0,3].some(s=>this.solid(px+s,py-6)||this.solid(px+s,py+12)))break;
      x=px;y=py;
    }
    y+=11;
    rope.vx=clamp((x-t.x)/dt,-150,150);rope.vy=clamp((y-t.y)/dt,-145,145);
    t.x=x;t.y=y;
  }
  fly(t,dt,drift=false){
    const throttle=drift?0:this.flightY||0,dir=drift?0:this.driveDir;
    const feet=t.y+t.foot;
    const probes=[-12,0,12];
    if(t.landed){
      if(throttle<0&&t.fuel>0||!probes.some(dx=>this.solid(t.x+dx,feet+1))){t.landed=false;t.air=true;}
      else return;
    }
    const powered=t.fuel>0;
    if(powered&&!drift)t.fuel=Math.max(0,t.fuel-dt);
    const target=powered?dir*120:0;
    t.vx+=clamp(target-t.vx,-175*dt,175*dt);
    if(dir&&Math.abs(t.vx)>8)t.facing=Math.sign(t.vx);
    // Gravity always acts; powered lift damps towards the chosen climb rate.
    const targetV=throttle<0?-76:throttle>0?66:0;
    const lift=powered?clamp(G+(t.vy-targetV)*5,0,G*2.25):0;
    t.vy+= (G-lift)*dt;
    t.tilt+=(clamp(t.vx/390,-.30,.30)-t.tilt)*(1-Math.exp(-4*dt));
    const nx=clamp(t.x+t.vx*dt,24,W-24),edge=nx+Math.sign(t.vx)*16;
    if([-7,0,6].some(dy=>this.solid(edge,t.y+dy)))t.vx=0;else t.x=nx;
    const ny=Math.max(23,t.y+t.vy*dt);
    if(t.vy<0&&(ny===23||probes.some(dx=>this.solid(t.x+dx,ny-9))))t.vy=0;
    else if(t.vy>=0){
      const floor=Math.min(...probes.map(dx=>this.surface(t.x+dx,t.y+5)));
      if(ny+t.foot>=floor){
        const impact=t.vy;t.y=floor-t.foot;t.vx=t.vy=t.tilt=0;t.landed=true;t.air=false;
        if(impact>105)this.hurt(t,Math.ceil((impact-90)*.40),t.x,t.y);
        const pad=this.helipads[t.i];
        if(!drift&&t.hp&&pad&&Math.abs(t.x-pad.x)<=11&&floor===pad.y&&this.padReady(pad)){
          t.fuel=HELI_FUEL;t.ammo.heliMissile=3;t.ammo.heliBomb=2;t.serviceSerial++;
          this.endDrive();
        }
      }else t.y=ny;
    }else t.y=ny;
    if(t.hp>0&&(this.water.at(t.x,t.y+5)>.45||t.y>=H-4))this.hurt(t,t.hp,t.x,t.y);
  }
  rotorWash(t,dt){
    if(!t.hp||t.landed||!t.air||t.fuel<=0){t.washClock=0;return;}
    t.washClock=(t.washClock??0)+dt;
    if(t.washClock<1/24)return;
    t.washClock-=1/24;
    if(this.dust.length>=360)return;
    const foot=t.y+t.foot,r=this.washRandom;
    for(let i=0;i<3;i++){
      const side=r()<.5?-1:1,x=t.x+side*(6+r()*26);
      if(x<0||x>=W||this.solid(x,foot))continue;
      let y=Math.floor(foot/C)*C+C;
      const end=Math.min(H-1,foot+ROTOR_WASH_REACH);
      while(y<=end&&!this.solid(x,y))y+=C;
      if(y>end||this.water.at(x,y-2)>.32)continue;
      const closeness=1-(y-foot)/ROTOR_WASH_REACH;
      if(r()>=closeness**1.45)continue;
      const mat=this.material(x,y);
      this.dust.push({x,y:y-2,vx:side*(26+r()*52)*(0.5+closeness)+this.wind*4,
        vy:-(18+r()*42)*(0.5+closeness),size:r()<.78?2:3,
        life:.23+r()*.42,material:mat===1?undefined:mat});
    }
  }
  steer(dir){
    if(this.phase==='drive')this.driveDir=Math.sign(dir);
  }
  toggleDig(){
    if(this.phase!=='drive'||this.activeUnit.kind!=='infantry'||!this.activeUnit.hp)return false;
    this.digMode=!this.digMode;if(this.digMode)this.buildMode=this.strikeMode=false;
    this.setDigPitch(0);this.diagClock=0;this.diagHeading='';
    this.digGrade=null;this.trenchClock=0;this.tunnel=null;this.tunnelDir=0;
    this.activeUnit.digging=false;
    return true;
  }
  setDigPitch(pitch){
    const digging=this.phase==='drive'&&this.digMode&&this.activeUnit.kind==='infantry';
    this.digDown=digging&&pitch>0;this.digUp=digging&&pitch<0;
  }
  setSwimDown(held){
    this.swimDown=!!held&&this.phase==='drive'&&this.activeUnit.kind==='infantry'&&!this.strikeMode&&!this.buildMode;
  }
  setDigDown(held){this.setDigPitch(held?1:0);}
  unitWaterline(t){
    const w=this.water,x=t.x;
    if(!w.count)return null;
    const wet=y=>w.at(x,y)>.32;
    let y=null;
    // Check the body as well as the feet. Once a unit rests on the lake
    // bed, a probe below its feet can be inside terrain rather than water.
    for(const dy of [-5,-9,-13,-17,0,5,10,13]){
      const at=t.y+dy;
      if(wet(at)&&!this.solid(x,at)){y=at;break;}
    }
    if(y===null)return null;
    while(y>0&&wet(y-3))y-=3;
    if(y<0||!wet(y+15)||this.surface(x,y+2)-y<(t.swimming?18:24))return null;
    let above=y-3,below=y;
    for(let i=0;i<3;i++){const m=(above+below)*.5;if(wet(m))below=m;else above=m;}
    return below;
  }
  floatUnit(t,line,dt){
    const depth=11+1.7*Math.sin(this.floatTime*3.8+t.id*.9);
    const target=line+depth;
    if(!t.swimming&&t.vy>0)t.vy*=.24;
    const diving=this.phase==='drive'&&t===this.activeUnit&&this.swimDown&&!this.buildMode&&!this.strikeMode;
    const dv=diving?(62-t.vy)*12:(target-t.y)*52-t.vy*12;
    t.swimming=true;t.waterline=line;t.air=false;t.hopping=false;t.waterHop=false;t.rideY=null;
    t.vy=clamp(t.vy+dv*dt,-75,75);
    const y=t.y+t.vy*dt,head=20,span=3;
    if(t.vy<0&&[-span,0,span].some(dx=>this.solid(t.x+dx,y-head)))t.vy=0;
    else{
      const bed=Math.min(...[-span,0,span].map(dx=>this.surface(t.x+dx,t.y+1)))-t.foot;
      t.y=Math.min(y,bed);
      if(y>=bed&&t.vy>0)t.vy=0;
    }
    this.updateSubmersion(t,dt,false);
  }
  waterTakeoff(t){
    const w=this.water;
    if(!w.count||(!t.swimming&&w.at(t.x,t.y+4)<.3&&w.at(t.x,t.y-5)<.3))return null;
    const line=this.unitWaterline(t);
    return line!==null&&t.y-line<=25?line:null;
  }
  canHop(){
    const t=this.activeUnit;
    if(this.phase!=='drive'||!t.hp||t.kind==='helicopter'||t.hopping||this.buildMode||this.strikeMode)return false;
    const inf=t.kind==='infantry',span=inf?3:9,head=inf?23:17;
    if([-span,0,span].some(dx=>this.solid(t.x+dx,t.y-head)))return false;
    if(this.waterTakeoff(t)!==null)return true;
    return inf&&!t.air&&!t.swimming&&this.water.at(t.x,t.y-6)<.3&&
      [-3,0,3].some(dx=>this.solid(t.x+dx,t.y+t.foot+1));
  }
  hop(){
    if(!this.canHop())return false;
    const t=this.activeUnit,inWater=this.waterTakeoff(t)!==null;
    t.facing=this.driveDir||t.facing;
    t.air=true;t.hopping=true;t.waterHop=inWater;t.swimming=false;
    t.vy=inWater?-152:-115;t.digging=false;this.tunnel=null;
    this.driveVx=t.facing*(inWater?125:110);
    return true;
  }
  toggleBuild(){
    if(this.charge||this.phase!=='drive'||!this.activeUnit.hp||this.activeUnit.kind==='helicopter')return false;
    this.buildMode=!this.buildMode;
    if(this.buildMode){
      this.strikeMode=false;this.digMode=false;this.digDown=false;this.digUp=false;this.activeUnit.digging=false;this.tunnel=null;this.trenchClock=0;
    }
    return true;
  }
  buildPlan(angle=this.buildAngle,length=this.buildLength){
    const t=this.activeUnit;
    if(this.phase!=='drive'||!this.buildMode||!t.hp)return {cells:[],reason:'Enable Build during your turn.'};
    if(!Number.isFinite(angle)||!Number.isFinite(length))return {cells:[],reason:'Choose an angle and length.'};
    const a=clamp(angle,-45,90)*Math.PI/180,n=clamp(length,BUILD_MIN,BUILD_MAX);
    const floor=t.y+t.foot,span=t.kind==='tank'?12:6,thick=12;
    const x0=t.x+t.facing*(Math.abs(angle)>=42?span+11:span*.6+Math.abs(angle)*.24),y0=floor+6;
    const dx=Math.cos(a)*t.facing*n,dy=-Math.sin(a)*n,x1=x0+dx,y1=y0+dy;
    const cells=[];
    if(t.air||t.swimming||this.water.at(t.x,t.y-2)>.45)
      return {cells,reason:'Set up on solid ground to build.'};
    if(x1<4||x1>W-4||y1<4||y1>H-8)
      return {cells,reason:'Keep the structure inside the battlefield.'};
    let support=false,occupied=false;
    for(let col=Math.max(1,Math.floor((Math.min(x0,x1)-thick)/C));col<=Math.min(N-2,Math.floor((Math.max(x0,x1)+thick)/C));col++)
      for(let row=Math.max(1,Math.floor((Math.min(y0,y1)-thick)/C));row<=Math.min(M-3,Math.floor((Math.max(y0,y1)+thick)/C));row++){
        const x=(col+.5)*C,y=(row+.5)*C,i=row*N+col;
        if(this.ground[i])continue;
        const along=clamp(((x-x0)*dx+(y-y0)*dy)/(n*n),0,1);
        if((x-x0-along*dx)**2+(y-y0-along*dy)**2>(thick/2)**2)continue;
        if(this.tanks.some(u=>u.hp&&Math.abs(u.x-x)<(u.kind==='tank'?14:5)&&y+2>u.y-19&&y-2<u.y+u.foot-1))occupied=true;
        if(this.ground[i-1]||this.ground[i+1]||this.ground[i-N]||this.ground[i+N])support=true;
        cells.push(i);
      }
    const reason=occupied?'A unit is in the way.':!cells.length?'That space is already filled.':!support?'Anchor the structure to solid terrain.':'';
    return {cells,reason};
  }
  placeBuild(){
    const {cells,reason}=this.buildPlan();
    if(reason)return false;
    for(const i of cells){this.ground[i]=BUILD_MATERIAL;this.surfaceWear.delete(i);}
    this.terrainRev++;
    this.endDrive();this.driveVx=0;
    return true;
  }
  endDrive(){
    if(this.phase!=='drive')return false;
    this.activeUnit.digging=false;this.tunnel=null;this.digMode=false;this.digDown=false;this.digUp=false;this.buildMode=false;this.strikeMode=false;
    const t=this.activeUnit;
    if(t.kind==='helicopter'){if(!t.blastDrift)t.vx=t.vy=t.tilt=0;this.flightY=0;}
    this.phase='rollout'; this.driveDir=0; this.quiet=0; return true;
  }
  driveTank(t,dt){
    if(this.phase==='drive'){
      this.driveTime=Math.max(0,this.driveTime-dt);
      if(this.driveTime<1e-6)this.endDrive();
    }
    if(t.kind==='helicopter'){if(t.hp&&this.phase==='drive')this.fly(t,dt);return;}
    if(!t.hp){this.endDrive();this.driveVx=0;return;}
    if(t.blastAir){this.driveVx=0;return;}
    if(t.kind==='infantry'){this.walk(t,dt);return;}
    if(this.squads&&this.phase==='rollout'&&(t.swimming||t.submerged)){this.driveVx=0;return;}
    const dir=this.driveDir;
    let grade=0;
    if(t.air){
      this.driveVx*=Math.max(0,1-dt*.85);
    }else{
      // Average the ground below each end of the road-wheel train, so
      // a single chipped cell doesn't jerk the throttle at every step.
      const floor=dx=>this.surface(t.x+dx,t.y+4);
      const grades=[floor(7)-floor(-7),floor(11)-floor(-11)];
      const supported=grades.filter(Number.isFinite);
      grade=supported.length?supported.reduce((a,b)=>a+b,0)/supported.length:0;
      // Low gearing: a heavy start, then steady pull even when the nose climbs.
      const speed=clamp(99+dir*grade*1.24,63,110);
      const wet=this.water.at(t.x,t.y+3)>.23;
      const target=dir*speed*(wet?.52:1);
      const change=(dir?(dir*this.driveVx<0?520:320):490)*dt;
      this.driveVx+=clamp(target-this.driveVx,-change,change);
    }
    const vx=this.driveVx;
    if(!vx){this.crushClock=0;return;}
    const nx=clamp(t.x+vx*dt,-16,W+16), front=nx+Math.sign(vx)*12;
    if(this.bulldozeTree(t,front,dir===Math.sign(vx)?dir:0,dt)){this.driveVx=0;return;}
    if(this.crushStructure(t,front,dir===Math.sign(vx)&&!t.air?dt:0)){
      this.driveVx=0;return;
    }
    if(this.solid(front,t.y)||this.solid(front,t.y+5)){
      // The tracks can climb shallow steps, not crater walls or ceilings.
      const top=this.surface(front,t.y-10), lift=t.y+8-top;
      if(t.air||lift>11||this.solid(nx,t.y-19-lift)||this.solid(front,t.y-15-lift)){
        if(dir&&!t.air)this.grindTrack(t,dir,true,dt);
        if(!t.waterHop||t.vy>=0)this.driveVx=0;return;
      }
      if(lift>0)t.y-=lift;
    }
    if(dir&&!t.air)this.grindTrack(t,dir,dir*grade<-10,dt);
    t.roll=(t.roll??0)+(nx-t.x);
    t.tread=((t.roll*.65)%6+6)%6;
    if(nx!==t.x)t.facing=Math.sign(nx-t.x);
    t.x=nx;this.water.track(nx,t.y+3,vx);
  }
  walk(t,dt){
    const dir=this.driveDir,wet=this.water.at(t.x,t.y-5)>.3;
    t.digging=false;t.digPitch=0;
    if(!dir||t.air)this.tunnel=null;
    if(dir!==this.tunnelDir||t.air)this.tunnelDir=0;
    const pitch=this.digUp?-1:this.digDown?1:0;
    if(this.digMode&&dir&&pitch&&!t.air&&!t.swimming&&this.phase==='drive'){
      if(this.cutDiagonal(t,dir,pitch,dt,wet))return;
      this.diagClock=0;
    }else{this.diagClock=0;this.diagHeading='';}
    if(this.digMode&&(dir||this.digDown)&&!t.air&&!t.swimming&&this.phase==='drive'&&!(dir&&pitch)){
      if(dir&&this.solid(t.x+dir*5,t.y-17))this.tunnelDir=dir;
      if(this.digDown||!this.tunnelDir){
        if(this.cutTrench(t,dir,dt,wet))return;
      }
    }else this.trenchClock=0;
    const w=this.water;
    const drift=t.swimming&&this.phase==='drive'?clamp(w.sample(w.u,t.x/w.scale,(H-(t.waterline+10))/w.scale,0)*w.scale*.38,-18,18):0;
    const target=t.hopping?(dir?dir*110:this.driveVx):dir*(t.swimming?64:wet?56:104)*(t.air?.63:1)+drift;
    const accel=(t.hopping?360:620)*dt;
    this.driveVx+=clamp(target-this.driveVx,-accel,accel);
    if(Math.abs(this.driveVx)<.01){this.driveVx=0;return;}
    const x=clamp(t.x+this.driveVx*dt,-8,W+8),facing=Math.sign(this.driveVx),front=x+facing*4;
    const blocked=(px,y)=>{
      if(px<0||px>=W)return false;
      const col=Math.floor(px/C);
      for(let row=Math.max(0,Math.floor((y-20)/C));row<=Math.min(M-1,Math.floor((y-1)/C));row++)
        if(this.ground[row*N+col])return true;
      return false;
    };
    if(blocked(front,t.y)){
      let step=2;
      while(step<=8&&(blocked(front,t.y-step)||blocked(t.x,t.y-step)))step+=2;
      if(step>8||t.air){
        if(!t.waterHop||t.vy>=0)this.driveVx=0;
        if(this.digMode&&!pitch&&dir===facing&&!t.air&&!t.swimming&&this.phase==='drive'){this.tunnelDir=dir;this.digTunnel(t,front,dir,dt,wet);}
        return;
      }
      t.y-=step;
    }
    this.tunnel=null;
    if(x!==t.x&&(!t.swimming||dir))t.facing=Math.sign(x-t.x);
    t.roll=(t.roll??0)+x-t.x;t.x=x;
  }
  removeDugTile(i){
    if(this.ground[i]===TIMBER)this.caveIns.add(i);
    this.ground[i]=0;this.surfaceWear.delete(i);this.structureFires.delete(i);this.tunnelPosts.delete(i);
  }
  shoreTunnel(cut){
    const roofs=new Map();
    for(const i of cut){
      const col=i%N;
      if(!roofs.has(col)||i<roofs.get(col))roofs.set(col,i);
    }
    for(const [col,i] of roofs){
      const roof=i-N,mat=this.ground[roof];
      // Replace the solid underside without reducing the usable headroom.
      if(mat!==TIMBER&&(mat!==1||this.ground[roof-N]!==1))continue;
      let foot=i;
      while(foot<i+N*14&&this.ground[foot]===0)foot+=N;
      const rows=(foot-i)/N;
      if(rows<5||!this.ground[foot]||this.ground[foot]===TIMBER)continue;
      this.ground[roof]=TIMBER;this.surfaceWear.delete(roof);

      const existing=this.tunnelPosts.get(roof);
      if(existing){existing.foot=foot;existing.bottom=Math.floor(foot/N)*C;continue;}
      const x=col*C+2,top=Math.floor(i/N)*C,bottom=Math.floor(foot/N)*C;
      const close=[...this.tunnelPosts.values()].some(p=>this.ground[p.roof]===TIMBER&&
        Math.abs(p.x-x)<C*4&&Math.abs(p.top-top)<=C*3);
      if(!close)this.tunnelPosts.set(roof,{roof,foot,x,top,bottom});
    }
  }
  collapseTunnels(){
    if(!this.caveIns.size)return;
    let changed=false;
    for(const i of this.caveIns){
      if(this.ground[i]||this.ground[i+N])continue;
      const x=(i%N)*C,y=Math.floor(i/N)*C,cells=[];
      let lip=y-C;
      // A bounded layer of loose ceiling drops into this section of the passage.
      for(let j=i-N;j>=Math.max(N,i-6*N);j-=N){
        if(this.ground[j]!==1&&this.ground[j]!==5)break;
        this.ground[j]=0;this.surfaceWear.delete(j);
        cells.push([x,lip,5]);lip-=C;
      }
      if(cells.length){this.chunks.push({cells,floor:[[x,y-C]],dy:0,vy:0,caveIn:true});changed=true;}
    }
    this.caveIns.clear();
    if(changed){this.terrainRev++;this.detach();}
  }
  cutDiagonal(t,dir,pitch,dt,wet){
    const stride=C*2,x=t.x+dir*stride,oldFloor=Math.round((t.y+t.foot)/C)*C;
    const grade=oldFloor+pitch*C;
    const left=Math.floor((Math.min(t.x,x)-4)/C),right=Math.floor((Math.max(t.x,x)+4)/C);
    if(left<1||right>=N-1||grade>=H-2*C||grade<24)return false;
    // Leave a step of earth to stand on. Upward digging cannot lift a unit
    // through air, and a downwards cut leaves the lower part of the bank intact.
    const seat=Math.floor(x/C);
    if(!this.ground[grade/C*N+seat])return false;
    const cut=[];
    for(let col=left;col<=right;col++){
      const f=clamp(((col+.5)*C-t.x)*dir/stride,0,1);
      const floor=oldFloor+pitch*C*(f>.5?1:0);
      const top=Math.max(1,Math.floor((Math.min(floor,oldFloor,grade)-t.foot-21)/C));
      const bottom=Math.min(M-3,Math.floor((floor-1)/C));
      for(let row=top;row<=bottom;row++){
        const i=row*N+col,mat=this.ground[i];
        if(mat&&!diggable(mat))return false;
        if(mat)cut.push(i);
      }
    }
    if(!cut.length)return false;
    const heading=dir+':'+pitch;
    if(this.diagHeading!==heading){this.diagHeading=heading;this.diagClock=0;}
    this.driveVx=0;t.digging=true;t.facing=dir;t.digPitch=pitch;
    t.digSwing=(t.digSwing??0)+dt*20;
    this.diagClock+=dt;
    if(this.diagClock<(wet?.30:.19)+(cut.some(i=>crushable(this.ground[i]))?.10:0))return true;
    this.diagClock=0;this.digGrade=null;
    for(const i of cut){
      const mat=this.ground[i];this.removeDugTile(i);
      if(this.dust.length<430&&this.trackRandom()<.25){
        this.grit(t.x+dir*4,t.y-9,-dir*40,-36);
        this.dust.at(-1).material=mat;
      }
    }
    this.shoreTunnel(cut);
    t.x=x;t.y=grade-t.foot;t.vy=0;t.roll=(t.roll??0)+dir*stride;
    this.terrainRev++;this.detach();
    return true;
  }
  cutTrench(t,dir,dt,wet){
    const y=t.y,down=this.digDown;
    const align=v=>Math.round(v/C)*C;
    if(this.digGrade===null||y+t.foot>this.digGrade+16)this.digGrade=align(y+t.foot)+12;
    const grade=down?Math.max(this.digGrade,align(y+t.foot))+C:this.digGrade;
    const dx=down?0:dir*C, x=t.x+dx;
    const left=Math.floor((Math.min(x,t.x)-4)/C),right=Math.floor((Math.max(x,t.x)+4)/C);
    const top=Math.max(1,Math.floor((y-20)/C)),bottom=Math.min(M-3,Math.floor((grade-1)/C));
    if(left<1||right>=N-1||top>bottom)return false;
    const cut=[];
    for(let col=left;col<=right;col++)for(let row=top;row<=bottom;row++){
      const i=row*N+col,mat=this.ground[i];
      if(mat&&!diggable(mat))return false;
      if(mat)cut.push(i);
    }
    if(!cut.length)return false;
    t.digging=true;if(dir)t.facing=dir;
    t.digSwing=(t.digSwing??0)+dt*20;this.driveVx=0;
    this.trenchClock+=dt;
    if(this.trenchClock<(wet?.25:down?.24:.12)+(cut.some(i=>crushable(this.ground[i]))?.10:0))return true;
    this.trenchClock=0;this.digGrade=grade;
    const r=this.trackRandom;
    for(const i of cut){
      const mat=this.ground[i];this.removeDugTile(i);
      if(this.dust.length<430&&r()<.32){
        this.grit(t.x+t.facing*6,y-4,-t.facing*(20+r()*40),-26-r()*40);
        this.dust.at(-1).material=mat;
      }
    }
    this.shoreTunnel(cut);
    if(dx){t.x=x;t.roll=(t.roll??0)+dx;}
    this.terrainRev++;this.detach();
    return true;
  }
  digTunnel(t,front,dir,dt,wet){
    const col=Math.floor(front/C),top=Math.max(1,Math.floor((t.y-20)/C));
    const bottom=Math.min(M-3,Math.floor((t.y-1)/C));
    if(col<1||col>=N-1||bottom<top){this.tunnel=null;return;}
    // Cut a standing-height slice. Building material takes longer than earth.
    let masonry=false;
    for(let row=top;row<=bottom;row++){
      const mat=this.ground[row*N+col];
      if(mat&&!diggable(mat)){this.tunnel=null;return;}
      masonry||=crushable(mat);
    }
    const job=this.tunnel?.col===col&&this.tunnel.dir===dir?this.tunnel:{col,dir,time:0};
    this.tunnel=job;t.digging=true;t.facing=dir;
    t.digSwing=(t.digSwing??0)+dt*20;
    job.time+=dt;
    if(job.time<(wet?.23:.14)+(masonry?.10:0))return;
    const cut=[];
    const r=this.trackRandom;
    for(let row=top;row<=bottom;row++){
      const i=row*N+col,mat=this.ground[i];
      if(!mat)continue;
      this.removeDugTile(i);cut.push(i);
      if(this.dust.length<430){
        const px=dir>0?col*C-.6:(col+1)*C+.6;
        this.grit(px,row*C+2,-dir*(22+r()*37),-14-r()*42);
        const p=this.dust.at(-1);p.material=mat;p.size=r()<.3?3:2;
      }
    }
    this.tunnel=null;
    if(cut.length){this.shoreTunnel(cut);this.terrainRev++;this.detach();}
  }
  crushStructure(t,front,dt){
    const col=Math.floor(front/C),top=Math.max(1,Math.floor((t.y-14)/C));
    const bottom=Math.min(M-3,Math.floor((t.y+4)/C));
    if(col<1||col>=N-1){this.crushClock=0;return false;}
    let row=top;
    while(row<=bottom&&!crushable(this.ground[row*N+col]))row++;
    if(!dt||row>bottom){this.crushClock=0;return row<=bottom;}
    if(col!==this.crushColumn){this.crushClock=0;this.crushColumn=col;}
    this.crushClock+=dt;
    if(this.crushClock<.18)return true;
    this.crushClock=0;
    for(;row<=bottom;row++){
      const i=row*N+col,material=this.ground[i];
      if(!crushable(material))continue;
      this.ground[i]=0;this.surfaceWear.delete(i);this.structureFires.delete(i);
      if(this.dust.length<430){
        this.grit(col*C+2,row*C+2,-38*this.driveDir,-28);this.dust.at(-1).material=material;
      }
    }
    this.terrainRev++;this.detach();
    return true;
  }
  grindTrack(t,dir,straining,dt){
    const r=this.trackRandom,tx=t.x+dir*(straining?13:-9),roof=t.y+6;
    this.trackBite+=dt;this.trackDust+=dt;
    if(this.trackDust>=(straining?.057:.17)){
      this.trackDust=0;
      const base=this.surface(tx,t.y-8);
      if(Number.isFinite(base)&&Math.abs(base-roof)<20){
        for(let k=0;k<(straining?3:1)&&this.dust.length<430;k++){
          this.dust.push({x:tx+(r()-.5)*4,y:Math.min(base,roof)-2,vx:-dir*(24+r()*73),
            vy:-(30+r()*(straining?120:52)),life:.42+r()*.48,size:r()>.61?3:2});
        }
      }
    }
    // Tracks can scrape one exposed cell per bite. Never hollow out buried
    // terrain or remove the bottom boundary.
    if(this.trackBite<(straining?.13:.68))return;
    this.trackBite=0;
    const col=Math.floor(tx/C),start=Math.floor((t.y+(straining?-6:4))/C);
    if(col<1||col>=N-1)return;
    for(let j=Math.max(1,start);j<=Math.min(M-3,start+(straining?4:2));j++){
      const i=j*N+col;
      if((this.ground[i]!==1&&this.ground[i]!==5)||(this.ground[i-N]&&(!straining||this.ground[i-dir])))continue;
      this.ground[i]=0;this.terrainRev++;
      if(straining&&this.ground[i+N]&&this.ground[i-N])this.detach();
      break;
    }
  }
  updateSubmersion(t,dt,atRisk){
    const water=this.water,r=this.trackRandom;
    t.wet=water.at(t.x,t.y)>.31;
    t.submerged=water.at(t.x-5,t.y-(t.kind==='tank'?13:16))>.29&&water.at(t.x+5,t.y-(t.kind==='tank'?13:16))>.29;
    if(t.wet){
      t.bubbleClock-=dt;
      if(t.bubbleClock<=0&&this.bubbles.length<64){
        t.bubbleClock=(t.submerged?.095:.23)+r()*.085;
        const y=t.y-(t.submerged?10:3),x=t.x+(r()-.5)*12;
        if(water.at(x,y)>.23)this.bubbles.push({x,y,vy:24+r()*40,size:1+r()*2,age:0,phase:r()*6.28});
      }
    }else t.bubbleClock=0;
    if(!t.submerged){t.drown=0;return;}
    if(!atRisk)return;
    t.drown+=dt*DROWN_RATE;
    const damage=Math.floor(t.drown+1e-8);
    if(damage){t.drown=Math.max(0,t.drown-damage);t.hp=Math.max(0,t.hp-damage);}
  }
  moveBubbles(dt){
    let n=0;
    for(const b of this.bubbles){
      b.age+=dt;
      const x=b.x+Math.sin(b.age*8+b.phase)*9*dt,y=b.y-b.vy*dt;
      if(b.age>3||this.solid(x,y)||this.water.at(x,y)<.19)continue;
      b.x=x;b.y=y;this.bubbles[n++]=b;
    }
    this.bubbles.length=n;
  }
  blastPush(t,x,y,radius,secondary,cover){
    const dx=t.x-x,dy=t.y-(t.kind==='helicopter'?0:t.kind==='tank'?4:8)-y;
    const distance=Math.hypot(dx,dy);
    if(distance>=radius)return;
    const fraction=1-distance/radius;
    const infantry=t.kind==='infantry',size=radius/49;
    // A strong launch across the whole visible ring, with a softer last few
    // pixels. Vehicle balance and the damage falloff are unchanged.
    const launch=infantry?490*size**1.8*Math.sqrt(fraction):315*size**2*fraction**1.25;
    const kick=launch*(secondary?.65:1)*cover/BLAST_WEIGHT[t.kind??'tank'];
    if(kick<4)return;
    const dirX=dx/Math.max(distance,5),dirY=dy/Math.max(distance,5);
    const vx=kick*dirX;
    const vy=-kick*(infantry?clamp(.65-.33*dirY,.50,.9):clamp(.47-.52*dirY,.30,.9));
    if(t.carriedBy!=null){
      const rope=this.tanks[t.carriedBy]?.rope;
      if(rope)rope.spin=clamp(rope.spin+vx/Math.max(20,rope.length),-5,5);
      return;
    }
    t.air=true;t.rideY=null;
    if(t.kind==='helicopter'){
      t.landed=false;t.blastDrift=true;
      t.vx=clamp(t.vx+vx,-160,160);t.vy=clamp(t.vy+vy,-160,110);
      return;
    }
    t.blastAir=t.hopping=true;t.swimming=t.digging=false;
    const limit=infantry?345:245;
    t.dropVx=clamp((t.dropVx??0)+vx,-limit,limit);
    t.vy=clamp(t.vy+vy,infantry?-158:-205,135);
    if(infantry){
      t.blastAngle=t.blastAngle??0;
      t.blastSpin=(Math.sign(dx)||t.facing)*clamp(kick*.024,3,11);
    }
  }
  blast(x,y,type,secondary=false,directHit=null){
    const {radius,damage}=types[type], rad=secondary?radius*.76:radius;
    this.plume(x,y,secondary?11:26,rad, false);
    this.blastTrees(x,y,rad);
    const cover=this.squads?this.tanks.map(t=>this.buildingCover(x,y,t)):null;
    const chargeTouchesHull=type==='dynamite'&&!this.solid(x,y);
    const rr=rad*rad;
    let struckBuilding=false;
    for(let j=Math.max(0,Math.floor((y-rad)/C));j<=Math.min(M-1,Math.floor((y+rad)/C));j++){
      for(let i=Math.max(0,Math.floor((x-rad)/C));i<=Math.min(N-1,Math.floor((x+rad)/C));i++){
        const cx=i*C+2,cy=j*C+2,dx=cx-x,dy=cy-y;
        if(dx*dx+dy*dy>rr||!this.ground[j*N+i])continue;
        const material=this.ground[j*N+i];
        if(structureFuel(material))struckBuilding=true;
        if(material===TIMBER)this.caveIns.add(j*N+i);
        this.structureFires.delete(j*N+i);
        this.surfaceWear.delete(j*N+i);this.ground[j*N+i]=0;
        if(this.dust.length<430&&this.rand()<(material>1?.58:.24)){
          this.grit(cx,cy,dx*3,dy*2-45);
          if(material>1)this.dust.at(-1).material=material;
        }
      }
    }
    this.terrainRev++;
    this.water.terrainChanged();this.waterGroundRev=this.terrainRev;
    this.water.burst(x,y,rad*1.8,this.fx);
    this.flashes.push({x,y,rad,life:.36});
    if(struckBuilding)this.lightBlastEdge(x,y,rad);
    for(const [i,p] of this.tunnelPosts)
      if(Math.hypot(p.x-x,clamp(y,p.top,p.bottom)-y)<=rad)this.lightStructure(i);
    for(const t of this.tanks){
      if(t.hp<=0)continue;
      const d=Math.hypot(t.x-x,t.y-y);
      if(type==='grenade'&&t.kind==='infantry'&&t===directHit){
        this.hurt(t,t.hp,x,y);
      }else if(t.kind==='helicopter'&&!secondary&&(
        t===directHit&&lethalHelicopterImpact.has(type)
        ||chargeTouchesHull&&inHelicopterHull(t,x,y)&&cover?.[t.id]===1
      )){
        this.hurt(t,t.hp,x,y);
      }else if(d<rad+18){
        const splash=damage*(secondary?.59:1)*Math.max(.12,1-d/(rad+18))*(cover?cover[t.id]:1);
        const grenadeInfantry=type==='grenade'&&t.kind==='infantry';
        this.hurt(t,grenadeInfantry?Math.ceil(Math.min(54,splash*INFANTRY_GRENADE_SPLASH)):Math.ceil(splash),x,y);
      }
      if(t.hp)this.blastPush(t,x,y,rad,secondary,cover?.[t.id]??1);
    }
    if(type==='dig'&&!secondary)this.blast(x,y+39,'dig',true);
    else this.detach();
  }
  chipTank(t,x,hpLost){
    const r=this.chipRandom,side=Math.sign(t.x-x);
    const count=Math.min(19,7+Math.round(hpLost*.17));
    for(let i=0;i<count;i++){
      const k=r(),w=2+k*4.5, h=1.8+r()*2.8, life=1.2+r()*1.25;
      this.chips.push({x:t.x+(r()-.5)*14,y:t.y-6-r()*7,vx:(r()-.5)*192+side*58,vy:-52-k*126,
        angle:r()*Math.PI*2,spin:(r()-.5)*20,w,h,life,max:life,wet:false,
        colour:i%4===0?'#ecdfba':i%3===0?'#91a5ab':t.i?'#ff91ae':'#65f1da'});
    }
    if(this.chips.length>100)this.chips.splice(0,this.chips.length-100);
  }
  updateChips(dt){
    let live=0;
    for(const p of this.chips){
      p.life-=dt;
      if(p.life<=0||p.y>H||p.x<0||p.x>=W)continue;
      const x=p.x+p.vx*dt,y=p.y+p.vy*dt;
      p.vy+=G*dt;
      const wet=this.water.at(x,y)>.42;
      if(wet&&!p.wet){
        this.water.chipSplash(x,y,Math.sign(p.vx));p.vx*=.47;p.vy*=.34;
      }
      if(wet){p.vy*=1-4*dt;p.vx*=1-5*dt;}
      p.wet=wet;
      if(this.solid(x,p.y))p.vx*=-.41;else p.x=x;
      if(this.solid(p.x,y)){p.vy=-Math.abs(p.vy)*.35;p.vx*=.66;p.spin*=.72;}else p.y=y;
      p.angle+=p.spin*dt;
      this.chips[live++]=p;
    }
    this.chips.length=live;
  }
  plume(x,y,count,radius,fire=false){
    const r=this.fx;
    for(let i=0;i<count&&this.smoke.length<180;i++){
      const a=r()*Math.PI*2,k=r(),life=1+r()*1.25;
      this.smoke.push({x:x+Math.cos(a)*k*radius*.15,y:y+Math.sin(a)*k*radius*.15,
        vx:Math.cos(a)*(16+67*k),vy:Math.sin(a)*34-31-34*k,
        size:4+r()*12,life,max:life,spin:r()*8,fire});
    }
  }
  infantrySplash(t,x,y,effect){
    const hard=effect==="fall",r=this.fx,push=hard?(t.dropVx??0)*.35:clamp((t.x-x)*3,-65,65);
    const py=hard?t.y-1:t.y-8;
    for(let j=0;j<(hard?26:18)&&this.splatter.length<300;j++){
      const chunk=j%4===0;
      this.splatter.push({
        x:t.x+(r()-.5)*6,y:py+(r()-.5)*3,
        vx:(r()-.5)*(hard?220:160)+push,vy:-(18+r()*(hard?105:70)),
        life:1.5+r()*.85,size:chunk?3:1+Math.floor(r()*2),chunk,
        colour:chunk?'#81364e':r()<.3?'#ff626e':'#c43858',
      });
    }
  }
  tickSplatter(dt){
    for(const p of this.splatter){
      p.life-=dt;
      if(p.rest||p.life<=0)continue;
      const wet=this.water.at(p.x,p.y)>.3;
      p.vy+=G*(wet?.12:1.32)*dt;
      if(wet){const drag=Math.exp(-5*dt);p.vx*=drag;p.vy*=drag;p.life-=dt*1.4;p.wet=true;}
      const x=p.x+p.vx*dt,y=p.y+p.vy*dt;
      if(!this.solid(x,y)){p.x=x;p.y=y;continue;}
      if(p.chunk&&p.vy>36&&!p.bounced){
        p.bounced=true;p.vx*=.45;p.vy*=-.27;
      }else{p.rest=true;p.vx=p.vy=0;p.life=Math.min(p.life,1.35);}
    }
    this.splatter=this.splatter.filter(p=>p.life>0&&p.y<H);
  }
  breakUnit(t,x=t.x,y=t.y,effect=null){
    if(t.broken)return;
    t.broken=true;
    if(t.rope)this.releaseRope(t);
    if(t.carriedBy!=null){const h=this.tanks[t.carriedBy];if(h)this.releaseRope(h);}
    if(t.y>=H+8||t.x<0||t.x>=W)return;
    const r=this.fx,inf=t.kind==='infantry',team=t.i?'#e97f9d':'#62c9bb';
    if(inf&&effect)this.infantrySplash(t,x,y,effect);
    const push=clamp((t.x-x)*1.8,-48,48),lift=y>t.y?9:0;
    const emit=(part,ox,oy,w,h,colour,spread,kick,angle=0)=>{
      const px=clamp(t.x+ox*t.facing,2,W-2),py=t.y+oy;
      this.wreck.push({
        unit:t.id,part,x:px,y:this.solid(px,py)?t.y-10:py,
        vx:(r()-.5)*spread+ox*t.facing*1.5+push,vy:-kick*(.55+r()*.6)-lift,
        angle,spin:(r()-.5)*(inf?15:11),w,h,colour,age:0,rest:false
      });
    };
    if(inf){
      // Arcade silhouettes: kit, helmet, boots and uniform panels, no gore.
      emit('helmet',0,-16,7,5,team,116,91);
      emit('pack',-3,-10,5,7,'#a6af99',95,66);
      emit('gear',3,-9,8,2,'#d1c597',125,63);
      emit('jacket',1,-8,6,6,team,107,52);
      emit('boot',-3,-2,4,3,'#617581',98,48);
      emit('boot',3,-2,4,3,'#617581',96,43);
      emit('kit',0,-5,3,3,'#d1ddd8',112,57);
      for(let i=0;i<5&&this.dust.length<420;i++)this.grit(t.x,t.y-7,(r()-.5)*55,-22);
      return;
    }
    this.flashes.push({x:t.x,y:t.y,rad:28,life:.36});
    this.plume(t.x,t.y,27,29,true);
    this.water.burst(t.x,t.y,40,r);
    if(t.kind==='helicopter'){
      emit('rotor',0,-11,28,2,'#b9ccd4',164,49,t.tilt);
      emit('tail',-15,0,16,4,team,130,45,t.tilt);
      emit('canopy',5,-4,10,6,'#98d6df',109,43);
      emit('fuselage',0,2,16,7,team,95,31);
      emit('skid',2,8,17,2,'#91a8b4',95,23);
      return;
    }
    emit('hull',-4,-5,11,6,team,126,119,t.tilt);
    emit('hull',6,-4,9,5,team,116,105,t.tilt);
    emit('turret',-1,-10,11,5,team,142,151,t.tilt);
    emit('barrel',7,-12,16,2,'#d1ddd8',180,152,-t.angle*Math.PI/180*t.facing);
    emit('track',-8,3,12,4,'#6f8790',145,96,t.tilt);
    emit('track',8,3,12,4,'#6f8790',145,89,t.tilt);
    for(let i=0;i<5;i++)emit('wheel',-8+i*4,3,5,5,'#9dafb4',180,104);
    for(let i=0;i<7;i++)emit('shard',(r()-.5)*17,-3-r()*7,2+r()*3,2+r()*2,
      i%3===0?'#c7c5a3':team,255,160,r()*Math.PI);
  }
  updateEffects(dt){
    for(const p of this.smoke){
      p.life-=dt;p.spin+=dt*2.6;
      p.vx+=(this.wind*.7+Math.sin(p.spin)*19-p.vx*.88)*dt;
      p.vy+=(-15-p.vy*.79)*dt;
      const x=p.x+p.vx*dt,y=p.y+p.vy*dt;
      if(!this.solid(x,y)){p.x=x;p.y=y;}else p.vx*=-.28;
    }
    this.smoke=this.smoke.filter(p=>p.life>0);
    for(const p of this.wake){
      p.life-=dt;p.x+=this.wind*dt*.6;p.y+=p.buoy*dt;
    }
    this.wake=this.wake.filter(p=>p.life>0);
    for(const p of this.wreck){
      const sole=clamp(p.h*.42,1.1,3);
      if(p.rest){
        if(p.gone||p.groundRev===this.terrainRev||p.age>10)continue;
        p.groundRev=this.terrainRev;
        if(this.solid(p.x,p.y+sole+.8))continue;
        p.rest=false;p.age=0;
      }
      const wet=this.water.at(p.x,p.y)>.45;
      p.age+=dt;p.vy=(p.vy+G*(wet?.36:1)*dt)*Math.exp(-(wet?4:.13)*dt);
      if(wet)p.vx*=Math.exp(-4*dt);
      const x=clamp(p.x+p.vx*dt,2,W-2),y=p.y+p.vy*dt;
      if(!this.solid(x,p.y))p.x=x;
      else p.vx*=-.36;
      if(x<=2||x>=W-2)p.vx*=-.42;
      if(!this.solid(p.x,y+sole))p.y=y;
      else if(p.vy>0){
        if(p.vy<27&&Math.abs(p.vx)<20){p.rest=true;p.groundRev=this.terrainRev;p.vx=p.vy=0;}
        else {p.vy*=-.35;p.vx*=.62;p.spin*=.69;}
      }else p.vy=0;
      p.angle+=p.spin*dt;
      if(p.y>H+18){p.gone=true;p.rest=true;}
      if(p.age>6&&!p.rest){
        const floor=this.surface(p.x,p.y);
        if(Number.isFinite(floor))p.y=floor-sole;
        else p.gone=true;
        p.rest=true;p.groundRev=this.terrainRev;
      }
    }
  }
  grit(x,y,vx,vy){
    const r=this.rand;
    this.dust.push({x,y,vx:vx+(r()-.5)*124,vy:vy-r()*86,life:.48+r()*1.04,size:r()<.7?2:4});
  }
  detach(){
    const seen=new Uint8Array(N*M),q=new Int32Array(N*M);
    const g=this.ground,braces=new Map();
    // These links only transmit structural support. They are not terrain,
    // so neither units nor liquid collide with the posts in the foreground.
    for(const [roof,post] of this.tunnelPosts){
      if(g[roof]!==TIMBER||!g[post.foot]){
        this.tunnelPosts.delete(roof);continue;
      }
      const list=braces.get(post.foot)??[];
      list.push(roof);braces.set(post.foot,list);
    }
    const fill=(start,tail=1)=>{
      let head=0;
      while(head<tail){
        const p=q[head++],x=p%N;
        const add=n=>{if(g[n]&&!seen[n]){seen[n]=1;q[tail++]=n;}};
        if(x>0)add(p-1);if(x<N-1)add(p+1);if(p>=N)add(p-N);if(p<(M-1)*N)add(p+N);
        const list=braces.get(p);
        if(list)for(const roof of list)add(roof);
      }
      return tail;
    };
    let tail=0;
    for(let x=0;x<N;x++){
      const b=(M-1)*N+x;
      if(g[b]){seen[b]=1;q[tail++]=b;}
    }
    fill(0,tail);
    for(let i=0;i<g.length;i++){
      if(!g[i]||seen[i])continue;
      seen[i]=1;q[0]=i;const len=fill(i);
      const cells=[];
      for(let k=0;k<len;k++){
        const p=q[k],x=p%N,y=Math.floor(p/N),mat=g[p];g[p]=0;cells.push([x*C,y*C,mat]);
        this.structureFires.delete(p);this.tunnelPosts.delete(p);
      }
      if(len>=4&&cells.some(c=>c[2]!==6)){
        const floor=new Map();
        for(const [x,y] of cells)floor.set(x,Math.max(y,floor.get(x)??-Infinity));
        this.chunks.push({cells,floor:[...floor],dy:0,vy:0});
      }else for(const [x,y,mat] of cells){this.grit(x+2,y+2,0,0);this.dust.at(-1).material=mat;}
      this.terrainRev++;
    }
  }
  step(dt,rainAt=()=>0){
    if(this.phase==='over')return;
    this.floatTime=(this.floatTime??0)+dt;
    this.updateEffects(dt);
    this.updateFires(dt,rainAt);
    this.updateTrees(dt,rainAt);
    this.updateRifle(dt);
    this.updateFlames(dt);
    this.updateChips(dt);
    this.moveBubbles(dt);
    if(this.splatter.length)this.tickSplatter(dt);
    for(const f of this.flashes)f.life-=dt;
    this.flashes=this.flashes.filter(f=>f.life>0);
    for(const d of this.dust){
      d.life-=dt;d.vy+=G*dt;
      d.x+=d.vx*dt;
      const y=d.y+d.vy*dt;
      if(d.vy>0&&this.solid(d.x,y)){d.vy*=-.39;d.vx*=.61;}
      else d.y=y;
    }
    this.dust=this.dust.filter(d=>d.life>0&&d.y<H);
    this.shots=this.shots.flatMap(s=>{
      const oldVy=s.vy, ox=s.x,oy=s.y;
      const rocket=s.type==='rocket'||s.type==='heliMissile',grenade=s.type==='grenade',air=s.type==='airburst'||s.type==='fireDrop';
      s.age+=dt;if(!air){s.vx+=this.wind*(rocket?1.8:5)*dt;s.vy+=G*(rocket?.48:1)*dt;}s.x+=s.vx*dt;s.y+=s.vy*dt;
      if(s.y>0&&this.wake.length<190){
        s.tail=(s.tail??0)+dt;
        if(s.tail>=.021){
          s.tail=0;const a=Math.atan2(s.vy,s.vx);
          this.wake.push({x:s.x-Math.cos(a)*8,y:s.y-Math.sin(a)*8,a,life:.38,buoy:-7});
        }
      }
      if(s.x < -40||s.x>W+40||s.y>H+30||s.age>9)return [];
      const slices=Math.max(1,Math.ceil(Math.hypot(s.x-ox,s.y-oy)/2));
      for(let i=1;i<=slices;i++){
        const x=ox+(s.x-ox)*i/slices,y=oy+(s.y-oy)*i/slices;
        const mat=this.material(x,y),wet=this.water.at(x,y)>.40;
        if(mat===6&&s.type!=='grenade'){
          this.shatterPane(x,y,s.vx);
          continue;
        }
        const directHit=mat||wet&&!grenade?null:this.hitUnit(x,y,s);
        if(s.type==='fireDrop'&&!wet&&!mat){
          const tree=this.treeAt(x,y);
          if(tree)this.lightTree(tree);
        }
        if(wet||mat||directHit){
          if(air){
            this.airImpacts.push({x,y,kind:s.type});
            if(s.type==='fireDrop'){
              if(!wet)this.ignite(x,y);
              else this.water.chipSplash(x,y,1);
            }else this.blast(x,y,'airburst');
            return [];
          }
          if(grenade){
            if(directHit?.kind==='infantry'){this.blast(x,y,'grenade',false,directHit);return [];}
            if(s.age>=2.5){this.blast(ox,oy,'grenade');return [];}
            s.x=ox;s.y=oy;
            if(wet){s.vx*=.62;s.vy*=.68;s.x=x;s.y=y+2;}
            else if(this.solid(x,oy)&&!this.solid(ox,y)){s.vx*=-.53;s.vy*=.79;}
            else {s.vy*=-.48;s.vx*=.79;if(Math.abs(s.vy)<12)s.vy=0;}
            return [s];
          }
          this.blast(x,y,s.type,false,directHit);return [];
        }
      }
      if(grenade&&s.age>=2.5){this.blast(s.x,s.y,'grenade');return [];}
      if(s.type==='split'&&!s.child&&oldVy<0&&s.vy>=0)
        return [-66,0,66].map((v,i)=>({...s,child:true,vx:s.vx+v,vy:8+i*8}));
      return [s];
    });
    if(this.charge){
      this.charge.left-=dt;
      if(this.charge.left<=1e-9){
        const {x,y}=this.charge;this.charge=null;
        this.endDrive();
        // Follow the same impact and settling path as the other arcade blasts.
        this.phase='shot';this.driveVx=0;this.quiet=0;
        this.blast(x,y,'dynamite');
      }
    }
    this.collapseTunnels();
    this.chunks=this.chunks.filter(p=>{
      p.vy+=G*dt;const next=p.dy+p.vy*dt;
      for(const [x,y] of p.floor){
        if(this.solid(x+2,y+3+next)){
          const offset=Math.floor(p.dy/C);
          for(const [cx,cy,mat] of p.cells){
            const row=cy/C+offset,col=cx/C;
            if(mat>1){
              if(mat!==6&&row>=0&&row<M){
                let dest=row;
                while(dest+1<M&&!this.ground[(dest+1)*N+col])dest++;
                while(dest>1&&this.ground[dest*N+col])dest--;
                this.ground[dest*N+col]=5;
              }
              if(this.dust.length<310&&this.rand()<.26){this.grit(cx,cy+p.dy,0,-32);this.dust.at(-1).material=mat;}
            }else{
              if(row>=0&&row<M)this.ground[row*N+col]=1;
              if(this.dust.length<310&&this.rand()<.14)this.grit(cx,cy+p.dy,0,-20);
            }
          }
          this.terrainRev++;return false;
        }
      }
      p.dy=next;
      for(const t of this.tanks){
        if(!t.hp||p.vy<(p.caveIn?38:95))continue;
        if(p.floor.some(([x,y])=>Math.abs(x+2-t.x)<10&&Math.abs(y+4+p.dy-(t.y-10))<3)){
          const hit=p.hit??=new Set();
          if(!hit.has(t.id)){this.hurt(t,23,t.x,t.y-20);t.vy+=50;hit.add(t.id);}
        }
      }
      return p.dy<H+32;
    });
    const waiting=this.phase==='aim',drivePhase=this.phase==='drive'||this.phase==='rollout';
    if(drivePhase)this.driveTank(this.activeUnit,dt);
    for(const h of this.tanks){
      if(h.hp&&h.blastDrift){
        if(this.phase!=='drive'||h!==this.activeUnit)this.fly(h,dt,true);
        if(h.landed||Math.abs(h.vx)+Math.abs(h.vy)<2){
          h.blastDrift=false;
          if(this.phase!=='drive'||h!==this.activeUnit)h.vx=h.vy=0;
        }
      }
      if(h.rope)this.swingRope(h,dt);
    }
    let shifting=false;
    for(const t of this.tanks){
      if(t.kind==='helicopter'){this.rotorWash(t,dt);continue;}
      if(t.hp<=0||t.carriedBy!=null)continue;
      if(t.kind==='infantry'&&(!t.hopping||t.vy>=0)){
        const line=this.unitWaterline(t);
        if(line!==null){
          const oldY=t.y;
          this.floatUnit(t,line,dt);
          t.dropVx=null;t.blastAir=false;t.blastAngle=0;
          // Give the acting infantry time to float clear, unless a ceiling
          // actually stops their ascent.
          if(t===this.activeUnit&&t.submerged&&t.y<oldY-.015)shifting=true;
          continue;
        }
      }
      t.swimming=false;
      if(waiting&&t.dropVx==null){
        // Weather and water still run, but aiming time cannot move a parked
        // tank or cost it health. Resume physics on a committed action.
        this.updateSubmersion(t,dt,false);
        continue;
      }
      const oldX=t.x,oldY=t.y;
      if(t.blastAir&&t.kind==='infantry')t.blastAngle=(t.blastAngle+t.blastSpin*dt)%(2*Math.PI);
      if(t.dropVx!=null){
        const tank=t.kind!=='infantry',span=tank?12:3;
        const next=clamp(t.x+t.dropVx*dt,span+1,W-span-1),front=next+Math.sign(t.dropVx)*span;
        if((tank?[-12,-4,4]:[-19,-12,-6,-2]).some(dy=>this.solid(front,t.y+dy)))t.dropVx=0;
        else {t.x=next;t.dropVx*=Math.exp(-(this.water.at(t.x,t.y+4)>.3?4:1.2)*dt);}
      }
      const inf=t.kind==='infantry',foot=t.foot??8;
      const driving=t===this.activeUnit&&drivePhase;
      // A wheel sample inside a wall is not ground support. Otherwise the
      // suspension can climb the wall before the front track has cut through.
      const floor=dx=>!inf&&driving&&crushable(this.material(t.x+dx,t.y))
        ?Infinity:this.surface(t.x+dx,t.y+(inf?0:4));
      const span=inf?3:12,cushion=1;
      const l=floor(-span),r=floor(span),mid=floor(0),land=Math.min(mid,l+cushion,r+cushion)-foot;
      const wet=this.water.at(t.x,t.y+4)>.3&&!(t.waterHop&&t.vy<0);
      t.vy+=G*(wet?.54:1.43)*dt;
      if(wet)t.vy*=Math.exp(-3.5*dt);
      let y=t.y+t.vy*dt;
      if(t.hopping&&t.vy<0&&[-(inf?3:9),0,inf?3:9].some(dx=>this.solid(t.x+dx,y-(inf?20:13)))){
        t.vy=0;y=t.y;
      }
      // Follow small dips under the tracks instead of entering free fall
      // on each cell edge. A real drop still breaks contact.
      const tracksDown=driving&&!t.air&&Number.isFinite(mid)&&land-t.y<=12;
      if(((!t.hopping||t.vy>=0)&&y>=land)||tracksDown){
        if(inf&&t.air&&!wet&&t.vy>=INFANTRY_FATAL_IMPACT){
          t.y=land;t.air=false;t.blastAir=false;t.blastAngle=0;
          this.hurt(t,t.hp,t.x,land,"fall");
          continue;
        }
        if(t.air&&t.vy>(t.waterHop?180:123))t.hp=Math.max(0,t.hp-Math.round((t.vy-105)*.19));
        t.air=false;t.hopping=false;t.waterHop=false;t.blastAir=false;t.blastAngle=0;t.vy=0;t.dropVx=null;t.y=tracksDown?Math.min(land,t.y+142*dt):land;
        if(Number.isFinite(l)&&Number.isFinite(r)){
          const lean=clamp(Math.atan2(r-l,span*2),-.61,.61);
          t.tilt+=(lean-t.tilt)*(1-Math.exp(-(driving?12:28)*dt));
          if(this.phase==='shot'&&Math.abs(r-l)>18){
            const dir=Math.sign(r-l),dx=dir*46*dt;
            const nextGrade=floor(span+dx)-floor(-span+dx);
            // Opposite lips of a narrow crater can swap which end supports
            // the hull over one tick. Brace at that contact instead of
            // stepping onto the opposite slope and sliding straight back.
            if(!(dir*nextGrade<0))t.x=clamp(t.x+dx,-16,W+16);
          }
        }else if((this.phase==='shot'||this.phase==='rollout')&&!Number.isFinite(mid)){
          const slip=Number.isFinite(l)?1:Number.isFinite(r)?-1:0;
          t.x=clamp(t.x+slip*42*dt,-16,W+16);
        }
      }else{t.y=y;t.air=true;}
      if(driving||t.rideY!==null){
        const old=t.rideY??t.y;
        const filtered=clamp(old+(t.y-old)*(1-Math.exp(-(t.air?24:14)*dt)),t.y-7,t.y+5);
        t.rideY=!driving&&Math.abs(filtered-t.y)<.1?null:filtered;
      }
      if(t.y>H+32)t.hp=0;
      else if(t.hp)this.updateSubmersion(t,dt,driving);
      if(Math.abs(t.y-oldY)+Math.abs(t.x-oldX)>.035)shifting=true;
    }
    for(const t of this.tanks)if(!t.hp)this.breakUnit(t);
    if(this.waterGroundRev!==this.terrainRev){this.water.terrainChanged();this.waterGroundRev=this.terrainRev;}
    this.water.update(dt);
    const knockout=this.squads?(!this.activeUnit.hp||this.hasLostTeam()):this.tanks.some(t=>!t.hp);
    if(this.phase==='drive'&&knockout)this.endDrive();
    else if(this.phase==='aim'&&knockout){this.phase='rollout';this.driveDir=this.driveVx=this.quiet=0;}

    if(this.phase==='shot'||this.phase==='rollout'){
      if(shifting||this.charge||this.shots.length||this.bullets.length||this.burstQueue.length||this.flames.length||this.chunks.length||this.wreck.some(p=>!p.rest)||this.tanks.some(t=>t.hp>0&&(t.blastDrift||t.air&&t.carriedBy==null&&t.kind!=='helicopter'))||(this.phase==='rollout'&&Math.abs(this.driveVx)>1))this.quiet=0;
      else this.quiet+=dt;
      if(this.quiet>.66){
        const unit=this.activeUnit;
        if(unit.hp>0&&unit.submerged){
          unit.hp=0;
          this.drownedUnit=unit;
          this.breakUnit(unit);
          this.quiet=0;
        }else this.advanceTurn();
      }
    }
  }
}
