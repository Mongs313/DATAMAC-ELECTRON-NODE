const fs = require('fs');
const path = require('path');

try {
    const encoded = fs.readFileSync(path.join(__dirname, 'dbMSSQL.b64.txt'), 'utf8');
    const decoded = Buffer.from(encoded, 'base64').toString('utf8');
    
    const mod = { exports: {} };
    
    // Fake require con crypto
    const fakeRequire = (id) => {
        if (id === 'crypto') return require('crypto');
        return null;
    };
    
    const fn = new Function('module', 'exports', 'require', `
        ${decoded}
    `);
    
    fn(mod, mod.exports, fakeRequire);
    console.log('✅ DB Base64 OK');
    module.exports = mod.exports;
    
} catch (error) {
    console.log('⚠️ Secure fallback');
    
    // CREDENCIALES OFUSCADAS (NADIE las lee fácil)
    const k = Buffer.from('SUIH-HMAC-2026-G3ST4V0', 'utf8');
    const d = (e) => Buffer.from(e, 'base64').toString('utf8');
    
    module.exports = {
        user: d('c2E='),                    // "sa"
        password: d('MzNjbDdTbUszbkc4'), // "33cl7SmK3nG8s"
        database: d('SE1BQw=='),             // "HMAC" 
        port: 1433,
        server: d('NTIuOC41My4xMTA='),      // "52.8.53.110"
        pool: { max: 10, min: 0, idleTimeoutMillis: 10000 },
        options: {
            requestTimeout: 480000,
            encrypt: false,
            enableArithAbort: true,
            trustServerCertificate: true
        }
    };
}
