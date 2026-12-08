// A bounded session contact sheet. The canvas PNGs contain no HUD or DOM
// overlays, and photos remain local unless the player chooses to save them.
export const PHOTO_GALLERY_LIMIT = 8;
export const photoIcon = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 7h4l2-3h4l2 3h4a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><circle cx="12" cy="13" r="4" stroke="currentColor" stroke-width="1.5"/></svg>';

export class PhotoControls {
  constructor(root, model, { onExit, onCapture, onHeadlamp }) {
    this.root = root;
    this.model = model;
    this.onCapture = onCapture;
    this.photos = [];
    this.selected = -1;
    this.busy = false;
    this.section = document.createElement('section');
    this.section.className = 'photo-mode';
    this.section.hidden = true;
    this.section.setAttribute('aria-label', 'River photography');
    this.section.innerHTML = `
      <div class="photo-aim" aria-hidden="true"></div>
      <div class="photo-frame" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
      <header class="photo-header">
        <div><div class="photo-kicker"><span></span> SLOW MOTION · 8%</div><h2>River photography</h2><small data-photo-status>0 m · Hull 100%</small></div>
        <button class="photo-exit" type="button" data-photo-action="exit">Back to river <kbd>ESC</kbd></button>
      </header>
      <div class="photo-hint">Drag to look around · WASD / arrows · Right stick</div>
      <div class="photo-bottom">
        <div class="photo-settings" aria-label="Camera settings">
          <label>Focal view <output data-photo-value="fov"></output><input aria-label="Field of view" data-photo-setting="fov" type="range" min="25" max="78" step="1"></label>
          <label>Camera height <output data-photo-value="height"></output><input aria-label="Camera height" data-photo-setting="height" type="range" min="2.4" max="12" step=".2"></label>
          <label>Exposure <output data-photo-value="exposure"></output><input aria-label="Exposure" data-photo-setting="exposure" type="range" min="-1" max="1" step=".05"></label>
          <label>Lens glow <output data-photo-value="glow"></output><input aria-label="Lens glow" data-photo-setting="glow" type="range" min="0" max="1.5" step=".05"></label>
          <button class="photo-reset" type="button" data-photo-action="reset">Reset framing</button><button class="photo-reset photo-lamp" type="button" data-photo-action="headlamp" aria-pressed="true" hidden>Headlamp on</button>
        </div>
        <div class="photo-shutter-area"><button class="photo-shutter" type="button" data-photo-action="capture" aria-label="Take photograph (Space)">${photoIcon}</button><strong>TAKE PHOTO</strong><small><kbd>SPACE</kbd> / A</small></div>
        <div class="photo-contact" aria-label="Session photographs">
          <div class="photo-empty">Your river memories<br><small>Take a photo to start.</small></div>
          <div class="photo-preview" hidden><img alt="Your captured river photograph"><div class="photo-gallery-nav"><button type="button" data-photo-action="previous" aria-label="Previous photo">‹</button><span data-photo-count></span><button type="button" data-photo-action="next" aria-label="Next photo">›</button></div><a data-photo-save download>Save PNG ↓</a></div>
          <span class="photo-feedback" role="status" aria-live="polite"></span>
        </div>
      </div>`;
    root.append(this.section);
    this.aimArea = this.section.querySelector('.photo-aim');
    this.shutter = this.section.querySelector('[data-photo-action="capture"]');
    this.feedback = this.section.querySelector('.photo-feedback');
    this.status = this.section.querySelector('[data-photo-status]');
    this.section.addEventListener('click', event => {
      const action = event.target.closest('[data-photo-action]')?.dataset.photoAction;
      if (action === 'exit') onExit();
      else if (action === 'capture') void this.capture();
      else if (action === 'headlamp') onHeadlamp?.();
      else if (action === 'reset') { model.resetAim(); this.syncSettings(); }
      else if (action === 'previous' || action === 'next') {
        this.selected = Math.max(0, Math.min(this.photos.length-1, this.selected+(action==='next'?1:-1)));
        this.updateGallery();
      }
    });
    this.section.addEventListener('input', event => {
      const key = event.target.dataset.photoSetting;
      if (!key) return;
      model.set(key, Number(event.target.value));
      this.syncSettings();
    });
    this.aimArea.addEventListener('pointerdown', event => {
      if (!model.active || this.drag || (event.pointerType==='mouse' && event.button!==0)) return;
      this.drag = { id: event.pointerId, x:event.clientX, y:event.clientY };
      this.aimArea.setPointerCapture(event.pointerId);
      event.preventDefault();
    });
    this.aimArea.addEventListener('pointermove', event => {
      if (this.drag?.id !== event.pointerId) return;
      model.aim((event.clientX-this.drag.x)*.0045,(this.drag.y-event.clientY)*.0045);
      this.drag.x=event.clientX;this.drag.y=event.clientY;
    });
    const release = event => { if (this.drag?.id===event.pointerId) this.drag=null; };
    for (const name of ['pointerup','pointercancel','lostpointercapture']) this.aimArea.addEventListener(name,release);
    this.aimArea.addEventListener('wheel',event=>{
      if(!model.active)return;
      event.preventDefault();
      model.set('fov',model.fov+Math.sign(event.deltaY)*3);
      this.syncSettings();
    },{passive:false});
    this.updateGallery();
  }
  setLighting(lighting,enabled) {
    const button=this.section.querySelector('[data-photo-action="headlamp"]');
    button.hidden=lighting!=='night';button.setAttribute('aria-pressed',String(enabled));
    button.textContent=enabled?'Headlamp on':'Headlamp off';
    this.section.classList.toggle('night-photo',lighting==='night');
  }
  setActive(active) {
    this.root.classList.toggle('photo-active',active);
    this.section.hidden=!active;
    this.drag=null;
    this.feedback.textContent='';
    if(active){this.syncSettings();this.updateGallery();}
  }
  syncSettings() {
    for (const input of this.section.querySelectorAll('[data-photo-setting]')) {
      const key=input.dataset.photoSetting,value=this.model[key];
      input.value=String(value);
      const display = key==='fov'?Math.round(value)+'°':key==='height'?value.toFixed(1)+' m':
        key==='exposure'?(value>0?'+':'')+value.toFixed(2)+' EV':Math.round(value*100)+'%';
      this.section.querySelector('[data-photo-value="'+key+'"]').textContent=display;
    }
  }
  updateState(state) {
    this.status.textContent=Math.floor(state.distance).toLocaleString()+' m · '+(state.mode==='zen'?'Free paddle':'Hull '+Math.ceil(state.health)+'%');
    this.status.classList.toggle('photo-danger',state.mode!=='zen'&&state.health<35);
  }
  async capture() {
    if (!this.model.active || this.busy) return;
    this.busy=true;this.shutter.disabled=true;this.feedback.textContent='Capturing…';
    try {
      const result=await this.onCapture();
      if(!result?.blob || !result.blob.size)throw Error('Empty photograph');
      const url=URL.createObjectURL(result.blob);
      this.photos.push({url, name:result.name});
      if(this.photos.length>PHOTO_GALLERY_LIMIT)URL.revokeObjectURL(this.photos.shift().url);
      this.selected=this.photos.length-1;
      this.updateGallery();
      this.feedback.textContent='Photo captured. Save PNG to keep it.';
      if(this.model.active&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
        this.section.classList.remove('photo-shot');
        void this.section.offsetWidth;
        this.section.classList.add('photo-shot');
      }
    }catch{
      this.feedback.textContent='Could not capture the photo. Try again.';
    }finally{
      this.busy=false;this.shutter.disabled=false;
    }
  }
  updateGallery() {
    const preview=this.section.querySelector('.photo-preview'),empty=this.section.querySelector('.photo-empty');
    const photo=this.photos[this.selected];
    preview.hidden=!photo;empty.hidden=Boolean(photo);
    if(!photo)return;
    const image=preview.querySelector('img'),save=preview.querySelector('[data-photo-save]');
    image.src=photo.url;save.href=photo.url;save.download=photo.name;
    preview.querySelector('[data-photo-count]').textContent=(this.selected+1)+' / '+this.photos.length;
    preview.querySelector('[data-photo-action="previous"]').disabled=this.selected<=0;
    preview.querySelector('[data-photo-action="next"]').disabled=this.selected>=this.photos.length-1;
  }
}
