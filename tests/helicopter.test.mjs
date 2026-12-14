import test from 'node:test';
import assert from 'node:assert/strict';
import {Arena,HELI_FUEL,HELIPAD,N,C} from '../physics.mjs';

const dt=1/120;
const tick=(a,n)=>{for(let i=0;i<n;i++)a.step(dt);};
function active(){
  const a=new Arena(42,{squads:true,water:false}),h=a.team(0).at(-1);
  assert.equal(h.kind,'helicopter');
  assert.ok(a.selectUnit(h.id));
  assert.ok(a.startDrive());
  return {a,h};
}
function lift(a,h,n=100){
  a.steerFlight(-1);tick(a,n);a.steerFlight(0);
  assert.ok(!h.landed&&h.air);
}
test('each helicopter spawns on its own service pad with a separate full loadout',()=>{
  for(let seed=0;seed<20;seed++){
    const a=new Arena(seed*7933,{squads:true});
    for(const team of [0,1]){
      const h=a.team(team).at(-1),pad=a.helipads[team];
      assert.equal(h.x,pad.x);assert.equal(h.y+h.foot,pad.y);
      assert.equal(a.material(h.x,pad.y),HELIPAD);
      assert.ok(pad.base-pad.y>=40);
      assert.ok(a.water.at(h.x,pad.y-2)<.1);
      for(const wall of [h.x-16,h.x+16]){
        assert.equal(a.material(wall,pad.y+12),2);
        assert.equal(a.material(wall,pad.base),1);
      }
      assert.equal(h.fuel,HELI_FUEL);
      assert.deepEqual(h.ammo,{heliMissile:3,heliBomb:2});
      assert.equal(h.landed,true);
    }
  }
});
test('rooftop pad is anchored to the building, not suspended after its supports are removed',()=>{
  const a=new Arena(42,{squads:true,water:false}),pad=a.helipads[0];
  const {x,y,base}=pad;
  a.detach();
  assert.ok(a.padReady(pad));
  for(let xx=x-24;xx<x+24;xx+=C)
    a.ground[((base-2*C)/C)*N+xx/C]=0;
  a.detach();
  assert.equal(a.padReady(pad),false);
  assert.ok(a.chunks.some(chunk=>chunk.cells.some(([cx,cy,material])=>cx===x&&cy===y&&material===HELIPAD)));
});
test('flight accelerates gradually, brakes into hover and holds position between turns',()=>{
  const {a,h}=active(),y=h.y;
  a.steerFlight(-1);tick(a,12);
  assert.ok(y-h.y>0&&y-h.y<6);
  lift(a,h);
  a.steer(1);tick(a,120);a.steer(0);tick(a,122);
  assert.ok(h.x>110);
  assert.ok(Math.abs(h.vx)<1&&Math.abs(h.vy)<1);
  assert.ok(h.fuel<HELI_FUEL);
  assert.ok(a.endDrive());const xy=[h.x,h.y];
  tick(a,250);
  assert.equal(a.player,1);
  assert.deepEqual([h.x,h.y],xy);
});
for(const shell of ['heliMissile','heliBomb']){
  test(shell+' ends flight immediately and hands off after the shot resolves',()=>{
    const {a,h}=active();
    assert.equal(a.fire(),false);
    lift(a,h,80);
    a.steer(-1);
    h.shell=shell;
    const stock=h.ammo[shell],xy=[h.x,h.y];
    assert.ok(a.fire());
    assert.equal(h.ammo[shell],stock-1);
    assert.equal(a.phase,'shot');
    assert.deepEqual([a.flightY,a.driveDir,h.vx,h.vy],[0,0,0,0]);
    assert.equal(a.shots.length,1);
    assert.equal(a.shots[0].type,shell);
    if(shell==='heliBomb')assert.ok(a.shots[0].vy>0);
    assert.equal(a.fire(),false);
    assert.equal(h.ammo[shell],stock-1);
    for(let i=0;i<2200&&a.player===0;i++)a.step(dt);
    assert.equal(a.player,1);
    if(h.hp)assert.deepEqual([h.x,h.y],xy);
  });
}
test('landing on the home pad refuels, reloads and ends the turn; starting on it does not',()=>{
  const {a,h}=active();
  h.ammo.heliMissile=0;h.ammo.heliBomb=0;
  tick(a,30);assert.equal(a.phase,'drive');assert.equal(h.serviceSerial,0);
  lift(a,h,68);
  a.steerFlight(1);
  for(let i=0;i<280&&!h.landed;i++)a.step(dt);
  assert.equal(h.landed,true);
  assert.equal(h.fuel,HELI_FUEL);
  assert.deepEqual(h.ammo,{heliMissile:3,heliBomb:2});
  assert.equal(h.serviceSerial,1);
  assert.equal(a.phase,'rollout');
  tick(a,250);
  assert.equal(a.player,1);
});
test('an idle hovering opponent can be hit by a rifle round and its wreck falls',()=>{
  const {a,h}=active();
  lift(a,h,105);
  a.endDrive();tick(a,110);
  assert.equal(a.player,1);
  const hit=a.hitUnit(h.x,h.y,{owner:a.activeUnit.id,age:.1});
  assert.equal(hit,h);
  h.hp=4;
  a.bullets.push({x:h.x+23,y:h.y,vx:-900,vy:0,owner:a.activeUnit.id,age:.1});
  tick(a,5);
  assert.equal(h.hp,0);
  assert.ok(a.wreck.some(p=>p.unit===h.id&&p.part==='rotor'));
  const skid=a.wreck.find(p=>p.unit===h.id&&p.part==='skid'),y=skid.y;
  tick(a,90);
  assert.ok(skid.y>y);
});

function impactScene(){
  const a=new Arena(42,{squads:true,water:false}),h=a.team(1).at(-1);
  h.x=350;h.y=95;h.landed=false;h.air=true;
  return {a,h};
}
for(const type of ['he','dig','split','rocket']){
  test(type+' hull impact destroys a full-health helicopter',()=>{
    const {a,h}=impactScene();
    a.shots.push({x:h.x-22,y:h.y-1,vx:420,vy:0,age:.3,child:true,type,owner:a.activeUnit.id});
    tick(a,4);
    assert.equal(h.hp,0);
    assert.ok(a.wreck.some(p=>p.unit===h.id&&p.part==='rotor'));
  });
}
test('dynamite touching the helicopter hull destroys it; a nearby charge only damages it',()=>{
  for(const distance of [0,24]){
    const {a,h}=impactScene();
    a.charge={x:h.x+distance,y:h.y-1,left:dt/2};
    tick(a,1);
    if(!distance)assert.equal(h.hp,0);
    else assert.ok(h.hp>0&&h.hp<80);
  }
});
test('a tank shell that hits terrain near a helicopter only deals splash damage',()=>{
  const {a,h}=impactScene();
  a.blast(h.x+25,h.y,'he');
  assert.ok(h.hp>0&&h.hp<80);
});
