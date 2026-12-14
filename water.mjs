export class Water {
  constructor(n,m,c,ground){
    Object.assign(this,{n,m,c,ground});
    this.fill=new Float32Array(n*m);
    this.spray=[];this.pending=[];this.rev=0;this.clock=0;this.active=0;
  }
  pool(left,right,level){
    for(let x=left;x<=right;x++)for(let y=level;y<this.m;y++){
      const i=y*this.n+x;
      if(this.ground[i])break;
      this.fill[i]=1;
    }
    this.rev++;
  }
  at(x,y){
    const i=Math.floor(x/this.c),j=Math.floor(y/this.c);
    return i>=0&&i<this.n&&j>=0&&j<this.m&&!this.ground[j*this.n+i]?this.fill[j*this.n+i]:0;
  }
  get volume(){
    return this.fill.reduce((a,b)=>a+b,0)+this.spray.reduce((a,b)=>a+b.mass,0)+this.pending.reduce((a,b)=>a+b.mass,0);
  }
  // Give displaced volume a free cell, prioritising a return to the same column.
  deposit(x,y,mass){
    const c=this.c,n=this.n,m=this.m,g=this.ground,w=this.fill;
    x=Math.min(n-1,Math.max(0,Math.floor(x/c)));y=Math.min(m-1,Math.max(0,Math.floor(y/c)));
    for(let k=0;k<9&&mass>0;k++){
      for(const i of k?[x-k,x+k]:[x]){
        if(i<0||i>=n)continue;
        for(let j=y;j>=0&&mass>0;j--){
          const p=j*n+i;
          if(g[p])continue;
          const put=Math.min(mass,Math.max(0,1-w[p]));
          w[p]+=put;mass-=put;
          if(put)this.rev++;
        }
      }
    }
    if(mass>1e-7)this.pending.push({x:x*c,y:y*c,mass});
  }
  terrainChanged(){
    this.active=5;
    const w=this.fill,g=this.ground;
    const displaced=this.pending.splice(0);
    for(let i=0;i<w.length;i++)if(g[i]&&w[i]>0){
      displaced.push({x:(i%this.n)*this.c,y:Math.floor(i/this.n)*this.c,mass:w[i]});w[i]=0;
    }
    for(const p of displaced)this.deposit(p.x,p.y,p.mass);
    this.rev++;
  }
  burst(x,y,r,rand){
    const c=this.c,n=this.n,m=this.m,w=this.fill;
    let lifted=0;
    for(let j=Math.max(0,Math.floor((y-r)/c));j<Math.min(m,1+Math.floor((y+r)/c));j++){
      for(let i=Math.max(0,Math.floor((x-r)/c));i<Math.min(n,1+Math.floor((x+r)/c));i++){
        const p=j*n+i,px=(i+.5)*c,py=(j+.5)*c,dx=px-x,dy=py-y,d=Math.hypot(dx,dy);
        if(w[p]<.015||d>=r)continue;
        const k=1-d/r,mass=w[p]*(.22+.73*k), vx=(dx/Math.max(4,d))*(75+120*k)+(rand()-.5)*42,
          vy=-45-160*k-Math.max(0,-dy)*.7+rand()*30;
        w[p]-=mass;lifted+=mass;
        if(this.spray.length<520)this.spray.push({x:px,y:py,vx,vy,mass,age:0});
        else this.pending.push({x:px,y:py,mass});
      }
    }
    this.active=5;if(lifted)this.rev++;
    return lifted;
  }
  step(dt,solid){
    let n=0;
    for(const p of this.spray){
      p.age+=dt;p.vy+=250*dt;
      const x=Math.min(this.n*this.c-.1,Math.max(0,p.x+p.vx*dt)),y=p.y+p.vy*dt;
      if(x===0||x>=this.n*this.c-.11)p.vx*=-.45;
      if(y>=this.m*this.c||solid(x,y)||(p.age>.19&&p.vy>0&&this.at(x,y)>.74)||p.age>3.5){
        this.deposit(p.x,p.y,p.mass);this.active=5;continue;
      }
      p.x=x;p.y=y;this.spray[n++]=p;
    }
    this.spray.length=n;
    this.clock+=dt;
    if(this.clock<1/30)return;
    this.clock-=1/30;
    if(this.active<=0)return;
    this.active-=1/30;
    if(this.pending.length){const old=this.pending.splice(0);for(const p of old)this.deposit(p.x,p.y,p.mass);}
    const w=this.fill,g=this.ground,cols=this.n,rows=this.m;
    let moved=0;
    // Two inexpensive local passes. Empty space below gets filled before sideways spreading.
    for(let i=w.length-cols-1;i>=0;i--){
      if(w[i]<.0001||g[i+cols])continue;
      const d=Math.min(w[i],1-w[i+cols]);
      if(d>.0001){w[i]-=d;w[i+cols]+=d;moved+=d;}
    }
    this.reverse=!this.reverse;
    for(let y=rows-1;y>=0;y--){
      for(let j=0;j<cols-1;j++){
        const x=this.reverse?cols-2-j:j,i=y*cols+x;
        const d=(w[i]-w[i+1])*.27;
        if(Math.abs(d)<.0001||g[i]||g[i+1])continue;
        w[i]-=d;w[i+1]+=d;moved+=Math.abs(d);
      }
    }
    if(moved>.001)this.rev++;
  }
}
