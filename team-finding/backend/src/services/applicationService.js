function createHttpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

/**
 * Accepts an application inside an active database transaction.
 * Locks the target role with FOR UPDATE to prevent over-filling slots.
 */
export async function acceptApplicationTx(client, applicationRow) {
  const { rows: roleRows } = await client.query(
    `SELECT id, project_id, slots_needed, slots_filled
     FROM project_roles
     WHERE id = $1
     FOR UPDATE`,
    [applicationRow.role_id]
  );

  if (roleRows.length === 0) {
    throw createHttpError(404, 'Role not found');
  }

  const role = roleRows[0];
  if (role.slots_filled >= role.slots_needed) {
    throw createHttpError(409, 'Role is already full');
  }

  const { rows: existingMembers } = await client.query(
    `SELECT id
     FROM project_members
     WHERE project_id = $1 AND user_id = $2`,
    [role.project_id, applicationRow.user_id]
  );

  if (existingMembers.length > 0) {
    throw createHttpError(409, 'User is already a member of this project');
  }

  await client.query(
    `INSERT INTO project_members (project_id, role_id, user_id)
     VALUES ($1, $2, $3)`,
    [role.project_id, role.id, applicationRow.user_id]
  );

  await client.query(
    `UPDATE project_roles
     SET slots_filled = slots_filled + 1
     WHERE id = $1`,
    [role.id]
  );

  const { rows: updatedApps } = await client.query(
    `UPDATE applications
     SET status = 'accepted'
     WHERE id = $1
     RETURNING *`,
    [applicationRow.id]
  );

  return updatedApps[0];
}
