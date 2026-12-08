import * as THREE from 'three';

// Static review renders the exact production composer chain, ending in an
// explicit RGBA8 target. Do not use drawImage on the default WebGL framebuffer:
// a software GPU can present or copy only some of its tiles even after finish().
export function freezeReviewFrame(renderer,render){
  const source=renderer.canvas,gpu=renderer.renderer,gl=gpu.getContext(),composer=renderer.composer,output=renderer.output;
  if(gl.isContextLost())throw Error('Review WebGL context was lost before capture');
  const previousTarget=gpu.getRenderTarget(),previousScreen=composer.renderToScreen,previousEnabled=output.enabled,previousPassScreen=output.renderToScreen;
  const width=source.width,height=source.height;
  const target=new THREE.WebGLRenderTarget(width,height,{type:THREE.UnsignedByteType,depthBuffer:false,stencilBuffer:false});
  const pixels=new Uint8Array(width*height*4);
  try{
    composer.renderToScreen=false;output.enabled=false;
    render();
    // The existing OutputPass performs the actual tone mapping and sRGB
    // transform once, exactly as in gameplay, into a readable byte target.
    output.renderToScreen=false;output.render(gpu,target,composer.readBuffer);
    gpu.readRenderTargetPixels(target,0,0,width,height,pixels);
    if(gl.isContextLost())throw Error('Review WebGL context was lost during capture');
  }finally{
    composer.renderToScreen=previousScreen;output.enabled=previousEnabled;output.renderToScreen=previousPassScreen;
    gpu.setRenderTarget(previousTarget);target.dispose();
  }
  const frozen=document.createElement('canvas');frozen.width=width;frozen.height=height;
  const ctx=frozen.getContext('2d',{alpha:false}),frame=ctx.createImageData(width,height),stride=width*4;
  // WebGL readback starts at the bottom; the 2D image starts at the top.
  for(let y=0;y<height;y++)frame.data.set(pixels.subarray((height-y-1)*stride,(height-y)*stride),y*stride);
  ctx.putImageData(frame,0,0);
  const sample=document.createElement('canvas');sample.width=64;sample.height=40;
  const sampleCtx=sample.getContext('2d',{willReadFrequently:true});sampleCtx.drawImage(frozen,0,0,64,40);
  const bytes=sampleCtx.getImageData(0,0,64,40).data;
  let min=255,max=0,sum=0,river=0,n=0,black=0;
  const tiles=new Float64Array(16);
  for(let y=0;y<40;y++)for(let x=0;x<64;x++){
    const i=(y*64+x)*4,l=bytes[i]*.2126+bytes[i+1]*.7152+bytes[i+2]*.0722;
    min=Math.min(min,l);max=Math.max(max,l);sum+=l;
    if(l<1)black++;
    if(y>=21&&x>12&&x<51){river+=l;n++;}
    tiles[Math.floor(y/10)*4+Math.floor(x/16)]+=l;
  }
  const luminance={min,max,mean:sum/2560,riverMean:river/n,blackFraction:black/2560,minTileMean:Math.min(...tiles)/160};
  const stats=renderer.getStats();
  frozen.id=source.id;frozen.className=source.className;frozen.style.cssText=source.style.cssText;
  frozen.setAttribute('aria-label',source.getAttribute('aria-label')||'Frozen WebGL review frame');
  source.replaceWith(frozen);
  renderer.dispose();gpu.forceContextLoss();
  return {luminance,stats};
}
