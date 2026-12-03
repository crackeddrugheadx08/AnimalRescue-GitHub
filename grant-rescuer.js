#!/usr/bin/env node
// Grant rescuer role to a user by email
// Usage: node grant-rescuer.js <email>

const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const email = process.argv[2]?.trim().toLowerCase();

if (!email) {
    console.error('Usage: node grant-rescuer.js <email>');
    process.exit(1);
}

const database = process.env.ANIMAL_RESCUE_DB || path.join(__dirname, 'animal_rescue.db');
const db = new sqlite3.Database(database, sqlite3.OPEN_READWRITE, err => {
    if (err) {
        console.error('Error:', err.message);
        process.exitCode = 1;
        return;
    }

    db.run('UPDATE users SET role = ? WHERE email = ?', ['rescuer', email], function(err) {
        if (err) {
            console.error('Error:', err.message);
            process.exitCode = 1;
        } else if (this.changes === 0) {
            console.error(`No user found with email: ${email}`);
            process.exitCode = 1;
        } else {
            console.log(`Successfully granted rescuer role to: ${email}`);
        }
        db.close();
    });
});
