# Independent reader for the exported packages: checks positions, structure and script syntax.
import zipfile, struct, math, glob, re, sys
foot=[(0,0),(20,0),(20,8),(8,8),(8,14),(0,14)]
c,s=math.cos(math.radians(30)),math.sin(math.radians(30))
want={(320000+c*(x-10)-s*(y-7), 5815000+s*(x-10)+c*(y-7), 50+z) for x,y in foot for z in (0,6)}
def worst(pts): return max(min(math.dist(p,w) for w in want) for p in pts), max(min(math.dist(p,w) for p in pts) for w in want)
bad=0
for z in sorted(glob.glob('tests/out/block*.zip')):
    f=zipfile.ZipFile(z); assert f.testzip() is None
    g=lambda end: f.read([n for n in f.namelist() if n.endswith(end)][0])
    shp,shx,dbf=g('.shp'),g('.shx'),g('.dbf')
    assert struct.unpack('>i',shp[:4])[0]==9994 and struct.unpack('>i',shp[24:28])[0]*2==len(shp) and struct.unpack('<i',shp[32:36])[0]==31
    o,pts,recs=100,[],0
    while o<len(shp):
        n=struct.unpack('>i',shp[o+4:o+8])[0]*2; r=shp[o+8:o+8+n]
        assert struct.unpack('>i',shx[100+8*recs:104+8*recs])[0]*2==o
        parts,np_=struct.unpack('<2i',r[36:44]); xy=44+8*parts; zr=xy+16*np_
        assert np_==parts*3 and len(r)==zr+16+8*np_
        for i in range(np_):
            x,y=struct.unpack_from('<2d',r,xy+16*i); h=struct.unpack_from('<d',r,zr+16+8*i)[0]; pts.append((x,y,h))
        o+=8+n; recs+=1
    assert struct.unpack('<I',dbf[4:8])[0]==recs
    dae=g('.dae').decode()
    import xml.dom.minidom as md; doc=md.parseString(dae)
    dp=[]
    for fa in doc.getElementsByTagName('float_array'):
        if fa.getAttribute('id').endswith('pa'):
            v=[float(x) for x in fa.firstChild.data.split()]; dp+=list(zip(v[0::3],v[1::3],v[2::3]))
    compile(g('add_details.py'),'add_details.py','exec')
    guide=g('.txt').decode()
    ox,oy=map(float,re.search(r'XY Offset\s+X ([\d.]+)\s+Y ([\d.]+)',guide).groups()); oz=float(re.search(r'Elevation Offset\s+([\d.-]+)',guide).group(1))
    assert max(abs(c) for q in dp for c in q) < 1000, 'dae coordinates are not local'
    single=lambda v: struct.unpack('f',struct.pack('f',v))[0]   # what Pro does to them
    dp=[(single(x)+ox,single(y)+oy,single(h)+oz) for x,y,h in dp]
    a,b=worst(pts),worst(dp)
    ok=max(a+b)<0.002; bad+=not ok
    print(z.split('/')[-1], 'OK' if ok else 'FAIL', 'shp %.4f/%.4f dae %.4f/%.4f m'%(a+b), 'records',recs, [n for n in f.namelist() if 'textures' in n], re.findall(r'PROJCS\["([^"]+)',g('.prj').decode()))
sys.exit(1 if bad else 0)
