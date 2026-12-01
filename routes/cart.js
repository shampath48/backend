const express = require('express');
const pool = require('../config/db');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

// Get user's cart
router.get('/', authenticate, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT c.id AS cart_item_id, c.quantity, p.id AS product_id, p.name, p.price, p.stock, p.image_url, p.category
       FROM cart_items c
       JOIN products p ON c.product_id = p.id
       WHERE c.user_id = $1
       ORDER BY c.id DESC`,
      [req.user.id]
    );

    const items = result.rows;
    const totalAmount = items.reduce((sum, item) => sum + Number(item.price) * item.quantity, 0);
    const totalCount = items.reduce((sum, item) => sum + item.quantity, 0);

    res.json({ items, totalAmount, totalCount });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Add item to cart
router.post('/', authenticate, async (req, res) => {
  try {
    const { productId, quantity = 1 } = req.body;
    const qty = Number(quantity);
    if (!productId || !Number.isInteger(qty) || qty < 1) {
      return res.status(400).json({ error: 'Valid productId and quantity are required' });
    }

    const prodRes = await pool.query('SELECT id, name, stock FROM products WHERE id = $1', [productId]);
    if (prodRes.rows.length === 0) {
      return res.status(404).json({ error: 'Product not found' });
    }
    const product = prodRes.rows[0];

    const existingCart = await pool.query(
      'SELECT quantity FROM cart_items WHERE user_id = $1 AND product_id = $2',
      [req.user.id, productId]
    );
    const currentQty = existingCart.rows.length > 0 ? existingCart.rows[0].quantity : 0;

    if (currentQty + qty > product.stock) {
      return res.status(400).json({
        error: product.stock === 0
          ? `${product.name} is out of stock`
          : `Only ${product.stock} unit(s) of ${product.name} available`,
      });
    }

    await pool.query(
      `INSERT INTO cart_items (user_id, product_id, quantity)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id, product_id)
       DO UPDATE SET quantity = cart_items.quantity + EXCLUDED.quantity`,
      [req.user.id, productId, qty]
    );

    res.status(201).json({ message: 'Added to cart' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Update item quantity
router.put('/:productId', authenticate, async (req, res) => {
  try {
    const { quantity } = req.body;
    const qty = Number(quantity);
    if (!Number.isInteger(qty)) {
      return res.status(400).json({ error: 'Quantity must be an integer' });
    }

    if (qty <= 0) {
      await pool.query('DELETE FROM cart_items WHERE user_id = $1 AND product_id = $2', [
        req.user.id,
        req.params.productId,
      ]);
      return res.json({ message: 'Item removed from cart' });
    }

    const prodRes = await pool.query('SELECT name, stock FROM products WHERE id = $1', [req.params.productId]);
    if (prodRes.rows.length === 0) {
      return res.status(404).json({ error: 'Product not found' });
    }
    if (qty > prodRes.rows[0].stock) {
      return res.status(400).json({
        error: `Only ${prodRes.rows[0].stock} unit(s) of ${prodRes.rows[0].name} available`,
      });
    }

    const result = await pool.query(
      `UPDATE cart_items SET quantity = $1
       WHERE user_id = $2 AND product_id = $3
       RETURNING *`,
      [qty, req.user.id, req.params.productId]
    );

    if (result.rows.length === 0) return res.status(404).json({ error: 'Cart item not found' });
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Remove item from cart
router.delete('/:productId', authenticate, async (req, res) => {
  try {
    await pool.query('DELETE FROM cart_items WHERE user_id = $1 AND product_id = $2', [
      req.user.id,
      req.params.productId,
    ]);
    res.json({ message: 'Removed from cart' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
