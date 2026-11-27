const bcrypt = require("bcryptjs");
const readline = require("readline");
const pool = require("./db");

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

function ask(question) {
  return new Promise((resolve) => {
    rl.question(question, resolve);
  });
}

async function main() {
  const role = (await ask("Role (admin/staff): "))
    .trim()
    .toLowerCase();

  const name = (await ask("Full name: ")).trim();

  const email = (await ask("Email: "))
    .trim()
    .toLowerCase();

  const password = await ask(
    "Password (minimum 12 characters): "
  );

  if (!["admin", "staff"].includes(role)) {
    throw new Error("Role must be admin or staff.");
  }

  if (!name || name.length > 100) {
    throw new Error("Invalid name.");
  }

  if (
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    email.length > 255
  ) {
    throw new Error("Invalid email address.");
  }

  if (password.length < 12) {
    throw new Error(
      "Password must contain at least 12 characters."
    );
  }

  const existing = await pool.query(
    "SELECT id FROM users WHERE LOWER(email) = $1",
    [email]
  );

  if (existing.rowCount > 0) {
    throw new Error("This email is already registered.");
  }

  const passwordHash = await bcrypt.hash(password, 12);

  const result = await pool.query(
    `INSERT INTO users
       (name, email, password_hash, role)
     VALUES ($1, $2, $3, $4)
     RETURNING id, name, email, role`,
    [name, email, passwordHash, role]
  );

  console.log("\nAccount created successfully!");
  console.table(result.rows);
}

main()
  .catch((error) => {
    console.error("Error:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    rl.close();
    await pool.end();
  });
