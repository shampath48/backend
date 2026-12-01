const express = require('express');
const crypto = require('crypto');
const Razorpay = require('razorpay');
const pool = require('../config/db');
const { authenticate, authorizeRoles } = require('../middleware/auth');

const router = express.Router();

function getRazorpayClient() {
  if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
    const err = new Error('Razorpay credentials are not configured on the server');
    err.status = 500;
    throw err;
  }
  return new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET,
  });
}

// 1. Create Razorpay Order from backend cart totals
router.post('/create-razorpay-order', authenticate, async (req, res) => {
  try {
    const cartRes = await pool.query(
      `SELECT c.quantity, p.name, p.price, p.stock
       FROM cart_items c
       JOIN products p ON c.product_id = p.id
       WHERE c.user_id = $1`,
      [req.user.id]
    );

    if (cartRes.rows.length === 0) {
      return res.status(400).json({ error: 'Your cart is empty' });
    }

    for (const item of cartRes.rows) {
      if (item.quantity > item.stock) {
        return res.status(400).json({
          error: `Insufficient stock for ${item.name} (${item.stock} available)`,
        });
      }
    }

    const totalAmount = cartRes.rows.reduce(
      (sum, item) => sum + Number(item.price) * item.quantity,
      0
    );

    const razorpay = getRazorpayClient();
    const rzpOrder = await razorpay.orders.create({
      amount: Math.round(totalAmount * 100), // paise
      currency: 'INR',
      receipt: `rcpt_${req.user.id}_${Date.now()}`,
    });

    res.json({
      orderId: rzpOrder.id,
      amount: rzpOrder.amount,
      currency: rzpOrder.currency,
      keyId: process.env.RAZORPAY_KEY_ID,
    });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

// 2. Verify Razorpay Signature & Create Order + Decrement Stock + Clear Cart
router.post('/verify-payment', authenticate, async (req, res) => {
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;

  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    return res.status(400).json({ error: 'Missing payment verification fields' });
  }

  if (!process.env.RAZORPAY_KEY_SECRET) {
    return res.status(500).json({ error: 'Razorpay credentials are not configured on the server' });
  }

  const expectedSignature = crypto
    .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
    .update(`${razorpay_order_id}|${razorpay_payment_id}`)
    .digest('hex');

  const expectedBuf = Buffer.from(expectedSignature, 'utf8');
  const receivedBuf = Buffer.from(String(razorpay_signature), 'utf8');
  if (
    expectedBuf.length !== receivedBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, receivedBuf)
  ) {
    return res.status(400).json({ error: 'Payment signature verification failed' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const cartRes = await client.query(
      `SELECT c.product_id, c.quantity, p.name, p.price, p.stock, p.seller_id
       FROM cart_items c
       JOIN products p ON c.product_id = p.id
       WHERE c.user_id = $1
       FOR UPDATE OF p`,
      [req.user.id]
    );

    if (cartRes.rows.length === 0) {
      const err = new Error('Cart is empty');
      err.status = 400;
      throw err;
    }

    for (const item of cartRes.rows) {
      if (item.quantity > item.stock) {
        const err = new Error(`Insufficient stock for ${item.name} (${item.stock} available)`);
        err.status = 400;
        throw err;
      }
    }

    const totalAmount = cartRes.rows.reduce(
      (sum, item) => sum + Number(item.price) * item.quantity,
      0
    );

    const orderRes = await client.query(
      `INSERT INTO orders (user_id, total_amount, status, razorpay_order_id, razorpay_payment_id)
       VALUES ($1, $2, 'paid', $3, $4)
       RETURNING *`,
      [req.user.id, totalAmount, razorpay_order_id, razorpay_payment_id]
    );
    const order = orderRes.rows[0];

    for (const item of cartRes.rows) {
      await client.query(
        `INSERT INTO order_items (order_id, product_id, seller_id, product_name, quantity, price_at_purchase)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [order.id, item.product_id, item.seller_id, item.name, item.quantity, item.price]
      );

      await client.query(
        `UPDATE products SET stock = stock - $1 WHERE id = $2`,
        [item.quantity, item.product_id]
      );
    }

    await client.query('DELETE FROM cart_items WHERE user_id = $1', [req.user.id]);
    await client.query('COMMIT');

    res.status(201).json({ message: 'Order verified and placed successfully', order });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.code === '23505') {
      return res.status(409).json({ error: 'Order for this payment has already been placed' });
    }
    res.status(err.status || 500).json({ error: err.message });
  } finally {
    client.release();
  }
});

// 3. User: View own order history
router.get('/my', authenticate, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT o.*,
              COALESCE(
                json_agg(
                  json_build_object(
                    'product_name', oi.product_name,
                    'quantity', oi.quantity,
                    'price', oi.price_at_purchase
                  )
                ) FILTER (WHERE oi.id IS NOT NULL),
                '[]'
              ) AS items
       FROM orders o
       LEFT JOIN order_items oi ON o.id = oi.order_id
       WHERE o.user_id = $1
       GROUP BY o.id
       ORDER BY o.created_at DESC`,
      [req.user.id]
    );
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 4. Sales Person / Admin: View orders containing their own products
router.get('/sales', authenticate, authorizeRoles('sales_person', 'admin'), async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT o.id AS order_id, o.status, o.created_at, u.name AS buyer_name, u.email AS buyer_email,
              oi.product_name, oi.quantity, oi.price_at_purchase
       FROM order_items oi
       JOIN orders o ON oi.order_id = o.id
       LEFT JOIN users u ON o.user_id = u.id
       WHERE oi.seller_id = $1
       ORDER BY o.created_at DESC`,
      [req.user.id]
    );
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 5. Admin: View all orders + stats summary
router.get('/admin/all', authenticate, authorizeRoles('admin'), async (req, res) => {
  try {
    const ordersRes = await pool.query(
      `SELECT o.*, u.name AS buyer_name, u.email AS buyer_email,
              COALESCE(
                json_agg(
                  json_build_object(
                    'product_name', oi.product_name,
                    'quantity', oi.quantity,
                    'price', oi.price_at_purchase
                  )
                ) FILTER (WHERE oi.id IS NOT NULL),
                '[]'
              ) AS items
       FROM orders o
       LEFT JOIN users u ON o.user_id = u.id
       LEFT JOIN order_items oi ON o.id = oi.order_id
       GROUP BY o.id, u.name, u.email
       ORDER BY o.created_at DESC`
    );

    const statsRes = await pool.query(
      `SELECT
         (SELECT COUNT(*)::int FROM orders) AS total_orders,
         (SELECT COALESCE(SUM(total_amount), 0) FROM orders WHERE status != 'cancelled') AS total_revenue,
         (SELECT COUNT(*)::int FROM products) AS total_products,
         (SELECT COUNT(*)::int FROM users) AS total_users`
    );

    res.json({ orders: ordersRes.rows, stats: statsRes.rows[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 6. Admin: Update order status
router.patch('/:id/status', authenticate, authorizeRoles('admin'), async (req, res) => {
  try {
    const { status } = req.body;
    const allowed = ['paid', 'processing', 'shipped', 'delivered', 'cancelled'];
    if (!allowed.includes(status)) {
      return res.status(400).json({ error: 'Invalid order status' });
    }

    const updated = await pool.query(
      'UPDATE orders SET status = $1 WHERE id = $2 RETURNING *',
      [status, req.params.id]
    );
    if (updated.rows.length === 0) return res.status(404).json({ error: 'Order not found' });

    res.json(updated.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
