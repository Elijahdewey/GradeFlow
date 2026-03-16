import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import bcrypt from "bcryptjs";

import { openDb } from "./db.js";
import { requireAuth, signToken } from "./auth.js";
import { ensureDefaultGrades, DEFAULT_SUBJECTS } from "./seed.js";

const PORT = Number(process.env.PORT || 3000);
const DATABASE_FILE = process.env.DATABASE_FILE || "./data/gradeflow.sqlite";
const JWT_SECRET = process.env.JWT_SECRET || "dev-secret";
const CORS_ORIGIN = process.env.CORS_ORIGIN || "*";

const app = express();
app.use(helmet());
app.use(
  cors({
    origin: CORS_ORIGIN === "*" ? true : CORS_ORIGIN,
    credentials: false,
  })
);
app.use(express.json({ limit: "2mb" }));
app.use(morgan("dev"));

const db = await openDb(DATABASE_FILE);

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function clampScore(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(100, Math.round(n)));
}

// Health check
app.get("/api/health", (_req, res) => res.json({ ok: true }));

// --- Auth / Users ---
app.post("/api/users", async (req, res) => {
  // Create account
  const email = normalizeEmail(req.body?.email);
  const password = String(req.body?.password || "");
  const photoDataUrl = typeof req.body?.photoDataUrl === "string" ? req.body.photoDataUrl : null;

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: "Invalid email" });
  if (password.length < 4) return res.status(400).json({ error: "Password too short" });

  const passwordHash = await bcrypt.hash(password, 10);

  try {
    const result = await db.run(
      `INSERT INTO users (email, password_hash, photo_data_url) VALUES (?, ?, ?)`,
      [email, passwordHash, photoDataUrl]
    );
    const userId = result.lastID;
    await ensureDefaultGrades(db, userId);

    // We don't auto-log in in the UI flow, but returning a token is convenient if you want it later.
    const token = signToken({ userId, email }, JWT_SECRET);
    return res.status(201).json({ user: { id: userId, email, photoDataUrl }, token });
  } catch (e) {
    if (String(e?.message || "").includes("UNIQUE")) return res.status(409).json({ error: "Email already exists" });
    return res.status(500).json({ error: "Failed to create user" });
  }
});

app.post("/api/auth/login", async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const password = String(req.body?.password || "");

  const user = await db.get(`SELECT id, email, password_hash, photo_data_url FROM users WHERE email = ?`, [email]);
  if (!user) return res.status(401).json({ error: "Invalid email or password" });

  const ok = await bcrypt.compare(password, user.password_hash);
  if (!ok) return res.status(401).json({ error: "Invalid email or password" });

  await ensureDefaultGrades(db, user.id);

  const token = signToken({ userId: user.id, email: user.email }, JWT_SECRET);
  return res.json({
    token,
    user: { id: user.id, email: user.email, photoDataUrl: user.photo_data_url },
  });
});

app.get("/api/me", requireAuth(JWT_SECRET), async (req, res) => {
  const user = await db.get(`SELECT id, email, photo_data_url FROM users WHERE id = ?`, [req.auth.userId]);
  if (!user) return res.status(404).json({ error: "User not found" });
  return res.json({ user: { id: user.id, email: user.email, photoDataUrl: user.photo_data_url } });
});

app.put("/api/me", requireAuth(JWT_SECRET), async (req, res) => {
  // Update profile photo (optional)
  const photoDataUrl = typeof req.body?.photoDataUrl === "string" ? req.body.photoDataUrl : null;
  await db.run(`UPDATE users SET photo_data_url = ?, updated_at = datetime('now') WHERE id = ?`, [
    photoDataUrl,
    req.auth.userId,
  ]);
  return res.json({ ok: true });
});

// --- Grades CRUD ---
app.get("/api/grades", requireAuth(JWT_SECRET), async (req, res) => {
  await ensureDefaultGrades(db, req.auth.userId);
  const rows = await db.all(
    `
      SELECT subject_key, subject_name, instructor_name, score
      FROM grades
      WHERE user_id = ?
      ORDER BY id ASC
    `,
    [req.auth.userId]
  );
  const lock = await db.get(`SELECT locked FROM grade_locks WHERE user_id = ?`, [req.auth.userId]);
  return res.json({ locked: !!lock?.locked, grades: rows });
});

app.post("/api/grades", requireAuth(JWT_SECRET), async (req, res) => {
  const lock = await db.get(`SELECT locked FROM grade_locks WHERE user_id = ?`, [req.auth.userId]);
  if (lock?.locked) return res.status(423).json({ error: "Grades are locked" });

  const subjectKey = String(req.body?.subjectKey || "").trim();
  const subject = DEFAULT_SUBJECTS.find((s) => s.key === subjectKey);
  if (!subject) return res.status(400).json({ error: "Unknown subjectKey" });

  const score = clampScore(req.body?.score);
  await db.run(
    `
      INSERT INTO grades (user_id, subject_key, subject_name, instructor_name, score)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(user_id, subject_key) DO UPDATE SET
        score = excluded.score,
        updated_at = datetime('now')
    `,
    [req.auth.userId, subject.key, subject.name, subject.instructor, score]
  );

  return res.status(201).json({ ok: true });
});

app.put("/api/grades/:subjectKey", requireAuth(JWT_SECRET), async (req, res) => {
  const lock = await db.get(`SELECT locked FROM grade_locks WHERE user_id = ?`, [req.auth.userId]);
  if (lock?.locked) return res.status(423).json({ error: "Grades are locked" });

  const subjectKey = String(req.params.subjectKey || "").trim();
  const subject = DEFAULT_SUBJECTS.find((s) => s.key === subjectKey);
  if (!subject) return res.status(400).json({ error: "Unknown subjectKey" });

  const score = clampScore(req.body?.score);
  const result = await db.run(
    `
      UPDATE grades
      SET score = ?, updated_at = datetime('now')
      WHERE user_id = ? AND subject_key = ?
    `,
    [score, req.auth.userId, subject.key]
  );

  if (result.changes === 0) {
    // If it didn't exist yet, create it.
    await db.run(
      `INSERT INTO grades (user_id, subject_key, subject_name, instructor_name, score) VALUES (?, ?, ?, ?, ?)`,
      [req.auth.userId, subject.key, subject.name, subject.instructor, score]
    );
  }

  return res.json({ ok: true });
});

app.delete("/api/grades/:subjectKey", requireAuth(JWT_SECRET), async (req, res) => {
  const lock = await db.get(`SELECT locked FROM grade_locks WHERE user_id = ?`, [req.auth.userId]);
  if (lock?.locked) return res.status(423).json({ error: "Grades are locked" });

  const subjectKey = String(req.params.subjectKey || "").trim();
  const subject = DEFAULT_SUBJECTS.find((s) => s.key === subjectKey);
  if (!subject) return res.status(400).json({ error: "Unknown subjectKey" });

  // "Delete" means clear the score, but keep the subject row so the UI stays consistent.
  await db.run(
    `UPDATE grades SET score = NULL, updated_at = datetime('now') WHERE user_id = ? AND subject_key = ?`,
    [req.auth.userId, subject.key]
  );
  return res.json({ ok: true });
});

app.put("/api/grades-lock", requireAuth(JWT_SECRET), async (req, res) => {
  const locked = !!req.body?.locked;
  await db.run(
    `INSERT INTO grade_locks (user_id, locked, updated_at) VALUES (?, ?, datetime('now'))
     ON CONFLICT(user_id) DO UPDATE SET locked = excluded.locked, updated_at = datetime('now')`,
    [req.auth.userId, locked ? 1 : 0]
  );
  return res.json({ ok: true, locked });
});

app.listen(PORT, () => {
  console.log(`GradeFlow backend listening on http://localhost:${PORT}`);
});

