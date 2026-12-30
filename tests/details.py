# Runs the exported add_details.py against a stand-in arcpy (ArcGIS itself is not available here).
import sys, types, zipfile
src = zipfile.ZipFile('tests/out/flow.zip').read('add_details.py').decode()
def run(selected):
    log = {'added': [], 'written': []}
    class Layer:
        isFeatureLayer, name = True, 'buildings'
        def getSelectionSet(self): return selected
    class Cursor:
        def __init__(self, *a): pass
        def __enter__(self): return self
        def __exit__(self, *a): pass
        def __iter__(self): return iter([[None] * 4])
        def updateRow(self, r): log['written'].append(r)
    a = types.ModuleType('arcpy')
    a.mp = types.SimpleNamespace(ArcGISProject=lambda _: types.SimpleNamespace(activeMap=types.SimpleNamespace(listLayers=lambda: [Layer()])))
    a.Describe = lambda l: types.SimpleNamespace(shapeType='MultiPatch')
    a.ListFields = lambda l: [types.SimpleNamespace(name='NAME')]
    a.management = types.SimpleNamespace(AddField=lambda l, n, *x, **k: log['added'].append(n))
    a.da = types.SimpleNamespace(UpdateCursor=Cursor)
    sys.modules['arcpy'] = a
    exec(compile(src, 'add_details.py', 'exec'), {})
    return log
one = run({1})
assert one['added'] == ['ADDRESS', 'APP_NO', 'STATUS'] and len(one['written']) == 1
assert one['written'][0][1] == '1 "Test" St, O\'Brien \\ Rd – Brunswick', one['written']
for bad in (None, {1, 2}):
    assert run(bad) == {'added': [], 'written': []}
print('ok   add_details.py logic')
