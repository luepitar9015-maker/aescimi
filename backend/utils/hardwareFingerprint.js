'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');

function readTrimmed(filePath) {
    try {
        if (fs.existsSync(filePath)) {
            const val = fs.readFileSync(filePath, 'utf8').trim();
            if (val && val.toLowerCase() !== 'none' && val.toLowerCase() !== 'default string') {
                return val;
            }
        }
    } catch (_) {}
    return '';
}

function getServerHardwareFingerprint() {
    if (process.env.SENA_TEST_FAKE_HW === '1') {
        const fakeHash = crypto.createHash('sha256').update('FAKE_CLONED_HARDWARE').digest('hex');
        const chunks = fakeHash.slice(0, 16).toUpperCase().match(/.{1,4}/g) || [];
        return {
            hw_id: `HW-${chunks.join('-')}`,
            raw_hash: fakeHash,
            platform: os.platform(),
        };
    }

    const parts = [os.platform(), os.arch()];

    if (os.platform() === 'linux') {
        const machineId = readTrimmed('/etc/machine-id') || readTrimmed('/var/lib/dbus/machine-id');
        const productUuid = readTrimmed('/sys/class/dmi/id/product_uuid');
        const boardSerial = readTrimmed('/sys/class/dmi/id/board_serial');
        if (machineId) parts.push(`mid:${machineId}`);
        if (productUuid) parts.push(`uuid:${productUuid}`);
        if (boardSerial) parts.push(`board:${boardSerial}`);
        if (!machineId && !productUuid && !boardSerial) {
            parts.push(`host:${os.hostname()}`);
        }
    } else {
        const cpuModel = (os.cpus() && os.cpus()[0] && os.cpus()[0].model) ? os.cpus()[0].model.trim() : '';
        parts.push(`host:${os.hostname()}`);
        if (cpuModel) parts.push(`cpu:${cpuModel}`);
    }

    const rawHash = crypto.createHash('sha256').update(parts.join('|')).digest('hex');
    const chunks = rawHash.slice(0, 16).toUpperCase().match(/.{1,4}/g) || [];
    return {
        hw_id: `HW-${chunks.join('-')}`,
        raw_hash: rawHash,
        platform: os.platform(),
    };
}

module.exports = {
    getServerHardwareFingerprint,
};
