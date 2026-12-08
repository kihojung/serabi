import { createServer } from 'node:http';
import { openDb, seed } from './db.js';
import { createHandler } from './app.js';

const port = Number(process.env.PORT) || 3000;
const db = openDb(process.env.DB_FILE || 'data/coupons.db');
seed(db);
createServer(createHandler(db)).listen(port, () => {
  console.log(`무료쿠폰포털 서버: http://localhost:${port}`);
});
