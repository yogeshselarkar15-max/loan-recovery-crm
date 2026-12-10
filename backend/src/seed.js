require('dotenv').config();
const { initDb } = require('./db');

initDb()
  .then(() => {
    console.log('Database initialized. Admin account ready: username=admin, password=' + (process.env.ADMIN_PASSWORD || 'Admin@123'));
    process.exit(0);
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
