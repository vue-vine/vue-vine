# @vue-vine/content-mapper

TypeScript 7.1+ [Content Mapper](https://github.com/microsoft/TypeScript/pull/63936) for Vue Vine (`.vine`) files.

## Installation

```bash
pnpm add -D typescript@^7.1.0 @vue-vine/content-mapper
```

## Configuration

Register `@vue-vine/content-mapper` in your `tsconfig.json`:

```jsonc
{
  "compilerOptions": {
    "strict": true,
    "noEmit": true
  },
  "contentMappers": [
    {
      "package": "@vue-vine/content-mapper",
      "extensions": [".vine"]
    }
  ],
  "include": ["src/**/*.ts", "src/**/*.vine"]
}
```

### Why `.vine` instead of `.vine.ts`?

TypeScript 7.1+ enforces `TS18066` (`HasReservedSourceExtension`), which rejects any content mapper extension ending in a built-in extension (`.ts`, `.tsx`, `.js`, `.json`, etc.). Use `.vine` with `@vue-vine/content-mapper` on TypeScript 7.1+, while `.vine.ts` remains fully supported via Volar (`vue-vine-tsc` and the Vue Vine VS Code extension).

## Usage

### CLI

Pass `--runExternalCode` to allow `tsc` to spawn the content mapper process:

```bash
tsc --noEmit --runExternalCode
```

### VS Code

1. Enable Workspace Trust and set `"js/ts.contentMappers.enabled": true` in VS Code settings for TypeScript 7.1 native type-checking, hover, completions, go-to-definition, and rename in `.vine` files.
2. Keep the Vue Vine VS Code extension installed for `.vine` syntax highlighting and embedded HTML/CSS/Emmet language features.

## Options

```jsonc
{
  "contentMappers": [
    {
      "package": "@vue-vine/content-mapper",
      "extensions": [".vine"],
      "options": {
        "target": 3.5,
        "languageFeatures": true
      }
    }
  ]
}
```

- `target` (`number`): Vue target version passed to `@vue/language-core`.
- `languageFeatures` (`boolean`, default `true`): Set to `false` in CLI-only environments to omit editor feature flags while preserving diagnostic span mappings.
