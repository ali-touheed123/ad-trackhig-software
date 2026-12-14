import path from 'node:path';
import { build } from 'esbuild';

const serviceDir = path.resolve(process.argv[2] ?? '.');

await build({
  entryPoints: [path.join(serviceDir, 'src/index.ts')],
  outfile: path.join(serviceDir, 'vercel-bundle.cjs'),
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  plugins: [
    {
      name: 'external-non-workspace',
      setup(pluginBuild) {
        pluginBuild.onResolve({ filter: /^[^./]/ }, (args) => {
          if (
            args.kind === 'entry-point' ||
            /^[A-Za-z]:[\\/]/.test(args.path) ||
            args.path.startsWith('@brand-analytics/') ||
            args.path === 'jose' ||
            args.path === 'nanoid'
          ) {
            return undefined;
          }
          return { path: args.path, external: true };
        });
      },
    },
  ],
});
