import path from 'node:path';
import { build } from 'esbuild';

const serviceDir = path.resolve(process.argv[2] ?? '.');
const outFile = process.env.VERCEL ? 'index.mjs' : 'bundle.mjs';

await build({
  entryPoints: [path.join(serviceDir, 'src/index.ts')],
  outfile: path.join(serviceDir, outFile),
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  plugins: [
    {
      name: 'external-non-workspace',
      setup(pluginBuild) {
        pluginBuild.onResolve({ filter: /^[^./]/ }, (args) => {
          if (
            args.kind === 'entry-point' ||
            /^[A-Za-z]:[\\/]/.test(args.path) ||
            args.path.startsWith('@brand-analytics/')
          ) {
            return undefined;
          }
          return { path: args.path, external: true };
        });
      },
    },
  ],
});
