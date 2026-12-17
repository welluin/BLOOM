import assert from 'node:assert/strict';

/** Called after obtaining the starter kit. Uses actual pointer/keyboard events only. */
export async function testBagDrag({rpc,js,press,save,isPanel,waitFor,sleep}) {
 const before=(await save()).inventory;
 assert.equal(before[0]?.id,'hoe');assert.equal(before[9],null);assert.equal(before[59],null);
 const pos=i=>js(`(()=>{const e=document.querySelector('[data-action=inv][data-index="${i}"]');const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`);
 async function drag(from,to){
  const [a,b]=await pos(from),[c,d]=await pos(to);
  await rpc('Input.dispatchMouseEvent',{type:'mouseMoved',x:a,y:b});
  await rpc('Input.dispatchMouseEvent',{type:'mousePressed',x:a,y:b,buttons:1,button:'left',clickCount:1});
  for(let n=1;n<=6;n++)await rpc('Input.dispatchMouseEvent',{type:'mouseMoved',x:a+(c-a)*n/6,y:b+(d-b)*n/6,buttons:1});
  await rpc('Input.dispatchMouseEvent',{type:'mouseReleased',x:c,y:d,buttons:0,button:'left',clickCount:1});
 }
 await press('i','KeyI');await isPanel('inventory');
 assert.equal(await js("document.querySelectorAll('.inventory-grid [data-action=inv]').length"),60);
 await drag(0,59);await waitFor(async()=>(await save()).inventory[59]?.id==='hoe','drag to last backpack slot');
 assert.equal((await save()).inventory[0],null);
 await drag(59,9);await waitFor(async()=>(await save()).inventory[9]?.id==='hoe','drag into belt key zero');
 await drag(9,1);await waitFor(async()=>(await save()).inventory[9]?.id==='watering_can','swap two occupied cells');
 await press('Escape','Escape');await isPanel(null);await press('0','Digit0');
 assert.equal(await js("document.querySelector('.hotbar .selected').dataset.index"),'9');
 assert.match(await js("document.querySelector('.hotbar .selected').title"),/0: Лейка/);
 await rpc('Page.reload',{ignoreCache:true});await waitFor(()=>js("document.querySelector('#world')?.dataset.worldReady==='true'"),'world after drag/reload');
 await isPanel('menu');
 await js("document.querySelector('[data-action=continue]').click()");await isPanel(null);
 const restored=(await save()).inventory;
 assert.equal(restored[1]?.id,'hoe');assert.equal(restored[9]?.id,'watering_can');
 await press('i','KeyI');await isPanel('inventory');
 await drag(1,9);await waitFor(async()=>(await save()).inventory[9]?.id==='hoe','swap back');
 await drag(9,0);await waitFor(async()=>(await save()).inventory[0]?.id==='hoe','restore original belt');
 assert.deepEqual((await save()).inventory,before);
 await press('Escape','Escape');await isPanel(null);await press('1','Digit1');await sleep(100);
 console.log('PASS real drag/drop between first, tenth and sixtieth slots, swap, key 0 and save/reload; no item or quantity lost.');
}
