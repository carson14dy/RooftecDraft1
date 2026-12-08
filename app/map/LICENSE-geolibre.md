# GeoLibre: licence of the copied and adapted files

GeoLibre (opengeos/geolibre), commit 28c9a8a0d0a11a4ce624a21627156273c39254d9 (v3.10.1, 2026-11-26), root LICENSE: MIT.
The files below carry no licence header of their own and are not in a GeoLibre folder with its own LICENSE.

Copied or adapted into Rooftec on 2026-11-28 for the map toolbar (docs/plan/map-toolbar-spec.md §11.3):

| Rooftec file | GeoLibre source | How |
|---|---|---|
| app/map/geolibre/edge-lengths.ts | packages/map/src/edge-lengths.ts | Copied, with Rooftec's distance and words |
| app/map/geolibre/selection.ts | packages/map/src/feature-selection.ts; the pattern of packages/map/src/map-feature-selection.ts | Adapted |
| app/map/geolibre/heading.ts | packages/plugins/src/plugins/terrain-measure.ts (the heading part only); packages/plugins/src/plugins/terrain-measure-geometry.ts; packages/plugins/src/plugins/route-animation-geometry.ts (bearingBetween) | Adapted |
| app/map/geolibre/keys.ts | apps/geolibre-desktop/src/lib/commands.ts (isEditableTarget) | Copied |
| app/map/geolibre/paint.ts | packages/map/src/style-mapper.ts, as used by packages/map/src/layer-sync-vector-render.ts | Adapted |

The licence text, from GeoLibre's root LICENSE at that commit:

```
MIT License

Copyright (c) 2026 Qiusheng Wu

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
