import {W,H,clamp,seeded} from './physics.mjs?v=39';

const fade=x=>{const t=clamp(x,0,1);return t*t*(3-2*t);};
// Showers build, pass and clear. Only a sample of the visible drops is a
// liquid parcel; this keeps rainfall from dominating the Sloshbox solver.
export class Rain {
  constructor(seed){
    const r=this.r=seeded(seed^0x6bb9b2);
    this.time=0;this.next=2.5;this.started=-Infinity;this.duration=12+r()*5;
    this.center=W*(.47+(r()-.5)*.22);this.wind=0;this.rate=0;this.credit=0;
    this.drops=[];this.rings=[];this.inflow=[];this.batch=0;this.massCredit=0;
  }
  step(arena,dt){
    this.time+=dt;this.wind+=(arena.wind-this.wind)*(1-Math.exp(-dt*1.6));
    if(this.time>=this.next){
      this.started=this.time;this.duration=12+this.r()*5;
      this.center=W*(.5+(this.r()-.5)*.22);
      this.next=this.time+this.duration+11+this.r()*15;
    }
    const age=this.time-this.started,r=this.r;
    this.rate=fade(age/2.6)*fade((this.duration-age)/4);
    this.credit+=this.rate*245*dt;
    while(this.credit>=1){
      this.credit--;
      if(this.drops.length>=320)break;
      const x=this.center+(r()-.5)*W*1.12+this.wind*age*1.9;
      this.drops.push({x,y:-8-r()*35,vx:this.wind*14,vy:335+r()*220,shade:.16+r()*.32});
    }
    let live=0;
    for(const d of this.drops){
      d.vx+=(this.wind*14-d.vx)*Math.min(1,3.5*dt);
      const dx=d.vx*dt,dy=d.vy*dt;
      const n=Math.max(1,Math.ceil(dy/3));
      let hit=false;
      for(let i=1;i<=n;i++){
        const x=d.x+dx*i/n,y=d.y+dy*i/n;
        if(y<0||x<2||x>=W-2)continue;
        const wet=arena.water.at(x,y)>.35;
        if(!wet&&!arena.solid(x,y))continue;
        hit=true;
        if(r()<.24&&this.rings.length<100)this.rings.push({x,y:y-1,wet,age:0});
        this.massCredit+=.115;
        if(this.massCredit>=1){this.massCredit-=1;this.inflow.push({x,y});}
        break;
      }
      if(!hit&&d.y+dy<H&&d.x+dx>-150&&d.x+dx<W+150){
        d.x+=dx;d.y+=dy;this.drops[live++]=d;
      }
    }
    this.drops.length=live;
    live=0;
    for(const p of this.rings){p.age+=dt;if(p.age<.23)this.rings[live++]=p;}
    this.rings.length=live;
    this.batch+=dt;
    if(this.batch>=.25){
      this.batch-=.25;
      if(this.inflow.length){arena.water.addRain(this.inflow);this.inflow.length=0;}
    }
  }
  at(x){
    const core=this.center+this.wind*(this.time-this.started)*1.9;
    if(!this.rate)return 0;
    return this.rate*(1-fade((Math.abs(x-core)/W-.48)/.09));
  }
  paint(ctx,reduced=false){
    ctx.save();ctx.lineWidth=1;ctx.strokeStyle='#b6ddea';
    for(const d of this.drops){
      const k=reduced?.010:.025;
      ctx.globalAlpha=d.shade*(reduced?.55:1);ctx.beginPath();
      ctx.moveTo(Math.round(d.x),Math.round(d.y));
      ctx.lineTo(Math.round(d.x-d.vx*k),Math.round(d.y-d.vy*k));ctx.stroke();
    }
    for(const p of this.rings){
      const t=p.age/.23;
      ctx.globalAlpha=(1-t)*(p.wet?.62:.42);
      if(p.wet){ctx.beginPath();ctx.ellipse(p.x,p.y,1+t*8,.6+t*1.55,0,0,Math.PI*2);ctx.stroke();}
      else{ctx.fillStyle='#add1d9';ctx.fillRect(Math.round(p.x-2-t*3),Math.round(p.y-t*4),2,1);ctx.fillRect(Math.round(p.x+2+t*3),Math.round(p.y-t*4),1,1);}
    }
    ctx.restore();
  }
}
