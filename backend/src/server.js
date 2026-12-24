require('dotenv').config();
const app = require('./app');
const pool = require('./config/db');

const port = Number(process.env.PORT || 4000);

async function start() {
  await pool.query('SELECT 1');
  app.listen(port, () => console.log(`Christmas Gift Portal API listening on port ${port}`));
}

start().catch(error => {
  console.error('Unable to start API:', error.message);
  process.exit(1);
});
