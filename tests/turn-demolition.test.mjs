import test from 'node:test';
import assert from 'node:assert/strict';
import {Arena,C,N,M,normaliseTurnSeconds} from '../physics.mjs';

const dt=1/120;
test('turn length is bounded and takes effect on the next turn',()=>{
  assert.equal(normaliseTurnSeconds(NaN),30);
  assert.equal(normaliseTurnSeconds(0),10);
  assert.equal(normaliseTurnSeconds(200),120);
  assert.equal(normaliseTurnSeconds(47.2),47);
  const a=new Arena(42,{squads:true,water:false,turnSeconds:10});
  a.startDrive();
  assert.equal(a.driveBudget,10);
  a.turnSeconds=47;
  for(let i=0;i<1199;i++)a.step(dt);
  assert.equal(a.phase,'drive');
  a.step(dt);
  assert.equal(a.phase,'rollout');
  for(let i=0;i<500&&a.phase==='rollout';i++)a.step(dt);
  assert.equal(a.phase,'aim');
  a.startDrive();
  assert.equal(a.driveBudget,47);
  assert.equal(a.driveTime,47);
});
function wallFixture(dir=1){
  const a=new Arena(42,{squads:true,water:false}),g=a.ground,col=150,floor=82;
  g.fill(0);g.fill(1,floor*N);
  for(let x=col;x<col+3;x++){
    for(let y=floor-10;y<floor;y++)g[y*N+x]=2;
    g[(floor-10)*N+x]=3;
  }
  const t=a.activeUnit;t.x=col*C+(dir>0?-12:24);t.y=floor*C-t.foot;
  return {a,t,g,col,floor};
}
for(const dir of [-1,1])test('tanks grind through a building gradually, direction '+dir,()=>{
  const {a,t,g,col,floor}=wallFixture(dir),x=t.x;
  a.startDrive();a.steer(dir);
  for(let i=0;i<12;i++)a.step(dt);
  assert.ok(g[(floor-3)*N+col]);
  let collapsed=false;
  for(let i=0;i<330;i++){a.step(dt);collapsed||=a.chunks.some(p=>p.cells.some(c=>c[2]===3));}
  assert.ok((t.x-x)*dir>55,'tank emerged on the other side');
  assert.ok(collapsed,'unsupported roof fell after its wall was cut');
  for(let c=col;c<col+3;c++)assert.notEqual(g[(floor-10)*N+c],3);
  assert.ok(g[(M-1)*N+col]);
});
test('a tank does not chip a building when steering is released',()=>{
  const {a,t,g,col,floor}=wallFixture();
  a.startDrive();a.steer(1);
  for(let i=0;i<14;i++)a.step(dt);
  a.steer(0);
  const wall=g.slice();
  for(let i=0;i<80;i++)a.step(dt);
  assert.equal(t.hp,100);
  assert.deepEqual(g,wall);
  assert.equal(g[(floor-3)*N+col],2);
});
