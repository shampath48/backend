const fs = require('fs');
const path = require('path');
const bcrypt = require('bcrypt');
const pool = require('../config/db');

async function seed() {
  try {
    const schemaSql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
    await pool.query(schemaSql);
    console.log('Schema verified.');

    const users = [
      { name: 'Admin User', email: 'admin@example.com', password: 'Password123!', role: 'admin' },
      { name: 'Sales Person', email: 'sales@example.com', password: 'Password123!', role: 'sales_person' },
      { name: 'Regular Customer', email: 'user@example.com', password: 'Password123!', role: 'user' },
    ];

    for (const u of users) {
      const hash = await bcrypt.hash(u.password, 10);
      await pool.query(
        `INSERT INTO users (name, email, password_hash, role)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (email) DO NOTHING`,
        [u.name, u.email, hash, u.role]
      );
    }
    console.log('Test users seeded.');

    const countRes = await pool.query('SELECT COUNT(*)::int AS count FROM products');
    if (countRes.rows[0].count === 0) {
      const salesRes = await pool.query("SELECT id FROM users WHERE email = 'sales@example.com'");
      const adminRes = await pool.query("SELECT id FROM users WHERE email = 'admin@example.com'");
      const salesId = salesRes.rows[0].id;
      const adminId = adminRes.rows[0].id;

      const sampleProducts = [
        [salesId, 'Wireless Noise-Canceling Headphones', 'Over-ear Bluetooth headphones with 30h battery life.', 'Electronics', 2999.00, 15, 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=600'],
        [salesId, 'Mechanical Gaming Keyboard', 'RGB backlit tactile keyboard with aluminum frame.', 'Electronics', 3499.00, 20, 'https://images.unsplash.com/photo-1511467687858-23d96c32e4ae?w=600'],
        [salesId, 'Minimalist Leather Backpack', 'Water-resistant daily commuter laptop backpack.', 'Fashion', 1899.00, 12, 'https://images.unsplash.com/photo-1553062407-98eeb64c6a62?w=600'],
        [adminId, 'Smart Fitness Watch', 'Heart rate, step tracking, and OLED display.', 'Electronics', 2499.00, 25, 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=600'],
        [adminId, 'Ceramic Pour-Over Coffee Set', 'Handcrafted matte black coffee dripper and server.', 'Home', 1299.00, 18, 'https://images.unsplash.com/photo-1514432324607-a09d9b4aefdd?w=600'],
      ];

      for (const p of sampleProducts) {
        await pool.query(
          `INSERT INTO products (seller_id, name, description, category, price, stock, image_url)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          p
        );
      }
      console.log('Sample products seeded.');
    }
  } catch (err) {
    console.error('Seed error:', err);
  } finally {
    await pool.end();
  }
}

seed();