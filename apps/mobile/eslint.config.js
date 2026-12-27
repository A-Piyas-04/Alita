const { defineConfig } = require("eslint/config");
const expo = require("eslint-config-expo/flat");
const { version } = require("react/package.json");

module.exports = defineConfig([
  expo,
  // Named explicitly: the plugin's own detection does not run on ESLint 10.
  { settings: { react: { version } } },
  // TypeScript already checks this, and reads compiled packages better than the plugin does.
  { rules: { "import/namespace": "off" } },
  { files: ["jest.setup.js"], languageOptions: { globals: { jest: "readonly" } } },
  { ignores: ["dist/*", "android/*", ".expo/*"] },
]);
