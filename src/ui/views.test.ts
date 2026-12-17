/** Repeatable checks for live screen bindings; run with: npx tsx --test src/ui/views.test.ts */
import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {createState} from '../game/state';
import {CROPS, ITEMS, salePrice} from '../game/data';
import type {Panel} from '../game/contracts';
import {asset} from './art';
import {bodyFor, initialView, hotbar, timeText} from './views';

test('all sixty physical bag slots appear once; ten numbered belt cells match the HUD',()=>{
 const s=createState(1),u=initialView(),view=bodyFor('inventory',s,u);
 assert.equal((hotbar(s).match(/data-action="hot"/g)||[]).length,10);
 const indices=[...view.matchAll(/data-action="inv" data-index="(\d+)"/g)].map(m=>Number(m[1]));
 assert.deepEqual(indices,Array.from({length:60},(_,i)=>i));
 assert.deepEqual([...view.matchAll(/data-belt-key="(\d)"/g)].map(m=>m[1]),'1234567890'.split(''));
 assert.doesNotMatch(view,/data-action="(?:equip|move|invPage)"/);
 assert.match(view,/0 \/ 60 ячеек/);
});
test('all flowers, seeds, items and rendered UI art resolve to original assets',()=>{
 const s=createState(1),u=initialView();for(const id of Object.keys(ITEMS))assert.ok(existsSync(asset(ITEMS[id].icon)),id);
 for(const p of ['inventory','profile','quests','collection','map','tools','settings','help','pause','menu','order','craft','shop','result'] as NonNullable<Panel>[]){
  const html=bodyFor(p,s,u);for(const m of html.matchAll(/<img[^>]*src="\.\/([^"]+)"/g))assert.ok(existsSync(m[1]),m[1]);assert.doesNotMatch(html,/undefined|NaN|Демонстрационные данные/);
 }
 assert.equal(CROPS.length,16);
});
test('herbarium locks respond to actual species, pages show eight each',()=>{
 const s=createState(1),u=initialView();s.collected=['poppy'];
 assert.equal((bodyFor('collection',s,u).match(/collection-card locked/g)||[]).length,8);
 u.collectionPage=1;const next=bodyFor('collection',s,u);
 assert.equal((next.match(/collection-card locked/g)||[]).length,7);assert.match(next,/>Мак<\/div>/);
});
test('real shop and crafting availability incl. trader rank, locked rare seeds, recipe resources',()=>{
 const s=createState(1),u=initialView();s.skills.trader=3;s.inventory[0]={id:'rose',qty:3};u.tab='sell';u.shop='rose';u.qty=2;
 assert.match(bodyFor('shop',s,u),new RegExp(salePrice(s,'rose')*2+'<\\/div>'));
 u.tab='buy';u.shop='seed_golden_orchid';u.qty=1;s.player.coins=2500;s.player.level=8;
 assert.match(bodyFor('shop',s,u),/Эти семена продаются в роще/);s.player.location='grove';assert.doesNotMatch(bodyFor('shop',s,u),/Эти семена продаются в роще/);
 u.recipe='wildflower_bouquet';assert.match(bodyFor('craft',s,u),/Не хватает ингредиентов/);
 s.inventory[1]={id:'daisy',qty:3};s.inventory[2]={id:'lavender',qty:2};assert.doesNotMatch(bodyFor('craft',s,u),/Не хватает ингредиентов/);
});
test('repeat order displays real requested flower, quantity, reward and timer rather than first bouquet',()=>{
 const s=createState(1000),u=initialView();s.order={status:'active',deadline:31500,item:'poppy',qty:2,coins:203,xp:70};
 const html=bodyFor('order',s,u);assert.match(html,/Мак: 0 \/ 2/);assert.match(html,/203/);assert.equal(timeText(s),'0:31');s.now=32500;assert.equal(timeText(s),'0:00');
});
test('local atlas uses real station ids and a player marker on all three maps',()=>{
 const s=createState(1),u=initialView();u.mapTab='local';for(const location of ['garden','meadow','grove'] as const){
  s.player.location=location;const html=bodyFor('map',s,u);assert.match(html,/player-pin/);assert.match(html,/Цветочная лавка/);assert.match(html,/Почтовый ящик/);assert.ok(existsSync('assets/world/'+location+'.png'));
 }
});

test('HUD quantities reflect individual stacks on the belt, never total bag counts or stale aliases',()=>{
 const s=createState(1),seed=CROPS[0].seed;
 s.inventory[2]={id:seed,qty:3};s.inventory[9]={id:seed,qty:1};s.inventory[28]={id:seed,qty:12};
 const html=hotbar(s);assert.match(html,/class="quantity">3<\/b>/);assert.match(html,/class="quantity">1<\/b>/);
 assert.doesNotMatch(html,/class="quantity">(?:12|16)<\/b>/);assert.match(html,/aria-label="0: Семена/);
 s.inventory[2]=null;s.inventory[9]=null;
 assert.doesNotMatch(hotbar(s),/item-img|class="quantity"/);assert.match(hotbar(s),/aria-label="0: Пусто"/);
});
test('decoration instructions point to empty ground, not predetermined spots',()=>{
 const s=createState(1),u=initialView();
 u.recipe='fence';
 for(const panel of ['help','craft'] as const)assert.match(bodyFor(panel,s,u),/свободной клетке земли/);
 assert.match(bodyFor('tools',s,u),/перетащи предмет в верхний ряд/);
});

test('1.3 journal separates mined quantity and level; profile uses the same stone progress as the fountain',()=>{
 const s=createState(1),u=initialView();u.quest='meadow';s.player.level=9;s.stats.stoneMined=4;
 const q=bodyFor('quests',s,u),p=bodyFor('profile',s,u);
 assert.match(q,/Добыто камней: 4 \/ 6/);assert.match(q,/Уровень: 9 \(нужен 3\)/);
 assert.match(p,/Камни: 4\/9/);assert.doesNotMatch(q+p,/завал/i);
 s.stats.stoneMined=15;
 assert.match(bodyFor('quests',s,u),/Забрать награду/);assert.match(bodyFor('profile',s,u),/✓ Камни: 9\/9/);
});
