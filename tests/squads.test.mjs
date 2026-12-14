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
      assert.equal(t.shell,t.kind==='tank'?'he':'rifle');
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
    assert.equal(u.shell,'rifle');
    assert.deepEqual(a.rounds(u),['rifle','grenade','rocket']);
    assert.ok(a.startDrive());a.steer(1);const x=u.x;advance(a,.35);assert.ok(u.x>x);
    u.shell=type;
    const ammo=u.ammo[type];assert.ok(a.fire());assert.equal(a.phase,'shot');
    if(type==='rifle'){assert.equal(a.bullets.length,1);assert.equal(a.burstQueue.length,7);assert.equal(a.shots.length,0);}
    else{assert.equal(a.shots[0].type,type);assert.equal(u.ammo[type],ammo-1);}
    ready(a);assert.equal(a.player,1);
  }
});
test('an arcade rifle hits a visible unit but solid cover stops it',()=>{
  for(const wall of [false,true]){
    const a=map(),t=a.team(0)[2],e=a.team(1)[2];a.turnCursor[0]=2;
    t.x=240;t.y=307;t.angle=0;t.shell='rifle';e.x=295;e.y=307;
    if(wall)for(let row=67;row<80;row++)for(let col=66;col<70;col++)a.ground[row*N+col]=2;
    a.startDrive();a.fire();
    const before=a.ground.reduce((n,mat)=>n+Number(mat===2),0);
    assert.equal(e.hp,60); // no instantaneous hit
    ready(a);
    if(wall){assert.equal(e.hp,60);assert.ok(a.ground.reduce((n,mat)=>n+Number(mat===2),0)<before);}
    else assert.ok(e.hp<57);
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

test('all squad units can pass friend or foe in either direction without moving the other unit',()=>{
  for(const dir of [-1,1])for(const moverSlot of [0,2])for(const otherSlot of [1,3])for(const side of [0,1]){
    const a=map();a.turnCursor[0]=moverSlot;
    const mover=a.activeUnit,other=a.team(side)[otherSlot];
    a.ground.fill(0);
    for(let y=300/C;y<M;y++)a.ground.fill(1,y*N,(y+1)*N);
    for(const t of a.tanks){t.x=t.i?1110:80;t.y=300-t.foot;}
    mover.x=300;other.x=mover.x+dir*34;a.terrainRev++;
    assert.ok(a.startDrive());a.steer(dir);advance(a,.9);
    assert.equal(other.x,300+dir*34);
    assert.ok(dir*(mover.x-other.x)>18,`${mover.kind} crossing ${other.kind} (side ${side}, direction ${dir})`);
  }
});

test('rifle bullets travel on separate paths and the burst erodes soil',()=>{
  const a=map(),t=a.team(0)[2];a.turnCursor[0]=2;t.x=240;t.y=307;t.angle=0;t.shell='rifle';
  for(let y=66;y<80;y++)for(let x=82;x<86;x++)a.ground[y*N+x]=1;
  const before=a.ground.reduce((n,mat)=>n+Number(mat===1),0);
  a.startDrive();a.fire();const b=a.bullets[0];
  assert.equal(b.x,240);assert.equal(b.y,299);
  advance(a,.075);
  assert.ok(b.x>240&&b.y>299);
  assert.ok(a.bullets.length>1);
  assert.notEqual(a.bullets[0].vy,a.bullets[1].vy);
  ready(a);assert.equal(a.shotSerial,8);
  assert.ok(a.ground.reduce((n,mat)=>n+Number(mat===1),0)<before);
});

test('rifle guide tracks the live centre round and stops at cover without damaging it',()=>{
  const a=map(),t=a.team(0)[2];a.turnCursor[0]=2;
  t.x=240;t.y=307;t.angle=0;
  for(let row=67;row<80;row++)a.ground[row*N+66]=2;
  const revision=a.terrainRev,guide=a.rifleGuide(t),end=guide.at(-1);
  assert.ok(end.x>=264&&end.x<268);
  assert.equal(a.material(end.x,end.y),2);
  assert.equal(a.terrainRev,revision);
  assert.equal(a.surfaceWear.size,0);
  assert.ok(a.startDrive());
  assert.ok(a.fire());
  a.updateRifle(dt);
  assert.deepEqual({x:a.bullets[0].x,y:a.bullets[0].y},guide[1]);
});

test('each player can pick any living teammate before starting, including the same unit next turn',()=>{
  const a=map();
  a.team(0)[3].hp=0;
  assert.equal(a.selectUnit(3),false);
  assert.equal(a.selectUnit(9),false);
  assert.equal(a.selectUnit(42),false);
  assert.ok(a.selectUnit(4));assert.equal(a.activeUnit.id,4);
  assert.equal(a.driveTime,undefined);
  assert.ok(a.selectUnit(2));assert.equal(a.activeUnit.id,2);
  assert.ok(a.startDrive());assert.equal(a.driveTime,DRIVE_SECONDS);
  assert.equal(a.selectUnit(4),false);assert.equal(a.activeUnit.id,2);
  a.endDrive();assert.equal(a.selectUnit(4),false);ready(a);
  assert.equal(a.player,1);
  assert.equal(a.selectUnit(2),false);assert.ok(a.selectUnit(9));
  assert.equal(a.activeUnit.id,9);
  a.startDrive();a.endDrive();ready(a);
  assert.ok(a.selectUnit(2));assert.equal(a.activeUnit.id,2);
});
