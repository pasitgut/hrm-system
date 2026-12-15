import fs from "node:fs/promises";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";

const from = new URL("./preview.css", import.meta.url).pathname;
const source = await fs.readFile(from, "utf8");
const result = await postcss([tailwind()]).process(source, { from });
await fs.writeFile(new URL("./preview.compiled.css", import.meta.url).pathname, result.css);
console.log("compiled", result.css.length, "bytes");
