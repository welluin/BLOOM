import './style.css';
import {HOTBAR_SIZE,type Action,type GameAPI,type GameState,type Panel} from '../game/contracts';
import {bindBagDrag} from './bag-drag';
import {MAPS, nextXP} from '../game/data';
import {asset} from './art';
import {bodyFor, goal, hotbar, initialView, panels, timeText} from './views';

const elIcon=(id:string,cls='')=>`<span aria-hidden="true" class="${cls}" data-icon style="background-image:url('./${asset(id)}')"></span>`;
const nav=(p:string,id:string,name:string,k:string,small=false)=>`<button class="icon-button${small?' compact':''}" data-action="open" data-panel="${p}" title="${name} (${k})" aria-label="${name} (${k})">${elIcon(id)}${p==='quests'?'<b hidden class="notice" data-ready></b>':''}<small>${name}</small></button>`;
const frame=`<div class="frame"><div class="live-hud">
<header class="hud"><button class="profile hud-plaque" data-action="open" data-panel="profile" aria-label="Профиль и таланты">${elIcon('profile_medallion','medal')}<span class="level">Ур. <b data-level></b></span><span class="xp"><i data-xpf></i><b data-xp></b></span></button>
<button class="current-quest hud-plaque" data-action="open" data-panel="quests" title="Открыть задания (J)"><strong data-goal></strong><span class="quest-line">${elIcon('profile_medallion','quest-flower')}<span class="quest-bar"><i data-goalf></i></span><span class="star" aria-hidden="true">✦</span><strong class="quest-ratio" data-ratio></strong></span></button>
<button class="currency hud-plaque" data-action="open" data-panel="shop" title="Цветочная лавка (B)">${elIcon('coin')}<strong data-coins></strong></button></header>
<nav class="side left-side" aria-label="Дневник садовницы">${nav('quests','quest_icon','Задания','J')}${nav('collection','collection_icon','Коллекция','C')}${nav('map','map_icon','Карта','M')}</nav>
<nav class="side right-side" aria-label="Действия садовницы">${nav('shop','shop_icon','Магазин','B')}${nav('tools','watering_can','Инструменты','T')}${nav('craft','wildflower_bouquet','Ремесло','K',true)}</nav>
<div class="location-tag" data-loc></div><button hidden class="order-clock" data-action="open" data-panel="order" title="Действующий заказ">Заказ · <b data-clock></b></button>
<div class="guide-line" data-guide></div><footer class="bottom"><button class="arrow" data-action="hotPrev" title="Предыдущий слот" aria-label="Предыдущий слот">‹</button><div class="hotbar" aria-label="Быстрые слоты"></div><button class="arrow" data-action="hotNext" title="Следующий слот" aria-label="Следующий слот">›</button><button class="bag" data-action="open" data-panel="inventory">Инвентарь <kbd>I</kbd></button></footer>
<div class="energy"><span>Энергия</span><div><i data-enf></i></div><b data-energy></b></div><div class="game-controls"><button data-action="open" data-panel="help" aria-label="Как играть">?</button><button data-action="menu">Меню <kbd>Esc</kbd></button></div></div>
<div class="modal-layer" hidden><section tabindex="-1" class="panel" role="dialog" aria-modal="true" aria-labelledby="bloom-modal-title">
${[['floral_corner_upper_left','tl'],['floral_corner_lower_right','br'],['floral_corner_upper_left','tr'],['floral_corner_lower_right','bl']].map(([id,c])=>elIcon(id,'corner '+c)).join('')}<header class="panel-title"><span id="bloom-modal-title"></span></header>
<button class="close" data-action="close" aria-label="Закрыть окно" title="Закрыть (Esc)">${elIcon('close_button')}</button><div class="panel-body"></div></section></div><div class="toast" role="status" aria-live="polite"></div></div>`;
const keys:Record<string, NonNullable<Panel>>={KeyI:'inventory',KeyJ:'quests',KeyC:'collection',KeyM:'map',KeyB:'shop',KeyK:'craft',KeyT:'tools',KeyO:'order',KeyP:'profile',F1:'help'};
/**
 * All domain operations run through GameAPI. UI state carries only pages, selected
 * rows, transaction quantities, keyboard focus and the two destructive confirmations.
 */
export function mountUI(root:HTMLElement,game:GameAPI):()=>void{
 const previousClass=root.classList.contains('bloom-ui');
 root.classList.add('bloom-ui');root.innerHTML=frame;
 const find=<T extends HTMLElement=HTMLElement>(sel:string)=>root.querySelector<T>(sel)!;
 const stage=find('.frame'),hud=find('.live-hud'),layer=find('.modal-layer'),panel=find('.panel'),body=find('.panel-body'),title=find('#bloom-modal-title'),closeBtn=find<HTMLButtonElement>('.close'),toastEl=find('.toast'),bar=find('.hotbar'), ready=find('[data-ready]'),clockBtn=find('.order-clock');
 const elems=Object.fromEntries(['level','xp','xpf','goal','goalf','ratio','coins','energy','enf','loc','guide'].map(k=>[k,find('[data-'+k+']')]));
 let v=initialView(),last:Panel|undefined,contentKey='',barKey='',toastId=-1,toastTimer=0, opener:HTMLElement|null=null, parentPanel:Panel=null,pendingFocus=false;
 const size=()=>{const rect=root.getBoundingClientRect();const scale=Math.min(rect.width/1280,rect.height/720);stage.style.setProperty('--ui-scale',String(Math.max(.12,scale)));};
 const res=new ResizeObserver(size);res.observe(root);size();
 const announce=(text:string,ok=true)=>{if(!text)return;toastEl.textContent=text;toastEl.className='toast show'+(ok?'':' bad');window.clearTimeout(toastTimer);toastTimer=window.setTimeout(()=>toastEl.classList.remove('show'),ok?3100:4300);};
 function send(a:Action){const before=game.getState().toast.id;const r=game.dispatch(a);if(!r.ok&&r.message&&game.getState().toast.id===before)announce(r.message,false);return r;}
 function updateBody(s:GameState,force=false){
  if(!s.panel)return;
  // Never replace a live field simply because time passed, the heroine moved or a plot grew.
  // Counters from rewards and transactions DO update an open view immediately.
  const key=JSON.stringify([s.panel,v,s.started,s.hasSave,s.saveProblem,s.chest,s.player.level,s.player.xp,s.player.coins,s.player.location,s.skillPoints,s.skills,s.claimed,s.stats,s.collected,s.cleared,s.unlocked,s.decor,s.inventory,s.hotbar,s.order.status,s.order.item,s.order.qty,s.order.coins,s.order.xp,s.won,s.result,s.settings]);
  if(!force&&key===contentKey)return;contentKey=key;
  const scroll=Array.from(body.querySelectorAll<HTMLElement>('.list,.detail')).map(el=>el.scrollTop),outerTop=body.scrollTop;
  const active=document.activeElement as HTMLElement|null,focusKey=active&&body.contains(active)?[active.dataset.action,active.dataset.id,active.dataset.index,active.dataset.setting,active.hasAttribute('data-hot-target')]:null;
  body.innerHTML=bodyFor(s.panel,s,v);
  if(!pendingFocus){body.scrollTop=outerTop;Array.from(body.querySelectorAll<HTMLElement>('.list,.detail')).forEach((el,i)=>el.scrollTop=scroll[i]||0);
   if(focusKey){Array.from(body.querySelectorAll<HTMLElement>('button:not(:disabled),input,select')).find(e=>e.dataset.action===focusKey[0]&&e.dataset.id===focusKey[1]&&e.dataset.index===focusKey[2]&&e.dataset.setting===focusKey[3]&&e.hasAttribute('data-hot-target')===focusKey[4])?.focus({preventScroll:true});}
  }else{body.scrollTop=0;panel.focus({preventScroll:true});pendingFocus=false;}
 }
 function render(s:GameState){
  const g=goal(s), p=s.player;
  const text=(k:string,val:string|number)=>{const a=String(val);if(elems[k].textContent!==a)elems[k].textContent=a;};
  text('level',p.level);text('xp',p.xp+' / '+nextXP(p.level));elems.xpf.style.width=(100*p.xp/nextXP(p.level))+'%';text('goal',g.title);text('ratio',g.n+' / '+g.total);elems.goalf.style.width=Math.max(0,Math.min(100,100*g.n/g.total))+'%';text('coins',p.coins);text('loc',MAPS[p.location].title);text('guide',g.guide);text('energy',p.energy+' / 100');elems.enf.style.width=p.energy+'%';ready.textContent=String(g.ready);ready.hidden=!g.ready;
  stage.classList.toggle('reduced',s.settings.reducedMotion);
  const bk=JSON.stringify([s.hotbar,s.selected,s.inventory]);if(bk!==barKey){barKey=bk;bar.innerHTML=hotbar(s);}
  const panelChanged=s.panel!==last;
  if(panelChanged){
   if(last==null&&s.panel&&document.activeElement?.closest('.bloom-ui'))opener=document.activeElement as HTMLElement;
   bagDrag.cancel();
   if(s.panel){v.confirm=null;v.moveFrom=null;v.qty=1;pendingFocus=true;}
   if(last==='menu'||last==='pause')parentPanel=last;
   if(s.panel==='menu'||s.panel==='pause'||s.panel===null)parentPanel=null;
   last=s.panel;contentKey='';
  }
  hud.hidden=!s.started; // inert prevents Tab or clicks reaching HUD behind a modal.
  hud.inert=!!s.panel;
  layer.hidden=s.panel===null;
  if(s.panel){title.textContent=s.panel==='result'?(s.result==='win'?'Сад расцвёл!':'Заказ не выполнен'):panels[s.panel];panel.dataset.view=s.panel;panel.classList.toggle('narrow',['settings','menu','pause','result','order'].includes(s.panel));closeBtn.hidden=(s.panel==='menu'&&!s.started)||s.panel==='result'&&s.result==='win';updateBody(s);}
  else if(panelChanged){if(opener?.isConnected)opener.focus({preventScroll:true});opener=null;}
  clockBtn.hidden=s.order.status!=='active';if(!clockBtn.hidden)root.querySelectorAll<HTMLElement>('[data-clock]').forEach(x=>{const t=timeText(s);if(x.textContent!==t)x.textContent=t;});
  if(s.toast.id!==toastId){toastId=s.toast.id;if(s.toast.text)announce(s.toast.text,s.toast.ok);}
 }
 const redraw=()=>{contentKey='';render(game.getState());};
 const focusSlot=(i:number)=>body.querySelector<HTMLElement>('[data-action=inv][data-index="'+i+'"]')?.focus({preventScroll:true});
 function moveItem(from:number,to:number){v.moveFrom=null;v.confirm=null;v.invIndex=to;send({type:'moveSlot',index:from,qty:to});redraw();focusSlot(to);}
 const bagDrag=bindBagDrag(panel,stage,i=>{const s=game.getState();return s.panel==='inventory'?(s.inventory[i]?.id??null):null;}, moveItem);
 function close(){const s=game.getState();if(bagDrag.isDragging()){bagDrag.cancel();return;}if(v.confirm){v.confirm=null;redraw();return;}if(v.moveFrom!==null){v.moveFrom=null;redraw();return;}
  if(s.panel==='result'&&s.result==='win'){send({type:'freeplay'});return;}
  if(s.panel==='menu'&&!s.started)return;
  if(parentPanel && s.panel!==parentPanel){const to=parentPanel;parentPanel=null;if(to==='menu')send({type:'close'});else send({type:'open',panel:'pause'});return;}
  send({type:'close'});
 }
 function activate(b:HTMLButtonElement){
 const a=b.dataset.action||'',id=b.dataset.id||'',i=Number(b.dataset.index||0),s=game.getState();
 switch(a){
 case 'open':send({type:'open',panel:b.dataset.panel as Panel});return;
 case 'menu':send({type:'open',panel:'pause'});return;
 case 'toTitle':send({type:'menu'});return;
 case 'close':close();return;
 case 'resume':case 'continue':case 'save':case 'freeplay':send({type:a});return;
 case 'new':if(s.hasSave||s.started||s.saveProblem){v.confirm='new';redraw();}else send({type:'newGame'});return;
 case 'confirmedNew':v=initialView();send({type:'newGame',confirm:true});return;
 case 'cancelConfirm':v.confirm=null;redraw();return;
 case 'hot':case 'hotPrev':case 'hotNext':send({type:'select',index:a==='hot'?i:(s.selected+(a==='hotNext'?1:HOTBAR_SIZE-1))%HOTBAR_SIZE});return;
 case 'inv':if(v.moveFrom!==null&&v.moveFrom!==i){moveItem(v.moveFrom,i);return;}v.invIndex=i;v.moveFrom=null;v.confirm=null;redraw();focusSlot(i);return;
 case 'tool':{const slot=s.inventory.findIndex(x=>x?.id===id);if(slot<0)return;if(slot<HOTBAR_SIZE){if(send({type:'select',index:slot}).ok)send({type:'close'});}else{v.invIndex=slot;send({type:'open',panel:'inventory'});focusSlot(slot);}return;}
 case 'discard':v.confirm='discard';redraw();return;
 case 'discardYes':v.confirm=null;send({type:'discard',index:v.invIndex,qty:1,confirm:true});redraw();return;
 case 'quest':v.quest=id;redraw();return;
 case 'claim':case 'skill':send({type:a,id});return;
 case 'mapTab':v.mapTab=id==='local'?'local':'regions';v.poi='';redraw();return;
 case 'mapPoi':v.poi=id;redraw();return;
 case 'colPage':v.collectionPage=i;redraw();return;
 case 'shopTab':v.tab=id==='sell'?'sell':'buy';v.shop='';v.qty=1;redraw();return;
 case 'shopItem':v.shop=id;v.qty=1;redraw();return;
 case 'recipe':v.recipe=id;v.qty=1;redraw();return;
 case 'qtyUp':case 'qtyDown':v.qty=Math.max(1,Math.min(99,v.qty+(a==='qtyUp'?1:-1)));redraw();return;
 case 'buy':case 'sell':case 'craft':send({type:a,id,qty:v.qty});return;
 case 'startOrder':case 'retryOrder':case 'deliver':send({type:{startOrder:'orderStart',retryOrder:'orderRetry',deliver:'orderDeliver'}[a]});return;
 }
 }
 function click(e:MouseEvent){const el=e.target as HTMLElement;if(!el.closest('.bloom-ui'))return;if(bagDrag.suppressClick()){e.stopPropagation();e.preventDefault();return;}const b=el.closest<HTMLButtonElement>('button[data-action]');if(!b||b.disabled)return;e.stopPropagation();activate(b);}
 function change(e:Event){const t=e.target as HTMLInputElement;if(t.dataset.setting){const val=t.type==='checkbox'?t.checked:Number(t.value);send({type:'settings',key:t.dataset.setting,value:val});}}
 function input(e:Event){const t=e.target as HTMLInputElement;if(t.type==='range'&&t.dataset.setting){const output=root.querySelector('output[data-volume="'+t.dataset.setting+'"]');if(output)output.textContent=t.value+'%';}}
 function keyboard(e:KeyboardEvent){const s=game.getState();
 if(e.key==='Tab'&&s.panel){const f=Array.from(panel.querySelectorAll<HTMLElement>('button:not(:disabled):not([hidden]),input,select')).filter(el=>el.tabIndex>=0&&el.getClientRects().length);
 if(!f.length)return;const pos=f.indexOf(document.activeElement as HTMLElement);if((e.shiftKey&&pos<=0)||(!e.shiftKey&&(pos===f.length-1||pos<0))){e.preventDefault();f[e.shiftKey?f.length-1:0].focus();}return;}
 if(e.ctrlKey||e.altKey||e.metaKey||e.repeat)return;
 if(e.code==='Escape'){e.preventDefault();e.stopPropagation();if(s.panel)close();else if(s.started)send({type:'open',panel:'pause'});return;}
 if((e.target as HTMLElement)?.matches('input,select,textarea,[contenteditable=true]'))return;
 if(s.panel==='inventory'&&(e.target as HTMLElement)?.closest('[data-action=inv]')){
  const cell=Number((e.target as HTMLElement).closest<HTMLElement>('[data-action=inv]')!.dataset.index);
  const delta=({ArrowUp:-10,ArrowDown:10,ArrowLeft:-1,ArrowRight:1} as Record<string,number>)[e.code];
  if(delta){e.preventDefault();e.stopPropagation();v.invIndex=Math.min(59,Math.max(0,cell+delta));v.confirm=null;redraw();focusSlot(v.invIndex);return;}
  if(e.code==='Space'){e.preventDefault();e.stopPropagation();if(v.moveFrom!==null){if(v.moveFrom!==cell)moveItem(v.moveFrom,cell);else{v.moveFrom=null;redraw();}}else if(s.inventory[cell]){v.moveFrom=cell;v.invIndex=cell;v.confirm=null;redraw();focusSlot(cell);}return;}
 }
 if(!s.started||s.panel)return;
 if(keys[e.code]){e.preventDefault();e.stopPropagation();send({type:'open',panel:keys[e.code]});return;}
 if(/^(Digit|Numpad)[0-9]$/.test(e.code)){e.preventDefault();e.stopPropagation();send({type:'select',index:(Number(e.code.slice(-1))+HOTBAR_SIZE-1)%HOTBAR_SIZE});}
 }
 root.addEventListener('click',click);root.addEventListener('change',change);root.addEventListener('input',input);document.addEventListener('keydown',keyboard,true);const unsub=game.subscribe(render);render(game.getState());
 return ()=>{bagDrag.destroy();unsub();res.disconnect();window.clearTimeout(toastTimer);document.removeEventListener('keydown',keyboard,true);root.removeEventListener('click',click);root.removeEventListener('change',change);root.removeEventListener('input',input);root.replaceChildren();if(!previousClass)root.classList.remove('bloom-ui');};
}
