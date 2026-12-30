# 3D Model Geolocator

Position FBX, 3DS and COLLADA (.dae) building models on a map and export them for ArcGIS Pro and ArcGIS Online.
Current release: see the splash page or `version.json`. Earlier releases are kept in `Archive/`.

Download `model-geolocator.html` and open it in a current desktop Chrome or Edge. Nothing to install.
Model files stay on your computer; the internet is used only for map imagery, property boundaries and terrain.

## Base data

Taken from the public web scene `c71ad5b695274ab2b74b06e705f3ea57`; only two things in it are used:

- **Property boundaries**: its Vicmap Property layer, with the scene's council filter. Refreshed from the scene each time the app opens.
- **Terrain**: its *DTM July 2023* (50 cm) elevation layer, or Esri World Terrain where the DTM has no data.

The aerial is Esri World Imagery. The basemap list also has a **Grey vector** map (OpenFreeMap Positron,
OpenStreetMap data) and **No basemap**.

**Address search** above the map uses Vicmap Address. Pick a result to fly there; with a model loaded,
**Bring model here** moves the building to the middle of the view.
It searches around the current view first and widens only if nothing is found.

## Workflow

1. **Load model + textures**: select the model and its image files together (or drop them on the window).
2. Check the size shown under the 3D view. If it is wrong, change **Model fixes > Units**.
3. Place it: drag it on the map and rotate with the round handle, or use **Add a corner pair**
   (click a corner on the model, then the same corner on the map) and **Snap model to these points**.
   Map clicks snap to property boundary corners.
   Or use **Square to property** and click inside the lot: the walls turn parallel to the boundaries and the
   building is centred. **Turn 90°** changes which way it faces; drag it for setbacks. Rectangular lots work
   best; on corner or irregular lots the main boundary direction is used.
4. The **ground level** fills in from the terrain and follows the building. Type a value to use a survey level
   instead; **Use terrain level** switches back. The range under the footprint helps choose **Sink below ground**.
5. Fill in the building details and **Export ArcGIS package**.

## The package

| File | Use |
|---|---|
| `*.dae` and `textures/` | The building, with colours and textures. Coordinates are metres from the anchor. |
| `import_guide.txt` | The XY and elevation offsets, and the import and publishing steps. |
| `add_details.py` | Optional. Writes name, address, application number and status onto the selected building. |
| `*_position_check.shp` (+ shx, dbf, prj, cpg) | Optional. Already georeferenced, draws grey (a shapefile holds no materials). |

1. **Import 3D Objects** the `.dae` into an empty 3D Object feature class in the same MGA zone, with the offsets.
2. **Create 3D Object Scene Layer Content** with output coordinate system WGS 1984.
3. Upload the `.slpk` to ArcGIS Online and publish it.

## Status

Tried by the author in ArcGIS Pro 3.8.1: the build 2 `.dae` imports with clean geometry using
Import 3D Objects, and an `.slpk` uploads to ArcGIS Online. Share As Web Layer failed for the imported
layer. Final position, height and colours in a web scene are still to be confirmed.
`add_details.py` has **not been run in ArcGIS Pro**.

Automated tests use small synthetic blocks in headless Chrome: exported coordinates match an independent
calculation within 2 mm, including after rounding the `.dae` to single precision.

## Limits

- One building per package. Scale is fixed at 1.
- Coordinate systems: GDA2020 / GDA94 MGA zones 54 and 55.
- Heights come from the terrain or what you type; no datum or geoid conversion. The DTM is assumed to be AHD.
- The scene's terrain and boundaries **have not been tested live from the development environment**.
  The terrain also needs Esri's JavaScript library, loaded from `js.arcgis.com` when first used.
- Address search and the grey basemap **have not been tested live from the development environment**.
- The map is flat (2D); terrain is used for the ground level only.
- The `.dae` is not georeferenced by itself; the offsets must be entered on import.
- FBX 7.x (2011 or newer). Curves, NURBS, animation and skinning are ignored.
- Only the diffuse colour or texture of each material is used. TGA and TIFF textures are exported but not previewed.
- 3DS has no reliable unit, so metres are assumed.

## Development

`node build.mjs` rebuilds (needs `esbuild`, `react`, `react-dom`). `node release.mjs [version]` archives the
current app, raises the build number, sets the date and rebuilds.
Tests: `python3 tests/make_samples.py && node tests/e2e.mjs && python3 tests/check.py && node tests/flow.mjs && node tests/terrain.mjs && node tests/search.mjs && node tests/align.mjs && python3 tests/details.py`
