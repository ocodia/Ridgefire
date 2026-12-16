
import {W,H} from './physics.mjs?v=61';
import {WATER_WIDTH,WATER_HEIGHT} from './water.mjs?v=61';
import {vapourGrid} from './atmosphere.mjs?v=61';
const {width:NX,height:NY,cell:CELL,top:TOP}=vapourGrid, SIZE=NX*NY;
export class GpuScene {
  static async open(canvas,failed){
    if(!navigator.gpu||!isSecureContext)throw Error('WebGPU unavailable');
    const adapter=await navigator.gpu.requestAdapter();
    if(!adapter)throw Error('No WebGPU adapter');
    const device=await adapter.requestDevice();
    const gpu=new GpuScene(canvas,device,failed);
    try{await gpu.init();return gpu;}catch(e){gpu.dispose();throw e;}
  }
  constructor(canvas,device,failed){
    this.canvas=canvas;this.d=device;this.failed=failed;this.stopped=false;
    this.params=new Float32Array(10);this.input=new Float32Array(SIZE*4);
    this.mask=new Uint32Array(SIZE);this.empty=new Float32Array(WATER_WIDTH*WATER_HEIGHT);
    this.rev=-1;this.wetRev=-1;this.pending=0;this.near=0;this.far=0;this.cloudWind=0;
    this.submissions=0;this.gpuMs=0;this.resources=[];
  }
  async init(){
    const d=this.d;
    this.context=this.canvas.getContext('webgpu');
    if(!this.context)throw Error('WebGPU canvas unavailable');
    this.format=navigator.gpu.getPreferredCanvasFormat();
    this.context.configure({device:d,format:this.format,alphaMode:'opaque'});
    const response=await fetch('./gpu-scene.wgsl?v=61');
    if(!response.ok)throw Error('GPU shader unavailable');
    const module=d.createShaderModule({code:await response.text()});
    const info=await module.getCompilationInfo();
    const errors=info.messages.filter(m=>m.type==='error');
    if(errors.length)throw Error(errors.map(m=>m.lineNum+': '+m.message).join('\n'));
    const B=GPUBufferUsage,T=GPUTextureUsage;
    const buf=(size,usage=B.STORAGE|B.COPY_DST)=>{
      const b=d.createBuffer({size,usage});this.resources.push(b);return b;
    };
    this.settings=buf(this.params.byteLength,B.UNIFORM|B.COPY_DST);
    this.water=buf(this.empty.byteLength);
    this.rock=buf(this.mask.byteLength);
    this.impulse=buf(this.input.byteLength);
    this.field=buf(this.input.byteLength);this.advected=buf(this.input.byteLength);
    this.pa=buf(this.mask.byteLength);this.pb=buf(this.mask.byteLength);
    this.div=buf(this.mask.byteLength);
    this.background=d.createTexture({size:[W,H],format:'rgba8unorm',
      usage:T.TEXTURE_BINDING|T.COPY_DST|T.RENDER_ATTACHMENT});
    this.resources.push(this.background);
    const constants={AW:NX,AH:NY,AIR_TOP:TOP,AIR_CELL:CELL};
    const compute=entryPoint=>d.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint,constants}});
    const [advect,divergence,jacobi,project,painter]=await Promise.all([
      ...['advect','divergence','jacobi','project'].map(compute),
      d.createRenderPipelineAsync({layout:'auto',vertex:{module,entryPoint:'vertex'},
        fragment:{module,entryPoint:'shade',constants,targets:[{format:this.format}]}})]);
    function bind(pipe,entries){
      return [pipe,d.createBindGroup({layout:pipe.getBindGroupLayout(0),
        entries:entries.map(([binding,b])=>({binding,resource:binding===10?b:{buffer:b}}))})];
    }
    const core=[[0,this.settings],[3,this.rock],[4,this.water]];
    this.adv=bind(advect,[...core,[1,this.field],[2,this.advected],[5,this.impulse]]);
    this.dv=bind(divergence,[...core,[1,this.advected],[7,this.pa],[8,this.div]]);
    this.j1=bind(jacobi,[...core,[6,this.pa],[7,this.pb],[9,this.div]]);
    this.j2=bind(jacobi,[...core,[6,this.pb],[7,this.pa],[9,this.div]]);
    this.project=bind(project,[...core,[1,this.advected],[2,this.field],[6,this.pa]]);
    this.render=bind(painter,[[0,this.settings],[1,this.field],[4,this.water],[10,this.background.createView()]]);
    d.lost.then(info=>{if(!this.stopped)this.failed(this,info.message||'GPU connection lost');});
    d.addEventListener('uncapturederror',e=>{
      if(!this.stopped)this.failed(this,e.error.message||'GPU validation error');
    });
  }
  reset(backdrop,seed,wind){
    this.rev=-1;this.wetRev=-1;this.pending=0;this.input.fill(0);this.view=null;
    this.seed=seed%65536;this.near=0;this.far=0;this.cloudWind=wind;
    this.d.queue.copyExternalImageToTexture({source:backdrop},{texture:this.background},[W,H]);
    const encoder=this.d.createCommandEncoder();
    encoder.clearBuffer(this.field);this.d.queue.submit([encoder.finish()]);
  }
  sync(arena){
    this.arena=arena;
    if(this.rev!==arena.terrainRev){
      for(let y=0,k=0;y<NY;y++)for(let x=0;x<NX;x++,k++)this.mask[k]=arena.solid((x+.5)*CELL,TOP+(y+.5)*CELL)?1:0;
      this.d.queue.writeBuffer(this.rock,0,this.mask);this.rev=arena.terrainRev;
    }
    if(this.wetRev!==arena.water.rev){
      this.d.queue.writeBuffer(this.water,0,arena.water.field??this.empty);this.wetRev=arena.water.rev;
    }
    this.params[8]=arena.water.particleVolume;
  }
  isSolid(x,y){
    return !!this.mask[y*NX+x]||this.arena.water.at((x+.5)*CELL,TOP+(y+.5)*CELL)>.4;
  }
  deposit(x,y,rho,heat,u,v,r=1.45){
    const rr=r*r;
    for(let j=Math.max(1,Math.ceil(y-r));j<=Math.min(NY-2,Math.floor(y+r));j++)
      for(let i=Math.max(1,Math.ceil(x-r));i<=Math.min(NX-2,Math.floor(x+r));i++){
        const k=(j*NX+i)*4,q=1-((i-x)**2+(j-y)**2)/rr;
        if(q<=0)continue;
        this.input[k]+=u*q;this.input[k+1]+=v*q;this.input[k+2]+=rho*q;this.input[k+3]+=heat*q;
      }
  }
  step(wind,time,eddies){
    this.wind=wind;this.time=time;this.pending=1;
    for(const e of eddies){
      const rr=e.r*e.r;
      for(let y=Math.max(1,Math.ceil(e.y-e.r));y<=Math.min(NY-2,Math.floor(e.y+e.r));y++)
        for(let x=Math.max(1,Math.ceil(e.x-e.r));x<=Math.min(NX-2,Math.floor(e.x+e.r));x++){
          const dx=x-e.x,dy=y-e.y,q=1-(dx*dx+dy*dy)/rr,k=(y*NX+x)*4;
          if(q<=0)continue;
          this.input[k]-=dy*q*e.spin;this.input[k+1]+=dx*q*e.spin;
        }
    }
  }
  draw(arena,view,time,dt,reduce){
    if(this.stopped)return null;
    // Canvas 2D uses the last submitted camera when the GPU skips a frame.
    if(this.busy&&this.view?.width===view.width&&this.view?.height===view.height)return this.view;
    this.sync(arena);
    this.cloudWind+=(arena.wind-this.cloudWind)*(1-Math.exp(-dt/4));
    if(!reduce){this.near+=this.cloudWind*dt*3.1;this.far+=this.cloudWind*dt*1.6;}
    this.params.set([view.x,view.y,view.scale,reduce?0:time,
      this.seed,this.near,this.far,reduce?0:1]);
    this.params[9]=this.wind??arena.wind;
    const d=this.d,q=d.queue;
    q.writeBuffer(this.settings,0,this.params);
    const cmd=d.createCommandEncoder();
    if(this.pending&&!reduce){
      q.writeBuffer(this.impulse,0,this.input);
      const pass=cmd.beginComputePass();
      const dispatch=([pipeline,bg])=>{
        pass.setPipeline(pipeline);pass.setBindGroup(0,bg);
        pass.dispatchWorkgroups(Math.ceil(NX/8),Math.ceil(NY/8));
      };
      dispatch(this.adv);dispatch(this.dv);
      for(let i=0;i<3;i++){dispatch(this.j1);dispatch(this.j2);}
      dispatch(this.project);pass.end();
      this.input.fill(0);this.pending=0;
    }
    const pass=cmd.beginRenderPass({colorAttachments:[{view:this.context.getCurrentTexture().createView(),
      loadOp:'clear',clearValue:{r:.03,g:.05,b:.08,a:1},storeOp:'store'}]});
    pass.setPipeline(this.render[0]);pass.setBindGroup(0,this.render[1]);pass.draw(3);pass.end();
    const start=performance.now();
    q.submit([cmd.finish()]);
    this.busy=true;this.view=view;
    const submission=++this.submissions;
    const finish=()=>{if(submission===this.submissions)this.busy=false;};
    q.onSubmittedWorkDone().then(()=>{
      const ms=performance.now()-start;
      this.gpuMs+=.15*(ms-this.gpuMs);finish();
    },finish);
    return view;
  }
  dispose(){
    this.stopped=true;this.context?.unconfigure();
    for(const b of this.resources)b.destroy();
    this.d.destroy();
  }
}
