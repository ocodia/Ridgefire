import {maxImpact,ROCK,CLAY,SAND,GRAVEL,TOPSOIL,TURF,SILT,natural,terrainTypes} from './terrain.mjs?v=61';
export {ROCK,CLAY,SAND,GRAVEL,TOPSOIL,TURF,SILT,natural};
import {Water} from './water.mjs?v=61';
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
const FLAME_REACH=132,FLAME_TIME=.27,SOIL_GRAVITY=325,SOIL_SPEED=146;
// Arcade HP per second at full heat; infantry can escape a brief exposure.
const FIRE_DAMAGE={tank:2.8,infantry:28,helicopter:7};
const crushable=mat=>mat===2||mat===3||mat===4||mat===6||mat===BUILD_MATERIAL;
const loose=mat=>mat===5||(natural(mat)&&mat!==ROCK);
const diggable=mat=>loose(mat)||mat===TIMBER||crushable(mat);
const structureFuel=mat=>mat===3||mat===BUILD_MATERIAL||mat===TIMBER;
const fireSteps=[[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[1,-1],[-1,1],[1,1]];
export const BUILD_MIN=24,BUILD_MAX=192,BUILD_MATERIAL=7,TIMBER=8;
export const SHELTER_LIMITS={width:[40,112],height:[36,64],offset:[-144,144]};
export const clamp=(v,a,b)=>Math.max(a,Math.min(v,b));
export const infantryLimp=t=>clamp(1-t.hp/40,0,1);
const tankPowerLoss=t=>clamp(1-t.hp/60,0,1);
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
export const WAKE_LIFETIME=1.15;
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
  airburst:{name:'Split strike',radius:27,damage:31},
  bunker:{name:'Bunker buster',radius:19,damage:58}
};
const ROTOR_WASH_REACH=60,INFANTRY_GRENADE_SPLASH=1.75;
const tankShells=new Set(['he','dig','split']);
const lethalHelicopterImpact=new Set(['he','dig','split','rocket']);
const inHelicopterHull=(t,x,y)=>Math.hypot((t.x-x)/19,(t.y-y-1)/9)<1;
const strikeOffsets={fire:[-38,0,38],split:[-88,-44,0,44,88],bunker:[0]};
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
// Fill the union of small swept cross-sections, not one long polygon:
// rising and falling boundary arcs can cross at different times.
function layStrata(ground,heights,profile,basins,pads,phase){
  for(let col=0;col<N;col++){
    const x=col*C,surface=heights[col];
    const wave=Math.sin(x/47+phase),ripple=Math.sin(x/13-phase);
    const top=surface/C;
    const padDistance=Math.min(...pads.map(p=>Math.max(p.lo-x,x-p.hi,0)));
    const first=top+(padDistance===0?1:0);
    if(profile==='Terraces'){
      // Beds cross the stepped slopes and continue under the lake.
      for(let row=first;row<M;row++){
        const y=row*C;
        const fold=12*Math.sin(x/62+y/56+phase)+4*ripple+8*Math.sin(x/170-y/30);
        const band=(y+fold+phase*18)%84;
        const width=12+7*Math.sin(x/82-y/42+phase);
        if(band<width||band>=25&&band<30&&wave>-.5)ground[row*N+col]=CLAY;
      }
    }else if(profile==='Highlands'){
      const slope=Math.abs(heights[Math.min(N-1,col+4)]-heights[Math.max(0,col-4)]);
      const ridge=clamp((344-surface)/96,0,1);
      const thickness=Math.round(16*ridge+3*wave+2*ripple);
      const cover=Math.round(Math.max(0,8-padDistance/4,6+2*wave-slope/3));
      if(thickness>=4)for(let j=cover;j<thickness&&top+j<M;j++)ground[(top+j)*N+col]=ROCK;
    }
    // Fine sediment collects in low hollows and below the beach shelves.
    if(profile==='Lowlands'&&surface>338+9*wave&&padDistance>0){
      const layers=Math.min(6,2+Math.floor((surface-328)/10));
      for(let row=top;row<Math.min(M,top+layers);row++)ground[row*N+col]=SILT;
    }
    // Taper the shoreline deposits into the banks and the deep lake bed.
    for(const bank of basins){
      const depth=surface-bank.level;
      const margin=bank.half+24+8*wave-Math.abs(x-bank.x);
      if(margin>0&&depth>18+6*wave){
        for(let row=first;row<Math.min(M,top+5);row++)ground[row*N+col]=SILT;
      }
      const thickness=Math.round(Math.min(6+2*wave+ripple,margin/3,(36-depth)/3));
      const sand=Math.round(3+2*ripple+wave-depth/16);
      for(let row=first;row<top+thickness&&row<M;row++)
        ground[row*N+col]=row-top<sand?SAND:GRAVEL;
    }
    // Only original, dry soil grows turf. Excavation and fill expose bare earth.
    if(ground[top*N+col]!==1||pads.some(p=>p.foundation&&x>=p.lo&&x<=p.hi))continue;
    if(basins.some(b=>Math.abs(x-b.x)<=b.half&&surface>=b.level))continue;
    ground[top*N+col]=TURF;
    const bottom=Math.min(M,top+(wave+ripple>.4?3:2));
    for(let row=top+1;row<bottom&&ground[row*N+col]===1;row++)
      ground[row*N+col]=TOPSOIL;
  }
}
// Keep the cave stream independent of terrain profiles, weather and unit starts.
function carveCaves(ground,heights,basins,pads,seed){
  const random=seeded(seed^0x7a2b135d);
  const occupied=[];
  for(const side of [0,1]){
    for(const chamber of [true,false]){
      if(random()>(chamber?.74:.6))continue;
      const radius=chamber?13+Math.floor(random()*9):4+Math.floor(random()*5);
      const height=chamber?9+Math.floor(random()*6):3+Math.floor(random()*4);
      for(let attempt=0;attempt<24;attempt++){
        const centre=Math.floor(N*(side*.5+.07+random()*.36));
        if(occupied.some(other=>Math.abs(centre-other.centre)<radius+other.radius+12))continue;
        if(basins.some(b=>Math.abs(centre*C-b.x)<b.half+radius*C+36))continue;
        const phase=random()*Math.PI*2;
        const slices=[];
        let roof=0;
        for(let dx=-radius;dx<=radius;dx++){
          const col=centre+dx,u=dx/radius;
          const arch=Math.sqrt(1-u*u);
          const ripple=Math.sin(phase+dx*.53)+.5*Math.sin(dx*1.3);
          const ceiling=Math.round(height*.75*(1-arch)+ripple);
          const floor=Math.round(height*(.75+.25*arch)+Math.sin(dx*.32-phase));
          const cover=pads.some(p=>col*C>=p.lo&&col*C<=p.hi)?13:7;
          roof=Math.max(roof,heights[col]/C+cover-ceiling);
          slices.push({col,ceiling,floor:Math.max(ceiling+1,floor)});
        }
        roof+=Math.floor(random()*8);
        if(slices.some(s=>roof+s.floor>M-5))continue;
        // Short stepped arches respect the same unsupported spans as player cuts.
        let run=0,last=-1,span=Infinity;
        const stable=slices.every(({col,ceiling})=>{
          if(ceiling!==last){run=0;span=Infinity;}
          last=ceiling;
          const mat=ground[(roof+ceiling-1)*N+col];
          if(!natural(mat)||mat===SILT)return false;
          span=Math.min(span,terrainTypes[mat].span);
          return ++run<=span;
        });
        if(!stable)continue;
        for(const {col,ceiling,floor} of slices){
          for(let row=roof+ceiling;row<roof+floor;row++)ground[row*N+col]=0;
        }
        occupied.push({centre,radius});
        break;
      }
    }
  }
}
export class Arena{
  constructor(seed, {water=true,squads=false,forest=true,starter=0,turnSeconds=DRIVE_SECONDS}={}){
    this.turnSeconds=normaliseTurnSeconds(turnSeconds);
    this.rand=seeded(seed); this.ground=new Uint8Array(N*M);

    this.charge=null;this.airCalls=[2,2];this.fires=[];this.craterEmbers=[];this.airImpacts=[];
    this.structureFires=new Map();this.structureFireClock=0;this.caveIns=new Set();this.tunnelPosts=new Map();this.shelterLadders=[];this.climbDir=0;this.climbStop=0;
    this.evaporatorStock=[8,8];this.evaporators=[];
    this.shovelHeld=false;this.soilSpray=[];this.fillHeld=false;this.fillClock=0;this.fillMode=false;
    this.engineSparks=[];this.enginePulses=[];
    this.engineRandom=seeded(seed^0x38b9adc);
    this.injuryRandom=seeded(seed^0x2c047de);
    this.chunks=[];this.dust=[];this.flashes=[];this.shots=[];this.smoke=[];this.wake=[];this.wreck=[];this.chips=[];this.splatter=[];
    this.water=new Water(N,M,C,this.ground);this.waterGroundRev=0;
    this.chipRandom=seeded(seed^0x5380c2);
    this.trackRandom=seeded(seed^0x3bc971);this.bubbles=[];
    this.fx=seeded(seed^0xacef1238);
    this.shotRandom=seeded(seed^0xe714592d);
    this.gustRandom=seeded(seed^0x8a174b3);
    this.gustTime=0;this.gustDuration=0;
    this.washRandom=seeded(seed^0xbe11c7);
    this.leafRandom=seeded(seed^0x2716f63);this.leaves=[];this.leafClock=0;this.treeWind=0;
    this.treeRandom=seeded(seed^0x1726e91);this.trees=[];this.treeBins=[];this.treeFires=new Set();
    this.treeClock=0;this.treeGroundRev=0;

    this.erosionClock=0;this.terrainRev=0;this.wind=this.initialWind();this.phase='aim';this.player=0;this.teamTurn=[0,0];this.ladderExitWalk=false;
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
  unitBenched(t){
    return this.squads&&t.kind==='infantry'&&t.dazedThrough!=null&&t.dazedThrough>=this.teamTurn[t.i];
  }
  canCommand(t){return t.hp>0&&t.carriedBy==null&&!this.unitBenched(t)&&!t.blastAir;}
  selectUnit(id){
    if(!this.squads||this.phase!=='aim')return false;
    const unit=this.tanks.find(t=>t.id===id&&t.i===this.player&&this.canCommand(t));
    if(!unit)return false;
    this.turnCursor[this.player]=unit.slot;
    return true;
  }
  advanceTurn(){
    this.drownedUnit=null;
    if(this.hasLostTeam()){this.phase='over';return;}
    if(this.squads){
      const find=(team,step=0)=>{
        const roster=this.team(team),from=this.turnCursor[team];
        for(let j=0;j<roster.length;j++){
          const slot=(from+step+j)%roster.length;
          if(this.canCommand(roster[slot])){this.turnCursor[team]=slot;return true;}
        }
        return false;
      };
      find(this.player,1);
      // If the entire surviving roster is benched, consume that turn and
      // carry on instead of leaving Start Turn stuck on an unavailable unit.
      for(let i=0;i<4;i++){
        this.player=1-this.player;this.teamTurn[this.player]++;
        if(find(this.player)){this.phase='aim';return;}
      }
      this.phase='aim';return;
    }
    this.player=1-this.player;this.phase='aim';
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
      return {x,team,base,y:base};
    });
    const pads=starts.flat().map(x=>({lo:x-15,hi:x+15,y:heights[x/C],feather:24}));
    for(const {x,base} of this.helipads)pads.push({lo:x-24,hi:x+24,y:base,foundation:true,feather:14});
    for(const lot of lots){
      lot.lo=snap(lot.x-lot.w/2);
      lot.floor=heights[lot.x/C];
      pads.push({lo:lot.lo-4,hi:lot.lo+lot.w+4,y:lot.floor,foundation:true,feather:18});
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
    layStrata(this.ground,heights,this.mapProfile,water?basins:[],pads,bandAngle);
    carveCaves(this.ground,heights,basins,pads,seed);
    // Broken shelves occur below every profile. Unfilled gaps between rock
    // fragments retain their original soil and act as permeable seams.
    for(let col=0;col<N;col++){
      const x=col*C;
      const extent=Math.sin(x/63+bandAngle)+.65*Math.sin(x/119-bandAngle);
      if(extent<-.08)continue;
      const cover=36+8*Math.sin(x/41+bandAngle);
      for(let row=Math.ceil((heights[col]+cover)/C);row<M-3;row++){
        const i=row*N+col,mat=this.ground[i];
        if(mat!==1&&mat!==CLAY)continue;
        const y=row*C;
        const shelf=(y+18*Math.sin(x/82+bandAngle)+8*Math.sin(x/24))%92;
        const joint=Math.sin(x*.21+y*.26+Math.sin(y/12+x/33));
        if(shelf<Math.min(23,11+extent*8)&&joint>-.66)this.ground[i]=ROCK;
      }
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
    for(const {x,y,team} of this.helipads){
      rect(x-24,y,48,C,HELIPAD);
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
            return !natural(this.material(x+dx,floor))||Math.abs(floor-y)>13;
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
  leafOffset(cell){
    if(cell.wood||Math.abs(this.treeWind)<.1)return 0;
    const {x,top}=cell.tree,time=this.floatTime??0,wind=this.treeWind;
    return Math.round(wind*(.54+Math.sin(time*4+x*.037)*.29+Math.sin(time*7+cell.y*.27)*.2)*
      (1-(cell.y-top)/48));
  }
  updateLeafDebris(dt){
    this.treeWind+=(this.wind-this.treeWind)*Math.min(1,dt*4);
    const wind=this.treeWind,strength=Math.max(0,Math.abs(wind)-2.5);
    this.leafClock+=dt*strength;
    if(this.leafClock>=.55){
      this.leafClock-=.55;
      const r=this.leafRandom;
      for(const tree of this.trees){
        if(tree.down||this.leaves.length>=144||r()>.29)continue;
        const cell=tree.cells[1+Math.floor(r()*(tree.cells.length-1))];
        if(!cell.hp||cell.burn)continue;
        this.leaves.push({x:cell.x+cell.w/2+this.leafOffset(cell),y:cell.y+cell.h/2,
          angle:r()*6,spin:2+r()*5,life:1.5+r()*2,tone:cell.tone,fallen:false});
      }
    }
    this.leaves=this.leaves.filter(leaf=>{
      leaf.life-=dt;
      if(leaf.life<=0)return false;
      if(leaf.fallen)return true;
      leaf.angle+=leaf.spin*dt;
      const x=leaf.x+(wind*5+Math.sin(leaf.angle)*10)*dt;
      const y=leaf.y+(21+6*Math.cos(leaf.angle))*dt;
      if(x<0||x>=W||y>=H)return false;
      if(this.solid(x,y)||this.water.at(x,y)>.32){
        leaf.fallen=true;leaf.life=Math.min(leaf.life,.8);
      }else{leaf.x=x;leaf.y=y;}
      return true;
    });
  }
  updateTrees(dt,rainAt){
    this.updateLeafDebris(dt);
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
    else if(t.kind==='infantry'&&t.hp<hp){
      this.infantryHitSplash(t,x,y,hp-t.hp,effect);
      t.bleedClock=-.15;
      if(effect==='rifle'){
        const side=Math.sign(t.x-x)||-t.facing;
        t.rifleLean=side*.24;
        t.riflePush=clamp((t.riflePush??0)+side*19,-31,31);
      }
    }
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
  initialWind(){
    return Math.round((this.rand()-.5)*14)||1;
  }
  updateWind(dt){
    this.gustTime+=dt;
    if(this.gustTime>=this.gustDuration){
      this.gustFrom=this.wind;
      const gust=this.gustRandom;
      this.gustTo=(gust()-.5)*14;
      this.gustDuration=1.1+gust()*3;
      this.gustTime=0;
    }
    const progress=this.gustTime/this.gustDuration;
    this.wind=this.gustFrom+(this.gustTo-this.gustFrom)*progress**2*(3-2*progress);
  }
  get firingWind(){return Math.round(this.wind*16)/16;}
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
    const angle=t.angle*Math.PI/180+spread,dir=t.facing,speed=790;
    return {x:t.x,y:t.y-8,vx:Math.cos(angle)*dir*speed,
      vy:-Math.sin(angle)*speed,owner:t.id,age:0,delay:i*.049};
  }
  traceRifleStep(b,dt){
    this.advanceShotVelocity(b,dt,true);
    const dx=b.vx*dt,dy=b.vy*dt,slices=Math.ceil(Math.hypot(dx,dy)/1.5);
    for(let i=1;i<=slices;i++){
      const x=b.x+dx*i/slices,y=b.y+dy*i/slices;
      if(x<0||x>=W||y<0||y>=H)return {x,y};
      const mat=this.material(x,y);
      if(mat)return {x,y,mat};
      const evaporator=this.evaporatorAt(x,y);
      if(evaporator)return {x,y,evaporator};
      const tree=this.treeAt(x,y);
      if(tree)return {x,y,tree};
      if(this.water.at(x,y)>.40)return {x,y,wet:true};
      const victim=this.hitUnit(x,y,b);
      if(victim)return {x,y,victim};
    }
    b.x+=dx;b.y+=dy;
    return null;
  }
  rifleGuide(t,spread=0){
    const round=this.rifleRound(t,spread),points=[{x:round.x,y:round.y}];
    // Preview the centre shot, not the full spread or subsequent erosion.
    for(let i=0;i<42;i++){
      const hit=this.traceRifleStep(round,1/120);
      const {x,y}=hit??round;points.push({x,y});
      if(hit)break;
    }
    return points;
  }
  withShotSpread(shot,t,bias){
    const kind=t.shell;
    const angle=t.angle*Math.PI/180,bomb=kind==='heliBomb';
    const lateralX=bomb?1:Math.sin(angle)*t.facing,lateralY=bomb?0:Math.cos(angle);
    const spread={rifle:.112,he:.108,split:.108,dig:.108,grenade:.15,rocket:.12,heliMissile:.12,heliBomb:.40}[kind]??.108;
    const dispersion=bias*.4;
    const kick=spread*dispersion*Math.hypot(shot.vx,shot.vy);
    shot.wind=this.firingWind;
    shot.vx+=lateralX*kick;shot.vy+=lateralY*kick;
    shot.swayX=lateralX*dispersion*(kind==='rifle'?58:36);
    shot.swayY=lateralY*dispersion*(kind==='rifle'?58:36);
    return shot;
  }
  advanceShotVelocity(shot,dt,rifle=false){
    const light=shot.type==='rocket'||shot.type==='heliMissile';
    const gust=.65+.35*Math.cos(shot.age*13);
    const windDrift=(shot.wind??this.firingWind)*(rifle?3.3:light?.525:.9);
    shot.vx+=(windDrift+(shot.swayX??0)*gust)*dt;
    shot.vy+=(rifle?110:G*(light?.48:1))*dt;
    shot.vy+=(shot.swayY??0)*gust*dt;
  }
  bounceGrenade(s,ox,oy,x,y,mat,wet){
    s.x=ox;s.y=oy;
    const bounce=terrainTypes[mat]?.rebound??1;
    if(wet){s.vx*=.62;s.vy*=.68;s.x=x;s.y=y+2;}
    else if(this.solid(x,oy)&&!this.solid(ox,y)){s.vx*=-.53*bounce;s.vy*=.79;}
    else {s.vy*=-.48*bounce;s.vx*=.79;if(Math.abs(s.vy)<12)s.vy=0;}
  }
  splitRound(s,offset){
    return {...s,child:true,vx:s.vx+offset,vy:16+offset/66*8};
  }
  aimTrace(t,bias=0,wind=this.firingWind,splitOffset=0,keepPath=true){
    const rifle=t.shell==='rifle',grenade=t.shell==='grenade',dt=1/120;
    const s=this.withShotSpread(rifle?this.rifleRound(t):this.launch(t),t,bias);
    s.wind=wind;
    const path=[],bounces=[];
    const point=()=>({x:s.x,y:s.y});
    if(keepPath)path.push(point());
    const finish=impact=>{
      if(keepPath&&impact)path.push(impact);
      return {path,bounces,impact};
    };
    const steps=rifle?84:grenade?300:1080;
    for(let step=1;step<=steps;step++){
      const ox=s.x,oy=s.y,oldVy=s.vy;
      s.age+=dt;
      if(rifle){
        const hit=this.traceRifleStep(s,dt);
        if(hit)return finish(hit.x>=0&&hit.x<W&&hit.y>=0&&hit.y<H?{x:hit.x,y:hit.y}:null);
      }else{
        this.advanceShotVelocity(s,dt);
        s.x+=s.vx*dt;s.y+=s.vy*dt;
        if(s.x< -40||s.x>W+40||s.y>H+30)return finish(null);
        const slices=Math.max(1,Math.ceil(Math.hypot(s.x-ox,s.y-oy)/2));
        for(let k=1;k<=slices;k++){
          const x=ox+(s.x-ox)*k/slices,y=oy+(s.y-oy)*k/slices;
          const mat=this.material(x,y),wet=this.water.at(x,y)>.40;
          if(mat===6&&!grenade)continue;
          const unit=!mat&&(!wet||grenade)?this.hitUnit(x,y,s):null;
          const device=!mat&&!grenade&&this.evaporatorAt(x,y);
          if(!mat&&!wet&&!unit&&!device)continue;
          if(!grenade||unit?.kind==='infantry')return finish({x,y});
          if(step===steps)return finish({x:ox,y:oy});
          if(keepPath&&Math.abs(s.vy)>36){
            bounces.push({x,y});
            path.push({x:ox,y:oy});
          }
          this.bounceGrenade(s,ox,oy,x,y,mat,wet);
          break;
        }
        if(t.shell==='split'&&!s.child&&oldVy<0&&s.vy>=0)Object.assign(s,this.splitRound(s,splitOffset));
      }
      if(keepPath&&step%3===0)path.push(point());
    }
    return finish(grenade?point():null);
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
      const e=this.evaporatorAt(f.x,f.y);if(e)this.destroyEvaporator(e);
      if(f.tree)this.lightTree(f.tree);
      if(structureFuel(f.mat))this.lightStructure(this.fireCell(Math.floor(f.x/C),Math.floor(f.y/C)));
      else if(natural(f.mat)||f.mat===5)this.ignite(f.x,f.y,false);
      this.plume(f.x,f.y,2,8,true);
    }
    this.flames.length=live;
  }
  infantryStunned(t=this.activeUnit){
    return t.kind==='infantry'&&(t.blastAir||(this.squads?this.unitBenched(t):t.dazed>0));
  }
  infantryProne(t){
    return t.kind==='infantry'&&!!t.hp&&!t.blastAir&&(!t.air||t.swimming)&&
      (t.dazed>0||this.unitBenched(t));
  }
  settleBlast(t){
    if(t.hp&&t.blastAir&&t.kind==='infantry'){
      t.dazed=Math.max(t.dazed??0,t.blastDaze??0);
      if(this.squads)t.dazedThrough=Math.max(t.dazedThrough??-1,this.teamTurn[t.i]+1);
    }
    t.blastAir=false;t.blastAngle=t.blastDaze=0;
  }
  infantryMode(){
    if(this.activeUnit.kind!=='infantry')return null;
    return this.buildMode?'build':this.digMode?'excavate':this.fillMode?'fill':'fire';
  }
  setInfantryMode(mode){
    const t=this.activeUnit;
    if(this.phase!=='drive'||t.kind!=='infantry'||!t.hp||this.charge||this.infantryStunned(t)||
      !['fire','excavate','build','fill'].includes(mode))return false;
    this.strikeMode=false;
    this.setShovel(false);this.digMode=mode==='excavate';this.buildMode=mode==='build';this.fillMode=mode==='fill';
    this.resetLadderExcavation();this.setFill(false);this.setSwimDown(false);
    this.driveDir=this.driveVx=0;this.climbDir=this.climbStop=0;
    return true;
  }
  canPlant(){
    const t=this.activeUnit;
    return this.phase==='drive'&&t.kind==='infantry'&&this.infantryMode()==='fire'&&t.hp>0&&t.ammo.dynamite>0&&!this.infantryStunned(t)&&!t.air&&!t.swimming&&!this.charge&&!this.strikeMode&&!this.buildMode;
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
      t.ammo[t.shell]--;this.shots.push(this.withShotSpread(this.launch(t),t,2*this.shotRandom()-1));
      this.endDrive();this.phase='shot';return true;
    }
    if(t.kind==='infantry'&&this.infantryMode()!=='fire')return false;
    if(t.shell==='dynamite')return this.plant();
    if(this.charge||this.infantryStunned(t))return false;
    if(this.strikeMode||this.buildMode||this.phase!==(this.squads?'drive':'aim')||!t.hp||!this.rounds(t).includes(t.shell))return false;
    if(t.shell in t.ammo&&!t.ammo[t.shell])return false;
    if(t.shell in t.ammo)t.ammo[t.shell]--;
    if(t.shell==='flame'){
      this.flameScorched.clear();
      this.flames=[0,-.07,.07,-.15,.15,-.21,.21].flatMap((spread,i)=>
        [0,1,2].map(j=>({...this.flamePath(t,spread,FLAME_REACH-i*5),age:0,delay:j*.085+i*.009})));
    }else if(t.shell==='rifle'){
      const drift=(2*this.shotRandom()-1)*.35;
      this.burstQueue=Array.from({length:10},(_,i)=>
        this.withShotSpread(this.rifleRound(t,0,i),t,drift+(2*this.shotRandom()-1)*.65));
      this.updateRifle(0);
    }else this.shots.push(this.withShotSpread(this.launch(t),t,2*this.shotRandom()-1));
    t.digging=false;this.tunnel=null;this.digMode=false;this.digDown=false;this.digUp=false;
    this.driveDir=this.driveVx=0;this.phase='shot';this.quiet=0;return true;
  }
  toggleStrike(){
    if(this.charge||this.infantryStunned()||!this.squads||this.phase!=='drive'||!this.activeUnit.hp||this.activeUnit.kind==='helicopter'||this.airCalls[this.player]<1)return false;
    this.strikeMode=!this.strikeMode;
    if(this.strikeMode){
      this.buildMode=this.digMode=this.digDown=this.digUp=this.fillMode=false;this.setFill(false);
      this.activeUnit.digging=false;this.tunnel=null;this.driveDir=this.driveVx=0;
    }
    return true;
  }
  callStrike(kind,target){
    if(this.infantryStunned()||!this.strikeMode||!this.squads||this.phase!=='drive'||!this.activeUnit.hp||this.airCalls[this.player]<1)return false;
    const columns=strikeColumns(kind,target);
    if(!columns.length)return false;
    this.airCalls[this.player]--;this.strikeMode=false;
    for(const [i,x] of columns.entries()){
      // Choreographed arcade drops: each marked column gets one independent
      // impact. Terrain, water or a unit can intercept it.
      this.shots.push({x,y:-22-i*25,vx:0,vy:475,type:kind==='bunker'?'bunker':kind==='split'?'airburst':'fireDrop',age:0,owner:-1});
    }
    this.airImpacts.length=0;
    this.driveDir=this.driveVx=0;this.phase='shot';this.quiet=0;return true;
  }
  *fireEffects(){
    yield* this.fires;
    for(const f of this.craterEmbers){
      const fuel=.52*clamp((f.life-f.max+1.6)/1.6,0,1);
      if(fuel>.08)yield {...f,fuel};
    }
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
      if(f.wear<(mat===TIMBER?1.3:1.75))continue;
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
      const {x,y,mat,wet,victim,tree,evaporator}=hit;
      if(mat===6){this.shatterPane(x,y,b.vx);broke=true;}
      else if(mat){if(this.chipSurface(x,y,mat,b.vx))broke=true;}
      else if(evaporator)this.destroyEvaporator(evaporator);
      else if(tree)this.damageTree(tree,1,Math.sign(b.vx));
      else if(wet)this.water.chipSplash(x,y,Math.sign(b.vx));
      else if(victim)this.hurt(victim,types.rifle.damage+(victim.kind==='infantry'?1:0),x-Math.sign(b.vx)*9,y,"rifle");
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
    const resistance=terrainTypes[mat]?.chips??(mat===2?3:mat===5?1:2);
    if(hits<resistance){
      this.surfaceWear.set(k,{hits,mat});return false;
    }
    this.surfaceWear.delete(k);
    if(mat===TIMBER)this.caveIns.add(k);
    this.ground[k]=0;this.terrainRev++;return true;
  }
  startDrive(){
    if(this.phase!=='aim'||!this.canCommand(this.activeUnit))return false;
    this.strikeMode=false;this.buildMode=false;this.fillMode=false;this.buildAngle=0;this.buildLength=96;
    this.buildShape='beam';this.shelterWidth=72;this.shelterHeight=40;this.shelterOffset=this.activeUnit.facing*56;
    this.setShovel(false);this.activeUnit.digging=false;this.digMode=false;this.digDown=false;this.digUp=false;this.digGrade=null;this.trenchClock=0;this.tunnel=null;this.tunnelDir=0;
    this.swimDown=false;this.setFill(false);this.climbDir=this.climbStop=0;this.ladderExitWalk=false;this.phase='drive'; this.driveTime=this.turnSeconds;this.driveBudget=this.turnSeconds;this.flightY=0; this.driveDir=0; this.driveVx=0; this.quiet=0; this.trackBite=0; this.trackDust=0; this.crushClock=0; this.crushColumn=-1;
    return true;
  }
  steerFlight(pitch){
    this.flightY=this.phase==='drive'&&this.activeUnit.kind==='helicopter'?Math.sign(pitch):0;
  }
  padReady(pad){
    return [-8,0,8].every(dx=>this.material(pad.x+dx,pad.y)===HELIPAD);
  }
  ropeHook(t){return t.kind==='tank'?8:11;}
  ropeTarget(h=this.activeUnit){
    if(h.kind!=='helicopter'||!h.hp||h.landed||h.rope)return null;
    let target=null,best=Infinity;
    for(const t of this.team(h.i)){
      if(t.kind==='helicopter'||!t.hp||t.carriedBy!=null)continue;
      const dx=t.x-h.x,dy=t.y-this.ropeHook(t)-(h.y+7),d=Math.hypot(dx,dy);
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
    const dx=t.x-h.x,dy=t.y-this.ropeHook(t)-(h.y+7);
    h.rope={unit:t.id,angle:Math.atan2(dx,dy),spin:0,length:Math.hypot(dx,dy),lastVx:h.vx,lastVy:h.vy,vx:0,vy:0};
    t.carriedBy=h.id;t.ladder=null;t.air=true;t.hopping=t.waterHop=t.swimming=t.submerged=t.digging=false;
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
    const length=Math.max(20,rope.length),hook=this.ropeHook(t),heavy=t.kind==='tank';
    rope.spin+=(-(G-ay)*Math.sin(rope.angle)/length-ax*Math.cos(rope.angle)/length-(heavy?2.5:1.7)*rope.spin)*dt;
    rope.angle=clamp(rope.angle+rope.spin*dt,-1.04,1.04);
    if(Math.abs(rope.angle)===1.04)rope.spin*=.55;
    rope.lastVx=h.vx;rope.lastVy=h.vy;
    rope.length+=(ROPE_REACH-rope.length)*(1-Math.exp(-2*dt));
    const dx=Math.sin(rope.angle),dy=Math.cos(rope.angle);
    let x=h.x,y=h.y+7;
    // Reel in against terrain instead of passing the rope through walls or roofs.
    for(let d=2;d<=rope.length;d+=2){
      const px=h.x+dx*d,py=h.y+7+dy*d;
      if(px<4||px>W-4||[-3,0,3].some(s=>this.solid(px+s,py-6)||(!heavy&&this.solid(px+s,py+12))))break;
      x=px;y=py;
    }
    if(heavy){
      // Check the slung hull, not just the rope. Reel in near roofs or
      // steep banks, or leave the tank safely behind if it cannot follow.
      const clear=(x,y)=>[-14,-7,0,7,14].every(dx=>[-10,-4,2,7].every(off=>!this.solid(x+dx,y+off)));
      let d=Math.hypot(x-h.x,y-h.y-7);
      while(d>2&&!clear(x,y+hook)){d-=2;x=h.x+dx*d;y=h.y+7+dy*d;}
      if(d<=2){this.releaseRope(h);return;}
    }
    y+=hook;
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
    const heavy=t.rope&&this.tanks[t.rope.unit]?.kind==='tank';
    const target=powered?dir*(heavy?83:120):0;
    t.vx+=clamp(target-t.vx,-175*dt,175*dt);
    if(dir&&Math.abs(t.vx)>8)t.facing=Math.sign(t.vx);
    // Gravity always acts; powered lift damps towards the chosen climb rate.
    const targetV=throttle<0?(heavy?-53:-76):throttle>0?66:0;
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
    if(this.phase==='drive'){
      if(Math.sign(dir)!==this.driveDir)this.ladderExitWalk=false;
      this.driveDir=Math.sign(dir);
    }
  }
  toggleDig(){
    if(this.infantryStunned()||this.phase!=='drive'||this.activeUnit.kind!=='infantry'||!this.activeUnit.hp)return false;
    return this.setInfantryMode(this.digMode?'fire':'excavate');
  }
  canShovel(t=this.activeUnit){
    return this.phase==='drive'&&this.digMode&&!this.strikeMode&&t.kind==='infantry'&&!!t.hp&&
      t.carriedBy==null&&!this.infantryStunned(t);
  }
  setShovel(held){
    this.shovelHeld=!!held&&this.canShovel();
    if(!this.shovelHeld){
      this.tunnel=null;this.tunnelDir=0;this.diagClock=this.trenchClock=0;this.diagHeading='';
      this.digGrade=null;this.activeUnit.digging=false;
    }
  }
  setDigPitch(pitch){
    const digging=this.phase==='drive'&&this.digMode&&this.activeUnit.kind==='infantry';
    this.digDown=digging&&pitch>0;this.digUp=digging&&pitch<0;
  }
  setSwimDown(held){
    this.swimDown=!!held&&this.phase==='drive'&&this.activeUnit.kind==='infantry'&&!this.strikeMode&&!this.buildMode;
  }
  setDigDown(held){this.setDigPitch(held?1:0);}
  addShelterLadder({x,top,bottom,roofMat=3}){
    x=Math.floor(x/C)*C+2;
    this.shelterLadders.push({x,top,bottom,roofMat});
  }
  shaftLadderPlan(t=this.activeUnit,dir=0){
    if(this.phase!=='drive'||t.kind!=='infantry'||!t.hp||t.carriedBy!=null||
       this.infantryStunned(t)||!this.buildMode||this.strikeMode||t.swimming||(t.air&&!t.ladder)||this.driveTime<1)
      return null;
    const x=t.ladder?.shaft?t.ladder.x:Math.floor(t.x/C)*C+2,feet=t.y+t.foot;
    if(dir)return this.directionalLadder(t,x,feet,dir);
    const open=y=>[-3,0,3].every(dx=>!this.solid(x+dx,y));
    const middle=Math.floor((feet-3)/C)*C+2;
    if(!open(middle))return null;
    let roof=middle,bottom=middle;
    while(roof>C+2&&roof>feet-164&&open(roof-C))roof-=C;
    while(bottom<H-C-2&&bottom<feet+120&&open(bottom+C))bottom+=C;
    bottom+=2;
    const maxReach=roof+(roof<=C+2||roof<=feet-160?0:20);
    const anchors=[];
    for(const side of [-1,1]){
      for(let row=bottom-6;row>=maxReach&&row>0;row-=C){
        for(let d=7;d<=23;d+=4)if(this.solid(x+d*side,row)){
          anchors.push([x+d*side,row]);break;
        }
      }
    }
    if(!anchors.length)return null;
    // Use the shaft rim, not the crest of a separate berm set back from it.
    const nearest=Math.min(...anchors.map(([px])=>Math.abs(px-x)));
    const rim=anchors.filter(([px])=>Math.abs(px-x)<=nearest+4);
    const top=Math.max(maxReach-2,Math.min(...rim.map(([,y])=>y))-2);
    if(bottom-top<24)return null;
    const similar=this.shelterLadders.filter(l=>l.shaft&&l.x===x&&l.bottom>=top-5&&l.top<=bottom+5);
    if(similar.some(l=>l.top<=top&&l.bottom>=bottom))return null;
    return {x,top,bottom,anchors,shaft:true,similar};
  }
  directionalLadder(t,x,feet,dir){
    if(x<10||x>W-10)return null;
    const existing=this.shelterLadders.find(l=>l.shaft&&l.x===x&&
      feet>=l.top-2&&feet<=l.bottom+2&&this.ladderIntact(l));
    const end=existing?(dir<0?existing.top:existing.bottom):Math.round(feet/C)*C;
    if(Math.abs(feet-end)>10)return null;
    const anchors=existing?[]:[-7,0,7].filter(dx=>(dir<0||dx)&&this.solid(x+dx,end+1))
      .map(dx=>[x+dx,end+1]);
    if(!existing&&!anchors.length)return null;
    const cells=[];
    let limit=end;
    ladder: for(let step=0;step<40;step+=C){
      const y=dir<0?end-step-C:end+step;
      if(y<24||y>=H-2*C)break;
      const row=[];
      for(const dx of [-C,0,C]){
        const px=x+dx,i=y/C*N+Math.floor(px/C),mat=this.ground[i];
        if(dir<0){
          if(mat||this.solid(px,y-20))break ladder;
        }else if((mat&&(!natural(mat)||mat===ROCK))||this.soilOccupied(px,y+2))break ladder;
        if(mat)row.push(i);
      }
      cells.push(...row);limit+=dir*C;
    }
    if(Math.abs(limit-end)<16)return null;
    return {x,top:Math.min(end,limit),bottom:Math.max(end,limit),anchors,shaft:true,similar:existing?[existing]:[],cells};
  }
  placeShaftLadder(dir=0){
    const t=this.activeUnit,plan=this.shaftLadderPlan(t,dir);
    if(!plan)return false;
    const {similar,cells=[],...l}=plan;
    for(const i of cells)this.removeDugTile(i);
    for(const prev of similar){
      l.top=Math.min(l.top,prev.top);l.bottom=Math.max(l.bottom,prev.bottom);
      l.anchors.push(...prev.anchors);
      if(this.activeUnit.ladder===prev)this.activeUnit.ladder=l;
    }
    this.shelterLadders=this.shelterLadders.filter(prev=>!similar.includes(prev));
    this.shelterLadders.push(l);
    if(cells.length){
      t.x=l.x;t.ladder=l;t.vy=0;t.air=false;
      this.detach();
    }
    this.resetLadderExcavation();
    this.terrainRev++;this.driveTime-=1;
    return true;
  }
  ladderIntact(l){
    if(l.shaft)return l.anchors.some(([x,y])=>this.solid(x,y));
    return [-3,0,3].some(dx=>this.material(l.x+dx,l.top+1)===l.roofMat);
  }
  ladderAt(t=this.activeUnit,dir=0){
    if(!t.hp||t.kind!=='infantry'||t.carriedBy!=null||this.infantryStunned(t))return null;
    if(t.ladder&&this.ladderIntact(t.ladder)&&(!dir||(dir<0? t.y+t.foot>t.ladder.top+.05 : t.y+t.foot<t.ladder.bottom-.05)))return t.ladder;
    const feet=t.y+t.foot;
    let best=null,bestDist=Infinity;
    for(const l of this.shelterLadders){
      const d=Math.abs(t.x-l.x);
      if(d>(l.shaft?24:17)||!this.ladderIntact(l))continue;
      const reach=l.shaft?10:8,fromBottom=Math.abs(feet-l.bottom)<=reach,fromTop=Math.abs(feet-l.top)<=reach;
      const middle=feet>l.top+4&&feet<l.bottom-4;
      if(!(dir<=0&&fromBottom||dir>=0&&fromTop||middle&&d<=(l.shaft?13:11)))continue;
      if(dir!==0&&middle&&(dir<0&&feet<=l.top||dir>0&&feet>=l.bottom))continue;
      if(d>3){
        const sign=Math.sign(l.x-t.x);
        let blocked=false;
        for(let x=t.x;Math.abs(x-l.x)>3;x+=sign*3){
          for(const offset of [4,10,17]){
            const y=feet-offset;
            if(!l.shaft&&y>=l.top&&y<l.top+2*C&&this.material(x,y)===l.roofMat)continue;
            if(this.solid(x,y)){blocked=true;break;}
          }
          if(blocked)break;
        }
        if(blocked)continue;
      }
      if(d<bestDist){best=l;bestDist=d;}
    }
    return best;
  }
  steerClimb(dir){
    const next=this.phase==='drive'?Math.sign(dir):0;
    if(next!==this.climbDir)this.climbStop=0;
    this.climbDir=next;
  }
  resetLadderExcavation(){
    this.digDown=this.digUp=false;
    this.diagClock=this.trenchClock=0;this.diagHeading='';
    this.digGrade=null;this.tunnel=null;this.tunnelDir=0;
    this.activeUnit.digging=false;
  }
  stepOffLadder(t,l,side){
    const feet=t.y+t.foot;
    // Try the current height first, then the floor just above or below.
    // Never allow a sideways exit through stone or through the timber hatch.
    const clear=(x,y)=>[-3,0,3].every(dx=>{
      for(let dy=1;dy<=21;dy+=2)if(this.solid(x+dx,y-dy))return false;
      return true;
    });
    const landings=[l.top,l.bottom].sort((a,b)=>Math.abs(a-feet)-Math.abs(b-feet));
    const atShaftLip=l.shaft&&Math.abs(feet-l.top)<=8;
    for(const landing of (atShaftLip?[l.top]:[feet,...landings]))for(const offset of atShaftLip?[7,11,15,19,23,27]:[7]){
      const x=t.x+side*offset;
      const y=atShaftLip?this.surface(x,Math.max(0,l.top-13)):landing;
      if(Math.abs(y-feet)>(atShaftLip?22:28)||!clear(x,y)||!clear((x+t.x)/2,atShaftLip?Math.min(y,feet):y))continue;
      if((y!==feet||atShaftLip)&&!this.solid(x,y+1))continue;
      t.ladder=null;t.x=x;t.y=y-t.foot;t.air=!this.solid(x,y+1);
      t.vy=0;t.facing=side;t.rideY=null;t.roll=(t.roll??0)+side*7;
      this.climbStop=this.climbDir;this.resetLadderExcavation();this.ladderExitWalk=true;
      return true;
    }
    return false;
  }
  climbShelter(t,dt){
    const enabled=this.phase==='drive'&&!this.strikeMode&&!(this.shovelHeld&&this.driveDir&&!t.ladder&&!this.climbDir);
    // Horizontal movement takes priority at landings; a held climb key
    // does not immediately pull a walking unit back onto the rungs.
    if(enabled&&this.driveDir){
      if(t.ladder&&this.ladderIntact(t.ladder)){
        if(this.stepOffLadder(t,t.ladder,this.driveDir))return true;
      }else if(!t.ladder&&!this.climbDir)return false;
    }
    const dir=enabled&&this.climbDir!==this.climbStop?this.climbDir:0,l=(dir?this.ladderAt(t,dir):null)??t.ladder;
    if(!l)return false;
    if(!this.ladderIntact(l)){t.ladder=null;t.air=true;return false;}
    if(!dir)return !!t.ladder;
    const feet=clamp(t.y+t.foot+dir*92*dt,l.top,l.bottom);
    const x=l.x;
    // A marked hatch opens for infantry only; roof tiles still hold water,
    // support additional storeys and stop ordinary terrain collisions.
    for(const dx of [-3,0,3])
      for(let y=feet-21;y<feet-.001;y+=2){
        if(!l.shaft&&y>=l.top&&y<l.top+2*C&&[3,HELIPAD].includes(this.material(x+dx,y)))continue;
        if(this.solid(x+dx,y))return !!t.ladder;
      }
    this.resetLadderExcavation();
    t.x=x;t.y=feet-t.foot;t.vy=0;t.dropVx=null;t.air=t.hopping=t.waterHop=t.swimming=false;
    this.driveVx=0;t.rideY=null;
    const landed=feet===l.top||feet===l.bottom;
    t.ladder=landed&&(!l.shaft||feet===l.bottom&&this.solid(x,feet+1))?null:l;
    return true;
  }
  evaporatorSite(t=this.activeUnit){
    if(this.phase!=='drive'||t.kind!=='infantry'||!t.hp||t.carriedBy!=null||t.ladder||
       (t.air&&!t.swimming)||this.infantryStunned(t)||this.buildMode||this.strikeMode||
       this.evaporatorStock[t.i]<1)return null;
    const x=t.x,y=t.y+t.foot;
    if(x<6||x>W-6||this.evaporators.some(e=>Math.abs(e.x-x)<14&&Math.abs(e.y-y)<18))return null;
    return {x,y};
  }
  deployEvaporator(){
    const t=this.activeUnit,site=this.evaporatorSite(t);
    if(!site)return false;
    this.evaporatorStock[t.i]--;
    this.evaporators.push({...site,team:t.i,pulse:0,steam:0,vent:site.y-10,vy:0});
    return true;
  }
  evaporatorAt(x,y){
    return this.evaporators.find(e=>Math.abs(e.x-x)<=7&&y>=e.y-12&&y<=e.y+2);
  }
  destroyEvaporator(e){
    const index=this.evaporators.indexOf(e);
    if(index<0)return false;
    this.evaporators.splice(index,1);
    for(let i=0;i<6;i++)this.grit(e.x+(i-3)*1.5,e.y-5,(i-3)*23,-39-i*4);
    return true;
  }
  runEvaporators(dt){
    for(const e of this.evaporators){
      if(!this.solid(e.x,e.y+1)){
        e.vy=Math.min(155,e.vy+G*dt);
        const next=Math.min(this.surface(e.x,e.y),e.y+e.vy*dt);
        e.y=next;
      }else e.vy=0;
      e.steam=Math.max(0,e.steam-dt*1.45);
      e.pulse+=dt;
      if(e.pulse>=.18){
        e.pulse-=.18;
        let y=e.y-5;
        while(y>4&&this.water.at(e.x,y)>.27)y-=4;
        e.vent=Math.min(e.y-8,y-3);
        const removed=this.water.evaporate(e.x,e.y-12,80,30);
        if(removed)e.steam=Math.min(1,e.steam+Math.max(.42,removed*.095));
      }
    }
    this.evaporators=this.evaporators.filter(e=>e.y<H);
  }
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
    const diving=!this.infantryStunned(t)&&this.phase==='drive'&&t===this.activeUnit&&this.swimDown&&!this.buildMode&&!this.strikeMode;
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
    if(!w.count||t.air&&!t.swimming)return null;
    if(t.kind!=='infantry'){
      const line=this.unitWaterline(t);
      return line!==null&&t.y-line<=25?line:null;
    }
    // Match the drowning/UNDER indicator at the head, not the depth
    // of the pond, or whether the swim solver currently has a waterline.
    if(this.headUnderwater(t))return null;
    const wet=y=>w.at(t.x,y)>.28||w.at(t.x-3,y)>.28||w.at(t.x+3,y)>.28;
    const head=t.y-16,feet=t.y+t.foot;
    for(let y=head;y<=feet+3;y+=2)if(wet(y))return y;
    return null;
  }
  nearbyHopBank(t,line,dir){
    if(!dir)return false;
    for(let dx=12;dx<=66;dx+=6){
      const x=t.x+dx*dir;
      const floor=this.surface(x,Math.max(0,t.y-46));
      if(floor>=t.y-40&&floor<=line+5)return true;
    }
    return false;
  }
  canHop(){
    const t=this.activeUnit;
    if(t.ladder||this.infantryStunned(t)||this.phase!=='drive'||!t.hp||t.kind==='helicopter'||t.hopping||this.strikeMode)return false;
    const inf=t.kind==='infantry',span=inf?3:9,head=inf?23:17;
    if(inf&&this.headUnderwater(t)||[-span,0,span].some(dx=>this.solid(t.x+dx,t.y-head)))return false;
    if(this.waterTakeoff(t)!==null)return true;
    return inf&&!this.buildMode&&!t.air&&!t.swimming&&this.water.at(t.x,t.y-6)<.3&&
      [-3,0,3].some(dx=>this.solid(t.x+dx,t.y+t.foot+1));
  }
  hop(){
    if(!this.canHop())return false;
    const t=this.activeUnit,line=this.waterTakeoff(t),inWater=line!==null;
    const small=inWater&&t.kind==='infantry'&&!this.nearbyHopBank(t,line,this.driveDir);
    t.facing=this.driveDir||t.facing;
    t.air=true;t.hopping=true;t.waterHop=inWater;t.swimming=false;
    t.vy=inWater?(small?-108:-152):-115;t.digging=false;this.tunnel=null;
    this.driveVx=small?this.driveDir*78:t.facing*(inWater?125:110);
    if(inWater&&t.kind==='infantry')this.water.chipSplash(t.x,line,-t.facing);
    return true;
  }
  toggleBuild(){
    if(this.charge||this.infantryStunned()||this.phase!=='drive'||!this.activeUnit.hp||this.activeUnit.kind==='helicopter')return false;
    if(this.activeUnit.kind==='infantry')return this.setInfantryMode(this.buildMode?'fire':'build');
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
    if(this.infantryStunned(t)||t.air||t.swimming||this.water.at(t.x,t.y-2)>.45)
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
  shelterPlan(){
    const t=this.activeUnit,cells=[],tiles=new Map(),limits=SHELTER_LIMITS;
    if(this.phase!=='drive'||!this.buildMode||!t.hp||t.kind!=='infantry')
      return {cells,tiles,reason:'Select Infantry Build to place a shelter.'};
    if(this.infantryStunned(t)||t.air||t.swimming||t.ladder)
      return {cells,tiles,reason:'Stand on solid ground to build.'};
    const snap=x=>Math.round(x/C)*C, width=snap(clamp(this.shelterWidth,...limits.width));
    const height=snap(clamp(this.shelterHeight,...limits.height));
    const left=snap(t.x+clamp(this.shelterOffset,...limits.offset)-width/2),right=left+width;
    const cost=1.25+(width+height*2)/112;
    if(left<C||right>W-C)return {cells,tiles,cost,reason:'Keep the shelter inside the map.'};
    const walls=[left,left+C,right-2*C,right-C];
    const from=Math.max(0,t.y-144);
    const bases=walls.map(x=>this.surface(x+2,from));
    const groundStorey=bases.every((y,j)=>natural(this.material(walls[j]+2,y+1)));
    let floor=Math.min(...bases);
    if(groundStorey){
      // Raise the roof over any ridge inside the footprint, without levelling the soil.
      for(let x=left;x<right;x+=C){
        const y=this.surface(x+2,from);
        if(natural(this.material(x+2,y+1)))floor=Math.min(floor,y);
      }
    }
    const roof=floor-height,bottom=Math.max(...bases);
    if(roof<C||!Number.isFinite(bottom)||(!groundStorey&&(bottom-floor>16||bottom>t.y+60)))
      return {cells,tiles,cost,reason:'Both walls need support. Try solid ground or a roof wide enough for both.'};
    let blocked=false;
    const put=(x,y,mat)=>{
      const i=(y/C)*N+x/C;
      cells.push(i);tiles.set(i,mat);
      if(this.ground[i]||this.water.at(x+2,y+2)>.45||
        this.tanks.some(u=>u.hp&&Math.abs(u.x-(x+2))<(u.kind==='tank'?15:u.kind==='helicopter'?20:6)&&y+4>u.y-19&&y<u.y+u.foot-1))blocked=true;
    };
    for(let x=left;x<right;x+=C)for(let y=roof;y<roof+2*C;y+=C)put(x,y,3);
    // Only the ground storey has a doorway. Upper exterior walls stay solid.
    for(const [j,x] of walls.entries())
      for(let y=roof+2*C;y<bases[j]-(groundStorey&&j>=2?24:0);y+=C)put(x,y,2);
    const reason=blocked?'Clear the marked space before building.':this.driveTime<cost+.01?'Not enough turn time left for another storey.':'';
    const trees=reason?[]:this.trees.filter(t=>!t.down&&t.cells.some(c=>
      c.hp>0&&c.x<right&&c.x+c.w>left&&c.y<bottom&&c.y+c.h>roof));
    return {cells,tiles,cost,reason,trees,ladder:{x:(left+right)/2,top:roof,bottom:this.surface((left+right)/2,roof)}};
  }
  canFill(t=this.activeUnit){
    return this.phase==='drive'&&this.fillMode&&!this.buildMode&&!this.strikeMode&&t.kind==='infantry'&&
      t.hp>0&&t.carriedBy==null&&!t.ladder&&!t.air&&!t.swimming&&!this.infantryStunned(t);
  }
  setFill(held){
    this.fillHeld=!!held&&this.canFill();
    if(!this.fillHeld)this.fillClock=0;
  }
  soilOccupied(x,y){
    return this.tanks.some(u=>u.hp&&Math.abs(u.x-x)<(u.kind==='tank'?19:u.kind==='helicopter'?22:7)&&
      y+2>u.y-23&&y-2<u.y+u.foot);
  }
  soilJet(t=this.activeUnit,spread=0,speed=SOIL_SPEED){
    const aim=t.angle*Math.PI/180,a=aim+spread;
    return {x:Math.round(t.x)+10*Math.cos(aim)*t.facing,y:Math.round(t.y)-8-10*Math.sin(aim),
      vx:speed*Math.cos(a)*t.facing,vy:-speed*Math.sin(a)};
  }
  soilGuide(t=this.activeUnit){
    const j=this.soilJet(t),points=[];
    for(let time=0;time<=1.6;time+=.016){
      const x=j.x+j.vx*time,y=j.y+j.vy*time+.5*SOIL_GRAVITY*time*time;
      points.push({x,y});
      if(this.solid(x,y)||x<0||x>=W||y>=H)break;
    }
    return points;
  }
  spraySoil(t,dt){
    this.fillClock-=dt;
    if(this.fillClock>0)return;
    this.fillClock=.082;
    for(let n=0;n<5&&this.soilSpray.length<140;n++){
      const j=this.soilJet(t,(this.fx()-.5)*.14,SOIL_SPEED*(.91+.18*this.fx()));
      if(this.solid(j.x,j.y))continue;
      this.soilSpray.push({...j,age:0,rolls:2+Math.floor(this.fx()*3),bias:this.fx()<.64?t.facing:-t.facing,
        size:n%3===0?3:2});
    }
  }
  settleSoil(dt){
    let count=0,changed=false;
    for(const p of this.soilSpray){
      p.age+=dt;
      if(p.age>2.6)continue;
      if(p.cell==null){
        const wet=this.water.at(p.x,p.y)>.38;
        if(wet){const drag=Math.exp(-7*dt);p.vx*=drag;p.vy*=drag;}
        const vy=p.vy+SOIL_GRAVITY*(wet?.48:1)*dt;
        const nx=p.x+p.vx*dt,ny=p.y+(p.vy+vy)*dt*.5;
        p.vy=vy;
        const steps=Math.max(1,Math.ceil(Math.hypot(nx-p.x,ny-p.y)/1.5));
        let x=p.x,y=p.y,hit=false,out=false;
        for(let k=1;k<=steps;k++){
          const px=p.x+(nx-p.x)*k/steps,py=p.y+(ny-p.y)*k/steps;
          if(px<C||px>=W-C||py>=H){out=true;break;}
          if(this.solid(px,py)){hit=true;break;}
          x=px;y=py;
        }
        if(out)continue;
        if(!hit){p.x=nx;p.y=ny;this.soilSpray[count++]=p;continue;}
        const col=Math.floor(x/C),row=Math.floor(y/C);
        if(row<1||row>=M-1||col<1||col>=N-1)continue;
        p.cell=row*N+col;p.wait=0;
      }
      if((p.wait-=dt)>0){this.soilSpray[count++]=p;continue;}
      let i=p.cell,row=Math.floor(i/N),col=i%N;
      // A grain that hits a wall falls down its side. At a pile it can
      // roll a short distance downhill, but never teleports to another gap.
      if(this.ground[i]){
        if(row<=1||this.ground[i-N])continue;
        i-=N;row--;
      }else if(!this.ground[i+N]){i+=N;row++;}
      else if(p.rolls){
        const side=[p.bias,-p.bias].find(dx=>col+dx>0&&col+dx<N-1&&!this.ground[i+dx]&&!this.ground[i+N+dx]);
        if(side){i+=N+side;row++;col+=side;p.rolls--;}
      }
      if(row>=M-1)continue;
      const x=col*C+2,y=row*C+2;
      if(i!==p.cell){
        p.cell=i;p.x=x;p.y=y;p.wait=.013;this.soilSpray[count++]=p;continue;
      }
      if(!this.ground[i+N]||this.soilOccupied(x,y))continue;
      this.ground[i]=1;changed=true;
      if(this.dust.length<105&&this.fx()<.22)this.grit(x,y,p.bias*10,-16);
    }
    this.soilSpray.length=count;
    if(changed)this.terrainRev++;
  }
  buildPreview(){
    return this.buildShape==='shelter'?this.shelterPlan():this.buildPlan();
  }
  placeBuild(){
    const {cells,tiles,cost,reason,ladder,trees}=this.buildPreview();
    if(reason)return false;
    for(const i of cells){this.ground[i]=tiles?.get(i)??BUILD_MATERIAL;this.surfaceWear.delete(i);}
    this.terrainRev++;
    if(tiles){
      for(const tree of trees??[])this.fellTree(tree,this.activeUnit.facing);
      if(ladder)this.addShelterLadder(ladder);
      this.driveTime-=cost;this.driveDir=this.driveVx=0;
    }
    else{this.endDrive();this.driveVx=0;}
    return true;
  }
  endDrive(){
    if(this.phase!=='drive')return false;
    this.setShovel(false);this.activeUnit.digging=false;this.tunnel=null;this.digMode=false;this.digDown=false;this.digUp=false;this.buildMode=false;this.strikeMode=false;this.fillMode=false;this.setFill(false);
    const t=this.activeUnit;
    if(t.kind==='helicopter'){if(!t.blastDrift)t.vx=t.vy=t.tilt=0;this.flightY=0;}
    this.phase='rollout'; this.driveDir=0; this.quiet=0; return true;
  }
  driveTank(t,dt){
    if(this.phase==='drive'&&!this.infantryStunned(t)){
      this.driveTime=Math.max(0,this.driveTime-dt);
      if(this.driveTime<1e-6)this.endDrive();
    }
    if(t.kind==='helicopter'){if(t.hp&&this.phase==='drive')this.fly(t,dt);return;}
    if(!t.hp){this.endDrive();this.driveVx=0;return;}
    if(t.blastAir||this.infantryStunned(t)){
      this.driveVx=0;
      if(this.unitBenched(t)&&!t.blastAir&&this.phase==='drive')this.endDrive();
      return;
    }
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
      const power=1-.4*tankPowerLoss(t)-.48*(t.engineStumble??0);
      const speed=clamp(99+dir*grade*1.24,63,110)*power;
      const wet=this.water.at(t.x,t.y+3)>.23;
      const target=dir*speed*(wet?.52:this.groundGrip(t));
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
  groundGrip(t){
    const y=this.surface(t.x,t.y+t.foot-4);
    const i=Math.floor(y/C)*N+Math.floor(t.x/C);
    const mat=this.ground[i],grip=terrainTypes[mat]?.grip??1;
    if(mat!==SILT&&mat!==CLAY)return grip;
    const wet=this.water.contacts.get(i)?.wet??0;
    return grip-wet*(mat===SILT?.32:.15);
  }
  walk(t,dt){
    const dir=this.driveDir,wet=this.water.at(t.x,t.y-5)>.3;
    this.digCell=-1;
    t.digging=false;t.digPitch=0;
    if(this.fillHeld){
      if(this.canFill(t)){
        if(dir)t.facing=dir;
        this.driveVx=0;this.tunnel=null;this.spraySoil(t,dt);return;
      }
      this.setFill(false);
    }
    if(this.climbShelter(t,dt))return;
    if(!dir||t.air)this.tunnel=null;
    if(dir!==this.tunnelDir||t.air)this.tunnelDir=0;
    const pitch=this.digUp?-1:this.digDown?1:0;
    const shovel=this.shovelHeld&&this.canShovel(t)&&!this.ladderExitWalk&&!t.air&&!t.swimming;
    if(shovel&&dir&&pitch){
      if(this.cutDiagonal(t,dir,pitch,dt,wet))return;
      this.diagClock=0;
    }else{this.diagClock=0;this.diagHeading='';}
    if(shovel&&(dir||this.digDown)&&!(dir&&pitch)){
      if(dir&&this.solid(t.x+dir*5,t.y-17))this.tunnelDir=dir;
      if(this.digDown||!this.tunnelDir){
        if(this.cutTrench(t,dir,dt,wet))return;
      }
    }else this.trenchClock=0;
    const w=this.water;
    const drift=t.swimming&&this.phase==='drive'?clamp(w.sample(w.u,t.x/w.scale,(H-(t.waterline+10))/w.scale,0)*w.scale*.38,-18,18):0;
    const stride=t.air?1:1-.46*infantryLimp(t);
    const speed=t.swimming?64:(wet?56:104*this.groundGrip(t))*stride;
    const target=t.hopping?(dir?dir*110:this.driveVx):dir*speed*(t.air?.63:1)+drift;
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
        if(shovel&&!pitch&&dir===facing){this.tunnelDir=dir;this.digTunnel(t,front,dir,dt,wet);}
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
      if(mat!==TIMBER&&(mat===ROCK||!natural(mat)||!natural(this.ground[roof-N])))continue;
      let foot=i;
      while(foot<i+N*14&&this.ground[foot]===0)foot+=N;
      const rows=(foot-i)/N;
      if(rows<5||!this.ground[foot]||this.ground[foot]===TIMBER)continue;
      this.ground[roof]=TIMBER;this.surfaceWear.delete(roof);

      const existing=this.tunnelPosts.get(roof);
      if(existing){existing.foot=foot;existing.bottom=Math.floor(foot/N)*C;continue;}
      const x=col*C+2,top=Math.floor(i/N)*C,bottom=Math.floor(foot/N)*C;
      const spacing=Math.min(6,Math.max(2,(terrainTypes[this.ground[roof-N]]?.span??7)-3));
      const close=[...this.tunnelPosts.values()].some(p=>this.ground[p.roof]===TIMBER&&
        Math.abs(p.x-x)<C*spacing&&Math.abs(p.top-top)<=C*3);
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
        if(!loose(this.ground[j]))break;
        this.ground[j]=0;this.surfaceWear.delete(j);
        cells.push([x,lip,5]);lip-=C;
      }
      if(cells.length){this.chunks.push({cells,floor:[[x,y-C]],dy:0,vy:0,caveIn:true});changed=true;}
    }
    this.caveIns.clear();
    if(changed){this.terrainRev++;this.detach();}
  }
  cutTime(cut,seconds){
    let resistance=0;
    for(const i of cut){
      const mat=this.ground[i];
      if(crushable(mat))return seconds+.10;
      const time=terrainTypes[mat]?.dig??1;
      if(time>resistance){
        resistance=time;
        this.digCell=i;
      }
    }
    return seconds*resistance;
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
        if(mat&&!diggable(mat)){this.digCell=i;return false;}
        if(mat)cut.push(i);
      }
    }
    if(!cut.length)return false;
    const heading=dir+':'+pitch;
    if(this.diagHeading!==heading){this.diagHeading=heading;this.diagClock=0;}
    this.driveVx=0;t.digging=true;t.facing=dir;t.digPitch=pitch;
    t.digSwing=(t.digSwing??0)+dt*20;
    this.diagClock+=dt;
    if(this.diagClock<this.cutTime(cut,wet?.30:.19))return true;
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
      if(mat&&!diggable(mat)){this.digCell=i;return false;}
      if(mat)cut.push(i);
    }
    if(!cut.length)return false;
    t.digging=true;if(dir)t.facing=dir;
    t.digSwing=(t.digSwing??0)+dt*20;this.driveVx=0;
    this.trenchClock+=dt;
    if(this.trenchClock<this.cutTime(cut,wet?.25:down?.24:.12))return true;
    this.trenchClock=0;this.digGrade=grade;
    const r=this.trackRandom;
    for(const i of cut){
      const mat=this.ground[i];this.removeDugTile(i);
      if(this.dust.length<430&&r()<.32){
        this.grit(t.x+t.facing*6,y-4,-t.facing*(20+r()*40),-26-r()*40);
        this.dust.at(-1).material=mat;
      }
    }
    if(!down)this.shoreTunnel(cut); // An open shaft has no roof to brace.
    if(dx){t.x=x;t.roll=(t.roll??0)+dx;}
    this.terrainRev++;this.detach();
    return true;
  }
  digTunnel(t,front,dir,dt,wet){
    const col=Math.floor(front/C),top=Math.max(1,Math.floor((t.y-20)/C));
    const bottom=Math.min(M-3,Math.floor((t.y-1)/C));
    if(col<1||col>=N-1||bottom<top){this.tunnel=null;return;}
    const cut=[];
    for(let row=top;row<=bottom;row++){
      const mat=this.ground[row*N+col];
      if(mat&&!diggable(mat)){this.digCell=row*N+col;this.tunnel=null;return;}
      if(mat)cut.push(row*N+col);
    }
    const job=this.tunnel?.col===col&&this.tunnel.dir===dir?this.tunnel:{col,dir,time:0};
    this.tunnel=job;t.digging=true;t.facing=dir;
    t.digSwing=(t.digSwing??0)+dt*20;
    job.time+=dt;
    if(job.time<this.cutTime(cut,wet?.23:.14))return;
    const r=this.trackRandom;
    for(const i of cut){
      const row=Math.floor(i/N),mat=this.ground[i];
      this.removeDugTile(i);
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
    this.trackBite=Math.min(1.1,this.trackBite+dt);this.trackDust+=dt;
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
    const interval=straining?.13:.68;
    const col=Math.floor(tx/C),start=Math.floor((t.y+(straining?-6:4))/C);
    if(col<1||col>=N-1)return;
    for(let j=Math.max(1,start);j<=Math.min(M-3,start+(straining?4:2));j++){
      const i=j*N+col;
      if(!loose(this.ground[i])||(this.ground[i-N]&&(!straining||this.ground[i-dir])))continue;
      if(this.trackBite<interval*(terrainTypes[this.ground[i]]?.dig??1))return;
      this.trackBite=0;
      this.ground[i]=0;this.terrainRev++;
      if(straining&&this.ground[i+N]&&this.ground[i-N])this.detach();
      break;
    }
  }
  headUnderwater(t){
    const y=t.y-(t.kind==='tank'?13:16);
    return this.water.at(t.x-5,y)>.29&&this.water.at(t.x+5,y)>.29;
  }
  updateSubmersion(t,dt,atRisk){
    const water=this.water,r=this.trackRandom;
    t.wet=water.at(t.x,t.y)>.31;
    t.submerged=this.headUnderwater(t);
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
      t.blastDaze=Math.max(t.blastDaze??0,2+fraction);
      if(t===this.activeUnit){
        this.driveDir=this.driveVx=0;this.swimDown=false;
        this.digMode=this.digUp=this.digDown=this.buildMode=this.strikeMode=this.fillMode=false;this.setFill(false);this.setShovel(false);
        this.tunnel=null;
      }
    }
  }
  blast(x,y,type,secondary=false,directHit=null){
    const {radius,damage}=types[type], rad=secondary?radius*.76:radius;
    const shaft=type==='bunker',depth=shaft?96:rad;
    this.plume(x,y,secondary?11:26,rad, false);
    this.blastTrees(x,y,rad);
    for(const e of [...this.evaporators])if(Math.hypot(e.x-x,e.y-5-y)<rad+11)this.destroyEvaporator(e);
    const cover=this.squads?this.tanks.map(t=>this.buildingCover(x,y,t)):null;
    const chargeTouchesHull=type==='dynamite'&&!this.solid(x,y);
    const dryShell=!secondary&&tankShells.has(type)&&this.water.at(x,y)<=.4;
    let removed=0;
    const extent=rad*maxImpact;
    let struckBuilding=false;
    for(let j=Math.max(0,Math.floor((y-extent)/C));j<=Math.min(M-1,Math.floor((y+(shaft?depth:extent))/C));j++){
      for(let i=Math.max(0,Math.floor((x-extent)/C));i<=Math.min(N-1,Math.floor((x+extent)/C));i++){
        const material=this.ground[j*N+i];
        if(!material)continue;
        const cx=i*C+2,cy=j*C+2,dx=cx-x,dy=cy-y;
        // Material changes only the cut into the landscape.
        const scale=terrainTypes[material]?.impact??1;
        if(shaft){
          const fraction=dy/(depth*Math.min(1,scale));
          if(dy< -2||fraction>1)continue;
          const width=rad*scale*(.56+.44*Math.sin(Math.PI*Math.max(0,fraction)));
          if(Math.abs(dx)>=width*Math.sqrt(1-(Math.max(0,fraction-.78)/.22)**2))continue;
        }else if(dx*dx+dy*dy>(rad*scale)**2)continue;
        removed++;
        if(material===2||structureFuel(material))struckBuilding=true;
        if(material===TIMBER)this.caveIns.add(j*N+i);
        this.structureFires.delete(j*N+i);
        this.surfaceWear.delete(j*N+i);this.ground[j*N+i]=0;
        if(this.dust.length<430&&this.rand()<(natural(material)?.24:.58)){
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
      const impactY=shaft?clamp(t.y,y,y+depth*.83):y;
      const d=Math.hypot(t.x-x,t.y-impactY);
      if(type==='grenade'&&t.kind==='infantry'&&t===directHit){
        this.hurt(t,t.hp,x,y,'blast');
      }else if(t.kind==='helicopter'&&!secondary&&(
        t===directHit&&lethalHelicopterImpact.has(type)
        ||chargeTouchesHull&&inHelicopterHull(t,x,y)&&cover?.[t.id]===1
      )){
        this.hurt(t,t.hp,x,y);
      }else if(d<rad+18){
        const splash=damage*(secondary?.59:1)*Math.max(.12,1-d/(rad+18))*(cover?cover[t.id]:1);
        const grenadeInfantry=type==='grenade'&&t.kind==='infantry';
        this.hurt(t,grenadeInfantry?Math.ceil(Math.min(54,splash*INFANTRY_GRENADE_SPLASH)):Math.ceil(splash),x,impactY,'blast');
      }
      if(t.hp)this.blastPush(t,x,impactY,rad,secondary,cover?.[t.id]??1);
    }
    if(type==='dig'&&!secondary)this.blast(x,y+39,'dig',true);
    else this.detach();
    if(dryShell&&removed>=4)this.smoulderCrater(x,y,rad);
  }
  smoulderCrater(x,y,radius){
    for(const [j,offset] of [-.46,.04,.50].entries()){
      const sx=x+radius*offset;
      const floor=this.surface(sx,y-3);
      if(floor>y+radius+48||this.solid(sx,floor-2)||this.structureWet(sx,floor-2))continue;
      const life=3.65+j*.29;
      if(this.craterEmbers.length>=24)this.craterEmbers.shift();
      this.craterEmbers.push({x:sx,y:floor-1,life,max:life,floor});
    }
  }
  coolCraters(dt,rainAt){
    let count=0;
    for(const f of this.craterEmbers){
      f.life-=dt*(1+4*rainAt(f.x));
      if(f.life>0&&this.solid(f.x,f.floor+.5)&&!this.solid(f.x,f.y)&&!this.structureWet(f.x,f.y))
        this.craterEmbers[count++]=f;
    }
    this.craterEmbers.length=count;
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
  infantryHitSplash(t,x,y,damage,effect){
    const r=this.fx,side=Math.sign(t.x-x)||t.facing;
    const rifle=effect==='rifle',count=rifle?4:clamp(3+Math.floor(damage/8),4,9);
    const hitY=rifle?clamp(y,t.y-16,t.y-2):t.y-8;
    for(let i=0;i<count&&this.splatter.length<300;i++){
      this.splatter.push({
        x:t.x+(r()-.5)*5,y:hitY+(r()-.5)*3,
        vx:side*(18+r()*(rifle?66:52))+(r()-.5)*36,vy:-(12+r()*54),
        life:.85+r()*.55,size:i===0?2:1,chunk:false,
        colour:i===0?'#ff626e':'#c43858',
      });
    }
  }
  infantrySplash(t,x,y,effect){
    const blast=effect==='blast',hard=effect==='fall',r=this.fx;
    const push=hard?(t.dropVx??0)*.35:clamp((t.x-x)*(blast?5:3),blast?-115:-65,blast?115:65);
    const py=hard?t.y-1:t.y-8;
    for(let j=0;j<(blast?32:hard?26:18)&&this.splatter.length<300;j++){
      const chunk=j%4===0;
      this.splatter.push({
        x:t.x+(r()-.5)*6,y:py+(r()-.5)*3,
        vx:(r()-.5)*(blast?310:hard?220:160)+push,vy:-(18+r()*(blast?149:hard?105:70)),
        life:1.5+r()*.85,size:chunk?3:1+Math.floor(r()*2),chunk,
        colour:chunk?'#81364e':r()<.3?'#ff626e':'#c43858',
      });
    }
  }
  updateInfantryInjury(t,dt){
    if(t.rifleLean)t.rifleLean*=Math.exp(-14*dt);
    if(Math.abs(t.riflePush??0)>.15){
      const x=clamp(t.x+t.riflePush*dt,4,W-4),front=x+Math.sign(t.riflePush)*4;
      const blocked=[-17,-10,-4,0].some(dy=>this.solid(front,t.y+dy));
      if(t.air||t.swimming||t.carriedBy!=null||t.ladder||blocked)t.riflePush=0;
      else{t.x=x;t.riflePush*=Math.exp(-21*dt);}
    }
    const injury=clamp(1-t.hp/60,0,1);
    if(injury<.32||t.submerged)return;
    t.bleedClock=(t.bleedClock??0)+dt;
    const interval=1.05-injury*.72;
    if(t.bleedClock<interval)return;
    t.bleedClock-=interval;
    if(this.splatter.length>=300)return;
    const r=this.injuryRandom,prone=this.infantryProne(t);
    this.splatter.push({x:t.x+(r()-.5)*5,y:t.y-(prone?3:9),vx:(r()-.5)*18,vy:-r()*8,
      life:.75+r()*.4,size:injury>.7?2:1,chunk:false,colour:injury>.7?'#e15462':'#c43858'});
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
    if(t.kind==='infantry'){
      this.settleBlast(t);
      t.dazed=0;t.dazedThrough=null;t.ladder=null;t.vy=0;
      t.rifleLean=t.riflePush=0;
    }
    if(t.rope)this.releaseRope(t);
    if(t.carriedBy!=null){const h=this.tanks[t.carriedBy];if(h)this.releaseRope(h);}
    if(t.y>=H+8||t.x<0||t.x>=W)return;
    const r=this.fx,inf=t.kind==='infantry',team=t.i?'#e97f9d':'#62c9bb';
    if(inf&&effect)this.infantrySplash(t,x,y,effect);
    if(inf)t.dropVx=null;
    if(inf&&effect==='blast')this.plume(t.x,t.y-8,7,14);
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
  updateTankEngines(dt){
    const particles=this.engineSparks,r=this.engineRandom;
    this.enginePulses.length=0;
    for(const t of this.tanks){
      if(t.kind!=='tank')continue;
      const moving=t===this.activeUnit&&Math.abs(this.driveVx)>5&&
        (this.phase==='drive'||this.phase==='rollout')&&!t.air;
      const damage=clamp(1-t.hp/100,0,1);
      const running=t.hp>0&&!t.broken&&!t.submerged&&t.carriedBy==null&&(moving||damage>.25);
      if(!running){t.engineClock=0;t.engineShake=0;t.engineExhaust=0;t.engineStumble=0;continue;}
      t.engineClock=(t.engineClock??0)+dt;
      t.engineShake=(t.engineShake??0)*Math.exp(-dt*17);
      t.engineExhaust=(t.engineExhaust??0)*Math.exp(-dt*8);
      t.engineStumble=(t.engineStumble??0)*Math.exp(-dt*13);
      const interval=Math.max(.11,.54-damage*.34-(moving?.07:0));
      if(t.engineClock<interval)continue;
      t.engineClock-=interval;
      t.engineShake=(moving?.35:.13)+damage*1.5;
      t.engineStumble=moving&&this.driveDir?tankPowerLoss(t):0;
      this.enginePulses.push({x:t.x,damage,moving});
      const x=t.x-t.facing*10,y=(t.rideY??t.y)-7;
      t.engineExhaust=Math.max(0,(damage-.25)/.75);
      if(damage>.46&&r()<damage&&particles.length<154){
        const count=damage>.74?5:2;
        for(let i=0;i<count;i++){
          const life=.16+r()*.29;
          particles.push({x,y:y+4,vx:-t.facing*(17+r()*47),vy:-20-r()*42,
            life,max:life});
        }
      }
    }
    let live=0;
    for(const p of particles){
      p.life-=dt;
      if(p.life<=0)continue;
      p.vy+=G*dt;
      p.x+=p.vx*dt;p.y+=p.vy*dt;
      if(p.x<0||p.x>=W||p.y>=H||this.solid(p.x,p.y)||this.water.at(p.x,p.y)>.42)continue;
      particles[live++]=p;
    }
    particles.length=live;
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
  erodeBanks(){
    let changed=false;
    const g=this.ground;
    for(const [i,patch] of this.water.contacts){
      const mat=g[i];
      if(mat!==patch.mat||!natural(mat)||patch.wear<1||g[i-N]||i>=g.length-2*N)continue;
      patch.wear=0;
      // Wash loose material down an exposed step. Leave flat beds intact.
      const col=i%N;
      if(col===0||col===N-1)continue;
      const drop=dir=>{
        let j=i+dir;
        if(g[j])return 0;
        while(j<g.length-N&&!g[j+N])j+=N;
        return (j-i-dir)/N;
      };
      const left=drop(-1),right=drop(1),rows=Math.max(left,right);
      if(rows<2)continue;
      const dest=i+(left>right?-1:1)+rows*N;
      if(dest>=g.length-N||this.soilOccupied(dest%N*C+2,Math.floor(dest/N)*C+2))continue;
      g[i]=0;
      g[dest]=mat===TURF?TOPSOIL:mat;
      this.surfaceWear.delete(i);
      changed=true;
    }
    if(changed)this.terrainRev++;
    if(changed||this.water.weakened)this.detach();
    this.water.weakened=false;
  }
  dropOverhangs(){
    // Scan the undersides of cuts. Solid pillars and shoring split the span.
    const g=this.ground;
    for(let row=M-2;row>0;row--){
      const end=(row+1)*N;
      let i=row*N;
      while(i<end){
        if(!natural(g[i])||g[i+N]){i++;continue;}
        const start=i;
        while(i<end&&natural(g[i])&&!g[i+N])i++;
        const left=start>row*N&&g[start-1],right=i<end&&g[i];
        if(!left&&!right)continue; // Free slabs use the connected-component pass.
        for(let k=start;k<i;k++){
          const reach=Math.min(left?k-start+1:Infinity,right?i-k:Infinity);
          const cells=[],x=(k%N)*C;
          for(let j=k;j>=0&&natural(g[j]);j-=N){
            const mat=g[j],wet=this.water.contacts.get(j)?.wet??0;
            const span=terrainTypes[mat].span;
            const strength=mat===SILT&&wet>.5?1:span;
            if(reach<=strength)break;
            cells.push([x,Math.floor(j/N)*C,mat===TURF?TOPSOIL:mat]);
            g[j]=0;this.surfaceWear.delete(j);
          }
          if(cells.length){
            this.chunks.push({cells,floor:[[x,row*C]],dy:0,vy:0,caveIn:true});
            this.terrainRev++;
          }
        }
      }
    }
  }
  detach(){
    this.dropOverhangs();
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
    this.updateWind(dt);
    this.updateEffects(dt);
    if(this.soilSpray.length)this.settleSoil(dt);
    if(this.craterEmbers.length)this.coolCraters(dt,rainAt);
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
      const grenade=s.type==='grenade',air=s.type==='airburst'||s.type==='fireDrop'||s.type==='bunker';
      s.age+=dt;if(!air)this.advanceShotVelocity(s,dt);s.x+=s.vx*dt;s.y+=s.vy*dt;
      if(this.wake.length<320){
        s.tail=(s.tail??0)+dt;
        if(s.tail>=.021){
          s.tail=0;const a=Math.atan2(s.vy,s.vx);
          this.wake.push({x:s.x-Math.cos(a)*8,y:s.y-Math.sin(a)*8,life:WAKE_LIFETIME,buoy:-7});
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
        const device=mat?null:this.evaporatorAt(x,y);
        if(device&&!air&&!grenade){
          this.destroyEvaporator(device);this.blast(x,y,s.type);return [];
        }
        const directHit=mat||wet&&!grenade?null:this.hitUnit(x,y,s);
        if(s.type==='fireDrop'&&!wet&&!mat){
          const tree=this.treeAt(x,y);
          if(tree)this.lightTree(tree);
        }
        if((wet&&s.type!=='bunker')||mat||directHit){
          if(air){
            this.airImpacts.push({x,y,kind:s.type});
            if(s.type==='fireDrop'){
              if(!wet)this.ignite(x,y);
              else this.water.chipSplash(x,y,1);
            }else this.blast(x,y,s.type,false,directHit);
            return [];
          }
          if(grenade){
            if(directHit?.kind==='infantry'){this.blast(x,y,'grenade',false,directHit);return [];}
            if(s.age>=2.5-1e-8){this.blast(ox,oy,'grenade');return [];}
            this.bounceGrenade(s,ox,oy,x,y,mat,wet);
            return [s];
          }
          this.blast(x,y,s.type,false,directHit);return [];
        }
      }
      if(grenade&&s.age>=2.5-1e-8){this.blast(s.x,s.y,'grenade');return [];}
      if(s.type==='split'&&!s.child&&oldVy<0&&s.vy>=0)
        return [-66,0,66].map(offset=>this.splitRound(s,offset));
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
            if(!natural(mat)){
              if(mat!==6&&row>=0&&row<M){
                let dest=row;
                while(dest+1<M&&!this.ground[(dest+1)*N+col])dest++;
                while(dest>1&&this.ground[dest*N+col])dest--;
                this.ground[dest*N+col]=5;
              }
              if(this.dust.length<310&&this.rand()<.26){this.grit(cx,cy+p.dy,0,-32);this.dust.at(-1).material=mat;}
            }else{
              if(row>=0&&row<M)this.ground[row*N+col]=mat;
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
      if(t.hp<=0)continue;
      if(t.dazed>0)t.dazed=Math.max(0,t.dazed-dt);
      if(t.kind==='infantry')this.updateInfantryInjury(t,dt);
      if(t.carriedBy!=null)continue;
      if(t.ladder){
        if(!t.blastAir&&this.ladderIntact(t.ladder)){
          this.updateSubmersion(t,dt,false);
          continue;
        }
        t.ladder=null;t.air=true;
      }
      if(t.kind==='infantry'&&(!t.hopping||t.vy>=0)){
        const line=this.unitWaterline(t);
        if(line!==null){
          const oldY=t.y;
          this.settleBlast(t);
          this.floatUnit(t,line,dt);
          t.dropVx=null;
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
        this.settleBlast(t);
        t.air=false;t.hopping=false;t.waterHop=false;t.vy=0;t.dropVx=null;t.y=tracksDown?Math.min(land,t.y+142*dt):land;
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
    this.updateTankEngines(dt);
    this.erosionClock+=dt;
    if(this.erosionClock>=.5){
      this.erosionClock-=.5;
      this.erodeBanks();
    }
    if(this.waterGroundRev!==this.terrainRev){this.water.terrainChanged();this.waterGroundRev=this.terrainRev;}
    if(this.evaporators.length)this.runEvaporators(dt);
    this.water.update(dt);
    const knockout=this.squads?(!this.activeUnit.hp||this.hasLostTeam()):this.tanks.some(t=>!t.hp);
    if(this.phase==='drive'&&knockout)this.endDrive();
    else if(this.phase==='aim'&&knockout){this.phase='rollout';this.driveDir=this.driveVx=this.quiet=0;}

    if(this.phase==='shot'||this.phase==='rollout'){
      if(shifting||this.soilSpray.length||this.charge||this.shots.length||this.bullets.length||this.burstQueue.length||this.flames.length||this.chunks.length||this.wreck.some(p=>!p.rest)||this.tanks.some(t=>t.hp>0&&(t.blastDrift||t.air&&t.carriedBy==null&&t.kind!=='helicopter'))||(this.phase==='rollout'&&Math.abs(this.driveVx)>1))this.quiet=0;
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
