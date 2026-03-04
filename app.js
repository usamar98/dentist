// ── Australian Dentist Directory App ──────────────────
(function () {
    'use strict';

    const ITEMS_PER_PAGE = 12;
    let allData = [];
    let filteredData = [];
    let currentPage = 1;

    // DOM elements
    const searchInput = document.getElementById('searchInput');
    const cityFilter = document.getElementById('cityFilter');
    const stateFilter = document.getElementById('stateFilter');
    const cardsGrid = document.getElementById('cardsGrid');
    const pagination = document.getElementById('pagination');
    const resultsInfo = document.getElementById('resultsInfo');
    const loadingState = document.getElementById('loadingState');
    const statClinics = document.getElementById('statClinics');
    const statDentists = document.getElementById('statDentists');
    const statCities = document.getElementById('statCities');

    // ── Load Data ────────────────────────────
    async function loadData() {
        try {
            const resp = await fetch('data/dentists.json');
            if (!resp.ok) throw new Error('Failed to load data');
            allData = await resp.json();
            filteredData = [...allData];
            populateFilters();
            updateStats();
            renderCards();
        } catch (err) {
            cardsGrid.innerHTML = `
                <div class="empty-state">
                    <div class="emoji">⚠️</div>
                    <p>Could not load dentist data.</p>
                    <p style="font-size:0.85rem; margin-top:8px; color: var(--text-muted)">
                        Run <code>node scraper.js</code> first to generate data/dentists.json
                    </p>
                </div>`;
        }
    }

    // ── Populate Filter Dropdowns ────────────
    function populateFilters() {
        const cities = new Set();
        const states = new Set();
        allData.forEach(d => {
            if (d.city) cities.add(d.city);
            if (d.state) states.add(d.state);
        });

        [...cities].sort().forEach(c => {
            const opt = document.createElement('option');
            opt.value = c;
            opt.textContent = c;
            cityFilter.appendChild(opt);
        });

        [...states].sort().forEach(s => {
            const opt = document.createElement('option');
            opt.value = s;
            opt.textContent = s;
            stateFilter.appendChild(opt);
        });
    }

    // ── Update Stats ─────────────────────────
    function updateStats() {
        const totalDentists = allData.reduce((sum, c) => sum + (c.dentists ? c.dentists.length : 0), 0);
        const cities = new Set(allData.map(d => d.city).filter(Boolean));

        animateNumber(statClinics, allData.length);
        animateNumber(statDentists, totalDentists);
        animateNumber(statCities, cities.size);
    }

    function animateNumber(el, target) {
        let current = 0;
        const step = Math.ceil(target / 30);
        const timer = setInterval(() => {
            current += step;
            if (current >= target) {
                current = target;
                clearInterval(timer);
            }
            el.textContent = current.toLocaleString();
        }, 30);
    }

    // ── Filter Logic ─────────────────────────
    function applyFilters() {
        const query = searchInput.value.toLowerCase().trim();
        const cityVal = cityFilter.value;
        const stateVal = stateFilter.value;

        filteredData = allData.filter(d => {
            // City filter
            if (cityVal && d.city !== cityVal) return false;
            // State filter
            if (stateVal && d.state !== stateVal) return false;
            // Search
            if (query) {
                const clinicMatch = d.clinicName && d.clinicName.toLowerCase().includes(query);
                const dentistMatch = d.dentists && d.dentists.some(
                    dt => dt.name && dt.name.toLowerCase().includes(query)
                );
                const addressMatch = d.address && d.address.toLowerCase().includes(query);
                if (!clinicMatch && !dentistMatch && !addressMatch) return false;
            }
            return true;
        });

        currentPage = 1;
        renderCards();
    }

    // ── Render Cards ─────────────────────────
    function renderCards() {
        const start = (currentPage - 1) * ITEMS_PER_PAGE;
        const end = start + ITEMS_PER_PAGE;
        const pageData = filteredData.slice(start, end);

        resultsInfo.textContent = `Showing ${start + 1}–${Math.min(end, filteredData.length)} of ${filteredData.length} clinics`;

        if (filteredData.length === 0) {
            cardsGrid.innerHTML = `
                <div class="empty-state">
                    <div class="emoji">🔍</div>
                    <p>No clinics match your search</p>
                </div>`;
            pagination.innerHTML = '';
            return;
        }

        cardsGrid.innerHTML = pageData.map((d, i) => createCard(d, i)).join('');
        renderPagination();
    }

    function createCard(d, index) {
        const delay = index * 0.05;
        const phone = d.phone || '';
        const displayPhone = phone.replace(/[^\d()\s-+]/g, '');

        // Info rows
        let infoHtml = '';
        if (d.address) {
            infoHtml += `<div class="info-row"><span class="icon">📍</span><span>${escHtml(d.address)}</span></div>`;
        }
        if (phone) {
            infoHtml += `<div class="info-row"><span class="icon">📞</span><a href="tel:${phone}">${escHtml(displayPhone)}</a></div>`;
        }
        if (d.email) {
            infoHtml += `<div class="info-row"><span class="icon">✉️</span><a href="mailto:${escHtml(d.email)}">${escHtml(d.email)}</a></div>`;
        }
        if (d.website) {
            const domain = safeDomain(d.website);
            infoHtml += `<div class="info-row"><span class="icon">🌐</span><a href="${escHtml(d.website)}" target="_blank" rel="noopener">${escHtml(domain)}</a></div>`;
        }

        // Staff tags
        let staffHtml = '';
        if (d.dentists && d.dentists.length > 0) {
            const tags = d.dentists.map(dt =>
                `<span class="staff-tag">${escHtml(dt.name)}${dt.specialty ? ` <span class="specialty">· ${escHtml(dt.specialty)}</span>` : ''}</span>`
            ).join('');
            staffHtml = `
                <div class="staff-section">
                    <div class="staff-label">Dentists & Staff (${d.dentists.length})</div>
                    <div class="staff-tags">${tags}</div>
                </div>`;
        }

        // Hours
        let hoursHtml = '';
        if (d.openingHours && Object.keys(d.openingHours).length > 0) {
            const id = 'hours-' + index;
            const rows = Object.entries(d.openingHours).map(([day, time]) =>
                `<div class="hours-row"><span class="day">${day}</span><span>${time}</span></div>`
            ).join('');
            hoursHtml = `
                <div class="hours-toggle">
                    <button class="hours-btn" onclick="toggleHours('${id}')">🕐 View Opening Hours</button>
                    <div class="hours-list" id="${id}">${rows}</div>
                </div>`;
        }

        // Actions
        let actionsHtml = '';
        const actions = [];
        if (d.bookingUrl) {
            actions.push(`<a href="${escHtml(d.bookingUrl)}" target="_blank" rel="noopener" class="action-btn primary">📅 Book Online</a>`);
        }
        if (d.detailUrl) {
            actions.push(`<a href="${escHtml(d.detailUrl)}" target="_blank" rel="noopener" class="action-btn secondary">View Profile</a>`);
        }
        if (actions.length) {
            actionsHtml = `<div class="card-actions">${actions.join('')}</div>`;
        }

        return `
        <div class="dentist-card" style="animation-delay: ${delay}s">
            <div class="card-header">
                <div class="clinic-name">${escHtml(d.clinicName || 'Unnamed Clinic')}</div>
                ${d.city ? `<span class="city-badge">${escHtml(d.city)}</span>` : ''}
            </div>
            <div class="card-info">${infoHtml}</div>
            ${staffHtml}
            ${hoursHtml}
            ${actionsHtml}
        </div>`;
    }

    // ── Pagination ───────────────────────────
    function renderPagination() {
        const totalPages = Math.ceil(filteredData.length / ITEMS_PER_PAGE);
        if (totalPages <= 1) { pagination.innerHTML = ''; return; }

        let html = '';
        html += `<button class="page-btn" onclick="goToPage(${currentPage - 1})" ${currentPage === 1 ? 'disabled' : ''}>← Prev</button>`;

        const pages = getPageRange(currentPage, totalPages);
        pages.forEach(p => {
            if (p === '...') {
                html += `<span class="page-btn" style="cursor:default;border:none">…</span>`;
            } else {
                html += `<button class="page-btn${p === currentPage ? ' active' : ''}" onclick="goToPage(${p})">${p}</button>`;
            }
        });

        html += `<button class="page-btn" onclick="goToPage(${currentPage + 1})" ${currentPage === totalPages ? 'disabled' : ''}>Next →</button>`;
        pagination.innerHTML = html;
    }

    function getPageRange(current, total) {
        if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
        if (current <= 3) return [1, 2, 3, 4, '...', total];
        if (current >= total - 2) return [1, '...', total - 3, total - 2, total - 1, total];
        return [1, '...', current - 1, current, current + 1, '...', total];
    }

    // ── Helpers ──────────────────────────────
    function escHtml(str) {
        if (!str) return '';
        return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function safeDomain(url) {
        try {
            return new URL(url).hostname.replace('www.', '');
        } catch {
            return url.substring(0, 40);
        }
    }

    // ── Global Functions ─────────────────────
    window.goToPage = function (page) {
        const totalPages = Math.ceil(filteredData.length / ITEMS_PER_PAGE);
        if (page < 1 || page > totalPages) return;
        currentPage = page;
        renderCards();
        document.querySelector('.controls').scrollIntoView({ behavior: 'smooth', block: 'start' });
    };

    window.toggleHours = function (id) {
        const el = document.getElementById(id);
        if (el) el.classList.toggle('open');
    };

    // ── Event Listeners ──────────────────────
    let searchTimeout;
    searchInput.addEventListener('input', () => {
        clearTimeout(searchTimeout);
        searchTimeout = setTimeout(applyFilters, 300);
    });

    cityFilter.addEventListener('change', applyFilters);
    stateFilter.addEventListener('change', applyFilters);

    // ── Init ─────────────────────────────────
    loadData();
})();
