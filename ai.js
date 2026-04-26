// ═══════════════════════════════════════════════════════════════
//  AI MODULE — Gemini-powered Smart Search
// ═══════════════════════════════════════════════════════════════
const { GoogleGenerativeAI } = require('@google/generative-ai');

let model = null;

function initAI() {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        console.log('⚠️  GEMINI_API_KEY not set — Smart Search will use fallback keyword matching');
        return false;
    }
    try {
        const genAI = new GoogleGenerativeAI(apiKey);
        model = genAI.getGenerativeModel({ model: 'gemini-2.0-flash' });
        console.log('✔ Gemini AI initialized for Smart Search');
        return true;
    } catch (err) {
        console.error('❌ Failed to initialize Gemini:', err.message);
        return false;
    }
}

/**
 * Parse a natural language restaurant search query into structured filters.
 * Returns: { cuisine, city, state, priceRange, maxPrice, minRating, keywords[], mood, dietary }
 */
async function parseSearchQuery(query, availableData) {
    if (!model) return fallbackParse(query, availableData);

    const systemPrompt = `You are a search query parser for an Indian restaurant reservation platform.

Available cuisines: ${availableData.cuisines.join(', ')}
Available cities: ${availableData.cities.join(', ')}
Available states: ${availableData.states.join(', ')}

Parse the user's search query and return a JSON object with these fields (use null for unmentioned):
{
  "cuisine": "matching cuisine or null",
  "city": "matching city or null",
  "state": "matching state or null",
  "priceRange": "₹ or ₹₹ or ₹₹₹ or ₹₹₹₹ or null",
  "maxPrice": number or null (max price per dish in rupees),
  "minRating": number or null (minimum rating 1-5),
  "keywords": ["array","of","food","keywords"],
  "mood": "romantic|family|casual|celebration|business or null",
  "dietary": "vegetarian|vegan|non-veg|null",
  "sortBy": "rating|price_low|price_high|null"
}

Important rules:
- Match cuisines/cities/states fuzzy (e.g., "hyderabadi" → "Hyderabadi", "chennai" → "Chennai")
- "cheap" → priceRange "₹", "expensive"/"fine dining" → "₹₹₹₹"
- "best" → sortBy "rating", minRating 4.0
- "biryani" → keywords ["biryani"], also check if Hyderabadi cuisine fits
- Return ONLY valid JSON, no markdown, no explanation`;

    try {
        const result = await model.generateContent([
            { text: systemPrompt },
            { text: `User query: "${query}"` }
        ]);
        const text = result.response.text().trim();
        // Extract JSON from possible markdown code blocks
        const jsonMatch = text.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
            return JSON.parse(jsonMatch[0]);
        }
        return fallbackParse(query, availableData);
    } catch (err) {
        console.error('Gemini parse error:', err.message);
        return fallbackParse(query, availableData);
    }
}

/**
 * Fallback keyword-based parsing when Gemini is not available
 */
function fallbackParse(query, availableData) {
    const q = query.toLowerCase();
    const result = {
        cuisine: null, city: null, state: null,
        priceRange: null, maxPrice: null, minRating: null,
        keywords: [], mood: null, dietary: null, sortBy: null
    };

    // Match city
    for (const city of availableData.cities) {
        if (q.includes(city.toLowerCase())) { result.city = city; break; }
    }

    // Match state
    for (const state of availableData.states) {
        if (q.includes(state.toLowerCase())) { result.state = state; break; }
    }

    // Match cuisine
    for (const cuisine of availableData.cuisines) {
        if (q.includes(cuisine.toLowerCase())) { result.cuisine = cuisine; break; }
    }

    // Price keywords
    if (q.includes('cheap') || q.includes('budget') || q.includes('affordable')) result.priceRange = '₹';
    if (q.includes('moderate') || q.includes('mid-range')) result.priceRange = '₹₹';
    if (q.includes('upscale') || q.includes('premium')) result.priceRange = '₹₹₹';
    if (q.includes('fine dining') || q.includes('luxury') || q.includes('expensive')) result.priceRange = '₹₹₹₹';

    // Price number extractor
    const priceMatch = q.match(/under\s*(?:₹|rs\.?|inr)?\s*(\d+)/i) || q.match(/below\s*(?:₹|rs\.?|inr)?\s*(\d+)/i);
    if (priceMatch) result.maxPrice = parseInt(priceMatch[1]);

    // Rating
    if (q.includes('best') || q.includes('top') || q.includes('highest rated')) {
        result.minRating = 4.0;
        result.sortBy = 'rating';
    }

    // Mood
    if (q.includes('romantic') || q.includes('date')) result.mood = 'romantic';
    if (q.includes('family')) result.mood = 'family';
    if (q.includes('celebration') || q.includes('birthday') || q.includes('party')) result.mood = 'celebration';

    // Dietary
    if (q.includes('vegetarian') || q.includes('veg ') || q.match(/\bveg\b/)) result.dietary = 'vegetarian';
    if (q.includes('non-veg') || q.includes('non veg') || q.includes('meat') || q.includes('chicken') || q.includes('mutton')) result.dietary = 'non-veg';

    // Extract food keywords (common Indian dishes)
    const foodWords = ['biryani', 'dosa', 'idli', 'thali', 'kebab', 'curry', 'tandoori', 'paneer',
        'chicken', 'mutton', 'fish', 'prawn', 'naan', 'roti', 'paratha', 'samosa',
        'chaat', 'dal', 'rice', 'dessert', 'sweet', 'spicy', 'mild', 'seafood',
        'coffee', 'tea', 'lassi', 'kulcha', 'korma', 'tikka', 'masala'];
    for (const word of foodWords) {
        if (q.includes(word)) result.keywords.push(word);
    }

    return result;
}

/**
 * Generate a smart search summary for the results
 */
async function generateSearchSummary(query, filters, resultCount) {
    if (!model) {
        if (resultCount === 0) return `No restaurants found for "${query}". Try a different search.`;
        return `Found ${resultCount} restaurant${resultCount > 1 ? 's' : ''} matching your search.`;
    }

    try {
        const result = await model.generateContent([
            { text: 'You are a friendly restaurant concierge. Write a single short sentence (max 15 words) summarizing the search results. Be helpful and warm. No quotes around the response.' },
            { text: `Query: "${query}", Filters applied: ${JSON.stringify(filters)}, Results found: ${resultCount}` }
        ]);
        return result.response.text().trim();
    } catch {
        return `Found ${resultCount} restaurant${resultCount > 1 ? 's' : ''} for you.`;
    }
}

module.exports = { initAI, parseSearchQuery, generateSearchSummary };
