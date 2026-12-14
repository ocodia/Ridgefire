import test from 'node:test';
import assert from 'node:assert/strict';
import {bindMotionInputs} from '../motion-input.mjs';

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
