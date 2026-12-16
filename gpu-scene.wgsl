
override AW:u32;
override AH:u32;
override AIR_TOP:f32;
override AIR_CELL:f32;
const WW:u32=480u;
const WH:u32=94u;
const STEP:f32=0.033333334;
struct Params {
  cameraX:f32, cameraY:f32, scale:f32, time:f32,
  seed:f32, cloudNear:f32, cloudFar:f32, smoke:f32,
  mass:f32, wind:f32,
}
@group(0) @binding(0) var<uniform> p:Params;
@group(0) @binding(1) var<storage,read> state:array<vec4f>;
@group(0) @binding(2) var<storage,read_write> outState:array<vec4f>;
@group(0) @binding(3) var<storage,read> rock:array<u32>;
@group(0) @binding(4) var<storage,read> wet:array<f32>;
@group(0) @binding(5) var<storage,read> impulses:array<vec4f>;
@group(0) @binding(6) var<storage,read> pressure:array<f32>;
@group(0) @binding(7) var<storage,read_write> outPressure:array<f32>;
@group(0) @binding(8) var<storage,read_write> divOut:array<f32>;
@group(0) @binding(9) var<storage,read> divIn:array<f32>;
@group(0) @binding(10) var backdrop:texture_2d<f32>;

fn wetAt(pos:vec2f)->f32 {
  let g=vec2f(pos.x/6.,(512.-pos.y)/6.);
  let i=vec2i(floor(g));
  if(any(i<vec2i(1))||i.x>=i32(WW)-1||i.y>=i32(WH)-1){return 0.;}
  let k=u32(i.x)*WH+u32(i.y);let f=fract(g);
  return mix(mix(wet[k],wet[k+WH],f.x),mix(wet[k+1u],wet[k+WH+1u],f.x),f.y)*p.mass;
}
fn index(c:vec2i)->u32 {
  let q=clamp(c,vec2i(0),vec2i(i32(AW)-1,i32(AH)-1));
  return u32(q.y)*AW+u32(q.x);
}
fn solid(c:vec2i)->bool {
  if(any(c<=vec2i(0))||c.x>=i32(AW)-1||c.y>=i32(AH)-1){return true;}
  return rock[index(c)]!=0u||wetAt((vec2f(c)+0.5)*AIR_CELL+vec2f(0.,AIR_TOP))>.4;
}
fn sampleCell(c:vec2i, fallback:vec4f)->vec4f {
  if(solid(c)){return fallback;}
  return state[index(c)];
}
fn velocity(c:vec2i)->vec2f {
  if(solid(c)){return vec2f(0.);}
  return state[index(c)].xy;
}
fn press(c:vec2i,fallback:f32)->f32 {
  if(solid(c)){return fallback;}
  return pressure[index(c)];
}
const EX=vec2i(1,0);
const EY=vec2i(0,1);
@compute @workgroup_size(8,8)
fn advect(@builtin(global_invocation_id) gid:vec3u) {
  if(gid.x>=AW||gid.y>=AH){return;}
  let c=vec2i(gid.xy);let k=index(c);
  if(solid(c)){outState[k]=vec4f(0.);return;}
  let v=state[k];let back=vec2f(c)-v.xy*STEP;
  let b=vec2i(floor(back));let f=fract(back);
  let s=mix(mix(sampleCell(b,v),sampleCell(b+EX,v),f.x),mix(sampleCell(b+EY,v),sampleCell(b+EX+EY,v),f.x),f.y);
  let input=impulses[k];let rho=clamp(s.z*.981+input.z,0.,4.);
  let heat=clamp(s.w*.971+input.w,0.,3.);
  let ambient=p.wind*(.95+.42*(1.-f32(gid.y)/f32(AH)));
  let wind=mix(s.x,ambient,.061)+sin(f32(gid.x)*.22+f32(gid.y)*.15+p.time*1.4)*rho*.22+input.x;
  let lift=s.y*.966-(rho*4.3+heat*17.)*STEP+sin(f32(gid.y)*.19-f32(gid.x)*.31+p.time)*rho*.14+input.y;
  outState[k]=vec4f(clamp(wind,-26.,26.),clamp(lift,-28.,22.),rho,heat);
}
@compute @workgroup_size(8,8)
fn divergence(@builtin(global_invocation_id) gid:vec3u){
  if(gid.x>=AW||gid.y>=AH){return;}
  let c=vec2i(gid.xy);let k=index(c);
  outPressure[k]=0.;
  divOut[k]=select(.5*(velocity(c+EX).x-velocity(c-EX).x+velocity(c+EY).y-velocity(c-EY).y),0.,solid(c));
}
@compute @workgroup_size(8,8)
fn jacobi(@builtin(global_invocation_id) gid:vec3u){
  if(gid.x>=AW||gid.y>=AH){return;}
  let c=vec2i(gid.xy);let k=index(c);
  let q=pressure[k];
  outPressure[k]=select((press(c+EX,q)+press(c-EX,q)+press(c+EY,q)+press(c-EY,q)-divIn[k])*.25,0.,solid(c));
}
@compute @workgroup_size(8,8)
fn project(@builtin(global_invocation_id) gid:vec3u){
  if(gid.x>=AW||gid.y>=AH){return;}
  let c=vec2i(gid.xy);let k=index(c);
  if(solid(c)){outState[k]=vec4f(0.);return;}
  let q=pressure[k];
  var v=state[k].xy-.5*vec2f(press(c+EX,q)-press(c-EX,q),press(c+EY,q)-press(c-EY,q));
  if(solid(c+EX)){v.x=min(v.x,0.);}
  if(solid(c-EX)){v.x=max(v.x,0.);}
  if(solid(c+EY)){v.y=min(v.y,0.);}
  if(solid(c-EY)){v.y=max(v.y,0.);}
  outState[k]=vec4f(v,state[k].zw);
}
fn noiseHash(cell:vec2i, seed:u32)->f32{
  var h=(u32(cell.x)*1597334677u)^(u32(cell.y)*3812015801u)^seed;
  h=(h^(h>>16u))*2246822519u;h=(h^(h>>13u))*3266489917u;
  return f32((h^(h>>16u))&65535u)/65535.;
}
fn noise(q:vec2f,seed:u32)->f32 {
  let a=vec2i(floor(q));let r=fract(q);let f=r*r*(3.-2.*r);
  return mix(mix(noiseHash(a,seed),noiseHash(a+EX,seed),f.x),
    mix(noiseHash(a+EY,seed),noiseHash(a+EX+EY,seed),f.x),f.y);
}
fn clouds(pos:vec2f,base:vec3f,high:bool)->vec3f {
  let top=select(75.,-360.,high);let band=select(124.,464.,high);
  let v=(pos.y-top)/band;
  if(v<=0.||v>=1.){return base;}
  let seed=u32(p.seed)+select(151u,431u,high);
  let offset=select(p.cloudNear,p.cloudFar,high);
  let x=pos.x+offset;let t=p.time;
  let warp=noise(vec2f(x/210.+t*.024,v*3.),seed)-.5;
  let y=v+warp*.32;
  let cover=noise(vec2f(x/370.,v*2.1),seed+17u);
  let shape=noise(vec2f(x/121.+warp*.7+t*.009,y*4.1),seed+29u);
  let detail=noise(vec2f(x/38.-t*.013,y*8.),seed+41u);
  let d=clamp((cover*.52+shape*.35+detail*.13-.43)*2.5,0.,1.);
  let a=round(d*clamp(1.-abs(y-.5)*2.2,0.,1.)*smoothstep(0.,.13,min(v,1.-v))*24.)/24.;
  return mix(base,vec3f(.38,.51,.63)-v*.14,a*select(.53,.43,high));
}
@vertex
fn vertex(@builtin(vertex_index) id:u32)->@builtin(position) vec4f{
  let a=array<vec2f,3>(vec2f(-1.,-1.),vec2f(3.,-1.),vec2f(-1.,3.));
  return vec4f(a[id],0.,1.);
}
@fragment
fn shade(@builtin(position) pix:vec4f)->@location(0) vec4f{
  let screen=pix.xy/p.scale;
  let pos=screen+vec2f(p.cameraX,p.cameraY);
  let skyPos=screen+vec2f(p.cameraX*.72,p.cameraY);
  let end=vec2i(textureDimensions(backdrop))-vec2i(1);
  var rgb:vec3f;
  if(skyPos.y<0.){
    let fade=clamp(-skyPos.y/900.,0.,1.);
    let cell=vec2i(floor(skyPos/32.));
    let offset=vec2f(noiseHash(cell,u32(p.seed)),noiseHash(cell,u32(p.seed)+11u))*28.+2.;
    let star=select(0.,.46,distance(skyPos-vec2f(cell)*32.,offset)<.85);
    let base=mix(vec3f(13.,23.,40.),vec3f(8.,16.,32.),fade)/255.;
    rgb=mix(base,vec3f(.76,.86,.91),star);
  }else{
    rgb=textureLoad(backdrop,clamp(vec2i(skyPos),vec2i(0),end),0).rgb;
  }
  let cloudPos=floor(skyPos*.25)*4.+2.;
  rgb=clouds(cloudPos,clouds(cloudPos,rgb,true),false);
  if(pos.y<AIR_TOP){return vec4f(rgb,1.);}
  let a=wetAt(floor(pos/3.)*3.+1.5);
  if(a>=.28){
    let rim=wetAt(floor(pos/3.)*3.+vec2f(1.5,-1.44))<.28;
    let tint=select(vec3f(29.,132.,158.),vec3f(124.,214.,219.),rim)/255.;
    rgb=mix(rgb,tint,clamp((a-.28)*3.8+.17,0.,1.)*select(.78,.94,rim));
  }
  if(p.smoke>0.&&pos.x>=0.&&pos.x<f32(end.x+1)){
    let air=state[index(vec2i(floor((pos-vec2f(0.,AIR_TOP))/AIR_CELL)))];
    let fade=clamp((pos.y-AIR_TOP)/(4.*AIR_CELL),0.,1.);
    let alpha=round(min(.82,sqrt(max(0.,air.z-.011))*.73)*fade*32.)/32.;
    let warm=min(1.,air.w*1.12);
    rgb=mix(rgb,(vec3f(143.,167.,190.)+warm*vec3f(78.,22.,14.))/255.,alpha);
  }
  return vec4f(rgb,1.);
}
