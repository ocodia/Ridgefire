import test from 'node:test';
import assert from 'node:assert/strict';
import {BattlefieldCamera,MAX_ZOOM,worldPoint} from '../camera.mjs';
import {W,H} from '../physics.mjs';

test('map fit contains the battlefield in wide and tall viewports',()=>{
  const camera=new BattlefieldCamera();
  for(const [width,height] of [[1440,750],[390,620],[2000,280]]){
    camera.resize(width,height);
    const view=camera.frame(0,H,camera.minZoom);
    assert(view.x<=0&&view.x+view.w>=W-.01);
    assert(view.y<=0&&Math.abs(view.y+view.h-H)<.01);
    assert.equal(view.maxX,0);
  }
});

test('pointer-centered zoom preserves the same world location away from map edges',()=>{
  const camera=new BattlefieldCamera();
  camera.resize(1440,750);
  const view=camera.frame(600,-300,1);
  const cursor={x:500,y:250},target=worldPoint(view,cursor);
  const zoomed=camera.at(target,cursor,MAX_ZOOM),picked=worldPoint(zoomed,cursor);
  assert(Math.abs(picked.x-target.x)<.01&&Math.abs(picked.y-target.y)<.01);
});

test('tracking keeps split shells in frame above the terrain and restores the chosen zoom',()=>{
  const camera=new BattlefieldCamera();
  camera.resize(1000,540);
  const view=camera.ground(1300,300,MAX_ZOOM);
  const shells=[{x:1050,y:-700},{x:1500,y:-870}];
  const tracked=camera.track(view,shells,MAX_ZOOM,.08);
  assert(tracked.zoom<MAX_ZOOM);
  for(const {x,y} of shells){
    assert(x>tracked.x&&x<tracked.x+tracked.w);
    assert(y>tracked.y&&y<tracked.y+tracked.h);
  }
  const last=camera.track(tracked,[shells[1]],MAX_ZOOM,1);
  assert.equal(last.zoom,MAX_ZOOM);
});
