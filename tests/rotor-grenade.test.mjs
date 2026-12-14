import test from 'node:test';
import assert from 'node:assert/strict';
import {Arena,N,C} from '../physics.mjs';

const dt=1/120;
const tick=(a,n)=>{for(let i=0;i<n;i++)a.step(dt);};
function flat(){
  const a=new Arena(42,{squads:true,water:false});
  a.ground.fill(0);
  a.ground.fill(1,320/C*N);
  return a;
}
test('low hovers kick up more debris than high hovers without eroding the map',()=>{
  const counts=[12,39,72].map(gap=>{
    const a=flat(),h=a.team(0).at(-1);
    h.x=350;h.y=320-h.foot-gap;h.landed=false;h.air=true;
    const rev=a.terrainRev;
    tick(a,120);
    assert.equal(a.terrainRev,rev);
    return a.dust.length;
  });
  assert.ok(counts[0]>counts[1]&&counts[1]>0,counts.join(', '));
  assert.equal(counts[2],0);
});
test('parked or powerless helicopters do not kick up debris',()=>{
  for(const landed of [true,false]){
    const a=flat(),h=a.team(0).at(-1);
    h.x=350;h.y=300;h.landed=landed;h.air=!landed;
    if(!landed)h.fuel=0;
    tick(a,80);
    assert.equal(a.dust.length,0);
  }
});
test('a grenade striking infantry directly detonates and defeats them at full health',()=>{
  const a=flat(),t=a.team(1).find(u=>u.kind==='infantry');
  t.x=350;t.y=318;
  a.shots.push({x:333,y:t.y-7,vx:420,vy:0,age:.4,type:'grenade',owner:a.activeUnit.id});
  tick(a,4);
  assert.equal(t.hp,0);
  assert.equal(a.shots.length,0);
  assert.equal(a.flashes.length,1);
});
test('grenade splash hits infantry harder than tanks without an automatic kill',()=>{
  const a=flat(),t=a.team(1).find(u=>u.kind==='infantry'),tank=a.team(1)[0];
  t.x=tank.x=350;t.y=tank.y=300;
  a.blast(327,300,'grenade');
  assert.ok(t.hp>0&&60-t.hp>=45);
  assert.equal(100-tank.hp,28);
});
