require('dotenv').config();
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');

const pool = mysql.createPool({
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'restaurant_reservation',
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
});

// ── Create Tables ──────────────────────────────────────────────
async function createTables() {
    const conn = await pool.getConnection();
    try {
        await conn.execute(`
      CREATE TABLE IF NOT EXISTS users (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        email VARCHAR(255) UNIQUE NOT NULL,
        password VARCHAR(255) NOT NULL,
        role VARCHAR(50) NOT NULL DEFAULT 'customer',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

        await conn.execute(`
      CREATE TABLE IF NOT EXISTS restaurants (
        id INT AUTO_INCREMENT PRIMARY KEY,
        owner_id INT NOT NULL,
        name VARCHAR(255) NOT NULL,
        cuisine VARCHAR(255) NOT NULL,
        description TEXT,
        address VARCHAR(500),
        city VARCHAR(255) NOT NULL DEFAULT 'Mumbai',
        state VARCHAR(255) NOT NULL DEFAULT 'Maharashtra',
        phone VARCHAR(50),
        rating FLOAT DEFAULT 4.5,
        price_range VARCHAR(20) DEFAULT '₹₹',
        cover_image VARCHAR(500),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (owner_id) REFERENCES users(id)
      )
    `);

        await conn.execute(`
      CREATE TABLE IF NOT EXISTS restaurant_images (
        id INT AUTO_INCREMENT PRIMARY KEY,
        restaurant_id INT NOT NULL,
        image_path VARCHAR(500) NOT NULL,
        caption VARCHAR(500),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
      )
    `);

        await conn.execute(`
      CREATE TABLE IF NOT EXISTS menu_items (
        id INT AUTO_INCREMENT PRIMARY KEY,
        restaurant_id INT NOT NULL,
        name VARCHAR(255) NOT NULL,
        description TEXT,
        price DECIMAL(10,2) NOT NULL,
        category VARCHAR(100) NOT NULL DEFAULT 'Mains',
        image_path VARCHAR(500),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
      )
    `);

        await conn.execute(`
      CREATE TABLE IF NOT EXISTS \`tables\` (
        id INT AUTO_INCREMENT PRIMARY KEY,
        restaurant_id INT NOT NULL,
        name VARCHAR(255) NOT NULL,
        capacity INT NOT NULL,
        description TEXT,
        FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
      )
    `);

        await conn.execute(`
      CREATE TABLE IF NOT EXISTS reservations (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        restaurant_id INT NOT NULL,
        table_id INT NOT NULL,
        date VARCHAR(20) NOT NULL,
        time_slot VARCHAR(50) NOT NULL,
        guests INT NOT NULL,
        status VARCHAR(50) NOT NULL DEFAULT 'pending',
        special_requests TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id),
        FOREIGN KEY (restaurant_id) REFERENCES restaurants(id),
        FOREIGN KEY (table_id) REFERENCES \`tables\`(id)
      )
    `);

        console.log('✔ Tables created');
    } finally {
        conn.release();
    }
}

// ── Seed Data ──────────────────────────────────────────────────
async function seed() {
    const conn = await pool.getConnection();
    try {
        const owners = [
            { name: 'Vikram Malhotra', email: 'vikram@punjabigrill.com', password: 'admin123' },
            { name: 'Priya Iyer', email: 'priya@dosaplaza.com', password: 'admin123' },
            { name: 'Arjun Kapoor', email: 'arjun@royaldarbar.com', password: 'admin123' },
            { name: 'Meera Nair', email: 'meera@keralakitchen.com', password: 'admin123' },
            { name: 'Rajesh Patel', email: 'rajesh@gujaratthali.com', password: 'admin123' },
            { name: 'Ananya Sen', email: 'ananya@banglarasoi.com', password: 'admin123' },
            { name: 'Suresh Reddy', email: 'suresh@hyderabadhouse.com', password: 'admin123' },
            { name: 'Kavitha Menon', email: 'kavitha@chettinadpalace.com', password: 'admin123' },
            { name: 'Amit Singh', email: 'amit@jaipurmahal.com', password: 'admin123' },
            { name: 'Preeti Sharma', email: 'preeti@himachalidhaba.com', password: 'admin123' },
            { name: 'Rohan Deshmukh', email: 'rohan@punerimisal.com', password: 'admin123' },
            { name: 'Deepa Pillai', email: 'deepa@madrastiffin.com', password: 'admin123' },
        ];

        const ownerIds = [];
        for (const o of owners) {
            const [rows] = await conn.execute('SELECT id FROM users WHERE email = ?', [o.email]);
            if (rows.length === 0) {
                const hash = bcrypt.hashSync(o.password, 10);
                const [result] = await conn.execute(
                    'INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, ?)',
                    [o.name, o.email, hash, 'restaurant_admin']
                );
                ownerIds.push(result.insertId);
            } else {
                ownerIds.push(rows[0].id);
            }
        }

        const [countRows] = await conn.execute('SELECT COUNT(*) AS c FROM restaurants');
        if (countRows[0].c === 0) {
            await conn.beginTransaction();
            try {
                async function insertRest(ownerId, name, cuisine, description, address, city, state, phone, rating, priceRange, coverImage) {
                    const [result] = await conn.execute(
                        'INSERT INTO restaurants (owner_id, name, cuisine, description, address, city, state, phone, rating, price_range, cover_image) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                        [ownerId, name, cuisine, description, address, city, state, phone, rating, priceRange, coverImage]
                    );
                    return result.insertId;
                }

                async function insertTable(restaurantId, name, capacity, description) {
                    await conn.execute(
                        'INSERT INTO `tables` (restaurant_id, name, capacity, description) VALUES (?, ?, ?, ?)',
                        [restaurantId, name, capacity, description]
                    );
                }

                async function insertMenu(restaurantId, name, description, price, category) {
                    await conn.execute(
                        'INSERT INTO menu_items (restaurant_id, name, description, price, category) VALUES (?, ?, ?, ?, ?)',
                        [restaurantId, name, description, price, category]
                    );
                }

                // ── 1. Punjabi Grill (Mumbai, Maharashtra) ──
                const r1id = await insertRest(ownerIds[0], 'Punjabi Grill', 'North Indian', 'Authentic Punjabi flavours with tandoori specialties, rich curries, and fresh naans straight from the clay oven.', '14 Linking Road, Bandra West', 'Mumbai', 'Maharashtra', '+91 22 2640 1234', 4.7, '₹₹₹', null);
                await insertTable(r1id, 'Window Seat 1', 2, 'Street view for two');
                await insertTable(r1id, 'Window Seat 2', 2, 'Cozy corner table');
                await insertTable(r1id, 'Family Table A', 4, 'Spacious family seating');
                await insertTable(r1id, 'Family Table B', 4, 'Near the tandoor section');
                await insertTable(r1id, 'Private Dining', 8, 'Exclusive private room');
                await insertTable(r1id, 'Banquet Hall', 12, 'Large group celebrations');
                await insertMenu(r1id, 'Amritsari Kulcha', 'Stuffed kulcha with chole and pickled onions', 180, 'Starters');
                await insertMenu(r1id, 'Paneer Tikka', 'Marinated cottage cheese grilled in tandoor', 280, 'Starters');
                await insertMenu(r1id, 'Butter Chicken', 'Creamy tomato gravy with tender chicken tikka', 380, 'Mains');
                await insertMenu(r1id, 'Dal Makhani', 'Slow-cooked black lentils in butter and cream', 260, 'Mains');
                await insertMenu(r1id, 'Rogan Josh', 'Kashmiri-style mutton curry with aromatic spices', 420, 'Mains');
                await insertMenu(r1id, 'Gulab Jamun', 'Deep-fried milk dumplings in sugar syrup', 150, 'Desserts');
                await insertMenu(r1id, 'Phirni', 'Creamy ground rice pudding with pistachios', 130, 'Desserts');
                await insertMenu(r1id, 'Lassi', 'Sweet or salted Punjabi yogurt drink', 120, 'Drinks');
                await insertMenu(r1id, 'Masala Chaas', 'Spiced buttermilk with cumin and mint', 80, 'Drinks');

                // ── 2. Dosa Plaza (Bengaluru, Karnataka) ──
                const r2id = await insertRest(ownerIds[1], 'Dosa Plaza', 'South Indian', 'Premium South Indian cuisine featuring crispy dosas, fluffy idlis, aromatic filter coffee, and traditional banana leaf meals.', '45 MG Road, Indiranagar', 'Bengaluru', 'Karnataka', '+91 80 4567 8901', 4.8, '₹₹', null);
                await insertTable(r2id, 'Banana Leaf Table 1', 2, 'Traditional South Indian seating');
                await insertTable(r2id, 'Banana Leaf Table 2', 2, 'Garden view seating');
                await insertTable(r2id, 'Family Section A', 4, 'Comfortable family booth');
                await insertTable(r2id, 'Family Section B', 6, 'Extended family table');
                await insertTable(r2id, 'Party Hall', 10, 'Special occasions room');
                await insertMenu(r2id, 'Medu Vada', 'Crispy urad dal fritters with sambar and chutney', 80, 'Starters');
                await insertMenu(r2id, 'Idli Sambar', 'Steamed rice cakes with sambar and coconut chutney', 90, 'Starters');
                await insertMenu(r2id, 'Masala Dosa', 'Crispy rice crepe stuffed with spiced potato filling', 130, 'Mains');
                await insertMenu(r2id, 'Chettinad Chicken', 'Fiery chicken curry with freshly ground spices', 320, 'Mains');
                await insertMenu(r2id, 'Bisi Bele Bath', 'Traditional Karnataka rice, lentil, and vegetable dish', 180, 'Mains');
                await insertMenu(r2id, 'Payasam', 'Creamy vermicelli pudding with cashews and raisins', 120, 'Desserts');
                await insertMenu(r2id, 'Filter Coffee', 'Authentic South Indian filter kaapi', 60, 'Drinks');

                // ── 3. Royal Darbar (Delhi, Delhi) ──
                const r3id = await insertRest(ownerIds[2], 'Royal Darbar', 'Mughlai', 'Regal Mughlai dining experience with kebabs, biryanis, and rich curries inspired by the royal kitchens of Lucknow and Old Delhi.', '23 Chandni Chowk, Old Delhi', 'Delhi', 'Delhi', '+91 11 2345 6789', 4.6, '₹₹₹', null);
                await insertTable(r3id, 'Haveli Table 1', 2, 'Heritage ambiance for two');
                await insertTable(r3id, 'Haveli Table 2', 2, 'Jharokha window seating');
                await insertTable(r3id, 'Darbar Hall A', 4, 'Royal courtyard view');
                await insertTable(r3id, 'Darbar Hall B', 6, 'Ornate private alcove');
                await insertTable(r3id, 'Mughal Suite', 10, 'Grand private dining room');
                await insertMenu(r3id, 'Galouti Kebab', 'Melt-in-mouth minced mutton kebabs from Lucknow', 350, 'Starters');
                await insertMenu(r3id, 'Seekh Kebab', 'Spiced minced lamb grilled on skewers', 320, 'Starters');
                await insertMenu(r3id, 'Chicken Biryani', 'Fragrant basmati rice layered with spiced chicken', 380, 'Mains');
                await insertMenu(r3id, 'Mutton Nihari', 'Slow-cooked mutton stew, a breakfast delicacy of Old Delhi', 450, 'Mains');
                await insertMenu(r3id, 'Shahi Paneer', 'Rich cottage cheese curry with cream and nuts', 280, 'Mains');
                await insertMenu(r3id, 'Shahi Tukda', 'Deep-fried bread soaked in rabri with saffron', 180, 'Desserts');
                await insertMenu(r3id, 'Rooh Afza Sharbat', 'Classic rose-flavoured sweet drink', 70, 'Drinks');
                await insertMenu(r3id, 'Kashmiri Kahwa', 'Aromatic green tea with saffron, cardamom, and almonds', 100, 'Drinks');

                // ── 4. Kerala Kitchen (Kochi, Kerala) ──
                const r4id = await insertRest(ownerIds[3], 'Kerala Kitchen', 'Kerala', 'Experience God\'s Own Country through authentic Malabar cuisine — fresh seafood, appams, stews, and sadya meals served on banana leaves.', '12 Fort Kochi, Marine Drive', 'Kochi', 'Kerala', '+91 484 234 5678', 4.9, '₹₹₹₹', null);
                await insertTable(r4id, 'Backwater View 1', 2, 'Scenic waterfront seating');
                await insertTable(r4id, 'Backwater View 2', 2, 'Sunset view table');
                await insertTable(r4id, 'Toddy Shop Corner', 4, 'Rustic traditional décor');
                await insertTable(r4id, 'Houseboat Room', 6, 'Private houseboat-inspired dining');
                await insertMenu(r4id, 'Banana Chips', 'Crispy Kerala-style plantain chips with jaggery', 80, 'Starters');
                await insertMenu(r4id, 'Prawn Ularthiyathu', 'Spicy dry-fried prawns with curry leaves', 420, 'Starters');
                await insertMenu(r4id, 'Kerala Fish Curry', 'Tangy red fish curry with raw mango and coconut', 380, 'Mains');
                await insertMenu(r4id, 'Appam & Stew', 'Lacy rice hoppers with vegetable or chicken stew', 280, 'Mains');
                await insertMenu(r4id, 'Malabar Biryani', 'Fragrant rice with spiced chicken, Malabar style', 350, 'Mains');
                await insertMenu(r4id, 'Palada Payasam', 'Traditional Kerala rice flakes pudding with cardamom', 150, 'Desserts');
                await insertMenu(r4id, 'Sambaram', 'Spiced Kerala buttermilk with ginger and curry leaves', 60, 'Drinks');

                // ── 5. Gujarat Thali House (Ahmedabad, Gujarat) ──
                const r5id = await insertRest(ownerIds[4], 'Gujarat Thali House', 'Gujarati', 'Unlimited Gujarati thali experience with dal, kadhi, rotli, rice, sabzi, farsan, and mithai — a true taste of Gujarat.', '78 CG Road, Navrangpura', 'Ahmedabad', 'Gujarat', '+91 79 2657 8901', 4.5, '₹₹', null);
                await insertTable(r5id, 'Thali Table 1', 2, 'Intimate thali dining');
                await insertTable(r5id, 'Thali Table 2', 4, 'Family thali seating');
                await insertTable(r5id, 'Rangoli Hall', 6, 'Festive group dining');
                await insertTable(r5id, 'Garba Room', 10, 'Large celebration room');
                await insertMenu(r5id, 'Dhokla', 'Steamed fermented gram flour cakes with tempering', 80, 'Starters');
                await insertMenu(r5id, 'Khandvi', 'Rolled gram flour sheets with coconut and mustard seeds', 100, 'Starters');
                await insertMenu(r5id, 'Unlimited Thali', 'Full Gujarati thali with rotli, dal, kadhi, rice & more', 350, 'Mains');
                await insertMenu(r5id, 'Undhiyu', 'Mixed winter vegetable casserole, Surti style', 280, 'Mains');
                await insertMenu(r5id, 'Sev Tameta', 'Tangy tomato curry topped with crispy sev', 180, 'Mains');
                await insertMenu(r5id, 'Basundi', 'Sweetened condensed milk with saffron and pistachios', 120, 'Desserts');
                await insertMenu(r5id, 'Aam Ras', 'Fresh Alphonso mango pulp', 150, 'Drinks');
                await insertMenu(r5id, 'Chaas', 'Refreshing spiced buttermilk', 50, 'Drinks');

                // ── 6. Bangla Rasoi (Kolkata, West Bengal) ──
                const r6id = await insertRest(ownerIds[5], 'Bangla Rasoi', 'Bengali', 'Authentic Bengali cuisine celebrating the treasures of the Bay of Bengal — fresh water fish, mustard-laced curries, and traditional mishti.', '55 Park Street, Kolkata', 'Kolkata', 'West Bengal', '+91 33 2245 6789', 4.4, '₹₹', null);
                await insertTable(r6id, 'Howrah Table 1', 2, 'Window view seating');
                await insertTable(r6id, 'Howrah Table 2', 4, 'Classic family table');
                await insertTable(r6id, 'Victoria Hall', 6, 'Heritage-inspired dining');
                await insertTable(r6id, 'Rabindra Suite', 8, 'Private cultural dining room');
                await insertMenu(r6id, 'Beguni', 'Crispy batter-fried aubergine fritters', 70, 'Starters');
                await insertMenu(r6id, 'Fish Fry', 'Kolkata-style crumb-fried bhetki fish cutlet', 220, 'Starters');
                await insertMenu(r6id, 'Ilish Bhapa', 'Steamed hilsa fish in mustard paste and coconut', 480, 'Mains');
                await insertMenu(r6id, 'Kosha Mangsho', 'Slow-cooked spicy mutton curry, Bengali style', 420, 'Mains');
                await insertMenu(r6id, 'Chingri Malai Curry', 'Prawns cooked in creamy coconut milk', 380, 'Mains');
                await insertMenu(r6id, 'Mishti Doi', 'Traditional Bengali sweetened yogurt', 80, 'Desserts');
                await insertMenu(r6id, 'Rosogolla', 'Iconic spongy cottage cheese balls in sugar syrup', 100, 'Desserts');
                await insertMenu(r6id, 'Ghol', 'Bengali-style spiced buttermilk', 50, 'Drinks');

                // ── 7. Hyderabad House (Hyderabad, Telangana) ──
                const r7id = await insertRest(ownerIds[6], 'Hyderabad House', 'Hyderabadi', 'The crown jewel of Nizami cuisine — world-famous Hyderabadi dum biryani, aromatic haleem, and succulent kebabs in royal ambiance.', '34 Necklace Road, Banjara Hills', 'Hyderabad', 'Telangana', '+91 40 2334 5678', 4.8, '₹₹₹', null);
                await insertTable(r7id, 'Nizami Table 1', 2, 'Pearl-inlay table for two');
                await insertTable(r7id, 'Nizami Table 2', 2, 'Charminar view seating');
                await insertTable(r7id, 'Darbar Room', 4, 'Royal family dining');
                await insertTable(r7id, 'Nizam Suite', 8, 'Grand banquet hall');
                await insertTable(r7id, 'Terrace Garden', 6, 'Open-air rooftop dining');
                await insertMenu(r7id, 'Lukhmi', 'Crispy Hyderabadi puff pastry with minced meat', 150, 'Starters');
                await insertMenu(r7id, 'Pathar Ka Gosht', 'Mutton cooked on a hot stone slab', 450, 'Starters');
                await insertMenu(r7id, 'Hyderabadi Dum Biryani', 'Slow-cooked aromatic rice with tender goat, sealed in dough', 480, 'Mains');
                await insertMenu(r7id, 'Haleem', 'Rich slow-cooked stew of meat, lentils, and pounded wheat', 350, 'Mains');
                await insertMenu(r7id, 'Mirchi Ka Salan', 'Tangy peanut and sesame curry with green chillies', 220, 'Mains');
                await insertMenu(r7id, 'Double Ka Meetha', 'Bread pudding soaked in saffron milk and topped with dry fruits', 160, 'Desserts');
                await insertMenu(r7id, 'Qubani Ka Meetha', 'Stewed apricot dessert with custard and cream', 180, 'Desserts');
                await insertMenu(r7id, 'Irani Chai', 'Classic Hyderabadi tea with Osmania biscuit', 40, 'Drinks');

                // ── 8. Chettinad Palace (Chennai, Tamil Nadu) ──
                const r8id = await insertRest(ownerIds[7], 'Chettinad Palace', 'Chettinad', 'Fiery and aromatic Chettinad cuisine from the heartland of Tamil Nadu — pepper chicken, Chettinad fish curry, and authentic kothu parotta.', '12 Anna Nagar, Chennai', 'Chennai', 'Tamil Nadu', '+91 44 2834 5678', 4.7, '₹₹₹', null);
                await insertTable(r8id, 'Marina Table 1', 2, 'Sea-breeze seating');
                await insertTable(r8id, 'Marina Table 2', 2, 'Romantic corner table');
                await insertTable(r8id, 'Pillar Hall', 4, 'Heritage Chettinad décor');
                await insertTable(r8id, 'Athangudi Suite', 6, 'Handmade tile-adorned room');
                await insertTable(r8id, 'Nattukottai Hall', 10, 'Grand celebration hall');
                await insertMenu(r8id, 'Chettinad Chicken Fry', 'Crispy deep-fried chicken with pepper and curry leaves', 280, 'Starters');
                await insertMenu(r8id, 'Vazhaipoo Vadai', 'Banana flower fritters with spices', 120, 'Starters');
                await insertMenu(r8id, 'Chettinad Fish Curry', 'Tangy and spicy fish in tamarind and tomato gravy', 380, 'Mains');
                await insertMenu(r8id, 'Kothu Parotta', 'Shredded layered bread tossed with egg and spices', 220, 'Mains');
                await insertMenu(r8id, 'Mutton Chukka', 'Dry-fried mutton with crushed pepper and fennel', 420, 'Mains');
                await insertMenu(r8id, 'Kavuni Arisi', 'Sweet black rice pudding with coconut milk', 140, 'Desserts');
                await insertMenu(r8id, 'Nannari Sarbath', 'Refreshing traditional herbal drink', 60, 'Drinks');
                await insertMenu(r8id, 'Filter Kaapi', 'Strong South Indian filtered coffee', 50, 'Drinks');

                // ── 9. Jaipur Mahal (Jaipur, Rajasthan) ──
                const r9id = await insertRest(ownerIds[8], 'Jaipur Mahal', 'Rajasthani', 'A majestic Rajasthani dining experience — dal baati churma, laal maas, gate ki sabzi, and royal desserts in a haveli-style setting.', '56 Johari Bazaar, Pink City', 'Jaipur', 'Rajasthan', '+91 141 234 5678', 4.6, '₹₹₹', null);
                await insertTable(r9id, 'Haveli Balcony 1', 2, 'Heritage balcony for two');
                await insertTable(r9id, 'Haveli Balcony 2', 2, 'Pink City view table');
                await insertTable(r9id, 'Rajput Hall', 6, 'Sword-decked grand dining');
                await insertTable(r9id, 'Maharaja Suite', 10, 'Royal private dining room');
                await insertMenu(r9id, 'Pyaaz Kachori', 'Crispy onion-stuffed pastry, Jaipur special', 80, 'Starters');
                await insertMenu(r9id, 'Mirchi Vada', 'Stuffed chilli fritter, a Rajasthani classic', 60, 'Starters');
                await insertMenu(r9id, 'Dal Baati Churma', 'Baked wheat balls with five-lentil dal and sweet churma', 320, 'Mains');
                await insertMenu(r9id, 'Laal Maas', 'Fiery red mutton curry with Mathania chillies', 480, 'Mains');
                await insertMenu(r9id, 'Gate Ki Sabzi', 'Gram flour dumplings in creamy gravy', 240, 'Mains');
                await insertMenu(r9id, 'Ker Sangri', 'Desert beans and berries with spices', 200, 'Mains');
                await insertMenu(r9id, 'Ghevar', 'Honeycomb-shaped Rajasthani dessert with rabri', 180, 'Desserts');
                await insertMenu(r9id, 'Mawa Kachori', 'Sweet kachori filled with mawa and dry fruits', 120, 'Desserts');
                await insertMenu(r9id, 'Jaljeera', 'Tangy cumin-mint refreshing drink', 50, 'Drinks');

                // ── 10. Himachali Dhaba (Shimla, Himachal Pradesh) ──
                const r10id = await insertRest(ownerIds[9], 'Himachali Dhaba', 'Himachali', 'Mountain flavours from the Himalayas — siddu, dham, and madra cooked in traditional Himachali style with deodar wood fires.', '9 Mall Road, Shimla', 'Shimla', 'Himachal Pradesh', '+91 177 234 5678', 4.5, '₹₹', null);
                await insertTable(r10id, 'Valley View 1', 2, 'Panoramic mountain view');
                await insertTable(r10id, 'Valley View 2', 2, 'Pine forest corner');
                await insertTable(r10id, 'Fireside Table', 4, 'Cozy seating by the fireplace');
                await insertTable(r10id, 'Cedar Room', 6, 'Private deodar wood hall');
                await insertMenu(r10id, 'Aloo Palda', 'Potatoes in yogurt-based Himachali gravy', 150, 'Starters');
                await insertMenu(r10id, 'Babru', 'Stuffed black gram puris, Himachali style', 100, 'Starters');
                await insertMenu(r10id, 'Dham Thali', 'Traditional festive Himachali meal with madra, rajma, and rice', 350, 'Mains');
                await insertMenu(r10id, 'Siddu', 'Steamed wheat bread stuffed with poppy seed paste', 180, 'Mains');
                await insertMenu(r10id, 'Chana Madra', 'Chickpeas in creamy yogurt gravy with cardamom', 220, 'Mains');
                await insertMenu(r10id, 'Mittha', 'Sweet rice with raisins and dry fruits', 120, 'Desserts');
                await insertMenu(r10id, 'Apple Cider', 'Fresh Shimla apple cider', 80, 'Drinks');

                // ── 11. Puneri Misal House (Pune, Maharashtra) ──
                const r11id = await insertRest(ownerIds[10], 'Puneri Misal House', 'Maharashtrian', 'Pune\'s legendary misal pav and vada pav with authentic Kolhapuri-style rassa. A celebration of Maharashtrian street food and home cooking.', '22 FC Road, Deccan', 'Pune', 'Maharashtra', '+91 20 2567 8901', 4.3, '₹', null);
                await insertTable(r11id, 'Street Table 1', 2, 'Quick-bite seating');
                await insertTable(r11id, 'Street Table 2', 2, 'Window counter seat');
                await insertTable(r11id, 'Peshwa Hall', 4, 'Traditional Maharashtrian décor');
                await insertTable(r11id, 'Shivaji Room', 6, 'Heritage-inspired group dining');
                await insertMenu(r11id, 'Vada Pav', 'Iconic Mumbai-Pune spiced potato fritter in bread', 40, 'Starters');
                await insertMenu(r11id, 'Sabudana Vada', 'Crispy tapioca pearl patties with peanuts', 60, 'Starters');
                await insertMenu(r11id, 'Puneri Misal', 'Spicy sprouted moth curry with farsan and pav', 120, 'Mains');
                await insertMenu(r11id, 'Kolhapuri Tambda Rassa', 'Fiery red mutton curry, Kolhapuri style', 380, 'Mains');
                await insertMenu(r11id, 'Bharli Vangi', 'Stuffed brinjal curry with peanut-coconut masala', 200, 'Mains');
                await insertMenu(r11id, 'Puran Poli', 'Sweet flatbread stuffed with chana dal and jaggery', 90, 'Desserts');
                await insertMenu(r11id, 'Shrikhand', 'Creamy hung curd dessert with saffron and cardamom', 110, 'Desserts');
                await insertMenu(r11id, 'Sol Kadhi', 'Kokum and coconut milk digestive drink', 40, 'Drinks');

                // ── 12. Madras Tiffin Room (Chennai, Tamil Nadu) ──
                const r12id = await insertRest(ownerIds[11], 'Madras Tiffin Room', 'South Indian', 'Old-school Chennai tiffin heaven — paper-thin dosas, fluffy uttapams, sambar that melts your soul, and the best filter kaapi in town.', '88 T. Nagar, Chennai', 'Chennai', 'Tamil Nadu', '+91 44 2445 6789', 4.6, '₹', null);
                await insertTable(r12id, 'Steel Table 1', 2, 'Classic tiffin centre seating');
                await insertTable(r12id, 'Steel Table 2', 2, 'Quick breakfast spot');
                await insertTable(r12id, 'Family Table', 4, 'Spacious family table');
                await insertTable(r12id, 'Banana Leaf Hall', 8, 'Group dining with banana leaf');
                await insertMenu(r12id, 'Pongal', 'Creamy rice and moong dal with pepper and cumin', 70, 'Starters');
                await insertMenu(r12id, 'Mini Tiffin Combo', 'Idli, vada, dosa with sambar and three chutneys', 120, 'Starters');
                await insertMenu(r12id, 'Paper Roast Dosa', 'Ultra-thin crispy dosa, 2 feet long', 110, 'Mains');
                await insertMenu(r12id, 'Set Dosa', 'Soft spongy dosa set with vegetable kurma', 100, 'Mains');
                await insertMenu(r12id, 'Curd Rice', 'Comforting yogurt rice with pomegranate and grapes', 80, 'Mains');
                await insertMenu(r12id, 'Rava Kesari', 'Semolina pudding with ghee, cashews, and saffron', 70, 'Desserts');
                await insertMenu(r12id, 'Jigarthanda', 'Madurai-special cold drink with almond gum and ice cream', 90, 'Drinks');
                await insertMenu(r12id, 'Filter Kaapi', 'Strong decoction coffee with frothy milk', 40, 'Drinks');

                await conn.commit();
                console.log('✔ Seeded 12 restaurants with tables, menus');
            } catch (err) {
                await conn.rollback();
                throw err;
            }
        }

        // Seed a demo customer
        const [custRows] = await conn.execute('SELECT id FROM users WHERE email = ?', ['customer@demo.com']);
        if (custRows.length === 0) {
            const hash = bcrypt.hashSync('customer123', 10);
            await conn.execute(
                'INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, ?)',
                ['Demo Customer', 'customer@demo.com', hash, 'customer']
            );
            console.log('✔ Demo customer created (customer@demo.com / customer123)');
        }

        console.log('✔ Database ready (MySQL)');
    } finally {
        conn.release();
    }
}

// ── Initialize ─────────────────────────────────────────────────
async function initDB() {
    await createTables();
    await seed();
}

module.exports = { pool, initDB };
