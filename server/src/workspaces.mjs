import { HttpError } from "./http-error.mjs";

const profileColumns = `id, name, business_email AS email, business_phone AS phone,
  business_address AS address, tax_number AS "taxNumber", profile_version AS version`;

const limits = { name: 160, email: 254, phone: 60, address: 250, taxNumber: 32 };

function readField(body, key) {
  const value = body?.[key];
  if (typeof value !== "string" || !value.isWellFormed() || /[\u0000-\u001f\u007f]/u.test(value)
      || value.length > limits[key] || (key === "name" && !value.trim())) {
    throw new HttpError(400, "invalid_business_profile");
  }
  return value.trim();
}

export async function listWorkspaces(db) {
  const { rows } = await db.query(`
    SELECT workspace.id, workspace.name, member.role
    FROM myllo.workspaces AS workspace
    JOIN myllo.workspace_members AS member ON member.workspace_id = workspace.id
    ORDER BY workspace.name, workspace.id
  `);
  return { workspaces: rows };
}

export async function createWorkspace(db, body) {
  const name = readField(body, "name");
  const { rows: [{ id }] } = await db.query("SELECT myllo.create_first_workspace($1) AS id", [name]);
  if (!id) throw new HttpError(409, "workspace_exists");
  return { workspace: { id, name, role: "owner" } };
}

export async function businessProfile(db, workspace) {
  const { rows: [profile] } = await db.query(
    `SELECT ${profileColumns} FROM myllo.workspaces WHERE id = $1`, [workspace],
  );
  if (!profile) throw new HttpError(404, "not_found");
  return { profile };
}

export async function updateBusinessProfile(db, workspace, body) {
  const values = Object.keys(limits).map((field) => readField(body, field));
  const [, email] = values;
  const { expectedVersion } = body;
  if ((email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email))
      || !Number.isInteger(expectedVersion) || expectedVersion < 1 || expectedVersion >= 2_147_483_647) {
    throw new HttpError(400, "invalid_business_profile");
  }
  const { rows: [profile] } = await db.query(`
    UPDATE myllo.workspaces
       SET name = $3, business_email = $4, business_phone = $5, business_address = $6,
           tax_number = $7, profile_version = profile_version + 1
     WHERE id = $1 AND profile_version = $2
     RETURNING ${profileColumns}
  `, [workspace, expectedVersion, ...values]);
  if (profile) return { profile };

  const { profile: current } = await businessProfile(db, workspace);
  if (Object.keys(limits).every((field, index) => current[field] === values[index])) return { profile: current };
  throw new HttpError(409, "profile_conflict");
}
