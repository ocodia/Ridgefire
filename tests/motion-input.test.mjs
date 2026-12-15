import test from 'node:test';
import assert from 'node:assert/strict';
import {bindMotionInputs,gameKeyCommand,aimKeyStep} from '../motion-input.mjs';

const event=(target,type,props={})=>target.dispatchEvent(Object.assign(new Event(type),props));
class Button extends EventTarget{
  captured=new Set();
  setPointerCapture(id){this.captured.add(id);}
  hasPointerCapture(id){return this.captured.has(id);}
  getBoundingClientRect(){return {left:0,top:0,right:40,bottom:40};}
}
function simulate(){
  const doc=new EventTarget(),win=new EventTarget(),left=new Button(),up=new Button();
  const horizontal=new Map(),vertical=new Map(),timers=new Map();
  let id=0;
  win.setTimeout=fn=>{timers.set(++id,fn);return id;};
  win.clearTimeout=id=>timers.delete(id);
  const axis=map=>(key,dir)=>dir?map.set(key,dir):map.delete(key);
  const reset=bindMotionInputs(doc,win,[
    {button:left,axis:'horizontal',dir:-1,apply:axis(horizontal),allowed:()=>true,ms:180},
    {button:up,axis:'vertical',dir:-1,apply:axis(vertical),allowed:()=>true,ms:260}
  ],()=>{horizontal.clear();vertical.clear();});
  const hold=(button,pointerId)=>event(button,'pointerdown',{button:0,pointerId,pointerType:'touch'});
  const flush=()=>{for(const [id,fn] of timers){timers.delete(id);fn();}};
  return {doc,win,left,up,horizontal,vertical,hold,flush,reset,timers};
}
test('overlapping accessible taps both release instead of leaving an axis stuck',()=>{
  for(const reverse of [false,true]){
    const m=simulate();
    for(const b of reverse?[m.up,m.left]:[m.left,m.up])event(b,'click',{detail:0});
    assert.equal(m.horizontal.size,1);assert.equal(m.vertical.size,1);
    m.flush();
    assert.equal(m.horizontal.size+m.vertical.size,0);
  }
});
test('touch release anywhere stops only the matching axis',()=>{
  const m=simulate();m.hold(m.left,1);m.hold(m.up,2);
  event(m.doc,'pointerup',{pointerId:1});
  assert.equal(m.horizontal.size,0);assert.equal(m.vertical.size,1);
  event(m.doc,'touchend',{touches:[]});
  assert.equal(m.vertical.size,0);
});
test('slide outside, lost capture, and page interruption clear movement',()=>{
  const m=simulate();m.hold(m.left,1);
  event(m.left,'pointermove',{pointerId:1,pointerType:'touch',buttons:1,clientX:80,clientY:20});
  assert.equal(m.horizontal.size,0);
  m.hold(m.up,2);event(m.up,'lostpointercapture',{pointerId:2});
  assert.equal(m.vertical.size,0);
  m.hold(m.left,3);event(m.up,'click',{detail:0});
  event(m.win,'pagehide');
  assert.equal(m.horizontal.size+m.vertical.size+m.timers.size,0);
});


test('keyboard shortcuts cover squad selection, combat and both special action modes',()=>{
  const key=(code,phase,mode,props)=>gameKeyCommand({code,...props},{phase,mode});
  assert.equal(key('Digit9','aim'),'pickUnit');
  assert.equal(key('Enter','aim'),'startTurn');
  assert.equal(key('Enter','over'),'rematch');
  assert.equal(key('KeyX','drive'),'endTurn');
  assert.equal(key('Space','drive'),'confirmAction');
  assert.equal(key('Space','drive','strike'),'confirmAction');
  assert.equal(key('Space','drive','build'),'confirmAction');
  assert.equal(key('ArrowRight','drive','strike'),'strikeTarget');
  assert.equal(key('ArrowRight','drive','build'),null);
  assert.equal(key('KeyJ','drive','build'),'adjustBuild');
  for(const code of ['KeyI','KeyK'])assert.equal(key(code,'drive'),'shotAngle');
  for(const code of ['KeyJ','KeyL'])assert.equal(key(code,'drive'),'shotPower');
  assert.equal(key('KeyQ','drive','strike'),'cycleRound');
  assert.equal(key('KeyC','aim'),'focusUnit');
  assert.equal(key('BracketLeft','aim'),'pan');
});
test('keyboard shortcuts preserve browser commands and native form interaction',()=>{
  assert.equal(gameKeyCommand({code:'KeyR',metaKey:true},{phase:'drive'}),null);
  assert.equal(gameKeyCommand({code:'Digit1',ctrlKey:true},{phase:'aim'}),null);
  assert.equal(gameKeyCommand({code:'ArrowRight'},{phase:'drive',mode:'strike',editing:true}),null);
  assert.equal(gameKeyCommand({code:'Escape'},{phase:'drive',mode:'strike',editing:true}),'cancelMode');
  assert.equal(gameKeyCommand({code:'Space'},{phase:'drive',nativeAction:true}),null);
  assert.equal(gameKeyCommand({code:'Enter'},{phase:'aim',nativeAction:true}),null);
});

test('tank elevation uses W and S or up and down without stealing other units’ controls',()=>{
  for(const code of ['KeyW','KeyS','ArrowUp','ArrowDown']){
    const e={code};
    assert.equal(gameKeyCommand(e,{phase:'drive',kind:'tank'}),'shotAngle');
    assert.equal(gameKeyCommand(e,{phase:'drive',kind:'tank',mode:'build'}),null);
    assert.equal(gameKeyCommand(e,{phase:'drive',kind:'tank',editing:true}),null);
    assert.equal(gameKeyCommand(e,{phase:'drive',kind:'infantry'}),'shotAngle');
    assert.equal(gameKeyCommand(e,{phase:'drive',kind:'helicopter'}),null);
  }
});

test('Enter jumps during ground turns without overriding native controls or flight',()=>{
  const key={code:'Enter'};
  for(const kind of ['tank','infantry']){
    assert.equal(gameKeyCommand(key,{phase:'aim',kind}),'startTurn');
    assert.equal(gameKeyCommand(key,{phase:'drive',kind}),'hop');
    assert.equal(gameKeyCommand(key,{phase:'drive',kind,nativeAction:true}),null);
    assert.equal(gameKeyCommand(key,{phase:'drive',kind,editing:true}),null);
  }
  assert.equal(gameKeyCommand(key,{phase:'drive',kind:'helicopter'}),null);
});
test('infantry W/S aims except in modes with a different vertical action',()=>{
  for(const code of ['KeyW','KeyS']){
    assert.equal(gameKeyCommand({code},{phase:'drive',kind:'infantry'}),'shotAngle');
    for(const mode of ['excavate','strike','build'])
      assert.equal(gameKeyCommand({code},{phase:'drive',kind:'infantry',mode}),null);
  }
});

test('arrows aim four times faster and leave ladder and dive controls alone',()=>{
  assert.deepEqual(['ArrowUp','ArrowDown','KeyW','KeyS','KeyI','KeyK'].map(code=>aimKeyStep(code)),[4,-4,1,-1,1,-1]);
  assert.equal(aimKeyStep('ArrowUp',true),8);
  for(const code of ['ArrowUp','ArrowDown']){
    assert.equal(gameKeyCommand({code},{phase:'drive',kind:'infantry',verticalReserved:true}),null);
    for(const mode of ['strike','build','excavate'])
      assert.equal(gameKeyCommand({code},{phase:'drive',kind:'infantry',mode}),null);
  }
});

test('W is reserved for ladder ascent only when a ladder can be grabbed',()=>{
  const w={code:'KeyW'};
  assert.equal(gameKeyCommand(w,{phase:'drive',kind:'infantry',verticalReserved:true}),null);
  assert.equal(gameKeyCommand(w,{phase:'drive',kind:'infantry',verticalReserved:false}),'shotAngle');
});
