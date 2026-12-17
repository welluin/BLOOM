import Phaser from 'phaser';
import {MAPS, ITEMS, stageOf, CROP} from '../game/data';
import type {WorldMap, MapObject} from '../game/data';
import type {Action, Cell, GameAPI, GameState, LocationId} from '../game/contracts';
import {WIDTH,HEIGHT,project,unproject,key,distance,adjacent,walkable,route,available} from './navigation';

import {gardenTreeLine,canShowFlora,plantedFrame} from './forest';
import {canPlaceDecor} from '../game/placement';

type DecorRotation=0|1;
type Target={rotation?:DecorRotation;id:string;cell:Cell;approach?:Cell;kind:'plot'|'object'|'place'|'remove';obj?:MapObject;dep?:number;w?:number;h?:number};
const AX='field'; const DECOR:Record<string,string>={bench:'garden_bench',lantern:'lantern_post',flowerbed:'flowering_bush'};
const TITLES:Record<string,string>={open_starter_chest:'Сундук у крыльца',rest:'Отдохнуть на скамейке',refill_or_rest:'Колодец · восстановить силы',open_shop:'Цветочная лавка',timed_order:'Почта садовника',open_crafting:'Верстак флориста',check_final_restoration:'Фонтан восстановления',show_rare_flower_hint:'Прочитать табличку'};

const rand=(seed:number)=>()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
const clamp=(v:number,a:number,b:number)=>Math.max(a,Math.min(v,b));
const cropStage=(p:GameState['plots'][string]|undefined,s:GameState)=>p?.crop?stageOf(p,s.now):0;
function title(t:Target,s:GameState){
 if(t.kind==='place')return 'Поставить: '+(ITEMS[s.hotbar[s.selected]||'']?.name||'украшение');
 if(t.kind==='remove')return 'Убрать: '+(ITEMS[t.id]?.name||'украшение');
 if(t.kind==='plot'){const p=s.plots[t.id];if(!p?.prepared)return 'Место для грядки · мотыга';if(!p.crop)return 'Вскопано · посадить семена';let c=CROP[p.crop];if(!p.wateredAt)return c.name+' · нужен полив';const pct=clamp(Math.floor((s.now-p.wateredAt)/(c.seconds*10)),0,100);return c.name+(pct===100?' · пора срезать':' · рост '+pct+'%')}
 const o=t.obj!;if(o.action==='travel'){const dest=MAPS[s.player.location].transitions.find(a=>a.objectId===o.id);return dest?MAPS[dest.targetLocation].title+(s.player.level<dest.requiresLevel?' · ур. '+dest.requiresLevel:' · перейти'):'Калитка'}
 if(o.resource)return ({axe:'Ветки',pickaxe:'Камни',pruning_shears:'Сорняки'}[o.resource.toolId]||'Собрать')+' · '+(ITEMS[o.resource.toolId]?.name||'инструмент');
 if(o.id==='starter_chest'&&s.chest)return 'Сундук · припасы получены';return TITLES[o.action||'']||o.id;
}
export function mountWorld(root:HTMLElement,game:GameAPI):()=>void{
 let current=game.getState(),called=false;
 const hint=document.createElement('div');hint.className='bloom-world-tip';hint.setAttribute('role','status');
 hint.style.cssText='position:absolute;display:none;pointer-events:none;z-index:2;white-space:nowrap;transform:translate(-50%,-100%);background:#26382dec;color:#fff4d5;border:1px solid #d5bd79;border-radius:4px;padding:4px 8px;font:600 clamp(11px,1vw,14px) Georgia,serif;text-shadow:0 1px #18352e;box-shadow:0 2px 6px #26332251';
 const rotate=document.createElement('button');rotate.type='button';rotate.hidden=true;rotate.className='bloom-rotate';rotate.title='Повернуть украшение (R или правая кнопка мыши)';rotate.setAttribute('aria-keyshortcuts','R');rotate.setAttribute('aria-label','Повернуть украшение на соседнюю ось');
 rotate.style.cssText='position:absolute;left:2%;bottom:16%;z-index:3;pointer-events:auto;color:#fff4d5;background:#294331ef;border:1px solid #d5bd79;border-radius:6px;padding:7px 10px;cursor:pointer;font:600 clamp(11px,1vw,15px) Georgia,serif';root.append(rotate);
 const status=document.createElement('div');status.style.cssText='position:absolute;inset:0;display:grid;place-items:center;pointer-events:none;color:#f6e5bb;background:#334b39;font:18px Georgia,serif;z-index:1';status.textContent='BLOOM · Открываем калитку…';root.append(hint,status);
 let ready:Field|undefined;rotate.onclick=()=>ready?.turnDecor();const unsub=game.subscribe(s=>{current=s;ready?.sync(s)});
 const size=()=>{const w=Math.max(1,root.clientWidth),h=Math.max(1,root.clientHeight),zoom=Math.max(1,Math.min(5,Math.round(Math.min(w/640,h/360))));return {w:Math.ceil(w/zoom),h:Math.ceil(h/zoom)}};
 class Field extends Phaser.Scene{
  location:LocationId|null=null; map!:WorldMap; s:GameState=current; targets:Target[]=[]; decorTargets:Target[]=[]; plotTargets:Target[]=[];
  pickables:Target[]=[];amb:Phaser.GameObjects.Image[]=[];props=new Map<string,Phaser.GameObjects.Image>(); plotArt=new Map<string,{soil:Phaser.GameObjects.Image,flower:Phaser.GameObjects.Image,sprigs:Phaser.GameObjects.Image[],mark:Phaser.GameObjects.Graphics}>();
  nodes:Phaser.GameObjects.GameObject[]=[]; decos:Phaser.GameObjects.GameObject[]=[]; hero!:Phaser.GameObjects.Image; shadow!:Phaser.GameObjects.Ellipse; marker!:Phaser.GameObjects.Graphics; ghost!:Phaser.GameObjects.Image; fx!:Phaser.GameObjects.Graphics;
  px=0;py=0;face='south';moving=false;lastSession=-1;wasStarted=false;aim={x:0,y:0};freePosition=false;animTime=0;locked=0;action='';lastEvent=-1;queue:Cell[]=[];pending:Target|null=null;hover:Target|null=null;nearest:Target|null=null;pointerOn=false;busyUntil=0;parity=0;keys=new Set<string>();lastWalk=false;
  orientation:DecorRotation=0;
  pendingDefer=false;shake=0;showToken='';lastRevision='';lastFlags='';lastPos='';nextHover=0;ripples:{x:number;y:number;phase:number}[]=[];points:{x:number;y:number;s:number;phase:number}[]=[];goalMark:Cell|null=null;goalStamp=0;
  preload(){this.load.setPath('assets/world');this.load.atlas(AX,'field-atlas.png','field-atlas.json');for(const id of ['garden','meadow','grove'])this.load.image('floor-'+id,id+'.png');
   this.load.on('loaderror',(f:Phaser.Loader.File)=>{status.textContent='Не удалось загрузить игровой ресурс: '+f.key+'. Обнови страницу.';console.error('BLOOM world asset:',f.key);called=true;});}
  create(){if(called)return;this.textures.get(AX).setFilter(Phaser.Textures.FilterMode.NEAREST);for(const id of ['garden','meadow','grove'])this.textures.get('floor-'+id).setFilter(Phaser.Textures.FilterMode.NEAREST);
   this.cameras.main.roundPixels=true;this.input.mouse?.disableContextMenu();this.input.on('pointerdown',(p:Phaser.Input.Pointer)=>this.click(p));
   this.input.on('pointermove',()=>{this.pointerOn=true;this.nextHover=0});this.input.on('gameout',()=>{this.pointerOn=false;this.hover=null;});
   this.input.keyboard?.on('keydown',(e:KeyboardEvent)=>{if(!this.active()||e.altKey||e.ctrlKey||e.metaKey||((e.target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable=true]')))return;
    if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','KeyW','KeyA','KeyS','KeyD'].includes(e.code)){e.preventDefault();this.keys.add(e.code);this.pending=null;this.queue=[];this.goalMark=null;this.pointerOn=false}
    if(e.code==='KeyR'&&this.buildItem()){e.preventDefault();if(!e.repeat)this.turnDecor();return}
    if(e.code==='KeyE'&&!e.repeat){e.preventDefault();this.queue=[];this.pending=null;const t=this.near();if(t)this.act(t);else this.flashMessage('Подойди к предмету или нажми на него')}}
   );this.input.keyboard?.on('keyup',(e:KeyboardEvent)=>this.keys.delete(e.code));this.game.events.on('blur',()=>this.keys.clear());
   ready=this;status.remove();this.sync(current);this.camera(true);root.dataset.worldReady='true';this.game.canvas.setAttribute('aria-label','Игровой мир BLOOM. WASD или стрелки: идти; E: взаимодействовать. Касание или клик: подойти и взаимодействовать. Строительство: R или правая кнопка мыши меняет направление до установки.');}
  turnDecor(){if(!this.active()||!this.buildItem())return;this.orientation=this.orientation===0?1:0;this.nextHover=0;this.updateRotateControl()}
  updateRotateControl(){
   const enabled=this.active()&&!!this.buildItem();rotate.hidden=!enabled;
   if(!enabled){delete root.dataset.buildRotation;return}
   root.dataset.buildRotation=String(this.orientation);rotate.setAttribute('aria-pressed',String(this.orientation===1));
   rotate.textContent=(this.orientation?'╲':'╱')+'  Повернуть · R';
  }
  active(){return this.s.started&&!this.s.panel}
  addNode<T extends Phaser.GameObjects.GameObject>(v:T):T{this.nodes.push(v);return v}
  sprite(x:number,y:number,id:string,depth=y,flip=false,ambient=false){
   const im=this.addNode(this.add.image(Math.round(x),Math.round(y),AX,id).setOrigin(.5,1).setFlipX(flip).setDepth(depth));
   if(ambient)this.amb.push(im);return im;
  }
  loadMap(s:GameState){
   this.nodes.forEach(v=>v.destroy());this.decos.forEach(v=>v.destroy());this.nodes=[];this.decos=[];this.props.clear();this.plotArt.clear();this.amb=[];this.pickables=[];this.decorTargets=[];
   this.location=s.player.location;this.map=MAPS[this.location];this.queue=[];this.pending=null;this.hover=null;this.nearest=null;this.goalMark=null;this.lastFlags='';this.lastRevision='';this.locked=0;this.freePosition=false;
   this.addNode(this.add.image(0,0,'floor-'+this.location).setOrigin(0,0).setDepth(-300));const random=rand(({garden:310,meadow:902,grove:611})[this.location]);
   const areas=this.map.objects.filter(o=>o.action||o.kind==='bridge').map(o=>({...project(o.cell),rad:o.kind==='bridge'?32:o.kind==='resource'?9:22}));
   const clear=(x:number,y:number)=>areas.every(p=>Math.abs(p.x-x)>p.rad||Math.abs(p.y-y)>p.rad*.69);
   const flora=(id:string,x:number,y:number,tint:number,small=false,flip=false)=>{const suff=small&&this.textures.get(AX).has(id+'-sprig')?'-sprig':id.endsWith('_tree')&&tint!==0xffffff?(tint===0xaab99b||tint===0xa1b6b5?'-deep':'-cool'):'';
    const f=this.textures.get(AX).get(id+suff);if(!canShowFlora(this.map,x,y,f.width,f.height))return;
    this.sprite(x,y,id+suff,y-1,flip,true);};
   const v=this.map.visualLayout;
   if(this.map.id==='garden'){
    for(const a of gardenTreeLine(this.map))flora(a.id,a.x,a.y,a.tint,false,a.flip);
    for(const a of v.framing){const p=project(a);flora(a.asset,p.x,p.y,a.light==='deep shade'?0xaab99b:a.light==='cool shade'?0xc5cbbc:0xf1eddd,false,a.flip)}
    const ids=[['weeds','wildflowers','weeds','pink_bush','round_hedge'],['pink_bush','hydrangea','wildflowers','flowering_bush','weeds'],['lavender','weeds','wildflowers','flowering_bush','wildflowers']];
    for(const b of v.borderBeds){const pos=project(b.center);for(let i=0;i<Math.max(3,Math.floor(b.count*.69));i++){let t=random()*6.283,n=Math.sqrt(random()),x=pos.x+Math.cos(t)*b.radiusDesignPx[0]*.5*n,y=pos.y+Math.sin(t)*b.radiusDesignPx[1]*.5*n;const group=ids[b.palette];let id=group[Math.floor(random()*group.length)];if(!clear(x,y)||((x>490&&x<650)&&(y>267&&y<394)))continue;flora(id,x,y,0xffffff,true,random()<.5)}}
   }else{
    const trees=this.location==='grove'?['willow_tree','green_tree','sakura_tree']:['apple_tree','green_tree','willow_tree'];
    for(let i=-1;i<25;i+=1.4)for(const e of [{c:i,r:-1.6},{c:-1.6,r:i},{c:i,r:21.5},{c:24,r:i}]){const p=project(e);flora(trees[Math.floor(random()*3)],p.x+(random()-.5)*12,p.y+(random()-.5)*10,this.location==='grove'?0xa1b6b5:0xbfcaaa,false,random()<.5)}
    for(let i=0;i<155;i++){const k=i%4,c=random()*21,r=random()*19,e=k===0?{c:c,r:1.6+random()*1.7}:k===1?{c:1.3+random()*1.9,r}:k===2?{c,r:17.3+random()*1.7}:{c:19.1+random()*1.4,r};const p=project(e);const u={c:Math.round(e.c),r:Math.round(e.r)};if(!clear(p.x,p.y)||!this.map.legend[this.map.terrain[u.r]?.[u.c]||'.'].walkable)continue;
     flora((this.location==='grove'?['glowing_mushrooms','lavender','weeds','pink_bush']:['orange_flowers','wildflowers','weeds','flowering_bush'])[i%4],p.x,p.y,0xffffff,true,i%2===0)}
   }
   for(const o of this.map.objects){const p=project(o.cell),bridge=o.kind==='bridge';
    if(!bridge){const sh=this.addNode(this.add.ellipse(p.x+1,p.y,Math.min(83,(o.kind==='resource'?13:o.displaySize[0]*.42)),Math.min(10,o.displaySize[1]*.075),0x293f2d,.24).setDepth(p.y-.7));this.props.set(o.id+'-shade',sh as unknown as Phaser.GameObjects.Image)}
    const frame=plantedFrame(o),im=this.sprite(p.x,p.y,this.textures.get(AX).has(frame)?frame:o.asset,bridge?-123:p.y);if(bridge)im.setOrigin(.5,.53);this.props.set(o.id,im);
    if(o.action)this.pickables.push({id:o.id,kind:'object',cell:o.cell,approach:o.approach,obj:o,w:im.width,h:im.height,dep:p.y});
   }
   this.plotTargets=this.map.plots.map(p=>{const a=project(p.cell);const mark=this.addNode(this.add.graphics().setPosition(a.x,a.y).setDepth(-101));
    mark.fillStyle(0x919552,.42);mark.fillPoints([{x:0,y:-16},{x:33,y:0},{x:0,y:16},{x:-33,y:0}],true);
    mark.lineStyle(1,0xc3bb7e,.78);mark.strokePoints([{x:-27,y:-1},{x:0,y:-14},{x:27,y:0}],false);
    mark.lineStyle(1,0x737e46,.70);mark.strokePoints([{x:-27,y:1},{x:0,y:14},{x:27,y:1}],false);
    for(const [x,y] of [[-27,0],[27,0]]){mark.fillStyle(0x795b3b,1).fillRect(x,y-4,2,5);mark.fillStyle(0xe0c586,1).fillRect(x,y-5,2,2)}
    const soil=this.sprite(a.x,a.y,'bare_soil_tile',-100).setOrigin(.5,.5),flower=this.sprite(a.x,a.y+2,'sprout_stage',a.y+2);const sprigs=[this.sprite(a.x-10,a.y-2,'daisy-sprig',a.y-2),this.sprite(a.x+9,a.y-1,'daisy-sprig',a.y-1,true)];this.plotArt.set(p.id,{soil,flower,mark,sprigs});return {id:p.id,kind:'plot',cell:p.cell,approach:p.approach,w:65,h:34,dep:a.y} as Target;});
   const start=project(s.player);this.px=start.x;this.py=start.y;this.face=this.validFace(s.player.facing);this.shadow=this.addNode(this.add.ellipse(start.x+1,start.y,20,6,0x293a29,.4).setDepth(start.y-.1));this.hero=this.sprite(start.x,start.y,'idle_south',start.y+.5).setOrigin(.5,.806818);
   this.ghost=this.sprite(0,0,'fence').setVisible(false).setAlpha(.58);this.marker=this.addNode(this.add.graphics().setDepth(-91));this.fx=this.addNode(this.add.graphics().setDepth(2000));this.points=Array.from({length:34},()=>({x:320+random()*650,y:235+random()*390,s:.4+random()*.6,phase:random()*9}));
   this.ripples=[];for(let r=0;r<this.map.grid.rows;r++)for(let c=0;c<this.map.grid.cols;c++){if(!['w','~'].includes(this.map.terrain[r][c]))continue;const a=project({c,r});for(let i=0;i<2;i++)this.ripples.push({x:a.x+(random()-.5)*8,y:a.y+(random()-.5)*4,phase:random()*8})}
   this.lastPos=key(s.player);this.camera(true);root.dataset.location=this.map.id;
  }
  sync(s:GameState){this.s=s;const change=s.player.location!==this.location;if(change)this.loadMap(s);
   if(s.started&&(!this.wasStarted||this.lastSession!==s.startedAt)){const p=project(s.player);this.px=p.x;this.py=p.y;this.moving=false;this.freePosition=false;this.lastSession=s.startedAt;this.face=this.validFace(s.player.facing);this.camera(true)}this.wasStarted=s.started;this.updateRotateControl();
   if(!this.active()){this.queue=[];this.pending=null;this.keys.clear();this.hover=null;this.goalMark=null;hint.style.display='none'}
   const co=s.player;root.dataset.cell=key(co);if(this.lastPos!==key(co)){this.lastPos=key(co);if(!this.moving)this.face=this.validFace(co.facing)}
   for(const t of this.pickables)if(t.obj?.kind==='resource'){const on=available(s,t.id);this.props.get(t.id)?.setVisible(on);this.props.get(t.id+'-shade')?.setVisible(on)}
   for(const t of this.plotTargets){const p=s.plots[t.id],a=this.plotArt.get(t.id)!;a.mark.setVisible(!p?.prepared);a.soil.setVisible(!!p?.prepared).setFrame(p?.wateredAt?'watered_soil_tile':'bare_soil_tile');a.flower.setVisible(!!p?.crop);const st=cropStage(p,s);for(const im of a.sprigs){im.setVisible(!!p?.crop&&st===4);if(p?.crop&&st===4)im.setFrame(p.crop+'-sprig')}if(p?.crop){a.flower.setFrame(st===4?p.crop:['seed_stage','sprout_stage','leaves_stage','bud_stage'][st])}}
   const déc=s.decor.filter(d=>d.location===s.player.location);
   const revision=JSON.stringify(déc);if(revision!==this.lastRevision){this.lastRevision=revision;this.decos.forEach(v=>v.destroy());this.decos=[];this.decorTargets=[];
    for(const d of déc){const a=project(d),im=this.add.image(a.x,a.y,AX,DECOR[d.id]||d.id).setOrigin(.5,1).setDepth(a.y).setFlipX(d.rotation===1);this.decos.push(im);this.decorTargets.push({id:d.id,cell:d,kind:'remove',w:im.width,h:im.height,dep:a.y})}

   }
   this.targets=[...this.decorTargets,...this.pickables.filter(t=>t.obj?.kind!=='resource'||available(s,t.id)),...this.plotTargets];
   if(s.event.id!==this.lastEvent){this.lastEvent=s.event.id;const action:Record<string,string>={hoe:'hoe',water:'water',harvest:'harvest',plant:'hoe',gather:'harvest',reward:'idle_celebrate',win:'idle_celebrate'};
    if(!change&&this.active()&&action[s.event.kind]){const tgt=this.plotTargets.find(x=>x.id===s.event.target)||this.pickables.find(x=>x.id===s.event.target);this.aim=tgt?project(tgt.cell):{x:this.px+15,y:this.py+2};this.action=action[s.event.kind];this.locked=this.time.now+500;this.animTime=this.time.now;this.shake=1}}
   this.nextHover=0;
  }
  validFace(f:string){return ['east','west','south','north'].includes(f)?f:({up:'north',down:'south',left:'west',right:'east'} as Record<string,string>)[f]||'south'}
  buildItem(){const id=this.s.hotbar[this.s.selected]||'';return ITEMS[id]?.kind==='decor'?id:''}
  placement(cell:Cell,id:string):Target|null {
   const existing=this.decorTargets.find(t=>key(t.cell)===key(cell));if(existing)return existing;
   return canPlaceDecor(this.s,cell)?{id,cell,kind:'place',rotation:this.orientation}:null;
  }
  hit(x:number,y:number):Target|null {const build=this.buildItem();if(build)return this.placement(unproject(x,y),build);
   const candidates=this.targets.filter(t=>{const p=project(t.cell);if(t.obj?.resource&&!t.obj.collisionCells.length&&this.s.hotbar[this.s.selected]!==t.obj.resource.toolId)return false;if(t.kind==='plot'||t.kind==='place')return Math.abs(x-p.x)/(t.kind==='plot'?35:22)+Math.abs(y-p.y)/(t.kind==='plot'?18:12)<1;
    const w=t.w||25,h=t.h||24;return Math.abs(x-p.x)<w*.46+2&&y>p.y-h*.95&&y<p.y+4});
   return candidates.sort((a,b)=>{if((a.kind==='object'||a.kind==='remove')!==(b.kind==='object'||b.kind==='remove'))return a.kind==='object'||a.kind==='remove'?-1:1;return (b.dep||0)-(a.dep||0)})[0]||null;}
  near():Target|null {const p=this.s.player,build=this.buildItem();
   if(build){const dir=({east:{x:1,y:0},west:{x:-1,y:0},north:{x:0,y:-1},south:{x:0,y:1}} as Record<string,{x:number,y:number}>)[this.validFace(this.face)],at=project(p);
    for(const n of adjacent(p).sort((a,b)=>{const u=project(a),v=project(b);return (v.x-u.x)*dir.x+(v.y-u.y)*dir.y})){
     const q=project(n);if((q.x-at.x)*dir.x+(q.y-at.y)*dir.y<=0)continue;const t=this.placement(n,build);if(t)return t;
    }return null;
   }
   return this.targets.filter(t=>distance(p,t.cell)<=1||!!t.approach&&key(p)===key(t.approach)).sort((a,b)=>distance(a.cell,p)-distance(b.cell,p)||(a.kind==='object'?-1:1))[0]||null}
  perform(t:Target){if(t.kind==='place'&&this.buildItem()!==t.id){this.flashMessage('Установка отменена: выбран другой предмет.');return}const a:Action=t.kind==='place'?{type:'place',...t.cell,rotation:t.rotation??0}:t.kind==='remove'?{type:'removeDecor',...t.cell}:{type:'interact',id:t.id};game.dispatch(a)}
  act(t:Target){this.queue=[];this.goalMark=null;this.perform(t)}
  flashMessage(text:string){if(!this.active())return;hint.textContent=text;hint.style.display='block';hint.style.left='50%';hint.style.top='71%';this.busyUntil=this.time.now+1250}
  click(p:Phaser.Input.Pointer){if(!this.active())return;if(p.button===2){this.turnDecor();return}if(p.button!==0)return;this.pointerOn=p.wasTouch?false:true;this.busyUntil=0;this.keys.clear();this.freePosition=false;const pt=this.cameras.main.getWorldPoint(p.x,p.y);const t=this.hit(pt.x,pt.y);
   if(this.buildItem()&&!t){this.queue=[];this.pending=null;this.goalMark=null;this.flashMessage('Здесь нельзя поставить декор. Выбери свободную землю.');return}
   const to=t?.cell||unproject(pt.x,pt.y);const can=walkable(this.map,this.s),goals=t?[...(t.approach?[t.approach]:[]),...adjacent(t.cell),...(t.kind==='plot'?[t.cell]:[])]:[to];
   let path=t&&distance(this.s.player,t.cell)<=1&&!(t.kind==='place'&&distance(this.s.player,t.cell)===0)?[]:route(this.s.player,goals,can);
   if(path===null){this.queue=[];this.pending=null;this.goalMark=null;this.flashMessage('Туда не пройти');return}this.queue=path;this.pending=t;this.goalMark=to;this.goalStamp=this.time.now;
   if(!path.length&&!this.moving){this.pending=null;if(t)this.act(t)}
  }
  step(n:Cell,f?:string){if(!walkable(this.map,this.s)(n))return false;
   const d=project(n);const facing=f||((d.x>this.px)?'east':d.x<this.px?'west':d.y<this.py?'north':'south');
   this.face=facing;this.moving=true;const res=game.dispatch({type:'move',c:n.c,r:n.r,facing});if(!res.ok){this.moving=false;return false}return true}
  keyboardMotion(delta:number){
   const dx=Number(this.keys.has('ArrowRight')||this.keys.has('KeyD'))-Number(this.keys.has('ArrowLeft')||this.keys.has('KeyA')),dy=Number(this.keys.has('ArrowDown')||this.keys.has('KeyS'))-Number(this.keys.has('ArrowUp')||this.keys.has('KeyW'));if(!dx&&!dy){this.moving=false;return}
   const face=dy&&!dx?(dy>0?'south':'north'):dx>0?'east':'west',len=Math.hypot(dx,dy),speed=Math.min(40,delta)*.15/len,mx=dx*speed,my=dy*speed*.79;
   const can=walkable(this.map,this.s);this.face=face;
   const attempt=(x:number,y:number)=>{
    const dest=unproject(x,y),cur=this.s.player;if(!can(dest))return false;
    const steps:Cell[]=[];if(distance(cur,dest)>1){const side={c:dest.c,r:cur.r},other={c:cur.c,r:dest.r};if(!can(side)||!can(other))return false;steps.push(side)}
    if(distance(cur,dest))steps.push(dest);this.moving=true;
    for(const n of steps)if(!game.dispatch({type:'move',c:n.c,r:n.r,facing:face}).ok)return false;
    this.px=x;this.py=y;this.freePosition=true;return true};
   this.moving=attempt(this.px+mx,this.py+my)||(mx!==0&&my!==0&&(attempt(this.px+mx,this.py)||attempt(this.px,this.py+my)));
  }
  camera(snap=false){if(!this.hero)return;const cam=this.cameras.main;
   // Opening framing keeps cottage/clearings balanced rather than centring the hero under the HUD.
   const offX=Math.min(67,cam.width*.105),offY=-Math.min(12,cam.height*.035);
   let wantX=clamp(this.px+offX-cam.width/2,0,Math.max(0,WIDTH-cam.width)),wantY=clamp(this.py+offY-cam.height/2,0,Math.max(0,HEIGHT-cam.height));
   if(!snap){const deadX=cam.width*.16,deadY=cam.height*.12;wantX=clamp(cam.scrollX,wantX-deadX,wantX+deadX);wantY=clamp(cam.scrollY,wantY-deadY,wantY+deadY)}
   cam.setScroll(Math.round(wantX),Math.round(wantY));root.dataset.camera=cam.scrollX+','+cam.scrollY}
  update(now:number,delta:number){if(!this.hero)return;const active=this.active();if(active&&this.keys.size&&now>=this.locked){this.keyboardMotion(delta)}
   else if(active){const target=project(this.s.player),d=Math.hypot(target.x-this.px,target.y-this.py);
    if(this.freePosition){this.moving=false}
    else if(d>.1){const f=Math.min(1,Math.min(delta,66)*.165/d);this.px+=(target.x-this.px)*f;this.py+=(target.y-this.py)*f;this.moving=f<1}else{this.moving=false;this.px=target.x;this.py=target.y}
    if(!this.moving&&now>=this.locked){if(this.queue.length){let n=this.queue.shift()!;if(!this.step(n)){this.queue=[];this.pending=null}}else if(this.pending){const t=this.pending;this.pending=null;this.act(t)}}
   }else this.moving=false;
   let frame:string;if(this.locked>now)frame='action_'+this.action+'_'+Math.min(3,Math.floor((now-this.animTime)/125));else if(this.moving)frame='walk_'+this.validFace(this.face)+'_'+(Math.floor(now/81)%6);else frame='idle_'+this.validFace(this.face);
   if(root.dataset.heroFrame!==frame)root.dataset.heroFrame=frame;this.hero.setFrame(frame).setFlipX(this.locked>now&&this.aim.x<this.px).setPosition(Math.round(this.px),Math.round(this.py)).setDepth(this.py+.5);this.shadow.setPosition(Math.round(this.px+1),Math.round(this.py)).setDepth(this.py-.1);
   this.camera();const motion=!this.s.settings.reducedMotion;
   for(const im of this.amb){const dx=Math.abs(im.x-this.px);im.setAlpha(dx<im.width*.36&&this.py<im.y-5&&this.py>im.y-im.height*.72?.54:1)}
   for(const o of this.map.objects)if(o.kind==='building'||o.kind==='decor'||o.kind==='portal'){const im=this.props.get(o.id)!;im.setAlpha(Math.abs(im.x-this.px)<im.width*.35&&this.py<im.y-3&&this.py>im.y-im.height*.7?.56:1)}
   if(now>this.nextHover){const p=this.input.activePointer;const at=this.cameras.main.getWorldPoint(p.x,p.y);this.hover=active&&this.pointerOn?this.hit(at.x,at.y):null;this.nearest=active?this.near():null;this.nextHover=now+75;this.game.canvas.style.cursor=this.hover?'pointer':'default'}
   this.marker.clear();this.ghost.setVisible(false);const building=this.buildItem();let t=building&&this.pointerOn?this.hover:(this.hover||this.nearest);
   if(active&&building&&this.pointerOn&&!t){const mp=this.input.activePointer,at=this.cameras.main.getWorldPoint(mp.x,mp.y),cell=unproject(at.x,at.y);
    if(cell.c>=0&&cell.r>=0&&cell.c<this.map.grid.cols&&cell.r<this.map.grid.rows){const q=project(cell);this.marker.lineStyle(1,0xe68c79,.9).strokePoints([{x:q.x-23,y:q.y},{x:q.x,y:q.y-11},{x:q.x+23,y:q.y},{x:q.x,y:q.y+11}],true);}
   }
   if(t?.kind==='place'&&active){const a=project(t.cell);this.ghost.setPosition(a.x,a.y).setDepth(a.y+.1).setFrame(DECOR[t.id]||t.id).setFlipX(t.rotation===1).setVisible(true)}
   if(this.ghost.visible){const rot=this.ghost.flipX?'1':'0';if(root.dataset.ghostRotation!==rot)root.dataset.ghostRotation=rot}else if(root.dataset.ghostRotation)delete root.dataset.ghostRotation;
   if(t&&active){const a=project(t.cell),m=this.marker;const col=t.kind==='place'?0xe5ffac:0xf9db87;m.lineStyle(1,col,.9);m.strokePoints([{x:a.x-16,y:a.y},{x:a.x,y:a.y-8},{x:a.x+16,y:a.y},{x:a.x,y:a.y+8}],true);
    if(now>this.busyUntil){let text=((t===this.nearest||building&&!this.pointerOn)?'E · ':'')+title(t,this.s);if(hint.textContent!==text)hint.textContent=text;const cam=this.cameras.main;hint.style.left=clamp((a.x-cam.scrollX)/cam.width*100,16,84)+'%';hint.style.top=clamp((a.y-cam.scrollY-(t.kind==='object'?Math.min(46,t.h||25):12)-5)/cam.height*100,15,85)+'%';hint.style.display='block'}root.dataset.hover=t.id;
   }else if(now>this.busyUntil||!active){hint.style.display='none';delete root.dataset.hover}
   this.fx.clear();if(this.goalMark&&active){const p=project(this.goalMark);if(this.queue.length||now-this.goalStamp<450)this.fx.lineStyle(1,0xffe6a1,.7).strokeEllipse(p.x,p.y,12,5);else this.goalMark=null}
   if(motion){for(const q of this.ripples){const v=(now*.00035+q.phase)%1;if(v>.68)continue;const l=1+Math.round(4*Math.sin(v/.68*Math.PI));this.fx.fillStyle(0xd0ece1,.44*Math.sin(v/.68*Math.PI)).fillRect(Math.round(q.x-l/2),Math.round(q.y),l,1)}for(const p of this.points){if(this.location==='garden'&&p.x>655&&p.x<755&&p.y<400){let t=(now*.00016+p.phase)%1;this.fx.fillStyle(0xf6c1d0,.75).fillRect(p.x+Math.sin(t*5+p.phase)*8,p.y+t*25,2,1)}else if(this.location==='grove'){let a=(Math.sin(now*.001+p.phase*4)+1)*.27;if(a>.3)this.fx.fillStyle(0xe5e5a5,a).fillRect(p.x,p.y+Math.sin(now*.0008+p.phase)*4,2,2)}}}
   if(this.locked>now&&motion){let progress=1-(this.locked-now)/500;this.fx.fillStyle(this.action==='water'?0xc9f0e2:0xf6da85,.88);for(let i=0;i<5;i++){const launch=this.px+(this.aim.x<this.px?-8:8),x=launch+(this.aim.x-launch)*progress+(i-2)*2*progress,y=this.py-12+(this.aim.y-this.py+10)*progress-7*Math.sin(progress*Math.PI)+i%3;this.fx.fillRect(x|0,y|0,2,2)}}
   if(active&&!this.s.chest&&this.location==='garden'){const im=this.props.get('starter_chest')!;const y=im.y-im.height-3+(motion?Math.round(Math.sin(now*.004)*2):0);this.fx.fillStyle(0x5d5034,.85).fillTriangle(im.x-4,y-5,im.x+4,y-5,im.x,y+1);this.fx.fillStyle(0xffde81,1).fillTriangle(im.x-3,y-5,im.x+3,y-5,im.x,y)}
  }
 }
 const dims=size();const engine=new Phaser.Game({type:Phaser.CANVAS,parent:root,width:dims.w,height:dims.h,pixelArt:true,antialias:false,roundPixels:true,backgroundColor:'#657747',transparent:false,render:{antialias:false,roundPixels:true,pixelArt:true},scale:{mode:Phaser.Scale.NONE},audio:{noAudio:true},scene:Field,banner:false,fps:{target:60}});
 const resize=()=>{const d=size();engine.scale.resize(d.w,d.h);const canvas=engine.canvas;if(!canvas)return;canvas.style.width='100%';canvas.style.height='100%';canvas.style.position='absolute';canvas.style.inset='0';canvas.style.imageRendering='pixelated';canvas.style.touchAction='none';engine.scale.updateBounds();engine.scale.displayScale.set(d.w/engine.scale.canvasBounds.width,d.h/engine.scale.canvasBounds.height);ready?.camera(true)};
 const observer=new ResizeObserver(resize);observer.observe(root);engine.events.once('ready',resize);requestAnimationFrame(resize);
 return ()=>{ready=undefined;observer.disconnect();unsub();rotate.remove();hint.remove();status.remove();engine.destroy(true)};
}
