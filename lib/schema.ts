import { integer as int, sqliteTable, text } from "drizzle-orm/sqlite-core";
const common = () => ({
  id: int().primaryKey(),
  created: int().notNull(),
  updated: int().notNull(),
  deleted: int(),
  notes: text().notNull(),
});
export const models = sqliteTable("models", {
  ...common(),
  name: text().notNull(),
  iso: int().notNull(),
  cover: text(),
});
export const rolls = sqliteTable("rolls", {
  ...common(),
  code: text().unique().notNull(),
  modelId: int()
    .notNull()
    .references(() => models.id),
  price: int(),
  opened: text(),
  total: int().notNull(),
  left: int().notNull(),
  status: text(),
  finishedAt: int(),
  developingAt: int(),
  archivedAt: int(),
  lab: text(),
  developCost: int(),
  developNotes: text(),
  pins: text(),
  usedAt: int(),
});
export const logs = sqliteTable("logs", {
  id: int().primaryKey(),
  time: int().notNull(),
  operationId: text().unique(),
  syncedAt: int(),
  rollId: int().references(() => rolls.id),
  modelId: int()
    .notNull()
    .references(() => models.id),
  kind: text().notNull(),
  before: text(),
  after: text(),
  location: text().notNull(),
});
export type Model = typeof models.$inferSelect;
export type Roll = typeof rolls.$inferSelect;
export type LogEntry = typeof logs.$inferSelect;
export const catalogImports = sqliteTable("catalog_imports", {
  key: text().primaryKey(),
});
