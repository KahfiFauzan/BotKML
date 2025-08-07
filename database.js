const sqlite3 = require('sqlite3').verbose();
const DB_FILE = 'mapping_data.db';

const db = new sqlite3.Database(DB_FILE, (err) => {
    if (err) {
        console.error('❌ Gagal terhubung ke database SQLite:', err.message);
        throw err;
    }
    console.log('✅ Berhasil terhubung ke database SQLite.');
});

const initDb = () => {
    db.serialize(() => {
        db.run(`CREATE TABLE IF NOT EXISTS projects (
            project_id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL,
            project_name TEXT NOT NULL, status TEXT DEFAULT 'ongoing',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );`);
        db.run(`CREATE TABLE IF NOT EXISTS project_items (
            item_id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL,
            category TEXT NOT NULL, designator TEXT, description TEXT,
            quantity REAL NOT NULL, unit_price REAL NOT NULL, total_price REAL NOT NULL,
            is_mappable BOOLEAN DEFAULT 0, point_id INTEGER,
            FOREIGN KEY (project_id) REFERENCES projects (project_id) ON DELETE CASCADE
        );`);
        db.run(`CREATE TABLE IF NOT EXISTS points (
            point_id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL,
            latitude REAL NOT NULL, longitude REAL NOT NULL, point_label TEXT,
            point_type TEXT NOT NULL, -- 'ASSET' atau 'CABLE'
            FOREIGN KEY (project_id) REFERENCES projects (project_id) ON DELETE CASCADE
        );`, (err) => {
            if (!err) console.log("✅ Semua tabel berhasil disiapkan.");
        });
    });
};

const createProject = (userId, projectName) => new Promise((resolve, reject) => {
    db.run(`INSERT INTO projects (user_id, project_name) VALUES (?, ?)`, [userId, projectName], function(err) {
        if (err) reject(err); else resolve(this.lastID);
    });
});

const addPoint = (projectId, lat, lon, label, pointType) => new Promise((resolve, reject) => {
    db.run(`INSERT INTO points (project_id, latitude, longitude, point_label, point_type) VALUES (?, ?, ?, ?, ?)`, 
    [projectId, lat, lon, label, pointType], function(err) {
        if (err) reject(err); else resolve(this.lastID);
    });
});

const addItemToProject = (projectId, item, pointId = null) => new Promise((resolve, reject) => {
    const { category, designator, description, quantity, unit_price, is_mappable } = item;
    const total_price = quantity * unit_price;
    const sql = `INSERT INTO project_items (project_id, category, designator, description, quantity, unit_price, total_price, is_mappable, point_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`;
    db.run(sql, [projectId, category, designator, description, quantity, unit_price, total_price, is_mappable, pointId], function(err) {
        if (err) reject(err); else resolve(this.lastID);
    });
});

const getProjectItems = (projectId) => new Promise((resolve, reject) => {
    db.all(`SELECT * FROM project_items WHERE project_id = ?`, [projectId], (err, rows) => {
        if (err) reject(err); else resolve(rows);
    });
});

const getProjectPoints = (projectId, pointType) => new Promise((resolve, reject) => {
    let sql = `SELECT * FROM points WHERE project_id = ?`;
    const params = [projectId];
    if (pointType) {
        sql += ` AND point_type = ?`;
        params.push(pointType);
    }
    sql += ` ORDER BY point_id`;
    db.all(sql, params, (err, rows) => {
        if(err) reject(err); else resolve(rows);
    });
});

const deleteLastPoint = (projectId, pointType) => new Promise((resolve, reject) => {
    db.get("SELECT point_id FROM points WHERE project_id = ? AND point_type = ? ORDER BY point_id DESC LIMIT 1", [projectId, pointType], (err, row) => {
        if (err) return reject(err);
        if (!row) return resolve(0);
        db.run("DELETE FROM project_items WHERE point_id = ?", [row.point_id], (err) => {
            if(err) return reject(err);
            db.run("DELETE FROM points WHERE point_id = ?", [row.point_id], function(err){
                if(err) reject(err); else resolve(this.changes);
            });
        });
    });
});

const completeProject = (projectId) => new Promise((resolve, reject) => {
    db.run(`UPDATE projects SET status = 'completed' WHERE project_id = ?`, [projectId], function(err) {
        if (err) reject(err); else resolve(this.changes);
    });
});

module.exports = { initDb, createProject, addPoint, addItemToProject, getProjectItems, getProjectPoints, deleteLastPoint, completeProject };