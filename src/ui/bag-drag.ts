/** Document-level pointer drag using only physical indices; dropping outside the bag is a no-op. */
export function bindBagDrag(panel:HTMLElement, frame:HTMLElement,
  identity:(index:number)=>string|null, move:(from:number,to:number)=>void){
 let drag:{pointer:number;from:number;id:string;x:number;y:number;active:boolean}|null=null;
 let ghost:HTMLImageElement|null=null, dropOver:HTMLElement|null=null, suppressUntil=0;
 const cell=(el:Element|null)=>el?.closest<HTMLElement>('[data-action="inv"]')??null;
 function cancel(){
  drag=null;
  panel.querySelector('.drag-from')?.classList.remove('drag-from');dropOver?.classList.remove('drop-over');dropOver=null;
  ghost?.remove();ghost=null;
 }
 function down(e:PointerEvent){
  if(e.button!==0||!e.isPrimary||drag||!(e.target instanceof Element))return;
  const slot=cell(e.target);if(!slot||!panel.contains(slot))return;
  const from=Number(slot.dataset.index),id=identity(from);if(id===null)return;
  suppressUntil=0;drag={pointer:e.pointerId,from,id,x:e.clientX,y:e.clientY,active:false};
 }
 function hover(e:PointerEvent){
  if(!drag||drag.pointer!==e.pointerId)return;
  if(e.buttons===0){cancel();return;}
  if(!drag.active&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<5)return;
  if(!drag.active){
   const src=panel.querySelector<HTMLElement>('[data-action="inv"][data-index="'+drag.from+'"]');
   const img=src?.querySelector<HTMLImageElement>('img');
   if(!src||!img||identity(drag.from)!==drag.id){cancel();return;}
   drag.active=true;src.classList.add('drag-from');
   ghost=img.cloneNode() as HTMLImageElement;ghost.className='bag-drag-ghost';ghost.setAttribute('aria-hidden','true');frame.append(ghost);
  }
  e.preventDefault();
  const b=frame.getBoundingClientRect();
  if(ghost){ghost.style.left=(e.clientX-b.left)*frame.offsetWidth/b.width+'px';ghost.style.top=(e.clientY-b.top)*frame.offsetHeight/b.height+'px';}
  const hit=cell(document.elementFromPoint(e.clientX,e.clientY));const next=hit&&panel.contains(hit)?hit:null;
  if(next!==dropOver){dropOver?.classList.remove('drop-over');dropOver=next;dropOver?.classList.add('drop-over');}
 }
 function up(e:PointerEvent){
  if(!drag||drag.pointer!==e.pointerId)return;
  const d=drag,hit=cell(document.elementFromPoint(e.clientX,e.clientY));
  cancel();if(!d.active)return;
  e.preventDefault();suppressUntil=performance.now()+220;
  if(hit&&panel.contains(hit)&&d.id===identity(d.from)){
   const to=Number(hit.dataset.index);if(to!==d.from)move(d.from,to);
  }
 }
 function cancelled(e:PointerEvent){if(drag?.pointer===e.pointerId)cancel();}
 function visibility(){if(document.hidden)cancel();}
 panel.addEventListener('pointerdown',down);
 document.addEventListener('pointermove',hover);document.addEventListener('pointerup',up);
 document.addEventListener('pointercancel',cancelled);
 window.addEventListener('blur',cancel);document.addEventListener('visibilitychange',visibility);
 return {cancel,isDragging:()=>!!drag?.active,suppressClick:()=>performance.now()<suppressUntil,destroy:()=>{
  cancel();panel.removeEventListener('pointerdown',down);document.removeEventListener('pointermove',hover);document.removeEventListener('pointerup',up);
  document.removeEventListener('pointercancel',cancelled);
  window.removeEventListener('blur',cancel);document.removeEventListener('visibilitychange',visibility);
 }};
}
