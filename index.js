require('dotenv').config();
const TelegramBot = require('node-telegram-bot-api');
const path = require('path');
const fs = require('fs');

// Impor modul lokal
const db = require('./database.js');
const { logActivity, logError } = require('./logger.js');
const { ASSET_CONFIG, SECONDARY_ASSETS } = require('./assetConfig.js');
const { generateMapImage, generateKmlContent, generateCsvReport, getHaversineDistance, sendEmailWithAttachments } = require('./generateReports.js');

// === 1. KONFIGURASI & INISIALISASI ===
const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN;
const GEOAPIFY_API_KEY = process.env.GEOAPIFY_API_KEY;
const ALLOWED_NIKS = (process.env.ALLOWED_NIKS || '').split(',');

if (!TELEGRAM_TOKEN || !GEOAPIFY_API_KEY) {
    console.error('❌ Gagal membaca TELEGRAM_TOKEN atau GEOAPIFY_API_KEY dari .env');
    process.exit(1);
}

const bot = new TelegramBot(TELEGRAM_TOKEN, { polling: true });
const userSessions = {};
const verifiedUsers = new Set();
const isAuthenticated = (userId) => verifiedUsers.has(userId);

db.initDb();

// === 2. MANAJEMEN KEYBOARD DINAMIS ===
const createMainMenuKeyboard = () => ({
    reply_markup: { inline_keyboard: [
        [{ text: '📍 Mode Penempatan Aset', callback_data: `nav::asset_placement` }],
        [{ text: '〰️ Mode Tarik Kabel', callback_data: `nav::cable_laying` }],
        [{ text: '💲 Item Biaya Lainnya', callback_data: `nav::rab` }],
        [{ text: '✅ Selesai & Buat Laporan', callback_data: `main::done` }],
    ]}});

const createAssetPlacementMenuKeyboard = (pointCount) => ({
    reply_markup: { inline_keyboard: [
        [{ text: '➕ Tambah Titik Aset Baru', callback_data: `point::new` }],
        pointCount > 0 ? [{ text: '✏️ Tambah Aset di Titik Terakhir', callback_data: `point::edit` }] : [],
        pointCount > 0 ? [{ text: '❌ Hapus Titik Aset Terakhir', callback_data: `point::delete` }] : [],
        [{ text: 'Kembali Ke Menu Utama', callback_data: 'back::main' }]
    ].filter(r => r.length > 0)
}});

const createCableLayingMenuKeyboard = (pointCount) => ({
    reply_markup: { inline_keyboard: [
        [{ text: `📍 Tambah Titik Rute Kabel Ke-${pointCount + 1}`, callback_data: `cable::new` }],
        pointCount > 1 ? [{ text: '✅ Selesai Menandai Rute', callback_data: `cable::done` }] : [],
        pointCount > 0 ? [{ text: '❌ Hapus Titik Rute Terakhir', callback_data: `cable::delete` }] : [],
        [{ text: 'Kembali Ke Menu Utama', callback_data: 'back::main' }]
    ].filter(r => r.length > 0)
}});

const createCategoryKeyboard = (isMappable) => {
    const backCallback = isMappable ? 'back::asset_placement' : 'back::main';
    const title = isMappable ? "Pilih Aset Terpetakan:" : "Pilih Item Biaya (RAB):";
    const categories = Object.keys(ASSET_CONFIG).filter(key => !!ASSET_CONFIG[key].mappable === isMappable);
    const keyboard = categories.map(key => ([{ text: `${ASSET_CONFIG[key].emoji || '➡️'} ${key}`, callback_data: `cat::${key}` }]));
    keyboard.push([{ text: 'Kembali', callback_data: backCallback }]);
    return { text: title, options: { reply_markup: { inline_keyboard: keyboard } } };
};

const createGenericItemKeyboard = (title, items, callbackPrefix, backCallback) => {
    const keyboard = Object.keys(items).map(key => ([{ text: key, callback_data: `${callbackPrefix}::${key}` }]));
    keyboard.push([{ text: 'Kembali', callback_data: backCallback }]);
    return { text: title, options: { reply_markup: { inline_keyboard: keyboard } } };
};

// === 3. FUNGSI BANTUAN (HELPER) ===
async function returnToMainMenu(chatId, message, session) {
    session.state = 'awaiting_main_menu';
    const text = 'Silakan pilih menu utama:';
    try {
        if (message) {
            await bot.editMessageText(text, { chat_id: chatId, message_id: message.message_id, ...createMainMenuKeyboard() });
        } else {
            await bot.sendMessage(chatId, text, createMainMenuKeyboard());
        }
    } catch (error) {
        if (error.response && error.response.statusCode === 400) {
            await bot.sendMessage(chatId, text, createMainMenuKeyboard());
        } else {
            logError('returnToMainMenu', error);
        }
    }
}

async function handleItemSelection(session, category, itemName) {
    const config = ASSET_CONFIG[category];
    const itemDetails = config.items[itemName];
    session.pendingItem = {
        category,
        description: itemName,
        unit_price: itemDetails.harga,
        designator: itemDetails.designator,
        is_mappable: config.mappable,
    };
    if (config.mappable) {
        const assetPoints = await db.getProjectPoints(session.projectId, 'ASSET');
        if (assetPoints.length > 0) {
            session.lastAssetPointId = assetPoints[assetPoints.length - 1].point_id;
            session.pendingItem.pointId = session.lastAssetPointId;
        } else {
            return 'error::no_asset_point';
        }
    }
    const stateMap = { 'ODP': 'awaiting_odp_splitter' };
    return stateMap[category] || (config.requiresName ? 'awaiting_asset_name' : 'awaiting_quantity');
}

// === 4. HANDLER PERINTAH BOT (`/start`, `/new`, dll.) ===
const PANDUAN_OPERASI = `*Bot RAB & Mapping v6.0:*\n
1️⃣ */new* - Mulai sesi baru & beri nama proyek.
2️⃣ *Mode Penempatan Aset* - Untuk menambah titik & aset fisik (ODC, ODP, Tiang) di peta.
3️⃣ *Mode Tarik Kabel* - Untuk menandai rute kabel dari titik ke titik.
4️⃣ *Item Biaya Lainnya* - Untuk menambah item non-peta (Jasa, Aksesoris) ke RAB.
5️⃣ *Selesai & Buat Laporan* - Mengakhiri sesi & menghasilkan laporan lengkap.`;

bot.onText(/\/start|\/help/, (msg) => {
    const text = isAuthenticated(msg.from.id) ? `Halo **${msg.from.first_name}**!\n\n${PANDUAN_OPERASI}` : `👋 Selamat datang! Daftar dulu:\n\`/register NIK_ANDA\``;
    bot.sendMessage(msg.chat.id, text, { parse_mode: 'Markdown' });
});

bot.onText(/\/register (.+)/, (msg, match) => {
    if (ALLOWED_NIKS.includes(match[1].trim())) {
        verifiedUsers.add(msg.from.id);
        bot.sendMessage(msg.chat.id, `✅ Pendaftaran berhasil.\n\n${PANDUAN_OPERASI}`, { parse_mode: 'Markdown' });
    } else {
        bot.sendMessage(msg.chat.id, '❌ NIK tidak terdaftar.');
    }
});

bot.onText(/\/new/, (msg) => {
    if (!isAuthenticated(msg.from.id)) return bot.sendMessage(msg.chat.id, '🚫 Anda belum terdaftar.');
    if (userSessions[msg.from.id]) return bot.sendMessage(msg.chat.id, '⚠️ Sesi lama masih berjalan.');
    
    userSessions[msg.from.id] = { state: 'awaiting_project_name', displayName: msg.from.first_name || 'Teknisi', username: msg.from.username || '' };
    bot.sendMessage(msg.chat.id, '🆕 Sesi baru.\nKetik **Nama Proyek** Anda:', { parse_mode: 'Markdown' });
});

bot.onText(/\/cancel/, (msg) => {
    if (!isAuthenticated(msg.from.id)) return;
    delete userSessions[msg.from.id];
    bot.sendMessage(msg.chat.id, '❌ Sesi dibatalkan.');
});

// === 5. HANDLER EVENT UTAMA (Callback, Message, Location) ===
bot.on('callback_query', async (cb) => {
    const { message, data, from } = cb;
    const chatId = message.chat.id;
    const session = userSessions[from.id];
    if (!session) return bot.answerCallbackQuery(cb.id, { text: 'Sesi tidak ditemukan.', show_alert: true });

    const [action, ...params] = data.split('::');
    logActivity(cb, `Callback: ${data}`);

    try {
        await bot.answerCallbackQuery(cb.id);

        if (action === 'nav') {
            const navTarget = params[0];
            if (navTarget === 'asset_placement') {
                session.state = 'in_asset_placement_menu';
                const assetPoints = await db.getProjectPoints(session.projectId, 'ASSET');
                session.assetPointCount = assetPoints.length;
                await bot.editMessageText(`📍 **Mode Penempatan Aset**\nTotal titik aset: ${session.assetPointCount}`, { chat_id: chatId, message_id: message.message_id, parse_mode: 'Markdown', ...createAssetPlacementMenuKeyboard(session.assetPointCount) });
            } else if (navTarget === 'cable_laying') {
                session.state = 'in_cable_laying_menu';
                const cablePoints = await db.getProjectPoints(session.projectId, 'CABLE');
                session.cablePointCount = cablePoints.length;
                await bot.editMessageText(`〰️ **Mode Tarik Kabel**\nTotal titik rute: ${session.cablePointCount}`, { chat_id: chatId, message_id: message.message_id, parse_mode: 'Markdown', ...createCableLayingMenuKeyboard(session.cablePointCount) });
            } else if (navTarget === 'rab') {
                session.state = 'in_rab_menu';
                const { text, options } = createCategoryKeyboard(false);
                await bot.editMessageText(text, { chat_id: chatId, message_id: message.message_id, ...options });
            }
        }

        else if (action === 'back') {
            if (params[0] === 'main') {
                await returnToMainMenu(chatId, message, session);
            } else if (params[0] === 'asset_placement') {
                 const assetPoints = await db.getProjectPoints(session.projectId, 'ASSET');
                 await bot.editMessageText(`📍 **Mode Penempatan Aset**\nTotal titik aset: ${assetPoints.length}`, { chat_id: chatId, message_id: message.message_id, parse_mode: 'Markdown', ...createAssetPlacementMenuKeyboard(assetPoints.length) });
            }
        }

        else if (action === 'main') {
            if (params[0] === 'done') {
                session.state = 'awaiting_permit_cost';
                await bot.deleteMessage(chatId, message.message_id);
                await bot.sendMessage(chatId, 'Terakhir, apakah ada biaya perizinan? Masukkan nominal (contoh: 500000) atau ketik 0 jika tidak ada.');
            }
        }
        
        else if (action === 'point') {
             if (params[0] === 'new') {
                session.state = 'awaiting_location::asset';
                await bot.editMessageText('Silakan kirimkan lokasi untuk titik aset baru.', { chat_id: chatId, message_id: message.message_id });
            } else if (params[0] === 'edit') {
                 const { text, options } = createCategoryKeyboard(true);
                 await bot.editMessageText(text, { chat_id: chatId, message_id: message.message_id, ...options });
            } else if (params[0] === 'delete') {
                const deleted = await db.deleteLastPoint(session.projectId, 'ASSET');
                if (deleted > 0) {
                    const assetPoints = await db.getProjectPoints(session.projectId, 'ASSET');
                    session.assetPointCount = assetPoints.length;
                    await bot.editMessageText(`Titik aset terakhir dihapus. Total titik saat ini: ${session.assetPointCount}`, { chat_id: chatId, message_id: message.message_id, ...createAssetPlacementMenuKeyboard(session.assetPointCount) });
                }
            }
        }

        else if (action === 'cable') {
            if (params[0] === 'new') {
                session.state = 'awaiting_location::cable';
                await bot.editMessageText('Kirimkan lokasi untuk titik rute kabel berikutnya.', { chat_id: chatId, message_id: message.message_id });
            } else if (params[0] === 'delete') {
                 const deleted = await db.deleteLastPoint(session.projectId, 'CABLE');
                 if (deleted > 0) {
                    const cablePoints = await db.getProjectPoints(session.projectId, 'CABLE');
                    session.cablePointCount = cablePoints.length;
                     await bot.editMessageText(`Titik rute terakhir dihapus. Total titik rute: ${session.cablePointCount}`, { chat_id: chatId, message_id: message.message_id, ...createCableLayingMenuKeyboard(session.cablePointCount) });
                 }
            } else if (params[0] === 'done') {
                const cablePoints = await db.getProjectPoints(session.projectId, 'CABLE');
                if(cablePoints.length < 2) {
                    return bot.sendMessage(chatId, '⚠️ Anda butuh minimal 2 titik rute untuk menentukan kabel.');
                }
                const { text, options } = createGenericItemKeyboard('Pilih jenis kabel yang ditarik:', ASSET_CONFIG['KABEL'].items, 'cable_type', `nav::cable_laying`);
                await bot.editMessageText(text, { chat_id: chatId, message_id: message.message_id, ...options });
            }
        }
        else if (action === 'cable_type') {
            const itemName = params[0];
            const cablePoints = await db.getProjectPoints(session.projectId, 'CABLE');
            let totalDistance = 0;
            for(let i=1; i < cablePoints.length; i++){
                totalDistance += getHaversineDistance(cablePoints[i-1], cablePoints[i]);
            }
            const itemDetails = ASSET_CONFIG['KABEL'].items[itemName];
            await db.addItemToProject(session.projectId, { ...itemDetails, category: 'KABEL', description: itemName, is_mappable: false, quantity: Math.round(totalDistance) });
            await bot.editMessageText(`✅ Kabel **${itemName}** sepanjang **${Math.round(totalDistance)}** meter ditambahkan ke RAB.`, { chat_id: chatId, message_id: message.message_id, parse_mode: 'Markdown' });
            await returnToMainMenu(chatId, message, session);
        }

        else if (action === 'cat') {
            const category = params[0];
            const config = ASSET_CONFIG[category];
            session.pendingItem = { category };
            if (config.isDirectInput) {
                session.state = 'awaiting_asset_name';
                await bot.editMessageText(`Masukkan Nama/ID untuk **${category}**:`, { chat_id: chatId, message_id: message.message_id, parse_mode: 'Markdown' });
            } else {
                const backCallback = config.mappable ? 'back::asset_placement' : 'back::main';
                const { text, options } = createGenericItemKeyboard(`Pilih item untuk ${category}:`, config.items, `item::${category}`, backCallback);
                await bot.editMessageText(text, { chat_id: chatId, message_id: message.message_id, ...options });
            }
        }
        else if (action === 'item') {
            const [category, itemName] = params;
            const nextState = await handleItemSelection(session, category, itemName);
            session.state = nextState;
            if(nextState === 'error::no_asset_point'){
                await bot.sendMessage(chatId, '⚠️ Tidak ada titik aset. Silakan buat titik aset baru terlebih dahulu di menu "Mode Penempatan Aset".');
                await returnToMainMenu(chatId, message, session);
                return;
            }

            if (nextState === 'awaiting_odp_splitter') {
                 const { text, options } = createGenericItemKeyboard('Pilih kapasitas splitter ODP:', SECONDARY_ASSETS['ODP_SPLITTER'].items, `odp_splitter`, 'back::main');
                 await bot.editMessageText(text, { chat_id: chatId, message_id: message.message_id, ...options });
            } else {
                await bot.editMessageText(`Masukkan ${nextState === 'awaiting_quantity' ? 'Jumlah (meter/unit)' : 'Nama/ID'} untuk **${itemName}**:`, { chat_id: chatId, message_id: message.message_id, parse_mode: 'Markdown' });
            }
        }
        else if (action === 'odp_splitter') {
            const splitterName = params[0];
            const splitterDetails = SECONDARY_ASSETS.ODP_SPLITTER.items[splitterName];
            
            session.pendingItem.quantity = 1;
            await db.addItemToProject(session.projectId, session.pendingItem, session.pendingItem.pointId || null);

            await db.addItemToProject(session.projectId, {
                category: 'AKSESORIS', description: `Splitter ODP ${splitterName}`, quantity: 1,
                unit_price: splitterDetails.harga, designator: splitterDetails.designator, is_mappable: false,
            }, session.pendingItem.pointId);

            const patchcordDetails = SECONDARY_ASSETS.PATCHCORD.item;
            const patchcordQty = session.pendingItem.description.includes('16') ? 2 : 1;
            await db.addItemToProject(session.projectId, {
                category: 'AKSESORIS', description: patchcordDetails.description, quantity: patchcordQty,
                unit_price: patchcordDetails.harga, designator: patchcordDetails.designator, is_mappable: false,
            }, session.pendingItem.pointId);
            
            await bot.editMessageText(`✅ **${session.pendingItem.description}**, Splitter **${splitterName}**, dan **${patchcordQty} Patchcord** berhasil ditambahkan.`, { chat_id: chatId, message_id: message.message_id, parse_mode: 'Markdown' });
            await returnToMainMenu(chatId, message, session);
        }

    } catch (error) {
        logError('Callback Query Error', error);
    }
});

bot.on('message', async (msg) => {
    if (!isAuthenticated(msg.from.id) || !msg.text || msg.text.startsWith('/')) return;

    const session = userSessions[msg.from.id];
    if (!session || !session.state) return;

    logActivity(msg, `Text: ${msg.text} in state ${session.state}`);
    const chatId = msg.chat.id;
    const text = msg.text.trim();

    try {
        if (session.state === 'awaiting_project_name') {
            session.projectId = await db.createProject(msg.from.id, text);
            session.projectName = text;
            session.state = 'awaiting_main_menu';
            await bot.sendMessage(chatId, `✅ Proyek **${text}** dibuat.`, { parse_mode: 'Markdown', ...createMainMenuKeyboard() });
        }
        else if (session.state === 'awaiting_asset_name') {
             const itemName = `${session.pendingItem.category} - ${text}`;
             session.pendingItem.description = itemName;
             session.pendingItem.quantity = 1;
             await db.addItemToProject(session.projectId, session.pendingItem, session.pendingItem.pointId || null);
             
             if(session.pendingItem.category === 'ODC'){
                const splitterDetails = SECONDARY_ASSETS.ODC_SPLITTER.items['1x4'];
                await db.addItemToProject(session.projectId, {
                    category: 'AKSESORIS', description: 'Splitter ODC 1x4', quantity: 1,
                    unit_price: splitterDetails.harga, designator: splitterDetails.designator, is_mappable: false,
                }, session.pendingItem.pointId);
                const patchcordDetails = SECONDARY_ASSETS.PATCHCORD.item;
                await db.addItemToProject(session.projectId, {
                    category: 'AKSESORIS', description: patchcordDetails.description, quantity: 1,
                    unit_price: patchcordDetails.harga, designator: patchcordDetails.designator, is_mappable: false,
                }, session.pendingItem.pointId);
             }

             await bot.sendMessage(chatId, `✅ Aset **${text}** ditambahkan.`);
             await returnToMainMenu(chatId, null, session);
        }
        else if (session.state === 'awaiting_quantity') {
            const quantity = parseFloat(text.replace(',', '.'));
            if (isNaN(quantity) || quantity <= 0) {
                return bot.sendMessage(chatId, 'Jumlah tidak valid. Masukkan angka positif.');
            }
            session.pendingItem.quantity = quantity;
            await db.addItemToProject(session.projectId, session.pendingItem, session.pendingItem.pointId || null);
            
            await bot.sendMessage(chatId, `✅ Item **${session.pendingItem.description}** sejumlah **${quantity}** ditambahkan ke RAB.`);
            await returnToMainMenu(chatId, null, session);
        }
        else if (session.state === 'awaiting_permit_cost') {
            const cost = parseFloat(text.replace(',', '.'));
            if (isNaN(cost)) return bot.sendMessage(chatId, 'Nominal tidak valid.');
            if (cost > 0) {
                const itemDetails = ASSET_CONFIG.PERIZINAN.items['Biaya Perizinan'];
                await db.addItemToProject(session.projectId, {
                    category: 'PERIZINAN',
                    designator: itemDetails.designator,
                    description: 'Biaya Perizinan',
                    quantity: 1,
                    unit_price: cost,
                    is_mappable: false,
                });
            }
            await generateFinalReports(chatId, msg.from.id, session);
        }
    } catch (e) {
        logError('Message Handler', e);
        await bot.sendMessage(chatId, 'Terjadi kesalahan internal.');
    }
});

bot.on('location', async (msg) => {
    const session = userSessions[msg.from.id];
    if (!isAuthenticated(msg.from.id) || !session || !session.state.startsWith('awaiting_location')) return;
    
    const pointType = session.state.split('::')[1];
    if (pointType === 'asset') {
        const assetPoints = await db.getProjectPoints(session.projectId, 'ASSET');
        const pointLabel = String.fromCharCode(65 + assetPoints.length);
        session.lastAssetPointId = await db.addPoint(session.projectId, msg.location.latitude, msg.location.longitude, pointLabel, 'ASSET');
        await bot.sendMessage(msg.chat.id, `✅ Titik Aset ${pointLabel} disimpan.`, { ...createAssetPlacementMenuKeyboard(assetPoints.length + 1) });
    } else if (pointType === 'cable') {
        const cablePoints = await db.getProjectPoints(session.projectId, 'CABLE');
        const pointLabel = `R${cablePoints.length + 1}`;
        await db.addPoint(session.projectId, msg.location.latitude, msg.location.longitude, pointLabel, 'CABLE');
        await bot.sendMessage(msg.chat.id, `✅ Titik Rute ${cablePoints.length + 1} disimpan.`, { ...createCableLayingMenuKeyboard(cablePoints.length + 1) });
    }
    session.state = '';
});

async function generateFinalReports(chatId, userId, session) {
    await bot.sendMessage(chatId, '⏳ Memproses laporan akhir (Peta, KML, CSV RAB)...');
    try {
        const user = { first_name: session.displayName || 'Teknisi', username: session.username || 'N/A' };
        const projectItems = await db.getProjectItems(session.projectId);
        const points = await db.getProjectPoints(session.projectId, 'ASSET');

        const imageBuffer = await generateMapImage(points, GEOAPIFY_API_KEY);
        const kmlContent = generateKmlContent(session.projectName, projectItems, points);
        const csvContent = generateCsvReport(projectItems);

        const kmlFilePath = path.join(__dirname, `${session.projectName}.kml`);
        const csvFilePath = path.join(__dirname, `RAB_${session.projectName}.csv`);
        const imageFilePath = path.join(__dirname, `${session.projectName}.png`);

        if (imageBuffer) fs.writeFileSync(imageFilePath, imageBuffer);
        fs.writeFileSync(kmlFilePath, kmlContent);
        fs.writeFileSync(csvFilePath, csvContent);
        
        const attachments = [
            { filename: `${session.projectName}.kml`, path: kmlFilePath },
            { filename: `RAB_${session.projectName}.csv`, path: csvFilePath }
        ];
        if (imageBuffer) attachments.push({ filename: `${session.projectName}.png`, path: imageFilePath });
        
        const emailSent = await sendEmailWithAttachments(session.projectName, user, attachments);

        if(emailSent){
            await bot.sendMessage(chatId, '✅ Laporan berhasil dibuat dan dikirim ke email.');
        } else {
             await bot.sendMessage(chatId, '⚠️ Laporan berhasil dibuat, namun gagal dikirim ke email. Anda bisa mengunduhnya langsung dari chat ini.');
             if (imageBuffer) await bot.sendPhoto(chatId, fs.readFileSync(imageFilePath));
             await bot.sendDocument(chatId, kmlFilePath);
             await bot.sendDocument(chatId, csvFilePath);
        }

        fs.unlinkSync(kmlFilePath);
        fs.unlinkSync(csvFilePath);
        if (imageBuffer) fs.unlinkSync(imageFilePath);
        
        await db.completeProject(session.projectId);
    } catch(err) {
        logError("Report Generation Error", err);
        await bot.sendMessage(chatId, '❌ Gagal memproses laporan.');
    } finally {
        delete userSessions[userId];
    }
}

// === 6. PENANGANAN ERROR & STARTUP ===
bot.on('polling_error', (err) => logError('Polling Error', err));

console.log('🤖 Bot Pemetaan v6.0 (RAB Integration) siap beroperasi...');