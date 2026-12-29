import struct, zlib, os, base64
os.makedirs('tests/out', exist_ok=True)
foot = [(0,0),(20,0),(20,8),(8,8),(8,14),(0,14)]     # anticlockwise L, metres, Z up
H, n = 6, 6
V = [(x,y,0) for x,y in foot] + [(x,y,H) for x,y in foot]
polys = [list(range(5,-1,-1)), list(range(6,12))] + [[i,(i+1)%n,(i+1)%n+n,i+n] for i in range(n)]
matof = [1,1] + [0]*n                                  # walls 0, roof/floor 1
png = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAm0lEQVR4Xu3ZsQmAMBgF4UQcwSEygkWGdRgLh3AEC0dwhleEM3BfHX4MZyBobUcvias/yfKyn1u0Pp2/RNN/yA3QLECzAM0CNAvQLECzAK2+d4ueYfT9Pp3vK0SzAM0CNAvQLECzAM0CtOkLrOn9O/1+P3r+9AXcAM0CNAvQLECzAM0CNAvQ/D9A8wzQLECzAM0CNAvQLECzAO0DuoEYfNt2FlcAAAAASUVORK5CYII=')
open('tests/out/brick.png','wb').write(png)
def tris():
    for pi,p in enumerate(polys):
        if pi < 2:  # the two L faces, hand split
            base = 0 if pi==0 else 6
            for t in [(0,1,2),(0,2,3),(0,3,4),(0,4,5)]:
                t=[k+base for k in t]; yield (t[::-1] if pi==0 else t), matof[pi]
        else:
            yield [p[0],p[1],p[2]], matof[pi]; yield [p[0],p[2],p[3]], matof[pi]

# ---- 3DS (Z up, metres)
def ch(i, body): return struct.pack('<HI', i, len(body)+6) + body
def cs(s): return s.encode()+b'\0'
def mat(name, rgb, tex=None):
    b = ch(0xA000, cs(name)) + ch(0xA020, ch(0x0011, bytes(rgb)))
    if tex: b += ch(0xA200, ch(0xA300, cs(tex)))
    return ch(0xAFFF, b)
T = list(tris())
faces = struct.pack('<H', len(T)) + b''.join(struct.pack('<4H', *t, 0) for t,_ in T)
for mi,name in enumerate(['wall','roof']):
    f=[i for i,(_,m) in enumerate(T) if m==mi]
    faces += ch(0x4130, cs(name)+struct.pack('<H',len(f))+struct.pack('<%dH'%len(f),*f))
mesh = ch(0x4110, struct.pack('<H',len(V))+b''.join(struct.pack('<3f',*v) for v in V)) + ch(0x4140, struct.pack('<H',len(V))+b''.join(struct.pack('<2f',v[0]/4+v[1]/4,v[2]/3) for v in V)) + ch(0x4120, faces)
editor = mat('wall',(200,80,60),'brick.png') + mat('roof',(60,60,70)) + ch(0x4000, cs('block')+ch(0x4100, mesh))
open('tests/out/block.3ds','wb').write(ch(0x4D4D, ch(0x3D3D, editor)))

# ---- DAE (Z up, millimetres, placed by a node translation)
pos = ' '.join('%g %g %g'%((x-5)*1000, y*1000, z*1000) for x,y,z in V)
def plist(mi):
    s=[p for p,m in zip(polys,matof) if m==mi]
    return '<polylist material="m%d" count="%d"><input semantic="VERTEX" source="#v" offset="0"/><vcount>%s</vcount><p>%s</p></polylist>'%(mi,len(s),' '.join(str(len(p)) for p in s),' '.join(str(k) for p in s for k in p))
def fx(i,c): return '<effect id="fx%d"><profile_COMMON><technique sid="c"><lambert><diffuse><color>%s 1</color></diffuse></lambert></technique></profile_COMMON></effect>'%(i,c)
dae = ('<?xml version="1.0"?><COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1"><asset><unit name="millimeter" meter="0.001"/><up_axis>Z_UP</up_axis></asset>'
 '<library_effects>'+fx(0,'0.8 0.3 0.2')+fx(1,'0.2 0.2 0.3')+'</library_effects><library_materials><material id="mat0" name="wall"><instance_effect url="#fx0"/></material><material id="mat1" name="roof"><instance_effect url="#fx1"/></material></library_materials>'
 '<library_geometries><geometry id="g"><mesh><source id="p"><float_array id="pa" count="36">'+pos+'</float_array><technique_common><accessor source="#pa" count="12" stride="3"/></technique_common></source><vertices id="v"><input semantic="POSITION" source="#p"/></vertices>'+plist(0)+plist(1)+'</mesh></geometry></library_geometries>'
 '<library_visual_scenes><visual_scene id="s"><node><translate>5000 0 0</translate><instance_geometry url="#g"><bind_material><technique_common><instance_material symbol="m0" target="#mat0"/><instance_material symbol="m1" target="#mat1"/></technique_common></bind_material></instance_geometry></node></visual_scene></library_visual_scenes><scene><instance_visual_scene url="#s"/></scene></COLLADA>')
open('tests/out/block.dae','w').write(dae)

# ---- FBX (Y up, centimetres; binary 7400 and 7500 with compressed arrays, and ASCII)
fv = [c for x,y,z in V for c in (x*100, z*100, -y*100)]
idx = [k if j < len(p)-1 else -k-1 for p in polys for j,k in enumerate(p)]
def build(wide):
    def prop(v):
        if isinstance(v,str): b=v.encode(); return b'S'+struct.pack('<I',len(b))+b
        if isinstance(v,bytes): return b'R'+struct.pack('<I',len(v))+v
        if isinstance(v,list):
            t='d' if isinstance(v[0],float) else 'i'; raw=struct.pack('<%d%s'%(len(v),t),*v); z=zlib.compress(raw)
            return t.encode()+struct.pack('<III',len(v),1,len(z))+z
        if isinstance(v,float): return b'D'+struct.pack('<d',v)
        return b'L'+struct.pack('<q',v)
    def node(at, name, props=(), kids=()):
        head = 25 if wide else 13
        pb=b''.join(prop(p) for p in props); off=at+head+len(name)+len(pb); kb=b''
        for k in kids: x=k(off); kb+=x; off+=len(x)
        if kids: kb+=b'\0'*head; off+=head
        h=struct.pack('<QQQ' if wide else '<III', off, len(props), len(pb))
        return h+bytes([len(name)])+name.encode()+pb+kb
    N=lambda name,props=(),kids=(): (lambda at: node(at,name,props,kids))
    P=lambda n,*v: N('P',[n,'t','','A',*v])
    top=[N('GlobalSettings',[],[N('Properties70',[],[P('UpAxis',1),P('UpAxisSign',1),P('FrontAxis',2),P('FrontAxisSign',1),P('CoordAxis',0),P('CoordAxisSign',1),P('UnitScaleFactor',1.0)])]),
      N('Objects',[],[
        N('Geometry',[10,'Geometry::g','Mesh'],[N('Vertices',[[float(a) for a in fv]]),N('PolygonVertexIndex',[idx]),
          N('LayerElementMaterial',[0],[N('MappingInformationType',['ByPolygon']),N('Materials',[matof])])]),
        N('Model',[20,'block\0\x01Model','Mesh'],[N('Properties70',[],[P('Lcl Translation',0.0,0.0,0.0)])]),
        N('Material',[30,'wall\0\x01Material',''],[N('Properties70',[],[P('DiffuseColor',0.8,0.3,0.2)])]),
        N('Material',[31,'roof\0\x01Material',''],[N('Properties70',[],[P('DiffuseColor',0.2,0.2,0.3)])]),
        N('Video',[40,'v\0\x01Video','Clip'],[N('RelativeFilename',['tex\\brick.png']),N('Content',[png])]),
        N('Texture',[41,'t\0\x01Texture',''],[N('RelativeFilename',['tex\\brick.png'])]) ]),
      N('Connections',[],[N('C',['OO',a,b]) for a,b in [(10,20),(30,20),(31,20),(20,0),(40,41)]]+[N('C',['OP',41,30,'DiffuseColor'])])]
    out=b'Kaydara FBX Binary  \0\x1a\0'+struct.pack('<I',7500 if wide else 7400)
    for t in top: out+=t(len(out))
    return out+b'\0'*(25 if wide else 13)
open('tests/out/block7400.fbx','wb').write(build(False))
open('tests/out/block7500.fbx','wb').write(build(True))
a = lambda v: '*%d {\n a: %s\n }'%(len(v), ','.join('%g'%x for x in v))
open('tests/out/blockascii.fbx','w').write('''; FBX 7.4.0 project file
FBXHeaderExtension:  {
  FBXVersion: 7400
}
GlobalSettings:  {
 Properties70:  {
  P: "UpAxis", "int", "Integer", "",1
  P: "FrontAxis", "int", "Integer", "",2
  P: "CoordAxis", "int", "Integer", "",0
  P: "UnitScaleFactor", "double", "Number", "",1
 }
}
Objects:  {
 Geometry: 10, "Geometry::g", "Mesh" {
  Vertices: %s
  PolygonVertexIndex: %s
  LayerElementMaterial: 0 {
   MappingInformationType: "ByPolygon"
   Materials: %s
  }
 }
 Model: 20, "Model::block", "Mesh" {
 }
 Material: 30, "Material::wall", "" {
  Properties70:  {
   P: "DiffuseColor", "Color", "", "A",0.8,0.3,0.2
  }
 }
 Material: 31, "Material::roof", "" {
  Properties70:  {
   P: "DiffuseColor", "Color", "", "A",0.2,0.2,0.3
  }
 }
}
Connections:  {
 C: "OO",10,20
 C: "OO",30,20
 C: "OO",31,20
 C: "OO",20,0
}
'''%(a(fv),a(idx),a(matof)))

# 3ds Max style: Z-up vertices in metres, object carries PreRotation -90 X and scale 100, under a moved parent
s = open('tests/out/blockascii.fbx').read()
s = s.replace(a(fv), a([c for x,y,z in V for c in (x-3, y, z)]))
s = s.replace(' Model: 20, "Model::block", "Mesh" {\n }', ''' Model: 20, "Model::block", "Mesh" {
  Properties70:  {
   P: "RotationActive", "bool", "", "",1
   P: "PreRotation", "Vector3D", "Vector", "",-90,0,0
   P: "Lcl Scaling", "Lcl Scaling", "", "A",100,100,100
  }
 }
 Model: 21, "Model::parent", "Null" {
  Properties70:  {
   P: "Lcl Translation", "Lcl Translation", "", "A",300,0,0
  }
 }''').replace('C: "OO",20,0', 'C: "OO",20,21\n C: "OO",21,0')
open('tests/out/blockmax.fbx','w').write(s)
