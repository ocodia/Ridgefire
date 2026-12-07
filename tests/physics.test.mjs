import test from 'node:test';
import assert from 'node:assert/strict';
import {Arena,W,H,C,N,M,seeded} from '../physics.mjs';
const dt=1/120;
const advance=(a,s)=>{for(let i=0;i<s*120;i++)a.step(dt);};
test('seeded generation is reproducible and keeps tanks apart and supported',()=>{
  const a=new Arena(10042),b=new Arena(10042),c=new Arena(10043);
  assert.deepEqual(a.ground,b.ground);assert.notDeepEqual(a.ground,c.ground);
  assert.ok(a.tanks[1].x-a.tanks[0].x>450);
  for(const t of a.tanks)assert.ok(a.solid(t.x,t.y+8));
});
test('wind really bends a projectile left or right',()=>{
  const a=new Arena(200),b=new Arena(200); a.wind=-7;b.wind=7;
  a.fire();b.fire();advance(a,.5);advance(b,.5);
  assert.ok(b.shots[0].x>a.shots[0].x+5);
});
test('blast carves a crater, damages a nearby tank, and can cause a fall',()=>{
  const a=new Arena(200),t=a.tanks[1],y=a.surface(t.x);a.phase='shot';
  const before=a.ground.reduce((sum,b)=>sum+b,0);
  a.blast(t.x,y+9,'dig');assert.ok(a.ground.reduce((sum,b)=>sum+b,0)<before);
  assert.ok(t.hp<100&&!a.solid(t.x,y));advance(a,2);assert.ok(t.y>y+10);
});
test('an unsupported slab detaches, falls and becomes terrain again',()=>{
  const a=new Arena(200);a.ground.fill(0);a.tanks.forEach(t=>t.hp=0);
  for(let y=M-5;y<M;y++)for(let x=60;x<80;x++)a.ground[y*N+x]=1;
  for(let y=20;y<25;y++)for(let x=63;x<73;x++)a.ground[y*N+x]=1;
  a.detach();assert.equal(a.chunks.length,1);assert.ok(!a.solid(260,88));
  advance(a,2.4);assert.equal(a.chunks.length,0);assert.ok(a.solid(260,H-25));
});
test('split separates into three projectiles and consumes ammo only once',()=>{
  const a=new Arena(900);a.tanks[0].shell='split';a.tanks[0].angle=90;a.fire();
  assert.equal(a.tanks[0].ammo.split,1);assert.equal(a.fire(),false);
  for(let i=0;i<400&&a.shots.length===1;i++)a.step(dt);
  assert.equal(a.shots.length,3);assert.equal(a.tanks[0].ammo.split,1);
});
test('a knockout waits until the shot settles',()=>{
  const a=new Arena(42);a.fire();a.tanks[1].hp=0;
  advance(a,.5);assert.equal(a.phase,'shot');
  advance(a,10);assert.equal(a.phase,'over');
});
test('120 varied shots resolve without locking turns or producing invalid state',()=>{
  const r=seeded(9218);
  for(let map=0;map<15;map++){
    const a=new Arena(1000+map);
    for(let i=0;i<8&&a.phase!=='over';i++){
      const turn=a.player,t=a.tanks[turn];
      t.angle=5+Math.floor(r()*171);t.power=15+Math.floor(r()*86);
      t.shell=(i%3===1&&t.ammo.dig)?'dig':(i%3===2&&t.ammo.split)?'split':'he';
      assert.ok(a.fire());
      for(let j=0;j<120*15&&a.phase==='shot';j++)a.step(dt);
      assert.ok(a.phase==='over'||(a.phase==='aim'&&a.player!==turn));
      for(const p of a.tanks)assert.ok(Number.isFinite(p.hp)&&Number.isFinite(p.y)&&Number.isFinite(p.x));
    }
  }
});
