"""Clean the Wine Enthusiast review files and build the dashboard's data files.

Usage: python scripts/prep.py [RAW_DIR] [OUT_DIR]
  RAW_DIR  folder holding winemag-data-130k-v2.csv and winemag-data_first150k.csv (default: raw)
  OUT_DIR  where to write core.json, terms.json and desc00..14.json (default: dashboard/data)
"""
import pandas as pd, numpy as np, re, json, base64, collections, os, sys
RAW=sys.argv[1] if len(sys.argv)>1 else 'raw'
OUT=sys.argv[2] if len(sys.argv)>2 else 'dashboard/data'
os.makedirs(OUT,exist_ok=True)
a=pd.read_csv(os.path.join(RAW,'winemag-data-130k-v2.csv'),index_col=0)
b=pd.read_csv(os.path.join(RAW,'winemag-data_first150k.csv'),index_col=0)
stats={'raw130':len(a),'raw150':len(b)}
for df in (a,b):
    for c in df.columns:
        if c!='points' and c!='price':
            df[c]=df[c].str.replace('\xa0',' ').str.strip().str.replace(r'\s+',' ',regex=True).replace('',np.nan)
a=a.drop_duplicates(); stats['dups130']=stats['raw130']-len(a)
stats['missingPrice130']=int(a.price.isna().sum())
# backfill price from 150k where same description
bp=b.dropna(subset=['price']).drop_duplicates('description').set_index('description').price
m=a.price.isna() & a.description.isin(bp.index)
a['pflag']=0
a.loc[a.price.isna(),'pflag']=1  # missing
a.loc[m,'price']=a.loc[m,'description'].map(bp); a.loc[m,'pflag']=2  # backfilled
stats['priceBackfilled']=int(m.sum())
b=b.drop_duplicates()
bx=b[~b.description.isin(set(a.description))].drop_duplicates('description').copy()
stats['extra150']=len(bx)
bx['title']=np.nan;bx['taster_name']=np.nan;bx['taster_twitter_handle']=np.nan
bx['pflag']=np.where(bx.price.isna(),1,0)
a['src']=0;bx['src']=1
d=pd.concat([a,bx[a.columns]],ignore_index=True)
d=d[d.country.notna()|True]
def vint(t):
    if not isinstance(t,str): return 0
    for y in re.findall(r'(?<!\d)((?:19|20)\d\d)(?!\d)',t):
        y=int(y)
        if 1900<=y<=2017: return y
    return 0
d['vintage']=d.title.map(vint)
stats['noVintage']=int(((d.vintage==0)&(d.src==0)).sum())
stats['rows']=len(d)
cols=['country','province','region_1','region_2','winery','designation','variety','taster_name']
dicts={};enc={}
for c in cols:
    vc=d[c].value_counts()
    names=sorted(vc.index.tolist(),key=lambda s:s.lower())
    dicts[c]=['']+names
    mp={n:i+1 for i,n in enumerate(names)}
    enc[c]=d[c].map(mp).fillna(0).astype(int).values
    print(c,len(names))
def b64(arr):return base64.b64encode(arr.tobytes()).decode()
core={'n':len(d),'stats':stats,'dicts':{'country':dicts['country'],'province':dicts['province'],'region':dicts['region_1'],'region2':dicts['region_2'],'winery':dicts['winery'],'designation':dicts['designation'],'variety':dicts['variety'],'taster':dicts['taster_name']},
 'twitter':{t:h for t,h in d.dropna(subset=['taster_name','taster_twitter_handle']).groupby('taster_name').taster_twitter_handle.first().items()},
 'cols':{
  'country':b64(enc['country'].astype('<u1')),'province':b64(enc['province'].astype('<u2')),'region':b64(enc['region_1'].astype('<u2')),
  'region2':b64(enc['region_2'].astype('<u1')),'winery':b64(enc['winery'].astype('<u2')),'designation':b64(enc['designation'].astype('<u4')),
  'variety':b64(enc['variety'].astype('<u2')),'taster':b64(enc['taster_name'].astype('<u1')),'points':b64(d.points.astype('<u1').values),
  'price':b64(d.price.fillna(0).round().clip(0,65535).astype('<u2').values),'vintage':b64(np.where(d.vintage>0,d.vintage-1899,0).astype('<u1')),
  'pflag':b64(d.pflag.astype('<u1').values),'src':b64(d.src.astype('<u1').values)}}
assert len(dicts['winery'])<65536 and len(dicts['province'])<65536
json.dump(core,open(f'{OUT}/core.json','w'),separators=(',',':'),ensure_ascii=False)
# terms
stop=set("""a an the and or but of to in on with for at by from as is it its it's this that these those be are was were has have had not no so very more most than too just also into over up out off all some any can will would could should one two well yet still now there here which who what when while where how much many few lot bit little through about after before both each other such only own same then they them their there's while—""".split())
generic=set("""wine wines flavors flavor palate finish aromas aroma notes note nose drink drinks shows offers offer gives give made make makes years year now through texture character fruit fruits hint hints touch touches along alongside like feel feels mouth glass bottling bottle vintage blend style variety""".split())
tok=re.compile(r"[a-z][a-z\-]+")
docs=[set(t for t in tok.findall(s.lower()) if len(t)>2 and t not in stop and t not in generic) for s in d.description.values]
df_=collections.Counter(); [df_.update(s) for s in docs]
vocab=[w for w,c in df_.most_common(400)][:255]
vi={w:i for i,w in enumerate(vocab)}
cnt=np.zeros(len(d),dtype='<u1');ids=[]
for k,s in enumerate(docs):
    t=sorted(vi[w] for w in s if w in vi); cnt[k]=len(t); ids.extend(t)
flav=set("""cherry blackberry plum raspberry strawberry cassis currant apple pear peach apricot citrus lemon lime grapefruit orange pineapple tropical melon fig raisin berry berries blueberry cranberry pomegranate mango honeydew nectarine quince prune dried cherries plums vanilla toast toasty smoke smoky cedar tobacco leather chocolate coffee mocha espresso caramel butter buttery honey spice spicy pepper peppery cinnamon clove licorice anise herb herbal herbs sage thyme mint eucalyptus floral flower rose violet lavender jasmine blossom earth earthy mineral minerality slate flint stone wet chalk oak oaky toffee nut nutty almond hazelnut brioche yeast cream creamy cola tea olive bacon meat meaty game gamy tar graphite pencil lead dust dusty mushroom forest grass grassy green bell jam jammy candied baked cassis sweet""".split())
terms={'vocab':vocab,'flavor':[1 if w in flav else 0 for w in vocab],'cnt':b64(cnt),'ids':b64(np.array(ids,dtype='<u1'))}
json.dump(terms,open(f'{OUT}/terms.json','w'),separators=(',',':'))
# description chunks
CH=12000
tw=d.taster_twitter_handle
for i in range(0,len(d),CH):
    s=d.iloc[i:i+CH]
    json.dump({'desc':s.description.tolist(),'title':[t if isinstance(t,str) else None for t in s.title]},open(f'{OUT}/desc{i//CH:02d}.json','w'),separators=(',',':'),ensure_ascii=False)
print(stats); print(len(ids))
