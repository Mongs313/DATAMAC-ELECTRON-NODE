module.exports = {
    user: 'sa',
    password: '33cl7SmK3nG8',  // ← NUEVA CLAVE
    database: 'HMAC',
    port: 1433,
    server: '52.8.53.110',
    pool: { max: 10, min: 0, idleTimeoutMillis: 10000 },
    options: {
        requestTimeout: 480000,
        encrypt: false,
        enableArithAbort: true,
        trustServerCertificate: true
    }
};
