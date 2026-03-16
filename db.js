import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sqlite3 from "sqlite3";
import { open } from "sqlite";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

export async function openDb(databaseFile) {
  // SQLite stores data in a single file. Ensure the parent folder exists.
  ensureDir(path.dirname(databaseFile));

  const db = await open({
    filename: databaseFile,
    driver: sqlite3.Database,
  });

  // Enforce foreign keys in SQLite.
  await db.exec("PRAGMA foreign_keys = ON;");

  // Apply schema on startup. This keeps local setup dead simple:
  // start the server once and the DB tables are created.
  const schemaPath = path.join(__dirname, "schema.sql");
  const schemaSql = fs.readFileSync(schemaPath, "utf8");
  await db.exec(schemaSql);

  return db;
}

