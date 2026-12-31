import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

// Imports point one way: app, then features, then shared, then lib.
const boundary = (files, regex, message) => ({
  files,
  rules: { 'no-restricted-imports': ['error', { patterns: [{ regex, message }] }] },
})

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
  },
  boundary(['src/lib/**'], '^\.\./(app|features|shared)/', 'lib must not depend on the UI.'),
  boundary(['src/shared/**'], '/(app|features)/', 'shared must not depend on a feature.'),
  boundary(
    ['src/features/**'],
    '^\\.\\./(?!\\.\\.)[^/]+/|/app/',
    "Import another feature through its index, such as '../tasks'. Features must not import app.",
  ),
  boundary(['src/App.tsx', 'src/app/**'], '/features/[^/]+/', "Import a feature through its index."),
])
