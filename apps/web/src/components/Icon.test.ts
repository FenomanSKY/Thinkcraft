// [Diubah oleh Gemini - 2026-11-29] Unit tests ensuring every catalog part has its own unique 28x28 library thumbnail and dedicated breadboard artwork.
import { describe, expect, it } from "vitest";
import { PART_DEFS } from "../circuit/catalog";
import { hasDedicatedPartArt, partLayout } from "../circuit/partArt";
import { PART_THUMBS } from "./artwork";
import { THUMB_OF } from "./Icon";

describe("Part library thumbnails", () => {
  it("maps every catalog part kind to a non-empty thumbnail in PART_THUMBS", () => {
    expect(PART_DEFS.length).toBeGreaterThanOrEqual(43);

    const missingKeys: string[] = [];
    const missingSvg: string[] = [];

    for (const def of PART_DEFS) {
      const thumbKey = THUMB_OF[def.kind];
      if (!thumbKey) {
        missingKeys.push(def.kind);
        continue;
      }
      const svg = PART_THUMBS[thumbKey];
      if (!svg || !svg.trim()) {
        missingSvg.push(`${def.kind} -> ${thumbKey}`);
      }
    }

    expect(missingKeys, `Catalog kinds missing from THUMB_OF: ${missingKeys.join(", ")}`).toEqual([]);
    expect(missingSvg, `Thumbnail keys missing SVG in PART_THUMBS: ${missingSvg.join(", ")}`).toEqual([]);
  });

  it("gives every catalog part a unique thumbnail key and distinct SVG artwork", () => {
    const seenKeys = new Map<string, string>();
    const seenMarkup = new Map<string, string>();
    const keyCollisions: string[] = [];
    const markupCollisions: string[] = [];

    for (const def of PART_DEFS) {
      const thumbKey = THUMB_OF[def.kind];
      if (seenKeys.has(thumbKey)) {
        keyCollisions.push(`${def.kind} shares key "${thumbKey}" with ${seenKeys.get(thumbKey)}`);
      } else {
        seenKeys.set(thumbKey, def.kind);
      }

      const markup = (PART_THUMBS[thumbKey] ?? "").trim();
      if (seenMarkup.has(markup)) {
        markupCollisions.push(`${def.kind} shares SVG markup with ${seenMarkup.get(markup)}`);
      } else {
        seenMarkup.set(markup, def.kind);
      }
    }

    expect(keyCollisions).toEqual([]);
    expect(markupCollisions).toEqual([]);
  });

  it("includes controller & breadboard thumbnails distinct from catalog parts", () => {
    for (const boardKind of ["uno", "arduino-uno", "breadboard"] as const) {
      const key = THUMB_OF[boardKind];
      expect(key).toBeTruthy();
      expect(PART_THUMBS[key]?.trim().length).toBeGreaterThan(0);
    }

    const catalogKeys = new Set(PART_DEFS.map((d) => THUMB_OF[d.kind]));
    expect(catalogKeys.has(THUMB_OF.uno)).toBe(false);
    expect(catalogKeys.has(THUMB_OF.breadboard)).toBe(false);
  });

  it("uses valid SVG drawing primitives for every thumbnail", () => {
    for (const [key, svg] of Object.entries(PART_THUMBS)) {
      expect(svg, `PART_THUMBS["${key}"] should contain SVG shape primitives`).toMatch(/<(rect|circle|path|line|polygon|ellipse)\b/);
      expect(svg, `PART_THUMBS["${key}"] should not contain unclosed tags`).not.toMatch(/<[^>]*$/);
    }
  });

  it("provides dedicated breadboard-view artwork and explicit pin positions for every catalog part", () => {
    const missingArt: string[] = [];
    const pinIssues: string[] = [];

    for (const def of PART_DEFS) {
      if (!hasDedicatedPartArt(def.kind)) {
        missingArt.push(def.kind);
      }
      const layout = partLayout({
        id: `${def.prefix}1`,
        kind: def.kind,
        pins: {},
        props: { ...def.props },
      });
      if (layout.pins.length !== def.pins.length) {
        pinIssues.push(`${def.kind}: expected ${def.pins.length} pins, got ${layout.pins.length}`);
      }
      for (const slot of layout.pins) {
        if (slot.x < 0 || slot.x > layout.w || slot.y < 0 || slot.y > layout.h) {
          pinIssues.push(`${def.kind}.${slot.name} out of bounds (${slot.x}, ${slot.y}) in ${layout.w}x${layout.h}`);
        }
      }
    }

    expect(missingArt).toEqual([]);
    expect(pinIssues).toEqual([]);
  });
});
