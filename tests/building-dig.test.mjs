import test from 'node:test';
import assert from 'node:assert/strict';
import {Arena,N,M,C,HELIPAD} from '../physics.mjs';
const step=(a,ticks)=>{for(let i=0;i<ticks;i++)a.step(1/120);};
function scene(dir=1,material=2){
  const a=new Arena(42,{squads:true,water:false,forest:false});
  a.ground.fill(0);a.ground.fill(1,80*N);
  for(let row=65;row<80;row++)for(let col=100;col<103;col++)a.ground[row*N+col]=material;
  for(const t of a.tanks){t.x=t.i?2100:100;t.y=320-t.foot;}
  const t=a.team(0).find(t=>t.kind==='infantry');
  t.x=dir>0?388:424;
  assert.ok(a.selectUnit(t.id));assert.ok(a.startDrive());
  return {a,t};
}
for(const dir of [-1,1])test('infantry can dig through a building wall in direction '+dir,()=>{
  const {a,t}=scene(dir);
  a.steer(dir);step(a,85);
  assert.equal(a.material(406,310),2,'walking should not damage the wall');
  assert.ok(dir*(t.x-406)<0);
  a.toggleDig();a.setShovel(true);a.steer(dir);step(a,340);
  assert.ok(dir*(t.x-406)>12,'infantry pass through the breach');
  assert.notEqual(a.material(406,310),2);
  assert.ok(a.chunks.length||a.ground.includes(5),'unsupported wall leaves rubble');
});
test('built walls can be breached, but the helipad remains protected',()=>{
  for(const material of [7,HELIPAD]){
    const {a,t}=scene(1,material);
    a.toggleDig();a.setShovel(true);a.steer(1);step(a,300);
    if(material===7)assert.ok(t.x>420);
    else {assert.ok(t.x<400);assert.equal(a.material(406,310),HELIPAD);}
  }
});
test('a diagonal cut can remove a building tile while preserving its next footing',()=>{
  const {a,t}=scene();
  t.x=396;
  a.toggleDig();a.setShovel(true);a.steer(1);a.setDigPitch(-1);
  // This supported wall gives the angled tunnel a step to stand on.
  const topBefore=t.y;
  step(a,40);
  assert.ok(t.x>=404&&t.y<topBefore);
  assert.equal(a.material(405,303),0);
  assert.equal(a.material(405,318),2);
});
