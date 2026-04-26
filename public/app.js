/* ═══════════════════════════════════════════════════════════════
   MULTI-RESTAURANT RESERVATION SYSTEM — Client-Side JavaScript
   ═══════════════════════════════════════════════════════════════ */

// ── API Helper ─────────────────────────────────────────────────
async function api(url, options = {}) {
  const config = { ...options };
  if (config.body && typeof config.body === 'object' && !(config.body instanceof FormData)) {
    config.headers = { 'Content-Type': 'application/json', ...config.headers };
    config.body = JSON.stringify(config.body);
  }
  const res = await fetch(url, config);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Something went wrong');
  return data;
}

// ── Toast Notifications ────────────────────────────────────────
function showToast(message, type = 'success') {
  let container = document.querySelector('.toast-container');
  if (!container) { container = document.createElement('div'); container.className = 'toast-container'; document.body.appendChild(container); }
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 3000);
}

function showAlert(id, message) {
  const el = document.getElementById(id);
  if (!el) return;
  el.className = 'alert alert-error';
  el.textContent = message;
  el.style.display = 'block';
}
function hideAlert(id) { const el = document.getElementById(id); if (el) el.style.display = 'none'; }

// ── Auth Check ─────────────────────────────────────────────────
async function checkAuth(requiredRole = null) {
  try {
    const { user } = await api('/api/me');
    if (!user) { window.location.href = '/'; return null; }
    if (requiredRole && user.role !== requiredRole) {
      window.location.href = user.role === 'restaurant_admin' ? '/admin' : '/restaurants';
      return null;
    }
    return user;
  } catch { window.location.href = '/'; return null; }
}

// ── Update Navbar ──────────────────────────────────────────────
function updateNavbar(user) {
  const navLinks = document.getElementById('nav-links');
  if (!navLinks) return;
  if (user) {
    navLinks.innerHTML = `
      <span style="color:var(--text-secondary);font-size:0.88rem;">👋 <strong style="color:var(--text-primary)">${user.name}</strong></span>
      ${user.role === 'restaurant_admin'
        ? '<a href="/admin">📊 Dashboard</a>'
        : '<a href="/restaurants">🍽️ Restaurants</a><a href="/my-reservations">📋 My Bookings</a>'}
      <button class="btn-nav-outline" onclick="logout()">Logout</button>`;
  } else {
    navLinks.innerHTML = '<a href="/">Login</a><a href="/register" class="btn-nav-primary">Sign Up</a>';
  }
}

async function logout() { await api('/api/logout', { method: 'POST' }); window.location.href = '/'; }

// ════════════════════════════════════════════════════════════════
//  LOGIN PAGE
// ════════════════════════════════════════════════════════════════
function initLoginPage() {
  const form = document.getElementById('login-form');
  if (!form) return;
  api('/api/me').then(({ user }) => {
    if (user) window.location.href = user.role === 'restaurant_admin' ? '/admin' : '/restaurants';
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); hideAlert('login-alert');
    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Signing in...';
    try {
      const email = document.getElementById('email').value.trim();
      const password = document.getElementById('password').value;
      const { user } = await api('/api/login', { method: 'POST', body: { email, password } });
      showToast('Welcome back, ' + user.name + '!');
      setTimeout(() => { window.location.href = user.role === 'restaurant_admin' ? '/admin' : '/restaurants'; }, 500);
    } catch (err) { showAlert('login-alert', err.message); btn.disabled = false; btn.textContent = 'Sign In'; }
  });
}

// ════════════════════════════════════════════════════════════════
//  REGISTER PAGE
// ════════════════════════════════════════════════════════════════
function initRegisterPage() {
  const form = document.getElementById('register-form');
  if (!form) return;

  // Role toggle
  let selectedRole = 'customer';
  document.querySelectorAll('input[name="role"]').forEach(radio => {
    radio.addEventListener('change', (e) => { selectedRole = e.target.value; });
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault(); hideAlert('register-alert');
    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Creating account...';
    try {
      const name = document.getElementById('name').value.trim();
      const email = document.getElementById('email').value.trim();
      const password = document.getElementById('password').value;
      const confirmPassword = document.getElementById('confirm-password').value;
      if (password !== confirmPassword) throw new Error('Passwords do not match');
      const { user } = await api('/api/register', { method: 'POST', body: { name, email, password, role: selectedRole } });
      showToast('Account created!');
      setTimeout(() => { window.location.href = user.role === 'restaurant_admin' ? '/admin' : '/restaurants'; }, 500);
    } catch (err) { showAlert('register-alert', err.message); btn.disabled = false; btn.textContent = 'Create Account'; }
  });
}

// ════════════════════════════════════════════════════════════════
//  BROWSE RESTAURANTS PAGE
// ════════════════════════════════════════════════════════════════
let statesCitiesMap = {};

async function initRestaurantsPage() {
  const user = await checkAuth();
  if (!user) return;
  updateNavbar(user);

  // Fetch states data for both picker and filter
  try {
    const { states } = await api('/api/states');
    statesCitiesMap = states;
  } catch (err) { console.error('Failed to load states:', err); }

  // Check if user already picked a location this session
  const savedState = sessionStorage.getItem('userState');
  const savedCity = sessionStorage.getItem('userCity');

  if (savedState) {
    // Skip overlay, go straight to restaurants
    showMainContent(savedState, savedCity);
  } else {
    // Show location picker overlay
    showLocationPicker();
  }
}

function showLocationPicker() {
  const overlay = document.getElementById('location-overlay');
  const mainContent = document.getElementById('main-content');
  if (overlay) overlay.style.display = 'flex';
  if (mainContent) mainContent.style.display = 'none';

  const pickerState = document.getElementById('picker-state');
  const pickerCity = document.getElementById('picker-city');
  const cityField = document.getElementById('picker-city-field');
  const submitBtn = document.getElementById('picker-submit');
  const skipBtn = document.getElementById('picker-skip');

  if (!pickerState) return;

  // Populate states
  pickerState.innerHTML = '<option value="">Choose your state</option>';
  Object.keys(statesCitiesMap).sort().forEach(state => {
    const opt = document.createElement('option');
    opt.value = state;
    opt.textContent = state;
    pickerState.appendChild(opt);
  });

  // State change → show cities
  pickerState.onchange = () => {
    const sel = pickerState.value;
    if (sel && statesCitiesMap[sel]) {
      pickerCity.innerHTML = '<option value="">Choose your city</option>';
      statesCitiesMap[sel].forEach(city => {
        const opt = document.createElement('option');
        opt.value = city;
        opt.textContent = city;
        pickerCity.appendChild(opt);
      });
      cityField.style.display = 'block';
      cityField.classList.add('field-enter');
      submitBtn.disabled = true;
    } else {
      cityField.style.display = 'none';
      submitBtn.disabled = true;
    }
  };

  // City change → enable submit
  pickerCity.onchange = () => {
    submitBtn.disabled = !pickerCity.value;
  };

  // Submit → save selection, show restaurants
  submitBtn.onclick = () => {
    const state = pickerState.value;
    const city = pickerCity.value;
    if (!state || !city) return;
    sessionStorage.setItem('userState', state);
    sessionStorage.setItem('userCity', city);
    // Animate out overlay
    overlay.classList.add('overlay-exit');
    setTimeout(() => {
      overlay.style.display = 'none';
      overlay.classList.remove('overlay-exit');
      showMainContent(state, city);
    }, 400);
  };

  // Skip → show all restaurants
  skipBtn.onclick = () => {
    sessionStorage.setItem('userState', 'all');
    sessionStorage.setItem('userCity', 'all');
    overlay.classList.add('overlay-exit');
    setTimeout(() => {
      overlay.style.display = 'none';
      overlay.classList.remove('overlay-exit');
      showMainContent('all', 'all');
    }, 400);
  };
}

function showMainContent(state, city) {
  const overlay = document.getElementById('location-overlay');
  const mainContent = document.getElementById('main-content');
  if (overlay) overlay.style.display = 'none';
  if (mainContent) { mainContent.style.display = 'block'; mainContent.classList.add('content-enter'); }

  // Setup filter bar dropdowns
  setupFilterBar(state, city);
  loadRestaurants();

  // Setup smart search
  setupSmartSearch();

  // Load recommendations
  loadRecommendations();

  // Change location button
  const changeBtn = document.getElementById('change-location-btn');
  if (changeBtn) {
    changeBtn.onclick = () => {
      sessionStorage.removeItem('userState');
      sessionStorage.removeItem('userCity');
      mainContent.style.display = 'none';
      showLocationPicker();
    };
  }
}

function setupFilterBar(initialState, initialCity) {
  const stateSelect = document.getElementById('state-select');
  const citySelect = document.getElementById('city-select');
  if (!stateSelect || !citySelect) return;

  // Populate states
  stateSelect.innerHTML = '<option value="all">All States</option>';
  Object.keys(statesCitiesMap).sort().forEach(state => {
    const opt = document.createElement('option');
    opt.value = state;
    opt.textContent = state;
    stateSelect.appendChild(opt);
  });

  // Set initial values
  if (initialState && initialState !== 'all') {
    stateSelect.value = initialState;
    // Populate cities for this state
    citySelect.innerHTML = '<option value="all">All Cities</option>';
    if (statesCitiesMap[initialState]) {
      statesCitiesMap[initialState].forEach(c => {
        const opt = document.createElement('option');
        opt.value = c;
        opt.textContent = c;
        citySelect.appendChild(opt);
      });
    }
    if (initialCity && initialCity !== 'all') {
      citySelect.value = initialCity;
    }
  }

  // State change handler
  stateSelect.onchange = () => {
    const selectedState = stateSelect.value;
    citySelect.innerHTML = '<option value="all">All Cities</option>';
    if (selectedState !== 'all' && statesCitiesMap[selectedState]) {
      statesCitiesMap[selectedState].forEach(c => {
        const opt = document.createElement('option');
        opt.value = c;
        opt.textContent = c;
        citySelect.appendChild(opt);
      });
    }
    loadRestaurants();
  };
  citySelect.onchange = () => loadRestaurants();
}

async function loadRestaurants() {
  const grid = document.getElementById('restaurants-grid');
  if (!grid) return;
  grid.innerHTML = '<div class="skeleton" style="height:300px;border-radius:var(--radius-xl);"></div>'.repeat(3);

  const stateSelect = document.getElementById('state-select');
  const citySelect = document.getElementById('city-select');
  const selectedState = stateSelect ? stateSelect.value : 'all';
  const selectedCity = citySelect ? citySelect.value : 'all';
  
  const queryParts = [];
  if (selectedState !== 'all') queryParts.push(`state=${encodeURIComponent(selectedState)}`);
  if (selectedCity !== 'all') queryParts.push(`city=${encodeURIComponent(selectedCity)}`);
  const queryStr = queryParts.length > 0 ? '?' + queryParts.join('&') : '';

  const locationLabel = selectedCity !== 'all' ? selectedCity : (selectedState !== 'all' ? selectedState : '');

  try {
    const { restaurants } = await api(`/api/restaurants${queryStr}`);
    if (restaurants.length === 0) {
      grid.innerHTML = `<div class="empty-state"><div class="empty-icon">🏪</div><p>No restaurants found${locationLabel ? ' in <strong>' + locationLabel + '</strong>' : ''}. Try selecting a different location.</p></div>`;
      return;
    }
    grid.innerHTML = restaurants.map(r => `
      <div class="restaurant-card" onclick="window.location.href='/restaurant/${r.id}'">
        ${r.cover_image
        ? `<img class="card-image" src="${r.cover_image}" alt="${r.name}">`
        : `<div class="card-placeholder">${cuisineEmoji(r.cuisine)}</div>`}
        <div class="card-body">
          <div class="card-tags">
            <span class="card-cuisine">${r.cuisine}</span>
            <span class="card-city">📍 ${r.city}, ${r.state}</span>
          </div>
          <h3 class="card-title">${r.name}</h3>
          <p class="card-desc">${r.description || ''}</p>
          <div class="card-meta">
            <span class="rating">⭐ ${parseFloat(r.rating).toFixed(1)}</span>
            <span>${r.price_range}</span>
            <span>🪑 ${r.table_count} tables</span>
            <span>📜 ${r.menu_count} items</span>
          </div>
        </div>
      </div>
    `).join('');
  } catch (err) { grid.innerHTML = `<p style="color:var(--danger)">${err.message}</p>`; }
}

function cuisineEmoji(cuisine) {
  const map = { 'North Indian': '🍛', 'South Indian': '🥘', Mughlai: '🍖', Bengali: '🐟', Gujarati: '🥣', Kerala: '🥥', Hyderabadi: '🍚', Chettinad: '🌶️', Rajasthani: '🏜️', Himachali: '🏔️', Maharashtrian: '🥘', 'Street Food': '🌮', Chinese: '🥡', Italian: '🍝', Japanese: '🍣', Indian: '🍛', Thai: '🍜', Continental: '🍽️' };
  return map[cuisine] || '🍽️';
}

// ════════════════════════════════════════════════════════════════
//  RESTAURANT DETAIL PAGE
// ════════════════════════════════════════════════════════════════
let selectedTableId = null;

async function initRestaurantPage() {
  const user = await checkAuth();
  if (!user) return;
  updateNavbar(user);

  const id = window.location.pathname.split('/').pop();
  try {
    const { restaurant, images, menu, tables } = await api(`/api/restaurants/${id}`);
    renderRestaurantDetail(restaurant, images, menu);
    setupBookingForm(id);
    loadSimilarRestaurants(id);
  } catch (err) { document.querySelector('.container').innerHTML = `<div class="empty-state"><div class="empty-icon">😕</div><p>${err.message}</p></div>`; }
}

function renderRestaurantDetail(r, images, menu) {
  // Hero
  const heroEl = document.getElementById('rest-hero');
  if (heroEl) {
    heroEl.innerHTML = `
      ${r.cover_image
        ? `<img class="rest-hero-image" src="${r.cover_image}" alt="${r.name}">`
        : `<div class="rest-hero-placeholder">${cuisineEmoji(r.cuisine)}</div>`}
      <div class="rest-hero-overlay">
        <span class="cuisine-badge">${r.cuisine}</span>
        <h1>${r.name}</h1>
        <div class="rest-meta">
          <span>⭐ ${parseFloat(r.rating).toFixed(1)}</span>
          <span>${r.price_range}</span>
          ${r.address ? `<span>📍 ${r.address}</span>` : ''}
          ${r.phone ? `<span>📞 ${r.phone}</span>` : ''}
        </div>
      </div>`;
  }

  // Description
  const descEl = document.getElementById('rest-description');
  if (descEl && r.description) descEl.textContent = r.description;

  // Gallery
  const galleryEl = document.getElementById('rest-gallery');
  if (galleryEl && images.length > 0) {
    document.getElementById('gallery-section').style.display = 'block';
    galleryEl.innerHTML = images.map(img => `<img src="${img.image_path}" alt="${img.caption || r.name}">`).join('');
  }

  // Menu
  const menuEl = document.getElementById('rest-menu');
  if (menuEl && menu.length > 0) {
    const categories = {};
    menu.forEach(item => { if (!categories[item.category]) categories[item.category] = []; categories[item.category].push(item); });
    menuEl.innerHTML = Object.entries(categories).map(([cat, items]) => `
      <div class="menu-category">
        <h3>${cat}</h3>
        <div class="menu-grid">
          ${items.map(item => `
            <div class="menu-item">
              ${item.image_path ? `<img class="menu-item-img" src="${item.image_path}" alt="${item.name}">` : ''}
              <div class="menu-item-info">
                <div class="menu-item-name">${item.name}</div>
                <div class="menu-item-desc">${item.description || ''}</div>
              </div>
              <div class="menu-item-price">₹${Number(item.price).toFixed(0)}</div>
            </div>`).join('')}
        </div>
      </div>`).join('');
  }
}

function setupBookingForm(restaurantId) {
  const dateInput = document.getElementById('res-date');
  const timeInput = document.getElementById('res-time');
  const guestsInput = document.getElementById('res-guests');
  if (!dateInput) return;

  const today = new Date().toISOString().split('T')[0];
  dateInput.min = today;
  dateInput.value = today;

  const loadTables = () => loadAvailableTables(restaurantId);
  [dateInput, timeInput, guestsInput].forEach(el => { if (el) el.addEventListener('change', loadTables); });
  loadTables();

  const form = document.getElementById('booking-form');
  if (form) form.addEventListener('submit', (e) => submitBooking(e, restaurantId));
}

async function loadAvailableTables(restaurantId) {
  const date = document.getElementById('res-date')?.value;
  const time_slot = document.getElementById('res-time')?.value;
  const guests = document.getElementById('res-guests')?.value || 1;
  const grid = document.getElementById('table-grid');
  if (!grid) return;

  if (!date || !time_slot) {
    grid.innerHTML = '<p style="color:var(--text-muted);font-size:0.9rem;">Select a date and time to see available tables.</p>';
    return;
  }
  grid.innerHTML = '<div class="skeleton" style="height:80px;"></div>'.repeat(2);

  try {
    const { tables } = await api(`/api/restaurants/${restaurantId}/tables/available?date=${date}&time_slot=${time_slot}&guests=${guests}`);
    if (tables.length === 0) {
      grid.innerHTML = '<div class="empty-state" style="padding:20px;"><div class="empty-icon">😔</div><p>No tables available for this slot.</p></div>';
      selectedTableId = null; return;
    }
    grid.innerHTML = tables.map(t => `
      <div class="table-option ${selectedTableId === t.id ? 'selected' : ''}" data-id="${t.id}" onclick="selectTable(${t.id})">
        <div class="table-name">🪑 ${t.name}</div>
        <div class="table-info">${t.description || ''}</div>
        <div class="table-capacity">👥 Up to ${t.capacity} guests</div>
      </div>`).join('');
  } catch (err) { grid.innerHTML = `<p style="color:var(--danger);">${err.message}</p>`; }
}

function selectTable(id) {
  selectedTableId = id;
  document.querySelectorAll('.table-option').forEach(el => { el.classList.toggle('selected', parseInt(el.dataset.id) === id); });
}

async function submitBooking(e, restaurantId) {
  e.preventDefault(); hideAlert('booking-alert');
  if (!selectedTableId) { showAlert('booking-alert', 'Please select a table'); return; }

  const btn = e.target.querySelector('button[type="submit"]');
  btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Booking...';

  try {
    const date = document.getElementById('res-date').value;
    const time_slot = document.getElementById('res-time').value;
    const guests = parseInt(document.getElementById('res-guests').value);
    const special_requests = document.getElementById('res-notes')?.value || '';

    await api(`/api/restaurants/${restaurantId}/reservations`, {
      method: 'POST', body: { table_id: selectedTableId, date, time_slot, guests, special_requests },
    });
    showToast('Table booked successfully! 🎉');
    selectedTableId = null;
    e.target.reset();
    const dateInput = document.getElementById('res-date');
    const today = new Date().toISOString().split('T')[0];
    dateInput.min = today; dateInput.value = today;
    loadAvailableTables(restaurantId);
  } catch (err) { showAlert('booking-alert', err.message); }
  finally { btn.disabled = false; btn.textContent = '🍽️ Book This Table'; }
}

// ════════════════════════════════════════════════════════════════
//  MY RESERVATIONS PAGE
// ════════════════════════════════════════════════════════════════
async function initMyReservationsPage() {
  const user = await checkAuth();
  if (!user) return;
  updateNavbar(user);
  loadMyReservations();
}

async function loadMyReservations() {
  const container = document.getElementById('my-reservations');
  if (!container) return;
  try {
    const { reservations } = await api('/api/reservations');
    if (reservations.length === 0) {
      container.innerHTML = '<div class="empty-state"><div class="empty-icon">📋</div><p>You haven\'t made any reservations yet. <a href="/restaurants">Browse restaurants</a></p></div>';
      return;
    }
    container.innerHTML = `<div class="table-wrapper"><table>
      <thead><tr><th>Restaurant</th><th>Date</th><th>Time</th><th>Table</th><th>Guests</th><th>Status</th><th>Action</th></tr></thead>
      <tbody>${reservations.map(r => `<tr>
        <td><strong>${r.restaurant_name}</strong><br><span style="font-size:0.8rem;color:var(--text-muted)">${r.restaurant_cuisine}</span></td>
        <td>${formatDate(r.date)}</td><td>${r.time_slot}</td>
        <td>${r.table_name}</td><td>${r.guests}</td>
        <td><span class="badge badge-${r.status}">${statusIcon(r.status)} ${r.status}</span></td>
        <td>${r.status !== 'cancelled' ? `<button class="btn btn-sm btn-danger" onclick="cancelReservation(${r.id})">Cancel</button>` : '—'}</td>
      </tr>`).join('')}</tbody></table></div>`;
  } catch (err) { container.innerHTML = `<p style="color:var(--danger)">${err.message}</p>`; }
}

async function cancelReservation(id) {
  if (!confirm('Cancel this reservation?')) return;
  try { await api(`/api/reservations/${id}`, { method: 'PATCH' }); showToast('Cancelled'); loadMyReservations(); }
  catch (err) { showToast(err.message, 'error'); }
}

// ════════════════════════════════════════════════════════════════
//  ADMIN DASHBOARD (Restaurant Owner)
// ════════════════════════════════════════════════════════════════
async function initAdminPage() {
  const user = await checkAuth('restaurant_admin');
  if (!user) return;
  updateNavbar(user);

  // Tab switching
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(btn.dataset.tab).classList.add('active');
    });
  });

  const { restaurant } = await api('/api/admin/restaurant');
  if (!restaurant) {
    // Show create restaurant form
    document.getElementById('no-restaurant').style.display = 'block';
    document.getElementById('has-restaurant').style.display = 'none';
    setupCreateRestaurant();
  } else {
    document.getElementById('no-restaurant').style.display = 'none';
    document.getElementById('has-restaurant').style.display = 'block';
    loadAdminDashboard();
  }
}

function setupCreateRestaurant() {
  const form = document.getElementById('create-restaurant-form');
  if (!form) return;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const formData = new FormData(form);
    try {
      await fetch('/api/admin/restaurant', { method: 'POST', body: formData });
      showToast('Restaurant created! 🎉');
      setTimeout(() => location.reload(), 500);
    } catch (err) { showToast(err.message, 'error'); }
  });
}

async function loadAdminDashboard() {
  loadAdminStats();
  loadAdminProfile();
  loadAdminGallery();
  loadAdminMenu();
  loadAdminTables();
  loadAdminReservations();

  document.getElementById('filter-date')?.addEventListener('change', loadAdminReservations);
  document.getElementById('filter-status')?.addEventListener('change', loadAdminReservations);

  // Load analytics when analytics tab is clicked
  let analyticsLoaded = false;
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      if (btn.dataset.tab === 'tab-analytics' && !analyticsLoaded) {
        analyticsLoaded = true;
        loadAllAnalytics();
      }
    });
  });
}

async function loadAdminStats() {
  try {
    const { stats } = await api('/api/admin/stats');
    const grid = document.getElementById('stats-grid');
    if (!grid) return;
    grid.innerHTML = `
      <div class="stat-card"><div class="stat-icon">📊</div><div class="stat-value">${stats.totalReservations}</div><div class="stat-label">Total Reservations</div></div>
      <div class="stat-card"><div class="stat-icon">📅</div><div class="stat-value">${stats.todayReservations}</div><div class="stat-label">Today</div></div>
      <div class="stat-card"><div class="stat-icon">⏳</div><div class="stat-value">${stats.pendingReservations}</div><div class="stat-label">Pending</div></div>
      <div class="stat-card"><div class="stat-icon">✅</div><div class="stat-value">${stats.confirmedReservations}</div><div class="stat-label">Confirmed</div></div>
      <div class="stat-card"><div class="stat-icon">🪑</div><div class="stat-value">${stats.totalTables}</div><div class="stat-label">Tables</div></div>
      <div class="stat-card"><div class="stat-icon">📜</div><div class="stat-value">${stats.menuItems}</div><div class="stat-label">Menu Items</div></div>`;
  } catch (err) { console.error(err); }
}

async function loadAdminProfile() {
  try {
    const { restaurant } = await api('/api/admin/restaurant');
    if (!restaurant) return;
    document.getElementById('prof-name').value = restaurant.name || '';
    document.getElementById('prof-cuisine').value = restaurant.cuisine || '';
    document.getElementById('prof-description').value = restaurant.description || '';
    document.getElementById('prof-address').value = restaurant.address || '';
    document.getElementById('prof-city').value = restaurant.city || 'Mumbai';
    document.getElementById('prof-state').value = restaurant.state || 'Maharashtra';
    document.getElementById('prof-phone').value = restaurant.phone || '';
    document.getElementById('prof-price').value = restaurant.price_range || '$$';
    if (restaurant.cover_image) {
      document.getElementById('prof-cover-preview').innerHTML = `<img src="${restaurant.cover_image}" style="max-width:200px;border-radius:var(--radius-md);">`;
    }

    const form = document.getElementById('profile-form');
    form.onsubmit = async (e) => {
      e.preventDefault();
      const formData = new FormData(form);
      try {
        await fetch('/api/admin/restaurant', { method: 'PUT', body: formData });
        showToast('Profile updated!');
      } catch (err) { showToast(err.message, 'error'); }
    };
  } catch (err) { console.error(err); }
}

async function loadAdminGallery() {
  try {
    const { images } = await api('/api/admin/restaurant');
    const grid = document.getElementById('admin-gallery');
    if (!grid) return;
    if (!images || images.length === 0) { grid.innerHTML = '<p style="color:var(--text-muted)">No photos yet.</p>'; return; }
    grid.innerHTML = images.map(img => `
      <div class="gallery-item">
        <img src="${img.image_path}" alt="">
        <button class="gallery-delete-btn" onclick="deleteImage(${img.id})">✕</button>
      </div>`).join('');
  } catch (err) { console.error(err); }

  // Upload setup
  const dropzone = document.getElementById('gallery-dropzone');
  const fileInput = document.getElementById('gallery-file-input');
  if (dropzone && fileInput) {
    dropzone.onclick = () => fileInput.click();
    fileInput.onchange = async () => {
      const formData = new FormData();
      for (const file of fileInput.files) formData.append('images', file);
      try {
        await fetch('/api/admin/restaurant/images', { method: 'POST', body: formData });
        showToast('Photos uploaded!');
        loadAdminGallery();
      } catch (err) { showToast(err.message, 'error'); }
      fileInput.value = '';
    };
  }
}

async function deleteImage(id) {
  if (!confirm('Delete this photo?')) return;
  try { await api(`/api/admin/restaurant/images/${id}`, { method: 'DELETE' }); showToast('Photo deleted'); loadAdminGallery(); }
  catch (err) { showToast(err.message, 'error'); }
}

async function loadAdminMenu() {
  // Attach form handler first (must run even when menu is empty)
  const form = document.getElementById('add-menu-form');
  if (form && !form._handlerAttached) {
    form._handlerAttached = true;
    form.onsubmit = async (e) => {
      e.preventDefault();
      const formData = new FormData(form);
      try {
        await fetch('/api/admin/menu', { method: 'POST', body: formData });
        showToast('Menu item added!');
        form.reset();
        loadAdminMenu();
        loadAdminStats();
      } catch (err) { showToast(err.message, 'error'); }
    };
  }

  try {
    const { menu } = await api('/api/admin/restaurant');
    const container = document.getElementById('admin-menu-list');
    if (!container) return;
    if (!menu || menu.length === 0) { container.innerHTML = '<p style="color:var(--text-muted)">No menu items yet.</p>'; return; }
    const categories = {};
    menu.forEach(item => { if (!categories[item.category]) categories[item.category] = []; categories[item.category].push(item); });
    container.innerHTML = Object.entries(categories).map(([cat, items]) => `
      <div class="menu-category"><h3>${cat}</h3>
        <div class="menu-grid">${items.map(item => `
          <div class="menu-item">
            ${item.image_path ? `<img class="menu-item-img" src="${item.image_path}" alt="">` : ''}
            <div class="menu-item-info"><div class="menu-item-name">${item.name}</div><div class="menu-item-desc">${item.description || ''}</div></div>
            <div class="menu-item-price">₹${Number(item.price).toFixed(0)}</div>
            <button class="btn btn-sm btn-danger" onclick="deleteMenuItem(${item.id})">✕</button>
          </div>`).join('')}
        </div>
      </div>`).join('');
  } catch (err) { console.error(err); }
}

async function deleteMenuItem(id) {
  if (!confirm('Delete this menu item?')) return;
  try { await api(`/api/admin/menu/${id}`, { method: 'DELETE' }); showToast('Deleted'); loadAdminMenu(); loadAdminStats(); }
  catch (err) { showToast(err.message, 'error'); }
}

async function loadAdminTables() {
  // Attach form handler first (must run even when tables list is empty)
  const form = document.getElementById('add-table-form');
  if (form && !form._handlerAttached) {
    form._handlerAttached = true;
    form.onsubmit = async (e) => {
      e.preventDefault();
      const name = document.getElementById('tbl-name').value;
      const capacity = document.getElementById('tbl-capacity').value;
      const description = document.getElementById('tbl-desc').value;
      try {
        await api('/api/admin/tables', { method: 'POST', body: { name, capacity: parseInt(capacity), description } });
        showToast('Table added!');
        form.reset();
        loadAdminTables();
        loadAdminStats();
      } catch (err) { showToast(err.message, 'error'); }
    };
  }

  try {
    const { tables } = await api('/api/admin/restaurant');
    const container = document.getElementById('admin-tables-list');
    if (!container) return;
    if (!tables || tables.length === 0) { container.innerHTML = '<p style="color:var(--text-muted)">No tables yet.</p>'; return; }
    container.innerHTML = `<div class="table-grid">${tables.map(t => `
      <div class="table-option">
        <div class="table-name">🪑 ${t.name}</div>
        <div class="table-info">${t.description || ''}</div>
        <div class="table-capacity">👥 ${t.capacity} seats</div>
        <button class="btn btn-sm btn-danger" style="margin-top:8px;" onclick="deleteTable(${t.id})">Remove</button>
      </div>`).join('')}</div>`;
  } catch (err) { console.error(err); }
}

async function deleteTable(id) {
  if (!confirm('Remove this table?')) return;
  try { await api(`/api/admin/tables/${id}`, { method: 'DELETE' }); showToast('Removed'); loadAdminTables(); loadAdminStats(); }
  catch (err) { showToast(err.message, 'error'); }
}

async function loadAdminReservations() {
  const container = document.getElementById('admin-reservations');
  if (!container) return;
  const date = document.getElementById('filter-date')?.value || '';
  const status = document.getElementById('filter-status')?.value || 'all';
  let url = '/api/admin/reservations?';
  if (date) url += `date=${date}&`;
  if (status) url += `status=${status}`;

  try {
    const { reservations } = await api(url);
    if (reservations.length === 0) { container.innerHTML = '<div class="empty-state"><div class="empty-icon">📭</div><p>No reservations found.</p></div>'; return; }
    container.innerHTML = `<div class="table-wrapper"><table>
      <thead><tr><th>#</th><th>Customer</th><th>Date</th><th>Time</th><th>Table</th><th>Guests</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody>${reservations.map(r => `<tr>
        <td>${r.id}</td>
        <td><strong>${r.customer_name}</strong><br><span style="font-size:0.8rem;color:var(--text-muted)">${r.customer_email}</span></td>
        <td>${formatDate(r.date)}</td><td>${r.time_slot}</td><td>${r.table_name}</td><td>${r.guests}</td>
        <td><span class="badge badge-${r.status}">${statusIcon(r.status)} ${r.status}</span></td>
        <td><div style="display:flex;gap:6px;flex-wrap:wrap;">
          ${r.status === 'pending' ? `<button class="btn btn-sm btn-success" onclick="updateStatus(${r.id},'confirmed')">✓ Confirm</button><button class="btn btn-sm btn-danger" onclick="updateStatus(${r.id},'cancelled')">✕ Cancel</button>` : ''}
          ${r.status === 'confirmed' ? `<button class="btn btn-sm btn-danger" onclick="updateStatus(${r.id},'cancelled')">✕ Cancel</button>` : ''}
          ${r.status === 'cancelled' ? `<button class="btn btn-sm btn-warning" onclick="updateStatus(${r.id},'pending')">↩ Restore</button>` : ''}
        </div></td></tr>`).join('')}</tbody></table></div>`;
  } catch (err) { container.innerHTML = `<p style="color:var(--danger)">${err.message}</p>`; }
}

async function updateStatus(id, status) {
  try { await api(`/api/admin/reservations/${id}`, { method: 'PATCH', body: { status } }); showToast(`Reservation ${status}!`); loadAdminStats(); loadAdminReservations(); }
  catch (err) { showToast(err.message, 'error'); }
}

// ── Utilities ──────────────────────────────────────────────────
function formatDate(dateStr) {
  const d = new Date(dateStr + 'T00:00:00');
  return d.toLocaleDateString('en-IN', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}
function statusIcon(s) { return { pending: '⏳', confirmed: '✅', cancelled: '❌' }[s] || ''; }

// ════════════════════════════════════════════════════════════════
//  SMART SEARCH
// ════════════════════════════════════════════════════════════════
let searchTimeout = null;
let isSearchActive = false;

function setupSmartSearch() {
  const input = document.getElementById('smart-search-input');
  const btn = document.getElementById('smart-search-btn');
  const clearBtn = document.getElementById('clear-search-btn');
  if (!input) return;

  // Debounced search on typing
  input.addEventListener('input', () => {
    clearTimeout(searchTimeout);
    const q = input.value.trim();
    if (q.length < 2) {
      if (isSearchActive) clearSmartSearch();
      return;
    }
    searchTimeout = setTimeout(() => performSmartSearch(q), 600);
  });

  // Instant search on enter
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      clearTimeout(searchTimeout);
      const q = input.value.trim();
      if (q.length >= 2) performSmartSearch(q);
    }
  });

  // Search button click
  btn.addEventListener('click', () => {
    clearTimeout(searchTimeout);
    const q = input.value.trim();
    if (q.length >= 2) performSmartSearch(q);
  });

  // Quick search tags
  document.querySelectorAll('.search-tag').forEach(tag => {
    tag.addEventListener('click', () => {
      input.value = tag.dataset.query;
      performSmartSearch(tag.dataset.query);
    });
  });

  // Clear search
  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      input.value = '';
      clearSmartSearch();
    });
  }
}

async function performSmartSearch(query) {
  const grid = document.getElementById('restaurants-grid');
  const infoEl = document.getElementById('search-results-info');
  const summaryEl = document.getElementById('search-summary');
  const filtersEl = document.getElementById('search-filters');
  if (!grid) return;

  isSearchActive = true;
  grid.innerHTML = '<div class="skeleton" style="height:300px;border-radius:var(--radius-xl);"></div>'.repeat(3);

  // Hide recommendations during search
  ['popular-section', 'for-you-section', 'trending-cuisines-section'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.style.display = 'none';
  });

  try {
    const { restaurants, filters, summary } = await api(`/api/smart-search?q=${encodeURIComponent(query)}`);

    // Show results info
    if (infoEl) infoEl.style.display = 'flex';
    if (summaryEl) summaryEl.innerHTML = `<span class="search-ai-icon">🧠</span> ${summary}`;

    // Show applied filters
    if (filtersEl && filters) {
      const chips = [];
      if (filters.cuisine) chips.push(`<span class="filter-chip">🍽️ ${filters.cuisine}</span>`);
      if (filters.city) chips.push(`<span class="filter-chip">📍 ${filters.city}</span>`);
      if (filters.state) chips.push(`<span class="filter-chip">🗺️ ${filters.state}</span>`);
      if (filters.priceRange) chips.push(`<span class="filter-chip">💰 ${filters.priceRange}</span>`);
      if (filters.minRating) chips.push(`<span class="filter-chip">⭐ ${filters.minRating}+</span>`);
      if (filters.keywords && filters.keywords.length > 0) {
        filters.keywords.forEach(kw => chips.push(`<span class="filter-chip">🔑 ${kw}</span>`));
      }
      if (filters.dietary) chips.push(`<span class="filter-chip">🥗 ${filters.dietary}</span>`);
      filtersEl.innerHTML = chips.join('');
    }

    if (restaurants.length === 0) {
      grid.innerHTML = `<div class="empty-state"><div class="empty-icon">🔍</div><p>No restaurants found for "<strong>${query}</strong>". Try different keywords.</p></div>`;
      return;
    }

    grid.innerHTML = restaurants.map(r => renderRestaurantCard(r)).join('');
  } catch (err) {
    grid.innerHTML = `<p style="color:var(--danger)">${err.message}</p>`;
  }
}

function clearSmartSearch() {
  isSearchActive = false;
  const infoEl = document.getElementById('search-results-info');
  if (infoEl) infoEl.style.display = 'none';

  // Reload normal restaurants
  loadRestaurants();

  // Show recommendations again
  loadRecommendations();
}

function renderRestaurantCard(r) {
  return `
    <div class="restaurant-card" onclick="window.location.href='/restaurant/${r.id}'">
      ${r.cover_image
        ? `<img class="card-image" src="${r.cover_image}" alt="${r.name}">`
        : `<div class="card-placeholder">${cuisineEmoji(r.cuisine)}</div>`}
      <div class="card-body">
        <div class="card-tags">
          <span class="card-cuisine">${r.cuisine}</span>
          <span class="card-city">📍 ${r.city}, ${r.state}</span>
        </div>
        <h3 class="card-title">${r.name}</h3>
        <p class="card-desc">${r.description || ''}</p>
        <div class="card-meta">
          <span class="rating">⭐ ${parseFloat(r.rating).toFixed(1)}</span>
          <span>${r.price_range}</span>
          <span>🪑 ${r.table_count} tables</span>
          <span>📜 ${r.menu_count} items</span>
        </div>
      </div>
    </div>`;
}

// ════════════════════════════════════════════════════════════════
//  RECOMMENDATIONS
// ════════════════════════════════════════════════════════════════
async function loadRecommendations() {
  loadTrendingCuisines();
  loadPopularRestaurants();
  loadForYouRestaurants();
}

function renderRecoCard(r) {
  return `
    <div class="reco-card" onclick="window.location.href='/restaurant/${r.id}'">
      ${r.cover_image
        ? `<img class="reco-card-image" src="${r.cover_image}" alt="${r.name}">`
        : `<div class="reco-card-placeholder">${cuisineEmoji(r.cuisine)}</div>`}
      <div class="reco-card-body">
        <div class="reco-card-cuisine">${r.cuisine}</div>
        <h3 class="reco-card-title">${r.name}</h3>
        <div class="reco-card-meta">
          <span>⭐ ${parseFloat(r.rating).toFixed(1)}</span>
          <span>${r.price_range}</span>
          <span>📍 ${r.city}</span>
        </div>
      </div>
    </div>`;
}

async function loadTrendingCuisines() {
  const section = document.getElementById('trending-cuisines-section');
  const grid = document.getElementById('trending-cuisines-grid');
  if (!section || !grid) return;

  try {
    const { cuisines } = await api('/api/recommendations/trending-cuisines');
    if (cuisines.length === 0) return;
    section.style.display = 'block';

    const cuisineEmojiMap = {
      'North Indian': '🍛', 'South Indian': '🥘', 'Mughlai': '🍖', 'Bengali': '🐟',
      'Gujarati': '🥣', 'Kerala': '🥥', 'Hyderabadi': '🍚', 'Chettinad': '🌶️',
      'Rajasthani': '🏜️', 'Himachali': '🏔️', 'Maharashtrian': '🥘',
    };

    grid.innerHTML = cuisines.map(c => `
      <div class="trending-cuisine-card" onclick="document.getElementById('smart-search-input').value='${c.cuisine} restaurants';performSmartSearch('${c.cuisine} restaurants');">
        <div class="trending-cuisine-emoji">${cuisineEmojiMap[c.cuisine] || '🍽️'}</div>
        <div class="trending-cuisine-name">${c.cuisine}</div>
        <div class="trending-cuisine-meta">
          <span>⭐ ${c.avg_rating}</span>
          <span>${c.restaurant_count} restaurants</span>
        </div>
      </div>
    `).join('');
  } catch (err) { console.error('Trending cuisines error:', err); }
}

async function loadPopularRestaurants() {
  const section = document.getElementById('popular-section');
  const scroll = document.getElementById('popular-scroll');
  if (!section || !scroll) return;

  try {
    const { restaurants } = await api('/api/recommendations/popular');
    if (restaurants.length === 0) return;
    section.style.display = 'block';
    scroll.innerHTML = restaurants.map(r => renderRecoCard(r)).join('');
  } catch (err) { console.error('Popular error:', err); }
}

async function loadForYouRestaurants() {
  const section = document.getElementById('for-you-section');
  const scroll = document.getElementById('for-you-scroll');
  const subtitle = document.getElementById('for-you-subtitle');
  if (!section || !scroll) return;

  try {
    const { restaurants, basedOn, preferences } = await api('/api/recommendations/for-you');
    if (restaurants.length === 0) return;
    section.style.display = 'block';

    if (basedOn === 'preferences' && preferences) {
      subtitle.textContent = `Because you love ${preferences.cuisines.join(', ')} cuisine`;
    } else {
      subtitle.textContent = 'Top-rated restaurants you should try';
    }

    scroll.innerHTML = restaurants.map(r => renderRecoCard(r)).join('');
  } catch (err) { console.error('For You error:', err); }
}

async function loadSimilarRestaurants(restaurantId) {
  const section = document.getElementById('similar-section');
  const scroll = document.getElementById('similar-scroll');
  if (!section || !scroll) return;

  try {
    const { restaurants } = await api(`/api/recommendations/similar/${restaurantId}`);
    if (restaurants.length === 0) return;
    section.style.display = 'block';
    scroll.innerHTML = restaurants.map(r => renderRecoCard(r)).join('');
  } catch (err) { console.error('Similar error:', err); }
}

// ════════════════════════════════════════════════════════════════
//  SMART ANALYTICS (Admin)
// ════════════════════════════════════════════════════════════════
const chartColors = {
  primary: 'rgba(139, 92, 246, 0.8)',
  primaryLight: 'rgba(139, 92, 246, 0.2)',
  success: 'rgba(16, 185, 129, 0.8)',
  successLight: 'rgba(16, 185, 129, 0.2)',
  danger: 'rgba(239, 68, 68, 0.8)',
  dangerLight: 'rgba(239, 68, 68, 0.2)',
  warning: 'rgba(245, 158, 11, 0.8)',
  warningLight: 'rgba(245, 158, 11, 0.2)',
  info: 'rgba(59, 130, 246, 0.8)',
  infoLight: 'rgba(59, 130, 246, 0.2)',
  palette: [
    'rgba(139, 92, 246, 0.8)', 'rgba(16, 185, 129, 0.8)', 'rgba(245, 158, 11, 0.8)',
    'rgba(59, 130, 246, 0.8)', 'rgba(236, 72, 153, 0.8)', 'rgba(34, 211, 238, 0.8)',
    'rgba(251, 146, 60, 0.8)', 'rgba(163, 230, 53, 0.8)', 'rgba(232, 121, 249, 0.8)',
    'rgba(249, 115, 22, 0.8)'
  ],
  paletteBg: [
    'rgba(139, 92, 246, 0.15)', 'rgba(16, 185, 129, 0.15)', 'rgba(245, 158, 11, 0.15)',
    'rgba(59, 130, 246, 0.15)', 'rgba(236, 72, 153, 0.15)', 'rgba(34, 211, 238, 0.15)',
    'rgba(251, 146, 60, 0.15)', 'rgba(163, 230, 53, 0.15)', 'rgba(232, 121, 249, 0.15)',
    'rgba(249, 115, 22, 0.15)'
  ]
};

const chartDefaults = {
  responsive: true,
  maintainAspectRatio: false,
  plugins: {
    legend: { labels: { color: '#a1a1aa', font: { family: "'Inter', sans-serif" } } }
  },
  scales: {
    x: { ticks: { color: '#71717a' }, grid: { color: 'rgba(255,255,255,0.05)' } },
    y: { ticks: { color: '#71717a' }, grid: { color: 'rgba(255,255,255,0.05)' } }
  }
};

async function loadAllAnalytics() {
  loadPeakHoursChart();
  loadDailyTrendChart();
  loadPopularTablesChart();
  loadGuestDistChart();
  loadCustomerInsights();
  loadWeeklyHeatmap();
}

async function loadPeakHoursChart() {
  try {
    const { data } = await api('/api/admin/analytics/peak-hours');
    const canvas = document.getElementById('peak-hours-chart');
    if (!canvas || data.length === 0) return;

    new Chart(canvas, {
      type: 'bar',
      data: {
        labels: data.map(d => d.time_slot),
        datasets: [{
          label: 'Bookings',
          data: data.map(d => d.count),
          backgroundColor: data.map((_, i) => chartColors.palette[i % chartColors.palette.length]),
          borderColor: data.map((_, i) => chartColors.palette[i % chartColors.palette.length]),
          borderWidth: 1,
          borderRadius: 8,
          borderSkipped: false
        }]
      },
      options: {
        ...chartDefaults,
        plugins: { ...chartDefaults.plugins, legend: { display: false } },
        scales: {
          ...chartDefaults.scales,
          y: { ...chartDefaults.scales.y, beginAtZero: true, ticks: { ...chartDefaults.scales.y.ticks, stepSize: 1 } }
        }
      }
    });
  } catch (err) { console.error('Peak hours chart error:', err); }
}

async function loadDailyTrendChart() {
  try {
    const { data } = await api('/api/admin/analytics/daily-trend?days=30');
    const canvas = document.getElementById('daily-trend-chart');
    if (!canvas || data.length === 0) return;

    new Chart(canvas, {
      type: 'line',
      data: {
        labels: data.map(d => {
          const date = new Date(d.date + 'T00:00:00');
          return date.toLocaleDateString('en-IN', { month: 'short', day: 'numeric' });
        }),
        datasets: [
          {
            label: 'Total',
            data: data.map(d => d.count),
            borderColor: chartColors.primary,
            backgroundColor: chartColors.primaryLight,
            fill: true,
            tension: 0.4,
            pointRadius: 3,
            pointBackgroundColor: chartColors.primary
          },
          {
            label: 'Confirmed',
            data: data.map(d => d.confirmed),
            borderColor: chartColors.success,
            backgroundColor: 'transparent',
            tension: 0.4,
            pointRadius: 2,
            borderDash: [5, 5]
          },
          {
            label: 'Cancelled',
            data: data.map(d => d.cancelled),
            borderColor: chartColors.danger,
            backgroundColor: 'transparent',
            tension: 0.4,
            pointRadius: 2,
            borderDash: [5, 5]
          }
        ]
      },
      options: {
        ...chartDefaults,
        scales: {
          ...chartDefaults.scales,
          y: { ...chartDefaults.scales.y, beginAtZero: true, ticks: { ...chartDefaults.scales.y.ticks, stepSize: 1 } }
        }
      }
    });
  } catch (err) { console.error('Daily trend chart error:', err); }
}

async function loadPopularTablesChart() {
  try {
    const { data } = await api('/api/admin/analytics/popular-tables');
    const canvas = document.getElementById('popular-tables-chart');
    if (!canvas || data.length === 0) return;

    new Chart(canvas, {
      type: 'doughnut',
      data: {
        labels: data.map(d => `${d.name} (${d.capacity} seats)`),
        datasets: [{
          data: data.map(d => d.bookings),
          backgroundColor: data.map((_, i) => chartColors.palette[i % chartColors.palette.length]),
          borderColor: 'rgba(0,0,0,0.2)',
          borderWidth: 2,
          hoverOffset: 8
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            position: 'bottom',
            labels: { color: '#a1a1aa', padding: 12, font: { family: "'Inter', sans-serif", size: 11 } }
          }
        }
      }
    });
  } catch (err) { console.error('Popular tables chart error:', err); }
}

async function loadGuestDistChart() {
  try {
    const { data } = await api('/api/admin/analytics/guest-distribution');
    const canvas = document.getElementById('guest-dist-chart');
    if (!canvas || data.length === 0) return;

    new Chart(canvas, {
      type: 'polarArea',
      data: {
        labels: data.map(d => `${d.guests} Guest${d.guests > 1 ? 's' : ''}`),
        datasets: [{
          data: data.map(d => d.count),
          backgroundColor: data.map((_, i) => chartColors.paletteBg[i % chartColors.paletteBg.length]),
          borderColor: data.map((_, i) => chartColors.palette[i % chartColors.palette.length]),
          borderWidth: 2
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            position: 'bottom',
            labels: { color: '#a1a1aa', padding: 12, font: { family: "'Inter', sans-serif", size: 11 } }
          }
        },
        scales: {
          r: {
            ticks: { color: '#71717a', backdropColor: 'transparent' },
            grid: { color: 'rgba(255,255,255,0.08)' }
          }
        }
      }
    });
  } catch (err) { console.error('Guest dist chart error:', err); }
}

async function loadCustomerInsights() {
  try {
    const { data } = await api('/api/admin/analytics/customer-insights');
    document.getElementById('insight-total-customers').textContent = data.totalCustomers || 0;
    document.getElementById('insight-repeat-customers').textContent = data.repeatCustomers || 0;
    document.getElementById('insight-retention').textContent = (data.retentionRate || 0) + '%';
    document.getElementById('insight-cancel-rate').textContent = (data.cancellationRate || 0) + '%';
    document.getElementById('insight-avg-party').textContent = data.avgPartySize || 0;
  } catch (err) { console.error('Customer insights error:', err); }
}

async function loadWeeklyHeatmap() {
  try {
    const { data } = await api('/api/admin/analytics/weekly-heatmap');
    const container = document.getElementById('weekly-heatmap');
    if (!container) return;

    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const timeSlots = ['11:00 AM', '11:30 AM', '12:00 PM', '12:30 PM', '1:00 PM', '1:30 PM', '2:00 PM',
                       '5:00 PM', '5:30 PM', '6:00 PM', '6:30 PM', '7:00 PM', '7:30 PM', '8:00 PM', '8:30 PM', '9:00 PM'];

    // Build lookup
    const lookup = {};
    let maxCount = 1;
    data.forEach(d => {
      const key = `${d.day_of_week}-${d.time_slot}`;
      lookup[key] = d.count;
      if (d.count > maxCount) maxCount = d.count;
    });

    let html = '<div class="heatmap-grid">';
    // Header row
    html += '<div class="heatmap-label"></div>';
    timeSlots.forEach(t => { html += `<div class="heatmap-header">${t}</div>`; });

    // Data rows
    for (let day = 1; day <= 7; day++) {
      html += `<div class="heatmap-label">${days[day - 1]}</div>`;
      for (const slot of timeSlots) {
        const count = lookup[`${day}-${slot}`] || 0;
        const intensity = count / maxCount;
        const hue = 262; // purple
        const bgColor = count > 0
          ? `hsla(${hue}, 72%, 60%, ${0.15 + intensity * 0.75})`
          : 'rgba(255,255,255,0.03)';
        html += `<div class="heatmap-cell" style="background:${bgColor}" title="${days[day-1]} ${slot}: ${count} bookings">${count > 0 ? count : ''}</div>`;
      }
    }
    html += '</div>';
    container.innerHTML = html;
  } catch (err) { console.error('Weekly heatmap error:', err); }
}
