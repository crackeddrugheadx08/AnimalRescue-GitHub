const express = require('express');
const session = require('express-session');
const bcrypt = require('bcrypt');
const sqlite3 = require('sqlite3').verbose();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { promisify } = require('util');

const app = express();
const PORT = Number(process.env.PORT ?? 3000);

// Ensure uploads directory exists
const UPLOADS_DIR = path.resolve(process.env.ANIMAL_RESCUE_UPLOADS || path.join(__dirname, 'uploads'));
if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

// Database setup
const db = new sqlite3.Database(process.env.ANIMAL_RESCUE_DB || path.join(__dirname, 'animal_rescue.db'));
const exec = promisify(db.exec.bind(db));
const all = promisify(db.all.bind(db));
const rescuerRequestColumn = 'rescuer_access_requested INTEGER NOT NULL DEFAULT 0 CHECK (rescuer_access_requested IN (0, 1))';

async function initializeDatabase() {
    await exec(`
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            email TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'user',
            ${rescuerRequestColumn},
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS reports (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            report_type TEXT NOT NULL CHECK(report_type IN ('stray', 'lost', 'sighting')),
            animal_type TEXT NOT NULL,
            landmark TEXT NOT NULL,
            description TEXT NOT NULL,
            photo_filename TEXT,
            status TEXT NOT NULL DEFAULT 'open',
            rescuer_id INTEGER,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id),
            FOREIGN KEY (rescuer_id) REFERENCES users(id)
        );

        CREATE TABLE IF NOT EXISTS sightings (
            id INTEGER PRIMARY KEY,
            report_id INTEGER NOT NULL REFERENCES reports(id),
            user_id INTEGER NOT NULL REFERENCES users(id),
            landmark TEXT NOT NULL,
            seen_at TEXT NOT NULL,
            latitude REAL,
            longitude REAL
        );
        CREATE INDEX IF NOT EXISTS sightings_by_time ON sightings(report_id, seen_at DESC, id DESC);

        CREATE TABLE IF NOT EXISTS status_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            report_id INTEGER NOT NULL,
            status TEXT NOT NULL,
            changed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            changed_by INTEGER NOT NULL,
            FOREIGN KEY (report_id) REFERENCES reports(id),
            FOREIGN KEY (changed_by) REFERENCES users(id)
        );
    `);

    // Add missing columns to existing databases in place.
    const users = await all('PRAGMA table_info(users)');
    const reports = await all('PRAGMA table_info(reports)');
    if (!users.some(column => column.name === 'role')) {
        await exec("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user'");
    }
    if (!users.some(column => column.name === 'rescuer_access_requested')) {
        await exec(`ALTER TABLE users ADD COLUMN ${rescuerRequestColumn}`);
    }
    if (!reports.some(column => column.name === 'status')) {
        await exec("ALTER TABLE reports ADD COLUMN status TEXT NOT NULL DEFAULT 'open'");
    }
    if (!reports.some(column => column.name === 'rescuer_id')) {
        await exec('ALTER TABLE reports ADD COLUMN rescuer_id INTEGER REFERENCES users(id)');
    }

    for (const column of ['latitude', 'longitude']) {
        if (!reports.some(field => field.name === column)) {
            await exec(`ALTER TABLE reports ADD COLUMN ${column} REAL`);
        }
    }

    // Keep each update and its history in one statement. The trigger belongs to this connection.
    await exec(`
        CREATE TEMP TRIGGER record_report_status
        AFTER UPDATE OF status ON main.reports
        WHEN OLD.status <> NEW.status AND NEW.rescuer_id IS NOT NULL
        BEGIN
            INSERT INTO status_history (report_id, status, changed_by)
            VALUES (NEW.id, NEW.status, NEW.rescuer_id);
        END;
    `);
}

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

// Opt in only when HTTPS terminates at a trusted local reverse proxy.
if (process.env.TRUST_LOCAL_PROXY === '1') app.set('trust proxy', 'loopback');
app.use(session({
    secret: process.env.SESSION_SECRET || require('crypto').randomBytes(32).toString('hex'),
    resave: false,
    saveUninitialized: false,
    cookie: {
        secure: 'auto',
        sameSite: 'lax',
        httpOnly: true,
        maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days
    }
}));

// Multer storage configuration
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, UPLOADS_DIR);
    },
    filename: (req, file, cb) => {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        const ext = path.extname(file.originalname).toLowerCase();
        cb(null, uniqueSuffix + ext);
    }
});

const fileFilter = (req, file, cb) => {
    const allowedTypes = ['image/jpeg', 'image/png'];
    if (allowedTypes.includes(file.mimetype)) {
        cb(null, true);
    } else {
        cb(new Error('Only JPG and PNG images are allowed'), false);
    }
};

const upload = multer({
    storage: storage,
    fileFilter: fileFilter,
    limits: {
        fileSize: 5 * 1024 * 1024 // 5 MB
    }
});

// Multer error handling middleware
const handleMulterError = (err, req, res, next) => {
    if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
            return res.status(400).json({ errors: { photo: 'File must be 5 MB or smaller' } });
        }
        return res.status(400).json({ errors: { photo: err.message } });
    } else if (err) {
        return res.status(400).json({ errors: { photo: err.message } });
    }
    next();
};

// Helper: require login middleware
const requireLogin = (req, res, next) => {
    if (!req.session.userId) {
        return res.status(401).json({ error: 'Please log in to continue' });
    }
    next();
};

// Helper: validate report data
const validateReport = (data) => {
    const errors = {};
    const validTypes = ['stray', 'lost', 'sighting'];

    if (!data.report_type || !validTypes.includes(data.report_type)) {
        errors.report_type = 'Please select a valid report type';
    }
    if (!data.animal_type || data.animal_type.trim().length < 1) {
        errors.animal_type = 'Animal type is required';
    }
    if (!data.landmark || data.landmark.trim().length < 1) {
        errors.landmark = 'Landmark is required';
    }
    if (!data.description || data.description.trim().length < 1) {
        errors.description = 'Description is required';
    }
    if (data.description && data.description.trim().length > 2000) {
        errors.description = 'Description must be 2000 characters or less';
    }

    return errors;
};

// ============ AUTH ROUTES ============

// Sign up
app.post('/api/signup', async (req, res) => {
    const { email, password, signup_choice = 'report' } = req.body;

    if (typeof email !== 'string' || !email.includes('@')) {
        return res.status(400).json({ error: 'Valid email is required' });
    }
    if (typeof password !== 'string' || password.length < 6) {
        return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }
    if (signup_choice !== 'report' && signup_choice !== 'request_rescuer') {
        return res.status(400).json({ error: 'Select a valid signup option' });
    }

    try {
        const password_hash = await bcrypt.hash(password, 10);

        db.run(
            "INSERT INTO users (email, password_hash, role, rescuer_access_requested) VALUES (?, ?, 'user', ?)",
            [email.toLowerCase(), password_hash, signup_choice === 'request_rescuer' ? 1 : 0],
            function(err) {
                if (err) {
                    if (err.message.includes('UNIQUE constraint failed')) {
                        return res.status(400).json({ error: 'Email already registered' });
                    }
                    return res.status(500).json({ error: 'Registration failed' });
                }
                req.session.userId = this.lastID;
                res.json({ success: true, message: 'Account created successfully' });
            }
        );
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// Reserve an attempt before checking the password so simultaneous requests share the limit.
const loginAttempts = new Map();
const loginWindow = 5 * 60 * 1000;
const loginLimit = 5;
setInterval(() => {
    for (const [key, entry] of loginAttempts) {
        if (entry.until <= Date.now()) loginAttempts.delete(key);
    }
}, loginWindow).unref();

app.post('/api/login', async (req, res) => {
    const { email, password } = req.body;
    const invalid = { error: 'Invalid email or password' };
    if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
        return res.status(400).json(invalid);
    }
    const address = email.trim().toLowerCase();
    const key = JSON.stringify([req.ip, address]);
    let entry = loginAttempts.get(key);
    if (!entry || entry.until <= Date.now()) {
        entry = { count: 0, until: Date.now() + loginWindow };
        loginAttempts.set(key, entry);
    }
    if (entry.count >= loginLimit) {
        res.set('Retry-After', String(Math.ceil((entry.until - Date.now()) / 1000)));
        return res.status(429).json({ error: 'Too many login attempts. Please try again later.' });
    }
    entry.count++;
    try {
        const [user] = await all('SELECT id, password_hash FROM users WHERE email = ?', [address]);
        if (!user || !(await bcrypt.compare(password, user.password_hash))) {
            return res.status(401).json(invalid);
        }
        await promisify(req.session.regenerate.bind(req.session))();
        req.session.userId = user.id;
        loginAttempts.delete(key);
        res.json({ success: true, message: 'Logged in successfully' });
    } catch {
        res.status(500).json({ error: 'Login unavailable. Please try again.' });
    }
});

// Log out
app.post('/api/logout', (req, res) => {
    req.session.destroy((err) => {
        if (err) {
            return res.status(500).json({ error: 'Logout failed' });
        }
        res.clearCookie('connect.sid');
        res.json({ success: true, message: 'Logged out successfully' });
    });
});

// Check session
app.get('/api/me', (req, res) => {
    if (!req.session.userId) {
        return res.json({ loggedIn: false });
    }
    const query = 'SELECT id, email, role, rescuer_access_requested FROM users WHERE id = ?';
    db.get(query, [req.session.userId], (err, user) => {
        if (err || !user) {
            return res.json({ loggedIn: false });
        }
        const { id, email, role, rescuer_access_requested } = user;
        let rescuer_access = null;
        if (role === 'rescuer') {
            rescuer_access = 'approved';
        } else if (rescuer_access_requested) {
            rescuer_access = 'pending';
        }
        res.json({ loggedIn: true, user: { id, email, role, rescuer_access } });
    });
});

// ============ REPORT ROUTES ============

const latestObservation = `COALESCE(latest.landmark, r.landmark) AS latest_landmark,
                           COALESCE(latest.seen_at, r.created_at) AS latest_seen_at`;
const latestSightingJoin = `LEFT JOIN sightings latest ON latest.id = (
    SELECT id FROM sightings WHERE report_id = r.id ORDER BY seen_at DESC, id DESC LIMIT 1
)`;

// Get all reports (for browsing)
app.get('/api/reports', (req, res) => {
    const query = `
        SELECT r.*, u.email as reporter_email,
               ${latestObservation}
        FROM reports r
        JOIN users u ON r.user_id = u.id
        ${latestSightingJoin}
        ORDER BY r.created_at DESC
    `;
    db.all(query, [], (err, rows) => {
        if (err) {
            return res.status(500).json({ error: 'Failed to fetch reports' });
        }
        res.json(rows);
    });
});

// Get single report by ID
app.get('/api/reports/:id', (req, res) => {
    const query = `
        SELECT r.*, u.email as reporter_email,
               CASE WHEN ? IN (r.user_id, r.rescuer_id) THEN rescuer.email END as rescuer_email
        FROM reports r
        JOIN users u ON r.user_id = u.id
        LEFT JOIN users rescuer ON r.rescuer_id = rescuer.id
        WHERE r.id = ?
    `;
    db.get(query, [req.session.userId ?? null, req.params.id], (err, row) => {
        if (err) {
            return res.status(500).json({ error: 'Failed to fetch report' });
        }
        if (!row) {
            return res.status(404).json({ error: 'Report not found' });
        }
        db.all(`SELECT landmark, seen_at, latitude, longitude FROM sightings WHERE report_id = ?
                ORDER BY seen_at, id`, [row.id], (err, sightings) => {
            if (err) return res.status(500).json({ error: 'Failed to fetch sightings' });
            res.json({ ...row, sightings });
        });
    });
});

function parseCoordinate(value, limit) {
    if (value == null) return null;
    if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return NaN;
    const number = Number(value);
    return Number.isFinite(number) && Math.abs(number) <= limit ? number : NaN;
}

app.post('/api/reports/:id/sightings', requireLogin, (req, res) => {
    const { landmark, seen_at } = req.body;
    const latitude = parseCoordinate(req.body.latitude, 90);
    const longitude = parseCoordinate(req.body.longitude, 180);
    if (typeof landmark !== 'string' || !landmark.trim() || landmark.trim().length > 200) {
        return res.status(400).json({ error: 'Enter a landmark of up to 200 characters.' });
    }
    const time = typeof seen_at === 'string' ? Date.parse(seen_at) : NaN;
    if (!Number.isFinite(time) || new Date(time).toISOString() !== seen_at || time > Date.now()) {
        return res.status(400).json({ error: 'Enter a valid sighting time in the past or present.' });
    }
    if ((latitude === null) !== (longitude === null) || Number.isNaN(latitude) || Number.isNaN(longitude)) {
        return res.status(400).json({ error: 'Choose a valid map pin or remove it.' });
    }
    db.run(`INSERT INTO sightings (report_id, user_id, landmark, seen_at, latitude, longitude)
            SELECT id, ?, ?, ?, ?, ? FROM reports WHERE id = ? AND status <> 'resolved'`,
        [req.session.userId, landmark.trim(), seen_at, latitude, longitude, req.params.id], function(err) {
            if (err) return res.status(500).json({ error: 'Could not save sighting.' });
            if (!this.changes) return res.status(409).json({ error: 'This report is no longer open for sightings.' });
            res.status(201).json({ id: this.lastID });
        });
});

// Create new report
app.post('/api/reports', requireLogin, upload.single('photo'), handleMulterError, (req, res) => {
    const { report_type, animal_type, landmark, description } = req.body;
    const photo_filename = req.file ? req.file.filename : null;

    const errors = validateReport({ report_type, animal_type, landmark, description });
    const latitude = parseCoordinate(req.body.latitude, 90);
    const longitude = parseCoordinate(req.body.longitude, 180);
    if ((latitude === null) !== (longitude === null) || Number.isNaN(latitude) || Number.isNaN(longitude)) {
        errors.pin = 'Choose a valid point on the map or remove the pin.';
    }

    if (Object.keys(errors).length > 0) {
        // Delete uploaded file if validation fails
        if (photo_filename) {
            fs.unlink(path.join(UPLOADS_DIR, photo_filename), () => {});
        }
        return res.status(400).json({ errors });
    }

    db.run(
        `INSERT INTO reports (user_id, report_type, animal_type, landmark, description, photo_filename, latitude, longitude)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [req.session.userId, report_type, animal_type.trim(), landmark.trim(), description.trim(), photo_filename, latitude, longitude],
        function(err) {
            if (err) {
                if (photo_filename) {
                    fs.unlink(path.join(UPLOADS_DIR, photo_filename), () => {});
                }
                return res.status(500).json({ error: 'Failed to create report' });
            }
            res.json({ success: true, reportId: this.lastID });
        }
    );
});

// Get my reports
app.get('/api/my-reports', requireLogin, (req, res) => {
    db.all(
        `SELECT r.*, ${latestObservation},
            (SELECT COUNT(*) FROM status_history sh WHERE sh.report_id = r.id) as history_count
         FROM reports r
         ${latestSightingJoin}
         WHERE r.user_id = ?
         ORDER BY r.created_at DESC`,
        [req.session.userId],
        (err, rows) => {
            if (err) {
                return res.status(500).json({ error: 'Failed to fetch reports' });
            }
            res.json(rows);
        }
    );
});

// Get report history
app.get('/api/reports/:id/history', requireLogin, (req, res) => {
    db.all(
        `SELECT sh.*, u.email as changed_by_email
         FROM status_history sh
         JOIN users u ON sh.changed_by = u.id
         WHERE sh.report_id = ?
         ORDER BY sh.changed_at ASC, sh.id ASC`,
        [req.params.id],
        (err, rows) => {
            if (err) {
                return res.status(500).json({ error: 'Failed to fetch history' });
            }
            res.json(rows);
        }
    );
});

// Rescue endpoints
// Claim a report (only for rescuers with role 'rescuer')
app.post('/api/reports/:id/claim', requireLogin, (req, res) => {
    db.get('SELECT role FROM users WHERE id = ?', [req.session.userId], (err, user) => {
        if (err) {
            return res.status(500).json({ error: 'Failed to check rescuer approval' });
        }
        if (!user || user.role !== 'rescuer') {
            return res.status(403).json({ error: 'Only approved rescuers can claim reports' });
        }

        // Check report exists and is open
        db.get('SELECT id, status, rescuer_id FROM reports WHERE id = ?', [req.params.id], (err, report) => {
            if (err) {
                return res.status(500).json({ error: 'Failed to fetch report' });
            }
            if (!report) {
                return res.status(404).json({ error: 'Report not found' });
            }
            if (report.status !== 'open') {
                return res.status(400).json({ error: 'Report is no longer open for claiming' });
            }
            if (report.rescuer_id) {
                return res.status(400).json({ error: 'Report has already been claimed by another rescuer' });
            }

            const claim = `
                UPDATE reports SET status = 'claimed', rescuer_id = ?
                WHERE id = ? AND status = 'open' AND rescuer_id IS NULL
            `;
            db.run(claim, [req.session.userId, req.params.id], function(err) {
                if (err) {
                    return res.status(500).json({ error: 'Failed to claim report' });
                }
                if (this.changes === 0) {
                    return res.status(400).json({ error: 'Report is no longer open for claiming' });
                }
                res.json({ success: true, message: 'Report claimed successfully' });
            });
        });
    });
});

// Update report status (only assigned rescuer)
app.post('/api/reports/:id/status', requireLogin, (req, res) => {
    const { status } = req.body;
    if (status !== 'in_progress' && status !== 'resolved') {
        return res.status(400).json({ error: 'Invalid status' });
    }
    const previousStatus = status === 'in_progress' ? 'claimed' : 'in_progress';

    const lookup = `
        SELECT r.rescuer_id, r.status, u.role AS rescuer_role
        FROM reports r LEFT JOIN users u ON r.rescuer_id = u.id WHERE r.id = ?
    `;
    db.get(lookup, [req.params.id], (err, report) => {
        if (err) {
            return res.status(500).json({ error: 'Failed to fetch report' });
        }
        if (!report) {
            return res.status(404).json({ error: 'Report not found' });
        }
        if (report.rescuer_id !== req.session.userId || report.rescuer_role !== 'rescuer') {
            return res.status(403).json({ error: 'Only the assigned rescuer can update status' });
        }
        if (report.status === 'resolved') {
            return res.status(400).json({ error: 'Report is already resolved' });
        }
        if (report.status !== previousStatus) {
            return res.status(400).json({ error: status === 'resolved'
                ? 'Mark the report In Progress before resolving it'
                : 'Only a claimed report can be marked In Progress' });
        }

        const update = 'UPDATE reports SET status = ? WHERE id = ? AND rescuer_id = ? AND status = ?';
        db.run(update, [status, req.params.id, req.session.userId, previousStatus], function(err) {
            if (err) {
                return res.status(500).json({ error: 'Failed to update status' });
            }
            if (this.changes === 0) {
                return res.status(400).json({ error: 'Report status has already changed' });
            }
            res.json({ success: true, message: 'Status updated to ' + status });
        });
    });
});

// Serve uploaded photos
app.get('/uploads/:filename', (req, res) => {
    const filePath = path.join(UPLOADS_DIR, req.params.filename);
    if (fs.existsSync(filePath)) {
        res.sendFile(filePath);
    } else {
        res.status(404).send('File not found');
    }
});

// Serve frontend pages
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/login', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'login.html'));
});

app.get('/signup', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'signup.html'));
});

app.get('/report', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'report.html'));
});

app.get('/my-reports', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'my-reports.html'));
});

app.get('/report/:id', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'report-detail.html'));
});

// Start server
initializeDatabase().then(() => {
    const server = app.listen(PORT, () => {
        console.log(`Server running at http://localhost:${server.address().port}`);
        console.log('Press Ctrl+C to stop');
    });
    server.on('error', err => {
        console.error('Server failed to listen:', err.message);
        process.exitCode = 1;
    });
}).catch(err => {
    console.error('Database initialization failed:', err.message);
    process.exitCode = 1;
});
