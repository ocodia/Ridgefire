import {Water} from './water.mjs';
export const W=1272,H=512,C=4,N=W/C,M=H/C,G=218;
export const DRIVE_SECONDS=3;
export const clamp=(v,a,b)=>Math.max(a,Math.min(v,b));
export const types={
  he:{name:'HE',radius:49,damage:75},
  dig:{name:'Digger',radius:43,damage:55},
  split:{name:'Split',radius:29,damage:39}
};
export function seeded(seed){
  let s=seed>>>0;
  return ()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296;};
}
export class Arena{
  constructor(seed, {water=true}={}){
    this.rand=seeded(seed); this.ground=new Uint8Array(N*M);

    this.chunks=[];this.dust=[];this.flashes=[];this.shots=[];this.smoke=[];this.wake=[];this.wreck=[];this.chips=[];
    this.water=new Water(N,M,C,this.ground);this.waterGroundRev=0;
    this.chipRandom=seeded(seed^0x5380c2);
    this.fx=seeded(seed^0xacef1238);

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
    if(water){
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
    this.water.finish();
    this.tanks=spawns.map((x,i)=>({x,y:this.surface(x)-8,vy:0,hp:100,i,angle:54,power:68,shell:'he',ammo:{dig:2,split:2},air:false,tilt:0}));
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
    const a=angle*Math.PI/180, dir=t.i?-1:1, vx=Math.cos(a)*dir,vy=-Math.sin(a),speed=65+power*5.05;
    return {x:t.x+vx*21,y:t.y-8+vy*21,vx:vx*speed,vy:vy*speed,type:t.shell,age:0,owner:t.i};
  }
  fire(){
    const t=this.tanks[this.player];
    if(this.phase!=='aim'||(t.shell!=='he'&&!t.ammo[t.shell]))return false;
    this.shots.push(this.launch(t));
    if(t.shell!=='he')t.ammo[t.shell]--;
    this.phase='shot';this.quiet=0;return true;
  }
  startDrive(){
    if(this.phase!=='aim')return false;
    this.phase='drive'; this.driveTime=DRIVE_SECONDS; this.driveDir=0; this.driveVx=0; this.quiet=0;
    return true;
  }
  steer(dir){
    if(this.phase==='drive')this.driveDir=Math.sign(dir);
  }
  endDrive(){
    if(this.phase!=='drive')return false;
    this.phase='rollout'; this.driveDir=0; this.quiet=0; return true;
  }
  driveTank(t,dt){
    if(this.phase==='drive'){
      this.driveTime=Math.max(0,this.driveTime-dt);
      if(this.driveTime<1e-6)this.endDrive();
    }
    if(!t.hp){this.endDrive();this.driveVx=0;return;}
    const dir=this.driveDir;
    if(t.air){
      this.driveVx*=Math.max(0,1-dt*.85);
    }else{
      const l=this.surface(t.x-9,t.y+4),r=this.surface(t.x+9,t.y+4);
      const grade=Number.isFinite(l)&&Number.isFinite(r)?r-l:0;
      // Soft climbs slow the tracks. Steep slopes pull the tank downhill.
      const speed=clamp(90+dir*grade*1.9,38,105);
      const slip=Math.abs(grade)>22?Math.sign(grade)*39:0;
      const wet=this.water.at(t.x,t.y+3)>.23;
      const target=dir*speed*(wet?.34:1)+(this.phase==='drive'?slip:0);
      const change=(dir?370:480)*dt;
      this.driveVx+=clamp(target-this.driveVx,-change,change);
    }
    const vx=this.driveVx;
    if(!vx)return;
    const nx=clamp(t.x+vx*dt,-16,W+16), front=nx+Math.sign(vx)*12;
    const other=this.tanks[1-t.i];
    if(other.hp>0&&Math.abs(nx-other.x)<27&&Math.abs(nx-other.x)<Math.abs(t.x-other.x)&&Math.abs(t.y-other.y)<14){
      this.driveVx=0;return;
    }
    if(this.solid(front,t.y)||this.solid(front,t.y+5)){
      // The tracks can climb shallow steps, not crater walls or ceilings.
      const top=this.surface(front,t.y-10), lift=t.y+8-top;
      if(t.air||lift>11||this.solid(nx,t.y-19-lift)||this.solid(front,t.y-15-lift)){
        this.driveVx=0;return;
      }
      if(lift>0)t.y-=lift;
    }
    t.x=nx;this.water.track(nx,t.y+3,vx);
  }
  blast(x,y,type,secondary=false){
    const {radius,damage}=types[type], rad=secondary?radius*.76:radius;
    this.plume(x,y,secondary?11:26,rad, false);
    const rr=rad*rad;
    for(let j=Math.max(0,Math.floor((y-rad)/C));j<=Math.min(M-1,Math.floor((y+rad)/C));j++){
      for(let i=Math.max(0,Math.floor((x-rad)/C));i<=Math.min(N-1,Math.floor((x+rad)/C));i++){
        const cx=i*C+2,cy=j*C+2,dx=cx-x,dy=cy-y;
        if(dx*dx+dy*dy>rr||!this.ground[j*N+i])continue;
        this.ground[j*N+i]=0;
        if(this.dust.length<430&&this.rand()<.24)this.grit(cx,cy,dx*3,dy*2-45);
      }
    }
    this.terrainRev++;
    this.water.terrainChanged();this.waterGroundRev=this.terrainRev;
    this.water.burst(x,y,rad*1.8,this.fx);
    this.flashes.push({x,y,rad,life:.36});
    for(const t of this.tanks){
      if(t.hp<=0)continue;
      const d=Math.hypot(t.x-x,t.y-y);
      if(d<rad+18){
        const hp=t.hp;
        t.hp=Math.max(0,t.hp-Math.ceil(damage*(secondary?.59:1)*Math.max(.12,1-d/(rad+18))));
        if(!t.hp)this.breakTank(t,x,y);
        else this.chipTank(t,x,hp-t.hp);
      }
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
  breakTank(t,x=t.x,y=t.y){
    if(t.broken)return;
    t.broken=true;
    if(t.y>=H+8||t.x<0||t.x>=W)return;
    const r=this.fx;
    this.flashes.push({x:t.x,y:t.y,rad:28,life:.36});
    this.plume(t.x,t.y,27,29,true);
    this.water.burst(t.x,t.y,40,r);
    for(let i=0;i<18;i++){
      const dir=t.x-x,k=r();
      this.wreck.push({x:t.x+(r()-.5)*17,y:t.y-3-r()*7,vx:(r()-.5)*245+clamp(dir*1.8,-52,52),
        vy:-48-k*158,angle:r()*6.28,spin:(r()-.5)*13,w:3+r()*8,h:2+r()*5,
        colour:i%4===0?'#bdd4d5':i%3===0?'#344653':t.i?'#e97f9d':'#62c9bb',age:0,rest:false});
    }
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
      if(p.rest)continue;
      const wet=this.water.at(p.x,p.y)>.45;
      p.age+=dt;p.vy=(p.vy+G*(wet?.36:1)*dt)*Math.exp(-(wet?4:.13)*dt);
      if(wet)p.vx*=Math.exp(-4*dt);
      const x=clamp(p.x+p.vx*dt,2,W-2),y=p.y+p.vy*dt;
      if(!this.solid(x,p.y))p.x=x;
      else p.vx*=-.36;
      if(x<=2||x>=W-2)p.vx*=-.42;
      if(!this.solid(p.x,y+2))p.y=y;
      else if(p.vy>0){
        if(p.vy<27&&Math.abs(p.vx)<20){p.rest=true;p.vx=p.vy=0;}
        else {p.vy*=-.35;p.vx*=.62;p.spin*=.69;}
      }else p.vy=0;
      p.angle+=p.spin*dt;
      if(p.y>H+18){p.gone=true;p.rest=true;}
      if(p.age>6&&!p.rest){
        const floor=this.surface(p.x,p.y);
        if(Number.isFinite(floor))p.y=floor-3;
        else p.gone=true;
        p.rest=true;
      }
    }
  }
  grit(x,y,vx,vy){
    const r=this.rand;
    this.dust.push({x,y,vx:vx+(r()-.5)*124,vy:vy-r()*86,life:.48+r()*1.04,size:r()<.7?2:4});
  }
  detach(){
    const seen=new Uint8Array(N*M),q=new Int32Array(N*M);
    const g=this.ground;
    const fill=(start,tail=1)=>{
      let head=0;
      while(head<tail){
        const p=q[head++],x=p%N;
        const add=n=>{if(g[n]&&!seen[n]){seen[n]=1;q[tail++]=n;}};
        if(x>0)add(p-1);if(x<N-1)add(p+1);if(p>=N)add(p-N);if(p<(M-1)*N)add(p+N);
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
        const p=q[k],x=p%N,y=Math.floor(p/N);g[p]=0;cells.push([x*C,y*C]);
      }
      if(len>=4){
        const floor=new Map();
        for(const [x,y] of cells)floor.set(x,Math.max(y,floor.get(x)??-Infinity));
        this.chunks.push({cells,floor:[...floor],dy:0,vy:0});
      }else for(const [x,y] of cells)this.grit(x+2,y+2,0,0);
      this.terrainRev++;
    }
  }
  step(dt){
    if(this.phase==='over')return;
    this.updateEffects(dt);
    this.updateChips(dt);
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
      s.age+=dt;s.vx+=this.wind*5*dt;s.vy+=G*dt;s.x+=s.vx*dt;s.y+=s.vy*dt;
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
        if(this.water.at(x,y)>.40||this.solid(x,y)||this.tanks.some(t=>t.hp>0&&(t.i!==s.owner||s.age>.2)&&Math.hypot(t.x-x,t.y-4-y)<15)){
          this.blast(x,y,s.type);return [];
        }
      }
      if(s.type==='split'&&!s.child&&oldVy<0&&s.vy>=0)
        return [-66,0,66].map((v,i)=>({...s,child:true,vx:s.vx+v,vy:8+i*8}));
      return [s];
    });
    this.chunks=this.chunks.filter(p=>{
      p.vy+=G*dt;const next=p.dy+p.vy*dt;
      for(const [x,y] of p.floor){
        if(this.solid(x+2,y+3+next)){
          const offset=Math.floor(p.dy/C);
          for(const [cx,cy] of p.cells){
            const row=cy/C+offset;
            if(row>=0&&row<M)this.ground[row*N+cx/C]=1;
            if(this.dust.length<310&&this.rand()<.14)this.grit(cx,cy+p.dy,0,-20);
          }
          this.terrainRev++;return false;
        }
      }
      p.dy=next;
      for(const t of this.tanks){
        if(!t.hp||p.vy<95)continue;
        if(p.floor.some(([x,y])=>Math.abs(x+2-t.x)<10&&Math.abs(y+4+p.dy-(t.y-10))<3)){
          t.hp=Math.max(0,t.hp-23);t.vy+=50;
        }
      }
      return p.dy<H+32;
    });
    if(this.phase==='drive'||this.phase==='rollout')this.driveTank(this.tanks[this.player],dt);
    for(const t of this.tanks){
      if(t.hp<=0)continue;
      const floor=dx=>this.surface(t.x+dx,t.y+4);
      const driving=t.i===this.player&&(this.phase==='drive'||this.phase==='rollout');
      const span=driving?12:9, cushion=driving?0:4;
      const l=floor(-span),r=floor(span),mid=floor(0),land=Math.min(mid,l+cushion,r+cushion)-8;
      const wet=this.water.at(t.x,t.y+4)>.3;
      t.vy+=G*(wet?.54:1.43)*dt;
      if(wet)t.vy*=Math.exp(-3.5*dt);
      const y=t.y+t.vy*dt;
      if(y>=land){
        if(t.air&&t.vy>123)t.hp=Math.max(0,t.hp-Math.round((t.vy-105)*.19));
        t.air=false;t.vy=0;t.y=land;
        if(Number.isFinite(l)&&Number.isFinite(r)){
          t.tilt=.75*t.tilt+.25*clamp(Math.atan2(r-l,18),-.61,.61);
          if((this.phase==='shot'||this.phase==='rollout')&&Math.abs(r-l)>18)t.x=clamp(t.x+Math.sign(r-l)*46*dt,-16,W+16);
        }else if((this.phase==='shot'||this.phase==='rollout')&&!Number.isFinite(mid)){
          const slip=Number.isFinite(l)?1:Number.isFinite(r)?-1:0;
          t.x=clamp(t.x+slip*42*dt,-16,W+16);
        }
      }else{t.y=y;t.air=true;}
      if(t.y>H+32)t.hp=0;
    }
    for(const t of this.tanks)if(!t.hp)this.breakTank(t);
    if(this.waterGroundRev!==this.terrainRev){this.water.terrainChanged();this.waterGroundRev=this.terrainRev;}
    this.water.update(dt);
    if(this.phase==='drive'&&!this.tanks[this.player].hp)this.endDrive();
    if(this.phase==='shot'||this.phase==='rollout'){
      if(this.shots.length||this.chunks.length||this.wreck.some(p=>!p.rest)||this.tanks.some(t=>t.hp>0&&t.air)||(this.phase==='rollout'&&Math.abs(this.driveVx)>1))this.quiet=0;
      else this.quiet+=dt;
      if(this.quiet>.66){
        if(this.tanks.some(t=>t.hp<=0)){this.phase='over';return;}
        this.player=1-this.player;this.wind=this.nextWind(this.wind);this.phase='aim';
      }
    }
  }
}
