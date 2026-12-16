import {Fluid,NX,NY,STEP} from './sloshbox/solver.mjs?v=58';
import {ROCK,SILT,terrainTypes} from './terrain.mjs?v=58';
import {burst} from './sloshbox/burst.mjs?v=58';

export const WATER_WIDTH=NX,WATER_HEIGHT=NY;
const SPACING=.65,PAD=.28;
const clamp=(x,min,max)=>Math.max(min,Math.min(max,x));

// Game coordinates point down; Sloshbox coordinates point up. Keep cells square.
export class Water extends Fluid {
  constructor(n,m,c,ground){
    super('empty');
    Object.assign(this,{sceneW:n*c,sceneH:m*c,n,m,c,ground,scale:n*c/NX,clock:0,rev:0,idle:0,awake:false});
    this.contacts=new Map();
    this.seepRoutes=new Map();
    this.weakened=false;
    this.bed=new Int32Array(NX*NY);
    this.covered=new Uint8Array(NX*NY);
    this.seedAreas=[];this.droplets=[];
    this.gravity*=1.32;this.dragPerSecond=.19;
    // Falling terrain can seal a completely full pocket; regularise its pressure.
    this.pressureCompliance=.006;
    this.count=0;
    this.floor.fill(1);
    // Collision uses the actual 2-D mask, not the reference tank's floor height.
    this.syncTerrain(false);
  }
  pool(left,right,level){
    this.seedAreas.push([left*this.c,(right+1)*this.c,level*this.c]);
  }
  finish(){
    this.syncTerrain(false);
    this.contacts.clear();
    this.drainClock=0;
    this.basins=[];
    const pos=[];
    for(const [lo,hi,level] of this.seedAreas){
      const start=pos.length/2;
      const top=(this.sceneH-level)/this.scale+.52;
      for(let x=Math.max(1+PAD,lo/this.scale+.48);x<Math.min(NX-1-PAD,hi/this.scale-.2);x+=SPACING){
        let wet=false;
        // Start at the common waterline and stop at the first terrain cell.
        for(let y=top;y>1+PAD;y-=SPACING){
          if(!this.open(x,y)){if(wet)break;continue;}
          pos.push(x,y);wet=true;
        }
      }
      this.basins.push({left:lo/this.scale-1,right:hi/this.scale+1,top:top+3,reserve:pos.length/2-start});
    }
    this.pos=Float32Array.from(pos);
    this.vel=new Float32Array(pos.length);
    this.backupPos=new Float32Array(pos.length);this.backupVel=new Float32Array(pos.length);
    this.count=this.initialCount=pos.length/2;this.initialMass=this.mass;
    this.tag=new Uint8Array(this.count);this.next=new Int32Array(this.count);
    this.lastOpen=new Int32Array(this.count);
    this.rebuild();this.awake=this.count>0;
  }
  open(x,y,pad=PAD){
    if(x-pad<1||x+pad>=NX-1||y-pad<1||y+pad>=NY-1)return false;
    const l=Math.floor(x-pad)*NY,r=Math.floor(x+pad)*NY,b=Math.floor(y-pad),t=Math.floor(y+pad);
    return !(this.solid[l+b]||this.solid[l+t]||this.solid[r+b]||this.solid[r+t]);
  }
  syncTerrain(repair=true){
    const {solid,n,m,c,ground,scale,sceneH}=this;
    this.seepRoutes.clear();
    for(let x=0;x<NX;x++){
      let roof=false;
      const col=Math.floor((x+.5)*scale/c);
      for(let y=NY-1;y>=0;y--){
        const row=Math.floor((sceneH-(y+.5)*scale)/c),k=x*NY+y;
        const cell=row>=0&&row<m?row*n+col:-1;
        this.bed[k]=cell;
        this.covered[k]=roof;
        if(ground[cell])roof=true;
        solid[k]=x===0||x===NX-1||y===0||y===NY-1||ground[cell]?1:0;
      }
    }
    for(const [i,patch] of this.contacts)if(ground[i]!==patch.mat)this.contacts.delete(i);
    if(repair&&this.count){this.collider(this.lastOpen,true);this.rebuild();this.wake();}
  }
  terrainChanged(){this.syncTerrain();}
  wake(){this.awake=this.count>0;this.idle=0;}
  rebuild(){this.toGrid();this.field=this.reconstruct();this.rev++;}
  // Use Sloshbox's double collision per substep, with arbitrary Ridgefire walls.
  collide(){this.collider(this.lastOpen);}
  collider(cache,repair=false){
    const {pos,vel}=this;
    for(let i=0;i<this.count;i++){
      const j=i*2,x=clamp(pos[j],1+PAD,NX-1-PAD-.001),y=clamp(pos[j+1],1+PAD,NY-1-PAD-.001);
      let u=x,v=y;
      if(!this.open(x,y)){
        let best=Infinity;const ix=Math.floor(x),iy=Math.floor(y);
        const limit=repair?Math.max(NX,NY):3;
        for(let radius=0;radius<=limit;radius++){
          for(let dx=-radius;dx<=radius;dx++)for(let dy=-radius;dy<=radius;dy++){
            if(Math.max(Math.abs(dx),Math.abs(dy))!==radius)continue;
            const a=ix+dx,b=iy+dy;
            if(a<1||a>=NX-1||b<1||b>=NY-1||this.solid[a*NY+b])continue;
            const px=clamp(x,a+PAD+.002,a+1-PAD-.002),py=clamp(y,b+PAD+.002,b+1-PAD-.002);
            const d=(x-px)**2+(y-py)**2;
            if(d<best){best=d;u=px;v=py;}
          }
          if(best<Infinity&&radius>=1&&best<radius*radius)break;
        }
        if(best===Infinity){
          const k=cache[i],px=Math.floor(k/NY)+.5,py=k%NY+.5;
          if(this.open(px,py)){u=px;v=py;}
        }
      }
      if(u!==pos[j]&&vel[j]*(u-pos[j])<0)vel[j]=0;
      if(v!==pos[j+1]&&vel[j+1]*(v-pos[j+1])<0)vel[j+1]=0;
      pos[j]=u;pos[j+1]=v;cache[i]=Math.floor(u)*NY+Math.floor(v);
    }
  }
  sampleFill(x,y){
    const ix=Math.floor(x),iy=Math.floor(y);
    if(!this.field||ix<1||ix>=NX-1||iy<1||iy>=NY-1)return 0;
    const k=ix*NY+iy,tx=x-ix,ty=y-iy,f=this.field;
    if(this.solid[k])return 0;
    return ((f[k]*(1-tx)+f[k+NY]*tx)*(1-ty)+(f[k+1]*(1-tx)+f[k+NY+1]*tx)*ty)*this.particleVolume;
  }
  at(x,y){return this.sampleFill(x/this.scale,(this.sceneH-y)/this.scale);}
  get volume(){return this.mass;}
  addRain(drops){
    const sites=[];
    const budget=Math.max(0,this.initialCount+1800-this.count);
    for(const {x,y} of drops){
      if(sites.length>=budget)break;
      const gx=x/this.scale,gy=(this.sceneH-y)/this.scale;
      // Insert on the air side of the contact, above an existing pool
      // or above dry rock. Gravity and the regular solver carry runoff.
      for(let lift=.40;lift<=2.65;lift+=.37){
        const py=gy+lift;
        if(!this.open(gx,py)||this.sampleFill(gx,py)>.38)continue;
        sites.push([gx,py]);break;
      }
    }
    if(!sites.length)return 0;
    const old=this.count,total=old+sites.length;
    for(const key of ['pos','vel','backupPos','backupVel']){
      const a=new Float32Array(total*2);a.set(this[key].subarray(0,old*2));this[key]=a;
    }
    for(const key of ['tag','next','lastOpen']){
      const oldArray=this[key],a=new oldArray.constructor(total);a.set(oldArray.subarray(0,old));this[key]=a;
    }
    for(let i=0;i<sites.length;i++){
      const [x,y]=sites[i],k=old+i;
      this.pos[2*k]=x;this.pos[2*k+1]=y;this.vel[2*k+1]=-3.3;
      this.lastOpen[k]=Math.floor(x)*NY+Math.floor(y);
    }
    this.count=total;
    this.rebuild();this.wake();return sites.length;
  }
  removeParcel(i){
    const j=i*2,tail=--this.count,last=tail*2;
    this.pos[j]=this.pos[last];this.pos[j+1]=this.pos[last+1];
    this.vel[j]=this.vel[last];this.vel[j+1]=this.vel[last+1];
    this.tag[i]=this.tag[tail];this.lastOpen[i]=this.lastOpen[tail];
  }
  contact(i){
    const mat=this.ground[i];
    let patch=this.contacts.get(i);
    if(!patch||patch.mat!==mat){
      patch={mat,wet:0,credit:0,wear:0,flow:0,parcel:-1};
      this.contacts.set(i,patch);
    }
    return patch;
  }
  rainHit(x,y,amount=1){
    const i=Math.floor(y/this.c)*this.n+Math.floor(x/this.c);
    if(!terrainTypes[this.ground[i]])return;
    const patch=this.contact(i);
    this.soak(i,patch,.16*amount);
    patch.wear+=terrainTypes[patch.mat].erosion*.25*amount;
  }
  soak(i,patch,amount){
    const previous=patch.wet;
    patch.wet=Math.min(1,previous+amount);
    if(patch.mat===SILT&&previous<.5&&patch.wet>=.5&&!this.ground[i+this.n])this.weakened=true;
  }
  basinAt(x,y){
    return this.basins.find(b=>x>=b.left&&x<=b.right&&y<=b.top);
  }
  seepRoute(cell){
    if(this.seepRoutes.has(cell))return this.seepRoutes.get(cell);
    const route=this.findSeepRoute(cell);
    this.seepRoutes.set(cell,route);
    return route;
  }
  findSeepRoute(cell){
    const {ground,n,c,scale,sceneH}=this;
    const startCol=cell%n,left=Math.max(1,startCol-9),right=Math.min(n-2,startCol+9);
    const direction=(Math.imul(cell,2654435761)>>>31)?1:-1;
    let frontier=new Map([[startCol,{cost:0,previous:null}]]);
    let best,trap;
    // Search downhill within a local patch. Competing routes can travel
    // sideways as they descend, following low-resistance seams around rock.
    for(let base=cell-startCol;base<ground.length&&base<=cell+32*n&&frontier.size;base+=n){
      const next=new Map();
      // Water perched on a shelf can travel along it before descending.
      for(const step of [direction,-direction]){
        for(let col=step>0?left:right;col+step>=left&&col+step<=right;col+=step){
          const node=frontier.get(col),index=base+col;
          const intake=terrainTypes[ground[index]]?.intake;
          if(!node||!intake||!terrainTypes[ground[index+step]])continue;
          if(ground[index+n]!==ROCK&&ground[index+step+n]!==ROCK)continue;
          const cost=node.cost+.19/intake+1.1;
          if(cost<=72&&cost<(frontier.get(col+step)?.cost??Infinity))
            frontier.set(col+step,{cost,previous:{index,previous:node.previous}});
        }
      }
      for(const [col,node] of frontier){
        const index=base+col;
        if(!ground[index]){
          // Put the release point just below the ceiling, inside the fluid mask.
          const x=(col+.5)*c/scale,roof=(sceneH-base/n*c)/scale;
          for(let y=roof-.4;y>=roof-1.5;y-=.25){
            if(!this.open(x,y))continue;
            if(!best||node.cost<best.resistance)best={x,y,resistance:node.cost,node};
            break;
          }
          continue;
        }
        const intake=terrainTypes[ground[index]]?.intake??0;
        const cost=node.cost+(intake?.19/intake:Infinity);
        if(cost>72||cost>=(best?.resistance??Infinity))continue;
        const path={index,previous:node.previous};
        if(base>cell-startCol&&ground[index]!==ROCK&&ground[index+n]===ROCK){
          const score=(base-cell+startCol)/n-cost*.33;
          if(!trap||score>trap.score)trap={index,node:{previous:path},score};
        }
        for(const step of [0,direction,-direction]){
          const dest=col+step;
          if(dest<left||dest>right)continue;
          if(step&&!ground[index+step]&&!ground[index+n])continue;
          // Diagonal paths pass through at least one permeable shared edge.
          const edge=step?Math.max(
            terrainTypes[ground[index+step]]?.intake??0,
            terrainTypes[ground[index+n]]?.intake??0):1;
          if(!edge)continue;
          const variation=(Math.imul(index+dest,1597334677)>>>24)/255;
          const total=cost+(step?.25+.28/edge:0)+variation*.75;
          if(total<(next.get(dest)?.cost??Infinity))next.set(dest,{cost:total,previous:path});
        }
      }
      frontier=next;
    }
    const target=best??trap;
    if(!target)return;
    const path=[];
    for(let node=target.node.previous;node;node=node.previous)path.push(node.index);
    return best?{x:best.x,y:best.y,resistance:best.resistance,path}:{trap:trap.index,path};
  }
  dampenRoute(cell,route){
    for(const i of route.path){
      if(i===cell)continue;
      const resistance=terrainTypes[this.ground[i]].intake;
      this.soak(i,this.contact(i),.11+resistance*.23);
    }
    if(route.trap!==undefined){
      const i=route.trap,col=i%this.n;
      for(let offset=-3;offset<=3;offset++){
        if(col+offset<0||col+offset>=this.n)continue;
        const j=i+offset,mat=this.ground[j];
        if(!terrainTypes[mat]||mat===ROCK)continue;
        this.soak(j,this.contact(j),.38-Math.abs(offset)*.08);
      }
    }
  }
  moveSeep(parcel,cell,outlet){
    const {x,y}=outlet,j=2*parcel;
    this.pos[j]=x;this.pos[j+1]=y;
    this.vel[j]=0;this.vel[j+1]=-2;
    this.lastOpen[parcel]=Math.floor(x)*NY+Math.floor(y);
    // The liquid stays in the solver. The glint makes individual drips visible.
    if(this.droplets.length<240){
      this.droplets.push({x:x*this.scale,y:this.sceneH-y*this.scale,
        vx:0,vy:36,life:.4,max:.4,size:2,age:0});
    }
    this.dampenRoute(cell,outlet);
  }
  bypassPosts(){
    const arrivals=new Set();
    const {pos,vel,solid,bed,ground}=this;
    const waterline=(x,y)=>{
      while(y<NY-2&&this.sampleFill(x,y+.5)>.3)y++;
      return y;
    };
    for(let i=0;i<this.count;i++){
      const j=2*i,x=Math.floor(pos[j]),y=Math.floor(pos[j+1]);
      const source=x*NY+y;
      if(!solid[source-1]||arrivals.has(source))continue;
      for(const dir of [-1,1]){
        const wall=x+dir;
        if(ground[bed[wall*NY+y]]!==2)continue;
        const height=waterline(x+.5,y);
        if(height<y+2)break;
        let far=wall;
        // One or two fluid cells cover a narrow masonry post. Wider
        // masonry and continuous earth still act as retaining walls.
        while(Math.abs(far-wall)<2&&ground[bed[far*NY+y]]===2)far+=dir;
        const k=far*NY+y;
        if(arrivals.has(k)||!this.open(far+.5,y+.5))continue;
        const otherHeight=waterline(far+.5,y);
        if(height-otherHeight<2)continue;
        arrivals.add(k);
        pos[j]=far+.5;pos[j+1]=y+.5;
        vel[j]=dir*2;vel[j+1]=0;
        this.lastOpen[i]=k;
        break;
      }
    }
    return arrivals.size>0;
  }
  drain(dt){
    // A lake can overflow, be breached or be pumped out. Only its own
    // remaining pool is protected, so a dry lake cannot shield another pit.
    for(const b of this.basins)b.surplus=-b.reserve;
    for(let i=0;i<this.count;i++){
      const x=this.pos[2*i],y=this.pos[2*i+1];
      const basin=this.basinAt(x,y);
      if(basin)basin.surplus++;
      const below=Math.floor(x)*NY+Math.floor(y)-1;
      if(!this.solid[below])continue;
      const cell=this.bed[below];
      if(cell<0||!this.ground[cell])continue;
      const patch=this.contact(cell);
      patch.parcel=i;
      patch.flow=Math.max(patch.flow,Math.abs(this.vel[2*i]));
    }
    const remove=[],drips=[],absorbed=[];
    const outlets=new Set();
    for(const [i,p] of this.contacts){
      if(p.mat!==this.ground[i]){this.contacts.delete(i);continue;}
      if(p.parcel<0){
        p.wet=Math.max(0,p.wet-dt*.055);
        p.credit=Math.max(0,p.credit-dt*.05);
        if(!p.wet&&!p.credit)this.contacts.delete(i);
        continue;
      }
      const type=terrainTypes[p.mat];
      const basin=this.basinAt(this.pos[2*p.parcel],this.pos[2*p.parcel+1]);
      this.soak(i,p,dt*.22);
      // Only moving water scours the bed. Quiet lake floors stay intact.
      if(type&&p.flow>2)p.wear+=type.erosion*dt*Math.min(3,(p.flow-2)*.25);
      if(!basin||basin.surplus>0){
        const j=2*p.parcel;
        const underRoof=this.covered[Math.floor(this.pos[j])*NY+Math.floor(this.pos[j+1])];
        const route=type&&this.seepRoute(i);
        const outlet=route?.x!==undefined?route:null;
        const trapped=route?.trap===undefined?0:this.contacts.get(route.trap)?.wet??0;
        // Underground pools dry slowly. A saturated route into another
        // cavity carries real water instead of losing it to absorption.
        const pores=.85+.3*((i*73)%101)/100;
        const intake=(type?.intake??0)*(1-.48*p.wet);
        if(!outlet||p.wet>=.68){
          p.credit+=dt*pores*(outlet?(intake+.06)/(1+outlet.resistance*.025):
            (.032+intake)*(underRoof?.22:1)*(1-.55*trapped));
        }
        if(p.credit>=1){
          const key=outlet&&Math.floor(outlet.x)*NY+Math.floor(outlet.y);
          const canDrip=outlet&&!outlets.has(key)&&this.sampleFill(outlet.x,outlet.y)<.72;
          if(!outlet){
            remove.push(p.parcel);
            if(route&&p.wet>=.68)absorbed.push({cell:i,route});
          }
          else if(canDrip){
            drips.push({parcel:p.parcel,cell:i,outlet});
            outlets.add(key);
          }
          if(!outlet||canDrip){
            p.credit=outlet?0:p.credit-1;
            if(basin)basin.surplus--;
          }else p.credit=1;
        }
      }
      p.parcel=-1;p.flow=0;
    }
    for(const {cell,route} of absorbed)this.dampenRoute(cell,route);
    for(const {parcel,cell,outlet} of drips)this.moveSeep(parcel,cell,outlet);
    // Swap from the tail in descending order so saved indices stay valid.
    remove.sort((a,b)=>b-a);
    for(const i of remove)this.removeParcel(i);
    const bypassed=this.bypassPosts();
    if(remove.length||drips.length||bypassed){
      this.rebuild();this.wake();
    }
  }
  evaporate(x,y,radius,limit){
    const gx=x/this.scale,gy=(this.sceneH-y)/this.scale,r=radius/this.scale;
    let removed=0;
    for(let i=0;i<this.count&&removed<limit;){
      const j=i*2,dx=this.pos[j]-gx,dy=this.pos[j+1]-gy;
      // Local area, not a lake-wide drain or a screen-space effect.
      if(dx*dx+dy*dy*2.4>r*r){i++;continue;}
      this.removeParcel(i);
      removed++;
    }
    if(removed){this.rebuild();this.wake();}
    return removed;
  }
  chipSplash(x,y,side){
    for(let i=0;i<3&&this.droplets.length<240;i++){
      const life=.27+i*.08;
      this.droplets.push({x,y:y-2,vx:side*21+(i-1)*29,vy:-45-i*18,life,max:life,size:2,age:0});
    }
  }
  burst(x,y,r,random=Math.random){
    if(!this.count)return 0;
    const gx=x/this.scale,gy=(this.sceneH-y)/this.scale;
    const strength=100*clamp((r/(this.scale*28))**(1/.85),.40,1);
    const surface=this.nearSurface(x,y,r);
    const moved=burst(this,gx,gy,strength);
    if(moved){
      this.collide();this.rebuild();this.wake();
      if(surface.length)this.throwSpray(surface,x,r,moved,random);
    }
    return moved;
  }
  nearSurface(x,y,r){
    const points=[],reach=r*.76;
    for(let dx=-reach;dx<=reach;dx+=this.scale*.65){
      const px=x+dx;
      if(px<0||px>=this.sceneW)continue;
      const edge=Math.sqrt(reach*reach-dx*dx);
      for(let py=y-edge;py<=y+edge;py+=this.scale*.42){
        if(this.at(px,py)<.43||this.at(px,py-6)>.18||!this.open(px/this.scale,(this.sceneH-py+4)/this.scale,.1))continue;
        points.push({x:px,y:py-4});break;
      }
    }
    return points;
  }
  throwSpray(surface,x,r,moved,random){
    // A small, separate visual spray layer. It does not add or remove liquid parcels.
    const n=Math.min(88,20+Math.round(moved*.55));
    for(let i=0;i<n&&this.droplets.length<240;i++){
      const source=surface[Math.floor(random()*surface.length)],dx=source.x-x;
      const spread=random(),out=Math.sign(dx||random()-.5),power=clamp(r/80,.52,1.38);
      const life=.55+random()*.85;
      this.droplets.push({x:source.x,y:source.y,vx:(out*(30+spread*114)+(random()-.5)*89)*power,
        vy:-(67+random()*141)*(1-.34*spread)*power,life,max:life,size:random()<.73?2:3.4,age:0});
    }
  }
  moveSpray(dt){
    const gravity=325;
    let n=0;
    for(const p of this.droplets){
      p.life-=dt;p.age+=dt;
      if(p.life<=0)continue;
      const x=p.x+p.vx*dt,y=p.y+p.vy*dt;
      p.vy+=gravity*dt;p.vx*=1-.55*dt;
      if(x<0||x>=this.sceneW||y>=this.sceneH||p.age>.08&&!this.open(x/this.scale,(this.sceneH-y)/this.scale,.04)||
          p.age>.12&&p.vy>0&&this.at(x,y)>.45)continue;
      p.x=x;p.y=y;this.droplets[n++]=p;
    }
    this.droplets.length=n;
  }
  track(x,y,vx){
    if(!vx||this.at(x,y)<.18)return;
    this.stir(x/this.scale,(this.sceneH-y)/this.scale,vx/this.scale,2,STEP,4.4);
    this.wake();
  }
  update(dt){
    if(this.droplets.length)this.moveSpray(dt);
    this.drainClock+=dt;
    if(this.drainClock>=.25){
      this.drainClock-=.25;
      this.drain(.25);
    }
    if(!this.awake)return;
    this.clock+=dt;
    if(this.clock<STEP-1e-8)return;
    this.clock=Math.max(0,this.clock-STEP);
    this.step();this.rebuild();
    let sum=0;
    for(let i=0;i<this.count*2;i++)sum+=this.vel[i]*this.vel[i];
    this.idle=sum/Math.max(1,this.count)<1.1?this.idle+STEP:0;
    if(this.idle>1)this.awake=false;
  }
}
