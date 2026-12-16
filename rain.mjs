import {W,H,clamp,seeded} from './physics.mjs?v=61';

const fade=x=>{const t=clamp(x,0,1);return t*t*(3-2*t);};
const COVERAGE=W*.57,SKY_TILE=256;
const coverage=(x,core)=>1-fade((Math.abs(x-core)/W-.48)/.09);
// Showers build, pass and clear. Only a sample of the visible drops is a
// liquid parcel; this keeps rainfall from dominating the Sloshbox solver.
export class Rain {
  constructor(seed){
    const r=this.r=seeded(seed^0x6bb9b2);
    this.mode='auto';this.severity=1;
    this.time=0;this.next=2.5;this.started=-Infinity;this.duration=12+r()*5;
    this.center=W*(.47+(r()-.5)*.22);this.wind=0;this.rate=0;this.credit=0;
    this.skySeed=seed^0x789bf1;this.skyDrift=0;
    this.drops=[];this.rings=[];this.inflow=[];this.batch=0;this.massCredit=0;
  }
  setOverride(mode,severity){
    this.mode=mode;
    this.severity=Number.isFinite(severity)?clamp(severity,.5,4):1;
  }
  step(arena,dt){
    this.time+=dt;this.wind+=(arena.wind-this.wind)*(1-Math.exp(-dt*1.6));
    this.skyDrift+=this.wind*14*dt;
    if(this.time>=this.next){
      this.started=this.time;this.duration=12+this.r()*5;
      this.center=W*(.5+(this.r()-.5)*.22);
      this.next=this.time+this.duration+11+this.r()*15;
    }
    const age=this.time-this.started,r=this.r;
    const naturalRate=fade(age/2.6)*fade((this.duration-age)/4);
    this.rate=this.mode==='storm'?this.severity:this.mode==='dry'?0:naturalRate*this.severity;
    const core=this.core();
    // Cap visible droplets independently from the actual volume of rain.
    const visualRate=Math.min(this.rate,1.35);
    this.credit+=visualRate*245*dt;
    while(this.credit>=1){
      this.credit--;
      if(this.drops.length>=320)break;
      const x=core+(r()-.5)*W*1.12;
      this.drops.push({x,y:-8-r()*35,vx:this.wind*14,vy:335+r()*220,shade:.16+r()*.32,mass:this.rate/visualRate});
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
        if(!wet)arena.water.rainHit(x,y,d.mass);
        if(r()<.24&&this.rings.length<100)this.rings.push({x,y:y-1,wet,age:0});
        this.massCredit+=.115*d.mass;
        while(this.massCredit>=1){this.massCredit-=1;this.inflow.push({x,y});}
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
  core(){
    return this.mode==='storm'?W*.5:this.center+this.wind*(this.time-this.started)*1.9;
  }
  at(x){
    return this.rate?this.rate*coverage(x,this.core()):0;
  }
  paintUpperSky(ctx,view,reduced){
    if(!this.rate||view.y>=-8)return;
    const core=this.core(),wind=this.wind*14;
    const left=Math.max(view.x-20,core-COVERAGE),right=Math.min(view.x+view.w+20,core+COVERAGE);
    const top=view.y,bottom=Math.min(-8,view.y+view.h+16);
    if(left>=right)return;
    const firstColumn=Math.floor((left-this.skyDrift)/SKY_TILE),lastColumn=Math.floor((right-this.skyDrift)/SKY_TILE);
    const density=Math.min(1,this.rate/1.35);
    // Sample only visible tiles. These streaks join the falling drops near
    // their spawn height and have no effect on the water simulation.
    for(const speed of [380,495]){
      const fall=this.time*speed,k=reduced?.010:.025;
      const firstRow=Math.floor((top-fall)/SKY_TILE),lastRow=Math.floor((bottom-fall)/SKY_TILE);
      ctx.globalAlpha=(reduced?.15:.29)+(speed===495?.05:0);
      ctx.beginPath();
      for(let row=firstRow;row<=lastRow;row++)for(let col=firstColumn;col<=lastColumn;col++){
        const r=seeded(this.skySeed^Math.imul(col,0x77c137)^Math.imul(row,0x592877)^speed);
        for(let i=0;i<8;i++){
          const x=(col+r())*SKY_TILE+this.skyDrift,y=(row+r())*SKY_TILE+fall;
          const visible=r()<density;
          if(!visible||x<left||x>right||y<top||y>bottom)continue;
          const length=k*coverage(x,core)*fade((-8-y)/35);
          ctx.moveTo(x,y);ctx.lineTo(x-wind*length,y-speed*length);
        }
      }
      ctx.stroke();
    }
  }
  paint(ctx,view,reduced=false){
    ctx.save();ctx.lineWidth=Math.max(1,.7/view.scale);ctx.strokeStyle='#b6ddea';
    this.paintUpperSky(ctx,view,reduced);
    const k=reduced?.010:.025;
    for(const d of this.drops){
      if(d.y<view.y||d.y>view.y+view.h+16||d.x<view.x-20||d.x>view.x+view.w+20)continue;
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
