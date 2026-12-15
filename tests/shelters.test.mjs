import test from 'node:test';
import assert from 'node:assert/strict';
import {Arena,N,C,aimBandCells,arcingAimEdges} from '../physics.mjs';

function lot(){
  const a=new Arena(14,{squads:true,water:false,forest:false});
  a.ground.fill(0);a.ground.fill(1,100*N);
  const u=a.team(0)[2];u.x=1000;u.y=400-u.foot;u.facing=1;
  assert.ok(a.selectUnit(u.id));assert.ok(a.startDrive());assert.ok(a.toggleBuild());
  a.buildShape='shelter';
  return {a,u};
}
test('the generated buildings have timber floors and stone supports, not blue strips',()=>{
  const a=new Arena(14,{squads:true});
  assert.ok(a.ground.includes(2));
  assert.ok(a.ground.includes(3));
  assert.ok(!a.ground.includes(6));
});
test('infantry can resize and stack supported storeys without ending their turn',()=>{
  const {a}=lot();
  const first=a.shelterPlan(),before=a.driveTime;
  assert.equal(first.reason,'');assert.ok(a.placeBuild());assert.equal(a.phase,'drive');
  assert.equal(a.driveTime,before-first.cost);
  const floor1=360;assert.equal(a.material(1056,floor1),3);
  assert.equal(a.material(1022,390),2);assert.equal(a.material(1056,390),0);
  a.shelterHeight=36;a.shelterWidth=56;
  const upper=a.shelterPlan();
  assert.equal(upper.reason,'');
  assert.ok(a.placeBuild());assert.equal(a.material(1056,324),3);
  assert.equal(a.material(1030,350),2);assert.equal(a.material(1056,350),0);
  assert.equal(a.material(1056,360),3,'the shared floor stays in place');
  a.driveTime=1;assert.match(a.shelterPlan().reason,/turn time/);assert.equal(a.placeBuild(),false);
});
test('shelter placement rejects a floor overhanging its supporting roof',()=>{
  const {a}=lot();assert.ok(a.placeBuild());
  a.shelterWidth=112;
  assert.match(a.shelterPlan().reason,/support|clear the marked space/i);assert.ok(!a.placeBuild());
});
test('stone resists fire and takes more rifle strikes to chip than timber',()=>{
  const {a}=lot();assert.ok(a.placeBuild());
  const sx=1022,sy=390,wx=1056,wy=360;
  const tile=(x,y)=>Math.floor(y/C)*N+Math.floor(x/C);
  a.lightStructure(tile(sx,sy));assert.equal(a.structureFires.size,0);
  a.lightStructure(tile(wx,wy));assert.equal(a.structureFires.size,1);
  assert.equal(a.chipSurface(sx,sy,2,80),false);
  assert.equal(a.chipSurface(wx,wy,3,80),false);
  assert.equal(a.chipSurface(wx,wy,3,80),true);
  assert.equal(a.chipSurface(sx,sy,2,80),false);
  assert.equal(a.chipSurface(sx,sy,2,80),true);
});
test('aim guides show a long band following shots without modifying the live round',()=>{
  const {a,u}=lot();const t=a.team(0)[0];
  t.x=1000;t.y=385;t.angle=40;t.power=78;t.facing=1;
  const [low,centre,high]=a.shotFan(t);
  assert.ok(Math.abs(centre.at(-1).x-t.x)>450);
  assert.ok(Math.abs(low[30].y-high[30].y)>20);
  assert.equal(a.shots.length,0);
  u.shell='rifle';assert.equal(a.shotFan(u).length,3);
  u.shell='dynamite';assert.deepEqual(a.shotFan(u),[]);
});

test('wind bends the aim zone and live shots stay between its two widening edges',()=>{
  const {a,u}=lot();
  a.ground.fill(0);
  const tank=a.team(0)[0];
  for(const [t,shell] of [[u,'rifle'],[u,'grenade'],[u,'rocket'],[tank,'he']]){
    t.x=1000;t.y=290;t.angle=24;t.shell=shell;t.facing=1;t.power=68;
    const rifle=shell==='rifle',dt=1/120;
    const width=(fan,i)=>Math.hypot(fan[0][i].x-fan[2][i].x,fan[0][i].y-fan[2][i].y);
    a.wind=-6;const left=a.shotFan(t);
    a.wind=6;const right=a.shotFan(t);
    assert.equal(width(right,0),0);
    assert.ok(width(right,18)>width(right,6)*2);
    assert.ok(right[1][18].x>left[1][18].x);
    for(const bias of [-.94,-.29,.12,.87]){
      const shot=a.withShotSpread(rifle?a.rifleRound(t):a.launch(t),t,bias);
      for(let i=1;i<=54;i++){
        shot.age+=dt;
        if(rifle)assert.equal(a.traceRifleStep(shot,dt),null);
        else {a.advanceShotVelocity(shot,dt);shot.x+=shot.vx*dt;shot.y+=shot.vy*dt;}
        if(i%3!==0)continue;
        const low=right[0][i/3],high=right[2][i/3],k=(bias+1)/2;
        assert.ok(Math.abs(shot.x-(low.x+(high.x-low.x)*k))<1e-8);
        assert.ok(Math.abs(shot.y-(low.y+(high.y-low.y)*k))<1e-8);
      }
    }
  }
});

test('a folded cone is filled as a union, with every section wound the same way',()=>{
  const p=(x,y)=>({x,y});
  const cells=aimBandCells([p(0,0),p(4,-4),p(8,4)],[p(0,0),p(4,4),p(8,-4)]);
  assert.deepEqual(cells.map(c=>c.length),[3,4]);
  for(const cell of cells){
    const area=cell.reduce((area,a,i)=>{const b=cell[(i+1)%cell.length];return area+a.x*b.y-a.y*b.x;},0);
    assert.ok(area>0,'overlapping cells add coverage instead of cutting holes');
  }
  assert.deepEqual(aimBandCells([p(0,0),p(0,1)],[p(0,0),p(0,1)]),[]);
});
test('the displayed tank cone turns smoothly and keeps widening after the apex',()=>{
  const {a}=lot();const tank=a.team(0)[0];
  tank.x=1500;tank.y=350;tank.power=68;tank.angle=50;a.wind=-1;
  for(const dir of [-1,1]){
    tank.facing=dir;
    const fan=a.shotFan(tank),[left,right]=arcingAimEdges(...fan),centre=fan[1];
    let previousWidth=0;
    for(let i=0;i<centre.length;i++){
      const width=Math.hypot(left[i].x-right[i].x,left[i].y-right[i].y);
      assert.ok(width+1e-9>=previousWidth);
      previousWidth=width;
      for(const edge of [left,right]){
        if(i<1||i>=edge.length-1||centre[i].y>512)continue;
        const p=edge[i-1],q=edge[i],r=edge[i+1];
        const dx=q.x-p.x,dy=q.y-p.y,ex=r.x-q.x,ey=r.y-q.y;
        assert.ok(Math.abs(Math.atan2(dx*ey-dy*ex,dx*ex+dy*ey))<.16,'no elbow at the descending edge');
      }
    }
    assert.equal(left[0].x,right[0].x);
    assert.ok(previousWidth>50&&previousWidth<=144);
  }
});
test('infantry enters at ground level and climbs two timber floors in both directions',()=>{
  const {a,u}=lot();a.shelterLadders.length=0;
  assert.ok(a.placeBuild());
  a.shelterWidth=56;
  assert.ok(a.placeBuild());assert.ok(a.toggleBuild());
  const [lower,upper]=a.shelterLadders;
  assert.equal(upper.bottom,lower.top);
  u.x=1100;u.y=lower.bottom-u.foot;
  const step=n=>{for(let i=0;i<n;i++)a.step(1/120);};
  a.steer(-1);for(let i=0;i<90&&u.x>lower.x+8;i++)step(1);a.steer(0);step(25);
  assert.ok(Math.abs(u.x-lower.x)<=9,'the ground-floor doorway is passable: '+u.x+' vs '+lower.x+'');
  const move=(dir,ticks)=>{a.steerClimb(dir);step(ticks);a.steerClimb(0);};
  move(-1,53);
  assert.ok(Math.abs(u.y+u.foot-lower.top)<1,'you can pause on the middle floor');
  a.steer(1);step(14);a.steer(0);step(16);
  assert.ok(u.x>=lower.x+5,'infantry can step away from the ladder on the middle floor');
  a.steer(-1);step(14);a.steer(0);step(16);
  assert.ok(Math.abs(u.x-lower.x)<=9,'infantry can walk back to the ladder');
  move(-1,90);
  assert.equal(u.y+u.foot,upper.top);
  move(1,150);
  assert.equal(u.y+u.foot,lower.bottom);
  assert.equal(a.material(lower.x,lower.top+1),3,'climbing does not delete the shared timber floor');
});

test('an infantry unit can pause on a ladder and falls if the hatch support is destroyed',()=>{
  const {a,u}=lot();a.shelterLadders.length=0;assert.ok(a.placeBuild());assert.ok(a.toggleBuild());
  const l=a.shelterLadders[0];u.x=l.x;u.y=l.bottom-u.foot;
  a.steerClimb(-1);for(let i=0;i<25;i++)a.step(1/120);
  assert.equal(u.ladder,l);
  a.steerClimb(0);const suspended=u.y;for(let i=0;i<20;i++)a.step(1/120);
  assert.equal(u.y,suspended);
  for(let row=l.top/C;row<(l.top+8)/C;row++)for(const dx of [-3,0,3])a.ground[row*N+Math.floor((l.x+dx)/C)]=0;
  for(let i=0;i<35;i++)a.step(1/120);
  assert.equal(u.ladder,null);assert.ok(u.y>suspended);
});

test('holding sideways on a ladder lets infantry step off at a safe height',()=>{
  const {a,u}=lot();a.shelterLadders.length=0;assert.ok(a.placeBuild());assert.ok(a.toggleBuild());
  const l=a.shelterLadders[0];u.x=l.x;u.y=l.bottom-u.foot;
  a.steerClimb(-1);for(let i=0;i<16;i++)a.step(1/120);
  assert.equal(u.ladder,l);
  a.steerClimb(0);a.steer(1);
  for(let i=0;i<40;i++)a.step(1/120);
  assert.equal(u.ladder,null);assert.ok(u.x>l.x+10);
  assert.equal(u.y+u.foot,l.bottom);
});

test('evaporators dry a build site, leave distant water alone, and accept rain after draining',()=>{
  const {a,u}=lot();assert.ok(a.toggleBuild());
  a.water.pool(1012/C,1096/C,374/C);
  a.water.pool(1620/C,1692/C,374/C);a.water.finish();
  const sourceCount=a.water.count;
  assert.ok(a.water.at(1022,388)>.45);
  assert.ok(a.toggleBuild());assert.match(a.shelterPlan().reason,/clear/i);assert.ok(a.toggleBuild());
  const start=u.x;u.x=1024;
  const x=u.x,y=u.y+u.foot;
  assert.ok(a.deployEvaporator());assert.equal(a.evaporators[0].x,x);assert.equal(a.evaporators[0].y,y);
  assert.equal(a.evaporatorStock[0],7);assert.equal(a.evaporatorStock[1],8);
  assert.equal(a.deployEvaporator(),false,'cannot stack devices in the same spot');u.x=start;
  for(let i=0;i<22;i++)a.runEvaporators(.18);
  assert.ok(a.water.count<sourceCount);assert.ok(a.water.at(1022,388)<.1);
  assert.ok(a.water.at(1650,388)>.4,'the distant puddle does not drain');
  assert.ok(a.toggleBuild());
  assert.equal(a.shelterPlan().reason,'');
  assert.ok(a.placeBuild());
  u.x=1220;
  assert.equal(a.water.addRain([{x:1300,y:400}]),1);
  a.water.update(.04);
  assert.ok(a.water.pos.subarray(0,a.water.count*2).every(Number.isFinite));
});
test('evaporator stock is per team and capped at eight placements',()=>{
  const {a,u}=lot();assert.ok(a.toggleBuild());
  for(let i=0;i<8;i++){u.x=350+90*i;assert.ok(a.deployEvaporator());}
  u.x=1350;assert.equal(a.deployEvaporator(),false);
  assert.deepEqual(a.evaporatorStock,[0,8]);
  for(let i=0;i<70;i++)a.runEvaporators(.18);
  assert.equal(a.evaporators.length,8,'devices persist beyond the old lifetime');
  assert.deepEqual(a.evaporatorStock,[0,8]);
});

test('sideways input escapes the hatch even when the unit overlaps timber',()=>{
  const {a,u}=lot();a.shelterLadders.length=0;assert.ok(a.placeBuild());assert.ok(a.toggleBuild());
  const l=a.shelterLadders[0];u.x=l.x;u.y=l.top-u.foot;
  a.steerClimb(1);for(let i=0;i<23;i++)a.step(1/120);
  assert.equal(u.ladder,l);assert.ok(u.y+u.foot-l.top>14);
  a.steerClimb(0);a.steer(1);
  a.step(1/120);
  assert.equal(u.ladder,null);assert.equal(u.y+u.foot,l.top);assert.ok(u.x>l.x);
});

test('Fill mode leaves the weapon muzzle, follows angle, and piles above flat ground',()=>{
  const {a,u}=lot();
  assert.ok(a.toggleBuild());a.setFill(true);a.step(1/120);
  assert.equal(a.soilSpray.length,0);
  assert.ok(a.setInfantryMode('excavate'));a.setFill(true);assert.equal(a.fillHeld,false);
  assert.ok(a.setInfantryMode('fill'));
  u.angle=-20;const low=a.soilJet(u),near=a.soilGuide(u).at(-1).x;
  assert.ok(low.vy>0);
  u.angle=32;const up=a.soilJet(u),far=a.soilGuide(u).at(-1).x;
  assert.ok(up.vy<0&&up.y<low.y&&far>near+35);
  a.setFill(true);a.step(1/120);
  assert.ok(a.soilSpray.length>0);
  const first=a.soilSpray[0];
  assert.equal(first.x,up.x);assert.equal(first.y,up.y);
  assert.equal(a.surface(far),400,'dirt has not landed yet');
  for(let i=0;i<550;i++)a.step(1/120);
  a.setFill(false);
  for(let i=0;i<220;i++)a.step(1/120);
  let crown=400;
  for(let x=far-58;x<far+20;x+=4)crown=Math.min(crown,a.surface(x));
  assert.ok(crown<=380,'accumulated soil forms a mound at least five tiles high');
  assert.equal(a.surface(850),400,'soil does not seek out unrelated terrain');
  assert.equal(a.phase,'drive');assert.equal(a.soilSpray.length,0);
});

test('A/D reverses the barrel without walking and a screen wall stops the spray',()=>{
  const {a,u}=lot();assert.ok(a.setInfantryMode('fill'));
  for(let row=73;row<100;row++)a.ground[row*N+Math.floor(972/C)]=2;
  u.angle=0;a.steer(-1);a.setFill(true);
  const x=u.x;for(let i=0;i<6;i++)a.step(1/120);
  assert.equal(u.facing,-1);assert.equal(u.x,x);
  assert.ok(a.soilSpray.every(p=>p.vx<0&&p.x<x));
  for(let i=0;i<260;i++)a.step(1/120);
  a.setFill(false);a.steer(0);
  for(let i=0;i<160;i++)a.step(1/120);
  assert.equal(a.material(973,385),2);
  assert.equal(a.surface(955),400,'dirt does not pass through the wall');
  assert.ok(a.surface(978)<400,'dirt falls along the near face and piles up');
});

test('bunker buster calls one arcade strike and cuts a deep narrow slot',()=>{
  const {a}=lot();assert.ok(a.toggleBuild());
  assert.ok(a.toggleStrike());assert.ok(a.callStrike('bunker',1100));
  assert.equal(a.airCalls[0],1);assert.equal(a.shots.length,1);
  for(let i=0;i<150&&a.shots.length;i++)a.step(1/120);
  assert.deepEqual(a.airImpacts.map(p=>p.kind),['bunker']);
  assert.ok(a.surface(1100)>=480);
  assert.equal(a.surface(1124),400);assert.equal(a.surface(1076),400);
});

test('a shaft ladder is built at the infantry position and climbs continuously in Dig mode',()=>{
  const {a,u}=lot();a.shelterLadders.length=0;assert.ok(a.toggleDig());
  for(let row=100;row<120;row++)for(let col=247;col<=252;col++)a.ground[row*N+col]=0;
  u.x=1000;u.y=480-u.foot;
  assert.equal(a.placeShaftLadder(),false,'Excavate does not build');
  assert.ok(a.setInfantryMode('build'));
  assert.ok(a.placeShaftLadder());
  const [l]=a.shelterLadders;
  assert.equal(l.top,400);assert.equal(l.bottom,480);
  assert.equal(a.placeShaftLadder(),false);
  assert.ok(a.setInfantryMode('excavate'));
  a.steerClimb(-1);for(let i=0;i<135;i++)a.step(1/120);a.steerClimb(0);
  assert.equal(u.y+u.foot,400);assert.equal(u.ladder,l,'hold the lip until the infantry steps off');
  a.steer(1);a.step(1/120);a.steer(0);
  assert.equal(u.ladder,null);assert.ok(u.x>1011);assert.equal(u.y+u.foot,400);
  a.steerClimb(1);for(let i=0;i<135;i++)a.step(1/120);a.steerClimb(0);
  assert.equal(u.y+u.foot,480);
});
test('a persistent evaporator emits steam on contact and is destroyed by a single rifle hit',()=>{
  const {a,u}=lot();assert.ok(a.toggleBuild());
  a.water.pool(992/C,1024/C,380/C);a.water.finish();
  assert.ok(a.deployEvaporator());const e=a.evaporators[0];
  a.runEvaporators(.18);assert.ok(e.steam>.4);
  for(let i=0;i<95;i++)a.runEvaporators(.18);
  assert.equal(a.evaporators[0],e);assert.ok(e.steam<.1);
  u.x-=40;const owner=a.team(1)[2].id;
  a.bullets.push({x:e.x-14,y:e.y-6,vx:900,vy:0,owner,age:0});
  for(let i=0;i<5;i++)a.step(1/120);
  assert.equal(a.evaporators.length,0);
  assert.equal(a.evaporatorStock[0],7);
});

test('building, climbing and holding sideways off a mine shaft ladder do not remove dirt',()=>{
  const {a,u}=lot();a.shelterLadders.length=0;assert.ok(a.toggleDig());
  for(let row=100;row<118;row++)for(let col=247;col<=252;col++)a.ground[row*N+col]=0;
  for(let row=90;row<100;row++)for(let col=256;col<261;col++)a.ground[row*N+col]=1;
  u.x=1000;u.y=472-u.foot;
  const original=a.ground.slice();
  a.setDigPitch(1);
  assert.ok(a.setInfantryMode('build'));
  assert.ok(a.placeShaftLadder());assert.deepEqual(a.ground,original);
  assert.equal(a.digDown,false);
  assert.ok(a.setInfantryMode('excavate'));
  a.steerClimb(-1);for(let i=0;i<130;i++)a.step(1/120);a.steerClimb(0);
  assert.equal(u.y+u.foot,400);
  a.steer(1);for(let i=0;i<130;i++)a.step(1/120);
  assert.equal(u.ladder,null);assert.ok(u.x>1012);
  assert.deepEqual(a.ground,original,'a held exit direction is walking, not excavation');
  a.steer(0);a.steer(1);a.setShovel(true);
  for(let i=0;i<120;i++)a.step(1/120);
  assert.notDeepEqual(a.ground,original,'a fresh direction press can dig again');
});

test('infantry modes are exclusive, switching clears held inputs, and only Fire can fire',()=>{
  const {a,u}=lot();u.shell='rifle';
  assert.equal(a.infantryMode(),'build');assert.equal(a.fire(),false);
  assert.ok(a.setInfantryMode('excavate'));assert.equal(a.fire(),false);
  a.steer(1);a.setDigPitch(1);assert.ok(a.digDown);
  assert.ok(a.setInfantryMode('fill'));
  assert.equal(a.driveDir,0);assert.equal(a.digDown,false);assert.equal(a.digMode,false);
  assert.equal(a.fire(),false);
  a.setFill(true);assert.ok(a.fillHeld);
  assert.ok(a.setInfantryMode('fire'));assert.equal(a.fillHeld,false);
  assert.equal(a.buildMode,false);assert.equal(a.fillMode,false);
  assert.ok(a.fire());assert.equal(a.phase,'shot');
});

test('a shelter spans a ridge and a deep dip without removing any soil',()=>{
  const {a}=lot();a.team(0)[3].x=1200;
  for(let row=100;row<121;row++)for(let col=254;col<263;col++)a.ground[row*N+col]=0;
  for(let row=92;row<100;row++)for(let col=264;col<268;col++)a.ground[row*N+col]=1;
  const original=a.ground.slice();
  assert.ok(a.placeBuild());
  assert.equal(a.material(1056,328),3,'the roof clears the ridge');
  assert.equal(a.material(1022,480),2,'the deeper wall reaches its own foundation');
  assert.equal(a.material(1022,484),1);
  assert.equal(a.material(1086,374),2,'there is still a doorway on the right');
  assert.equal(a.material(1086,388),0);
  assert.ok(original.every((mat,i)=>mat!==1||a.ground[i]===1));
});

test('building fells trees that overlap the shelter, but preview and rejected builds do not',()=>{
  const {a}=lot(),inside=a.addTree(1056,400,65),outside=a.addTree(1176,400,65);
  assert.equal(a.shelterPlan().reason,'');assert.equal(inside.down,false);
  const time=a.driveTime;a.driveTime=1;
  assert.equal(a.placeBuild(),false);assert.equal(inside.down,false);
  a.driveTime=time;
  assert.ok(a.placeBuild());assert.equal(inside.down,true);assert.equal(outside.down,false);
  assert.ok(a.wreck.some(p=>p.part==='branch'));
});
