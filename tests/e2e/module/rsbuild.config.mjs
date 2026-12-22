import { pluginModuleFederation } from '@module-federation/rsbuild-plugin';
import { defineConfig } from '@rsbuild/core';

/** Built the way a product builds its module (packages/panel-modul/README.md). */
const fromShell = { singleton: true, import: false, requiredVersion: false };

export default defineConfig({
  plugins: [
    pluginModuleFederation({
      name: 'skynotify',
      filename: 'remoteEntry.js',
      exposes: { './menu': './src/menu.ts', './app': './src/app.tsx' },
      shared: {
        react: fromShell,
        'react/jsx-runtime': fromShell,
        'react-dom': fromShell,
        '@skylab-kulubu/skylcn-ui': fromShell,
        '@skylab-kulubu/panel-modul': {
          singleton: false,
          import: false,
          requiredVersion: '^1.0.0',
        },
      },
      dts: false,
    }),
  ],
  source: { entry: { index: './src/entry.ts' } },
  // The addresses are found from the container's own: /_mf/notify/<version>/
  output: { assetPrefix: 'auto', cleanDistPath: true },
  tools: {
    htmlPlugin: false,
    swc: { jsc: { transform: { react: { runtime: 'automatic' } } } },
    rspack: { output: { uniqueName: 'panel_example_module' } },
  },
});
