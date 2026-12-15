import test from 'node:test';
import assert from 'node:assert/strict';
import {Arena,N,M,C,W,DRIVE_SECONDS,strikeColumns,TIMBER,HELIPAD,SQUAD_SIZE} from '../physics.mjs';
const dt=1/120;
const advance=(a,s)=>{for(let i=0;i<120*s;i++)a.step(dt);};
function ready(a){
  for(let n=0;n<120*18&&!['aim','over'].includes(a.phase);n++)a.step(dt);
  assert.ok(['aim','over'].includes(a.phase));
}
function loadFixture(){
  const a=new Arena(42,{squads:true,water:false,forest:false});
    a.ground.fill(0);a.water.seedAreas.length=0;
    const banks=[[0,346],[130,322],[240,312],[305,308],[370,322],[480,350],[512,368],[548,412],
      [586,438],[665,438],[722,390],[760,344],[810,324],[856,324],[990,324],[1040,321],[1150,310],[W,336]];
    let j=0;
    for(let x=0;x<N;x++){
      const px=x*C;
      while(px>banks[j+1][0])j++;
      const [lo,b]=banks[j],[hi,d]=banks[j+1],y=b+(d-b)*(px-lo)/(hi-lo);
      for(let row=Math.ceil(y/C);row<M;row++)a.ground[row*N+x]=1;
    }
    a.water.pool(135,183,94);
    const rect=(x,y,w,h,material)=>{
      for(let yy=y/C;yy<(y+h)/C;yy++)for(let xx=x/C;xx<(x+w)/C;xx++)
        a.ground[yy*N+xx]=material;
    };
    // Two lower doorways, a supported upper floor, roof and brittle window panes.
    rect(840,228,152,8,3);rect(840,268,152,4,3);
    rect(840,236,8,64,2);rect(984,236,8,8,2);
    rect(888,272,8,52,2);rect(936,272,8,52,2);
    rect(864,236,4,32,2);
    rect(868,256,68,4,6);rect(888,236,8,16,2);rect(936,236,8,12,2);
    rect(516,352,228,4,4);rect(516,356,8,24,4);rect(736,356,8,24,4);
    rect(624,356,8,84,4);
  for(const [i,xs] of [[146,322,219,397,467,42,76,110],[1126,1009,1055,916,786,1250,1300,1370]].entries())
    for(const [j,x] of xs.entries()){
      const t=a.team(i)[j];t.x=x;t.y=a.surface(x,270)-t.foot;
    }
  for(const side of [0,1]){const h=a.team(side).at(-1);h.y=a.surface(h.x)-h.foot;}
  a.water.finish();
  return a;
}
const map=loadFixture;
test('the prototype has 2 tanks, 6 infantry and a helicopter per side on one playable map',()=>{
  const a=map();
  for(const side of [0,1]){
    assert.deepEqual(a.team(side).map(t=>t.kind),['tank','tank',...Array(6).fill('infantry'),'helicopter']);
    assert.deepEqual(a.team(side).map(t=>t.id),Array.from({length:SQUAD_SIZE},(_,i)=>side*SQUAD_SIZE+i));
    for(const t of a.team(side)){
      assert.equal(t.shell,t.kind==='tank'?'he':t.kind==='helicopter'?'heliMissile':'rifle');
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
  ready(a);assert.equal(a.activeUnit.id,SQUAD_SIZE);
  a.startDrive();a.endDrive();ready(a);
  assert.equal(a.activeUnit.id,2);
  assert.equal(a.activeUnit.ammo.dig,1);
});
test('infantry move and use a grenade, bazooka or rifle within the active turn',()=>{
  for(const type of ['grenade','rocket','rifle']){
    const a=map();a.turnCursor[0]=2;const u=a.activeUnit;
    assert.equal(u.shell,'rifle');
    assert.deepEqual(a.rounds(u),['rifle','grenade','rocket','flame','dynamite']);
    assert.ok(a.startDrive());a.steer(1);const x=u.x;advance(a,.35);assert.ok(u.x>x);
    u.shell=type;
    const ammo=u.ammo[type];assert.ok(a.fire());assert.equal(a.phase,'shot');
    if(type==='rifle'){assert.equal(a.bullets.length,1);assert.equal(a.burstQueue.length,9);assert.equal(a.shots.length,0);}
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
test('all ten rounds of an unobstructed close-range burst leave infantry on 10 HP',()=>{
  const a=map(),t=a.team(0)[2],e=a.team(1)[2];a.turnCursor[0]=2;
  t.x=240;t.y=307;t.angle=0;t.shell='rifle';e.x=264;e.y=307;
  a.startDrive();assert.ok(a.fire());
  advance(a,.65);
  assert.equal(a.shotSerial,10);
  assert.equal(e.hp,10);
  assert.equal(a.splatter.length,40);
});
test('surviving an impact sheds droplets but zero damage does not',()=>{
  const a=map(),u=a.team(0)[2],t=a.team(0)[0];
  a.hurt(u,0,u.x-25,u.y,'blast');assert.equal(a.splatter.length,0);
  a.hurt(u,21,u.x-25,u.y,'blast');assert.equal(u.hp,39);
  assert.ok(a.splatter.length>=4&&a.splatter.every(p=>!p.chunk));
  const count=a.splatter.length;
  a.hurt(t,5,t.x-25,t.y,'rifle');assert.equal(a.splatter.length,count);
  assert.ok(a.chips.length);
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
test('a team only loses after all nine units are down and the wreck settles',()=>{
  const a=map();const enemy=a.team(1);
  for(const t of enemy.slice(0,-1)){t.hp=0;t.broken=true;}
  assert.equal(a.hasLostTeam(),false);
  a.startDrive();a.endDrive();ready(a);assert.equal(a.activeUnit.id,2*SQUAD_SIZE-1);
  const last=enemy.at(-1);a.hurt(last,last.hp,last.x,last.y);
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
  assert.ok(b.x>240&&Math.abs(b.y-299)>0.1);
  assert.ok(a.bullets.length>1);
  assert.notEqual(a.bullets[0].vy,a.bullets[1].vy);
  ready(a);assert.equal(a.shotSerial,10);
  assert.ok(a.ground.reduce((n,mat)=>n+Number(mat===1),0)<before);
});

test('nominal rifle trace still detects cover while live rounds vary around it',()=>{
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
  assert.notEqual(a.bullets[0].y,guide[1].y);
  assert.ok(Math.abs(a.bullets[0].y-guide[1].y)<1);
});

test('each player can pick any living teammate before starting, including the same unit next turn',()=>{
  const a=map();
  a.team(0)[3].hp=0;
  assert.equal(a.selectUnit(3),false);
  assert.equal(a.selectUnit(2*SQUAD_SIZE-1),false);
  assert.equal(a.selectUnit(42),false);
  assert.ok(a.selectUnit(4));assert.equal(a.activeUnit.id,4);
  assert.equal(a.driveTime,undefined);
  assert.ok(a.selectUnit(2));assert.equal(a.activeUnit.id,2);
  assert.ok(a.startDrive());assert.equal(a.driveTime,DRIVE_SECONDS);
  assert.equal(a.selectUnit(4),false);assert.equal(a.activeUnit.id,2);
  a.endDrive();assert.equal(a.selectUnit(4),false);ready(a);
  assert.equal(a.player,1);
  assert.equal(a.selectUnit(2),false);assert.ok(a.selectUnit(2*SQUAD_SIZE-1));
  assert.equal(a.activeUnit.id,2*SQUAD_SIZE-1);
  a.startDrive();a.endDrive();ready(a);
  assert.ok(a.selectUnit(2));assert.equal(a.activeUnit.id,2);
});

test('large squad maps randomise geometry, supported terrain and spawns by seed',()=>{
  const shapes=new Set(),layouts=new Set(),pools=new Set(),profiles=new Set(),poolCounts=new Set(),lotCounts=new Set();
  for(let i=0;i<30;i++){
    const seed=i*7933, a=new Arena(seed,{squads:true}),b=new Arena(seed,{squads:true});
    assert.deepEqual(a.ground,b.ground);
    assert.deepEqual(a.tanks.map(t=>[t.x,t.y]),b.tanks.map(t=>[t.x,t.y]));
    assert.deepEqual(a.water.pos,b.water.pos);
    assert.ok(a.ground.includes(2)&&a.ground.includes(3)&&a.ground.includes(4));
    assert.ok(a.water.volume>80);assert.equal(a.water.diagnostics().solidHits,0);
    const [[lo,hi]]=a.water.seedAreas;
    for(const side of [0,1]){
      const xs=a.team(side).map(t=>t.x).sort((x,y)=>x-y);
      assert.equal(xs.length,SQUAD_SIZE);
      assert.ok(xs.every((x,i)=>i===0||x-xs[i-1]>=24),'there is room to tap each spawn independently');
    }
    for(const t of a.tanks){
      assert.ok(t.x>32&&t.x<W-32);
      assert.ok(t.i===0?t.x<lo:t.x>hi);
      assert.equal(a.material(t.x,t.y+t.foot),t.kind==='helicopter'?HELIPAD:1);
      assert.ok(!a.solid(t.x,t.y-8));
      assert.equal(a.water.at(t.x,t.y),0);
    }
    assert.ok(Math.max(...a.team(1).map(t=>t.x))-Math.min(...a.team(0).map(t=>t.x))>1250);
    a.detach();assert.equal(a.chunks.length,0,'all structures are supported at spawn');
    profiles.add(a.mapProfile);poolCounts.add(a.water.seedAreas.length);
    let roofs=0,last=false;
    for(let x=0;x<W;x+=C){
      const roof=a.material(x,a.surface(x))===3;
      if(roof&&!last)roofs++;
      last=roof;
    }
    // All roof styles have a continuous skyline and distinct dry building lots.
    assert.ok(roofs>=6&&roofs<=8);
    lotCounts.add(roofs);
    for(const [left,right,y] of a.water.seedAreas)assert.ok(a.water.at(left+(right-left)*.36,y+15)>.4);
    shapes.add(a.surface(24));
    layouts.add(a.tanks.map(t=>t.x).join(','));
    pools.add(a.water.seedAreas[0].join(','));
  }
  assert.ok(shapes.size>7);assert.ok(layouts.size>25);assert.ok(pools.size>20);
  assert.deepEqual([...profiles].sort(),['Highlands','Lowlands','Terraces']);
  assert.deepEqual([...poolCounts].sort(),[1,2,3]);
  assert.deepEqual([...lotCounts].sort(),[6,7,8]);
});

function digBank(dir,material=1,rise=52){
  const a=new Arena(42,{squads:true,water:false});a.selectUnit(2);
  for(let y=0;y<M;y++)for(let x=0;x<N;x++)
    a.ground[y*N+x]=y>=320/C?1:(x*C<600)===(dir<0)&&y>=(320-rise)/C?material:0;
  a.terrainRev++;
  for(const u of a.tanks){u.x=dir>0?150:1050;u.y=320-u.foot;}
  const t=a.activeUnit;t.x=600-dir*22;t.y=318;
  a.startDrive();return [a,t];
}
test('infantry cut a narrow tunnel into steep banks from either side without removing the roof',()=>{
  for(const dir of [-1,1]){
    const [a,t]=digBank(dir);
    a.steer(dir);advance(a,.65);
    assert.equal(t.digging,false);assert.equal(a.terrainRev,1);
    assert.ok(a.toggleDig());a.setShovel(true);a.steer(dir);advance(a,.08);
    assert.ok(t.digging);assert.equal(a.material(600+dir*10,307),1);
    advance(a,2.5);
    assert.ok(dir*(t.x-600)>28);
    assert.equal(a.material(600+dir*22,307),0);
    assert.equal(a.material(600+dir*22,292),TIMBER);
    assert.equal(a.material(600+dir*22,288),1);
    assert.equal(a.material(600+dir*22,320),1);
    assert.ok(Math.abs(t.y-318)<2);
    a.steer(0);advance(a,.25);const rev=a.terrainRev;
    advance(a,.6);assert.equal(a.terrainRev,rev);assert.equal(t.digging,false);
    a.toggleDig();a.steer(-dir);advance(a,2.5);assert.ok(dir*(t.x-600)<0,'can walk back out');
  }
});
test('selecting Excavate does not dig until the shovel is held, and release stops cutting',()=>{
  const [a,t]=digBank(1);
  a.setShovel(true);assert.equal(a.shovelHeld,false,'not available in Fire');
  assert.ok(a.toggleDig());a.steer(1);advance(a,1);
  assert.equal(a.terrainRev,1);assert.ok(t.x<600);assert.equal(t.digging,false);
  a.setShovel(true);advance(a,1);assert.ok(a.terrainRev>1);
  a.setShovel(false);const rev=a.terrainRev;advance(a,1);
  assert.equal(a.terrainRev,rev);assert.equal(t.digging,false);
  a.setShovel(true);assert.ok(a.setInfantryMode('fire'));assert.equal(a.shovelHeld,false);
});
test('infantry climb walkable steps normally and only dig masonry in Dig mode',()=>{
  const [a,t]=digBank(1,1,4);a.steer(1);advance(a,.6);
  assert.ok(t.x>620);assert.equal(a.terrainRev,1);
  const [b,u]=digBank(1,2);b.steer(1);advance(b,.6);
  assert.ok(u.x<600);assert.equal(u.digging,false);assert.equal(b.terrainRev,1);
  b.toggleDig();b.setShovel(true);b.steer(1);advance(b,1.2);assert.ok(u.x>600);assert.ok(b.terrainRev>1);
});

test('moving left or right changes the heading and the matching shot direction',()=>{
  for(const slot of [0,2]){
    const a=map(),u=a.team(0)[slot];
    a.selectUnit(u.id);
    a.ground.fill(0);a.ground.fill(1,80*N);a.terrainRev++;
    u.x=340;u.y=320-u.foot;u.angle=12;
    a.startDrive();a.steer(-1);advance(a,.3);
    const left=u.kind==='tank'?a.launch(u):a.rifleRound(u);
    assert.equal(u.facing,-1);assert.ok(left.vx<0);
    a.steer(1);advance(a,.55);
    const right=u.kind==='tank'?a.launch(u):a.rifleRound(u);
    assert.equal(u.facing,1);assert.ok(right.vx>0);
  }
});
test('infantry can hop across a small gap in either direction but cannot hop again in midair',()=>{
  for(const dir of [-1,1]){
    const a=new Arena(42,{squads:true,water:false});
    a.ground.fill(0);a.ground.fill(1,80*N);
    for(let row=80;row<100;row++)a.ground.fill(0,row*N+150,row*N+160);
    a.terrainRev++;
    a.selectUnit(2);
    const u=a.activeUnit;
    u.x=dir>0?589:651;u.y=318;
    assert.equal(a.hop(),false);a.startDrive();
    a.steer(dir);assert.ok(a.hop());a.steer(0);assert.equal(a.hop(),false);
    advance(a,.3);assert.ok(u.y<302);assert.ok(u.air);assert.equal(u.facing,dir);
    advance(a,.65);assert.ok(dir>0?u.x>644:u.x<596);
    assert.equal(u.y,318);assert.equal(u.air,false);assert.equal(u.hp,60);
    assert.ok(a.canHop());
  }
});
test('hop is unavailable to tanks and stops on a low ceiling',()=>{
  const tank=map();tank.startDrive();assert.equal(tank.hop(),false);
  const a=new Arena(42,{squads:true,water:false});
  a.ground.fill(0);a.ground.fill(1,80*N);a.terrainRev++;
  a.selectUnit(2);const u=a.activeUnit;
  u.x=600;u.y=318;
  a.ground.fill(2,72*N+145,72*N+195);
  a.startDrive();assert.ok(a.hop());advance(a,.32);
  assert.ok(u.y>=312,'head stays below the underside');
  advance(a,.6);
  assert.equal(u.air,false);
  a.ground.fill(2,73*N+145,73*N+195);
  assert.equal(a.hop(),false);
});

test('deep water floats infantry at the surface, including while the other player aims',()=>{
  const a=new Arena(42,{squads:true});a.selectUnit(2);
  const [[lo,hi,line]]=a.water.seedAreas,t=a.activeUnit;
  t.x=(lo+hi)/2-45;t.y=line-10;t.air=true;
  advance(a,2);assert.equal(t.swimming,true);
  assert.ok(t.y-t.waterline>5&&t.y-t.waterline<16);
  assert.equal(t.hp,60);
  const samples=[];
  for(let i=0;i<120;i++){a.step(dt);samples.push(t.y);}
  assert.ok(Math.max(...samples)-Math.min(...samples)>.7,'waterline motion produces visible bobbing');
  a.startDrive();const x=t.x;
  assert.ok(a.canHop());
  a.steer(1);advance(a,.75);assert.ok(t.x>x+16);
  assert.equal(t.hp,60);a.endDrive();ready(a);
  assert.equal(a.player,1);
  const parked=t.x;advance(a,2);
  assert.equal(t.x,parked);assert.equal(t.swimming,true);assert.equal(t.hp,60);
});
test('a shallow puddle does not lift infantry off the ground',()=>{
  const a=new Arena(42,{squads:true,water:false});a.selectUnit(2);
  a.ground.fill(0);a.ground.fill(1,80*N);a.terrainRev++;
  const t=a.activeUnit;t.x=600;t.y=318;
  a.water.pool(134,164,77);a.water.finish();
  a.startDrive();advance(a,1);
  assert.equal(t.swimming,false);assert.equal(t.y,318);
});
test('Dig mode cuts a trench on flat ground and can deepen it without walking',()=>{
  const [a,t]=digBank(1,1,0);
  a.steer(1);advance(a,.5);assert.equal(a.terrainRev,1);
  assert.ok(a.toggleDig());a.setShovel(true);a.steer(1);const entry=t.x;
  advance(a,1.2);assert.ok(t.x>entry+20);assert.ok(t.y>=326);
  assert.equal(a.material(entry+12,324),0);
  assert.equal(a.material(entry+12,340),1);
  a.steer(0);const x=t.x,y=t.y;a.setDigDown(true);
  advance(a,.85);assert.equal(t.x,x);assert.ok(t.y>y+4);
  a.setDigDown(false);const rev=a.terrainRev;
  advance(a,.5);assert.equal(a.terrainRev,rev);
  a.endDrive();assert.equal(a.digMode,false);
});

test('squad tanks stay on the lake bed and drown if they end their turn there',()=>{
  const a=new Arena(42,{squads:true}), [[lo,hi]]=a.water.seedAreas;
  const t=a.activeUnit;t.x=(lo+hi)/2-44;t.y=a.surface(t.x,390)-t.foot;
  assert.ok(a.startDrive());advance(a,.5);
  assert.equal(t.swimming,false);assert.ok(t.submerged);assert.ok(t.hp<100);
  a.endDrive();ready(a);
  assert.equal(a.player,1);
  assert.equal(t.hp,0);assert.ok(t.broken);
  assert.ok(a.wreck.some(p=>p.unit===t.id&&p.rest));
});
test('squad tank tracks dig automatically with left and right movement',()=>{
  const a=map(),t=a.activeUnit;
  a.ground.fill(0);
  for(let col=0;col<N;col++)for(let row=col<75?80:68;row<M;row++)a.ground[row*N+col]=1;
  a.terrainRev++;t.x=280;t.y=312;
  a.startDrive();assert.equal(a.toggleDig(),false);a.setDigPitch(-1);
  assert.equal(a.digUp,false);a.steer(1);advance(a,1);
  assert.ok(a.terrainRev>1);
});

function buildArena(){
  const a=new Arena(42,{squads:true,water:false,forest:false});a.ground.fill(0);
  for(let col=0;col<N;col++)for(let row=col>=75&&col<98?100:80;row<M;row++)a.ground[row*N+col]=1;
  for(const u of a.tanks){u.x=u.i?1510:170;u.y=320-u.foot;}
  a.activeUnit.x=288;a.activeUnit.y=312;
  a.water.finish();return a;
}
test('Build mode previews an anchored thick bridge and a tank can cross it',()=>{
  const a=buildArena(),t=a.activeUnit;
  a.startDrive();a.toggleDig();assert.ok(a.toggleBuild());assert.equal(a.digMode,false);
  a.buildAngle=0;a.buildLength=112;
  const p=a.buildPlan();assert.equal(p.reason,'');assert.ok(p.cells.length>55);
  assert.equal(a.material(345,324),0);assert.equal(a.fire(),false);
  assert.ok(a.placeBuild());assert.equal(a.phase,'rollout');assert.equal(a.buildMode,false);
  assert.equal(a.material(345,324),7);assert.equal(a.material(345,328),7);
  ready(a);a.startDrive();a.endDrive();ready(a);
  a.selectUnit(t.id);a.startDrive();a.steer(1);advance(a,1.6);
  assert.ok(t.x>396);assert.ok(t.y<320);
});
test('angle and length shape a wall that blocks rounds and collapses if cut loose',()=>{
  const a=buildArena(),t=a.activeUnit;t.x=240;
  a.startDrive();a.toggleBuild();a.buildAngle=90;a.buildLength=72;
  const p=a.buildPlan();assert.equal(p.reason,'');
  a.buildLength=36;assert.ok(a.buildPlan().cells.length<p.cells.length);
  a.buildLength=72;
  const neighbour=a.team(0)[2];neighbour.x=263;neighbour.y=318;
  assert.equal(a.buildPlan().reason,'A unit is in the way.');assert.equal(a.placeBuild(),false);
  neighbour.x=170;
  assert.ok(a.placeBuild());
  assert.equal(a.material(263,281),7);
  const b={x:225,y:281,vx:760,vy:0,age:0,owner:t.id};
  assert.equal(a.traceRifleStep(b,1/12)?.mat,7);
  for(let col=63;col<68;col++)a.ground[79*N+col]=0;
  a.detach();assert.ok(a.chunks.some(chunk=>chunk.cells.some(cell=>cell[2]===7)));
});
test('infantry and tanks can hop from the water surface onto a nearby bank',()=>{
  for(const slot of [0,2]){
    const a=new Arena(42,{squads:true,water:false});a.ground.fill(0);
    for(let col=0;col<N;col++)for(let row=col<160?105:79;row<M;row++)a.ground[row*N+col]=1;
    a.water.pool(123,159,83);a.water.finish();
    a.selectUnit(slot);const t=a.activeUnit;t.x=598;t.y=343;
    if(slot===2){advance(a,.35);assert.ok(t.swimming);}
    else assert.equal(t.swimming??false,false);
    a.startDrive();a.steer(1);assert.ok(a.hop());assert.equal(a.hop(),false);
    advance(a,.8);
    assert.ok(t.x>640,t.kind+' reached the bank: '+t.x);
    assert.ok(t.y<320);assert.equal(t.hp,slot===0?100:60);
  }
});

test('infantry can tunnel down and back up at an angle in either direction',()=>{
  for(const dir of [-1,1]){
    const [a,t]=digBank(dir);a.steer(dir);advance(a,.6);
    assert.ok(a.toggleDig());a.setShovel(true);a.steer(dir);
    const before=t.y,x=t.x;
    a.setDigPitch(1);advance(a,1);
    assert.ok(t.y>before+10,'tunnel goes down');
    assert.ok(dir*(t.x-x)>24);
    assert.equal(a.material(t.x,t.y-8),0);
    const trough=t.y;
    a.setDigPitch(-1);advance(a,.8);
    assert.ok(t.y<trough-7,'tunnel angles back upwards');
    assert.equal(a.material(t.x,t.y-8),0);
    assert.equal(a.material(t.x,t.y+t.foot),t.kind==='helicopter'?HELIPAD:1);
  }
});

test('the finishing burst scatters persistent infantry kit, once, before advancing the turn',()=>{
  const a=map(),u=a.team(0)[2],e=a.team(1)[2];a.selectUnit(u.id);
  u.x=240;u.y=307;u.angle=0;e.x=295;e.y=307;e.hp=4;
  assert.ok(a.startDrive());assert.ok(a.fire());advance(a,.16);
  assert.equal(e.hp,0);assert.equal(e.broken,true);
  const parts=a.wreck.filter(p=>p.unit===e.id);
  assert.equal(parts.length,7);
  for(const type of ['helmet','pack','gear','boot'])assert.ok(parts.some(p=>p.part===type));
  assert.ok(parts.every(p=>!p.rest));assert.equal(a.phase,'shot');
  ready(a);assert.equal(a.shotSerial,10);
  assert.ok(parts.every(p=>p.rest));assert.ok(parts.filter(p=>!p.gone).length>=5);
  assert.equal(a.wreck.filter(p=>p.unit===e.id).length,parts.length);
});
test('tank knockouts scatter recognisable hull, tracks, barrel and road wheels',()=>{
  const a=map(),t=a.team(1)[0];
  a.startDrive();a.endDrive();a.hurt(t,100,t.x-40,t.y);
  const parts=a.wreck.filter(p=>p.unit===t.id);
  assert.equal(parts.length,18);
  for(const type of ['hull','track','barrel','wheel','turret'])assert.ok(parts.some(p=>p.part===type));
  ready(a);assert.ok(parts.every(p=>p.rest));
  assert.ok(parts.filter(p=>!p.gone).length>=12);
  assert.equal(a.wreck.filter(p=>p.unit===t.id).length,18);
});

function strikeMap(){
  const a=new Arena(70,{squads:true,water:false,forest:false});
  a.ground.fill(0);a.ground.fill(1,80*N);
  for(const t of a.tanks){t.x=t.i?1780+t.slot*28:110+t.slot*28;t.y=320-t.foot;}
  a.terrainRev++;a.water.finish();
  return a;
}
test('each side shares a two-call stock and a split strike lands at five previewed columns',()=>{
  const a=strikeMap();
  assert.equal(a.toggleStrike(),false);
  a.startDrive();a.toggleStrike();
  assert.equal(a.callStrike('unknown',650),false);
  assert.equal(a.callStrike('split',NaN),false);
  assert.equal(a.fire(),false);
  const columns=strikeColumns('split',650);
  assert.ok(a.callStrike('split',650));assert.deepEqual(a.airCalls,[1,2]);
  assert.equal(a.phase,'shot');assert.equal(a.shots.length,5);
  assert.deepEqual(a.shots.map(s=>s.x),columns);
  ready(a);
  assert.equal(a.player,1);assert.equal(a.airImpacts.length,5);
  assert.deepEqual(a.airImpacts.map(s=>s.x),columns);
  for(const x of columns)assert.equal(a.material(x,320),0);
  a.startDrive();a.endDrive();ready(a);
  a.startDrive();a.toggleStrike();assert.ok(a.callStrike('fire',700));
  ready(a);assert.ok(a.fires.length>3);assert.deepEqual(a.airCalls,[0,2]);
  a.startDrive();a.endDrive();ready(a);
  a.startDrive();assert.equal(a.toggleStrike(),false);
});
test('napalm ignites structures and infantry while tanks take slower heat damage',()=>{
  const a=strikeMap(),[tank,,infantry]=a.team(1);
  tank.x=623;infantry.x=601;
  for(let col=184;col<=190;col++)for(let row=70;row<80;row++)a.ground[row*N+col]=3;
  a.startDrive();
  a.ignite(606,320);a.ignite(749,280);
  const rev=a.terrainRev;
  advance(a,2);
  assert.ok(infantry.burn>.1&&tank.burn>.1);assert.ok(tank.hp<100);
  assert.ok(infantry.hp>=3&&infantry.hp<=6,'two seconds of full heat costs almost all infantry HP');
  assert.ok(tank.hp>=94&&tank.hp<=96,'tank heat damage remains slow');
  advance(a,.3);assert.equal(infantry.hp,0);
  assert.ok(a.terrainRev>rev);
  advance(a,12);assert.equal(a.fires.length,0);
});
test('fire lasts longer in dry weather and extinguishes quickly in water',()=>{
  function sample(rate,wet){
    const a=strikeMap();a.startDrive();a.ignite(595,320);
    const t=a.team(1)[2];t.x=595;t.burn=1;
    if(wet)a.water.at=()=>.9;
    for(let i=0;i<240;i++)a.step(dt,()=>rate);
    return {fuel:a.fires.reduce((n,f)=>n+f.fuel,0),hp:t.hp,burn:t.burn};
  }
  const dry=sample(0,false),rain=sample(1,false),deep=sample(0,true);
  assert.ok(dry.fuel>rain.fuel);assert.ok(rain.hp>dry.hp);
  assert.deepEqual(deep,{fuel:0,hp:60,burn:0});
});

test('a napalm call seriously wounds infantry but pauses damage until the next turn starts',()=>{
  const a=strikeMap(),infantry=a.team(1)[2];
  infantry.x=600;
  a.startDrive();
  assert.ok(a.toggleStrike());
  assert.ok(a.callStrike('fire',600));
  ready(a);
  assert.equal(a.phase,'aim');
  assert.equal(a.player,1);
  assert.ok(infantry.hp>0&&infantry.hp<=43);
  const atHandoff=infantry.hp;
  advance(a,3);assert.equal(infantry.hp,atHandoff);
  assert.ok(a.startDrive());
  advance(a,2);assert.equal(infantry.hp,0);
});

function fireBuildingMap(){
  const a=strikeMap();
  const rect=(x,y,w,h,mat)=>{
    for(let row=y/C;row<(y+h)/C;row++)
      for(let col=x/C;col<(x+w)/C;col++)a.ground[row*N+col]=mat;
  };
  rect(536,248,160,4,3);rect(536,252,8,68,2);rect(688,252,8,68,2);
  rect(536,288,160,4,3);
  a.terrainRev++;
  return a;
}
const standingTiles=a=>a.ground.reduce((n,mat)=>n+Number(mat===2||mat===3),0);
test('napalm spreads through timber across the handoff without consuming stone',()=>{
  const a=fireBuildingMap(),before=standingTiles(a);
  a.startDrive();assert.ok(a.toggleStrike());assert.ok(a.callStrike('fire',616));
  ready(a);assert.equal(a.phase,'aim');
  assert.ok(a.structureFires.size>0);
  assert.equal(standingTiles(a),before,'the strike ignites the roof rather than deleting it');
  const lit=a.structureFires.size;
  advance(a,1);
  assert.ok(a.structureFires.size>lit,'flame spreads past its original points of impact');
  advance(a,24);
  assert.ok(a.ground.includes(2),'grounded stone supports do not burn');
  assert.ok(!a.ground.slice(248/C*N+536/C,248/C*N+696/C).includes(3),'the exposed timber roof burns away');
  assert.equal(a.structureFires.size,0);
});
test('a shell impact leaves surviving building material burning',()=>{
  const a=fireBuildingMap();
  a.phase='shot';
  a.shots.push({x:616,y:238,vx:0,vy:260,type:'he',age:0,owner:0});
  ready(a);
  assert.ok(a.structureFires.size>0);
  const afterImpact=standingTiles(a);assert.ok(afterImpact>0);
  advance(a,24);assert.ok(!a.ground.includes(3));assert.ok(a.ground.includes(2));
});
test('rain and standing water put a building fire out before it consumes the building',()=>{
  for(const water of [false,true]){
    const a=fireBuildingMap();a.ignite(616,248);
    advance(a,.7);assert.ok(a.structureFires.size>0);
    const before=standingTiles(a);
    if(water)a.water.at=(x,y)=>x>=520&&x<=710&&y>=235?.9:0;
    for(let i=0;i<120*4;i++)a.step(dt,()=>water?0:1);
    assert.equal(a.structureFires.size,0);assert.equal(standingTiles(a),before);
    if(water)a.water.at=()=>0;
    advance(a,6);assert.equal(standingTiles(a),before,'the fire does not relight on its own');
  }
});

test('a tank straddling the lips of a flooded trench settles instead of reversing every tick',()=>{
  for(const mirrored of [false,true]){
    const a=strikeMap(),t=a.team(1)[0];
    a.ground.fill(0);
    for(let col=0;col<N;col++){
      const x=mirrored?W-C-col*C:col*C,y=x<600?344:x<624?384:320;
      for(let row=y/C;row<M;row++)a.ground[row*N+col]=1;
    }
    for(const u of a.tanks)u.y=a.surface(u.x)-u.foot;
    t.x=mirrored?W-610:610;t.y=336;
    // Model the submerged hull without making this contact regression depend
    // on wave timing or the bit-exact solver particle layout.
    a.water.at=(x,y)=>Math.abs(x-t.x)<55&&y>=317?.95:0;
    a.phase='shot';
    advance(a,2.5);
    assert.equal(a.phase,'aim','a passive tank on the lip must not block the handoff');
    assert.equal(a.player,1);
    assert.equal(t.hp,100);
    assert.ok(!t.air&&t.y>300&&t.y<376);
    const rest=[t.x,t.y];
    advance(a,1);assert.deepEqual([t.x,t.y],rest);
  }
});

test('portal fire consumes timber and drops the supported soil into a dug tunnel',()=>{
  const [a,t]=digBank(1);
  a.steer(1);advance(a,.65);a.toggleDig();a.setShovel(true);a.steer(1);advance(a,3.2);a.steer(0);
  assert.ok(t.x>628);
  assert.equal(a.material(622,293),TIMBER);
  assert.equal(a.material(622,310),0);
  a.endDrive();ready(a);
  a.ignite(598,319);
  assert.ok([...a.structureFires.values()].some(f=>f.timber),'fire at the open mouth reaches exposed lining');
  let falling=false;
  for(let n=0;n<120*12;n++){
    a.step(dt);
    falling||=a.chunks.some(chunk=>chunk.caveIn);
  }
  assert.ok(falling,'the unsupported roof fell as physical debris');
  assert.notEqual(a.material(622,293),TIMBER);
  assert.equal(a.material(622,316),5,'soil settles onto the passage floor as rubble');
  assert.equal(a.material(650,322),1,'the collapse does not erase the terrain below');
});
test('open trenches are not lined, and submerged tunnel supports do not burn',()=>{
  const [a]=digBank(1);
  a.steer(1);advance(a,.65);a.toggleDig();a.setShovel(true);a.steer(1);advance(a,3);a.steer(0);
  assert.equal(a.material(614,293),TIMBER);
  assert.notEqual(a.material(582,293),TIMBER);
  a.water.at=(x,y)=>x>=598&&y>=289?.9:0;
  a.ignite(596,314);
  advance(a,3);
  assert.equal(a.material(614,293),TIMBER);
  assert.equal(a.material(614,312),0);
});

test('walk-through timber posts keep a severed hillside supported when infantry surface',()=>{
  const [a,t]=digBank(1);
  a.steer(1);advance(a,.65);a.toggleDig();a.setShovel(true);a.steer(1);advance(a,3.4);
  assert.ok(a.tunnelPosts.size>=2);
  for(const p of a.tunnelPosts.values()){
    assert.equal(a.ground[p.roof],TIMBER);
    assert.ok(a.ground[p.foot]>0);
    assert.equal(a.solid(p.x,(p.top+p.bottom)/2),false);
  }
  a.setDigPitch(-1);advance(a,4);
  assert.ok(t.x>750&&Math.abs(t.y-266)<2,'infantry can walk through the passage and emerge');
  assert.equal(a.surface(640),268,'the overlying hillside stays where it was');
  assert.equal(a.material(628,310),0,'the entrance remains passable');
  assert.ok(a.tunnelPosts.size>=3);
  const post=[...a.tunnelPosts.values()].find(p=>p.x<630);
  assert.ok(post);
  a.steer(0);a.endDrive();ready(a);
  a.ignite(post.x,post.bottom-2);
  assert.ok(a.structureFires.has(post.roof),'exposed post carries flame to the roof');
  advance(a,10);
  assert.equal(a.tunnelPosts.has(post.roof),false);
  assert.equal(a.material(post.x,post.bottom-2),5,'the burned section fills with rubble');
});

test('an untimed shot still ends the acting unit’s turn and drowns it if submerged',()=>{
  const a=strikeMap(),t=a.activeUnit;
  a.water.at=(x,y)=>Math.abs(x-t.x)<28&&y>270?.9:0;
  assert.ok(a.startDrive());assert.ok(a.fire());
  for(let n=0;n<120*8&&t.hp>0;n++)a.step(dt);
  assert.equal(a.drownedUnit,t,'the submerged unit died from drowning, not its own shot');
  ready(a);
  assert.equal(t.hp,0);assert.equal(a.player,1);
});
test('end-turn buoyancy saves infantry in open water, but not under a flooded ceiling',()=>{
  for(const trapped of [false,true]){
    const a=strikeMap(),u=a.team(0)[2];a.selectUnit(u.id);
    u.x=620;u.y=318;
    // Keep the same waterline either side of the roof; only the ceiling can
    // prevent the infantry from floating up to breathe.
    a.water.at=(x,y)=>Math.abs(x-u.x)<25&&y>238?.9:0;
    a.unitWaterline=t=>t===u?238:null;
    if(trapped)for(let col=150;col<160;col++)a.ground[71*N+col]=1;
    assert.ok(a.startDrive());advance(a,.25);
    assert.ok(u.submerged);
    a.endDrive();ready(a);
    assert.equal(a.player,1);
    if(trapped)assert.equal(u.hp,0);
    else{assert.equal(u.hp,60);assert.ok(u.swimming&&!u.submerged);}
  }
});

test('the turn timer applies the same drowning rule, but shallow puddles are safe',()=>{
  for(const deep of [true,false]){
    const a=strikeMap(),t=a.activeUnit;
    a.water.at=(x,y)=>Math.abs(x-t.x)<28&&y>(deep?270:306)?.9:0;
    assert.ok(a.startDrive());a.driveTime=.1;
    advance(a,.25);assert.equal(a.phase,'rollout');
    ready(a);assert.equal(a.player,1);
    assert.equal(t.hp,deep?0:100);
  }
});

test('infantry can dive, steer below the surface and rise on release',()=>{
  const a=new Arena(42,{squads:true});
  const [[lo,hi]]=a.water.seedAreas;
  const swimmer=a.team(0)[2],passive=a.team(0)[3];
  assert.ok(a.selectUnit(swimmer.id));
  swimmer.x=(lo+hi)/2-46;swimmer.y=a.surface(swimmer.x,390)-swimmer.foot;
  passive.x=(lo+hi)/2+51;passive.y=a.surface(passive.x,390)-passive.foot;
  a.startDrive();advance(a,1.8);
  assert.ok(swimmer.swimming&&!swimmer.submerged);
  const surfaceY=swimmer.y,x=swimmer.x;
  a.setSwimDown(true);advance(a,.48);
  assert.ok(swimmer.submerged&&swimmer.y>surfaceY+15);
  assert.ok(!passive.submerged,'only the acting infantry dives');
  a.steer(-1);advance(a,.24);
  assert.ok(swimmer.x<x-3);
  a.steer(0);a.setSwimDown(false);advance(a,1.3);
  assert.ok(!swimmer.submerged&&swimmer.y<surfaceY+6);
  a.setSwimDown(true);advance(a,.45);assert.ok(swimmer.submerged);
  a.endDrive();ready(a);assert.equal(swimmer.hp,60,'dive thrust stops at handoff and open water lets the unit surface');
});
test('flame bursts spend one charge, ignite nearby troops and cannot reach distant ones',()=>{
  const a=strikeMap(),u=a.team(0)[2],[,,near,far]=a.team(1);
  u.x=600;u.angle=0;near.x=675;far.x=770;u.shell='flame';
  assert.ok(a.selectUnit(u.id));assert.ok(a.startDrive());
  assert.ok(a.fire());assert.ok(a.flames.length>1);assert.equal(u.ammo.flame,3);
  assert.equal(a.fire(),false);ready(a);
  assert.ok(near.hp<60&&near.burn>0);assert.equal(far.hp,60);
});
test('solid cover and water block flame bursts while exposed timber catches',()=>{
  for(const barrier of ['water','soil','timber']){
    const a=strikeMap(),u=a.team(0)[2],v=a.team(1)[2];
    u.x=600;u.angle=0;u.shell='flame';v.x=706;
    if(barrier==='water')a.water.at=(x,y)=>x>=640&&x<660&&y>280?.9:0;
    else for(let row=71;row<80;row++)a.ground[row*N+162]=barrier==='soil'?1:TIMBER;
    a.selectUnit(u.id);a.startDrive();assert.ok(a.fire());
    advance(a,.55);
    if(barrier==='timber')assert.ok(a.structureFires.size>0);
    else assert.equal(a.structureFires.size,0);
    assert.equal(v.burn??0,0);
  }
});

test('an infantry surface hop is short and repeatable after landing, not while diving',()=>{
  const a=new Arena(42,{squads:true,water:false});
  a.ground.fill(0);
  for(let col=0;col<N;col++)for(let row=col>=105&&col<=195?105:80;row<M;row++)a.ground[row*N+col]=1;
  a.water.pool(105,195,83);a.water.finish();
  a.selectUnit(2);const u=a.activeUnit;u.x=594;u.y=343;
  a.startDrive();advance(a,.4);assert.ok(u.swimming);
  const y0=u.y,x0=u.x;
  assert.ok(a.hop());assert.equal(a.hop(),false);
  let top=y0;
  for(let i=0;i<46;i++){a.step(dt);top=Math.min(top,u.y);}
  assert.ok(y0-top>10&&y0-top<24);
  assert.ok(Math.abs(u.x-x0)<1.5,'no horizontal lurch without steering');
  advance(a,.85);assert.ok(u.swimming);assert.ok(a.hop());
  advance(a,1);a.setSwimDown(true);advance(a,.7);
  assert.ok(u.swimming&&u.submerged);assert.equal(a.hop(),false);
});

test('infantry can hop from a shallow puddle without needing to swim first',()=>{
  const [a,u]=digBank(1,1,0);
  a.water.count=1;
  a.water.at=(x,y)=>Math.abs(x-u.x)<30&&y>313&&y<320?.70:0;
  u.y=318;u.air=false;u.swimming=false;
  assert.ok(a.hop());assert.ok(u.waterHop);assert.ok(u.vy<0);
});

test('hop is allowed with only the head above water, and stops as soon as it goes under',()=>{
  const [a,u]=digBank(1,1,0);
  u.y=300;u.air=false;u.swimming=true;a.water.count=1;
  let surface=u.y-15;
  a.water.at=(x,y)=>y>=surface?.75:0;
  assert.equal(a.headUnderwater(u),false);
  assert.ok(a.canHop(),'only the head is exposed, so hop is available');
  surface=u.y-17;
  assert.equal(a.headUnderwater(u),true);
  assert.equal(a.canHop(),false,'a wet head blocks the hop even before the HUD refreshes');
  surface=u.y-15;
  assert.ok(a.hop(),'one step above the waterline restores hopping');
});
