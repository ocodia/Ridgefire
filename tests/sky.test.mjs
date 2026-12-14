import test from 'node:test';
import assert from 'node:assert/strict';
import {bankDensity,skyDrift} from '../sky.mjs';

test('high clouds drift with the wind, with a slower distant band',()=>{
  for(const d of [0,1]){assert.equal(skyDrift(0,d),0);assert.equal(skyDrift(-4,d),-skyDrift(4,d));}
  assert.ok(skyDrift(4,1)>skyDrift(4,0));
});
test('cloud field wraps seamlessly without repeating at viewport width',()=>{
  const scan=x=>Array.from({length:80},(_,i)=>x(i/80,.53));
  const density=bankDensity(42,1),a=scan(density);
  for(let i=0;i<80;i++)assert.ok(Math.abs(a[i]-density(1+i/80,.53))<1e-9);
  assert.ok(a.some((d,i)=>Math.abs(d-density((i/80+.25)%1,.53))>.15));
  assert.equal(density(.37,0),0);assert.equal(density(.37,1),0);
});


test('cloud banks evolve gradually and retain a seamless wrap as they evolve',()=>{
  const density=bankDensity(42,1);
  const samples=Array.from({length:90},(_,i)=>i/90);
  const difference=t=>Math.max(...samples.map(x=>Math.abs(density(x,.58,t)-density(x,.58,0))));
  assert.ok(difference(1)<.1);
  assert.ok(difference(24)>difference(1)*3);
  assert.ok(Math.abs(density(.3,.58,24)-density(1.3,.58,24))<1e-9);
  assert.ok(skyDrift(7,1)<25);
});
