import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mountAudio} from './audio';
import {createState} from './state';
import type {GameAPI} from './contracts';

test('footfall has soft attack, smooth tail and lower energy than interaction sounds', () => {
  const pcm = (id: string) => {
    const b = readFileSync('assets/audio/'+id+'.wav'), i = b.indexOf('data')+8;
    assert.equal(b.readUInt16LE(22),1);assert.equal(b.readUInt16LE(34),16);
    return Array.from({length:(b.length-i)/2},(_,n)=>b.readInt16LE(i+2*n)/32768);
  };
  const walk=pcm('step'), gather=pcm('gather'), rms=(a:number[])=>Math.sqrt(a.reduce((z,x)=>z+x*x,0)/a.length);
  assert.ok(Math.max(...walk.map(Math.abs))<=0.115);
  assert.ok(rms(walk)<0.4*rms(gather));
  assert.ok(rms(walk.slice(0,100))<rms(walk.slice(400,800))/3);
  assert.equal(walk[walk.length-1],0);
});
test('audio unlock respects SFX level, mutes footsteps at zero and suppresses duplicate events', t => {
  const state=createState(1);
  let onState=()=>{},now=1001;
  const calls:{src:string,volume:number}[]=[];
  class Clip {
    volume=1;paused=true;src:string;
    constructor(src:string){this.src=src;}
    play(){calls.push({src:this.src,volume:this.volume});return Promise.resolve();}
    pause(){}
  }
  const doc=new EventTarget(),win=new EventTarget();
  for(const [name,value] of Object.entries({document:doc,window:win,Audio:Clip,performance:{now:()=>now}})){
    const orig=Object.getOwnPropertyDescriptor(globalThis,name);
    Object.defineProperty(globalThis,name,{value,configurable:true});
    t.after(()=>orig?Object.defineProperty(globalThis,name,orig):Reflect.deleteProperty(globalThis,name));
  }
  const api:GameAPI={getState:()=>state,subscribe(fn){onState=()=>fn(state);return()=>{};},dispatch(){return{ok:true,message:''}}};
  const off=mountAudio(api);state.settings.sound=80;state.event={id:1,kind:'step',target:''};onState();
  assert.equal(calls.length,0);
  win.dispatchEvent(new Event('pointerdown'));
  assert.ok(calls[0].src.endsWith('/step.wav') && calls[0].volume<0.7);
  state.event.id++;now+=100;onState();assert.equal(calls.length,1);
  state.event.id++;now+=180;onState();assert.equal(calls.length,2);
  assert.notEqual(calls[0].volume,calls[1].volume);
  state.settings.sound=0;state.event.id++;now+=400;onState();assert.equal(calls.length,2);
  off();
});
