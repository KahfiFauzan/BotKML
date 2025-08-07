const fs = require('fs');
const path = require('path');

const logStream = fs.createWriteStream(path.join(__dirname, 'bot_activity.log'), { flags: 'a' });

const createLogMessage = (level, message) => {
    const timestamp = new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' });
    return `[${level}] ${timestamp} - ${message}\n`;
};

function logActivity(msg, action) {
    const user = msg.from;
    const message = `User: ${user.first_name || ''} (@${user.username || 'N/A'}) - ID: ${user.id} - Action: ${action}`;
    const logMessage = createLogMessage('ACTIVITY', message);
    logStream.write(logMessage);
}

function logError(description, error) {
    const errorMessage = error instanceof Error ? error.stack : JSON.stringify(error);
    const message = `${description} | Error: ${errorMessage}`;
    const logMessage = createLogMessage('ERROR', message);
    logStream.write(logMessage);
}

module.exports = { logActivity, logError };