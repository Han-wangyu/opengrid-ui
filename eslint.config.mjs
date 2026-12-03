import tseslint from 'typescript-eslint';

export default [
  { ignores: ['**/dist/**', '**/node_modules/**', 'coverage/**', 'artifacts/**', 'test-results/**', 'playwright-report/**'] },
  {
    files: ['**/*.ts', '**/*.tsx'],
    languageOptions: { parser: tseslint.parser },
    plugins: { '@typescript-eslint': tseslint.plugin },
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
      'max-lines': ['error', { max: 350 }],
    },
  },
  {
    files: ['packages/**/src/engine/**/*.ts', 'packages/pro/src/query/**/*.ts'],
    rules: { 'no-restricted-imports': ['error', { patterns: [
      'react', 'react/*', 'react-dom', 'react-dom/*', 'antd', 'antd/*',
      '@arco-design/web-react', '@arco-design/web-react/*', '**/react/**',
    ] }] },
  },
];
