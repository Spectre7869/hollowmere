import 'dotenv/config';
import { defineConfig } from 'prisma/config';

// `prisma generate` and `prisma validate` need no database, so DATABASE_URL may be
// unset here; migrate commands fail with Prisma's own message when it is missing.
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: process.env.DATABASE_URL },
});
