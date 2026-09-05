// Render a fixture to SVG: pnpm render <fixture> <out.svg> [width] [--counts] [--labels] [--numbers]
import { readFileSync, writeFileSync } from "node:fs";
import { engrave, toSvg } from "../src/index";
const [file, out, w, ...flags] = process.argv.slice(2);
const chart = JSON.parse(readFileSync(file!, "utf8"));
const width = Number(w ?? 420);
const e = engrave(chart, { width, counts: flags.includes("--counts"), labels: flags.includes("--labels"), ...(flags.includes("--numbers") ? { barNumbers: true } : {}) });
writeFileSync(out!, toSvg(e.shapes, e.width, e.height));
console.log(`${out}: ${e.shapes.length} shapes, ${e.boxes.length} bars, ${e.height}px`);
