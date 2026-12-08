// Review-only readback. Copy the actual composited WebGL frame synchronously
// while the default framebuffer is still valid, and present that exact frame
// on a 2D canvas. Static CI fixtures must not retain multiple large WebGL
// contexts across navigation (SwiftShader has a finite resource budget).
export function freezeReviewFrame(renderer,render){
  const source=renderer.canvas;
  const gl=renderer.renderer.getContext();
  if(gl.isContextLost())throw Error('Review WebGL context was lost before capture');
  render();
  gl.finish();
  if(gl.isContextLost())throw Error('Review WebGL context was lost during capture');
  // Full-size opaque pixel copy, not a mock or substituted scene.
  const frozen=document.createElement('canvas');
  frozen.width=source.width;frozen.height=source.height;
  const ctx=frozen.getContext('2d',{alpha:false});
  ctx.drawImage(source,0,0);
  const sample=document.createElement('canvas');sample.width=64;sample.height=40;
  const sampleCtx=sample.getContext('2d',{willReadFrequently:true});sampleCtx.drawImage(frozen,0,0,64,40);
  const bytes=sampleCtx.getImageData(0,0,64,40).data;
  let min=255,max=0,sum=0,river=0,n=0;
  for(let i=0;i<bytes.length;i+=4){
    const y=bytes[i]*.2126+bytes[i+1]*.7152+bytes[i+2]*.0722;
    min=Math.min(min,y);max=Math.max(max,y);sum+=y;
    if(i/4>=64*21&&i/4%64>12&&i/4%64<51){river+=y;n++;}
  }
  const luminance={min,max,mean:sum/2560,riverMean:river/n};
  const stats=renderer.getStats();
  // Preserve the exact CSS sizing of the original canvas and its selector.
  frozen.id=source.id;frozen.className=source.className;
  frozen.style.cssText=source.style.cssText;
  frozen.setAttribute('aria-label',source.getAttribute('aria-label')||'Frozen WebGL review frame');
  source.replaceWith(frozen);
  // Explicitly destroy the test-only context, after the readback has completed.
  // Do not change production renderer settings or context lifetime.
  renderer.dispose();
  renderer.renderer.forceContextLoss();
  return {luminance,stats};
}
