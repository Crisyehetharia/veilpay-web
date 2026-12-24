// Build the VeilPay live-mode bundle: src/live.js -> live.js (ESM, minified)
// plus the @zama-fhe/sdk encrypt worker copied next to it so the web()
// relayer transport can offload ZK proof generation to a Web Worker.
//
// Run from the project root:  npm run build:frontend
// Output is static: deploy the whole frontend/ folder (see vercel.json
// for the COOP/COEP headers the FHE WASM needs).
import { build } from "esbuild";
import { copyFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = existsSync(join(here, "node_modules")) ? here : join(here, "..");

await build({
  entryPoints: [join(here, "src", "live.js")],
  outfile: join(here, "live.js"),
  bundle: true,
  minify: true,
  format: "esm", // import.meta.url must resolve (WASM + worker URLs)
  platform: "browser",
  target: "es2022",
  // @fhevm/sdk references node:url only on its Node code path (guarded by
  // a real-Node check); leave it external so the browser bundle builds.
  external: ["node:url", "node:fs", "node:path", "fs", "path", "url"],
  logLevel: "info",
});

const workerSrc = join(
  root, "node_modules", "@zama-fhe", "sdk", "dist", "esm", "encrypt.worker.js");
const workerDst = join(here, "encrypt.worker.js");
copyFileSync(workerSrc, workerDst);

for (const f of ["live.js", "encrypt.worker.js"]) {
  console.log(`${f}: ${(statSync(join(here, f)).size / 1048576).toFixed(2)} MiB`);
}
