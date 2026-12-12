/**
 * TypeScript + React only: declares the <db-diagram> tag for JSX, so a React page can render the element
 * (<db-diagram ref={ref} />). Nothing at runtime, nothing to import: it only has to be in a directory
 * tsconfig.json includes. Projects without React can delete this file.
 */
import "react";
import type { DbDiagramElement } from "./db-diagram.ts";

declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      "db-diagram": DetailedHTMLProps<HTMLAttributes<DbDiagramElement>, DbDiagramElement> & {
        "view-padding"?: number | string;
        "note-max-width"?: number | string;
        "note-max-height"?: number | string;
      };
    }
  }
}
