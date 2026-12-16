import test from 'node:test';
import assert from 'node:assert/strict';
import {Arena,N,C} from '../physics.mjs';

const dt=1/120;
const tick=(a,n,rainAt)=>{for(let i=0;i<n;i++)a.step(dt,rainAt);};
function scene(){
  const a=new Arena(42,{squads:true,water:false,forest:false});
  a.ground.fill(0);a.ground.fill(1,320/C*N);
  return {a,tree:a.addTree(420,320,54)};
}
test('seeded maps generate scattered patches without blocking unit spawns',()=>{
  const trees=seed=>new Arena(seed,{squads:true}).trees.map(t=>t.x);
  const a=new Arena(42,{squads:true}),xs=trees(42);
  assert.ok(xs.length>=8&&xs.some((x,i)=>x-xs[i-1]<36));
  assert.deepEqual(xs,a.trees.map(t=>t.x));
  assert.notDeepEqual(xs,trees(314));
  assert.ok(a.tanks.every(u=>xs.every(x=>Math.abs(x-u.x)>=23)));
});
test('infantry walk through a trunk and leave it intact',()=>{
  const {a,tree}=scene(),t=a.team(0).find(t=>t.kind==='infantry');
  t.x=380;t.y=318;
  assert.ok(a.selectUnit(t.id));assert.ok(a.startDrive());a.steer(1);tick(a,88);
  assert.ok(t.x>tree.x+10);
  assert.ok(!tree.down);
});
test('a tank pauses against a trunk, bulldozes it, then crosses and leaves settled debris',()=>{
  const {a,tree}=scene(),t=a.activeUnit;
  t.x=395;t.y=312;
  assert.ok(a.startDrive());a.steer(1);tick(a,25);
  assert.ok(t.x<tree.x-10&&!tree.down);
  tick(a,115);
  assert.ok(tree.down&&t.x>tree.x+10);
  assert.equal(a.wreck.filter(p=>p.part==='branch').length,3);
  a.steer(0);tick(a,520);
  assert.ok(a.wreck.filter(p=>p.part==='branch').every(p=>p.rest&&!p.gone));
});
test('rifle fire is caught by canopy and chips it before opening a gap',()=>{
  const {a,tree}=scene(),c=tree.cells[1];
  const bullet={x:c.x-4,y:c.y+2,vx:800,vy:0,age:.3,owner:a.activeUnit.id};
  for(let i=0;i<3;i++){a.bullets.push({...bullet});a.updateRifle(dt);}
  assert.equal(c.hp,0);
  assert.ok(tree.cells.slice(2).some(n=>n.hp>0));
});
test('a grazing blast removes part of the canopy without levelling the tree',()=>{
  const {a,tree}=scene();
  a.blast(tree.x+23,tree.top+25,'split');
  assert.ok(tree.cells.some(c=>c.hp===0));
  assert.ok(tree.cells.slice(1).some(c=>c.hp>0)&&!tree.down);
});
test('fire spreads through the crown gradually and heavy rain can put it out',()=>{
  const dry=scene(),wet=scene();
  for(const {a,tree} of [dry,wet])a.lightTree(tree.cells[1]);
  tick(dry.a,105);tick(wet.a,105,()=>1);
  assert.ok(dry.a.treeFires.size>1&&dry.tree.cells.every(c=>c.hp>0));
  assert.equal(wet.a.treeFires.size,0);
  tick(dry.a,800);
  assert.ok(dry.tree.down);
  assert.ok(wet.tree.cells.every(c=>c.hp>0));
});
test('a passing fire drop can light a canopy and still reaches the ground',()=>{
  const {a,tree}=scene();
  for(const u of a.tanks)u.x=u.i?2200:100;
  a.shots.push({x:tree.x,y:tree.top-8,vx:0,vy:475,type:'fireDrop',age:0,owner:-1});
  tick(a,40);
  assert.ok(a.treeFires.size>0);
  assert.ok(a.airImpacts.some(p=>p.y>=tree.y));
});

test('wind rustles foliage and sheds drifting leaves while calm trees stay still',()=>{
  const {a}=scene();
  const tree=a.trees[0],leaf=tree.cells[1];
  a.updateWind=()=>{};
  a.wind=0;
  tick(a,240);
  assert.equal(a.leafOffset(leaf),0);
  assert.equal(a.leaves.length,0);
  a.wind=7;
  tick(a,300);
  assert.ok(a.leafOffset(leaf)>0);
  assert.ok(a.leaves.length>0);
  const debris=a.leaves[0],x=debris.x;
  tick(a,8);
  assert.ok(debris.x>x||debris.fallen);
});
