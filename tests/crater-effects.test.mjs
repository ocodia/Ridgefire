import test from 'node:test';
import assert from 'node:assert/strict';
import {Arena,N} from '../physics.mjs';

function tankRange(){
  const a=new Arena(42,{squads:true,water:false,forest:false});
  a.ground.fill(0);a.ground.fill(1,85*N);
  return a;
}
test('tank-shell craters smoulder after their brief visual flames have gone',()=>{
  for(const type of ['he','dig','split']){
    const a=tankRange();
    a.blast(1150,340,type);
    assert.equal(a.craterEmbers.length,3);
    assert.ok(a.craterEmbers.every(f=>f.y>=340&&!a.solid(f.x,f.y)&&a.solid(f.x,f.floor+.5)));
    assert.equal([...a.fireEffects()].length,3);
    assert.equal(a.fires.length,0);
    assert.equal(a.structureFires.size,0);
    a.coolCraters(2,()=>0);
    assert.equal([...a.fireEffects()].length,0);
    assert.equal(a.craterEmbers.length,3);
    a.coolCraters(2.5,()=>0);
    assert.equal(a.craterEmbers.length,0);
  }
});
test('airbursts, non-tank blasts and flooded craters do not leave smouldering spots',()=>{
  for(const [type,y,wet] of [['he',100,false],['grenade',340,false],['he',340,true]]){
    const a=tankRange();
    if(wet)a.water.at=()=>1;
    a.blast(1150,y,type);
    assert.equal(a.craterEmbers.length,0);
  }
});
test('water extinguishes existing embers and rain cools them faster',()=>{
  const a=tankRange();a.blast(1150,340,'he');
  a.coolCraters(.36,()=>1);
  assert.equal([...a.fireEffects()].length,0);
  assert.ok(a.craterEmbers.length>0);
  a.water.at=()=>1;
  a.coolCraters(1/120,()=>0);
  assert.equal(a.craterEmbers.length,0);
});
