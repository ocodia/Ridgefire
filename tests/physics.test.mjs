import test from 'node:test';
import assert from 'node:assert/strict';
import {Arena,ROCK,W,H,C,N,M,DRIVE_SECONDS,DROWN_RATE,tankTrackPose,seeded} from '../physics.mjs';
const dt=1/120;
const advance=(a,s)=>{for(let i=0;i<s*120;i++)a.step(dt);};
test('seeded generation is reproducible and keeps tanks apart and supported',()=>{
  const a=new Arena(10042),b=new Arena(10042),c=new Arena(10043);
  assert.deepEqual(a.ground,b.ground);assert.notDeepEqual(a.ground,c.ground);
  assert.ok(a.tanks[1].x-a.tanks[0].x>450);
  for(const t of a.tanks)assert.ok(a.solid(t.x,t.y+8));
});
test('wind really bends a projectile left or right',()=>{
  const a=new Arena(200),b=new Arena(200); a.wind=-7;b.wind=7;
  a.fire();b.fire();advance(a,.5);advance(b,.5);
  const drift=b.shots[0].x-a.shots[0].x;
  assert.ok(drift>1&&drift<2);
});
test('blast carves a crater, damages a nearby tank, and can cause a fall',()=>{
  const a=new Arena(200),t=a.tanks[1],y=a.surface(t.x);a.phase='shot';
  const before=a.ground.reduce((sum,b)=>sum+b,0);
  a.blast(t.x,y+9,'dig');assert.ok(a.ground.reduce((sum,b)=>sum+b,0)<before);
  assert.ok(t.hp<100&&!a.solid(t.x,y));advance(a,2);assert.ok(t.y>y+10);
});
test('an unsupported slab detaches, falls and becomes terrain again',()=>{
  const a=new Arena(200);a.ground.fill(0);a.tanks.forEach(t=>t.hp=0);
  for(let y=M-5;y<M;y++)for(let x=60;x<80;x++)a.ground[y*N+x]=1;
  for(let y=20;y<25;y++)for(let x=63;x<73;x++)a.ground[y*N+x]=1;
  a.detach();assert.equal(a.chunks.length,1);assert.ok(!a.solid(260,88));
  advance(a,2.4);assert.equal(a.chunks.length,0);assert.ok(a.solid(260,H-25));
});
test('split separates into three projectiles and consumes ammo only once',()=>{
  const a=new Arena(900);a.tanks[0].shell='split';a.tanks[0].angle=90;a.fire();
  assert.equal(a.tanks[0].ammo.split,1);assert.equal(a.fire(),false);
  for(let i=0;i<400&&a.shots.length===1;i++)a.step(dt);
  assert.equal(a.shots.length,3);assert.equal(a.tanks[0].ammo.split,1);
});
test('a knockout waits until the shot settles',()=>{
  const a=new Arena(42);a.fire();a.tanks[1].hp=0;
  advance(a,.5);assert.equal(a.phase,'shot');
  advance(a,10);assert.equal(a.phase,'over');
});
test('120 varied shots resolve without locking turns or producing invalid state',()=>{
  const r=seeded(9218);
  for(let map=0;map<15;map++){
    const a=new Arena(1000+map);
    for(let i=0;i<8&&a.phase!=='over';i++){
      const turn=a.player,t=a.tanks[turn];
      t.angle=5+Math.floor(r()*171);t.power=15+Math.floor(r()*86);
      t.shell=(i%3===1&&t.ammo.dig)?'dig':(i%3===2&&t.ammo.split)?'split':'he';
      assert.ok(a.fire());
      for(let j=0;j<120*15&&a.phase==='shot';j++)a.step(dt);
      assert.ok(a.phase==='over'||(a.phase==='aim'&&a.player!==turn));
      for(const p of a.tanks)assert.ok(Number.isFinite(p.hp)&&Number.isFinite(p.y)&&Number.isFinite(p.x));
    }
  }
});

function driveArena(profile=()=>296){
  const a=new Arena(921,{water:false});
  a.ground.fill(0);
  for(let x=0;x<N;x++){
    for(let y=Math.ceil(profile(x*C)/C);y<M;y++)a.ground[y*N+x]=1;
  }
  a.tanks[0].x=180;a.tanks[1].x=800;
  for(const t of a.tanks)t.y=a.surface(t.x)-8;
  return a;
}
test('driving costs the whole turn, expires, and hands off without a shot',()=>{
  const a=driveArena();
  assert.equal(a.startDrive(),true);
  assert.equal(a.startDrive(),false);
  assert.equal(a.fire(),false);
  assert.equal(a.driveTime,30);
  a.steer(1);advance(a,1.9);
  assert.equal(a.phase,'drive');
  assert.ok(a.tanks[0].x>340);
  a.steer(0);advance(a,DRIVE_SECONDS-2);
  assert.equal(a.phase,'drive');
  advance(a,1.1);
  assert.equal(a.phase,'aim');assert.equal(a.player,1);assert.equal(a.shots.length,0);
  assert.equal(a.tanks[0].ammo.dig,2);
});
test('both directions move and ending early brakes, then gives up the turn',()=>{
  const a=driveArena();
  a.startDrive();a.steer(-1);advance(a,.55);assert.ok(a.tanks[0].x<150);
  const leftmost=a.tanks[0].x;
  a.steer(1);advance(a,.65);assert.ok(a.tanks[0].x>leftmost+8);
  assert.equal(a.endDrive(),true);assert.equal(a.fire(),false);
  advance(a,1.2);
  assert.equal(a.player,1);assert.equal(a.phase,'aim');
});
test('a tank climbs a gradual slope but stops at a vertical face',()=>{
  const a=driveArena(x=>x>=330?188:x>=200?296-(x-200)*.2:296);
  a.startDrive();a.steer(1);advance(a,2.7);
  assert.ok(a.tanks[0].x>265&&a.tanks[0].x<330);
  assert.ok(a.tanks[0].y<275);
});
test('driving off a ledge causes a fall and damage before handing off',()=>{
  const a=driveArena(x=>x<235?232:448);
  a.startDrive();a.steer(1);advance(a,4.4);a.endDrive();advance(a,1.2);
  assert.ok(a.tanks[0].y>420&&a.tanks[0].hp<100&&a.tanks[0].hp>0);
  assert.equal(a.player,1);
});
test('driving into the void loses the round',()=>{
  const a=driveArena(x=>x>=235&&x<=635?Infinity:296);
  a.startDrive();a.steer(1);advance(a,5);
  assert.equal(a.tanks[0].hp,0);assert.equal(a.phase,'over');
});

test('straining tracks gradually remove exposed ground and throw grit',()=>{
  const a=driveArena(x=>x>=227?256:296);
  const mass=()=>a.ground.reduce((sum,b)=>sum+b,0);
  const before=mass();
  a.startDrive();a.steer(1);advance(a,.42);
  const first=mass();
  advance(a,1);
  assert.ok(mass()<first&&mass()<before);
  assert.ok(a.terrainRev>0&&a.dust.length>0);
  a.steer(0);const atRest=mass();advance(a,1);assert.equal(mass(),atRest);
});
test('submersion bubbles and damage stop at air; staying under is fatal',()=>{
  const a=driveArena(),t=a.tanks[0];
  let surface=271;
  a.water.at=(x,y)=>x<430&&y>=surface?1:0;
  a.startDrive();advance(a,1);
  assert.ok(t.submerged&&a.bubbles.length>0);
  assert.equal(t.hp,100-DROWN_RATE);
  surface=282;
  const hp=t.hp;advance(a,1);
  assert.ok(t.wet&&!t.submerged);assert.equal(t.hp,hp);
  surface=271;advance(a,25);
  assert.equal(t.hp,0);assert.ok(t.broken);advance(a,7);assert.equal(a.phase,'over');
});
test('an idle submerged tank survives the opponent’s turn, but drowns if it ends its own turn underwater',()=>{
  const a=driveArena(),t=a.tanks[0];
  a.player=1;t.hp=30;a.water.at=(x,y)=>x<430&&y>260?1:0;
  a.startDrive();advance(a,2);a.endDrive();advance(a,1.5);
  assert.equal(a.player,0);assert.equal(t.hp,30);
  a.startDrive();advance(a,1);assert.equal(t.hp,30-DROWN_RATE);
  t.y-=14;t.air=true;
  a.endDrive();advance(a,.3);assert.equal(a.phase,'rollout');assert.ok(t.hp>0);
  advance(a,8);assert.equal(a.phase,'over');assert.equal(t.hp,0);
});
test('terrain or water changes cannot make a parked tank drift between actions',()=>{
  const a=driveArena(),t=a.tanks[0],parked=[t.x,t.y,t.hp];
  for(let y=73;y<M-4;y++)for(let x=40;x<52;x++)a.ground[y*N+x]=0;
  a.terrainRev++;a.water.at=(x,y)=>x<430&&y>260?1:0;
  advance(a,90);
  assert.deepEqual([t.x,t.y,t.hp],parked);
  assert.equal(a.phase,'aim');
});

test('heavy tracks grip shallow ruts instead of hopping on every cell',()=>{
  const a=driveArena(x=>x<208?288:x<224?296:x<244?292:x<260?300:296);
  const t=a.tanks[0];a.startDrive();a.steer(1);
  let airborne=0,jerk=0,last=t.y;
  for(let i=0;i<180;i++){
    a.step(dt);
    airborne+=Number(t.air);
    jerk=Math.max(jerk,Math.abs(t.rideY-last));
    last=t.rideY;
  }
  assert.ok(t.x>300);
  assert.ok(airborne<5);
  assert.ok(jerk<3);
});

test('each road wheel has limited travel and the belt touches both uphill and downhill terrain',()=>{
  for(const sign of [-1,1]){
    const a=driveArena(x=>300+sign*(x-180)*.65),t=a.tanks[0];
    t.tilt=Math.atan(.65)*sign;t.y=285;t.rideY=282;
    const surface=(x,from)=>a.surface(x,from);
    const rig=tankTrackPose(t,surface);
    assert.equal(rig.wheels.length,5);
    const gaps=rig.lower.map(p=>a.surface(p.x)-p.y);
    assert.ok(Math.min(...gaps)>=.6&&Math.min(...gaps)<1);
    assert.ok(rig.wheels.some(p=>p.contact));
    assert.ok(rig.y>t.rideY+6);
    t.air=true;
    const free=tankTrackPose(t,surface);
    assert.equal(free.y,t.rideY);
    assert.equal(free.lower.some(p=>p.contact),false);
  }
});
test('road wheels follow a shallow rut but the belt bridges a cliff',()=>{
  const a=driveArena(x=>x>=180&&x<188?300:x>=192?365:296),t=a.tanks[0];
  const rig=tankTrackPose(t,(x,y)=>a.surface(x,y));
  const inner=rig.wheels[2],left=rig.wheels[1];
  assert.ok(inner.y>left.y+2);
  assert.ok(rig.lower.every(p=>p.y<308));
});

test('damaged tank engines shake, smoke and spark progressively as health falls',()=>{
  const sample=hp=>{
    const a=new Arena(42,{water:false}),t=a.activeUnit;
    t.hp=hp;
    let pulses=0,smoke=0,sparks=0,shake=0;
    for(let i=0;i<360;i++){
      a.updateTankEngines(1/120);
      pulses+=a.enginePulses.length;
      smoke=Math.max(smoke,t.engineExhaust);
      sparks=Math.max(sparks,a.engineSparks.length);
      shake=Math.max(shake,t.engineShake);
    }
    return {pulses,smoke,sparks,shake};
  };
  assert.deepEqual(sample(100),{pulses:0,smoke:0,sparks:0,shake:0});
  assert.deepEqual(sample(0),sample(100));
  const worn=sample(65),critical=sample(15);
  assert.ok(worn.smoke>0&&worn.shake>0);
  assert.ok(critical.smoke>worn.smoke&&critical.pulses>worn.pulses);
  assert.ok(critical.sparks>0&&critical.shake>worn.shake);
});

test('wounded infantry shed droplets more often at lower health',()=>{
  const count=hp=>{
    const a=new Arena(42,{squads:true,water:false}),u=a.team(0)[2];
    u.hp=hp;
    for(let i=0;i<240;i++)a.updateInfantryInjury(u,1/120);
    return a.splatter.length;
  };
  assert.equal(count(60),0);
  assert.ok(count(35)>0&&count(10)>count(35));
});

test('walking speed drops progressively as infantry enter critical health',()=>{
  const distance=hp=>{
    const a=new Arena(42,{squads:true,water:false,forest:false});
    a.ground.fill(0);
    a.ground.fill(1,100*N);
    const t=a.team(0)[2];
    Object.assign(t,{x:1000,y:398,hp});
    assert.ok(a.selectUnit(t.id)&&a.startDrive());
    a.steer(1);
    for(let i=0;i<120;i++)a.step(1/120);
    return t.x-1000;
  };
  const healthy=distance(60);
  assert.equal(distance(45),healthy);
  const wounded=distance(25),critical=distance(5);
  assert.ok(healthy>wounded&&wounded>critical);
  assert.ok(critical>healthy*.5&&critical<healthy*.68);
});

test('damaged tanks drive slower and their speed dips with engine sputters',()=>{
  const drive=hp=>{
    const a=new Arena(42,{water:false,forest:false});
    a.ground.fill(0);
    // Keep the track surface stable so the speed dip isolates engine damage.
    a.ground.fill(ROCK,100*N);
    const t=a.activeUnit;
    Object.assign(t,{x:1000,y:392,hp});
    a.startDrive();a.steer(1);
    let low=Infinity,high=0;
    for(let i=0;i<240;i++){
      a.step(1/120);
      if(i<120)continue;
      low=Math.min(low,a.driveVx);
      high=Math.max(high,a.driveVx);
    }
    return {distance:t.x-1000,dip:high-low};
  };
  const healthy=drive(100),damaged=drive(40),critical=drive(10);
  assert.ok(healthy.distance>damaged.distance&&damaged.distance>critical.distance);
  assert.ok(healthy.dip<1&&damaged.dip>healthy.dip&&critical.dip>damaged.dip);
  assert.ok(critical.distance>healthy.distance*.35);
});
