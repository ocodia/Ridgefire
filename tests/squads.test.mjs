import test from 'node:test';
import assert from 'node:assert/strict';
import {Arena,N,M,C,DRIVE_SECONDS} from '../physics.mjs';
const dt=1/120;
const advance=(a,s)=>{for(let i=0;i<120*s;i++)a.step(dt);};
function ready(a){
  for(let n=0;n<120*18&&!['aim','over'].includes(a.phase);n++)a.step(dt);
  assert.ok(['aim','over'].includes(a.phase));
}
const map=()=>new Arena(42,{squads:true});
test('the prototype has 2 tanks and 3 infantry per side on one playable map',()=>{
  const a=map();
  for(const side of [0,1]){
    assert.deepEqual(a.team(side).map(t=>t.kind),['tank','tank','infantry','infantry','infantry']);
    for(const t of a.team(side)){
      assert.ok(Number.isFinite(t.y)&&!a.solid(t.x,t.y-6));
      assert.ok(a.solid(t.x,t.y+t.foot));
      assert.ok(a.water.at(t.x,t.y)<.15);
    }
  }
  assert.equal(a.material(550,353),4);
  assert.equal(a.material(890,300),2);
  assert.equal(a.material(626,403),4);
  assert.ok(a.water.count>100);
});
test('turns alternate, rotate past defeated units, and share one move-and-fire budget',()=>{
  const a=map();a.tanks[1].hp=0;a.tanks[1].broken=true;
  assert.equal(a.activeUnit.id,0);assert.equal(a.fire(),false);
  assert.ok(a.startDrive());assert.equal(a.driveTime,DRIVE_SECONDS);
  a.steer(1);const x=a.activeUnit.x;advance(a,.5);assert.ok(a.activeUnit.x>x);
  a.activeUnit.shell='dig';assert.ok(a.fire());assert.equal(a.activeUnit.ammo.dig,1);assert.equal(a.fire(),false);
  ready(a);assert.equal(a.activeUnit.id,5);
  a.startDrive();a.endDrive();ready(a);
  assert.equal(a.activeUnit.id,2);
  assert.equal(a.activeUnit.ammo.dig,1);
});
test('infantry move and use a grenade, bazooka or rifle within the active turn',()=>{
  for(const type of ['grenade','rocket','rifle']){
    const a=map();a.turnCursor[0]=2;const u=a.activeUnit;
    assert.deepEqual(a.rounds(u),['grenade','rocket','rifle']);
    assert.ok(a.startDrive());a.steer(1);const x=u.x;advance(a,.35);assert.ok(u.x>x);
    u.shell=type;
    const ammo=u.ammo[type];assert.ok(a.fire());assert.equal(a.phase,'shot');
    if(type==='rifle'){assert.equal(a.tracers.length,1);assert.equal(a.shots.length,0);}
    else{assert.equal(a.shots[0].type,type);assert.equal(u.ammo[type],ammo-1);}
    ready(a);assert.equal(a.player,1);
  }
});
test('an arcade rifle hits a visible unit but solid cover stops it',()=>{
  for(const wall of [false,true]){
    const a=map(),t=a.team(0)[2],e=a.team(1)[2];a.turnCursor[0]=2;
    t.x=240;t.y=307;t.angle=0;t.shell='rifle';e.x=280;e.y=307;
    if(wall)for(let row=67;row<80;row++)a.ground[row*N+66]=2;
    a.startDrive();a.fire();
    assert.equal(e.hp,wall?60:34);
  }
});
test('grenades bounce instead of exploding on first ground contact',()=>{
  const a=map();
  a.phase='shot';a.shots.push({x:143,y:313,vx:0,vy:100,type:'grenade',owner:0,age:.4});
  advance(a,.28);
  assert.equal(a.shots.length,1);assert.equal(a.flashes.length,0);
  advance(a,2);assert.equal(a.shots.length,0);
});
test('glass breaks into shards and unsupported construction turns into collision rubble',()=>{
  const a=map();a.shatterPane(875,258,180);
  assert.equal(a.material(875,258),0);assert.ok(a.dust.some(p=>p.material===6));
  // Isolate the unsupported roof and let the real detach and landing path resolve it.
  for(let y=236/C;y<320/C;y++)for(let x=840/C;x<992/C;x++)a.ground[y*N+x]=0;
  a.detach();assert.ok(a.chunks.some(b=>b.cells.some(c=>c[2]===3)));
  a.phase='shot';ready(a);
  assert.ok(a.ground.includes(5));assert.equal(a.chunks.length,0);
});
test('a team only loses after all five units are down and the wreck settles',()=>{
  const a=map();const enemy=a.team(1);
  for(const t of enemy.slice(0,4)){t.hp=0;t.broken=true;}
  assert.equal(a.hasLostTeam(),false);
  a.startDrive();a.endDrive();ready(a);assert.equal(a.activeUnit.id,9);
  a.hurt(enemy[4],60,enemy[4].x,enemy[4].y);
  a.phase='shot';advance(a,.2);assert.notEqual(a.phase,'over');
  ready(a);assert.equal(a.phase,'over');assert.equal(a.winner,0);
});

test('infantry can enter the ground floor through the left doorway',()=>{
  const a=map();a.turnCursor[0]=4;
  const t=a.activeUnit;t.x=824;t.y=a.surface(t.x,300)-t.foot;
  a.startDrive();a.steer(1);advance(a,.4);
  assert.ok(t.x>852&&t.x<888);
  assert.ok(t.y>315&&t.hp>0);
});

test('infantry can walk past a friendly tank in either direction but not an enemy tank',()=>{
  for(const side of [0,1])for(const friendly of [true,false]){
    const a=map(),dir=side?-1:1;
    a.player=side;a.turnCursor[side]=2;
    const soldier=a.activeUnit,tank=a.team(friendly?side:1-side)[0];
    // Open, level ground rules out bank or building contact.
    a.ground.fill(0);
    for(let y=300/C;y<M;y++)a.ground.fill(1,y*N,(y+1)*N);
    for(const t of a.tanks){t.x=t.i?1110:80;t.y=300-t.foot;}
    soldier.x=300;tank.x=soldier.x+dir*36;
    a.terrainRev++;
    assert.ok(a.startDrive());a.steer(dir);advance(a,.82);
    assert.equal(tank.x,300+dir*36);
    if(friendly)assert.ok(dir*(soldier.x-tank.x)>18);
    else assert.ok(dir*(tank.x-soldier.x)>=18);
  }
});
