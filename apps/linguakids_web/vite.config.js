import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from '@tailwindcss/vite';
import { resolve } from "node:path";

function guardProductionQuizKeys() {
  return {
    name: "linguakids-production-quiz-keys",
    generateBundle(_options, bundle) {
      const demoSource = /\/src\/(?:preview\.(?:js|jsx)|preview-curriculum\.json|adventure\/preview-missions\.js)(?:$|\?)/;
      for (const chunk of Object.values(bundle)) {
        if (chunk.type === "chunk" && chunk.moduleIds.some(id => demoSource.test(id.replaceAll("\\", "/")))) {
          this.error("The production bundle includes the demo quiz catalog.");
        }
      }
    },
  };
}

export default defineConfig(({mode}) => {
  const demo = mode === "preview" || mode === "development";
  return {
    plugins: [react(), tailwindcss(), ...(demo ? [] : [guardProductionQuizKeys()])],
    build: {
      cssMinify: false,
      sourcemap: false,
      manifest: true,
      rolldownOptions: {
        input: {
          index: resolve("index.html"),
          offline: resolve("offline.html"),
          ...(demo ? {adventure: resolve("adventure-preview.html")} : {}),
        },
      },
    },
    test: {
      environment: "jsdom",
      setupFiles: ["./src/test-setup.js"],
      restoreMocks: true,
    },
  };
});
