import test from 'node:test';
import assert from 'node:assert/strict';
import {Arena,N,M,C,H} from '../physics.mjs';
const dt=1/120;
const ticks=(a,d)=>{for(let i=0;i<d*120;i++)a.step(dt);};
test('seeded maps have one or two varied lakes strictly between the spawns',()=>{
  const lakeCounts=new Set(),volumes=new Set();
  for(let i=0;i<70;i++){
    const a=new Arena(i*821),b=new Arena(i*821),w=a.water;
    assert.deepEqual(w.fill,b.water.fill);assert.ok(w.volume>20);
    let count=0,was=false;
    for(let x=0;x<N;x++){
      let wet=false;
      for(let y=0;y<M;y++)if(w.fill[y*N+x]>0){
        assert.equal(a.ground[y*N+x],0);assert.ok(x*C>a.tanks[0].x+35&&x*C<a.tanks[1].x-35);
        wet=true;
      }
      if(wet&&!was)count++;was=wet;
    }
    lakeCounts.add(count);volumes.add(w.volume);
  }
  assert.deepEqual([...lakeCounts].sort(),[1,2]);assert.ok(volumes.size>12);
});
test('an actual shell hitting a lake creates a wake, splash, smoke and a crater without losing water',()=>{
  const a=new Arena(42), w=a.water, volume=w.volume;
  const i=w.fill.findIndex((v,i)=>v===1&&w.fill[i+5]===1);
  const x=((i%N)+5.5)*C,y=Math.floor(i/N)*C;
  const ground=a.ground.reduce((n,v)=>n+v,0);
  a.phase='shot';
  a.shots.push({x,y:y-74,vx:0,vy:145,age:0,type:'he',owner:0});
  a.wind=0;
  for(let i=0;i<200&&a.shots.length;i++)a.step(dt);
  assert.equal(a.shots.length,0);assert.ok(a.wake.length);assert.ok(a.smoke.length);assert.ok(w.spray.length);
  assert.ok(a.ground.reduce((n,v)=>n+v,0)<ground);
  ticks(a,4);
  assert.ok(Math.abs(w.volume-volume)<.01);
  assert.ok(w.fill.every((q,i)=>!a.ground[i]||q===0));
});
test('water flows into a newly opened passage and is not trapped by new rock',()=>{
  const a=new Arena(42,{water:false}),w=a.water,g=a.ground;
  g.fill(0);g.fill(1,100*N);
  for(let y=73;y<100;y++)g[y*N+120]=1;
  w.pool(103,119,80);
  a.phase='aim';const before=w.volume;
  for(let y=85;y<99;y++)g[y*N+120]=0;
  a.terrainRev++;
  ticks(a,2);
  assert.ok(w.at(123*C,98*C)>.1);
  g[98*N+123]=1;a.terrainRev++;a.step(dt);
  assert.equal(w.fill[98*N+123],0);assert.ok(Math.abs(w.volume-before)<.01);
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
