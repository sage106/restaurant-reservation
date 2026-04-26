const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { pool, initDB } = require('./db');
const { initAI, parseSearchQuery, generateSearchSummary } = require('./ai');

const app = express();
const PORT = process.env.PORT || 3000;

// ── Multer config ──────────────────────────────────────────────
const storage = multer.diskStorage({
    destination(req, file, cb) {
        const dir = file.fieldname === 'menu_image'
            ? path.join(__dirname, 'uploads', 'menu')
            : path.join(__dirname, 'uploads', 'restaurants');
        fs.mkdirSync(dir, { recursive: true });
        cb(null, dir);
    },
    filename(req, file, cb) {
        const unique = Date.now() + '-' + Math.round(Math.random() * 1e6);
        cb(null, unique + path.extname(file.originalname));
    },
});
const upload = multer({ storage, limits: { fileSize: 5 * 1024 * 1024 } });

// ── Middleware ──────────────────────────────────────────────────
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
app.use(
    session({
        secret: 'restaurant-multi-secret-2024',
        resave: false,
        saveUninitialized: false,
        cookie: { maxAge: 24 * 60 * 60 * 1000 },
    })
);

// ── Auth Middleware ────────────────────────────────────────────
function requireAuth(req, res, next) {
    if (!req.session.userId) return res.status(401).json({ error: 'Not authenticated' });
    next();
}
function requireRestaurantAdmin(req, res, next) {
    if (!req.session.userId) return res.status(401).json({ error: 'Not authenticated' });
    if (req.session.role !== 'restaurant_admin') return res.status(403).json({ error: 'Restaurant admin access required' });
    next();
}

// Helper: get the restaurant owned by current user
async function getMyRestaurant(userId) {
    const [rows] = await pool.execute('SELECT * FROM restaurants WHERE owner_id = ?', [userId]);
    return rows[0] || null;
}

// ════════════════════════════════════════════════════════════════
//  AUTH ROUTES
// ════════════════════════════════════════════════════════════════
app.post('/api/register', async (req, res) => {
    try {
        const { name, email, password, role } = req.body;
        if (!name || !email || !password) return res.status(400).json({ error: 'All fields are required' });
        if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });

        const [existing] = await pool.execute('SELECT id FROM users WHERE email = ?', [email]);
        if (existing.length > 0) return res.status(400).json({ error: 'Email already registered' });

        const userRole = role === 'restaurant_admin' ? 'restaurant_admin' : 'customer';
        const hash = bcrypt.hashSync(password, 10);
        const [result] = await pool.execute('INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, ?)', [name, email, hash, userRole]);

        req.session.userId = result.insertId;
        req.session.role = userRole;
        req.session.userName = name;

        res.json({ success: true, user: { id: result.insertId, name, email, role: userRole } });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

app.post('/api/login', async (req, res) => {
    try {
        const { email, password } = req.body;
        if (!email || !password) return res.status(400).json({ error: 'All fields are required' });
        const [rows] = await pool.execute('SELECT * FROM users WHERE email = ?', [email]);
        const user = rows[0];
        if (!user) return res.status(400).json({ error: 'Invalid email or password' });
        if (!bcrypt.compareSync(password, user.password)) return res.status(400).json({ error: 'Invalid email or password' });

        req.session.userId = user.id;
        req.session.role = user.role;
        req.session.userName = user.name;

        res.json({ success: true, user: { id: user.id, name: user.name, email: user.email, role: user.role } });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

app.post('/api/logout', (req, res) => { req.session.destroy(); res.json({ success: true }); });

app.get('/api/me', async (req, res) => {
    if (!req.session.userId) return res.json({ user: null });
    const [rows] = await pool.execute('SELECT id, name, email, role FROM users WHERE id = ?', [req.session.userId]);
    res.json({ user: rows[0] || null });
});

// ════════════════════════════════════════════════════════════════
//  PUBLIC RESTAURANT ROUTES
// ════════════════════════════════════════════════════════════════
app.get('/api/states', async (req, res) => {
    const [rows] = await pool.execute('SELECT DISTINCT state, city FROM restaurants ORDER BY state, city');
    const stateMap = {};
    rows.forEach(r => {
        if (!stateMap[r.state]) stateMap[r.state] = [];
        stateMap[r.state].push(r.city);
    });
    res.json({ states: stateMap });
});

app.get('/api/restaurants', async (req, res) => {
    const { state, city } = req.query;
    let query = `
    SELECT r.*,
      (SELECT COUNT(*) FROM \`tables\` t WHERE t.restaurant_id = r.id) AS table_count,
      (SELECT COUNT(*) FROM menu_items m WHERE m.restaurant_id = r.id) AS menu_count
    FROM restaurants r`;
    const conditions = [];
    const params = [];
    if (state && state !== 'all') {
        conditions.push('r.state = ?');
        params.push(state);
    }
    if (city && city !== 'all') {
        conditions.push('r.city = ?');
        params.push(city);
    }
    if (conditions.length > 0) query += ' WHERE ' + conditions.join(' AND ');
    query += ' ORDER BY r.rating DESC';
    const [restaurants] = await pool.execute(query, params);
    res.json({ restaurants });
});

app.get('/api/restaurants/:id', async (req, res) => {
    const [rows] = await pool.execute('SELECT * FROM restaurants WHERE id = ?', [req.params.id]);
    const restaurant = rows[0];
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found' });

    const [images] = await pool.execute('SELECT * FROM restaurant_images WHERE restaurant_id = ? ORDER BY created_at DESC', [restaurant.id]);
    const [menu] = await pool.execute('SELECT * FROM menu_items WHERE restaurant_id = ? ORDER BY category, name', [restaurant.id]);
    const [tables] = await pool.execute('SELECT * FROM `tables` WHERE restaurant_id = ? ORDER BY capacity', [restaurant.id]);
    const [ownerRows] = await pool.execute('SELECT name FROM users WHERE id = ?', [restaurant.owner_id]);

    res.json({ restaurant, images, menu, tables, ownerName: ownerRows[0]?.name });
});

// ════════════════════════════════════════════════════════════════
//  CUSTOMER ROUTES
// ════════════════════════════════════════════════════════════════
app.get('/api/restaurants/:id/tables/available', requireAuth, async (req, res) => {
    const { date, time_slot, guests } = req.query;
    if (!date || !time_slot) return res.status(400).json({ error: 'Date and time_slot required' });
    const minCapacity = parseInt(guests) || 1;

    const [tables] = await pool.execute(`
    SELECT t.* FROM \`tables\` t
    WHERE t.restaurant_id = ? AND t.capacity >= ?
      AND t.id NOT IN (
        SELECT r.table_id FROM reservations r
        WHERE r.date = ? AND r.time_slot = ? AND r.status != 'cancelled'
      )
    ORDER BY t.capacity
  `, [req.params.id, minCapacity, date, time_slot]);

    res.json({ tables });
});

app.post('/api/restaurants/:id/reservations', requireAuth, async (req, res) => {
    try {
        const restaurantId = parseInt(req.params.id);
        const { table_id, date, time_slot, guests, special_requests } = req.body;
        if (!table_id || !date || !time_slot || !guests) return res.status(400).json({ error: 'All fields are required' });

        const [tableRows] = await pool.execute('SELECT * FROM `tables` WHERE id = ? AND restaurant_id = ?', [table_id, restaurantId]);
        const table = tableRows[0];
        if (!table) return res.status(400).json({ error: 'Table not found' });
        if (parseInt(guests) > table.capacity) return res.status(400).json({ error: `Table capacity is ${table.capacity}` });

        const [conflictRows] = await pool.execute(`SELECT id FROM reservations WHERE table_id = ? AND date = ? AND time_slot = ? AND status != 'cancelled'`, [table_id, date, time_slot]);
        if (conflictRows.length > 0) return res.status(400).json({ error: 'Table already booked for this slot' });

        const [result] = await pool.execute(`INSERT INTO reservations (user_id, restaurant_id, table_id, date, time_slot, guests, special_requests) VALUES (?, ?, ?, ?, ?, ?, ?)`, [
            req.session.userId, restaurantId, table_id, date, time_slot, parseInt(guests), special_requests || ''
        ]);
        res.json({ success: true, reservationId: result.insertId });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

// My reservations (across all restaurants)
app.get('/api/reservations', requireAuth, async (req, res) => {
    const [reservations] = await pool.execute(`
    SELECT r.*, t.name AS table_name, t.capacity AS table_capacity,
           rest.name AS restaurant_name, rest.cuisine AS restaurant_cuisine
    FROM reservations r
    JOIN \`tables\` t ON r.table_id = t.id
    JOIN restaurants rest ON r.restaurant_id = rest.id
    WHERE r.user_id = ?
    ORDER BY r.date DESC, r.time_slot DESC
  `, [req.session.userId]);
    res.json({ reservations });
});

app.patch('/api/reservations/:id', requireAuth, async (req, res) => {
    const [rows] = await pool.execute('SELECT * FROM reservations WHERE id = ? AND user_id = ?', [req.params.id, req.session.userId]);
    const reservation = rows[0];
    if (!reservation) return res.status(404).json({ error: 'Reservation not found' });
    if (reservation.status === 'cancelled') return res.status(400).json({ error: 'Already cancelled' });
    await pool.execute("UPDATE reservations SET status = 'cancelled' WHERE id = ?", [req.params.id]);
    res.json({ success: true });
});

// ════════════════════════════════════════════════════════════════
//  RESTAURANT ADMIN ROUTES
// ════════════════════════════════════════════════════════════════

// Create restaurant
app.post('/api/admin/restaurant', requireRestaurantAdmin, upload.single('cover_image'), async (req, res) => {
    try {
        const existing = await getMyRestaurant(req.session.userId);
        if (existing) return res.status(400).json({ error: 'You already have a restaurant. Edit it instead.' });

        const { name, cuisine, description, address, city, state, phone, price_range } = req.body;
        if (!name || !cuisine) return res.status(400).json({ error: 'Name and cuisine are required' });

        const coverPath = req.file ? '/uploads/restaurants/' + req.file.filename : null;
        const [result] = await pool.execute(`INSERT INTO restaurants (owner_id, name, cuisine, description, address, city, state, phone, price_range, cover_image) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
            req.session.userId, name, cuisine, description || '', address || '', city || 'Mumbai', state || 'Maharashtra', phone || '', price_range || '₹₹', coverPath
        ]);
        res.json({ success: true, restaurantId: result.insertId });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

// Get my restaurant
app.get('/api/admin/restaurant', requireRestaurantAdmin, async (req, res) => {
    const restaurant = await getMyRestaurant(req.session.userId);
    if (!restaurant) return res.json({ restaurant: null });
    const [images] = await pool.execute('SELECT * FROM restaurant_images WHERE restaurant_id = ?', [restaurant.id]);
    const [menu] = await pool.execute('SELECT * FROM menu_items WHERE restaurant_id = ? ORDER BY category, name', [restaurant.id]);
    const [tables] = await pool.execute('SELECT * FROM `tables` WHERE restaurant_id = ? ORDER BY capacity', [restaurant.id]);
    res.json({ restaurant, images, menu, tables });
});

// Update restaurant profile
app.put('/api/admin/restaurant', requireRestaurantAdmin, upload.single('cover_image'), async (req, res) => {
    try {
        const restaurant = await getMyRestaurant(req.session.userId);
        if (!restaurant) return res.status(404).json({ error: 'Create a restaurant first' });

        const { name, cuisine, description, address, city, state, phone, price_range } = req.body;
        const coverPath = req.file ? '/uploads/restaurants/' + req.file.filename : restaurant.cover_image;

        await pool.execute(`UPDATE restaurants SET name=?, cuisine=?, description=?, address=?, city=?, state=?, phone=?, price_range=?, cover_image=? WHERE id=?`, [
            name || restaurant.name, cuisine || restaurant.cuisine, description ?? restaurant.description,
            address ?? restaurant.address, city ?? restaurant.city, state ?? restaurant.state, phone ?? restaurant.phone, price_range || restaurant.price_range,
            coverPath, restaurant.id
        ]);
        res.json({ success: true });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

// Upload gallery images
app.post('/api/admin/restaurant/images', requireRestaurantAdmin, upload.array('images', 10), async (req, res) => {
    try {
        const restaurant = await getMyRestaurant(req.session.userId);
        if (!restaurant) return res.status(404).json({ error: 'Create a restaurant first' });

        const results = [];
        for (const file of req.files) {
            const imgPath = '/uploads/restaurants/' + file.filename;
            const [r] = await pool.execute('INSERT INTO restaurant_images (restaurant_id, image_path, caption) VALUES (?, ?, ?)', [restaurant.id, imgPath, '']);
            results.push({ id: r.insertId, image_path: imgPath });
        }
        res.json({ success: true, images: results });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

// Delete image
app.delete('/api/admin/restaurant/images/:id', requireRestaurantAdmin, async (req, res) => {
    const restaurant = await getMyRestaurant(req.session.userId);
    if (!restaurant) return res.status(404).json({ error: 'No restaurant' });
    const [imgRows] = await pool.execute('SELECT * FROM restaurant_images WHERE id = ? AND restaurant_id = ?', [req.params.id, restaurant.id]);
    const img = imgRows[0];
    if (!img) return res.status(404).json({ error: 'Image not found' });
    await pool.execute('DELETE FROM restaurant_images WHERE id = ?', [req.params.id]);
    // Delete file
    const filePath = path.join(__dirname, img.image_path);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    res.json({ success: true });
});

// ── Menu CRUD ──────────────────────────────────────────────────
app.post('/api/admin/menu', requireRestaurantAdmin, upload.single('menu_image'), async (req, res) => {
    try {
        const restaurant = await getMyRestaurant(req.session.userId);
        if (!restaurant) return res.status(404).json({ error: 'Create a restaurant first' });
        const { name, description, price, category } = req.body;
        if (!name || !price || !category) return res.status(400).json({ error: 'Name, price, and category required' });
        const imgPath = req.file ? '/uploads/menu/' + req.file.filename : null;
        const [r] = await pool.execute('INSERT INTO menu_items (restaurant_id, name, description, price, category, image_path) VALUES (?,?,?,?,?,?)', [
            restaurant.id, name, description || '', parseFloat(price), category, imgPath
        ]);
        res.json({ success: true, id: r.insertId });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

app.delete('/api/admin/menu/:id', requireRestaurantAdmin, async (req, res) => {
    const restaurant = await getMyRestaurant(req.session.userId);
    if (!restaurant) return res.status(404).json({ error: 'No restaurant' });
    const [itemRows] = await pool.execute('SELECT * FROM menu_items WHERE id = ? AND restaurant_id = ?', [req.params.id, restaurant.id]);
    if (itemRows.length === 0) return res.status(404).json({ error: 'Menu item not found' });
    await pool.execute('DELETE FROM menu_items WHERE id = ?', [req.params.id]);
    res.json({ success: true });
});

// ── Tables CRUD ────────────────────────────────────────────────
app.post('/api/admin/tables', requireRestaurantAdmin, async (req, res) => {
    try {
        const restaurant = await getMyRestaurant(req.session.userId);
        if (!restaurant) return res.status(404).json({ error: 'Create a restaurant first' });
        const { name, capacity, description } = req.body;
        if (!name || !capacity) return res.status(400).json({ error: 'Name and capacity required' });
        const [r] = await pool.execute('INSERT INTO `tables` (restaurant_id, name, capacity, description) VALUES (?,?,?,?)', [
            restaurant.id, name, parseInt(capacity), description || ''
        ]);
        res.json({ success: true, id: r.insertId });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

app.delete('/api/admin/tables/:id', requireRestaurantAdmin, async (req, res) => {
    const restaurant = await getMyRestaurant(req.session.userId);
    if (!restaurant) return res.status(404).json({ error: 'No restaurant' });
    const [tableRows] = await pool.execute('SELECT * FROM `tables` WHERE id = ? AND restaurant_id = ?', [req.params.id, restaurant.id]);
    if (tableRows.length === 0) return res.status(404).json({ error: 'Table not found' });
    await pool.execute('DELETE FROM `tables` WHERE id = ?', [req.params.id]);
    res.json({ success: true });
});

// ── Admin Reservations ─────────────────────────────────────────
app.get('/api/admin/reservations', requireRestaurantAdmin, async (req, res) => {
    const restaurant = await getMyRestaurant(req.session.userId);
    if (!restaurant) return res.json({ reservations: [] });

    const { date, status } = req.query;
    let query = `
    SELECT r.*, t.name AS table_name, t.capacity AS table_capacity,
           u.name AS customer_name, u.email AS customer_email
    FROM reservations r
    JOIN \`tables\` t ON r.table_id = t.id
    JOIN users u ON r.user_id = u.id
    WHERE r.restaurant_id = ?
  `;
    const params = [restaurant.id];
    if (date) { query += ' AND r.date = ?'; params.push(date); }
    if (status && status !== 'all') { query += ' AND r.status = ?'; params.push(status); }
    query += ' ORDER BY r.date DESC, r.time_slot DESC';

    const [reservations] = await pool.execute(query, params);
    res.json({ reservations });
});

app.patch('/api/admin/reservations/:id', requireRestaurantAdmin, async (req, res) => {
    const restaurant = await getMyRestaurant(req.session.userId);
    if (!restaurant) return res.status(404).json({ error: 'No restaurant' });
    const { status } = req.body;
    if (!['confirmed', 'cancelled', 'pending'].includes(status)) return res.status(400).json({ error: 'Invalid status' });
    const [rows] = await pool.execute('SELECT * FROM reservations WHERE id = ? AND restaurant_id = ?', [req.params.id, restaurant.id]);
    if (rows.length === 0) return res.status(404).json({ error: 'Reservation not found' });
    await pool.execute('UPDATE reservations SET status = ? WHERE id = ?', [status, req.params.id]);
    res.json({ success: true });
});

app.get('/api/admin/stats', requireRestaurantAdmin, async (req, res) => {
    const restaurant = await getMyRestaurant(req.session.userId);
    if (!restaurant) return res.json({ stats: {} });
    const rid = restaurant.id;
    const today = new Date().toISOString().split('T')[0];

    const [[totalRes]] = await pool.execute('SELECT COUNT(*) AS c FROM reservations WHERE restaurant_id=?', [rid]);
    const [[todayRes]] = await pool.execute('SELECT COUNT(*) AS c FROM reservations WHERE restaurant_id=? AND date=?', [rid, today]);
    const [[pendingRes]] = await pool.execute("SELECT COUNT(*) AS c FROM reservations WHERE restaurant_id=? AND status='pending'", [rid]);
    const [[confirmedRes]] = await pool.execute("SELECT COUNT(*) AS c FROM reservations WHERE restaurant_id=? AND status='confirmed'", [rid]);
    const [[totalTables]] = await pool.execute('SELECT COUNT(*) AS c FROM `tables` WHERE restaurant_id=?', [rid]);
    const [[menuItems]] = await pool.execute('SELECT COUNT(*) AS c FROM menu_items WHERE restaurant_id=?', [rid]);

    res.json({
        stats: {
            totalReservations: totalRes.c,
            todayReservations: todayRes.c,
            pendingReservations: pendingRes.c,
            confirmedReservations: confirmedRes.c,
            totalTables: totalTables.c,
            menuItems: menuItems.c,
        }
    });
});

// ════════════════════════════════════════════════════════════════
//  SMART SEARCH (Gemini-powered)
// ════════════════════════════════════════════════════════════════
app.get('/api/smart-search', requireAuth, async (req, res) => {
    try {
        const { q } = req.query;
        if (!q || q.trim().length < 2) return res.json({ restaurants: [], summary: '', filters: {} });

        // Gather available data for AI context
        const [cuisineRows] = await pool.execute('SELECT DISTINCT cuisine FROM restaurants');
        const [cityRows] = await pool.execute('SELECT DISTINCT city FROM restaurants');
        const [stateRows] = await pool.execute('SELECT DISTINCT state FROM restaurants');
        const availableData = {
            cuisines: cuisineRows.map(r => r.cuisine),
            cities: cityRows.map(r => r.city),
            states: stateRows.map(r => r.state)
        };

        // Parse query with AI
        const filters = await parseSearchQuery(q.trim(), availableData);

        // Build dynamic SQL
        let query = `
            SELECT r.*,
              (SELECT COUNT(*) FROM \`tables\` t WHERE t.restaurant_id = r.id) AS table_count,
              (SELECT COUNT(*) FROM menu_items m WHERE m.restaurant_id = r.id) AS menu_count
            FROM restaurants r`;
        const conditions = [];
        const params = [];

        if (filters.cuisine) { conditions.push('r.cuisine = ?'); params.push(filters.cuisine); }
        if (filters.city) { conditions.push('r.city = ?'); params.push(filters.city); }
        if (filters.state) { conditions.push('r.state = ?'); params.push(filters.state); }
        if (filters.priceRange) { conditions.push('r.price_range = ?'); params.push(filters.priceRange); }
        if (filters.minRating) { conditions.push('r.rating >= ?'); params.push(filters.minRating); }

        if (conditions.length > 0) query += ' WHERE ' + conditions.join(' AND ');

        // Sorting
        if (filters.sortBy === 'rating') query += ' ORDER BY r.rating DESC';
        else if (filters.sortBy === 'price_low') query += ' ORDER BY r.price_range ASC';
        else if (filters.sortBy === 'price_high') query += ' ORDER BY r.price_range DESC';
        else query += ' ORDER BY r.rating DESC';

        let [restaurants] = await pool.execute(query, params);

        // If keywords present, also filter by menu items
        if (filters.keywords && filters.keywords.length > 0) {
            const keywordConditions = filters.keywords.map(() => 'm.name LIKE ? OR m.description LIKE ?');
            const keywordParams = [];
            filters.keywords.forEach(kw => { keywordParams.push(`%${kw}%`, `%${kw}%`); });

            const [menuMatches] = await pool.execute(
                `SELECT DISTINCT m.restaurant_id FROM menu_items m WHERE ${keywordConditions.join(' OR ')}`,
                keywordParams
            );
            const menuRestIds = new Set(menuMatches.map(r => r.restaurant_id));

            // If we had no location/cuisine filters, use menu matches only
            if (conditions.length === 0) {
                restaurants = restaurants.filter(r => menuRestIds.has(r.id));
            } else {
                // Boost menu-matching restaurants to top
                restaurants.sort((a, b) => {
                    const aMatch = menuRestIds.has(a.id) ? 1 : 0;
                    const bMatch = menuRestIds.has(b.id) ? 1 : 0;
                    return bMatch - aMatch || b.rating - a.rating;
                });
            }

            // If maxPrice filter, check menu items
            if (filters.maxPrice) {
                const [affordableRests] = await pool.execute(
                    `SELECT DISTINCT restaurant_id FROM menu_items WHERE price <= ?`,
                    [filters.maxPrice]
                );
                const affordableIds = new Set(affordableRests.map(r => r.restaurant_id));
                restaurants = restaurants.filter(r => affordableIds.has(r.id));
            }
        }

        const summary = await generateSearchSummary(q, filters, restaurants.length);
        res.json({ restaurants, filters, summary });
    } catch (err) {
        console.error('Smart search error:', err);
        res.status(500).json({ error: 'Search failed' });
    }
});

// ════════════════════════════════════════════════════════════════
//  RECOMMENDATIONS ENGINE
// ════════════════════════════════════════════════════════════════
app.get('/api/recommendations/popular', requireAuth, async (req, res) => {
    try {
        // Most booked restaurants this week
        const [popular] = await pool.execute(`
            SELECT r.*, COUNT(res.id) AS booking_count,
              (SELECT COUNT(*) FROM \`tables\` t WHERE t.restaurant_id = r.id) AS table_count,
              (SELECT COUNT(*) FROM menu_items m WHERE m.restaurant_id = r.id) AS menu_count
            FROM restaurants r
            LEFT JOIN reservations res ON res.restaurant_id = r.id
              AND res.created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)
              AND res.status != 'cancelled'
            GROUP BY r.id
            ORDER BY booking_count DESC, r.rating DESC
            LIMIT 6
        `);
        res.json({ restaurants: popular });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

app.get('/api/recommendations/for-you', requireAuth, async (req, res) => {
    try {
        const userId = req.session.userId;
        // Analyze user's past bookings for cuisine + city preferences
        const [history] = await pool.execute(`
            SELECT r.cuisine, r.city, r.state, r.price_range, COUNT(*) AS cnt
            FROM reservations res
            JOIN restaurants r ON res.restaurant_id = r.id
            WHERE res.user_id = ? AND res.status != 'cancelled'
            GROUP BY r.cuisine, r.city, r.state, r.price_range
            ORDER BY cnt DESC
            LIMIT 3
        `, [userId]);

        if (history.length === 0) {
            // No history — return top-rated restaurants
            const [topRated] = await pool.execute(`
                SELECT r.*,
                  (SELECT COUNT(*) FROM \`tables\` t WHERE t.restaurant_id = r.id) AS table_count,
                  (SELECT COUNT(*) FROM menu_items m WHERE m.restaurant_id = r.id) AS menu_count
                FROM restaurants r ORDER BY r.rating DESC LIMIT 4
            `);
            return res.json({ restaurants: topRated, basedOn: 'top_rated' });
        }

        // Build preferences
        const favCuisines = [...new Set(history.map(h => h.cuisine))];
        const favCities = [...new Set(history.map(h => h.city))];

        // Find restaurants matching preferences that user hasn't visited
        const cuisinePlaceholders = favCuisines.map(() => '?').join(',');
        const [recommended] = await pool.execute(`
            SELECT r.*,
              (SELECT COUNT(*) FROM \`tables\` t WHERE t.restaurant_id = r.id) AS table_count,
              (SELECT COUNT(*) FROM menu_items m WHERE m.restaurant_id = r.id) AS menu_count
            FROM restaurants r
            WHERE r.cuisine IN (${cuisinePlaceholders})
              AND r.id NOT IN (
                SELECT DISTINCT restaurant_id FROM reservations WHERE user_id = ?
              )
            ORDER BY r.rating DESC
            LIMIT 4
        `, [...favCuisines, userId]);

        res.json({
            restaurants: recommended.length > 0 ? recommended : (await pool.execute(
                `SELECT r.*, (SELECT COUNT(*) FROM \`tables\` t WHERE t.restaurant_id = r.id) AS table_count,
                 (SELECT COUNT(*) FROM menu_items m WHERE m.restaurant_id = r.id) AS menu_count
                 FROM restaurants r ORDER BY r.rating DESC LIMIT 4`
            ))[0],
            basedOn: recommended.length > 0 ? 'preferences' : 'top_rated',
            preferences: { cuisines: favCuisines, cities: favCities }
        });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

app.get('/api/recommendations/similar/:id', requireAuth, async (req, res) => {
    try {
        const [rows] = await pool.execute('SELECT * FROM restaurants WHERE id = ?', [req.params.id]);
        const restaurant = rows[0];
        if (!restaurant) return res.json({ restaurants: [] });

        const [similar] = await pool.execute(`
            SELECT r.*,
              (SELECT COUNT(*) FROM \`tables\` t WHERE t.restaurant_id = r.id) AS table_count,
              (SELECT COUNT(*) FROM menu_items m WHERE m.restaurant_id = r.id) AS menu_count
            FROM restaurants r
            WHERE r.id != ?
              AND (r.cuisine = ? OR r.city = ? OR r.price_range = ?)
            ORDER BY
              (CASE WHEN r.cuisine = ? THEN 3 ELSE 0 END +
               CASE WHEN r.city = ? THEN 2 ELSE 0 END +
               CASE WHEN r.price_range = ? THEN 1 ELSE 0 END) DESC,
              r.rating DESC
            LIMIT 4
        `, [restaurant.id, restaurant.cuisine, restaurant.city, restaurant.price_range,
            restaurant.cuisine, restaurant.city, restaurant.price_range]);

        res.json({ restaurants: similar });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

app.get('/api/recommendations/trending-cuisines', requireAuth, async (req, res) => {
    try {
        const [trending] = await pool.execute(`
            SELECT r.cuisine, COUNT(res.id) AS booking_count,
              ROUND(AVG(r.rating), 1) AS avg_rating,
              COUNT(DISTINCT r.id) AS restaurant_count
            FROM restaurants r
            LEFT JOIN reservations res ON res.restaurant_id = r.id
              AND res.created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)
              AND res.status != 'cancelled'
            GROUP BY r.cuisine
            ORDER BY booking_count DESC
            LIMIT 6
        `);
        res.json({ cuisines: trending });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

// ════════════════════════════════════════════════════════════════
//  SMART ANALYTICS (Admin)
// ════════════════════════════════════════════════════════════════
app.get('/api/admin/analytics/peak-hours', requireRestaurantAdmin, async (req, res) => {
    const restaurant = await getMyRestaurant(req.session.userId);
    if (!restaurant) return res.json({ data: [] });
    try {
        const [rows] = await pool.execute(`
            SELECT time_slot, COUNT(*) AS count
            FROM reservations
            WHERE restaurant_id = ? AND status != 'cancelled'
            GROUP BY time_slot
            ORDER BY count DESC
        `, [restaurant.id]);
        res.json({ data: rows });
    } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

app.get('/api/admin/analytics/daily-trend', requireRestaurantAdmin, async (req, res) => {
    const restaurant = await getMyRestaurant(req.session.userId);
    if (!restaurant) return res.json({ data: [] });
    const days = parseInt(req.query.days) || 30;
    try {
        const [rows] = await pool.execute(`
            SELECT date, COUNT(*) AS count,
              SUM(CASE WHEN status = 'confirmed' THEN 1 ELSE 0 END) AS confirmed,
              SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled,
              SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending
            FROM reservations
            WHERE restaurant_id = ? AND date >= DATE_SUB(CURDATE(), INTERVAL ? DAY)
            GROUP BY date
            ORDER BY date ASC
        `, [restaurant.id, days]);
        res.json({ data: rows });
    } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

app.get('/api/admin/analytics/popular-tables', requireRestaurantAdmin, async (req, res) => {
    const restaurant = await getMyRestaurant(req.session.userId);
    if (!restaurant) return res.json({ data: [] });
    try {
        const [rows] = await pool.execute(`
            SELECT t.name, t.capacity, COUNT(res.id) AS bookings,
              SUM(CASE WHEN res.status = 'confirmed' THEN 1 ELSE 0 END) AS confirmed_bookings
            FROM \`tables\` t
            LEFT JOIN reservations res ON res.table_id = t.id AND res.status != 'cancelled'
            WHERE t.restaurant_id = ?
            GROUP BY t.id, t.name, t.capacity
            ORDER BY bookings DESC
        `, [restaurant.id]);
        res.json({ data: rows });
    } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

app.get('/api/admin/analytics/guest-distribution', requireRestaurantAdmin, async (req, res) => {
    const restaurant = await getMyRestaurant(req.session.userId);
    if (!restaurant) return res.json({ data: [] });
    try {
        const [rows] = await pool.execute(`
            SELECT guests, COUNT(*) AS count
            FROM reservations
            WHERE restaurant_id = ? AND status != 'cancelled'
            GROUP BY guests
            ORDER BY guests ASC
        `, [restaurant.id]);
        res.json({ data: rows });
    } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

app.get('/api/admin/analytics/customer-insights', requireRestaurantAdmin, async (req, res) => {
    const restaurant = await getMyRestaurant(req.session.userId);
    if (!restaurant) return res.json({ data: {} });
    try {
        const [[totalCustomers]] = await pool.execute(
            `SELECT COUNT(DISTINCT user_id) AS c FROM reservations WHERE restaurant_id = ? AND status != 'cancelled'`,
            [restaurant.id]
        );
        const [[repeatCustomers]] = await pool.execute(
            `SELECT COUNT(*) AS c FROM (SELECT user_id FROM reservations WHERE restaurant_id = ? AND status != 'cancelled' GROUP BY user_id HAVING COUNT(*) > 1) AS sub`,
            [restaurant.id]
        );
        const [[cancelRate]] = await pool.execute(
            `SELECT ROUND(SUM(CASE WHEN status='cancelled' THEN 1 ELSE 0 END) * 100.0 / NULLIF(COUNT(*),0), 1) AS rate FROM reservations WHERE restaurant_id = ?`,
            [restaurant.id]
        );
        const [[avgGuests]] = await pool.execute(
            `SELECT ROUND(AVG(guests), 1) AS avg_guests FROM reservations WHERE restaurant_id = ? AND status != 'cancelled'`,
            [restaurant.id]
        );

        res.json({
            data: {
                totalCustomers: totalCustomers.c,
                repeatCustomers: repeatCustomers.c,
                cancellationRate: cancelRate.rate || 0,
                avgPartySize: avgGuests.avg_guests || 0,
                retentionRate: totalCustomers.c > 0
                    ? Math.round((repeatCustomers.c / totalCustomers.c) * 100)
                    : 0
            }
        });
    } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

app.get('/api/admin/analytics/weekly-heatmap', requireRestaurantAdmin, async (req, res) => {
    const restaurant = await getMyRestaurant(req.session.userId);
    if (!restaurant) return res.json({ data: [] });
    try {
        const [rows] = await pool.execute(`
            SELECT DAYOFWEEK(date) AS day_of_week, time_slot, COUNT(*) AS count
            FROM reservations
            WHERE restaurant_id = ? AND status != 'cancelled'
            GROUP BY DAYOFWEEK(date), time_slot
            ORDER BY day_of_week, time_slot
        `, [restaurant.id]);
        res.json({ data: rows });
    } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

// ── Page Routes ────────────────────────────────────────────────
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.get('/register', (req, res) => res.sendFile(path.join(__dirname, 'public', 'register.html')));
app.get('/restaurants', (req, res) => res.sendFile(path.join(__dirname, 'public', 'restaurants.html')));
app.get('/restaurant/:id', (req, res) => res.sendFile(path.join(__dirname, 'public', 'restaurant.html')));
app.get('/my-reservations', (req, res) => res.sendFile(path.join(__dirname, 'public', 'my-reservations.html')));
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));

// ── Start Server (after DB init) ──────────────────────────────
async function start() {
    try {
        await initDB();
        initAI();
        app.listen(PORT, () => {
            console.log(`\n🍽️  Multi-Restaurant System running at http://localhost:${PORT}`);
            console.log(`📦 Database: MySQL (${process.env.DB_HOST || 'localhost'}:${process.env.DB_PORT || 3306}/${process.env.DB_NAME || 'restaurant_reservation'})`);
            console.log(`🧠 Smart features: Search, Recommendations, Analytics\n`);
        });
    } catch (err) {
        console.error('❌ Failed to start server:', err.message);
        process.exit(1);
    }
}

start();
