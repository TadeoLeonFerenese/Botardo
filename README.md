# Botardo

Motor 24/7 de ejecución automatizada spot, gestión de riesgo estricta (_fail-closed_) y simulación (_Paper Trading_ / _Shadow Copy_), desacoplado de `quant-pulse`.

## Requisitos

- Node.js `>=24.0.0` (LTS)

## Comandos

```bash
npm run typecheck      # tsc --noEmit (strict + erasableSyntaxOnly)
npm run lint           # eslint --max-warnings=0 (strictTypeChecked + pureza de src/domain)
npm run format:check   # prettier --check
npm test               # vitest run
npm run test:coverage  # 100% obligatorio en src/domain/**
```
