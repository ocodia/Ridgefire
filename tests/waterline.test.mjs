import test from 'node:test';
import assert from 'node:assert/strict';
import {Arena,N,M,C,H} from '../physics.mjs';
const dt=1/120;
const ticks=(a,d)=>{for(let i=0;i<d*120;i++)a.step(dt);};
test('seeded maps have varied lakes with finite water strictly between spawns',()=>{
  const lakeCounts=new Set(),volumes=new Set();
  for(let i=0;i<45;i++){
    const a=new Arena(i*821),b=new Arena(i*821),w=a.water;
    assert.deepEqual(w.pos,b.water.pos);assert.ok(w.volume>20);
    assert.equal(w.diagnostics().solidHits,0);lakeCounts.add(w.seedAreas.length);volumes.add(w.volume);
    for(let j=0;j<w.pos.length;j+=2){
      assert.ok(w.pos[j]*w.scale>a.tanks[0].x+35&&w.pos[j]*w.scale<a.tanks[1].x-35);
    }
  }
  assert.deepEqual([...lakeCounts].sort(),[1,2]);assert.ok(volumes.size>12);
});
test('settled lake is level, a shell throws it into motion, and the same parcels flow back',()=>{
  const a=new Arena(42),w=a.water,volume=w.volume;
  const [lo,hi,y]=w.seedAreas[0],x=(lo+hi)/2;
  const top=px=>{
    for(let yy=y-90;yy<y+90;yy++)if(w.at(px,yy)>.35)return yy;
    return Infinity;
  };
  ticks(a,3);const calm=top(x);
  assert.ok(Math.abs(top(x-36)-top(x+36))<=4);
  a.phase='shot';a.wind=0;
  a.shots.push({x,y:y-80,vx:0,vy:130,age:0,type:'he',owner:0});
  for(let i=0;i<200&&a.shots.length;i++)a.step(dt);
  assert.equal(a.shots.length,0);assert.ok(a.wake.length);assert.ok(a.smoke.length);
  assert.ok(top(x)-calm>=20);assert.ok(w.maxSpeed()>12);
  ticks(a,2);
  assert.ok(top(x)<calm+17);assert.equal(w.volume,volume);
  assert.equal(w.diagnostics().solidHits,0);assert.equal(w.diagnostics().escapes,0);
});
test('PIC/FLIP water crosses a newly opened passage and is not trapped by new rock',()=>{
  const a=new Arena(42,{water:false}),w=a.water,g=a.ground;
  g.fill(0);g.fill(1,100*N);
  for(let y=66;y<100;y++)for(let i=120;i<123;i++)g[y*N+i]=1;
  w.pool(103,119,75);w.finish();
  const before=w.volume;
  const beyond=()=>w.pos.filter((x,i)=>i%2===0&&x*w.scale>123*C).length;
  assert.equal(beyond(),0);
  for(let y=81;y<100;y++)for(let i=120;i<123;i++)g[y*N+i]=0;
  a.terrainRev++;
  ticks(a,4);
  assert.ok(beyond()>60);
  g[96*N+128]=1;a.terrainRev++;a.step(dt);
  assert.equal(w.diagnostics().solidHits,0);assert.equal(w.volume,before);
});
test('wreck bursts once, remains visible, and delays the end of the game',()=>{
  const a=new Arena(300),victim=a.tanks[1];
  a.phase='shot';victim.hp=10;
  a.blast(victim.x,victim.y,'he');
  assert.equal(victim.hp,0);assert.equal(a.wreck.length,18);
  assert.ok(a.wreck.some(p=>p.vx<0)&&a.wreck.some(p=>p.vx>0));
  ticks(a,1);assert.equal(a.phase,'shot');
  assert.ok(a.wreck.some(p=>!p.rest));
  ticks(a,7);assert.equal(a.phase,'over');assert.ok(a.wreck.every(p=>p.rest));
  assert.ok(a.wreck.some(p=>!p.gone&&p.y<H));
});
test('the reference player shot throws a wide, visibly airborne spray without changing the liquid mass',()=>{
  const a=new Arena(42),w=a.water,volume=w.volume;
  const player=a.tanks[0];
  // Put the reference shot in range of the lake on the wider map.
  player.x=w.seedAreas[0][0]-560;
  player.y=a.surface(player.x)-player.foot;
  ticks(a,3);player.power=69;assert.ok(a.fire());
  let peak=0,above=0;
  for(let i=0;i<600;i++){
    a.step(dt);peak=Math.max(peak,w.droplets.length);
    for(const p of w.droplets)above=Math.max(above,w.seedAreas[0][2]-p.y);
  }
  assert.ok(peak>=30);assert.ok(above>=40);
  assert.equal(w.droplets.length,0);assert.equal(w.volume,volume);assert.equal(a.phase,'aim');
  a.blast(60,170,'he');assert.equal(w.droplets.length,0);
});
test('the widescreen battlefield adds horizontal cells without stretching the liquid grid',()=>{
  const a=new Arena(42), w=a.water;
  assert.equal(N*C,2880);assert.equal(H,512);assert.equal(w.scale,6);
  assert.ok(a.tanks[1].x-a.tanks[0].x>700);
});

test('water runs around a narrow masonry post, while wider walls retain it',()=>{
  for(const width of [8,24]){
    const a=new Arena(42,{water:false}),w=a.water;
    a.ground.fill(0);
    a.ground.fill(1,100*N);
    for(let col=124;col<142;col++){
      for(let row=82+col-124;row<100;row++)a.ground[row*N+col]=1;
    }
    for(let row=80;row<100;row++){
      a.ground.fill(2,row*N+150,row*N+150+width/C);
    }
    w.pool(132,149,89);
    w.finish();
    const count=w.count;
    ticks(a,2);
    const farSide=w.pos.filter((x,i)=>i%2===0&&x*w.scale>600+width).length;
    assert.equal(farSide>0,width===8);
    assert.equal(w.count,count);
    assert.equal(w.diagnostics().solidHits,0);
  }
});
