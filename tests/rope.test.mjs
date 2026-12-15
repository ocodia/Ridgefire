import test from 'node:test';
import assert from 'node:assert/strict';
import {Arena,W,N,C} from '../physics.mjs';

const dt=1/120;
function step(a,n){for(let i=0;i<n;i++)a.step(dt);}
function setup(){
  const a=new Arena(42,{squads:true,water:false,forest:false});
  a.ground.fill(0);
  a.ground.fill(1,100*N);
  const h=a.team(0).at(-1),u=a.team(0)[2],enemy=a.team(1)[2];
  h.x=500;h.y=327;h.landed=false;h.air=true;
  for(const t of a.tanks.filter(t=>t.kind!=='helicopter')){t.x=t.i?W-200:200;t.y=400-t.foot;}
  u.x=504;enemy.x=500;
  assert.ok(a.selectUnit(h.id));assert.ok(a.startDrive());
  return {a,h,u,enemy};
}
test('rope can reach only nearby friendly infantry along a clear line',()=>{
  const {a,h,u,enemy}=setup();
  assert.equal(a.ropeTarget(),u);
  const column=Math.floor(h.x/C),row=90;
  a.ground.fill(2,row*N+column-5,row*N+column+6);
  assert.equal(a.ropeTarget(),null);
  a.ground.fill(0,row*N+column-5,row*N+column+6);
  u.x+=28;
  assert.equal(a.ropeTarget(),null);
  assert.equal(a.toggleRope(),false);
  u.x=504;
  assert.ok(a.toggleRope());
  assert.equal(u.carriedBy,h.id);
  assert.equal(enemy.carriedBy,undefined);
});
test('passenger trails a flying helicopter and stays attached across the handoff',()=>{
  const {a,h,u}=setup();
  assert.ok(a.toggleRope());
  a.steerFlight(-1);step(a,80);a.steerFlight(0);
  a.steer(1);step(a,32);
  assert.ok(u.x<h.x-4);
  assert.ok(u.y<380);
  assert.ok(a.endDrive());step(a,180);
  assert.equal(a.phase,'aim');
  assert.equal(a.player,1);
  assert.equal(u.carriedBy,h.id);
  assert.equal(h.rope.unit,u.id);
  a.advanceTurn();
  assert.equal(a.selectUnit(u.id),false);
  assert.ok(a.selectUnit(h.id));assert.ok(a.startDrive());
  assert.ok(a.toggleRope());
  assert.equal(u.carriedBy,null);
  assert.equal(h.rope,null);
  assert.equal(a.phase,'drive');
  a.endDrive();step(a,250);
  assert.equal(u.y,398);
  assert.equal(u.air,false);
});
test('losing either unit clears the attachment',()=>{
  for(const carrierDies of [true,false]){
    const {a,h,u}=setup();a.toggleRope();
    const victim=carrierDies?h:u;
    a.hurt(victim,victim.hp,victim.x,victim.y);
    assert.equal(h.rope,null);
    assert.equal(u.carriedBy,null);
    if(carrierDies)assert.equal(u.air,true);
  }
});

test('a high dry drop is fatal and splashes only on landing; a low drop is safe',()=>{
  for(const high of [false,true]){
    const {a,h,u}=setup();a.toggleRope();
    if(high){h.y=150;step(a,15);}
    a.toggleRope();assert.equal(a.splatter.length,0);
    for(let i=0;i<240&&u.air&&u.hp;i++)a.step(dt);
    if(high){
      assert.equal(u.hp,0);assert.ok(a.splatter.some(p=>p.chunk));assert.ok(a.splatter.some(p=>!p.chunk&&p.vy<0));
      step(a,420);assert.equal(a.splatter.length,0);
    }else{assert.equal(u.hp,60);assert.equal(a.splatter.length,0);}
  }
});

test('rifle hits spray droplets, lethal hits burst once, and drowning does neither',()=>{
  const {a,u}=setup(),owner=a.team(1)[2].id;
  u.x=800;
  const hit=()=>{a.bullets.push({x:u.x-12,y:u.y-7,vx:900,vy:0,owner,age:.3});step(a,4);};
  hit();assert.equal(u.hp,55);assert.equal(a.splatter.length,4);
  assert.ok(a.splatter.every(p=>!p.chunk));
  u.hp=1;hit();assert.equal(u.hp,0);assert.equal(a.splatter.length,22);
  const count=a.splatter.length;a.breakUnit(u,u.x,u.y,'rifle');assert.equal(a.splatter.length,count);
  const dry=new Arena(42,{squads:true,water:false});
  const inf=dry.team(0)[2];inf.hp=0;dry.breakUnit(inf);assert.equal(dry.splatter.length,0);
});

test('the helicopter can lift a friendly tank, keep it over the handoff and set it down',()=>{
  const {a,h,u}=setup(),tank=a.team(0)[0],enemy=a.team(1)[0];
  u.x=125; tank.x=504;enemy.x=500;
  assert.equal(a.ropeTarget(h),tank);
  assert.ok(a.toggleRope());assert.equal(tank.carriedBy,h.id);assert.equal(enemy.carriedBy,undefined);
  a.steerFlight(-1);step(a,110);a.steerFlight(0);a.steer(1);step(a,30);
  assert.ok(tank.y<380&&tank.x<h.x);
  a.endDrive();step(a,130);assert.equal(tank.carriedBy,h.id);
  a.advanceTurn();assert.equal(a.selectUnit(tank.id),false);
  assert.ok(a.selectUnit(h.id));assert.ok(a.startDrive());assert.ok(a.toggleRope());
  a.endDrive();step(a,250);
  assert.ok(tank.hp);assert.equal(tank.carriedBy,null);assert.equal(tank.y+tank.foot,400);
});
