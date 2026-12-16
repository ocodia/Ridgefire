import test from 'node:test';
import assert from 'node:assert/strict';
import {Arena,N,types} from '../physics.mjs';

const dt=1/120;
function setup(){
  const a=new Arena(42,{squads:true,water:false,forest:false});
  a.ground.fill(0);a.ground.fill(1,100*N);
  for(const s of a.tanks){
    s.x=s.i?2050+s.id*45:100+s.id*35;s.y=400-s.foot;
  }
  return a;
}
test('the same nearby blast throws infantry much farther than a tank and only survivors move',()=>{
  const results=[];
  for(const i of [2,0]){
    const a=setup(),u=a.team(0)[i],victim=a.team(1)[2];
    u.x=524;const y0=u.y;
    victim.x=500;victim.y=398;victim.hp=1;
    a.blast(500,y0-(u.kind==='tank'?4:8)-23,'he');
    assert.ok(u.hp>0&&u.air&&u.dropVx>0&&u.vy<0);
    assert.equal(victim.hp,0);assert.ok(victim.dropVx==null);
    let top=u.y;
    for(let k=0;k<150;k++){a.step(dt);top=Math.min(top,u.y);}
    assert.ok(u.x>524);assert.equal(u.blastAir,false);
    results.push({travel:u.x-524,lift:y0-top});
  }
  assert.ok(results[0].travel>3*results[1].travel,JSON.stringify(results));
  assert.ok(results[0].lift>results[1].lift,JSON.stringify(results));
});
test('blast shove fades with distance and is absent beyond the drawn explosion',()=>{
  const kicks=[19,34,types.dynamite.radius+1].map(dx=>{
    const a=setup(),u=a.team(0)[2];
    u.x=500-dx;u.y=343;
    a.blast(500,335,'dynamite');
    return u.dropVx??0;
  });
  assert.ok(kicks[0]<kicks[1]&&kicks[1]<0);
  assert.equal(kicks[2],0);
});
test('an inactive helicopter drifts from a blast then hovers at its new position',()=>{
  const a=setup(),h=a.team(1).at(-1);
  h.x=524;h.y=220;h.landed=false;h.air=true;
  const fuel=h.fuel;
  a.blast(500,228,'he');
  assert.ok(h.blastDrift&&h.hp>0&&h.vx>0);
  for(let k=0;k<300;k++)a.step(dt);
  assert.ok(h.x>530&&h.y<220);
  assert.equal(h.blastDrift,false);assert.equal(h.fuel,fuel);
  const {x,y}=h;a.step(dt);assert.deepEqual([h.x,h.y],[x,y]);
});
test('knockback cannot move an airborne unit through a solid wall',()=>{
  const a=setup(),u=a.team(0)[2];
  u.x=534;u.y=374;
  for(let j=0;j<100;j++)a.ground[j*N+139]=1;
  a.blast(500,367,'he');
  assert.ok(u.dropVx>0);
  for(let k=0;k<220;k++)a.step(dt);
  assert.ok(u.x<556&&u.x>534);
  assert.equal(u.blastAir,false);
});

test('an infantryman well inside a large blast visibly tumbles and travels several body lengths',()=>{
  for(const direction of [-1,1]){
    const a=setup(),u=a.team(0)[2],x0=1100+36*direction,y0=u.y;
    u.x=x0;
    a.blast(1100,y0-8,'he');
    let top=y0,turn=0;
    for(let k=0;k<200&&u.blastAir;k++){
      a.step(dt);top=Math.min(top,u.y);turn=Math.max(turn,Math.abs(u.blastAngle));
    }
    assert.ok((u.x-x0)*direction>85,`travelled ${u.x-x0}px`);
    assert.ok(y0-top>20,`rose ${y0-top}px`);
    assert.ok(turn>Math.PI);
    assert.ok(u.hp>0);
    assert.equal(u.blastAngle,0);
  }
});

test('blast daze benches the infantry for its team’s next complete turn',()=>{
  const a=setup(),u=a.team(0)[2];u.x=1115;u.hp=100;
  a.blast(1100,u.y-8,'he');
  assert.ok(u.blastAir);assert.ok(!u.dazed);
  for(let k=0;k<240&&u.blastAir;k++)a.step(dt);
  assert.ok(u.hp>0&&!u.air);
  assert.ok(u.dazed>=2&&u.dazed<=3);assert.ok(a.infantryProne(u));
  assert.equal(a.selectUnit(u.id),false);
  for(let k=0;k<400;k++)a.step(dt);
  assert.equal(u.dazed,0,'the initial timer expired');
  assert.ok(a.infantryProne(u),'still lying down while benched');
  assert.equal(a.selectUnit(u.id),false);
  a.advanceTurn();assert.equal(a.player,1);
  a.turnCursor[0]=u.slot;
  a.advanceTurn();assert.equal(a.player,0);
  assert.notEqual(a.activeUnit,u,'automatic selection skips a dazed unit');
  assert.ok(a.infantryProne(u));
  assert.equal(a.selectUnit(u.id),false);
  a.advanceTurn();a.advanceTurn();
  assert.equal(a.infantryProne(u),false,'stands once available again');
  assert.ok(a.selectUnit(u.id));assert.ok(a.startDrive());
});

test('a side with only dazed survivors skips that turn without losing',()=>{
  const a=setup(),u=a.team(1)[2];
  for(const t of a.team(1))if(t!==u)t.hp=0;
  u.dazedThrough=1;
  a.advanceTurn();
  assert.equal(a.player,0);assert.equal(a.phase,'aim');
  a.advanceTurn();assert.equal(a.player,1);assert.equal(a.activeUnit,u);
  assert.ok(a.startDrive());
});
test('lethal blast hits burst into debris immediately and never start recovery',()=>{
  const a=setup(),u=a.team(0)[2];u.x=1080;u.hp=1;
  u.dazed=2;u.dazedThrough=1;
  const position=[u.x,u.y];
  a.blast(1100,u.y-8,'he');
  assert.equal(u.hp,0);
  assert.ok(u.broken&&!u.dazed&&!u.blastAir);
  assert.equal(u.dazedThrough,null);
  assert.deepEqual([u.x,u.y],position);
  assert.ok(a.wreck.some(f=>f.unit===u.id));
  assert.ok(a.splatter.length>=26);
  assert.equal(a.flashes.length,1);
});
