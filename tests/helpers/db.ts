import { pool } from "@/db";

export type QueryRow = Record<string, unknown>;

/** Run a parameterized SQL query against the real test database. */
export async function sql<T extends QueryRow = QueryRow>(text: string, params: unknown[] = []): Promise<T[]> {
  const result = await pool.query(text, params as never[]);
  return result.rows as T[];
}

/** Fetch a single scalar number from a SQL query. */
export async function countRows(table: string, where = "TRUE", params: unknown[] = []): Promise<number> {
  const allowed = new Set([
    "vendors",
    "stock_items",
    "purchases",
    "dishes",
    "dish_ingredients",
    "equipment",
    "dish_equipment",
    "packages",
    "package_dishes",
    "enquiries",
    "events",
    "event_equipment",
    "payments",
    "staff_members",
    "payouts",
    "expenses",
    "planning_items",
    "staff_users",
  ]);
  if (!allowed.has(table)) throw new Error(`Table not allowed: ${table}`);
  const [row] = await sql<{ count: number }>(`SELECT count(*)::int AS count FROM ${table} WHERE ${where}`, params);
  return row?.count ?? 0;
}

/**
 * Remove all rows created by the test suites (identified by the `__T__` marker
 * in human-readable names/notes) in foreign-key-safe order.
 */
export async function cleanupTestData(): Promise<void> {
  const marker = "__T__%";
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // Expenses linked to test purchases/payouts and standalone test expenses.
    await client.query(
      `DELETE FROM expenses WHERE description LIKE $1
        OR purchase_id IN (SELECT id FROM purchases WHERE notes LIKE $1)
        OR payout_id IN (SELECT id FROM payouts WHERE payee_name LIKE $1 OR notes LIKE $1)`,
      [marker],
    );
    // Reset enquiries that were converted into test events, then delete test events.
    await client.query(
      `UPDATE enquiries SET converted_event_id = NULL, status = 'New'
        WHERE converted_event_id IN (SELECT id FROM events WHERE client_name LIKE $1 OR notes LIKE $1)`,
      [marker],
    );
    await client.query(
      `DELETE FROM event_equipment WHERE event_id IN (SELECT id FROM events WHERE client_name LIKE $1 OR notes LIKE $1)`,
      [marker],
    );
    await client.query(
      `DELETE FROM payments WHERE event_id IN (SELECT id FROM events WHERE client_name LIKE $1 OR notes LIKE $1)`,
      [marker],
    );
    await client.query(`DELETE FROM events WHERE client_name LIKE $1 OR notes LIKE $1`, [marker]);
    await client.query(`DELETE FROM enquiries WHERE name LIKE $1 OR message LIKE $1`, [marker]);
    await client.query(`DELETE FROM planning_items WHERE item_name LIKE $1 OR notes LIKE $1`, [marker]);
    await client.query(`DELETE FROM packages WHERE name LIKE $1`, [marker]);
    await client.query(`DELETE FROM dishes WHERE name LIKE $1 OR slug LIKE 'zz-test-%'`, [marker]);
    await client.query(`DELETE FROM purchases WHERE notes LIKE $1`, [marker]);
    await client.query(`DELETE FROM payouts WHERE payee_name LIKE $1 OR notes LIKE $1`, [marker]);
    await client.query(`DELETE FROM staff_members WHERE name LIKE $1`, [marker]);
    await client.query(`DELETE FROM stock_items WHERE name LIKE $1`, [marker]);
    await client.query(`DELETE FROM equipment WHERE name LIKE $1`, [marker]);
    await client.query(`DELETE FROM vendors WHERE name LIKE $1`, [marker]);
    await client.query(`DELETE FROM staff_users WHERE username LIKE 'test-user-%'`);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/** Close the shared pool so Vitest can exit cleanly. */
export async function closePool(): Promise<void> {
  await pool.end();
}
