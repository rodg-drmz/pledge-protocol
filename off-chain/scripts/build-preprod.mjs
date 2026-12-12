import {build} from "esbuild"
const imports = ['import "./web/brand-fonts.js"', 'import "./web/photos.js"', 'import "./web/preprod-app.js"']

await build({
  stdin: {contents: imports.join("\n"), resolveDir: process.cwd()},
  bundle: true,
  loader: {".webp": "binary", ".woff2": "binary"},
  format: "esm",
  target: "es2022",
  minify: true,
  define: {"process.env.NODE_ENV": '"production"'},
  outfile: "web/preprod.js"
})
