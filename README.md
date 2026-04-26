# 🍽️ Smart Restaurant Reservation System

An AI-powered multi-restaurant reservation marketplace built with Node.js, Express, and MySQL. Features smart search powered by Google Gemini AI, personalized recommendations, and an interactive analytics dashboard.

## ✨ Features

- **Multi-Restaurant Marketplace** — Browse and reserve tables across multiple restaurants
- **AI Smart Search** — Natural language search powered by Google Gemini API
- **Recommendation Engine** — Personalized restaurant suggestions based on user preferences
- **Analytics Dashboard** — Real-time insights on bookings, peak hours, and customer trends
- **Location-Based Filtering** — Filter restaurants by state and city (India)
- **Admin Panel** — Restaurant owners can manage menus, photos, and reservations
- **User Authentication** — Secure login/registration with session management

## 🛠️ Tech Stack

| Layer | Technology |
|-------|-----------|
| **Backend** | Node.js, Express.js |
| **Database** | MySQL |
| **AI/ML** | Google Gemini API |
| **Frontend** | HTML, CSS, JavaScript |
| **Authentication** | bcrypt.js, Express Sessions |
| **File Uploads** | Multer |

## 🚀 Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) (v18+)
- [MySQL](https://www.mysql.com/) (v8+)
- [Google Gemini API Key](https://aistudio.google.com/apikey)

### Installation

1. **Clone the repository**
   ```bash
   git clone https://github.com/YOUR_USERNAME/restaurant-reservation.git
   cd restaurant-reservation
   ```

2. **Install dependencies**
   ```bash
   npm install
   ```

3. **Configure environment variables**
   ```bash
   cp .env.example .env
   ```
   Edit `.env` with your database credentials and Gemini API key.

4. **Set up the database**
   - Create a MySQL database named `restaurant_reservation`
   - The tables are auto-created on first run

5. **Start the server**
   ```bash
   npm start
   ```

6. **Open your browser** and navigate to `http://localhost:3000`

## 📁 Project Structure

```
restaurant-reservation/
├── server.js              # Express server & API routes
├── db.js                  # Database connection & schema
├── ai.js                  # Gemini AI integration
├── package.json
├── .env.example           # Environment variable template
├── public/
│   ├── index.html         # Landing page
│   ├── restaurants.html   # Restaurant listing
│   ├── restaurant.html    # Restaurant detail & booking
│   ├── my-reservations.html
│   ├── admin.html         # Admin dashboard
│   ├── register.html      # User registration
│   ├── app.js             # Frontend JavaScript
│   └── styles.css         # Stylesheet
└── uploads/               # Restaurant images
```

## 📝 License

This project is for educational purposes.
