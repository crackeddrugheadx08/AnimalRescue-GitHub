// ============ ANIMAL RESCUE FRONTEND APP ============

const App = (function() {
    // ============ STATE ============
    let currentUser = null;

    // ============ UTILITY FUNCTIONS ============

    function showAlert(containerId, message, type = 'error') {
        const container = document.getElementById(containerId);
        if (!container) return;

        const alert = document.createElement('div');
        alert.className = `alert alert-${type}`;
        alert.textContent = message;
        container.innerHTML = '';
        container.appendChild(alert);

        // Auto-dismiss success alerts
        if (type === 'success') {
            setTimeout(() => alert.remove(), 5000);
        }
    }

    function clearAlert(containerId) {
        const container = document.getElementById(containerId);
        if (container) container.innerHTML = '';
    }

    function setFieldError(fieldId, message) {
        const field = document.getElementById(fieldId);
        const errorEl = document.getElementById(fieldId + '-error');
        if (field) field.classList.add('error');
        if (errorEl) {
            errorEl.textContent = message;
            errorEl.classList.add('visible');
        }
    }

    function clearFieldError(fieldId) {
        const field = document.getElementById(fieldId);
        const errorEl = document.getElementById(fieldId + '-error');
        if (field) field.classList.remove('error');
        if (errorEl) {
            errorEl.textContent = '';
            errorEl.classList.remove('visible');
        }
    }

    function clearAllFieldErrors(formId) {
        const form = document.getElementById(formId);
        if (!form) return;
        form.querySelectorAll('input, textarea, select').forEach(el => {
            clearFieldError(el.id);
        });
    }

    function setLoading(buttonId, loading) {
        const btn = document.getElementById(buttonId);
        if (!btn) return;
        if (loading) {
            btn.originalLabel = btn.textContent;
            btn.disabled = true;
            btn.innerHTML = '<span class="spinner"></span> Please wait...';
        } else {
            btn.disabled = false;
            btn.textContent = btn.originalLabel;
        }
    }

    function parseDate(dateString) {
        // SQLite's CURRENT_TIMESTAMP is UTC.
        return new Date(dateString.includes(' ') ? dateString.replace(' ', 'T') + 'Z' : dateString);
    }

    function formatDate(dateString) {
        const date = parseDate(dateString);
        return date.toLocaleDateString('en-US', {
            year: 'numeric',
            month: 'long',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        });
    }

    function getReportTypeLabel(type) {
        const labels = {
            'stray': 'Stray Animal',
            'lost': 'Lost Pet',
            'sighting': 'Sighting'
        };
        return labels[type] || type;
    }

    function getReportTypeClass(type) {
        return `report-type-${type}`;
    }

    function getStatusLabel(status) {
        const labels = {
            'open': 'Open',
            'claimed': 'Claimed',
            'in_progress': 'In Progress',
            'resolved': 'Resolved'
        };
        return labels[status] || status;
    }

    function getStatusClass(status) {
        return `status-${status.replace('_', '-')}`;
    }

    // ============ API FUNCTIONS ============

    async function apiRequest(url, options = {}) {
        const defaultOptions = {
            headers: {
                'Content-Type': 'application/json'
            },
            credentials: 'include'
        };

        // Don't set Content-Type for FormData
        if (options.body instanceof FormData) {
            delete defaultOptions.headers['Content-Type'];
        }

        const response = await fetch(url, { ...defaultOptions, ...options });
        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
            throw new Error(data.error || `Request failed: ${response.status}`);
        }
        return data;
    }

    async function checkAuth() {
        try {
            const data = await apiRequest('/api/me');
            currentUser = data.loggedIn ? data.user : null;
            return currentUser;
        } catch {
            currentUser = null;
            return null;
        }
    }

    async function logout() {
        try {
            await apiRequest('/api/logout', { method: 'POST' });
            currentUser = null;
            updateNav();
            showAlert('alert-container', 'Logged out successfully', 'success');
        } catch (err) {
            showAlert('alert-container', 'Logout failed: ' + err.message);
        }
    }

    // ============ NAVIGATION ============

    function updateNav() {
        const navElements = {
            'nav-report': document.getElementById('nav-report'),
            'nav-my-reports': document.getElementById('nav-my-reports'),
            'nav-login': document.getElementById('nav-login'),
            'nav-signup': document.getElementById('nav-signup'),
            'btn-logout': document.getElementById('btn-logout')
        };

        if (currentUser) {
            // User is logged in
            if (navElements['nav-report']) navElements['nav-report'].style.display = '';
            if (navElements['nav-my-reports']) navElements['nav-my-reports'].style.display = '';
            if (navElements['nav-login']) navElements['nav-login'].style.display = 'none';
            if (navElements['nav-signup']) navElements['nav-signup'].style.display = 'none';
            if (navElements['btn-logout']) navElements['btn-logout'].style.display = '';
        } else {
            // Guest
            if (navElements['nav-report']) navElements['nav-report'].style.display = 'none';
            if (navElements['nav-my-reports']) navElements['nav-my-reports'].style.display = 'none';
            if (navElements['nav-login']) navElements['nav-login'].style.display = '';
            if (navElements['nav-signup']) navElements['nav-signup'].style.display = '';
            if (navElements['btn-logout']) navElements['btn-logout'].style.display = 'none';
        }

        // Attach logout handler
        const logoutBtn = document.getElementById('btn-logout');
        if (logoutBtn) {
            logoutBtn.onclick = logout;
        }
    }

    // ============ REPORT RENDERING ============

    function createReportCard(report) {
        const card = document.createElement('a');
        card.href = `/report/${report.id}`;
        card.className = 'card report-card';

        const photoHtml = report.photo_filename
            ? `<img loading="lazy" src="/uploads/${encodeURIComponent(report.photo_filename)}" alt="Report photo" class="report-image">`
            : '';

        card.innerHTML = `
            ${photoHtml}
            <div class="card-body">
                <span class="report-type-badge ${getReportTypeClass(report.report_type)}">${getReportTypeLabel(report.report_type)}</span>
                <h3>${escapeHtml(report.animal_type)}</h3>
                <div class="report-meta">
                    <span class="report-meta-item">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z"/>
                            <circle cx="12" cy="10" r="3"/>
                        </svg>
                        ${escapeHtml(report.latest_landmark ?? report.landmark)}
                    </span>
                    <span class="report-meta-item">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/>
                            <line x1="16" y1="2" x2="16" y2="6"/>
                            <line x1="8" y1="2" x2="8" y2="6"/>
                            <line x1="3" y1="10" x2="21" y2="10"/>
                        </svg>
                        ${formatDate(report.latest_seen_at ?? report.created_at)}
                    </span>
                </div>
            </div>
        `;
        const cardBody = card.querySelector('.card-body');
        const statusBadge = document.createElement('span');
        statusBadge.className = `status-badge ${getStatusClass(report.status)}`;
        statusBadge.textContent = getStatusLabel(report.status);
        statusBadge.style.marginTop = '8px';
        cardBody.appendChild(statusBadge);
        return card;
    }

    function escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    // ============ PAGE INITIALIZERS ============

    async function initBrowse() {
        await checkAuth();
        updateNav();

        const listEl = document.getElementById('reports-list');
        const emptyState = document.getElementById('empty-state');
        const container = document.getElementById('reports-container');

        try {
            const reports = await apiRequest('/api/reports');

            const filters = ['all', 'open', 'claimed', 'in_progress', 'resolved'];
            const filteredEmpty = document.getElementById('filtered-empty');

            function selectFilter(selected) {
                const visible = selected === 'all' ? reports : reports.filter(report => report.status === selected);
                listEl.innerHTML = '';
                visible.forEach(report => listEl.appendChild(createReportCard(report)));
                filteredEmpty.hidden = !reports.length || visible.length > 0;
                emptyState.style.display = reports.length ? 'none' : 'block';
                for (const status of filters) {
                    document.getElementById('filter-' + status).setAttribute('aria-pressed', String(status === selected));
                }
            }

            for (const status of filters) {
                document.getElementById('count-' + status).textContent = status === 'all'
                    ? reports.length : reports.filter(report => report.status === status).length;
                document.getElementById('filter-' + status).onclick = () => selectFilter(status);
            }
            selectFilter('all');
        } catch (err) {
            showAlert('alert-container', 'Failed to load reports: ' + err.message);
            container.style.display = 'none';
        }
    }

    function initPasswordToggle() {
        const passwordField = document.getElementById('password');
        const toggle = document.getElementById('toggle-password');
        toggle.onclick = () => {
            const show = passwordField.type === 'password';
            passwordField.type = show ? 'text' : 'password';
            const confirmation = document.getElementById('confirmPassword');
            if (confirmation) confirmation.type = passwordField.type;
            toggle.textContent = show ? 'Hide password' : 'Show password';
        };
    }

    async function initLogin() {
        await checkAuth();
        updateNav();

        // Redirect if already logged in
        if (currentUser) {
            window.location.href = '/';
            return;
        }

        initPasswordToggle();
        const form = document.getElementById('login-form');
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            clearAlert('alert-container');
            clearAllFieldErrors('login-form');
            setLoading('btn-submit', true);

            const formData = new FormData(form);
            const data = {
                email: formData.get('email'),
                password: formData.get('password')
            };

            try {
                await apiRequest('/api/login', {
                    method: 'POST',
                    body: JSON.stringify(data)
                });
                showAlert('alert-container', 'Logged in successfully!', 'success');
                setTimeout(() => window.location.href = '/', 1000);
            } catch (err) {
                showAlert('alert-container', err.message);
            } finally {
                setLoading('btn-submit', false);
            }
        });
    }

    async function initSignup() {
        await checkAuth();
        updateNav();

        // Redirect if already logged in
        if (currentUser) {
            window.location.href = '/';
            return;
        }

        initPasswordToggle();
        const form = document.getElementById('signup-form');
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            clearAlert('alert-container');
            clearAllFieldErrors('signup-form');
            setLoading('btn-submit', true);

            const formData = new FormData(form);
            const email = formData.get('email');
            const password = formData.get('password');
            const confirmPassword = formData.get('confirmPassword');

            // Client-side validation
            let hasError = false;
            if (!email || !email.includes('@')) {
                setFieldError('email', 'Please enter a valid email');
                hasError = true;
            }
            if (!password || password.length < 6) {
                setFieldError('password', 'Password must be at least 6 characters');
                hasError = true;
            }
            if (password !== confirmPassword) {
                setFieldError('confirmPassword', 'Passwords do not match');
                hasError = true;
            }
            if (hasError) {
                setLoading('btn-submit', false);
                return;
            }

            try {
                await apiRequest('/api/signup', {
                    method: 'POST',
                    body: JSON.stringify({ email, password, signup_choice: formData.get('signup_choice') })
                });
                showAlert('alert-container', 'Account created successfully!', 'success');
                setTimeout(() => window.location.href = '/', 1000);
            } catch (err) {
                const msg = err.message;
                if (msg.includes('email') || msg.includes('registered')) {
                    setFieldError('email', msg);
                } else if (msg.includes('password')) {
                    setFieldError('password', msg);
                } else {
                    showAlert('alert-container', msg);
                }
            } finally {
                setLoading('btn-submit', false);
            }
        });
    }

    function initSightingPin(form) {
        const open = document.getElementById('open-map');
        const panel = document.getElementById('sighting-map');
        const message = document.getElementById('pin-message');
        const remove = document.getElementById('remove-pin');
        const latitude = document.getElementById('latitude');
        const longitude = document.getElementById('longitude');
        let marker;
        let map;

        function clearPin() {
            if (marker) marker.remove();
            marker = null;
            latitude.disabled = longitude.disabled = true;
            latitude.value = longitude.value = '';
            remove.hidden = true;
            message.textContent = panel.hidden ? '' : 'Tap to place or move your pin.';
        }
        remove.addEventListener('click', clearPin);
        form.addEventListener('reset', clearPin);
        open.addEventListener('click', async () => {
            if (map) {
                panel.hidden = !panel.hidden;
                open.setAttribute('aria-expanded', String(!panel.hidden));
                open.textContent = panel.hidden ? 'Open map' : 'Close map';
                message.textContent = panel.hidden ? (marker ? 'Pin saved for submission.' : '') : 'Tap to place or move your pin.';
                if (!panel.hidden) map.invalidateSize();
                return;
            }
            open.disabled = true;
            message.textContent = 'Loading map…';
            const css = document.createElement('link');
            css.rel = 'stylesheet';
            css.href = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css';
            try {
                const [L] = await Promise.all([
                    import('https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet-src.esm.js'),
                    new Promise((resolve, reject) => {
                        css.onload = resolve;
                        css.onerror = reject;
                        document.head.appendChild(css);
                    })
                ]);
                panel.hidden = false;
                map = L.map(panel).setView([12.9665, 77.7123], 17);
                L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
                    maxZoom: 19,
                    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                }).on('tileerror', () => {
                    message.textContent = 'Some map tiles could not load. You can still submit with the landmark.';
                }).addTo(map);
                map.on('click', event => {
                    const point = event.latlng.wrap();
                    if (marker) marker.setLatLng(point);
                    else marker = L.marker(point, { interactive: false }).addTo(map);
                    latitude.value = point.lat.toFixed(6);
                    longitude.value = point.lng.toFixed(6);
                    latitude.disabled = longitude.disabled = false;
                    remove.hidden = false;
                });
                open.disabled = false;
                open.textContent = 'Close map';
                open.setAttribute('aria-expanded', 'true');
                message.textContent = 'Tap to place or move your pin.';
            } catch {
                panel.hidden = true;
                css.remove();
                open.disabled = false;
                message.textContent = 'Map unavailable. You can still submit with the landmark.';
            }
        });
    }

    async function initReport() {
        await checkAuth();
        updateNav();

        // Redirect if not logged in
        if (!currentUser) {
            window.location.href = '/login';
            return;
        }

        initSightingPin(document.getElementById('report-form'));
        // File upload preview
        const photoInput = document.getElementById('photo');
        const fileUpload = document.getElementById('file-upload');
        const filePreview = document.getElementById('file-preview');
        const previewImage = document.getElementById('preview-image');
        const previewName = document.getElementById('preview-name');

        photoInput.addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (file) {
                if (file.size > 5 * 1024 * 1024) {
                    setFieldError('photo', 'File must be 5 MB or smaller');
                    photoInput.value = '';
                    return;
                }
                if (!['image/jpeg', 'image/png'].includes(file.type)) {
                    setFieldError('photo', 'Only JPG and PNG images are allowed');
                    photoInput.value = '';
                    return;
                }
                clearFieldError('photo');
                const reader = new FileReader();
                reader.onload = (event) => {
                    previewImage.src = event.target.result;
                    previewName.textContent = file.name;
                    filePreview.classList.add('visible');
                };
                reader.readAsDataURL(file);
            } else {
                filePreview.classList.remove('visible');
                previewImage.src = '';
                previewName.textContent = '';
            }
        });

        // Drag and drop
        fileUpload.addEventListener('dragover', (e) => {
            e.preventDefault();
            fileUpload.querySelector('.file-upload-label').classList.add('drag-over');
        });
        fileUpload.addEventListener('dragleave', (e) => {
            e.preventDefault();
            fileUpload.querySelector('.file-upload-label').classList.remove('drag-over');
        });
        fileUpload.addEventListener('drop', (e) => {
            e.preventDefault();
            fileUpload.querySelector('.file-upload-label').classList.remove('drag-over');
            const file = e.dataTransfer.files[0];
            if (file) {
                photoInput.files = e.dataTransfer.files;
                photoInput.dispatchEvent(new Event('change'));
            }
        });

        const form = document.getElementById('report-form');
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            clearAlert('alert-container');
            clearAllFieldErrors('report-form');
            setLoading('btn-submit', true);

            const formData = new FormData(form);

            try {
                const response = await fetch('/api/reports', {
                    method: 'POST',
                    body: formData,
                    credentials: 'include'
                });
                const data = await response.json().catch(() => ({}));

                if (!response.ok) {
                    if (data.errors) {
                        Object.entries(data.errors).forEach(([field, message]) => {
                            setFieldError(field, message);
                        });
                    } else {
                        throw new Error(data.error || 'Failed to submit report');
                    }
                    return;
                }

                showAlert('alert-container', 'Report submitted successfully!', 'success');
                form.reset();
                filePreview.classList.remove('visible');
                previewImage.src = '';
                previewName.textContent = '';
                setTimeout(() => window.location.href = `/report/${data.reportId}`, 1500);
            } catch (err) {
                showAlert('alert-container', err.message);
            } finally {
                setLoading('btn-submit', false);
            }
        });
    }

    async function initMyReports() {
        await checkAuth();
        updateNav();

        // Redirect if not logged in
        if (!currentUser) {
            window.location.href = '/login';
            return;
        }

        const accessStatus = document.getElementById('rescuer-access-status');
        if (currentUser.rescuer_access) {
            accessStatus.textContent = currentUser.rescuer_access === 'approved'
                ? 'Rescuer access approved'
                : 'Rescuer access pending';
            accessStatus.hidden = false;
        }

        const listEl = document.getElementById('reports-list');
        const emptyState = document.getElementById('empty-state');
        const container = document.getElementById('reports-container');
        const historyModal = document.getElementById('history-modal');
        const historyList = document.getElementById('history-list');
        const closeHistoryBtn = document.getElementById('close-history');
        let historyRequest;
        closeHistoryBtn.onclick = () => historyModal.close();

        try {
            const reports = await apiRequest('/api/my-reports');

            if (reports.length === 0) {
                container.style.display = 'none';
                emptyState.style.display = 'block';
            } else {
                container.style.display = 'block';
                emptyState.style.display = 'none';
                listEl.innerHTML = '';
                reports.forEach(report => {
                    const card = createReportCard(report);
                    const wrapper = document.createElement('article');
                    wrapper.className = 'card';
                    card.classList.remove('card');
                    const footer = document.createElement('div');
                    footer.className = 'card-footer';
                    const historyBtn = document.createElement('button');
                    historyBtn.className = 'btn btn-outline btn-sm';
                    historyBtn.textContent = 'View History';
                    historyBtn.onclick = () => showHistoryModal(report.id);
                    footer.appendChild(historyBtn);
                    wrapper.append(card, footer);
                    listEl.appendChild(wrapper);
                });

                const historyId = new URLSearchParams(window.location.search).get('history');
                if (reports.some(report => String(report.id) === historyId)) {
                    showHistoryModal(historyId);
                }
            }
        } catch (err) {
            showAlert('alert-container', 'Failed to load reports: ' + err.message);
            container.style.display = 'none';
            emptyState.style.display = 'block';
        }

        async function showHistoryModal(reportId) {
            const request = apiRequest(`/api/reports/${reportId}/history`);
            historyRequest = request;
            historyList.innerHTML = '<div class="spinner" style="margin: 20px auto;"></div>';
            if (!historyModal.open) historyModal.showModal();

            try {
                const history = await request;
                if (historyRequest !== request) return;
                if (history.length === 0) {
                    historyList.innerHTML = '<p style="text-align: center; color: var(--text-muted);">No status changes yet</p>';
                } else {
                    historyList.innerHTML = history.map(h => `
                        <div class="history-item" style="padding: 12px 0; border-bottom: 1px solid var(--border);">
                            <div class="history-item-summary">
                                <span class="status-badge ${getStatusClass(h.status)}">${getStatusLabel(h.status)}</span>
                                <time datetime="${parseDate(h.changed_at).toISOString()}" style="color: var(--text-muted); font-size: 0.875rem;">${formatDate(h.changed_at)}</time>
                            </div>
                            <div style="font-size: 0.875rem; color: var(--text-muted);">Changed by: ${escapeHtml(h.changed_by_email)}</div>
                        </div>
                    `).join('');
                }
            } catch (err) {
                if (historyRequest === request) {
                    historyList.textContent = 'Failed to load history: ' + err.message;
                }
            }
        }
    }

    async function initReportDetail() {
        await checkAuth();
        updateNav();

        const reportId = window.location.pathname.split('/').pop();
        const detailEl = document.getElementById('report-detail');
        const loadingState = document.getElementById('loading-state');
        const errorState = document.getElementById('error-state');
        const reportUrl = `/api/reports/${reportId}`;

        try {
            const report = await apiRequest(reportUrl);

            document.getElementById('report-type-badge').textContent = getReportTypeLabel(report.report_type);
            document.getElementById('report-type-badge').className = `report-type-badge ${getReportTypeClass(report.report_type)}`;
            document.getElementById('report-title').textContent = report.animal_type;
            document.getElementById('report-animal-type').textContent = report.animal_type;
            document.getElementById('report-landmark-detail').textContent = report.landmark;
            const latest = report.sightings.at(-1) || report;
            document.getElementById('last-landmark').textContent = latest.landmark;
            document.getElementById('last-time').textContent = latest.seen_at
                ? formatDate(latest.seen_at) : 'Reported ' + formatDate(report.created_at);
            if (Number.isFinite(latest.latitude) && Number.isFinite(latest.longitude)) {
                const directions = document.getElementById('directions');
                directions.href = `https://www.google.com/maps/dir/?api=1&destination=${latest.latitude},${latest.longitude}`;
                directions.hidden = false;
            }
            for (const sighting of report.sightings) {
                const item = document.createElement('li');
                item.textContent = `${formatDate(sighting.seen_at)} · ${sighting.landmark}`;
                document.getElementById('timeline').appendChild(item);
            }
            document.getElementById('timeline-section').hidden = !report.sightings.length;
            if (currentUser && report.status !== 'resolved') {
                document.getElementById('add-sighting').hidden = false;
                const form = document.getElementById('sighting-form');
                initSightingPin(form);
                form.addEventListener('submit', async event => {
                    event.preventDefault();
                    const button = document.getElementById('save-sighting');
                    button.disabled = true;
                    try {
                        const data = Object.fromEntries(new FormData(form));
                        data.seen_at = new Date(data.seen_at).toISOString();
                        await apiRequest(reportUrl + '/sightings', { method: 'POST', body: JSON.stringify(data) });
                        window.location.reload();
                    } catch (err) {
                        document.getElementById('sighting-error').textContent = err.message;
                        button.disabled = false;
                    }
                });
            }
            document.getElementById('report-description').textContent = report.description;
            document.getElementById('report-date-detail').textContent = formatDate(report.created_at);

            const imageEl = document.getElementById('report-image');
            if (report.photo_filename) {
                imageEl.src = `/uploads/${report.photo_filename}`;
                imageEl.style.display = 'block';
            }

            const badge = document.getElementById('report-status-badge');
            badge.className = `status-badge ${getStatusClass(report.status)}`;
            badge.textContent = getStatusLabel(report.status);

            if (currentUser?.id === report.user_id) {
                const historyLink = document.getElementById('report-history-link');
                historyLink.href = `/my-reports?history=${report.id}`;
                historyLink.hidden = false;
            }

            if (currentUser) {
                const section = document.getElementById('rescue-timeline-section');
                const timeline = document.getElementById('rescue-timeline');
                section.hidden = false;
                try {
                    const changes = await apiRequest(reportUrl + '/history');
                    for (const change of changes) {
                        const item = document.createElement('li');
                        item.textContent = getStatusLabel(change.status) + ' · ' + formatDate(change.changed_at);
                        timeline.appendChild(item);
                    }
                    if (!changes.length) document.getElementById('history-note').textContent = 'No rescue status changes yet.';
                } catch {
                    document.getElementById('history-note').textContent = 'Status history is unavailable.';
                }
            }

            if (report.rescuer_id) {
                const assignment = document.getElementById('report-assignment');
                assignment.textContent = report.rescuer_email
                    ? `Assigned to ${report.rescuer_email}`
                    : 'Assigned to a rescuer';
                assignment.hidden = false;
            }

            const canClaim = report.status === 'open' && !report.rescuer_id;
            const nextStatus = { claimed: 'in_progress', in_progress: 'resolved' }[report.status];
            const canAdvance = report.rescuer_id === currentUser?.id && nextStatus;
            if (currentUser?.role === 'rescuer' && (canClaim || canAdvance)) {
                const button = document.getElementById('rescuer-action');
                const message = document.getElementById('rescuer-message');
                const label = canClaim ? 'Claim This Report' : `Mark ${getStatusLabel(nextStatus)}`;
                button.textContent = label;
                button.hidden = false;
                if (nextStatus === 'resolved') button.className = 'btn btn-success';
                button.onclick = async () => {
                    button.disabled = true;
                    button.textContent = canClaim ? 'Claiming…' : 'Updating…';
                    message.textContent = '';
                    try {
                        await apiRequest(`${reportUrl}/${canClaim ? 'claim' : 'status'}`, {
                            method: 'POST',
                            body: canClaim ? undefined : JSON.stringify({ status: nextStatus })
                        });
                        window.location.reload();
                    } catch (err) {
                        button.disabled = false;
                        button.textContent = label;
                        message.textContent = err.message;
                    }
                };
            }

            document.title = `${report.animal_type} - Animal Rescue`;
            loadingState.style.display = 'none';
            detailEl.hidden = false;
        } catch (err) {
            loadingState.style.display = 'none';
            detailEl.hidden = true;
            errorState.style.display = 'block';
        }
    }

    // ============ PUBLIC API ============
    return {
        initBrowse,
        initLogin,
        initSignup,
        initReport,
        initMyReports,
        initReportDetail,
        checkAuth,
        updateNav,
        logout,
        apiRequest,
        showAlert,
        currentUser: () => currentUser
    };
})();
