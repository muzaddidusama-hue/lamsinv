import test from 'node:test';
import assert from 'node:assert/strict';
import router from './customerSearch.js';

const resolve = router.stack.find(layer => layer.route?.path === '/resolve').route.stack.at(-1).handle;

function database(rows = []) {
  return {
    rows,
    from() {
      let matches = rows;
      let payload;
      let operation;
      const query = {
        select() { return this; },
        eq(key, value) { matches = matches.filter(row => row[key] === value); return this; },
        in(key, values) { matches = matches.filter(row => values.includes(row[key])); return this; },
        limit() { return Promise.resolve({ data: matches, error: null }); },
        insert(value) { payload = value; operation = 'insert'; return this; },
        update(value) { payload = value; operation = 'update'; return this; },
        single() {
          if (operation === 'insert') {
            const row = { id: rows.length + 1, ...payload };
            rows.push(row);
            return Promise.resolve({ data: row, error: null });
          }
          if (operation === 'update' && matches[0]) Object.assign(matches[0], payload);
          return Promise.resolve({ data: matches[0], error: null });
        }
      };
      return query;
    }
  };
}

async function request(db, body) {
  let status = 200;
  let result;
  const res = { status(code) { status = code; return this; }, json(value) { result = value; return this; } };
  await resolve({ supabaseAdmin: db, body }, res);
  return { status, result };
}

test('new customer is saved and reused for equivalent phone formats', async () => {
  const db = database();
  const first = await request(db, { name: 'Test Customer', phone: '+8801712345678' });
  assert.equal(first.result.customer.phone, '01712345678');
  const second = await request(db, { name: 'Test Customer', phone: '01712345678' });
  assert.equal(second.result.customer.id, first.result.customer.id);
  assert.equal(db.rows.length, 1);
});

test('name-only customers are saved and invalid phones are rejected', async () => {
  const db = database();
  assert.equal((await request(db, { name: 'Name Only' })).result.customer.name, 'Name Only');
  assert.equal((await request(db, { name: 'Invalid', phone: '123' })).status, 400);
  assert.equal(db.rows.length, 1);
});

test('ambiguous names require a selection', async () => {
  const db = database([{ id: 1, name: 'Same' }, { id: 2, name: 'Same' }]);
  assert.equal((await request(db, { name: 'Same' })).status, 409);
  assert.equal((await request(db, { name: 'Same', customerId: 2 })).result.customer.id, 2);
});
