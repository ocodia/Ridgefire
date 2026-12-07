export const W=960,H=512,C=4,N=W/C,M=H/C,G=218;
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
  constructor(seed){
    this.rand=seeded(seed); this.ground=new Uint8Array(N*M);
    this.chunks=[];this.dust=[];this.flashes=[];this.shots=[];
    this.terrainRev=0;this.wind=this.nextWind();this.phase='aim';this.player=0;
    const r=this.rand, a=r()*6.28,b=r()*6.28,d=r()*6.28;
    const spawns=[115+r()*120,725+r()*120];
    for(let x=0;x<N;x++){
      const px=x*C;
      let y=305+53*Math.sin(px*.010+a)+23*Math.sin(px*.023+b)+12*Math.sin(px*.048+d);
      for(const s of spawns){
        const q=clamp((Math.abs(px-s)-16)/45,0,1);
        y=290+q*(y-290);
      }
      for(let j=Math.floor(y/C);j<M;j++)this.ground[j*N+x]=1;
    }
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
      const target=dir*speed+(this.phase==='drive'?slip:0);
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
    t.x=nx;
  }
  blast(x,y,type,secondary=false){
    const {radius,damage}=types[type], rad=secondary?radius*.76:radius;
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
    this.flashes.push({x,y,rad,life:.36});
    for(const t of this.tanks){
      if(t.hp<=0)continue;
      const d=Math.hypot(t.x-x,t.y-y);
      if(d<rad+18)t.hp=Math.max(0,t.hp-Math.ceil(damage*(secondary?.59:1)*Math.max(.12,1-d/(rad+18))));
    }
    if(type==='dig'&&!secondary)this.blast(x,y+39,'dig',true);
    else this.detach();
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
      if(s.x < -40||s.x>W+40||s.y>H+30||s.age>9)return [];
      const slices=Math.max(1,Math.ceil(Math.hypot(s.x-ox,s.y-oy)/2));
      for(let i=1;i<=slices;i++){
        const x=ox+(s.x-ox)*i/slices,y=oy+(s.y-oy)*i/slices;
        if(this.solid(x,y)||this.tanks.some(t=>t.hp>0&&(t.i!==s.owner||s.age>.2)&&Math.hypot(t.x-x,t.y-4-y)<15)){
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
      t.vy+=G*1.43*dt;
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
    if(this.phase==='drive'&&!this.tanks[this.player].hp)this.endDrive();
    if(this.phase==='shot'||this.phase==='rollout'){
      if(this.shots.length||this.chunks.length||this.tanks.some(t=>t.hp>0&&t.air)||(this.phase==='rollout'&&Math.abs(this.driveVx)>1))this.quiet=0;
      else this.quiet+=dt;
      if(this.quiet>.66){
        if(this.tanks.some(t=>t.hp<=0)){this.phase='over';return;}
        this.player=1-this.player;this.wind=this.nextWind(this.wind);this.phase='aim';
      }
    }
  }
}
