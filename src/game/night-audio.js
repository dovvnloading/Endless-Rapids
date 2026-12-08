import { random } from './river.js';

const unit=v=>Number.isFinite(v)?Math.max(0,Math.min(1,v)):0;
export function nightAmbienceGain({lighting='day',paused=false,weather=null,rapid=null,speed=0}={}){
  if(lighting!=='night')return 0;
  const rain=unit(weather?.rain),storm=unit(weather?.storm),rough=unit(rapid?.intensity);
  const wind=unit(Math.abs(weather?.wind||0));
  return .085*(1-rain*.96)*(1-storm*.92)*(1-rough*.85)*(1-wind*.5)*(1-unit(speed/30)*.32)*(paused?.35:1);
}

// A seeded chorus of four virtual insects with different call envelopes,
// frequencies and pans. Eight seconds of stereo PCM, generated once after
// an audio gesture; zero at the loop seam. No network or sampled wildlife.
export function buildNightChorus(sampleRate,seconds=8){
  if(!Number.isFinite(sampleRate)||sampleRate<8000||sampleRate>192000||
    !Number.isFinite(seconds)||seconds<2||seconds>12)throw RangeError('Invalid chorus buffer');
  const length=Math.floor(sampleRate*seconds),left=new Float32Array(length),right=new Float32Array(length);
  const rng=random(0x4e494748),voices=[
    {f:2850,pan:-.78,period:1.42,offset:.22},
    {f:3330,pan:.74,period:1.87,offset:.63},
    {f:2450,pan:.19,period:2.32,offset:1.1},
    {f:3650,pan:-.28,period:2.71,offset:.88}
  ];
  for(const voice of voices){
    const l=Math.sqrt((1-voice.pan)*.5),r=Math.sqrt((1+voice.pan)*.5);
    for(let start=voice.offset;start<seconds-.45;start+=voice.period*(.88+rng()*.24)){
      const chirps=2+Math.floor(rng()*3),f=voice.f*(.96+rng()*.08),amp=.15+rng()*.13;
      for(let c=0;c<chirps;c++){
        const begin=start+c*.078,duration=.043+rng()*.015,first=Math.floor(begin*sampleRate),last=Math.min(length,Math.floor((begin+duration)*sampleRate));
        for(let i=first;i<last;i++){
          const t=i/sampleRate-begin,p=t/duration;
          if(p<=0||p>=1)continue;
          const envelope=Math.sin(Math.PI*p)**2;
          const phase=2*Math.PI*(f*t+160*t*t);
          const wave=(Math.sin(phase)+.22*Math.sin(phase*1.97))*.75;
          const seam=Math.min(1,i/(sampleRate*.08),(length-1-i)/(sampleRate*.08));
          const value=wave*envelope*amp*Math.max(0,seam);
          left[i]+=value*l;right[i]+=value*r;
        }
      }
    }
  }
  return [left,right];
}
