import { HttpError } from "./http-error.mjs";

export async function assertRuntimeRole(pool) {
  const { rows: [role] } = await pool.query(`
    SELECT
      pg_has_role(current_user, 'myllo_app', 'USAGE')
      AND NOT has_schema_privilege(current_user, 'myllo', 'CREATE')
      AND NOT EXISTS (
        SELECT 1 FROM pg_roles
        WHERE pg_has_role(current_user, oid, 'MEMBER')
          AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication)
      )
      AND NOT EXISTS (
        SELECT 1 FROM pg_class JOIN pg_namespace ON pg_namespace.oid = relnamespace
        WHERE nspname = 'myllo' AND relkind IN ('r', 'p')
          AND pg_has_role(current_user, relowner, 'MEMBER')
      ) AS allowed
  `);
  if (!role.allowed) throw new Error("Database connection must use the restricted Myllo runtime role");
}

export async function asActor(pool, actor, workspace, run) {
  const db = await pool.connect();
  let discard = false;
  try {
    await db.query("BEGIN");
    await db.query(
      `SELECT set_config('myllo.user_id', $1, true), set_config('myllo.workspace_id', $2, true),
              set_config('statement_timeout', '5s', true)`,
      [actor, workspace ?? ""],
    );
    const result = await run(db);
    await db.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await db.query("ROLLBACK");
    } catch {
      discard = true;
    }
    throw error;
  } finally {
    db.release(discard);
  }
}

export async function requireWorkspace(db, workspace, write) {
  const { rows: [membership] } = await db.query("SELECT role FROM myllo.workspace_members WHERE workspace_id = $1", [workspace]);
  if (!membership) throw new HttpError(404, "not_found");
  if (write && membership.role === "viewer") throw new HttpError(403, "read_only");
  return membership;
}
