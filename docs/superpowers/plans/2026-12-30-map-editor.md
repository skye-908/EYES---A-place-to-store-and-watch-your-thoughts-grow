# 地圖 Implementation Plan

**Goal:** a map object: an ASCII floor plan with points that say something, doors to other maps, walking, and an overview.
**Spec:** `docs/superpowers/specs/2026-12-30-map-editor-design.md` (approved; also drawn on the phone). Built in one session, inline.

## Decisions
- On the object: `mapSize {w,h}`, `mapRows` (by row number), `mapPoints` and `mapNotes` (by id). Each row, point and note has its own clock, so devices merge them one by one. The whole field is stamped too, for versions of EYES before this one.
- Row characters: ` ` outside, `.` floor, `#` wall, `+` door, `T` obstacle, `~` water. A point is on its cell, one per cell.
- An exit's `to` is `{map, point}` (a door on the other side that leads back) or `{map, x, y}` (one way).
- The type is `<space>:type:map`, layout `map`; spaces made before get it once, with the same dates on every device.
- On the phone the page shows the map; 畫地圖 opens it over the whole screen, with the tools at the bottom.
- Exports and Markdown get the map as a code block and a list of its points, put before the page's text.

## Files
| File | What |
|---|---|
| `src/lib/map.ts` | everything about the grid, pure: read, draw, resize, walk, text, the overview's layout |
| `src/db/maps.ts` | writes: a change, doors in pairs, a second version, the type for older spaces |
| `src/components/map/{draw,MapCanvas,MapEditor,MapPoint,DoorDialog,MapOverview}.tsx` | the picture, the editor, a point's card, where a door leads, the overview |
| `src/styles/map.css` | its look |

## Review focus (each has a test)
1. A map drawn on both devices: other rows are both kept.
2. The other map of a door is deleted or in the bin: the door says so and does not open.
3. A map made smaller over points and doors: asked first, no door left leading nowhere.
4. A stray second finger while drawing: the stroke is taken back.
5. 128 × 128 filled at once: no freeze, no stack overflow.
