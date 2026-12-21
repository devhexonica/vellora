// Inventory for the office: items (kits, uniforms, books, stationery, toys,
// furniture...) with their stock and a minimum level, and every stock change:
// stock received (in), issued (out, to a student, class or staff member) and
// corrections after counting (adjust). Items below their minimum are flagged.
const crypto = require("node:crypto");
const { ValidationError } = require("./students");

const OFFICE_ROLES = ["superadmin", "admin", "principal"];
const CATEGORIES = ["Kits", "Uniforms", "Books", "Stationery", "Toys & play", "Furniture", "Electronics", "Cleaning", "Kitchen", "Other"];
const KINDS = ["in", "out", "adjust"];
const MAX_QUANTITY = 1_000_000;

class NotFoundError extends Error {}

const assertOffice = (user) => {
  if (!OFFICE_ROLES.includes(user?.role)) throw new ValidationError("Only the principal and the office can manage inventory");
};
const text = (value, max) => String(value ?? "").trim().slice(0, max);
const whole = (value, what, { min = 0 } = {}) => {
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > MAX_QUANTITY) throw new ValidationError(`${what} must be a whole number${min > 0 ? ` of at least ${min}` : ""}`);
  return number;
};

const itemView = (row) => ({
  id: row.id,
  name: row.name,
  category: row.category,
  unit: row.unit,
  quantity: row.quantity,
  minQuantity: row.min_quantity,
  location: row.location,
  notes: row.notes,
  low: row.min_quantity > 0 && row.quantity <= row.min_quantity,
  updatedAt: row.updated_at,
});

async function items(pool, user) {
  assertOffice(user);
  const [rows] = await pool.query("SELECT * FROM inventory_items ORDER BY category, name");
  const list = rows.map(itemView);
  return { items: list, low: list.filter((item) => item.low).length, categories: CATEGORIES };
}

async function getItem(pool, id) {
  const [rows] = await pool.query("SELECT * FROM inventory_items WHERE id = ? LIMIT 1", [String(id)]);
  if (!rows[0]) throw new NotFoundError("Item not found");
  return rows[0];
}

// An item with its last 200 stock changes.
async function item(pool, user, id) {
  assertOffice(user);
  const row = await getItem(pool, id);
  const [moves] = await pool.query(
    "SELECT m.*, u.full_name FROM inventory_movements m LEFT JOIN users u ON u.id = m.created_by WHERE m.item_id = ? ORDER BY m.created_at DESC LIMIT 200",
    [row.id]
  );
  return {
    item: itemView(row),
    movements: moves.map((move) => ({
      id: move.id,
      kind: move.kind,
      quantity: move.quantity,
      balance: move.balance,
      issuedTo: move.issued_to,
      studentId: move.student_id,
      note: move.note,
      by: move.full_name || "",
      at: move.created_at,
    })),
  };
}

// Adds an item (no id; quantity = opening stock) or changes its details (id;
// the stock changes only through movements).
async function saveItem(pool, user, body) {
  assertOffice(user);
  const name = text(body?.name, 140);
  if (!name) throw new ValidationError("Please give the item a name");
  const category = text(body?.category, 60) || "Other";
  const details = {
    name,
    category,
    unit: text(body?.unit, 20) || "pcs",
    min_quantity: whole(body?.minQuantity ?? 0, "The minimum stock"),
    location: text(body?.location, 100),
    notes: text(body?.notes, 300),
  };
  try {
    if (body?.id) {
      const row = await getItem(pool, body.id);
      await pool.query("UPDATE inventory_items SET name = ?, category = ?, unit = ?, min_quantity = ?, location = ?, notes = ? WHERE id = ?",
        [details.name, details.category, details.unit, details.min_quantity, details.location, details.notes, row.id]);
      return { item: itemView(await getItem(pool, row.id)) };
    }
    const id = crypto.randomUUID();
    const opening = whole(body?.quantity ?? 0, "The opening stock");
    await pool.query(
      "INSERT INTO inventory_items (id, name, category, unit, quantity, min_quantity, location, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      [id, details.name, details.category, details.unit, opening, details.min_quantity, details.location, details.notes]
    );
    if (opening > 0) {
      await pool.query("INSERT INTO inventory_movements (id, item_id, kind, quantity, balance, note, created_by) VALUES (?, ?, 'in', ?, ?, 'Opening stock', ?)",
        [crypto.randomUUID(), id, opening, opening, user.id]);
    }
    return { item: itemView(await getItem(pool, id)) };
  } catch (error) {
    if (error?.code === "ER_DUP_ENTRY") throw new ValidationError(`An item named "${name}" already exists`);
    throw error;
  }
}

// A stock change. body: { kind: in | out | adjust, quantity, issuedTo?,
// studentId?, note? }. For "adjust", quantity is the counted stock.
async function move(pool, user, id, body) {
  assertOffice(user);
  const kind = String(body?.kind ?? "");
  if (!KINDS.includes(kind)) throw new ValidationError("Choose stock in, issue or correction");
  const quantity = whole(body?.quantity, kind === "adjust" ? "The counted stock" : "The quantity", { min: kind === "adjust" ? 0 : 1 });
  const issuedTo = text(body?.issuedTo, 200);
  const note = text(body?.note, 300);
  if (kind === "out" && !issuedTo) throw new ValidationError("Write who it was issued to");
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.query("SELECT * FROM inventory_items WHERE id = ? FOR UPDATE", [String(id)]);
    const row = rows[0];
    if (!row) throw new NotFoundError("Item not found");
    let balance;
    let change;
    if (kind === "in") {
      balance = row.quantity + quantity;
      change = quantity;
    } else if (kind === "out") {
      if (quantity > row.quantity) throw new ValidationError(`Only ${row.quantity} ${row.unit} of ${row.name} in stock`);
      balance = row.quantity - quantity;
      change = quantity;
    } else {
      balance = quantity;
      change = quantity - row.quantity;
    }
    await connection.query("UPDATE inventory_items SET quantity = ? WHERE id = ?", [balance, row.id]);
    await connection.query(
      "INSERT INTO inventory_movements (id, item_id, kind, quantity, balance, issued_to, student_id, note, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [crypto.randomUUID(), row.id, kind, change, balance, issuedTo, text(body?.studentId, 64) || null, note, user.id]
    );
    await connection.commit();
    return { item: itemView({ ...row, quantity: balance }) };
  } catch (error) {
    await connection.rollback().catch(() => {});
    throw error;
  } finally {
    connection.release();
  }
}

async function removeItem(pool, user, id) {
  assertOffice(user);
  const row = await getItem(pool, id);
  if (row.quantity > 0) throw new ValidationError(`${row.name} still has ${row.quantity} ${row.unit} in stock. Issue or correct the stock to 0 first.`);
  await pool.query("DELETE FROM inventory_items WHERE id = ?", [row.id]);
  return { deleted: true };
}

module.exports = { CATEGORIES, KINDS, NotFoundError, items, item, saveItem, move, removeItem };
