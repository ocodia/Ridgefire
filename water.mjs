import {Fluid,NX,NY,STEP} from './sloshbox/solver.mjs?v=39';
import {burst} from './sloshbox/burst.mjs?v=39';

export const WATER_WIDTH=NX,WATER_HEIGHT=NY;
const SPACING=.65,PAD=.28;
const clamp=(x,min,max)=>Math.max(min,Math.min(max,x));

// Game coordinates point down; Sloshbox coordinates point up. Keep cells square.
export class Water extends Fluid {
  constructor(n,m,c,ground){
    super('empty');
    Object.assign(this,{sceneW:n*c,sceneH:m*c,n,m,c,ground,scale:n*c/NX,clock:0,rev:0,idle:0,awake:false});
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
    const pos=[];
    for(const [lo,hi,level] of this.seedAreas){
      const top=(this.sceneH-level)/this.scale+.52;
      for(let x=Math.max(1+PAD,lo/this.scale+.48);x<Math.min(NX-1-PAD,hi/this.scale-.2);x+=SPACING){
        let wet=false;
        // Start at the common waterline and stop at the first terrain cell.
        for(let y=top;y>1+PAD;y-=SPACING){
          if(!this.open(x,y)){if(wet)break;continue;}
          pos.push(x,y);wet=true;
        }
      }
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
    for(let x=0;x<NX;x++)for(let y=0;y<NY;y++){
      const col=Math.floor((x+.5)*scale/c),row=Math.floor((sceneH-(y+.5)*scale)/c);
      solid[x*NY+y]=x===0||x===NX-1||y===0||y===NY-1||row>=0&&row<m&&ground[row*n+col]?1:0;
    }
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
  evaporate(x,y,radius,limit){
    const gx=x/this.scale,gy=(this.sceneH-y)/this.scale,r=radius/this.scale;
    let removed=0;
    for(let i=0;i<this.count&&removed<limit;){
      const j=i*2,dx=this.pos[j]-gx,dy=this.pos[j+1]-gy;
      // Local area, not a lake-wide drain or a screen-space effect.
      if(dx*dx+dy*dy*2.4>r*r){i++;continue;}
      const tail=--this.count,last=tail*2;
      this.pos[j]=this.pos[last];this.pos[j+1]=this.pos[last+1];
      this.vel[j]=this.vel[last];this.vel[j+1]=this.vel[last+1];
      this.tag[i]=this.tag[tail];this.lastOpen[i]=this.lastOpen[tail];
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
