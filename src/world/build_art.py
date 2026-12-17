"""Rebuild production art in one native pixel grid, from original transparent sprites & map geometry.
No reference screenshot, interactive object, crop, resource or interface is baked into the floor.
Requires Pillow + numpy; generated portable PNGs are committed, Python not needed to play."""
from pathlib import Path
import math,json,random
import numpy as np
from PIL import Image,ImageDraw,ImageFilter,ImageEnhance
root=Path(__file__).resolve().parents[2]; dest=root/'assets/world'; dest.mkdir(parents=True,exist_ok=True)
def js(p): return json.loads((root/p).read_bytes())
ids={}
for f in ['assets/atlas_manifest.json','assets/atlas_supplement.json','assets/atlas_expansion.json']:
 m=js(f)
 for g,v in m.get('groups',{}).items():
  if g in ('items','ui','characters'):continue
  for s in v['sprites']:ids[s['id']]=s['file']
 for s in m.get('sprites',[]):ids[s['id']]=s['file']
sizes={'seed_stage':(10,8),'sprout_stage':(19,16),'cottage':(149,142),'green_tree':(118,115),'sakura_tree':(108,105),'willow_tree':(116,113),'apple_tree':(102,106),'greenhouse':(112,98),'fountain':(74,76),'wishing_well':(49,44),'rose_trellis':(45,50),'mailbox':(27,35),'birdhouse':(23,39),'round_hedge':(49,36),'tree_stump':(28,24),'red_mushrooms':(26,22),'glowing_mushrooms':(29,25),'orange_flowers':(34,26),'picnic_table':(58,38),'sundial':(33,38),'wooden_bridge':(116,81),'stone_arch':(95,94),'garden_bench':(57,42),'starter_chest':(33,29),'lantern_post':(27,47),'barrel':(24,28),'fence':(41,32),'flowering_bush':(46,37),'rock_cluster':(38,28),'weeds':(22,16),'fallen_branches':(24,15),'stone_resource':(22,16),'wildflowers':(25,23),'pink_bush':(43,32),'signpost':(26,34),'wheelbarrow':(43,36),'terracotta_planter':(40,34),'bare_soil_tile':(75,41),'watered_soil_tile':(75,41)}
# Fit to a single native grid before uploading. Keep transparent hero registration identical in all poses.
atlas=Image.new('RGBA',(1024,1024)); frames={};px=1;py=1;line=0
def frame(name,im):
 global atlas,px,py,line
 w,h=im.size
 if px+w+2>1024:px=1;py+=line+2;line=0
 if py+h>atlas.height:
  large=Image.new('RGBA',(atlas.width,atlas.height+1024));large.paste(atlas);atlas=large
 atlas.paste(im,(px,py));frames[name]={'frame':{'x':px,'y':py,'w':w,'h':h},'rotated':False,'trimmed':False,'sourceSize':{'w':w,'h':h},'spriteSourceSize':{'x':0,'y':0,'w':w,'h':h}}
 px+=w+2;line=max(line,h)
def normalize(src,size):
 im=src.copy();im.thumbnail(size,Image.Resampling.LANCZOS);alpha=im.getchannel('A').point(lambda a:255 if a>112 else 0)
 rgb=ImageEnhance.Sharpness(im.convert('RGB')).enhance(1.48).quantize(colors=95 if id in ['cottage','sakura_tree','green_tree','willow_tree','greenhouse'] else 65,method=Image.Quantize.MEDIANCUT,dither=Image.Dither.NONE).convert('RGB');im=rgb.convert('RGBA');im.putalpha(alpha);return im
for id,f in ids.items():
 if id.startswith('seed_') and id!='seed_stage' or id.endswith('_tile') and id not in sizes:continue
 sz=(80,80) if id.startswith(('walk_','action_')) else sizes.get(id,(26,27))
 src=Image.open(root/f).convert('RGBA');im=normalize(src,sz);frame(id,im)
 if id.endswith('_tree'):
  for tag,mul in [('-cool',(.85,.89,.87)),('-deep',(.69,.78,.73))]:
   bands=im.split();shade=Image.merge('RGBA',tuple(b.point(lambda x,f=f:round(x*f)) for b,f in zip(bands[:3],mul))+(bands[3],));frame(id+tag,shade)
 elif (f.startswith('assets/plants/') and not id.endswith('_stage')) or id in ('wildflowers','weeds','orange_flowers','pink_bush','round_hedge','flowering_bush','glowing_mushrooms'):
  frame(id+'-sprig',normalize(src,(round(sz[0]*.71),round(sz[1]*.71))))
# Idle portraits are drawn with both boots together. Register their feet exactly to the walk frame pivot.
for face in ('south','east','north','west'):
 id='idle_'+face
 im=Image.open(root/f'assets/characters/sprites/{face}_idle_0.png').convert('RGBA')
 pose=normalize(im.crop(im.getbbox()),(46,51 if face=='north' else 49))
 canvas=Image.new('RGBA',(80,80));canvas.paste(pose,((80-pose.width)//2,65-pose.height));frame(id,canvas)
# Native low silhouettes for static foliage adjoining food/flower beds. Keep the
# same trunk anchors and footprints as older saves, never move an object under a player.
for nid,source,sz in [('bed_oak','green_tree',(105,103)),('bed_hedge','round_hedge',(29,21)),('bed_heath','round_hedge',(11,6)),('gate_oak','green_tree',(34,33)),('gate_cherry','sakura_tree',(31,30)),('spring_willow','willow_tree',(30,29))]:
 f=frames[source]['frame'];x,y,w,h=[f[k] for k in ('x','y','w','h')];im=atlas.crop((x,y,x+w,y+h));im.thumbnail(sz,Image.Resampling.NEAREST)
 if nid=='bed_heath':
  tufts=Image.new('RGBA',(29,6));tufts.paste(im,(0,0));tufts.paste(im.transpose(Image.Transpose.FLIP_LEFT_RIGHT),(8,0));tufts.paste(im,(17,0));im=tufts
 frame(nid,im)
# Give the crafted, wooden flower arch its own open silhouette. Use the same
# rose-covered arch as the inventory icon, not the solid lattice rose_trellis.
# Append (rather than repack) so pre-existing atlas coordinates stay unchanged.
id='flower_arch'
arch=normalize(Image.open(root/'assets/items/sprites/flower_arch.png').convert('RGBA'),(68,65))
# A frontal icon is nearly mirror-symmetric. Keep its curved crown and posts,
# but set the two feet on the garden's diagonal so R visibly turns the opening.
arch_base_delta=16
arch_iso=Image.new('RGBA',(arch.width,arch.height+arch_base_delta))
for col in range(arch.width):
 dy=round(arch_base_delta*(1-col/(arch.width-1)))
 arch_iso.paste(arch.crop((col,0,col+1,arch.height)),(col,dy))
frame(id,arch_iso)
atlas=atlas.crop((0,0,1024,py+line+1));atlas.save(dest/'field-atlas.png',optimize=True)
(dest/'field-atlas.json').write_text(json.dumps({'frames':frames,'meta':{'image':'field-atlas.png','format':'RGBA8888','size':{'w':atlas.width,'h':atlas.height},'scale':'1'}}))
W,H=1200,838
def xy(v):return (600+(v['c']-v['r'])*24,180+(v['c']+v['r'])*12)
def curve(pts,closed=False):
 if len(pts)<2:return pts
 arr=[];p=pts
 if closed: p=pts+[pts[0]]
 for i in range(len(p)):
  a=np.array(p[(i-1)%len(pts)] if i or closed else p[0]);b=np.array(p[i]);c=np.array(p[(i+1)%len(pts)] if i<len(p)-1 or closed else p[-1]);s=(a+b)/2;e=(b+c)/2
  for t in np.arange(0,1,.1): arr.append(tuple((s*(1-t)**2+2*b*t*(1-t)+e*t*t).astype(int)))
 arr.append(arr[0] if closed else pts[-1]);return arr
def noise(R,x,y):
 z=R.integers(30,225,(y,x),dtype=np.uint8);return (np.array(Image.fromarray(z).resize((W,H),Image.Resampling.BICUBIC)).astype(float)-127)/128
def make(map_id,seed):
 m=js('maps/'+map_id+'.json');rng=random.Random(seed);R=np.random.default_rng(seed); grove=map_id=='grove'; meadow=map_id=='meadow'; Y,X=np.mgrid[:H,:W];C=((X-600)/24+(Y-180)/12)/2;Q=((Y-180)/12-(X-600)/24)/2
 edge=np.maximum.reduce([2.5-C,2.1-Q,C-19,Q-17.5,np.zeros_like(C)]).clip(0,5)/5
 n=noise(R,12,11)*17+noise(R,53,52)*9+noise(R,215,246)*5+R.normal(0,2,(H,W))
 base=[112,137,72] if grove else [150,159,79] if meadow else [143,153,75];a=np.stack([base[i]+n*[1,.88,.57][i]-edge*[42,31,16][i] for i in range(3)],axis=2).clip(0,255).astype('uint8');im=Image.fromarray(a);d=ImageDraw.Draw(im,'RGBA')
 for i in range(28500):
  x=rng.randrange(W);y=rng.randrange(H);lit=rng.random();k=(227,212,131,85) if lit>.84 else (213,209,111,55) if lit>.45 else (67,89,45,52)
  d.line((x,y,x+rng.choice([1,1,2,3]),y),fill=k)
  if i%7==0:d.point((x+1,y-1),fill=k)
 # Short stepped grass blades in windblown patches; the main walk line remains open.
 for i in range(3450):
  x=rng.randrange(W);y=rng.randrange(H)
  if rng.random()>.43+max(0,n[y,x])*.008:continue
  for j in range(rng.choice([2,3,4,7])):
   cx=x+rng.randint(-9,9);cy=y+rng.randint(-4,4);ht=rng.choice([2,3,3,4])
   col=(79,102,51,105) if j%3 else (106,128,63,115)
   d.line((cx-2,cy-1,cx+2,cy),fill=col);d.line((cx,cy,cx-1,cy-ht),fill=col);d.line((cx+1,cy-1,cx+2,cy-ht+1),fill=(191,192,103,135))
 def path(points,width,rocky=True):
  line=curve(points); d.line(line,fill=(132,119,69,105),width=width+3,joint='curve');d.line(line,fill=(192,168,113,178),width=width,joint='curve')
  prev=None;debt=0
  for i,q in enumerate(line):
   if not prev:prev=q;continue
   dis=math.dist(prev,q);debt+=dis
   for _ in range(round(dis*width*.17)):
    ofs=(rng.random()-.5)*width/l if (l:=max(dis,1)) else 0;x=q[0]-(q[1]-prev[1])*ofs;y=q[1]+(q[0]-prev[0])*ofs;d.point((x,y),fill=(83,82,55,60) if rng.random()<.5 else (229,206,140,130))
   if rocky and debt>rng.uniform(7,15):
    debt=0;x=q[0]+rng.uniform(-width*.18,width*.18);y=q[1]+rng.uniform(-width*.18,width*.18);s=rng.uniform(3.2,6);h=s*.46;pts=[(x-s,y),(x-.4*s,y-h),(x+s*.4,y-h),(x+s,y),(x+s*.55,y+h),(x-s*.6,y+h)]
    d.polygon([(x,y+1) for x,y in pts],fill='#6f7351');d.polygon(pts,fill=rng.choice(['#acaa85','#bcb493','#aaa784']));d.line((x-s*.37,y-h,x+s*.3,y-h),fill='#cfcaac')
   prev=q
 if map_id=='garden':
  for r in m['visualLayout']['paths']:path([xy(v) for v in r['centerline']],max(5,int(r['widthAtDesignScale']/2)),r['id']!='studio')
  path([xy({'c':c,'r':r}) for c,r in [(10,14),(10,13),(10.7,12.3)]],9,False)
  path([xy({'c':c,'r':r}) for c,r in [(16,13),(15.2,12.8),(14.6,12.8),(13.1,12.8)]],7,False)
 else:
  # A single connected mask softens tile corners where the cartwheel trails meet.
  mask=Image.new('L',(W,H));md=ImageDraw.Draw(mask)
  for r,row in enumerate(m['terrain']):
   for c,t in enumerate(row):
    if t not in 'pr':continue
    pt=xy({'c':c,'r':r});md.ellipse((pt[0]-7,pt[1]-7,pt[0]+7,pt[1]+7),fill=235)
    for dc,dr in [(1,0),(0,1)]:
     if c+dc<len(row) and r+dr<len(m['terrain']) and m['terrain'][r+dr][c+dc] in 'pr':md.line([pt,xy({'c':c+dc,'r':r+dr})],fill=235,width=15)
  mask=mask.filter(ImageFilter.GaussianBlur(2));trail=np.stack([166+n,150+.8*n,100+.6*n],axis=2).clip(0,255).astype('uint8');im.paste(Image.fromarray(trail),mask=mask)
  for i in range(5800):
   x=rng.randrange(W);y=rng.randrange(H)
   if mask.getpixel((x,y))>100:d.line((x,y,x+2,y),fill=(85,84,66,100))
 p=m['visualLayout']['pond'];lake=curve([xy(v) for v in p['outline']],True);sea=Image.new('L',(W,H));ImageDraw.Draw(sea).polygon(lake,fill=255)
 d.line(lake,fill='#778248',width=11,joint='curve');d.line(lake,fill='#9d9a69',width=7,joint='curve');d.line(lake,fill='#51695e',width=4,joint='curve')
 # Continuous shoreline, a shallow green band and deeper blue water, not tile-sized boxes.
 depth=np.array(sea.filter(ImageFilter.GaussianBlur(11))).astype(float)/255;wn=noise(R,77,145)*8+R.normal(0,1.8,(H,W))
 water=np.stack([122-78*depth+wn,180-62*depth+wn*.7,160-14*depth+wn*.6],axis=2).clip(0,255).astype('uint8');im.paste(Image.fromarray(water),mask=sea)
 x1,y1,x2,y2=sea.getbbox();wd=Image.new('RGBA',im.size);wh=ImageDraw.Draw(wd,'RGBA')
 for i in range(int((x2-x1)*(y2-y1)*.095)):
  x=rng.randrange(x1,x2);y=rng.randrange(y1,y2)
  if not sea.getpixel((x,y)):continue
  wh.line((x,y,x+rng.choice([1,2,3,5,8]),y),fill=rng.choice(['#82c4c67f','#d3e2be86','#317b9388','#62b1bb80']))
 for i in range(len(lake)//6):
  x,y=lake[(i*6)%len(lake)]
  if rng.random()<.42 or any(math.dist((x,y),xy(c))<27 for c in p.get('bridgeCells',[])):continue
  s=rng.randint(1,4);d.ellipse((x-s,y-1,x+s,y+2),fill='#606e59');d.ellipse((x-s,y-2,x+s,y+1),fill=rng.choice(['#a8a593','#b3ac92','#92977d']));d.point((x-1,y-2),fill='#d4c8a9')
 for j in range(130):
  x=rng.randrange(x1,x2);y=rng.randrange(y1,y2)
  if sea.getpixel((x,y))<255 or depth[y,x]>.94 or rng.random()>.7:continue
  if any(math.dist((x,y),xy(c))<26 for c in p.get('bridgeCells',[])):continue
  for i in range(rng.randint(2,5)):
   a=x+rng.randint(-6,6);b=y+rng.randint(-5,5)
   if not sea.getpixel((a,b)):continue
   s=rng.randint(2,5);wh.ellipse((a-s,b-2,a+s,b+2),fill='#477f6d');wh.pieslice((a-s,b-2,a+s,b+1),30,355,fill='#a7c166');wh.point((a-1,b-2),fill='#d3d58c')
   if i==0:wh.ellipse((a-2,b-3,a+2,b),fill='#e8a4c7');wh.point((a,b-2),fill='#ffde9a')
 # Three local groups anchored in the garden's visible cove (not painted outside water).
 if map_id=='garden':
  for cx,cy in [(342,491),(359,502),(337,533),(376,478)]:
   for j in range(5):
    x=cx+rng.randint(-8,8);y=cy+rng.randint(-4,4)
    if sea.getpixel((x,y))==0:continue
    a=rng.randint(3,5);wh.ellipse((x-a,y-2,x+a,y+2),fill='#347974');wh.pieslice((x-a,y-3,x+a,y+1),35,354,fill='#98b654');wh.line((x-a+1,y-2,x-1,y-2),fill='#c1ce78')
    if not j:wh.ellipse((x-2,y-4,x+2,y-1),fill='#f19db9');wh.point((x,y-3),fill='#ffe3a3')
 im=Image.alpha_composite(im.convert('RGBA'),wd).convert('RGB')
 # Pixel-safe 126 colour land, slopes, and trail palette with no dither/grain artefacts.
 # Reserve colour slots for a narrow stream and paths: a global median palette
 # would waste nearly all its entries on grass and turn the small pond flat cyan.
 samples=[im.resize((350,240)),im.crop((x1,y1,x2,y2)).resize((220,185))]
 swatch=Image.new('RGB',(480,480));swatch.paste(samples[0].resize((480,230)),(0,0));swatch.paste(samples[1].resize((480,160)),(0,230))
 swatch.paste(im.crop((420,355,810,545)).resize((480,90)),(0,390))
 palette=swatch.quantize(colors=256,method=Image.Quantize.MEDIANCUT,dither=Image.Dither.NONE)
 im=im.quantize(palette=palette,dither=Image.Dither.NONE)
 from forest_art import paint
 im=paint(im,map_id,atlas,frames,seed)
 im.save(dest/(map_id+'.png'),optimize=True)
if '--atlas-only' not in __import__('sys').argv:
 for i,nm in enumerate(['garden','meadow','grove']):make(nm,720+i*191)
print('atlas:',len(frames),'frames;',atlas.size,'; terrain:',W,H)
