# ArchiStudio Pro v9.0

A 5-stage architect-grade React + Vite + TypeScript + Tailwind CSS residential planning, CAD drafting, and presentation studio.

## Key Features in v9.0
- **Detailed Manual Staircase Designer (Stage 04 & Stage 05):**
  - Exact manual **Flight 1 Steps**, **Flight 2 Steps**, **Middle Flight Steps** (Open-Well), **Steps on the Landing** (`Flat`, `+1` Split Riser, `+2` Stepped, `+3 / +4` Winders), independent **Landing Width (m)**, independent **Flight 1 & Flight 2 Widths**, exact `X/Y` center coordinates, Clockwise/CCW toggle, live 2D section profile, Blondel's Law (`2R+T`), headroom, and `.DXF` `STAIRCASE` export.
- **7 Architectural Output Styles & Per-Room Floor Color/Material Controls (Stage 05):**
  - Switch output sheets live between **Presentation**, **Watercolor & Ink** (graph paper + hand-drawn watercolor trees & wood/marble floors), **Editorial Line** (crisp minimalist black-wall architectural CAD), **3D Cutaway** (rotatable 4-corner isometric 3D model on a blueprint sheet with adjustable wall cut height!), **CAD Working**, **Blueprint**, and **Tracing Paper** — all exportable to **PNG 2×/3×**, **SVG**, and **A3 PDF**.
  - Click any room in **Floors** mode to customize **12 floor textures** (Teak, Dark Walnut, Honey Oak, Marble Tile Grid, Matte Vitrified, Wet Tile, Kerala Terracotta, Pebbles, Pavers, Granite, Concrete, Custom Solid), **plank grain orientation (0°/90°)**, and **custom floor color tints**.
- **16 Plants, Trees & Landscape Icons Studio (Stage 05):**
  - Drag, resize, rotate, tint, and duplicate Watercolor Lush Trees, Broad Shade Trees, Coconut/Areca Palms, Fan Palms, Cypress, Flowering Trees, Shrubs, Hedges, Indoor Potted Plants, Planter Beds, Koi Ponds, Plunge Pools, Stepping Stones, Watercolor Lawns, Timber Decks, and Patio/Firepit Seating — plus 1-click **Auto-Lush Garden**.
- **Smooth First Floor (G+1) Shape Massing + Firebase `.env` Cloud Save & Open Later.**

## Quick Setup
```bash
npm install
# Paste VITE_FIREBASE_* (and optional VITE_GROQ_API_KEY) in .env next to package.json
npm run dev
```
