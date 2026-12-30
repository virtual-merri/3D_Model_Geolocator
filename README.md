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
| `*.dae` and `textures/` | The building, with colours and textures. Coordinates are metres from the anchor. |
| `import_guide.txt` | The XY and elevation offsets, and the import and publishing steps. |
| `*_position_check.shp` (+ shx, dbf, prj, cpg) | Optional. Already georeferenced, draws grey (a shapefile holds no materials). |

In ArcGIS Pro: run **Import 3D Objects** on the `.dae` into a new 3D object layer in the same MGA zone,
with the XY and elevation offsets shown after export. Then **Create 3D Object Scene Layer Content**
and add the `.slpk` to ArcGIS Online.

## Status

Tried in ArcGIS Pro with build 1: the multipatch shapefile showed no colours, and a `.dae` holding full
MGA coordinates imported with distorted geometry (Pro rounded it to single precision). Build 2 writes
local coordinates instead. **The build 2 import steps have not yet been confirmed in ArcGIS Pro.**

Automated tests use small synthetic blocks in headless Chrome: exported coordinates match an independent
calculation within 2 mm, including after rounding the `.dae` to single precision.

## Limits

- One building per package. Scale is fixed at 1.
- Coordinate systems: GDA2020 / GDA94 MGA zones 54 and 55.
- Heights are what you type; no geoid conversion.
- The `.dae` is not georeferenced by itself; the offsets must be entered on import.
- FBX 7.x (2011 or newer). Curves, NURBS, animation and skinning are ignored.
- Only the diffuse colour or texture of each material is used. TGA and TIFF textures are exported but not previewed.
- 3DS has no reliable unit, so metres are assumed.

## Development

`node build.mjs` rebuilds (needs `esbuild`, `react`, `react-dom`). `node release.mjs [version]` archives the
current app, raises the build number, sets the date and rebuilds.
Tests: `python3 tests/make_samples.py && node tests/e2e.mjs && python3 tests/check.py && node tests/flow.mjs`
