import test from 'node:test';
import assert from 'node:assert/strict';
import {Arena,N,C,ROCK,CLAY,SAND,GRAVEL,TOPSOIL,TURF,SILT} from '../physics.mjs';

test('seeded strata follow the map profile and lake settings',()=>{
  for(const [seed,profile] of [[333,'Highlands'],[666,'Terraces'],[0,'Lowlands']]){
    const a=new Arena(seed,{squads:true});
    assert.equal(a.mapProfile,profile);
    assert.ok(a.ground.includes(ROCK));
    assert.equal(a.ground.includes(CLAY),profile==='Terraces');
    assert.ok(a.ground.includes(TOPSOIL));
    assert.ok(a.ground.includes(TURF));
    assert.ok(a.ground.includes(SILT));
    const dry=new Arena(seed,{squads:true,water:false});
    for(const mat of [SAND,GRAVEL]){
      assert.ok(a.ground.includes(mat));
      assert.ok(!dry.ground.includes(mat));
    }
  }
});

function flatMap(mat){
  const a=new Arena(42,{water:false});
  a.ground.fill(0);
  a.ground.fill(mat,80*N);
  a.water.terrainChanged();
  return a;
}

test('loose banks give way before soil, clay takes longer and rock stops digging',()=>{
  for(const [mat,seconds] of [[SAND,.1],[1,.15],[CLAY,.22],[ROCK,Infinity]]){
    const a=flatMap(mat);
    a.startDrive();
    a.grindTrack({x:600,y:312},1,false,.8);
    assert.equal(a.material(591,320),mat===CLAY||mat===ROCK?mat:0);
    let time=0;
    while(time<1&&a.material(800,336)){
      a.digTunnel({y:344},800,1,.01,false);
      time+=.01;
    }
    if(mat===ROCK)assert.equal(a.material(800,336),ROCK);
    else assert.ok(Math.abs(time-seconds)<.011);
  }
});

test('the same impact cuts progressively deeper through softer ground',()=>{
  const depths=[ROCK,CLAY,1,SILT,SAND].map(mat=>{
    const a=flatMap(mat);
    a.blast(900,320,'he');
    return a.surface(900)-320;
  });
  for(let i=1;i<depths.length;i++)assert.ok(depths[i]>depths[i-1],depths.join(', '));
});

test('undercutting loose or soaked banks drops material while firm roofs hold',()=>{
  for(const [mat,wet,falls] of [[SAND,false,true],[SILT,false,false],[SILT,true,true],[CLAY,true,false],[ROCK,true,false]]){
    const a=flatMap(mat);
    for(let row=81;row<88;row++)a.ground.fill(0,row*N+150,row*N+155);
    if(wet)for(let j=0;j<6;j++)a.water.rainHit(610,321);
    a.detach();
    assert.equal(a.material(610,321),falls?0:mat);
    if(falls){
      assert.ok(a.chunks.length);
      for(let tick=0;tick<100;tick++)a.step(1/120);
      assert.equal(a.material(610,349),mat);
    }
  }
});

test('runoff shifts a sandy ledge downhill, preserving sediment and solid rock',()=>{
  for(const mat of [SAND,ROCK]){
    const a=flatMap(mat);
    for(let row=80;row<84;row++)a.ground[row*N+151]=0;
    for(let i=0;i<6;i++)a.water.rainHit(602,321);
    a.erodeBanks();
    assert.equal(a.material(602,321),mat===SAND?0:ROCK);
    assert.equal(a.material(606,333),mat===SAND?SAND:0);
  }
});

test('silt turns muddy in rain and recovers its grip as it dries',()=>{
  const a=flatMap(SILT),t={x:602,y:318,foot:2};
  const dry=a.groundGrip(t);
  for(let i=0;i<7;i++)a.water.rainHit(602,321);
  assert.ok(a.groundGrip(t)<dry*.75);
  for(let i=0;i<80;i++)a.water.update(.25);
  assert.equal(a.groundGrip(t),dry);
});

test('shallow rain drains locally, including after the fluid solver sleeps',()=>{
  const a=flatMap(ROCK),w=a.water;
  const beds=[GRAVEL,SAND,TURF,1,SILT,CLAY,ROCK];
  const drops=beds.map((mat,index)=>{
    const col=150+index*24;
    a.ground.fill(mat,80*N+col-3,80*N+col+4);
    return {x:col*C+2,y:320};
  });
  w.terrainChanged();
  assert.equal(w.addRain(drops),beds.length);
  for(let i=0;i<60*4;i++)w.update(1/60);
  assert.ok(w.count>0&&w.count<beds.length);
  const wetAt=index=>drops.some((_,i)=>i<w.count&&Math.abs(w.pos[2*i]*w.scale-drops[index].x)<12);
  assert.ok(!wetAt(0)&&!wetAt(1)&&wetAt(5)&&wetAt(6));
  assert.ok(w.pos.subarray(0,w.count*2).every(Number.isFinite));
  for(let i=0;i<60*32;i++)w.update(1/60);
  assert.equal(w.count,0);
  assert.equal(w.mass,0);
});

test('a shallow cut exposes topsoil and a crater leaves a bare floor',()=>{
  const a=new Arena(0,{squads:true});
  const x=a.team(0)[0].x,y=a.surface(x);
  assert.equal(a.material(x,y),TURF);
  assert.equal(a.material(x,y+C),TOPSOIL);
  a.startDrive();
  a.digGrade=y+C;
  a.trenchClock=0;
  assert.ok(a.cutTrench({x,y:y-2,foot:2},1,1,false));
  assert.equal(a.surface(x),y+C);
  assert.equal(a.material(x,y+C),TOPSOIL);
  assert.equal(a.material(x-2*C,y),TURF);
  a.blast(x,y,'he');
  assert.equal(a.material(x-2*C,y),0);
  assert.ok(a.surface(x)>y+C);
  assert.equal(a.material(x,a.surface(x)),1);
});

test('rain in a seeded lake drains to its starting volume and stays there',()=>{
  const a=new Arena(666,{squads:true}),w=a.water;
  const [left,right,level]=w.seedAreas[0],base=w.count;
  const drops=Array.from({length:10},(_,i)=>({x:(left+right)/2+8*i-40,y:level-10}));
  assert.ok(w.addRain(drops)>0);
  for(let i=0;i<60*30;i++)w.update(1/60);
  assert.equal(w.count,base);
  assert.equal(w.diagnostics().solidHits,0);
  assert.equal(w.diagnostics().escapes,0);
});

test('seeded caves and smaller pockets stay empty and supported until disturbed',()=>{
  for(const seed of [333,666,3314710]){
    const a=new Arena(seed,{squads:true});
    const before=a.ground.slice();
    a.detach();
    assert.deepEqual(a.ground,before);
    assert.equal(a.chunks.length,0);
    if(seed===666){
      for(const x of [332,648]){
        assert.ok(a.solid(x,340));
        assert.equal(a.material(x,356),0);
        assert.equal(a.water.at(x,356),0);
      }
      assert.ok(a.surface(332,356)>a.surface(648,356));
    }
  }
});

test('a shaft through a dry cave roof admits water into the chamber',()=>{
  const a=new Arena(333,{squads:true}),x=1032;
  assert.ok(a.solid(x,364));
  assert.equal(a.surface(x,368),428);
  assert.equal(a.water.at(x,400),0);
  for(let row=80;row<92;row++){
    for(let col=x/C-3;col<=x/C+3;col++)a.removeDugTile(row*N+col);
  }
  a.detach();
  a.water.terrainChanged();
  assert.equal(a.surface(x,320),428);
  const drops=Array.from({length:4},(_,j)=>({x:x-6+j*4,y:332}));
  assert.ok(a.water.addRain(drops)>0);
  let entered=false;
  for(let tick=0;tick<90;tick++){
    a.water.update(1/60);
    if(a.water.at(x,400)>.02)entered=true;
  }
  assert.ok(entered);
  assert.equal(a.water.diagnostics().solidHits,0);
});

test('saturated ground moves existing water into a sealed tunnel through a porous roof',()=>{
  const a=flatMap(1),w=a.water,x=602;
  for(let row=88;row<100;row++)a.ground.fill(0,row*N+140,row*N+161);
  w.terrainChanged();
  assert.equal(w.addRain([{x,y:320}]),1);
  for(let tick=0;tick<120;tick++)w.update(1/60);
  assert.equal(w.count,1);
  assert.ok(w.pos[1]*w.scale>a.water.sceneH-352,'dry ground delays seepage');
  let dripped=false;
  for(let tick=0;tick<1800&&!dripped;tick++){
    w.update(1/60);
    dripped=w.count>0&&w.pos[1]*w.scale<w.sceneH-352;
  }
  assert.ok(dripped);
  assert.equal(w.count,1);
  assert.ok(a.solid(x,348));
  assert.ok([...w.contacts].some(([i,patch])=>Math.floor(i/N)===87&&patch.wet>0));
  for(let tick=0;tick<90;tick++)w.update(1/60);
  assert.ok(w.pos[1]*w.scale<w.sceneH-380);
  assert.equal(w.diagnostics().solidHits,0);
});

test('thick rock blocks seepage into a tunnel beneath saturated soil',()=>{
  const a=flatMap(1),w=a.water,x=602;
  for(let row=82;row<88;row++)a.ground.fill(ROCK,row*N+140,row*N+161);
  for(let row=88;row<100;row++)a.ground.fill(0,row*N+140,row*N+161);
  w.terrainChanged();
  for(let i=0;i<7;i++)w.rainHit(x,321);
  assert.equal(w.addRain([{x,y:320}]),1);
  for(let tick=0;tick<60*30;tick++){
    w.update(1/60);
    if(!w.count)break;
    assert.ok(w.pos[1]*w.scale>w.sceneH-352);
  }
  assert.equal(w.count,0);
  assert.ok(w.contacts.get(81*N+150)?.wet>0,'moisture collects above the rock');
});


test('water follows a porous seam around a rock shelf and drips off centre',()=>{
  const a=flatMap(1),w=a.water;
  for(let row=83;row<89;row++)a.ground.fill(ROCK,row*N+142,row*N+155);
  for(let row=91;row<105;row++)a.ground.fill(0,row*N+139,row*N+166);
  w.terrainChanged();
  for(let j=0;j<7;j++)w.rainHit(602,321);
  assert.equal(w.addRain([{x:602,y:320}]),1);
  let dripX;
  for(let tick=0;tick<1200&&dripX===undefined;tick++){
    w.update(1/60);
    if(w.count&&w.pos[1]*w.scale<w.sceneH-364)dripX=w.pos[0]*w.scale;
  }
  assert.ok(dripX>=620);
  assert.equal(w.count,1);
  assert.equal(w.diagnostics().solidHits,0);
});
