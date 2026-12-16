import {NX,NY} from './solver.mjs?v=58';
import {METRES_PER_CELL as DX} from './units.mjs?v=58';
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export function blastRadius(power){return .70*clamp(power/100,0,1)**.85/DX;}

// Liquid-only cavity and impulse from Sloshbox New Water. Arcade effect.
export function burst(w,x,y,power){
 const p=clamp(power/100,0,1),radius=blastRadius(power),strength=(.65+4.7*p)*p/DX;
 let pushed=0;if(!p)return 0;
 // The drawn ring is the temporary cavity, not the tail of a force that
 // is practically zero at its edge. Spread water in a narrow rim without
 // discarding parcels; let the regular liquid solver close the cavity.
 const radius2=radius*radius,outer=1.75*radius,outer2=outer*outer;
 const free=(x,y)=>{
  const pad=.29;
  if(x-pad<1||x+pad>=NX-1||y-pad<1||y+pad>=NY-1)return false;
  const a=Math.floor(x-pad)*NY,b=Math.floor(x+pad)*NY,c=Math.floor(y-pad),d=Math.floor(y+pad);
  return !(w.solid[a+c]||w.solid[a+d]||w.solid[b+c]||w.solid[b+d]);
 };
 let wet=false;
 for(let i=0;!wet&&i<w.count;i++)wet=(w.pos[2*i]-x)**2+(w.pos[2*i+1]-y)**2<radius2;
 if(wet)for(let i=0;i<w.count;i++){
  const j=i*2,px=w.pos[j],py=w.pos[j+1],ox=px-x,oy=py-y,d2=ox*ox+oy*oy;
  if(d2>=outer2)continue;
  const d=Math.sqrt(d2),angle=i*2.399963229728653;
  const dx=d>.0001?ox/d:Math.cos(angle),dy=d>.0001?oy/d:Math.sin(angle);
  const target=Math.sqrt(d2+radius2*(1-d2/outer2)),travel=target-d;
  const n=Math.ceil(travel/.45);
  let moved=0;
  for(let k=1;k<=n;k++){
   const s=travel*k/n,xx=px+dx*s,yy=py+dy*s;
   if(!free(xx,yy))break;
   w.pos[j]=xx;w.pos[j+1]=yy;moved=s;
  }
  if(d2>=radius2||moved<.00001)continue;
  const k=strength*(1-.45*d2/radius2);
  const u=w.vel[j]+k*dx,v=w.vel[j+1]+k*(dy+.28);
  const f=Math.min(1,6/(DX*Math.max(.001,Math.hypot(u,v))));
  w.vel[j]=u*f;w.vel[j+1]=v*f;pushed++;
 }
 return pushed;
}
