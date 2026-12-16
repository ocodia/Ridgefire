// Motion axes can be held independently (including with two fingers).
export function bindMotionInputs(doc,win,bindings,clearSteering){
  const pointers=new Map();
  const timers=new Map();
  function release(id){
    const input=pointers.get(id);
    if(!input)return;
    pointers.delete(id);
    input.apply('motion-'+id,0);
  }
  function reset(){
    for(const id of pointers.keys())release(id);
    for(const timer of timers.values())win.clearTimeout(timer);
    timers.clear();
    clearSteering();
  }
  for(const type of ['pointerup','pointercancel'])
    doc.addEventListener(type,e=>release(e.pointerId),true);
  // Mobile Safari can terminate a touch sequence without delivering pointerup
  // to a captured button. Clear remaining touch inputs when all fingers lift.
  for(const type of ['touchend','touchcancel'])
    doc.addEventListener(type,e=>{
      if(e.touches.length===0)for(const [id,input] of pointers)
        if(input.pointerType==='touch')release(id);
    },{capture:true,passive:true});
  win.addEventListener('blur',reset);
  win.addEventListener('pagehide',reset);
  doc.addEventListener('visibilitychange',()=>{if(doc.hidden)reset();});
  for(const {button,axis,dir,apply,allowed,ms} of bindings){
    button.addEventListener('pointerdown',e=>{
      if(e.button!==0||!allowed())return;
      release(e.pointerId);
      pointers.set(e.pointerId,{button,apply,pointerType:e.pointerType});
      try{button.setPointerCapture(e.pointerId);}catch{}
      apply('motion-'+e.pointerId,dir);
    });
    button.addEventListener('lostpointercapture',e=>{if(pointers.get(e.pointerId)?.button===button)release(e.pointerId);});
    button.addEventListener('pointermove',e=>{
      if(pointers.get(e.pointerId)?.button!==button)return;
      const r=button.getBoundingClientRect(),pad=e.pointerType==='touch'?12:0;
      if(e.buttons===0||e.clientX<r.left-pad||e.clientX>r.right+pad||e.clientY<r.top-pad||e.clientY>r.bottom+pad)
        release(e.pointerId);
    });
    // Fallback for uncaptured pointers. A captured pointer is handled above.
    button.addEventListener('pointerleave',e=>{
      if(pointers.get(e.pointerId)?.button===button&&!button.hasPointerCapture(e.pointerId))release(e.pointerId);
    });
    button.addEventListener('contextmenu',e=>{e.preventDefault();reset();});
    button.addEventListener('click',e=>{
      if(e.detail!==0||!allowed())return;
      // A keyboard/assistive tap on one axis must never cancel the other
      // axis's release timer, or that direction will stay held.
      const key='tap-'+axis;
      win.clearTimeout(timers.get(axis));
      apply(key,dir);
      timers.set(axis,win.setTimeout(()=>{timers.delete(axis);apply(key,0);},ms));
    });
  }
  return reset;
}

const aimDirections={KeyW:1,KeyI:1,ArrowUp:1,KeyS:-1,KeyK:-1,ArrowDown:-1};
export function aimKeyStep(code,shift=false){
  const coarse=code==='ArrowUp'||code==='ArrowDown';
  return (aimDirections[code]??0)*(coarse?(shift?8:4):(shift?4:1));
}

// Gameplay shortcuts never swallow browser modifiers, or native slider/select
// controls. Confirming with Space only applies from the battlefield.
export function gameKeyCommand(e,{phase,kind,mode='',editing=false,nativeAction=false,verticalReserved=false}={}){
  if(e.ctrlKey||e.metaKey||e.altKey||e.isComposing||e.defaultPrevented)return null;
  if(e.code==='Escape'&&phase==='drive'&&mode)return 'cancelMode';
  if(editing)return null;
  if(e.key==='?')return 'showKeys';
  if(e.code==='KeyC')return 'focusUnit';
  if(e.key==='+'||e.key==='=')return 'zoomIn';
  if(e.key==='-')return 'zoomOut';
  if(e.code==='Digit0'||e.code==='Numpad0')return 'fitMap';
  if(e.code==='BracketLeft'||e.code==='BracketRight')return 'pan';
  if(phase==='aim'&&/^(Digit|Numpad)[1-9]$/.test(e.code))return 'pickUnit';
  if(phase==='aim'&&e.code==='Enter'&&!nativeAction)return 'startTurn';
  if(phase==='over'&&e.code==='Enter'&&!nativeAction)return 'rematch';
  if(phase!=='drive')return null;
  if(e.code==='Enter'&&!nativeAction&&['infantry','tank'].includes(kind))return 'hop';
  if(!mode&&['tank','infantry'].includes(kind)){
    if(['KeyW','KeyS'].includes(e.code)&&!verticalReserved)return 'shotAngle';
    if(!verticalReserved&&['ArrowUp','ArrowDown'].includes(e.code))return 'shotAngle';
  }
  if(e.code==='KeyX')return 'endTurn';
  if(e.code==='Space'&&!nativeAction)return 'confirmAction';
  if(e.code==='KeyQ'&&mode!=='build')return 'cycleRound';
  if(mode==='strike'&&['ArrowLeft','ArrowRight','KeyJ','KeyL','KeyA','KeyD'].includes(e.code))return 'strikeTarget';
  if(mode==='build'&&['KeyJ','KeyL','KeyI','KeyK','KeyU','KeyO'].includes(e.code))return 'adjustBuild';
  if(!mode&&['KeyI','KeyK'].includes(e.code))return 'shotAngle';
  if(!mode&&['KeyJ','KeyL'].includes(e.code))return 'shotPower';
  return null;
}
