import jwt from "jsonwebtoken";

export function signToken({ userId, email }, jwtSecret) {
  // Short payload on purpose. You can always fetch /api/me for full profile.
  return jwt.sign({ sub: String(userId), email }, jwtSecret, { expiresIn: "7d" });
}

export function requireAuth(jwtSecret) {
  return (req, res, next) => {
    const header = req.headers.authorization || "";
    const [kind, token] = header.split(" ");
    if (kind !== "Bearer" || !token) return res.status(401).json({ error: "Missing auth token" });

    try {
      const payload = jwt.verify(token, jwtSecret);
      req.auth = { userId: Number(payload.sub), email: payload.email };
      return next();
    } catch {
      return res.status(401).json({ error: "Invalid or expired token" });
    }
  };
}

