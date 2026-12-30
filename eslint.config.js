// @ts-check
const eslint = require('@eslint/js');
const tseslint = require('typescript-eslint');
const angular = require('angular-eslint');

const boundaryMessage = 'Respeta los límites entre módulos. Ver docs/architecture.md.';

/** @param {string[]} group */
const forbid = (...group) => ({
  'no-restricted-imports': ['error', { patterns: [{ group, message: boundaryMessage }] }],
});

module.exports = tseslint.config(
  {
    files: ['**/*.ts'],
    extends: [
      eslint.configs.recommended,
      ...tseslint.configs.recommended,
      ...tseslint.configs.stylistic,
      ...angular.configs.tsRecommended,
    ],
    processor: angular.processInlineTemplates,
    rules: {
      '@angular-eslint/component-selector': [
        'error',
        { type: 'element', prefix: 'app', style: 'kebab-case' },
      ],
      '@angular-eslint/prefer-on-push-component-change-detection': 'error',
      '@angular-eslint/prefer-standalone': 'error',
      '@angular-eslint/no-input-rename': 'error',
      '@typescript-eslint/consistent-type-imports': 'off',
      '@typescript-eslint/no-inferrable-types': 'off',
    },
  },
  {
    files: ['**/*.html'],
    extends: [...angular.configs.templateRecommended, ...angular.configs.templateAccessibility],
    rules: {},
  },

  // --- Límites entre módulos ---
  // core no conoce a las pantallas; solo sticker-api habla con Tauri.
  {
    files: ['src/app/core/**/*.ts'],
    ignores: ['src/app/core/sticker-api.ts'],
    rules: forbid('**/features/**', '@tauri-apps/*'),
  },
  {
    files: ['src/app/core/sticker-api.ts'],
    rules: forbid('**/features/**'),
  },
  // Las pantallas no se conocen entre sí ni hablan con Tauri.
  {
    files: ['src/app/features/picker/**/*.ts'],
    rules: forbid('**/settings/**', '**/maker/**', '@tauri-apps/*'),
  },
  {
    files: ['src/app/features/settings/**/*.ts'],
    rules: forbid('**/picker/**', '**/maker/**', '@tauri-apps/*'),
  },
  {
    files: ['src/app/features/maker/**/*.ts'],
    rules: forbid('**/picker/**', '**/settings/**', '@tauri-apps/*'),
  },
);
