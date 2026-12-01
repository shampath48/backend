const express = require('express');
const pool = require('../config/db');
const cloudinary = require('../config/cloudinary');
const upload = require('../middleware/upload');
const { authenticate, authorizeRoles } = require('../middleware/auth');

const router = express.Router();

const uploadToCloudinary = (buffer) =>
  new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder: 'ecommerce_products' },
      (err, result) => (err ? reject(err) : resolve(result))
    );
    stream.end(buffer);
  });

// PUBLIC: List, search, and filter products
router.get('/', async (req, res) => {
  try {
    const { keyword, category, minPrice, maxPrice } = req.query;
    let query = `
      SELECT p.*, u.name AS seller_name
      FROM products p
      LEFT JOIN users u ON p.seller_id = u.id
      WHERE 1=1
    `;
    const params = [];

    if (keyword) {
      params.push(`%${keyword.trim()}%`);
      query += ` AND (p.name ILIKE $${params.length} OR p.description ILIKE $${params.length})`;
    }
    if (category) {
      params.push(category);
      query += ` AND p.category = $${params.length}`;
    }
    if (minPrice !== undefined && minPrice !== '') {
      params.push(Number(minPrice));
      query += ` AND p.price >= $${params.length}`;
    }
    if (maxPrice !== undefined && maxPrice !== '') {
      params.push(Number(maxPrice));
      query += ` AND p.price <= $${params.length}`;
    }

    query += ' ORDER BY p.created_at DESC';
    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PROTECTED: Get products manageable by the logged-in Admin or Sales Person
router.get('/manage', authenticate, authorizeRoles('admin', 'sales_person'), async (req, res) => {
  try {
    let query = `
      SELECT p.*, u.name AS seller_name
      FROM products p
      LEFT JOIN users u ON p.seller_id = u.id
    `;
    const params = [];

    if (req.user.role === 'sales_person') {
      params.push(req.user.id);
      query += ` WHERE p.seller_id = $1`;
    }

    query += ' ORDER BY p.created_at DESC';
    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PROTECTED: Create product + Cloudinary image upload
router.post(
  '/',
  authenticate,
  authorizeRoles('admin', 'sales_person'),
  upload.single('image'),
  async (req, res) => {
    try {
      const { name, description, category, price, stock } = req.body;
      if (!name || !category || price === undefined || price === '') {
        return res.status(400).json({ error: 'Name, category, and price are required' });
      }

      const parsedPrice = Number(price);
      const parsedStock = stock !== undefined && stock !== '' ? Number(stock) : 10;
      if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
        return res.status(400).json({ error: 'Price must be a valid non-negative number' });
      }
      if (!Number.isInteger(parsedStock) || parsedStock < 0) {
        return res.status(400).json({ error: 'Stock must be a valid non-negative integer' });
      }

      if (!req.file) {
        return res.status(400).json({ error: 'Product image file is required' });
      }

      const uploadResult = await uploadToCloudinary(req.file.buffer);

      const result = await pool.query(
        `INSERT INTO products (seller_id, name, description, category, price, stock, image_url)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING *`,
        [
          req.user.id,
          name.trim(),
          description ? description.trim() : '',
          category.trim(),
          parsedPrice,
          parsedStock,
          uploadResult.secure_url,
        ]
      );
      res.status(201).json(result.rows[0]);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  }
);

// PROTECTED: Update product (Admin = any, Sales Person = own only)
router.put(
  '/:id',
  authenticate,
  authorizeRoles('admin', 'sales_person'),
  upload.single('image'),
  async (req, res) => {
    try {
      const existing = await pool.query('SELECT * FROM products WHERE id = $1', [req.params.id]);
      if (existing.rows.length === 0) {
        return res.status(404).json({ error: 'Product not found' });
      }

      const product = existing.rows[0];
      if (req.user.role !== 'admin' && product.seller_id !== req.user.id) {
        return res.status(403).json({ error: 'Forbidden: You can only edit your own products' });
      }

      const { name, description, category, price, stock } = req.body;
      const parsedPrice = price !== undefined && price !== '' ? Number(price) : Number(product.price);
      const parsedStock = stock !== undefined && stock !== '' ? Number(stock) : Number(product.stock);
      if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
        return res.status(400).json({ error: 'Price must be a valid non-negative number' });
      }
      if (!Number.isInteger(parsedStock) || parsedStock < 0) {
        return res.status(400).json({ error: 'Stock must be a valid non-negative integer' });
      }

      let imageUrl = product.image_url;
      if (req.file) {
        const uploadResult = await uploadToCloudinary(req.file.buffer);
        imageUrl = uploadResult.secure_url;
      }

      const updated = await pool.query(
        `UPDATE products
         SET name = $1, description = $2, category = $3, price = $4, stock = $5, image_url = $6
         WHERE id = $7
         RETURNING *`,
        [
          name ? name.trim() : product.name,
          description !== undefined ? description.trim() : product.description,
          category ? category.trim() : product.category,
          parsedPrice,
          parsedStock,
          imageUrl,
          req.params.id,
        ]
      );

      res.json(updated.rows[0]);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  }
);

// PROTECTED: Delete product (Admin = any, Sales Person = own only)
router.delete(
  '/:id',
  authenticate,
  authorizeRoles('admin', 'sales_person'),
  async (req, res) => {
    try {
      const existing = await pool.query('SELECT * FROM products WHERE id = $1', [req.params.id]);
      if (existing.rows.length === 0) {
        return res.status(404).json({ error: 'Product not found' });
      }

      if (req.user.role !== 'admin' && existing.rows[0].seller_id !== req.user.id) {
        return res.status(403).json({ error: 'Forbidden: You can only delete your own products' });
      }

      await pool.query('DELETE FROM products WHERE id = $1', [req.params.id]);
      res.json({ message: 'Product deleted successfully' });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  }
);

module.exports = router;
