const ASSET_CONFIG = {
    // Aset Terpetakan (Mappable / Hijau)
    'ODC': {
        emoji: '🗄️', color: '#F39C12', mappable: true, requiresName: true, isDirectInput: true,
        harga: 1845025, designator: 'ODC-S-144'
    },
    'ODP': {
        emoji: '🟢', color: '#34A853', mappable: true, requiresName: true,
        items: {
            'ODP Solid 8 Core': { harga: 440375, designator: 'ODP-P-008' },
            'ODP Solid 16 Core': { harga: 605375, designator: 'ODP-P-016' }
        }
    },
    'TIANG': {
        emoji: '🗼', color: '#A9A9A9', mappable: true, requiresName: true, requiresStatus: true,
        items: {
            'Tiang Besi 7 meter': { harga: 750000, designator: 'POLE-7-150' },
            'Tiang Besi 9 meter': { harga: 950000, designator: 'POLE-9-200' }
        }
    },
    'HANDHOLE': {
        emoji: '🔲', color: '#808080', mappable: true, requiresName: true,
        items: { 'Handhole': { harga: 425000, designator: 'HH-PIT-P-ODP' } }
    },

    // Item Biaya (Non-Mappable / Non-Hijau)
    'KABEL': {
        name: 'Kabel', mappable: false, emoji: '〰️',
        items: {
            'Kabel Duct 12 Core': { harga: 5350, designator: 'DC-OF-SM-12-SC' },
            'Kabel Duct 24 Core': { harga: 8850, designator: 'DC-OF-SM-24-SC' },
            'Kabel Udara 12 Core': { harga: 4850, designator: 'AC-OF-SM-12-SC' },
            'Kabel Udara 24 Core': { harga: 8350, designator: 'AC-OF-SM-24-SC' },
            'Kabel ADSS 48 Core': { harga: 9350, designator: 'AC-OF-SM-48-SS' },
            'Kabel ADSS 96 Core': { harga: 14850, designator: 'AC-OF-SM-96-SS' }
        }
    },
    'GALIAN': {
        name: 'Galian', mappable: false, emoji: '⛏️',
        items: {
            'Galian Aspal': { harga: 45000, designator: 'TR-ASPHALT' },
            'Galian Tanah': { harga: 30000, designator: 'TR-SOIL' },
            'Galian Paving': { harga: 35000, designator: 'TR-PAVING' },
            'Galian Beton': { harga: 85000, designator: 'TR-CONCRETE' }
        }
    },
    'AKSESORIS': {
        name: 'Aksesoris', mappable: false, emoji: '🔧',
        items: {
            'Suspension': { harga: 35000, designator: 'ACC-SUSP' },
            'Tension': { harga: 35000, designator: 'ACC-TENS' },
            'Stopper': { harga: 15000, designator: 'ACC-STOP' },
            'Pole Bracket': { harga: 45000, designator: 'ACC-BRCK' },
            'Stainless Steel': { harga: 10000, designator: 'ACC-STLS' }
        }
    },
    'JASA': {
        name: 'Jasa', mappable: false, emoji: '👷',
        items: { 'Jasa Penyambungan per core': { harga: 35000, designator: 'SPLICE' } }
    },
    'HDPE': {
        name: 'HDPE', mappable: false, emoji: '🟠',
        items: { 'Pipa HDPE 40/33': { harga: 15500, designator: 'PIPE-40/33' } }
    },
    'PERIZINAN': {
        name: 'Perizinan', mappable: false, emoji: '📜', requiresManualPrice: true,
        items: { 'Biaya Perizinan': { harga: 0, designator: 'LICENSE' } }
    }
};

const SECONDARY_ASSETS = {
    'ODP_SPLITTER': {
        name: 'Splitter ODP',
        items: {
            '1x8': { harga: 90000, designator: 'SPL-1:8-ODP' },
            '2x8': { harga: 180000, designator: 'SPL-2:8-ODP' }
        }
    },
    'ODC_SPLITTER': {
        name: 'Splitter ODC',
        items: { '1x4': { harga: 85000, designator: 'SPL-1:4-ODC' } }
    },
    'PATCHCORD': {
        name: 'Patchcord',
        item: { harga: 35000, designator: 'PATCH-SC', description: 'Patchcord SC/UPC' }
    }
};

module.exports = { ASSET_CONFIG, SECONDARY_ASSETS };