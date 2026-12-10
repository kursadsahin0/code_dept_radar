import nextCoreWebVitals from 'eslint-config-next/core-web-vitals';
import nextTypescript from 'eslint-config-next/typescript';

const config = [
  ...nextCoreWebVitals,
  ...nextTypescript,
  {
    rules: {
      // Colors must come from design tokens (src/styles/tokens.css), never literals in components.
      'no-restricted-syntax': [
        'error',
        {
          selector: 'Literal[value=/#[0-9a-fA-F]{3,8}\\b/]',
          message: 'Hardcoded hex color. Use a design token (see docs/COLOR_TOKENS.md).',
        },
        {
          selector: 'TemplateElement[value.raw=/#[0-9a-fA-F]{6}\\b/]',
          message: 'Hardcoded hex color. Use a design token (see docs/COLOR_TOKENS.md).',
        },
      ],
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },
  { ignores: ['.next/**', 'dist/**', 'next-env.d.ts', 'scripts/**'] },
];

export default config;
