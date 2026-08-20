const express = require("express");
const sqlite3 = require("sqlite3").verbose();
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const path = require("path");

const app = express();
const db = new sqlite3.Database(path.join(__dirname, "social.db"));
const SECRET = process.env.JWT_SECRET || "change-this-secret-before-production";

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

db.serialize(() => {
  db.run(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, username TEXT UNIQUE NOT NULL,
    email TEXT UNIQUE NOT NULL, password TEXT NOT NULL, bio TEXT DEFAULT '',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, content TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(user_id) REFERENCES users(id)
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT, post_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
    content TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS likes (
    user_id INTEGER NOT NULL, post_id INTEGER NOT NULL, PRIMARY KEY(user_id, post_id)
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS follows (
    follower_id INTEGER NOT NULL, following_id INTEGER NOT NULL,
    PRIMARY KEY(follower_id, following_id), CHECK(follower_id != following_id)
  )`);
});

function authenticate(req, res, next) {
  const token = (req.headers.authorization || "").replace("Bearer ", "");
  try {
    req.user = jwt.verify(token, SECRET);
    next();
  } catch {
    res.status(401).json({ message: "Please sign in to continue." });
  }
}
function createToken(user) {
  return jwt.sign(
    { id: user.id, name: user.name, username: user.username },
    SECRET,
    { expiresIn: "7d" },
  );
}
function postQuery(viewerId) {
  return `SELECT p.id, p.content, p.created_at, u.id AS user_id, u.name, u.username,
    (SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id) AS like_count,
    (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS comment_count,
    EXISTS(SELECT 1 FROM likes l WHERE l.post_id = p.id AND l.user_id = ${Number(viewerId) || 0}) AS liked
    FROM posts p JOIN users u ON u.id = p.user_id`;
}

app.post("/api/register", async (req, res) => {
  const { name, username, email, password } = req.body;
  if (!name || !username || !email || !password)
    return res.status(400).json({ message: "All fields are required." });
  if (!/^[a-zA-Z0-9_]{3,20}$/.test(username))
    return res
      .status(400)
      .json({
        message: "Username must be 3–20 letters, numbers, or underscores.",
      });
  const passwordHash = await bcrypt.hash(password, 10);
  db.run(
    "INSERT INTO users (name, username, email, password) VALUES (?, ?, ?, ?)",
    [name.trim(), username.toLowerCase(), email.toLowerCase(), passwordHash],
    function (err) {
      if (err)
        return res
          .status(400)
          .json({ message: "That email or username is already used." });
      const user = {
        id: this.lastID,
        name: name.trim(),
        username: username.toLowerCase(),
      };
      res.status(201).json({ token: createToken(user), user });
    },
  );
});

app.post("/api/login", (req, res) => {
  db.get(
    "SELECT * FROM users WHERE email = ? OR username = ?",
    [
      String(req.body.login || "").toLowerCase(),
      String(req.body.login || "").toLowerCase(),
    ],
    async (err, user) => {
      if (
        !user ||
        !(await bcrypt.compare(req.body.password || "", user.password))
      )
        return res.status(401).json({ message: "Incorrect sign-in details." });
      res.json({
        token: createToken(user),
        user: { id: user.id, name: user.name, username: user.username },
      });
    },
  );
});

app.get("/api/feed", authenticate, (req, res) => {
  db.all(`${postQuery(req.user.id)} ORDER BY p.created_at DESC`, (err, rows) =>
    res.json(rows || []),
  );
});
app.post("/api/posts", authenticate, (req, res) => {
  const content = String(req.body.content || "").trim();
  if (!content || content.length > 500)
    return res
      .status(400)
      .json({ message: "Post must contain 1–500 characters." });
  db.run(
    "INSERT INTO posts (user_id, content) VALUES (?, ?)",
    [req.user.id, content],
    function (err) {
      if (err)
        return res.status(500).json({ message: "Could not publish post." });
      db.get(
        `${postQuery(req.user.id)} WHERE p.id = ?`,
        [this.lastID],
        (e, post) => res.status(201).json(post),
      );
    },
  );
});
app.post("/api/posts/:id/like", authenticate, (req, res) => {
  db.get(
    "SELECT 1 FROM likes WHERE user_id = ? AND post_id = ?",
    [req.user.id, req.params.id],
    (err, liked) => {
      if (liked)
        db.run(
          "DELETE FROM likes WHERE user_id = ? AND post_id = ?",
          [req.user.id, req.params.id],
          () => res.json({ liked: false }),
        );
      else
        db.run(
          "INSERT INTO likes (user_id, post_id) VALUES (?, ?)",
          [req.user.id, req.params.id],
          (error) =>
            error
              ? res.status(400).json({ message: "Post not found." })
              : res.json({ liked: true }),
        );
    },
  );
});
app.get("/api/posts/:id/comments", authenticate, (req, res) => {
  db.all(
    `SELECT c.*, u.name, u.username FROM comments c JOIN users u ON u.id = c.user_id WHERE c.post_id = ? ORDER BY c.created_at ASC`,
    [req.params.id],
    (err, rows) => res.json(rows || []),
  );
});
app.post("/api/posts/:id/comments", authenticate, (req, res) => {
  const content = String(req.body.content || "").trim();
  if (!content || content.length > 300)
    return res
      .status(400)
      .json({ message: "Comment must contain 1–300 characters." });
  db.run(
    "INSERT INTO comments (post_id, user_id, content) VALUES (?, ?, ?)",
    [req.params.id, req.user.id, content],
    function (err) {
      if (err)
        return res.status(400).json({ message: "Could not add comment." });
      db.get(
        `SELECT c.*, u.name, u.username FROM comments c JOIN users u ON u.id = c.user_id WHERE c.id = ?`,
        [this.lastID],
        (e, comment) => res.status(201).json(comment),
      );
    },
  );
});
app.get("/api/users/:username", authenticate, (req, res) => {
  db.get(
    `SELECT id, name, username, bio, created_at,
    (SELECT COUNT(*) FROM follows WHERE following_id = users.id) AS followers,
    (SELECT COUNT(*) FROM follows WHERE follower_id = users.id) AS following,
    EXISTS(SELECT 1 FROM follows WHERE follower_id = ? AND following_id = users.id) AS is_following
    FROM users WHERE username = ?`,
    [req.user.id, req.params.username.toLowerCase()],
    (err, user) => {
      if (!user) return res.status(404).json({ message: "User not found." });
      db.all(
        `${postQuery(req.user.id)} WHERE p.user_id = ? ORDER BY p.created_at DESC`,
        [user.id],
        (e, posts) => res.json({ ...user, posts: posts || [] }),
      );
    },
  );
});
app.post("/api/users/:id/follow", authenticate, (req, res) => {
  const targetId = Number(req.params.id);
  if (targetId === req.user.id)
    return res.status(400).json({ message: "You cannot follow yourself." });
  db.get(
    "SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?",
    [req.user.id, targetId],
    (err, following) => {
      if (following)
        db.run(
          "DELETE FROM follows WHERE follower_id = ? AND following_id = ?",
          [req.user.id, targetId],
          () => res.json({ following: false }),
        );
      else
        db.run(
          "INSERT INTO follows (follower_id, following_id) VALUES (?, ?)",
          [req.user.id, targetId],
          (error) =>
            error
              ? res.status(400).json({ message: "User not found." })
              : res.json({ following: true }),
        );
    },
  );
});
app.put("/api/profile", authenticate, (req, res) => {
  const bio = String(req.body.bio || "")
    .trim()
    .slice(0, 160);
  db.run("UPDATE users SET bio = ? WHERE id = ?", [bio, req.user.id], () =>
    res.json({ bio }),
  );
});

app.listen(process.env.PORT || 3001, () =>
  console.log("Social app running at http://localhost:3001"),
);
