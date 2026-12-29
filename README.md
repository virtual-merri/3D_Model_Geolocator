# 3D Model Geolocator

Position FBX, 3DS and COLLADA (.dae) building models on a map and export them for ArcGIS Pro and ArcGIS Online.
Current release: see the splash page or `version.json`. Earlier releases are kept in `Archive/`.

Download `model-geolocator.html` and open it in a current desktop Chrome or Edge. Nothing to install.
Model files stay on your computer; the internet is used only for map imagery and property boundaries.

## Workflow

1. **Load model + textures**: select the model and its image files together (or drop them on the window).
2. Check the size shown under the 3D view. If it is wrong, change **Model fixes > Units**.
3. Place it: drag it on the map and rotate with the round handle, or use **Add a corner pair**
   (click a corner on the model, then the same corner on the map) and **Snap model to these points**.
   Map clicks snap to property boundary corners.
4. Enter the **ground level** in AHD from your terrain or survey.
5. Fill in the building details and **Export ArcGIS package**.

## The package

| File | Use |
|---|---|
| `*_multipatch.shp` (+ shx, dbf, prj, cpg) | Add straight to a scene. Already georeferenced. Colours by attribute, no textures. |
| `*.dae` and `textures/` | Textured model in GDA2020 MGA coordinates. |
| `import_to_arcgis.py` | Imports the .dae into a file geodatabase, checks the position, builds the `.slpk`. |
| `import_guide.txt` | Steps, coordinates and settings. |

Then in ArcGIS Online: Content > New item > Your device > the `.slpk` > create a hosted 3D layer.

## Status

**Not yet tested in ArcGIS Pro**, so no compatibility is claimed. The script has only been syntax-checked.

Tested in headless Chrome with a small synthetic L-shaped block (3DS; DAE in millimetres with a moved node;
binary FBX 7400 and 7500; ASCII FBX; a 3ds Max style FBX): exported coordinates match an independent
calculation within 2 mm. Dragging, rotating, corner matching, placement save/open and re-loading the
exported DAE pass. **Not tested:** real architects' models, large models, live imagery and boundaries
(blocked in the build environment).

## Limits

- One building per package. Scale is fixed at 1.
- Coordinate systems: GDA2020 / GDA94 MGA zones 54 and 55.
- Heights are what you type; no geoid conversion.
- FBX 7.x (2011 or newer). Curves, NURBS, animation and skinning are ignored.
- Only the diffuse colour or texture of each material is used. TGA and TIFF textures are exported but not previewed.
- 3DS has no reliable unit, so metres are assumed.

## Development

`node build.mjs` rebuilds (needs `esbuild`, `react`, `react-dom`). `node release.mjs [version]` archives the
current app, raises the build number, sets the date and rebuilds.
Tests: `python3 tests/make_samples.py && node tests/e2e.mjs && python3 tests/check.py && node tests/flow.mjs`
