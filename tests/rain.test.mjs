import test from 'node:test';
import assert from 'node:assert/strict';
import {Arena,N,M,C} from '../physics.mjs';
import {Rain} from '../rain.mjs';
test('showers add real liquid to a dry basin and can build new puddles',()=>{
  const a=new Arena(42,{water:false}),w=a.water;
  a.ground.fill(0);
  for(let x=0;x<N;x++)for(let y=Math.floor((x>100&&x<220?370:325)/C);y<M;y++)a.ground[y*N+x]=1;
  w.terrainChanged();
  const rain=new Rain(42);
  for(let i=0;i<720;i++){rain.step(a,1/60);w.update(1/60);}
  assert.ok(w.count>45);
  assert.ok(w.at(638,366)>.02||w.pos.some((y,i)=>i%2===1&&y<26));
  assert.equal(w.diagnostics().solidHits,0);
  assert.equal(w.mass,w.count*w.particleVolume);
});
test('a surviving tank sheds its own chips, without becoming a wreck',()=>{
  const a=new Arena(42),t=a.tanks[1];
  a.blast(t.x-18,t.y-4,'he');
  assert.ok(t.hp>0&&t.hp<100);
  assert.ok(a.chips.length>6&&a.chips.every(p=>p.vy<0));
  assert.ok(a.chips.some(p=>p.colour==='#ff91ae'));
  assert.equal(a.wreck.length,0);
  for(let i=0;i<320;i++)a.updateChips(1/120);
  assert.equal(a.chips.length,0);
});


test('a forced storm starts immediately and severity increases physical rainfall',()=>{
  const measure=severity=>{
    const rain=new Rain(42);
    const arena=new Arena(42,{water:false});
    let supplied=0;
    arena.water.addRain=drops=>{supplied+=drops.length;};
    rain.setOverride('storm',severity);
    for(let i=0;i<240;i++)rain.step(arena,1/60);
    assert.equal(rain.rate,severity);
    rain.setOverride('dry',severity);
    for(let i=0;i<160;i++)rain.step(arena,1/60);
    assert.equal(rain.rate,0);
    assert.equal(rain.drops.length,0);
    return supplied;
  };
  const normal=measure(1),heavy=measure(4);
  assert.ok(normal>0&&heavy>normal*3);
});

test('storm streaks cover a high sky viewport without supplying extra ground water',()=>{
  const rain=new Rain(42);
  const arena=new Arena(42,{water:false});
  rain.setOverride('storm',2);
  rain.step(arena,1/60);
  const view={x:700,y:-4000,w:1400,h:750,scale:1};
  const streaks=[];
  const ctx={beginPath(){},moveTo(x,y){streaks.push({x,y});},lineTo(){},stroke(){},save(){},restore(){}};
  const mass=rain.massCredit,dropCount=rain.drops.length;
  rain.paint(ctx,view);
  assert.ok(streaks.length>20);
  assert.ok(streaks.every(({x,y})=>x>=680&&x<=2120&&y>=-4000&&y<=-3234));
  assert.equal(rain.massCredit,mass);
  assert.equal(rain.drops.length,dropCount);
  rain.setOverride('dry',2);
  rain.step(arena,1/60);
  streaks.length=0;
  rain.paint(ctx,view);
  assert.equal(streaks.length,0);
});
