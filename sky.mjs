import {W,clamp,seeded} from './physics.mjs?v=61';

export const skyDrift=(wind,depth)=>wind*(depth===0?1.6:3.1);
const wrap=(n,p)=>((n%p)+p)%p;
const fade=t=>t*t*(3-2*t);
const lerp=(a,b,t)=>a+(b-a)*t;

function noise(seed,nx,ny){
  const r=seeded(seed), values=Float32Array.from({length:nx*ny},r);
  return (u,v)=>{
    const x=wrap(u,1)*nx,y=clamp(v,0,1)*(ny-1);
    const i=Math.floor(x),j=Math.min(ny-2,Math.floor(y)),i1=(i+1)%nx;
    const f=fade(x-i),g=fade(y-j);
    return lerp(lerp(values[j*nx+i],values[j*nx+i1],f),lerp(values[(j+1)*nx+i],values[(j+1)*nx+i1],f),g);
  };
}
export function bankDensity(seed,depth){
  const warp=noise(seed^0x14bd,13,5),cover=noise(seed^0x55ee,17,4);
  const shape=noise(seed^0xa373,35,7),detail=noise(seed^0x8bd1,101,13);
  return (u,v,time=0)=>{
    // Fold the edges of a continuous density field instead of stamping clouds.
    const phase=time*(depth===0?.72:1);
    const w=warp(u+phase*.0028,v)-.5, vv=v+w*.38;
    const shear=phase*.00065*(v-.5);
    const curl=(warp(u-phase*.00125,vv)-.5)*.010;
    const ribbon=Math.max(0,1-Math.abs(vv-.5)*2.05);
    const raw=cover(u+w*.011,v)*.57+shape(u+w*.023+shear+curl,vv)*.31+detail(u+w*.013+2*shear-phase*.0019,vv)*.12;
    const edge=clamp(Math.min(v,1-v)*7,0,1);
    return clamp((raw-(depth===0?.44:.46))*3.25,0,1)*ribbon**.7*edge;
  };
}
const PERIOD=W*4,CELL=4,PAD=16,PIXELS=Math.ceil((W+2*PAD)/CELL),REFRESH=1/6;
function layer(seed,depth){
  const canvas=document.createElement('canvas'),h=depth===0?46:31;
  canvas.width=PIXELS;canvas.height=h;
  const ctx=canvas.getContext('2d'),image=ctx.createImageData(PIXELS,h),density=bankDensity(seed,depth);
  const offset=seeded(seed^0xb37)()*PERIOD;
  return {canvas,ctx,image,density,y:depth===0?-360:75,h:depth===0?464:124,offset,base:offset,next:0,depth};
}
function raster(l,time){
  const {image,ctx,density,depth}=l;
  l.base=l.offset;
  for(let y=0,j=0;y<image.height;y++)for(let x=0;x<PIXELS;x++,j+=4){
    const u=(l.base+(x+.5)*CELL-PAD)/PERIOD,v=y/(image.height-1);
    const d=density(u,v,time);
    const light=clamp(.58+(d-density(u-.002,v-.08,time))*1.25-v*.35,0,1);
    image.data[j]=79+light*81;image.data[j+1]=109+light*79;image.data[j+2]=151+light*63;
    image.data[j+3]=Math.round(d*24)/24*(depth===0?115:146);
  }
  ctx.putImageData(image,0,0);
}
export class Sky {
  constructor(seed,wind=0){
    this.time=0;this.wind=wind;
    this.layers=[layer(seed^0xe547,0),layer(seed^0x1193,1)];
    for(const l of this.layers){raster(l,0);l.next=REFRESH*(.5+.5*l.depth);}
  }
  step(wind,dt){
    this.time+=dt;
    // High layers take longer to follow a new turn's wind than ground vapour.
    this.wind=lerp(this.wind,wind,1-Math.exp(-dt/4));
    for(const l of this.layers){
      l.offset=wrap(l.offset-skyDrift(this.wind,l.depth)*dt,PERIOD);
      if(this.time>=l.next){raster(l,this.time);l.next=this.time+REFRESH;}
    }
  }
  paint(ctx){
    ctx.save();ctx.imageSmoothingEnabled=false;
    for(const {canvas,y,h,offset,base} of this.layers){
      const dx=wrap(base-offset+PERIOD/2,PERIOD)-PERIOD/2;
      ctx.drawImage(canvas,dx-PAD,y,PIXELS*CELL,h);
    }
    ctx.restore();
  }
}
