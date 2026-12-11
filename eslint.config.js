import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

export default [
  { ignores: ['**/node_modules/**', '**/build/**', 'dist/**', 'coverage/**', 'vendor/**', '.tools/**'] },
  {
    files: ['**/*.{ts,tsx,cts,mts}'],
    languageOptions: { parser: tseslint.parser },
    rules: {
      'no-debugger': 'error',
      'no-control-regex': 'error',
    },
  },
  {
    files: ['apps/workbench/src/**/*.{ts,tsx}', 'packages/{ui,ove,i18n}/src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
  {
    files: ['packages/**/*.{ts,tsx,cts}', 'apps/*/src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', { patterns: ['**/node_modules/**', '**/apps/**'] }],
    },
  },
];
