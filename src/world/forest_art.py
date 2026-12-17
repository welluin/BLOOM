"""Outer landscape painter. All scenery lies beyond the saved gameplay lattice.

One cached floor texture per room keeps the distant, layered forest inexpensive;
nearby trees are still depth-sorted actors. Native atlas art supplies every tree.
"""
import math, random
from functools import lru_cache
import numpy as np
from PIL import Image,ImageDraw,ImageFilter

# Small water features just outside opposite banks of the diamond, not in play.
WATERS={
 'garden': [(1126,547,109,38,.22), (1022,563,49,21,-.19), (229,696,61,24,-.12)],
 'meadow': [(251,557,98,33,.28), (191,539,92,25,.30), (115,513,81,18,.17), (41,501,92,15,-.02), (1031,171,58,18,-.21)],
 'grove': [(965,206,102,39,-.26), (1041,188,75,27,-.18), (1106,167,61,16,-.22), (219,638,62,20,.20)],
}

def paint(im, biome, atlas, frames, seed):
 rng=random.Random(seed+9100); R=np.random.default_rng(seed+347); im=im.convert('RGB');w,h=im.size
 Y,X=np.mgrid[:h,:w]; col=((X-600)/24+(Y-180)/12)/2;row=((Y-180)/12-(X-600)/24)/2
 # Bounds of the walkable board. Do not paint the inside, including farm plots,
 # portals and all original collision footprints. The transitional strip is at
 # the roots of the playable border, not cut through the middle of any tree.
 edge=np.maximum.reduce([-0.5-col,col-21.5,-0.5-row,row-19.5]);ext=edge>0.15
 def mist(nx,ny):
  rnd=R.integers(0,255,(ny,nx),dtype='uint8');return np.array(Image.fromarray(rnd).resize((w,h),Image.Resampling.BICUBIC))/255-.5
 drift=mist(9,8); rough=mist(110,72); close=edge.clip(0,5)/5
 land=np.array(im).astype(float); shade=np.array({'garden':[24,25,11],'meadow':[21,20,7],'grove':[19,22,10]}[biome]);
 land-=close[:,:,None]*shade;land+=close[:,:,None]*(26*drift+13*rough)[:,:,None]*np.array([.78,1,.52]);
 ground=Image.fromarray(np.uint8(land.clip(0,255))); base=ground.convert('RGBA');d=ImageDraw.Draw(base)
 # Paint natural shorelines from overlapping sloping ellipses with rippled edges.
 score=np.zeros((h,w),dtype=np.float32)-9
 for x,y,rx,ry,angle in WATERS[biome]:
  u=(X-x)/rx;v=((Y-y)-(X-x)*angle)/ry;score=np.maximum(score,1-u*u-v*v)
 score+=drift*.36+mist(33,28)*.14; score=np.where(edge>1.65,score,-8);water=score>.10
 rock=(103,109,72) if biome!='grove' else (83,98,77)
 a=np.array(ground); bank=(score>-.08)&(score<=.1);a[bank]=(np.array(rock)+np.floor(rough[bank,None]*24)).clip(0,255).astype('uint8');depth=np.clip(score,0,1)
 tint={'garden':(108,158,138),'meadow':(112,164,151),'grove':(85,148,138)}[biome]
 for k in range(3):
  tone=tint[k]-depth*[49,48,17][k]+rough*13+drift*8;a[:,:,k][water]=tone[water].clip(0,255).astype('uint8')
 base=Image.fromarray(a).convert('RGBA');d=ImageDraw.Draw(base)
 for i in range(6000):
  x=rng.randrange(w);y=rng.randrange(h)
  if water[y,x]:
   color=rng.choice(['#83b1a2','#659990','#7daaa3','#a3c6b7']); d.line((x,y,x+rng.choice([2,4,7]),y),fill=color)
   if score[y,x]<.6 and i%7==0:
    d.ellipse((x-2,y-1,x+2,y+1),fill='#829956');d.point((x-1,y-1),fill='#bace7c')
  elif bank[y,x] and i%2==0:d.line((x,y,x+1,y-rng.choice([2,3,5])),fill='#71884a')
 @lru_cache(None)
 def art(name,flip):
  f=frames[name]['frame'];x,y,ww,hh=(f[n] for n in ('x','y','w','h'));img=atlas.crop((x,y,x+ww,y+hh));
  return img.transpose(Image.Transpose.FLIP_LEFT_RIGHT) if flip else img
 def eg(x,y):
  c=((x-600)/24+(y-180)/12)/2; r=((y-180)/12-(x-600)/24)/2
  return max(-.5-c,c-21.5,-.5-r,r-19.5)
 def val(grid,x,y):return grid[min(h-1,max(0,int(y))),min(w-1,max(0,int(x)))]
 layers=[]; shadow=Image.new('RGBA',(w,h)); sd=ImageDraw.Draw(shadow)
 # Woodland in stands rather than a wallpaper grid. Sparse copses near water,
 # denser layered boughs at distance; shift near edges to spare the playfield.
 trees={'garden':['green_tree','apple_tree','willow_tree'],'meadow':['apple_tree','green_tree','willow_tree'],'grove':['green_tree','willow_tree','sakura_tree']}[biome]
 for j,yy in enumerate(range(-12,h+105,40)):
  for i,xx in enumerate(range(-56,w+64,64)):
   x=xx+(j%2)*30+rng.randrange(-17,18);y=yy+rng.randrange(-11,12);e=eg(x,y)
   if e<3.0 or val(score,x,y)>-.14:continue
   if rng.random()<(.11+(.22 if val(drift,x,y)>.18 else 0)):continue
   broad=math.sin(x/131+y/93)+.45*math.cos(x/64-y/96);nearwater=val(score,x,y)>-.95
   typ=trees[2 if nearwater and biome!='grove' else 0 if broad>.42 else 1];
   if biome=='grove' and not nearwater and .52<broad<.7:typ='sakura_tree'
   if biome in ('meadow','garden') and typ=='apple_tree' and rng.random()<.54:typ='green_tree' if broad>0 else 'willow_tree'
   if biome=='garden' and broad<-.72:typ='apple_tree' if rng.random()<.24 else 'green_tree'
   tone='-deep' if e>5.3 and rng.random()<(.76 if biome=='grove' else .50) else '-cool' if rng.random()<.78 else ''
   img=art(typ+tone,rng.random()<.5);ww,hh=img.size
   # Let sun through the centre of each pool. Trunks may sit on the bank,
   # but their crowns must not roof over the water from the player's angle.
   if any(val(score,x+dx*ww,y-dy*hh)>.34 for dx in (-.32,0,.32) for dy in (.28,.55,.79,.93)):continue
   # Don't clip canopies in straight lines at the boundary. Runtime trees in
   # this narrow zone can fade naturally when the gardener walks behind them.
   if min(eg(x-ww*.42,y-hh*.68),eg(x+ww*.42,y-hh*.68),eg(x,y-hh*.98),e)<.6:continue
   sd.ellipse((x-ww*.39,y-8,x+ww*.37,y+5),fill=(34,55,32,55));layers.append((y,x,img))
 # Soft little stands of undergrowth between trunks. Avoid interactive resource
 # art: nothing beyond this curtain falsely promises harvest or construction.
 species={'garden':['wildflowers-sprig','round_hedge-sprig','pink_bush-sprig','flowering_bush-sprig'],'meadow':['orange_flowers-sprig','wildflowers-sprig','round_hedge-sprig','flowering_bush-sprig'],'grove':['glowing_mushrooms-sprig','round_hedge-sprig','lavender-sprig','flowering_bush-sprig']}[biome]
 for i in range(680):
  cx=rng.randrange(-12,w+18);cy=rng.randrange(0,h+25);e=eg(cx,cy)
  if e<1.85 or val(score,cx,cy)>.05:continue
  herb=species[0 if val(score,cx,cy)>-.45 else (i//7+i%3)%len(species)]
  for k in range(rng.choice([1,2,3,4])):
   x=cx+rng.randrange(-14,15);y=cy+rng.randrange(-5,6);img=art(herb,rng.random()<.5)
   if val(water,x,y) or eg(x,y)<1.70:continue
   layers.append((y,x,img))
 base=Image.alpha_composite(base,shadow)
 for y,x,img in sorted(layers,key=lambda q:q[0]):base.alpha_composite(img,(int(x-img.width/2),int(y-img.height)))
 # All inner pixels, including plots and interactive water, stay byte-identical.
 base=Image.composite(base.convert('RGB'),im,Image.fromarray(np.uint8(ext)*255));return base
