import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { globalIgnores } from 'eslint/config'

export default tseslint.config([
  globalIgnores([
      'dist',
      'playwright-report',
      'test-results',
      '.playwright-browsers',
      'src/declare/bcmodsdk.d.ts'
  ]),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat['recommended-latest'],
      reactRefresh.configs.vite,
    ],
    // Newly enabled compiler diagnostics need a separate UI behavior migration.
    // Keep them visible while preserving rules-of-hooks/exhaustive-deps checks.
    rules: {
      'react-hooks/use-memo': 'warn',
      'react-hooks/refs': 'warn',
      'react-hooks/immutability': 'warn',
      'react-hooks/set-state-in-effect': 'warn',
      // Verbose logging goes through the single debug switch in src/core/debug.ts.
      'no-console': ['error', {allow: ['warn', 'error', 'info']}],
      // A catch exists to keep the game running, not to hide the cause. An empty handler (a comment
      // does not count) is not allowed: report with reportOnce / ignoreExpected / ignoreParseError
      // from src/core/reportError.ts, which swallow the failure but keep the real error visible.
      'no-restricted-syntax': ['error',
        {
          selector: 'CatchClause > BlockStatement[body.length=0]',
          message: 'Empty catch hides the real error. Use reportOnce(), ignoreExpected() or ignoreParseError() from @/core/reportError.',
        },
        {
          selector: "CallExpression[callee.property.name='catch'] > :function[body.type='BlockStatement'][body.body.length=0]",
          message: 'An empty .catch() handler hides the real error. Use reportOnce() from @/core/reportError.',
        },
      ],
    },
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
  },
  {
    files: ['src/core/debug.ts'],
    rules: {'no-console': 'off'},
  },
])
