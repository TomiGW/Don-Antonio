# Backend — Don Antonio

API interna (monolito) en **Node 24 + Fastify + TypeScript** con **PostgreSQL**. Documentación completa:

- Mapa del código, capas y variables de entorno: [`../docs/backend/README.md`](../docs/backend/README.md)
- Endpoints y errores: [`../docs/api.md`](../docs/api.md)
- Objetos y atributos: [`../docs/modelo-de-datos.md`](../docs/modelo-de-datos.md)

## Levantarlo en local

```powershell
npm install
docker compose up -d db                 # Postgres 17 en localhost:55432
copy .env.example .env                  # y completar JWT_SECRET y ADMIN_PASSWORD_HASH
npx tsx src/auth/hash-cli.ts "<clave de 12+ caracteres>"   # genera ADMIN_PASSWORD_HASH (argon2id)
npm run dev                             # aplica migraciones al iniciar y escucha en :3000
```

## Pruebas

```powershell
npm test                    # unit + integración + seguridad. Sin Docker usa PGlite (Postgres en memoria)
$env:TEST_DATABASE_URL="postgres://donantonio:donantonio@localhost:55432/donantonio"; npm test   # contra Postgres real
npm run test:perf           # presupuestos de rendimiento; escribe perf-report.md
npm run typecheck
```

Detalle de las pruebas: [`../docs/backend/pruebas.md`](../docs/backend/pruebas.md).
