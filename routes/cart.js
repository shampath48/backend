const express = require('express');
const pool = require('../config/db');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

// Get user's cart
router.get('/', authenticate, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT c.id AS cart_item_id, c.quantity, p.id AS product_id, p.name, p.price, p.image_url, p.category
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
    if (!productId || quantity < 1) {
      return res.status(400).json({ error: 'Valid productId and quantity are required' });
    }

    await pool.query(
      `INSERT INTO cart_items (user_id, product_id, quantity)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id, product_id)
       DO UPDATE SET quantity = cart_items.quantity + EXCLUDED.quantity`,
      [req.user.id, productId, Number(quantity)]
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

    if (qty <= 0) {
      await pool.query('DELETE FROM cart_items WHERE user_id = $1 AND product_id = $2', [
        req.user.id,
        req.params.productId,
      ]);
      return res.json({ message: 'Item removed from cart' });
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