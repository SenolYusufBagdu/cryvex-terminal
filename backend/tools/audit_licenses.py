import json, os, sys, re, importlib.metadata as md
import pathlib
root=str(pathlib.Path(__file__).resolve().parents[2])
def npm_prod(pdir, deps):
    seen={}; stack=list(deps)
    nm=os.path.join(pdir,'node_modules')
    while stack:
        n=stack.pop()
        if n in seen: continue
        p=os.path.join(nm,n,'package.json')
        if not os.path.exists(p): continue
        d=json.load(open(p)); lic=d.get('license') or d.get('licenses'); 
        if isinstance(lic,dict): lic=lic.get('type')
        if isinstance(lic,list): lic=' OR '.join(x.get('type','?') for x in lic)
        seen[n]=(d.get('version'),lic or 'UNKNOWN')
        stack+=list((d.get('dependencies') or {}).keys())+list((d.get('optionalDependencies') or {}).keys())
    return seen
f=json.load(open(root+'/frontend/package.json'))
fe=npm_prod(root+'/frontend', f['dependencies'])
fedev=npm_prod(root+'/frontend', f['devDependencies'])
r=json.load(open(root+'/package.json'))
el=npm_prod(root, ['electron','electron-builder'])
py={}
seen=set(); st=['fastapi','uvicorn','httpx','websockets','pydantic','python-dotenv','keyring','pytest','pytest-asyncio']
import re
while st:
    n=st.pop(); k=n.lower().replace('_','-')
    if k in seen: continue
    seen.add(k)
    try: m=md.metadata(n)
    except Exception: continue
    lic=m.get('License-Expression') or m.get('License') or ''
    cl=[c.split('::')[-1].strip() for c in m.get_all('Classifier') or [] if c.startswith('License')]
    if not lic or len(lic)>60: lic='; '.join(cl) or lic[:60] or 'UNKNOWN'
    py[m['Name']]=(m['Version'],lic)
    for q in md.requires(n) or []:
        if 'extra ==' in q: continue
        st.append(re.split(r'[ ;<>=!\[(~]',q)[0])
FLAG=re.compile(r'GPL|AGPL|LGPL|MPL|EPL|CC-BY-SA|SSPL|UNKNOWN|CC-BY-NC|Commons',re.I)
def sect(title,d):
    out=[f'\n## {title}\n','| Paket | Sürüm | Lisans |','|---|---|---|']
    for k in sorted(d): out.append(f'| {k} | {d[k][0]} | {d[k][1]} |')
    return '\n'.join(out)
allp={**{'npm/'+k:v for k,v in {**fe,**fedev,**el}.items()},**{'py/'+k:v for k,v in py.items()}}
flag={k:v for k,v in allp.items() if FLAG.search(str(v[1]))}
from collections import Counter
cnt=Counter(str(v[1]) for v in allp.values())
md_=['# Üçüncü taraf lisans denetimi','','Otomatik üretildi (`node_modules` ve Python paket üst verisinden). Proje lisansı: Apache-2.0.','',
'**Bu rapor hukuki tavsiye değildir.** Lisans bilgisi paketin kendi bildirimidir; birleşik/çift lisanslı ifadeler (ör. `MIT OR Apache-2.0`) kullanıcıya seçim hakkı verir.','',
'## Özet','',f'- Toplam paket: {len(allp)} (arayüz çalışma zamanı {len(fe)}, arayüz geliştirme {len(fedev)}, Electron/paketleme {len(el)}, Python {len(py)})',
'- Lisans dağılımı: '+', '.join(f'{k}: {v}' for k,v in cnt.most_common())]
md_.append('\n## Dikkat gerektirenler (copyleft / belirsiz)\n')
if flag:
    md_+=['| Paket | Sürüm | Lisans |','|---|---|---|']+[f'| {k} | {v[0]} | {v[1]} |' for k,v in sorted(flag.items())]
else: md_.append('Yok.')
md_.append(sect('Arayüz (çalışma zamanı, pakete girer)',fe)); md_.append(sect('Python arka uç',py)); md_.append(sect('Electron ve paketleme (geliştirme)',el)); md_.append(sect('Arayüz (yalnızca derleme zamanı)',fedev))
open(root+'/docs/THIRD_PARTY_LICENSES.md','w').write('\n'.join(md_)+'\n')
print(len(allp)); print(cnt.most_common()); print(flag)
