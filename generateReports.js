const axios = require('axios');
const fs = require('fs');
const path = require('path');
const { Parser } = require('json2csv');
const nodemailer = require('nodemailer');
const { logError } = require('./logger.js');
const { ASSET_CONFIG } = require('./assetConfig');

const getHaversineDistance = (p1, p2) => {
    const R = 6371e3;
    const toRad = deg => deg * Math.PI / 180;
    const lat1 = toRad(p1.latitude), lat2 = toRad(p2.latitude);
    const dLat = toRad(p2.latitude - p1.latitude);
    const dLon = toRad(p2.longitude - p1.longitude);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
    return R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
};

const generateMapImage = async (points, apiKey) => {
    if (points.length === 0) return null;
    const mapUrl = `https://maps.geoapify.com/v1/staticmap?apiKey=${apiKey}`;
    const markers = points.map((p) => `type:awesome;color:#3498db;size:large;text:${p.point_label};lonlat:${p.longitude},${p.latitude}`).join('|');
    const fullMapUrl = `${mapUrl}&marker=${markers}&width=1200&height=900&style=osm-bright`;
    const imageResponse = await axios.get(fullMapUrl, { responseType: 'arraybuffer' });
    return Buffer.from(imageResponse.data, 'binary');
};

const generateKmlContent = (projectName, projectItems, points) => {
    let placemarks = '';
    const mappableItems = projectItems.filter(item => item.is_mappable);

    mappableItems.forEach(item => {
        const point = points.find(p => p.point_id === item.point_id);
        if (!point) return;
        const assetConf = ASSET_CONFIG[item.category];
        const color = assetConf ? assetConf.color.replace('#', '') : 'FFFFFF';
        const kmlColor = `ff${color.substring(4, 6)}${color.substring(2, 4)}${color.substring(0, 2)}`;
        
        placemarks += `
        <Placemark>
            <name>${item.description}</name>
            <description>Titik ${point.point_label}</description>
            <Style>
                <IconStyle><color>${kmlColor}</color><scale>1.1</scale><Icon><href>http://maps.google.com/mapfiles/ms/icons/blue-dot.png</href></Icon></IconStyle>
            </Style>
            <Point><coordinates>${point.longitude},${point.latitude},0</coordinates></Point>
        </Placemark>`;
    });

    return `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${projectName}</name><Folder><name>Aset Terpetakan</name>${placemarks}</Folder></Document></kml>`;
};

const generateCsvReport = (projectItems) => {
    const fields = ['Kategori', 'Designator', 'Deskripsi', 'Jumlah', 'Harga Satuan', 'Total Harga'];
    const data = projectItems.map(item => ({
        'Kategori': item.category,
        'Designator': item.designator,
        'Deskripsi': item.description,
        'Jumlah': item.quantity,
        'Harga Satuan': item.unit_price,
        'Total Harga': item.total_price
    }));
    const grandTotal = projectItems.reduce((sum, item) => sum + item.total_price, 0);
    data.push({});
    data.push({ 'Kategori': '', 'Designator': '', 'Deskripsi': 'GRAND TOTAL', 'Jumlah':'', 'Harga Satuan':'', 'Total Harga': grandTotal });
    
    const parser = new Parser({ fields });
    return parser.parse(data);
};

const sendEmailWithAttachments = async (projectName, user, attachments) => {
    if (!process.env.EMAIL_USER) {
        console.log('Variabel EMAIL tidak diatur, pengiriman email dilewati.');
        return false;
    }
    const transporter = nodemailer.createTransport({
        service: 'gmail',
        auth: {
            user: process.env.EMAIL_USER,
            pass: process.env.EMAIL_PASS,
        },
    });

    const mailOptions = {
        from: `"Bot Pemetaan" <${process.env.EMAIL_USER}>`,
        to: process.env.EMAIL_TO,
        subject: `Laporan Selesai untuk Proyek: ${projectName}`,
        html: `
            <h3>Laporan Proyek Selesai</h3>
            <p>Proyek <b>${projectName}</b> telah diselesaikan oleh user <b>${user.first_name || ''} (@${user.username || 'N/A'})</b>.</p>
            <p>File laporan (KML, Peta, dan RAB CSV) terlampir dalam email ini.</p>
            <p>Terima kasih.</p>
        `,
        attachments: attachments,
    };

    try {
        await transporter.sendMail(mailOptions);
        console.log('Email berhasil dikirim.');
        return true;
    } catch (error) {
        logError('Error sending email', error);
        return false;
    }
};

module.exports = { generateMapImage, generateKmlContent, generateCsvReport, getHaversineDistance, sendEmailWithAttachments };