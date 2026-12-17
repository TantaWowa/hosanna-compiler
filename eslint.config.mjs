import globals from 'globals';
import pluginJs from '@eslint/js';
import tseslint from 'typescript-eslint';
import unusedImports from 'eslint-plugin-unused-imports';

/** @type {import('eslint').Linter.Config[]} */
export default [
    {
        // These folders hold isolated worktrees for other branches. eslint's flat config
        // does not honor .gitignore, so linting them fails against this worktree's tsconfig.
        ignores: ['**/*.d.ts', '**/vitest.config.ts', '**/*.mjs', '.claude/**', 'branch-tasks/**'],
    },
    {
        files: ['**/*.ts', '**/*.tsx', '**/*.mts'],
        ignores: [
            'node_modules/**',
            'dist/**',
            '**/*-generated-*.ts',
            '**/*.test.ts',
            '**/*.spec.ts',
            'platforms/**/*',
            '**/*.css',
            '**/*.json',
            '**/*.svg',
            '**/*.xml',
            '**/*.mjs',
            '**/.DS_Store',
            'coverage/**',
            'test-results/**',
            'uiGeneratedFilesPath_/**',
        ],
    },
    pluginJs.configs.recommended,
    ...tseslint.configs.recommended,
    {
        files: ['**/*.ts', '**/*.tsx', '**/*.mts'],
        languageOptions: {
            globals: {
                ...globals.browser,
                ...globals.node,
            },
            parser: tseslint.parser,
            parserOptions: {
                project: './tsconfig.json',
                // eslint-disable-next-line no-undef
                tsconfigRootDir: process.cwd(),
            },
        },
        plugins: {
            'unused-imports': unusedImports,
        },
        rules: {
            "no-console": ["error", { "allow": ["warn", "error", "info", "debug", "trace"] }],
            '@typescript-eslint/no-unused-vars': [
                'error',
                {
                    vars: 'all',
                    args: 'none', // Ignore unused function parameters
                    argsIgnorePattern: '^_',
                    caughtErrors: 'all',
                    caughtErrorsIgnorePattern: '^_',
                },
            ],
            'no-unused-vars': 'off', // Disable ESLint's default no-unused-vars since we're using typescript-eslint
            'unused-imports/no-unused-imports': 'error', // Still enforce unused imports
            'unused-imports/no-unused-vars': [
                'warn',
                {
                    vars: 'all', // Check for unused variables (excluding function params)
                    varsIgnorePattern: '^_',
                    args: 'none', // Ignore unused function parameters
                    argsIgnorePattern: '^_',
                },
            ],
            '@typescript-eslint/no-explicit-any': 'off', // Allow the use of 'any'
        },
    },
    {
        files: ['**/*.test.ts', '**/*.spec.ts', '**/*.test.tsx', '**/*.spec.tsx'],
        rules: {
            '@typescript-eslint/no-unused-vars': 'off',
        },
    },
];
