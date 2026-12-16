import test from 'node:test';
import assert from 'node:assert/strict';
import {Atmosphere,Vapour,vapourGrid} from '../atmosphere.mjs';
import {Arena} from '../physics.mjs';
const {width:w,height:h,cell,top,dt}=vapourGrid;
function centre(air){
  let sum=0,x=0,y=0;
  for(let i=0;i<air.d.length;i++){const a=air.d[i];sum+=a;x+=(i%w)*a;y+=Math.floor(i/w)*a;}
  return {x:x/sum,y:y/sum,sum};
}
test('warm vapour rises, drifts downwind and fades',()=>{
  const air=new Vapour();air.deposit(78,55,2,2,0,0,3);
  const before=centre(air);
  for(let i=0;i<45;i++)air.step(6,i*dt);
  const after=centre(air);
  assert.ok(after.x>before.x+3);
  assert.ok(after.y<before.y-2);
  assert.ok(after.sum>0&&after.sum<before.sum);
});
test('a solid wall blocks density rather than letting the field leak through',()=>{
  const air=new Vapour();
  for(let y=0;y<h;y++)air.solid[y*w+80]=1;
  for(let i=0;i<50;i++){air.deposit(78,55,.2,.2,3,0,2);air.step(7,i*dt);}
  assert.ok(centre(air).sum>0);
  for(let y=0;y<h;y++)for(let x=80;x<w;x++)assert.equal(air.d[y*w+x],0);
});


test('tank exhaust enters the shared airflow with crater smoke and evaporator vapour',()=>{
  const deposits=[];
  const air={sync(){},isSolid(){return false;},step(){},deposit(...input){deposits.push(input);}};
  const atmosphere=new Atmosphere(42,0,air);
  const tank={kind:'tank',hp:15,x:600,y:380,facing:1,engineExhaust:.9};
  const arena={wind:0,tanks:[tank],flashes:[],shots:[],
    craterEmbers:[{x:900,y:380,life:1,max:1}],evaporators:[{x:1200,vent:360,steam:.5}]};
  atmosphere.step(arena);
  assert.equal(deposits.length,4);
  const [exhaustX,exhaustY]=deposits[1];
  assert.ok((exhaustX+.5)*cell<tank.x&&(exhaustY+.5)*cell+top<tank.y);
  assert.ok(deposits[1][2]>deposits[0][2]);
  assert.ok(deposits[1][4]<0&&deposits[1][5]<0);
  deposits.length=0;
  tank.submerged=true;
  atmosphere.step(arena);
  assert.equal(deposits.length,3);
});

test('shell smoke keeps spawning while the projectile flies high above the old sky edge',()=>{
  const arena=new Arena(42,{water:false});
  arena.shots.push({x:1200,y:-1200,vx:125,vy:-90,type:'he',age:0});
  for(let i=0;i<30;i++)arena.step(1/120);
  assert.ok(arena.wake.length>5);
  assert.ok(arena.wake.every(p=>p.y<-1150));
  arena.shots.length=0;
  for(let i=0;i<150;i++)arena.step(1/120);
  assert.equal(arena.wake.length,0);
});
