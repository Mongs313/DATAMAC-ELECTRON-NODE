 
const decode = (text) => Buffer.from(text, 'base64').toString('utf8');

const sqlConfig = {
  user: decode("sa"),          
  password: decode("33cl7SmK3nG8"), 
  database: decode("HMAC"),          
  server: decode("52.8.53.110"),    
  port: 1433,
  pool: { max: 10, min: 0, idleTimeoutMillis: 10000 },
  options: { requestTimeout: 480000, encrypt: false, enableArithAbort: true, trustServerCertificate: true }
};

module.exports = sqlConfig;
