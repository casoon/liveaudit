/**
 * Bündelt `@casoon/a11y-browser` zu `dist/inspector.js` und legt
 * `dist/a11y_wasm_bg.wasm` daneben.
 *
 * Der Glue-Code von wasm-bindgen löst das Modul über
 * `new URL("a11y_wasm_bg.wasm", import.meta.url)` auf. esbuild lässt dieses
 * Muster unangetastet, sodass es nach dem Bündeln auf die Datei neben
 * `dist/inspector.js` zeigt — der Anwender bindet nur `inspector.js` ein.
 */

import { readFileSync } from "node:fs";
import { copyFile, mkdir, readFile, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

import { build, transform } from "esbuild";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const dist = join(root, "dist");
// Das WASM-Artefakt kommt als Abhängigkeit aus @casoon/a11y-wasm; dieses
// Repository baut kein Rust mehr. Aufgelöst über den Export des Pakets, nicht
// über einen Pfad in node_modules — unter pnpm liegt es nicht im Wurzelbaum,
// sondern beim Paket, das es deklariert.
const wasm = createRequire(join(root, "packages", "liveaudit", "package.json")).resolve(
  "@casoon/a11y-wasm/a11y_wasm_bg.wasm",
);

try {
  await stat(wasm);
} catch {
  console.error(
    "node_modules/@casoon/a11y-wasm/pkg/a11y_wasm_bg.wasm fehlt — zuerst `pnpm install`.",
  );
  process.exit(1);
}

await mkdir(dist, { recursive: true });

// Das Stylesheet steht als Zeichenkette im Quelltext und wird von esbuild nicht
// von selbst minifiziert; Kommentare und Einrückung wären sonst Auslieferungsgewicht.
const cssMinifizieren = {
  name: "css-minifizieren",
  setup(b) {
    b.onLoad({ filter: /ui[\\/]src[\\/]styles\.ts$/ }, async (args) => {
      const quelle = await readFile(args.path, "utf8");
      const anfang = "export const STYLES = `";
      const css = quelle.slice(quelle.indexOf(anfang) + anfang.length, quelle.lastIndexOf("`"));
      const { code } = await transform(css, { loader: "css", minify: true });
      return { contents: `export const STYLES = ${JSON.stringify(code)};`, loader: "ts" };
    });
  },
};

await build({
  plugins: [cssMinifizieren],
  entryPoints: [join(root, "packages", "liveaudit", "src", "index.ts")],
  outfile: join(dist, "inspector.js"),
  bundle: true,
  format: "esm",
  target: "es2023",
  platform: "browser",
  minify: true,
  sourcemap: true,
  legalComments: "none",
});

// Der Test-Modus ist ein eigener Einstieg und wird erst beim ersten Schalter
// geladen (`import()` in packages/ui/src/index.ts) — er zählt nicht zum Kern.
await build({
  entryPoints: [join(root, "packages", "ui", "src", "testmode.ts")],
  outfile: join(dist, "testmode.js"),
  bundle: true,
  format: "esm",
  target: "es2023",
  platform: "browser",
  minify: true,
  legalComments: "none",
});

// Der Inhalt des Abschnitts „Page weight" lädt beim ersten Aufklappen. Der Glue von
// @casoon/page-resources-wasm löst sein Modul neben weight.js auf.
await build({
  entryPoints: [join(root, "packages", "ui", "src", "weight.ts")],
  outfile: join(dist, "weight.js"),
  bundle: true,
  format: "esm",
  target: "es2023",
  platform: "browser",
  minify: true,
  legalComments: "none",
});
await copyFile(
  createRequire(join(root, "packages", "ui", "package.json")).resolve(
    "@casoon/page-resources-wasm/page_resources_wasm_bg.wasm",
  ),
  join(dist, "page_resources_wasm_bg.wasm"),
);

// Die visuelle Prüfung ist ebenfalls ein eigener Einstieg, geladen erst beim ersten
// Aufruf mit `visual` (`loadVisual` in packages/liveaudit/src/index.ts). Der Glue von
// @casoon/visual-wasm löst sein Modul über `new URL("visual_wasm_bg.wasm", import.meta.url)`
// auf — es liegt neben visual.js.
await build({
  stdin: {
    contents: 'export { default } from "@casoon/a11y-browser/visual-entry";',
    resolveDir: join(root, "packages", "liveaudit"),
    loader: "js",
  },
  outfile: join(dist, "visual.js"),
  bundle: true,
  format: "esm",
  target: "es2023",
  platform: "browser",
  minify: true,
  legalComments: "none",
});
const visualWasm = createRequire(join(root, "packages", "liveaudit", "package.json")).resolve(
  "@casoon/visual-wasm/visual_wasm_bg.wasm",
);
await copyFile(visualWasm, join(dist, "visual_wasm_bg.wasm"));

// Der Glue löst das Modul über `new URL("a11y_wasm_bg.wasm", import.meta.url)`
// auf, deshalb muss die Datei neben inspector.js genau so heißen.
await copyFile(wasm, join(dist, "a11y_wasm_bg.wasm"));

/**
 * Bundle-Budget in KB gzip. Mit Absicht knapp über dem heutigen Stand: Ein
 * Budget, das nur berichtet wird, ist keins — die Größe wächst schleichend mit
 * jeder Regel und jedem UI-Detail. Wer die Grenze anhebt, tut das sichtbar in
 * einem Commit. Siehe docs/decisions.md.
 */
const BUDGET_KB_GZIP = {
  "inspector.js": 26,
  "testmode.js": 3,
  // Lädt erst beim Aufklappen von „Page weight".
  "weight.js": 5,
  "page_resources_wasm_bg.wasm": 24,
  "a11y_wasm_bg.wasm": 210,
  // Die visuelle Prüfung lädt nur auf Anforderung; eigenes Budget, nicht Teil des Starts.
  "visual.js": 6,
  "visual_wasm_bg.wasm": 110,
};

let ueberschritten = false;

for (const [name, grenze] of Object.entries(BUDGET_KB_GZIP)) {
  const bytes = readFileSync(join(dist, name));
  const roh = bytes.length / 1024;
  const gz = gzipSync(bytes).length / 1024;
  const anteil = Math.round((gz / grenze) * 100);
  console.log(
    `${name}: ${roh.toFixed(1)} KB roh, ${gz.toFixed(1)} KB gzip ` +
      `(${anteil}% von ${grenze} KB)`,
  );
  if (gz > grenze) {
    console.error(
      `  Budget überschritten: ${gz.toFixed(1)} KB gzip > ${grenze} KB. ` +
        "Entweder das Bundle verkleinern oder die Grenze in scripts/bundle.js " +
        "bewusst anheben.",
    );
    ueberschritten = true;
  }
}

if (ueberschritten) process.exit(1);
