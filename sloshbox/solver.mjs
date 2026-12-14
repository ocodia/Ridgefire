/* PIC/FLIP reference implementation for Sloshbox.
 * Algorithm references: Zhu & Bridson (2005); Matthias Müller, Ten Minute
 * Physics, example 18 (2022, MIT). See REFERENCES.md and LICENSE-reference.txt.
 * Coordinates are grid cells, y upward. Physical conversion is in units.mjs.
 */
import {GRID_WIDTH,GRID_HEIGHT,METRES_PER_CELL,GRAVITY_CELLS,PHYSICAL_STEP,MAX_SUBSTEP,CFL_TARGET,DRAG_PER_SECOND,SPEED_LIMIT_MPS,INITIAL_MOTION_SCALE} from './units.mjs?v=16';
export const NX=GRID_WIDTH,NY=GRID_HEIGHT,CELLS=NX*NY,STEP=PHYSICAL_STEP;
const SCALE=NX/192;
const AIR=0,FLUID=1,SOLID=2,SPACING=.65,RADIUS=.28;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export class Fluid {
 constructor(preset='calm'){this.reset(preset);}
 reset(preset=this.preset){
  this.preset=preset;this.time=0;this.steps=0;this.flip=.94;this.gravity=GRAVITY_CELLS;this.pressureDt=0;this.lastSubsteps=0;this.totalSubsteps=0;this.peakCfl=0;this.cflViolations=0;this.pressureIterations=0;this.pressureResidual=0;this.divergence=0;this.speedClamps=0;this.escapeCount=0;this.profile={transfer:0,pressure:0,particles:0};
  for(const name of ['u','v','oldU','oldV','wu','wv','density'])this[name]=new Float32Array(CELLS);
  for(const name of ['pressure','rhs','residual','direction','product','z','ic'])this[name]=new Float64Array(CELLS);
  for(const name of ['active','nl','nr','nb','nt','head'])this[name]=new Int32Array(CELLS);
  this.type=new Uint8Array(CELLS);this.solid=new Uint8Array(CELLS);this.diag=new Float64Array(CELLS);this.floor=new Int32Array(NX);
  for(let x=0;x<NX;x++){
   this.floor[x]=preset==='wave'?1+Math.floor(Math.max(0,x-75*SCALE)*.5):1;
   for(let y=0;y<NY;y++)this.solid[x*NY+y]=(x===0||x===NX-1||y<this.floor[x]||y===NY-1)?1:0;
  }
  const positions=[],velocities=[],tags=[];
  if(preset!=='empty')for(let x=1.34;x<NX-1.3;x+=SPACING)for(let y=1.34;y<(preset==='vortex'?65:43)*SCALE+(preset==='wave'?28*SCALE*Math.exp(-(((x-48*SCALE)/(14*SCALE))**2)):0);y+=SPACING){
   if(y<this.floor[Math.floor(x)]+RADIUS)continue;
   positions.push(x,y);let u=0,v=0;
   if(preset==='wave'){
    const bump=28*SCALE*Math.exp(-(((x-48*SCALE)/(14*SCALE))**2));u=Math.sqrt(this.gravity/(42*SCALE))*bump*(.45+1.65*(y/(71*SCALE))**4);
   }
   if(preset==='vortex'){
    const dx=x-96*SCALE,dy=y-31*SCALE,f=1.5*INITIAL_MOTION_SCALE*Math.exp(-(dx*dx+dy*dy)/(2*(26*SCALE)**2));u=-dy*f;v=dx*f;
   }
   velocities.push(u,v);tags.push(preset==='wave'&&Math.abs(x-53*SCALE)<.8*SCALE&&y>36*SCALE?1:0);
  }
  this.pos=new Float32Array(positions);this.vel=new Float32Array(velocities);this.backupPos=new Float32Array(positions.length);this.backupVel=new Float32Array(velocities.length);this.rejectedSubsteps=0;this.tag=new Uint8Array(tags);this.count=this.pos.length/2;this.next=new Int32Array(this.count);this.initialCount=this.count;this.particleVolume=SPACING*SPACING;this.initialMass=this.mass;
  this.tracers=[];this.core={x:96*SCALE,y:31*SCALE};
  if(preset==='vortex')for(let i=0;i<100;i++){const r=(8+i*.1)*SCALE;this.tracers.push({x:96*SCALE+r,y:31*SCALE,angle:0,turn:0,r0:r});}
  this.toGrid();this.initialArea=this.area();this.initialSurface=this.surfaceStats();this.initialDye=this.dyeStats();this.dyeTrail=[];
 }
 get mass(){return this.count*this.particleVolume;}
 toGrid(){
  const {u,v,wu,wv,type,solid,pos,vel,density}=this;u.fill(0);v.fill(0);wu.fill(0);wv.fill(0);density.fill(0);
  for(let k=0;k<CELLS;k++)type[k]=solid[k]?SOLID:AIR;
  for(let i=0;i<this.count;i++){
   const x=pos[2*i],y=pos[2*i+1],ix=Math.floor(x),iy=Math.floor(y),cell=ix*NY+iy;if(!solid[cell])type[cell]=FLUID;
   for(let c=0;c<3;c++){
    const ox=c===0?0:.5,oy=c===1?0:.5,xx=x-ox,yy=y-oy,bx=Math.floor(xx),by=Math.floor(yy),tx=xx-bx,ty=yy-by;
    const k=bx*NY+by,a=(1-tx)*(1-ty),b=tx*(1-ty),d=(1-tx)*ty,e=tx*ty;
    if(c===2){density[k]+=a;density[k+NY]+=b;density[k+1]+=d;density[k+NY+1]+=e;}
    else {const f=c===0?u:v,w=c===0?wu:wv,pv=vel[2*i+c];f[k]+=a*pv;f[k+NY]+=b*pv;f[k+1]+=d*pv;f[k+NY+1]+=e*pv;w[k]+=a;w[k+NY]+=b;w[k+1]+=d;w[k+NY+1]+=e;}
   }
  }
  let n=0;
  for(let x=0;x<NX;x++)for(let y=0;y<NY;y++){
   const k=x*NY+y;
   if(wu[k]>0)u[k]/=wu[k];if(wv[k]>0)v[k]/=wv[k];
   if(solid[k]||x===0||solid[k-NY])u[k]=0;if(solid[k]||y===0||solid[k-1])v[k]=0;
   if(type[k]===FLUID)this.active[n++]=k;
  }
  this.activeCount=n;
 }
 // Shared bilinear MAC interpolation. Ignore faces bordering air on both sides.
 sample(f,x,y,c){
  const xx=clamp(x-(c===0?0:.5),1,NX-2.001),yy=clamp(y-(c===1?0:.5),1,NY-2.001),bx=Math.floor(xx),by=Math.floor(yy),tx=xx-bx,ty=yy-by,k=bx*NY+by,offset=c===0?NY:1,t=this.type;
  let sum=0,weight=0;
  const k0=k,k1=k+NY,k2=k+1,k3=k+NY+1,w0=(1-tx)*(1-ty),w1=tx*(1-ty),w2=(1-tx)*ty,w3=tx*ty;
  if(t[k0]||t[k0-offset]){sum+=f[k0]*w0;weight+=w0;}
  if(t[k1]||t[k1-offset]){sum+=f[k1]*w1;weight+=w1;}
  if(t[k2]||t[k2-offset]){sum+=f[k2]*w2;weight+=w2;}
  if(t[k3]||t[k3-offset]){sum+=f[k3]*w3;weight+=w3;}
  return weight>1e-8?sum/weight:0;
 }
 matrix(input,output){
  const {active,activeCount,nl,nr,nb,nt,diag}=this;
  for(let a=0;a<activeCount;a++){const k=active[a];output[k]=diag[k]*input[k]-input[nl[k]]-input[nr[k]]-input[nb[k]]-input[nt[k]];}
 }
 precondition(){
  const {active,activeCount,residual:r,z,ic,nl,nr,nb,nt}=this;z[0]=0;
  for(let a=0;a<activeCount;a++){const k=active[a];z[k]=(r[k]+ic[nl[k]]*z[nl[k]]+ic[nb[k]]*z[nb[k]])*ic[k];}
  for(let a=activeCount-1;a>=0;a--){const k=active[a];z[k]=(z[k]+ic[k]*(z[nr[k]]+z[nt[k]]))*ic[k];}
 }
 project(dt){
  const {active,activeCount,type,solid,u,v,pressure:p,rhs,residual:r,direction:d,product:q,z,nl,nr,nb,nt,diag}=this;
  // Pressure here is the time-integrated projection potential: scale the warm
  // start when CFL changes dt, rather than re-solving a hydrostatic mismatch.
  if(this.pressureDt){const ratio=dt/this.pressureDt;if(Math.abs(ratio-1)>1e-6)for(let a=0;a<activeCount;a++)p[active[a]]*=ratio;}this.pressureDt=dt;
  // Air has zero pressure; solid faces have zero normal velocity (Neumann).
  for(let k=0;k<CELLS;k++)if(type[k]!==FLUID)p[k]=0;
  for(let a=0;a<activeCount;a++){
   const k=active[a],l=k-NY,rr=k+NY,b=k-1,t=k+1;
   diag[k]=4-solid[l]-solid[rr]-solid[b]-solid[t]+(this.pressureCompliance??0);
   nl[k]=type[l]===FLUID?l:0;nr[k]=type[rr]===FLUID?rr:0;nb[k]=type[b]===FLUID?b:0;nt[k]=type[t]===FLUID?t:0;
   const div=u[rr]-u[k]+v[t]-v[k];
   // Weak, bounded interior compression correction; never a global volume rescale.
   const densityRatio=this.density[k]*this.particleVolume;
   const correction=Math.max(0,densityRatio-1.08)*1.5;
   rhs[k]=-div+correction;const ml=this.ic[nl[k]]**2,mb=this.ic[nb[k]]**2;let e=diag[k]-ml-mb-.97*((nl[k]&&type[k-NY+1]===FLUID?ml:0)+(nb[k]&&type[k+NY-1]===FLUID?mb:0));if(e<.25*diag[k])e=diag[k];this.ic[k]=1/Math.sqrt(e);
  }
  this.matrix(p,q);let rz=0,rhs2=0;
  for(let a=0;a<activeCount;a++){const k=active[a];r[k]=rhs[k]-q[k];rhs2+=rhs[k]*rhs[k];}
  this.precondition();for(let a=0;a<activeCount;a++){const k=active[a];d[k]=z[k];rz+=r[k]*z[k];}
  let it=0,error=0;
  for(;it<100;it++){
   if(rz<1e-18)break;this.matrix(d,q);let dq=0;
   for(let a=0;a<activeCount;a++){const k=active[a];dq+=d[k]*q[k];}
   if(dq<=1e-20)break;const alpha=rz/dq;error=0;
   for(let a=0;a<activeCount;a++){const k=active[a];p[k]+=alpha*d[k];r[k]-=alpha*q[k];error+=r[k]*r[k];}
   if(error/Math.max(1,activeCount)<(this.preset==='calm'?1e-8:2.5e-7)){it++;break;}
   this.precondition();let nextRz=0;for(let a=0;a<activeCount;a++){const k=active[a];nextRz+=r[k]*z[k];}
   const beta=nextRz/rz;for(let a=0;a<activeCount;a++){const k=active[a];d[k]=z[k]+beta*d[k];}rz=nextRz;
  }
  this.pressureIterations=it;this.pressureResidual=Math.sqrt(error/Math.max(1,activeCount));this.relativeResidual=Math.sqrt(error/Math.max(1e-20,rhs2));
  for(let x=1;x<NX-1;x++)for(let y=1;y<NY-1;y++){
   const k=x*NY+y;
   if(solid[k]||solid[k-NY])u[k]=0;else if(type[k]===FLUID||type[k-NY]===FLUID)u[k]-=p[k]-p[k-NY];
   if(solid[k]||solid[k-1])v[k]=0;else if(type[k]===FLUID||type[k-1]===FLUID)v[k]-=p[k]-p[k-1];
  }
  let div2=0;for(let a=0;a<activeCount;a++){const k=active[a],value=u[k+NY]-u[k]+v[k+1]-v[k];div2+=value*value;}this.divergence=Math.sqrt(div2/Math.max(1,activeCount));
 }
 separate(){
  const {head,next,pos}=this;head.fill(-1);
  for(let i=0;i<this.count;i++){const k=Math.floor(pos[2*i])*NY+Math.floor(pos[2*i+1]);next[i]=head[k];head[k]=i;}
  const distance=RADIUS*2,d2=distance*distance;
  for(let i=0;i<this.count;i++){
   const x=pos[2*i],y=pos[2*i+1],ix=Math.floor(x),iy=Math.floor(y);
   for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++)for(let j=head[(ix+dx)*NY+iy+dy];j>=0;j=next[j]){
    if(j<=i)continue;let xx=pos[2*j]-pos[2*i],yy=pos[2*j+1]-pos[2*i+1],sq=xx*xx+yy*yy;
    if(sq>=d2||sq<1e-10)continue;const d=Math.sqrt(sq),scale=.45*(distance-d)/d;xx*=scale;yy*=scale;pos[2*i]-=xx;pos[2*i+1]-=yy;pos[2*j]+=xx;pos[2*j+1]+=yy;
   }
  }
 }
 collide(){
  const {pos,vel}=this;
  for(let i=0;i<this.count;i++){
   let x=pos[2*i],y=pos[2*i+1];
   if(x<1+RADIUS){x=1+RADIUS;vel[2*i]=Math.max(0,vel[2*i]);}if(x>NX-1-RADIUS){x=NX-1-RADIUS;vel[2*i]=Math.min(0,vel[2*i]);}
   const floor=Math.max(this.floor[Math.floor(x-RADIUS)],this.floor[Math.floor(x+RADIUS)]);
   if(y<floor+RADIUS){y=floor+RADIUS;vel[2*i+1]=Math.max(0,vel[2*i+1]);}
   if(y>NY-1-RADIUS){y=NY-1-RADIUS;vel[2*i+1]=Math.min(0,vel[2*i+1]);}
   pos[2*i]=x;pos[2*i+1]=y;
  }
 }
 substep(dt){
  let start=performance.now();this.toGrid();this.oldU.set(this.u);this.oldV.set(this.v);
  for(let a=0;a<this.activeCount;a++){const k=this.active[a];if(!this.solid[k-1])this.v[k]-=this.gravity*dt;if(this.type[k+1]!==FLUID&&!this.solid[k+1])this.v[k+1]-=this.gravity*dt;}
  this.profile.transfer+=performance.now()-start;start=performance.now();this.project(dt);this.profile.pressure+=performance.now()-start;start=performance.now();
  const drag=Math.exp(-(this.dragPerSecond??DRAG_PER_SECOND)*dt),flip=Math.pow(this.flip,dt/MAX_SUBSTEP),speedLimit=SPEED_LIMIT_MPS/METRES_PER_CELL;let maxVelocity2=0;
  for(let i=0;i<this.count;i++){
   const x=this.pos[2*i],y=this.pos[2*i+1];
   // Gather PIC and FLIP delta with one shared interpolation stencil.
   for(let c=0;c<2;c++){
    const xx=clamp(x-(c===0?0:.5),1,NX-2.001),yy=clamp(y-(c===1?0:.5),1,NY-2.001),bx=Math.floor(xx),by=Math.floor(yy),tx=xx-bx,ty=yy-by,k=bx*NY+by,offset=c===0?NY:1,type=this.type;
    const k0=k,k1=k+NY,k2=k+1,k3=k+NY+1;
    const w0=type[k0]||type[k0-offset]?(1-tx)*(1-ty):0,w1=type[k1]||type[k1-offset]?tx*(1-ty):0,w2=type[k2]||type[k2-offset]?(1-tx)*ty:0,w3=type[k3]||type[k3-offset]?tx*ty:0;
    const weight=w0+w1+w2+w3;if(weight<1e-8)continue;
    const f=c===0?this.u:this.v,old=c===0?this.oldU:this.oldV,pic=(w0*f[k0]+w1*f[k1]+w2*f[k2]+w3*f[k3])/weight,prior=(w0*old[k0]+w1*old[k1]+w2*old[k2]+w3*old[k3])/weight;
    const value=(1-flip)*pic+flip*(this.vel[2*i+c]+pic-prior);if(Math.abs(value)>speedLimit)this.speedClamps++;this.vel[2*i+c]=clamp(value,-speedLimit,speedLimit)*drag;
   }
   const vx=this.vel[2*i],vy=this.vel[2*i+1];maxVelocity2=Math.max(maxVelocity2,vx*vx+vy*vy);
   this.pos[2*i]+=this.vel[2*i]*dt;this.pos[2*i+1]+=this.vel[2*i+1]*dt;
  }
  const maxDisplacement=Math.sqrt(maxVelocity2)*dt;
  this.lastAttemptCfl=maxDisplacement;
  if(!Number.isFinite(maxDisplacement)||maxDisplacement>.85){this.profile.particles+=performance.now()-start;return false;}
  this.peakCfl=Math.max(this.peakCfl,maxDisplacement);
  this.collide();this.separate();this.collide();
  // Independent passive tracers and a material reference point: midpoint advection.
  const core=this.core,cu=this.sample(this.u,core.x,core.y,0),cv=this.sample(this.v,core.x,core.y,1),cmx=core.x+.5*dt*cu,cmy=core.y+.5*dt*cv;core.x+=dt*this.sample(this.u,cmx,cmy,0);core.y+=dt*this.sample(this.v,cmx,cmy,1);
  for(const t of this.tracers){const u=this.sample(this.u,t.x,t.y,0),v=this.sample(this.v,t.x,t.y,1),mx=t.x+.5*dt*u,my=t.y+.5*dt*v;t.x+=dt*this.sample(this.u,mx,my,0);t.y+=dt*this.sample(this.v,mx,my,1);const angle=Math.atan2(t.y-core.y,t.x-core.x);t.turn+=Math.atan2(Math.sin(angle-t.angle),Math.cos(angle-t.angle));t.angle=angle;}
  this.profile.particles+=performance.now()-start;return true;
 }
 maxSpeed(){let peak2=0;const {vel,count}=this;for(let j=0;j<count*2;j+=2){const x=vel[j],y=vel[j+1];peak2=Math.max(peak2,x*x+y*y);}if(!Number.isFinite(peak2))throw Error('Non-finite particle velocity');return Math.sqrt(peak2);}
 step(){
  this.profile={transfer:0,pressure:0,particles:0};let remaining=STEP,n=0;
  while(remaining>1e-10){
   const speed=this.maxSpeed();
   // Positive root of speed*dt + 0.5*g*dt² <= CFL_TARGET cells.
   const cflDt=2*CFL_TARGET/(Math.sqrt(speed*speed+2*this.gravity*CFL_TARGET)+speed);
   let dt=Math.min(remaining,MAX_SUBSTEP,cflDt);
   if(++n>16)throw Error('CFL work limit exceeded; reset before continuing');
   const end=this.count*2,bp=this.backupPos.subarray(0,end),bv=this.backupVel.subarray(0,end);bp.set(this.pos.subarray(0,end));bv.set(this.vel.subarray(0,end));let retries=0;
   while(!this.substep(dt)){
    this.pos.set(bp);this.vel.set(bv);this.rejectedSubsteps++;dt*=.5;
    if(!Number.isFinite(this.lastAttemptCfl)){this.pressure.fill(0);this.pressureDt=0;}
    if(++retries>5)throw Error('Projection could not satisfy the displacement bound');
   }
   remaining-=dt;
  }
  this.lastSubsteps=n;this.totalSubsteps+=n;this.time=(++this.steps)*STEP;
  if(this.tracers.length){const t=this.tracers[50];this.dyeTrail.push([t.x,t.y]);if(this.dyeTrail.length>300)this.dyeTrail.shift();}
 }
 // Target velocity is cells/physical second; response and drag are time-based.
 stir(x,y,vx,vy,dt=STEP,r=.2/METRES_PER_CELL){
  const speed=Math.hypot(vx,vy),scale=Math.min(1,3/(METRES_PER_CELL*Math.max(speed,1e-9))),response=1-Math.exp(-18*dt);vx*=scale;vy*=scale;
  for(let i=0;i<this.count;i++){const xx=this.pos[2*i]-x,yy=this.pos[2*i+1]-y,q=(xx*xx+yy*yy)/(r*r);if(q<1){const blend=(1-q)*response;this.vel[2*i]+=(vx-this.vel[2*i])*blend;this.vel[2*i+1]+=(vy-this.vel[2*i+1])*blend;}}
 }
 reconstruct(){
  const d=this.density;if(!this.reconstructed)this.reconstructed=new Float32Array(CELLS);const field=this.reconstructed;field.fill(0);
  for(let x=1;x<NX-1;x++)for(let y=1;y<NY-1;y++){const k=x*NY+y;field[k]=(4*d[k]+2*(d[k-NY]+d[k+NY]+d[k-1]+d[k+1])+d[k-NY-1]+d[k-NY+1]+d[k+NY-1]+d[k+NY+1])/16;}
  return field;
 }
 area(){let sum=0;const field=this.reconstruct();for(let k=0;k<CELLS;k++)if(!this.solid[k])sum+=Math.min(1,field[k]*this.particleVolume);return sum;}
 surfaceStats(){const heights=[];for(let x=4;x<NX-4;x++){let h=0;for(let y=1;y<NY-1;y++)if(this.density[x*NY+y]*this.particleVolume>.35)h=y+.5;heights.push(h);}const mean=heights.reduce((a,b)=>a+b,0)/heights.length;return {mean,rms:Math.sqrt(heights.reduce((a,b)=>a+(b-mean)**2,0)/heights.length),min:Math.min(...heights),max:Math.max(...heights)};}
 dyeStats(){return {center:{...this.core},angle:this.tracers.length?this.tracers.reduce((s,t)=>s+t.turn,0)/this.tracers.length:0,radius:this.tracers.length?this.tracers.reduce((s,t)=>s+Math.hypot(t.x-this.core.x,t.y-this.core.y),0)/this.tracers.length:0};}
 overhang(){
  const field=this.reconstruct();let widest=0,width=0;
  for(let x=3;x<NX-3;x++){
   let runs=0,wet=0,gap=0,qualified=false;
   for(let y=this.floor[x]+2;y<NY-2;y++){
    const liquid=field[x*NY+y]*this.particleVolume>.32;
    if(liquid){if(wet===0&&gap>=1&&runs>0)runs++;wet++;if(wet>=2&&runs>=2)qualified=true;}
    else{if(wet>=3&&runs===0)runs=1;if(wet>0)gap=0;wet=0;gap++;}
   }
   width=qualified?width+1:0;widest=Math.max(widest,width);
  }
  return widest;
 }
 diagnostics(){
  let kinetic=0,escapes=0,curl2=0,curlN=0,solidHits=0;
  for(let i=0;i<this.count;i++){const x=this.pos[2*i],y=this.pos[2*i+1];kinetic+=this.vel[2*i]**2+this.vel[2*i+1]**2;if(!Number.isFinite(x+y)||x<1||x>NX-1||y<1||y>NY-1)escapes++;if(this.solid[Math.floor(x)*NY+Math.floor(y)])solidHits++;}
  for(let x=2;x<NX-2;x++)for(let y=2;y<NY-2;y++){const k=x*NY+y;if(this.type[k]!==FLUID||this.type[k+1]!==FLUID||this.type[k-1]!==FLUID||this.type[k+NY]!==FLUID||this.type[k-NY]!==FLUID)continue;const curl=.5*(this.v[k+NY]-this.v[k-NY]-this.u[k+1]+this.u[k-1]);curl2+=curl*curl;curlN++;}
  return {preset:this.preset,time:this.time,metresPerCell:METRES_PER_CELL,gravityCells:this.gravity,materialAreaM2:this.mass*METRES_PER_CELL**2,substeps:this.lastSubsteps,rejectedSubsteps:this.rejectedSubsteps,totalSubsteps:this.totalSubsteps,peakCfl:this.peakCfl,cflViolations:this.cflViolations,overhangWidth:this.overhang(),particles:this.count,mass:this.mass,massDrift:100*(this.mass/this.initialMass-1),area:this.area(),areaDrift:100*(this.area()/this.initialArea-1),pressureResidual:this.pressureResidual,relativeResidual:this.relativeResidual,pressureIterations:this.pressureIterations,divergence:this.divergence,speedRms:Math.sqrt(kinetic/this.count),speedRmsMps:Math.sqrt(kinetic/this.count)*METRES_PER_CELL,curlRms:Math.sqrt(curl2/Math.max(1,curlN)),dye:this.dyeStats(),surface:this.surfaceStats(),escapes,solidHits,speedClamps:this.speedClamps,profile:{...this.profile}};
 }
}
