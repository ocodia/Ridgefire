import test from 'node:test';
import assert from 'node:assert/strict';
import {Arena,DYNAMITE_FUSE,TANKS_PER_TEAM} from '../physics.mjs';

const dt=1/120;
function arena(){
  const a=new Arena(42,{squads:true,water:false});
  const unit=a.team(0)[TANKS_PER_TEAM];
  assert.ok(a.selectUnit(unit.id));
  assert.ok(a.startDrive());
  unit.shell='dynamite';
  return {a,unit};
}
test('infantry place a stationary charge, retreat, and detonate at five seconds',()=>{
  const {a,unit}=arena(),initial=unit.ammo.dynamite;
  assert.ok(a.fire());
  assert.equal(unit.ammo.dynamite,initial-1);
  assert.equal(a.phase,'drive');
  const {x,y}=a.charge;
  assert.ok(a.solid(x,y+8));
  a.steer(unit.facing);
  for(let n=1;n<120*DYNAMITE_FUSE;n++)a.step(dt);
  assert.ok(Math.abs(unit.x-x)>16);
  assert.equal(a.charge.x,x);
  assert.equal(a.charge.y,y);
  assert.deepEqual(a.flashes,[]);
  a.step(dt);
  assert.equal(a.charge,null);
  assert.equal(a.phase,'shot');
  assert.equal(a.flashes[0].x,x);
  assert.ok(!a.solid(x,y+8));
});
test('ending the turn does not skip the fuse or let the next side act early',()=>{
  const {a,unit}=arena();
  assert.ok(a.fire());
  assert.equal(a.fire(),false);
  unit.shell='rifle';
  assert.equal(a.fire(),false);
  assert.equal(a.toggleStrike(),false);
  assert.equal(a.toggleBuild(),false);
  assert.ok(a.endDrive());
  for(let n=1;n<120*DYNAMITE_FUSE;n++)a.step(dt);
  assert.equal(a.player,0);
  assert.equal(a.phase,'rollout');
  assert.ok(a.charge);
  a.step(dt);
  assert.equal(a.phase,'shot');
  for(let n=0;n<1200&&a.phase==='shot';n++)a.step(dt);
  assert.equal(a.player,1);
  assert.equal(a.phase,'aim');
});
test('tanks, airborne infantry and empty stocks cannot plant',()=>{
  const a=new Arena(42,{squads:true,water:false});
  a.startDrive();
  assert.ok(!a.rounds(a.activeUnit).includes('dynamite'));
  assert.equal(a.plant(),false);
  const b=arena();
  b.unit.air=true;
  assert.equal(b.a.fire(),false);
  b.unit.air=false;b.unit.ammo.dynamite=0;
  assert.equal(b.a.fire(),false);
});
