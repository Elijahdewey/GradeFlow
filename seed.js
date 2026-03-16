// Helpers for ensuring default subjects exist for a user.
export const DEFAULT_SUBJECTS = [
  { key: "bible", name: "Bible", instructor: "Stukey, Tyler" },
  { key: "english", name: "English", instructor: "Anderson, Audra" },
  { key: "geo", name: "Geography", instructor: "O'Steen, Ashley" },
  { key: "science", name: "Life Science", instructor: "Ladner, Katelyn" },
  { key: "math", name: "Math", instructor: "Cato, Stacy" },
];

export async function ensureDefaultGrades(db, userId) {
  for (const s of DEFAULT_SUBJECTS) {
    await db.run(
      `
        INSERT OR IGNORE INTO grades (user_id, subject_key, subject_name, instructor_name, score)
        VALUES (?, ?, ?, ?, ?)
      `,
      [userId, s.key, s.name, s.instructor, 100]
    );
  }

  await db.run(
    `INSERT OR IGNORE INTO grade_locks (user_id, locked) VALUES (?, 0)`,
    [userId]
  );
}

