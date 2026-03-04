const axios = require('axios');
const cheerio = require('cheerio');
const fs = require('fs');
const path = require('path');

// ──── Configuration ────────────────────────────────────────
const BASE_URL = 'https://www.dentist.com.au';
const HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'en-AU,en;q=0.9'
};

// Major Australian cities to scrape
const CITIES = [
    { state: 'nsw', city: 'sydney' },
    { state: 'vic', city: 'melbourne' },
    { state: 'qld', city: 'brisbane' },
    { state: 'wa', city: 'perth' },
    { state: 'sa', city: 'adelaide' },
    { state: 'tas', city: 'hobart' },
    { state: 'nt', city: 'darwin' },
    { state: 'act', city: 'canberra' },
];

const DELAY_MS = 1500; // Delay between requests to be respectful

// ──── Helpers ──────────────────────────────────────────────
function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

async function fetchPage(url) {
    try {
        const { data } = await axios.get(url, { headers: HEADERS, timeout: 15000 });
        return data;
    } catch (err) {
        console.error(`  ✗ Failed to fetch ${url}: ${err.message}`);
        return null;
    }
}

function cleanText(text) {
    return text ? text.replace(/\s+/g, ' ').trim() : '';
}

// ──── Step 1: Get detail page links from a city listing ───
async function getDetailLinks(state, city) {
    const url = `${BASE_URL}/dentist/${state}/${city}`;
    console.log(`\n📍 Scraping listing: ${url}`);

    const html = await fetchPage(url);
    if (!html) return [];

    const $ = cheerio.load(html);
    const links = new Set();

    $('a[href*="/dentist-detail/"]').each((i, el) => {
        let href = $(el).attr('href');
        if (href) {
            if (!href.startsWith('http')) href = BASE_URL + href;
            links.add(href);
        }
    });

    console.log(`  Found ${links.size} unique clinic links`);
    return Array.from(links);
}

// ──── Step 2: Scrape a single detail page ─────────────────
async function scrapeDetailPage(url) {
    const html = await fetchPage(url);
    if (!html) return null;

    const $ = cheerio.load(html);

    // Clinic name
    const clinicName = cleanText($('h1').first().text());

    // Phone
    const phoneEl = $('a[href^="tel:"]').first();
    const phone = phoneEl.length ? phoneEl.attr('href').replace('tel:', '').trim() : '';

    // Address - try multiple strategies
    let address = '';
    // Strategy 1: itemprop
    const street = $('[itemprop="streetAddress"]').text().trim();
    const locality = $('[itemprop="addressLocality"]').text().trim();
    const region = $('[itemprop="addressRegion"]').text().trim();
    const postal = $('[itemprop="postalCode"]').text().trim();
    if (street || locality) {
        address = [street, locality, region, postal].filter(Boolean).join(', ');
    }
    // Strategy 2: look for address text patterns near h1
    if (!address) {
        const bodyText = $('body').text();
        const addrMatch = bodyText.match(/(\d+[A-Za-z]?\s+[\w\s]+(?:Street|St|Road|Rd|Avenue|Ave|Drive|Dr|Lane|Ln|Place|Pl|Boulevard|Blvd|Way|Court|Ct|Parade|Pde|Terrace|Tce)[\w\s,]*(?:NSW|VIC|QLD|WA|SA|TAS|NT|ACT)\s*\d{4})/i);
        if (addrMatch) address = cleanText(addrMatch[1]);
    }
    // Strategy 3: look for text that contains the state + postcode near the clinic
    if (!address) {
        $('p, div, span').each((i, el) => {
            if (address) return;
            const text = $(el).text().trim();
            if (text.match(/\b(NSW|VIC|QLD|WA|SA|TAS|NT|ACT)\s+\d{4}\b/) && text.length < 200 && text.length > 10) {
                address = cleanText(text);
            }
        });
    }

    // Website URL
    let website = '';
    $('a').each((i, el) => {
        if (website) return;
        const text = $(el).text().trim().toUpperCase();
        const href = $(el).attr('href') || '';
        if (text === 'WEBSITE' && href && !href.includes('dentist.com.au')) {
            website = href;
        }
    });
    // Also try itemprop=url
    if (!website) {
        $('[itemprop="url"]').each((i, el) => {
            const href = $(el).attr('href') || $(el).attr('content') || '';
            if (href && !href.includes('dentist.com.au')) {
                website = href;
            }
        });
    }

    // Email
    let email = '';
    $('a[href^="mailto:"]').each((i, el) => {
        if (!email) email = $(el).attr('href').replace('mailto:', '').trim();
    });

    // Staff / Dentists
    const dentists = [];
    const seenNames = new Set();

    // Method 1: From links to dentist profiles
    $('a').each((i, el) => {
        const href = $(el).attr('href') || '';
        if (href.match(/\/(general-dentist|orthodontist|oral-surgeon|dental-hygienist|endodontist|periodontist|prosthodontist|paediatric-dentist|dental-therapist)\//)) {
            const name = cleanText($(el).text());
            const skipNames = ['more info', 'read more', 'view profile', 'book online', 'contact us', 'email', 'website'];
            if (name.length > 3 && name.length < 60 && !seenNames.has(name) && !skipNames.includes(name.toLowerCase())) {
                seenNames.add(name);
                // Try to find specialty from parent h3
                const parentH3 = $(el).closest('h3');
                let specialty = '';
                if (parentH3.length) {
                    const h3Text = parentH3.text();
                    const specMatch = h3Text.match(/(General Dentist|Orthodontist|Oral Surgeon|Dental Hygienist|Endodontist|Periodontist|Prosthodontist|Paediatric Dentist|Dental Therapist)/i);
                    if (specMatch) specialty = specMatch[1];
                }
                // If no specialty from h3, derive from URL
                if (!specialty) {
                    const urlSpec = href.match(/\/(general-dentist|orthodontist|oral-surgeon|dental-hygienist|endodontist|periodontist|prosthodontist|paediatric-dentist|dental-therapist)\//);
                    if (urlSpec) specialty = urlSpec[1].replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
                }
                dentists.push({ name, specialty });
            }
        }
    });

    // Method 2: From h3 headings with "IN" pattern
    if (dentists.length === 0) {
        $('h3').each((i, el) => {
            const text = cleanText($(el).text());
            const match = text.match(/^(.+?)(General Dentist|Orthodontist|Oral Surgeon|Dental Hygienist|Endodontist|Periodontist|Prosthodontist)\s+IN\s+/i);
            if (match) {
                const name = cleanText(match[1]);
                const specialty = match[2];
                if (!seenNames.has(name)) {
                    seenNames.add(name);
                    dentists.push({ name, specialty });
                }
            }
        });
    }

    // Opening Hours
    const openingHours = {};
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const pageText = $('body').text();
    days.forEach(day => {
        const regex = new RegExp(day + '\\s*([\\d:]+\\s*(?:am|pm)\\s*-\\s*[\\d:]+\\s*(?:am|pm))', 'i');
        const match = pageText.match(regex);
        if (match) openingHours[day] = cleanText(match[1]);
    });

    // Booking URL
    let bookingUrl = '';
    $('a').each((i, el) => {
        if (bookingUrl) return;
        const text = $(el).text().trim().toUpperCase();
        const href = $(el).attr('href') || '';
        if ((text.includes('BOOK') || text.includes('APPOINTMENT')) && href && href.startsWith('http')) {
            bookingUrl = href;
        }
    });

    // Extract city/state from URL
    const urlParts = url.match(/dentist-detail\/(\w+)\/([^/]+)\//);
    const stateFromUrl = urlParts ? urlParts[1].toUpperCase() : '';
    const cityFromUrl = urlParts ? urlParts[2].replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) : '';

    return {
        clinicName,
        phone,
        address,
        city: cityFromUrl,
        state: stateFromUrl,
        website,
        email,
        bookingUrl,
        dentists,
        openingHours,
        detailUrl: url,
        scrapedAt: new Date().toISOString()
    };
}

// ──── Main ────────────────────────────────────────────────
async function main() {
    console.log('🦷 Dentist.com.au Scraper');
    console.log('═'.repeat(50));

    const allDentists = [];
    let totalLinks = 0;

    for (const { state, city } of CITIES) {
        const links = await getDetailLinks(state, city);
        totalLinks += links.length;

        for (let i = 0; i < links.length; i++) {
            const link = links[i];
            console.log(`  [${i + 1}/${links.length}] Scraping: ${link.split('/').pop()}`);

            const data = await scrapeDetailPage(link);
            if (data) {
                allDentists.push(data);
                console.log(`    ✓ ${data.clinicName} (${data.dentists.length} dentists)`);
            }

            await sleep(DELAY_MS);
        }

        console.log(`\n✅ ${city}: ${links.length} clinics scraped`);
        await sleep(DELAY_MS);
    }

    // Save to JSON
    const outputDir = path.join(__dirname, 'data');
    if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });

    const outputPath = path.join(outputDir, 'dentists.json');
    fs.writeFileSync(outputPath, JSON.stringify(allDentists, null, 2), 'utf-8');

    console.log('\n' + '═'.repeat(50));
    console.log(`🎉 Done! Scraped ${allDentists.length} clinics from ${CITIES.length} cities`);
    console.log(`📁 Data saved to: ${outputPath}`);

    // Print summary stats
    const totalDentists = allDentists.reduce((sum, c) => sum + c.dentists.length, 0);
    const withWebsite = allDentists.filter(c => c.website).length;
    const withEmail = allDentists.filter(c => c.email).length;
    const withPhone = allDentists.filter(c => c.phone).length;

    console.log(`\n📊 Summary:`);
    console.log(`   Clinics: ${allDentists.length}`);
    console.log(`   Dentists: ${totalDentists}`);
    console.log(`   With phone: ${withPhone}`);
    console.log(`   With website: ${withWebsite}`);
    console.log(`   With email: ${withEmail}`);
}

main().catch(console.error);
