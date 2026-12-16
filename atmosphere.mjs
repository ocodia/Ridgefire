import {W,H,clamp,seeded} from './physics.mjs?v=58';

const CELL=6,NX=Math.ceil(W/CELL),NY=Math.ceil(H/CELL),SIZE=NX*NY,DT=1/30;
const field=()=>new Float32Array(SIZE);
const lerp=(a,b,t)=>a+(b-a)*t;

// CPU adaptation of Sloshbox Hot Drop's air.wgsl: transport density and
// temperature with the air, apply buoyancy, then project velocity with pressure.
// This is a visual atmosphere; Ridgefire's game rules are unchanged.
export class Vapour {
  constructor(){
    [this.u,this.v,this.d,this.heat,this.au,this.av,this.ad,this.ah,this.pressure,this.next,this.div]=Array.from({length:11},field);
    this.solid=new Uint8Array(SIZE);
  }
  deposit(x,y,density,heat=0,u=0,v=0,r=1.45){
    const x0=Math.max(1,Math.ceil(x-r)),x1=Math.min(NX-2,Math.floor(x+r));
    const y0=Math.max(1,Math.ceil(y-r)),y1=Math.min(NY-2,Math.floor(y+r)),rr=r*r;
    for(let j=y0;j<=y1;j++)for(let i=x0;i<=x1;i++){
      const k=j*NX+i,q=1-((i-x)**2+(j-y)**2)/rr;
      if(q<=0||this.solid[k])continue;
      this.d[k]=Math.min(4,this.d[k]+density*q);
      this.heat[k]=Math.min(3,this.heat[k]+heat*q);
      this.u[k]+=u*q;this.v[k]+=v*q;
    }
  }
  step(wind,time,eddies=[]){
    const {u,v,d,heat,au,av,ad,ah,solid,div}=this;
    let p=this.pressure,q=this.next;
    for(let y=1;y<NY-1;y++){
      let k=y*NX+1;
      for(let x=1;x<NX-1;x++,k++){
        if(solid[k]){au[k]=av[k]=ad[k]=ah[k]=0;continue;}
        const bx=clamp(x-u[k]*DT,0,NX-1.001),by=clamp(y-v[k]*DT,0,NY-1.001);
        const i=Math.floor(bx),j=Math.floor(by),f=bx-i,g=by-j,l=j*NX+i;
        const a=(1-f)*(1-g)*!solid[l],b=f*(1-g)*!solid[l+1],
          c=(1-f)*g*!solid[l+NX],e=f*g*!solid[l+NX+1];
        const w=1-a-b-c-e;
        const sd=d[l]*a+d[l+1]*b+d[l+NX]*c+d[l+NX+1]*e+d[k]*w;
        const sh=heat[l]*a+heat[l+1]*b+heat[l+NX]*c+heat[l+NX+1]*e+heat[k]*w;
        const su=u[l]*a+u[l+1]*b+u[l+NX]*c+u[l+NX+1]*e+u[k]*w;
        const sv=v[l]*a+v[l+1]*b+v[l+NX]*c+v[l+NX+1]*e+v[k]*w;
        const ambient=wind*(.95+.42*(1-y/NY));
        const eddy=Math.sin(x*.22+y*.15+time*1.4);
        ad[k]=sd*(y===1?.78:.981);ah[k]=sh*.971;
        au[k]=clamp(lerp(su,ambient,.061)+eddy*sd*.22,-26,26);
        av[k]=clamp(sv*.966-(sd*4.3+sh*17)*DT+Math.sin(y*.19-x*.31+time)*sd*.14,-28,22);
      }
    }
    // Short-lived counter-rotating cells roll the plume edges into curls.
    // Project these visual impulses with the rest of the flow.
    for(const e of eddies){
      const r=e.r,rr=r*r;
      for(let y=Math.max(1,Math.ceil(e.y-r));y<=Math.min(NY-2,Math.floor(e.y+r));y++)
        for(let x=Math.max(1,Math.ceil(e.x-r));x<=Math.min(NX-2,Math.floor(e.x+r));x++){
          const k=y*NX+x,dx=x-e.x,dy=y-e.y,f=1-(dx*dx+dy*dy)/rr;
          if(solid[k]||f<=0)continue;
          au[k]-=dy*f*e.spin;av[k]+=dx*f*e.spin;
        }
    }
    for(let k=NX+1;k<SIZE-NX-1;k++){
      div[k]=solid[k]?0:.5*((solid[k+1]?0:au[k+1])-(solid[k-1]?0:au[k-1])+(solid[k+NX]?0:av[k+NX])-(solid[k-NX]?0:av[k-NX]));
    }
    p.fill(0);
    for(let n=0;n<8;n++){
      for(let k=NX+1;k<SIZE-NX-1;k++){
        const pc=p[k];
        q[k]=solid[k]?0:((solid[k+1]?pc:p[k+1])+(solid[k-1]?pc:p[k-1])+
          (solid[k+NX]?pc:p[k+NX])+(solid[k-NX]?pc:p[k-NX])-div[k])*.25;
      }
      [p,q]=[q,p];
    }
    for(let k=NX+1;k<SIZE-NX-1;k++){
      if(solid[k]){u[k]=v[k]=d[k]=heat[k]=0;continue;}
      const pc=p[k],right=solid[k+1],left=solid[k-1],down=solid[k+NX],up=solid[k-NX];
      let a=au[k]-.5*((right?pc:p[k+1])-(left?pc:p[k-1]));
      let b=av[k]-.5*((down?pc:p[k+NX])-(up?pc:p[k-NX]));
      if(right&&a>0||left&&a<0)a=0;
      if(down&&b>0||up&&b<0)b=0;
      u[k]=a;v[k]=b;d[k]=ad[k];heat[k]=ah[k];
    }
  }
}
export class Atmosphere {
  constructor(seed,wind,gpu=null){
    this.gpu=gpu;this.air=gpu??new Vapour();this.wind=wind;this.time=0;this.rev=-1;this.wetRev=-1;this.nextFog=3;
    this.rock=new Uint8Array(SIZE);this.seen=new WeakSet();this.positions=new WeakMap();this.plumes=[];this.eddies=[];
    this.random=seeded(seed^0x61a5eda);this.updated=false;
    if(gpu)return;
    this.canvas=document.createElement('canvas');this.canvas.width=NX;this.canvas.height=NY;
    this.ctx=this.canvas.getContext('2d');this.image=this.ctx.createImageData(NX,NY);
    this.rock.fill(1);this.air.solid.fill(1);
  }
  airMask(arena){
    if(this.gpu){this.gpu.sync(arena);return;}
    const changed=this.rev!==arena.terrainRev;
    if(changed){
      for(let y=1;y<NY-1;y++)for(let x=1;x<NX-1;x++){
        this.rock[y*NX+x]=Number(arena.solid((x+.5)*CELL,(y+.5)*CELL));
      }
      this.rev=arena.terrainRev;
    }
    if(changed||this.wetRev!==arena.water.rev){
      for(let y=1;y<NY-1;y++)for(let x=1;x<NX-1;x++){
        const k=y*NX+x;
        this.air.solid[k]=this.rock[k]||arena.water.at((x+.5)*CELL,(y+.5)*CELL)>.40?1:0;
      }
      this.wetRev=arena.water.rev;
    }
  }
  openY(x,y){
    const i=clamp(Math.round(x),1,NX-2);
    for(let j=clamp(Math.round(y),1,NY-2);j>=1;j--)if(!(this.gpu?this.gpu.isSolid(i,j):this.air.solid[j*NX+i]))return j;
    return 1;
  }
  step(arena){
    this.time+=DT;this.wind=lerp(this.wind,arena.wind,.08);
    this.airMask(arena);
    const r=this.random,air=this.air;
    for(const f of arena.flashes)if(!this.seen.has(f)){
      this.seen.add(f);
      const x=f.x/CELL-.5,y=this.openY(x,f.y/CELL-.5);
      this.plumes.push({x,y,age:0,radius:clamp(f.rad/CELL*.23,1.55,2.8)});
      const polarity=r()<.5?-1:1;
      for(const sign of [-1,1])
        this.eddies.push({x:x+sign*3.8,y:y-4,r:6+r()*3,spin:sign*polarity*(.30+r()*.23),age:0});
    }
    if(this.time>=this.nextFog&&Math.abs(this.wind)>1){
      const x=NX*(this.wind>0?.16+r()*.29:.55+r()*.29);
      const y=this.openY(x,NY-2);
      if(y>8)this.plumes.push({x,y:y-3,age:0,radius:2.8+r()*.7,fog:true});
      this.nextFog=this.time+8+r()*8;
    }
    for(const p of this.plumes){
      const spread=p.fog?9:3.15,dir=p.fog?Math.sign(this.wind):1;
      const x=p.x+(r()-.5)*spread+dir*p.age*(p.fog?7:1.25);
      const y=Math.min(p.y-(p.fog?1:r()*3.5),this.openY(x,p.y));
      const strength=(p.fog?.095:.57)*Math.exp(-p.age*(p.fog?.28:2.4));
      air.deposit(x,y,strength,p.fog?.006:strength*.67,(r()-.5)*strength*5,-strength*2,p.radius);
      p.age+=DT;
    }
    this.plumes=this.plumes.filter(p=>p.age<(p.fog?2.6:1));
    for(const s of arena.shots){
      const x=s.x/CELL-.5,y=s.y/CELL-.5,last=this.positions.get(s)??[x,y];
      this.positions.set(s,[x,y]);
      const length=Math.hypot(x-last[0],y-last[1]),count=Math.min(12,Math.max(1,Math.ceil(length*1.8)));
      for(let i=0;i<count;i++){
        const t=(i+.5)/count,ax=lerp(last[0],x,t),ay=lerp(last[1],y,t);
        if(ax<1||ay<1||ax>NX-2||ay>NY-2)continue;
        air.deposit(ax,ay,.29/count+.065,.095/count,clamp(s.vx*.012,-2.8,2.8)/count,clamp(s.vy*.009,-2.8,2.8)/count,1.35);
      }
    }
    // Cool smoke keeps rising after the little flames are gone. Both
    // renderers use the same velocity and terrain/water mask.
    for(const f of arena.craterEmbers??[]){
      const x=f.x/CELL-.5,y=this.openY(x,(f.y-6)/CELL);
      const remaining=f.life/f.max,strength=.28*remaining;
      air.deposit(x+(r()-.5)*.85,y,strength,.095*remaining,this.wind*.075,-.75,1.6);
    }
    for(const t of arena.tanks??[]){
      if(t.kind!=='tank'||!t.hp||t.broken||t.submerged||t.carriedBy!=null||!(t.engineExhaust>.015))continue;
      const x=(t.x-t.facing*9)/CELL-.5;
      const y=this.openY(x,((t.rideY??t.y)-10)/CELL-.5);
      const exhaust=t.engineExhaust;
      air.deposit(x+(r()-.5)*.8,y,.72*exhaust,.13*exhaust,
        this.wind*.075-t.facing*.22,-.85*exhaust,1.55+exhaust*.6);
    }
    for(const e of arena.evaporators??[]){
      if(e.steam<.025)continue;
      const x=e.x/CELL-.5,y=this.openY(x,e.vent/CELL);
      air.deposit(x+(r()-.5)*.9,y,.93*e.steam,.1*e.steam,this.wind*.09,-2.2,2.4);
      air.deposit(x+(r()-.5)*2.2,y-1,.44*e.steam,.04*e.steam,this.wind*.08,-1.8,1.9);
    }
    for(const f of arena.fireEffects?.()??arena.fires??[]){
      const x=f.x/CELL-.5,y=f.timber?(f.y+7)/CELL:this.openY(x,(f.y-8)/CELL);
      if(f.fuel>.04)air.deposit(x,y,.085*f.fuel,.14*f.fuel,this.wind*.05,-1.5,1.55);
    }
    for(const e of this.eddies){e.x+=this.wind*.85*DT;e.y-=5*DT;e.age+=DT;e.spin*=.971;}
    this.eddies=this.eddies.filter(e=>e.age<2);
    air.step(this.wind,this.time,this.eddies);this.updated=true;
  }
  paint(ctx){
    if(this.updated){
      const data=this.image.data,{d,heat}=this.air;
      for(let k=0,j=0;k<SIZE;k++,j+=4){
        const density=d[k];
        const alpha=Math.min(.82,Math.sqrt(Math.max(0,density-.011))*.73);
        const warm=Math.min(1,heat[k]*1.12);
        data[j]=143+78*warm;data[j+1]=167+22*warm;data[j+2]=190+14*warm;
        data[j+3]=Math.round(alpha*32)*255/32;
      }
      this.ctx.putImageData(this.image,0,0);this.updated=false;
    }
    ctx.save();ctx.imageSmoothingEnabled=false;ctx.drawImage(this.canvas,0,0,W,NY*CELL);ctx.restore();
  }
}
export const vapourGrid={width:NX,height:NY,dt:DT};
