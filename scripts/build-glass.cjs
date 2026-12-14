const esbuild = require('esbuild');
const fs = require('node:fs/promises');
async function build() {
  await fs.mkdir('src/generated', { recursive: true });
  await fs.copyFile(require.resolve('glisse/styles.css'), 'src/generated/glisse.css');
  await esbuild.build({
    entryPoints: ['src/glass-entry.js'], bundle: true, minify: true,
    outfile: 'src/generated/glass.js', platform: 'browser', format: 'iife',
    define: { 'process.env.NODE_ENV': '"production"' }, legalComments: 'linked'
  });
}
build().catch(error => { console.error(error); process.exitCode = 1; });
