import {W,H,clamp} from './physics.mjs?v=61';

const SKY_TOP=-4500;
export const MAX_ZOOM=3;

export class BattlefieldCamera {
  resize(width,height){
    this.width=width;this.height=height;
    // Give taller windows room above the terrain while keeping units legible on phones.
    this.baseScale=Math.min(width/640,Math.max(width/1280,height/(H+128)));
    this.minZoom=Math.min(width/W,height/H)/this.baseScale;
  }
  frame(x,y,zoom){
    zoom=clamp(zoom,this.minZoom,MAX_ZOOM);
    const scale=this.baseScale*zoom,w=this.width/scale,h=this.height/scale;
    const maxX=Math.max(0,W-w),maxY=H-h;
    return {x:w>=W?(W-w)/2:clamp(x,0,maxX),y:clamp(y,Math.min(SKY_TOP,maxY),maxY),
      w,h,scale,zoom,maxX,width:this.width,height:this.height};
  }
  at(point,screen,zoom){
    const scale=this.baseScale*clamp(zoom,this.minZoom,MAX_ZOOM);
    return this.frame(point.x-screen.x/scale,point.y-screen.y/scale,zoom);
  }
  ground(x,y,zoom){
    const view=this.frame(0,0,zoom);
    return this.frame(x-view.w/2,Math.max(Math.min(0,H-view.h),y-view.h*.64),zoom);
  }
  track(previous,points,zoom,blend){
    const xs=points.map(p=>p.x),ys=points.map(p=>p.y);
    const left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys);
    const fit=Math.min(this.width*.8/Math.max(1,right-left),this.height*.76/Math.max(1,bottom-top))/this.baseScale;
    const target=clamp(Math.min(fit,zoom),this.minZoom,MAX_ZOOM);
    const nextZoom=Math.min(target,previous.zoom+(target-previous.zoom)*blend);
    const view=this.frame(0,0,nextZoom);
    const x=(left+right-view.w)/2,y=(top+bottom-view.h)/2;
    const smoothX=previous.x+previous.w/2-view.w/2;
    const smoothY=previous.y+previous.h/2-view.h/2;
    return this.frame(
      clamp(smoothX+(x-smoothX)*blend,right-view.w*.94,left-view.w*.06),
      clamp(smoothY+(y-smoothY)*blend,bottom-view.h*.90,top-view.h*.10),
      nextZoom);
  }
}

export function worldPoint(view,point){
  return {x:view.x+point.x/view.scale,y:view.y+point.y/view.scale,scale:view.scale};
}
