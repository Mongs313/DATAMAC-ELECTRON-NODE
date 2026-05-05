const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
require('dotenv').config();
/*var sqlConfig = require('../database/dbMSSQL');*/
const sql = require('mssql');
/*var sqlConfig = require('../database/dbMSSQL.obf');*/

/*const sqlConfig = require('../database/dbMSSQL.obf.js');
require('../database/dbMSSQL.obf.js');*/
const sqlConfig = require('../database/dbMSSQL.loader.js');
const bcrypt = require('bcryptjs');
let mainWindow;

// ================================
// LOGIN OTP por MAILGUN 
// ================================
const nodemailer = require('nodemailer');
const activeOTPs = new Map(); // email → {otp, expiresAt}
const ultimaSolicitudOtp = new Map(); // email → timestamp (para evitar dobles llamadas rápidas)

//  FUNCIÓN AUXILIAR: evitar reenvío rápido
function puedeEnviarOtp(email) {
    const ahora = Date.now();
    const ultima = ultimaSolicitudOtp.get(email);
    if (ultima && (ahora - ultima) < 30000) { // 30 SEGUNDOS
        console.log(` BLOQUEADO: ${email} - Espera ${(30000-(ahora-ultima))/1000}s`);
        return false;
    }
    ultimaSolicitudOtp.set(email, ahora);
    return true;
}
const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST2,      // smtp.mailgun.org
    port: Number(process.env.SMTP_PORT2), // 465
    secure: true,
    auth: {
        user: process.env.EMAIL_USER2,  
        pass: process.env.EMAIL_PASS2   
    }
});

function generarOTP(email) {
    console.log(' OTP generado para:', email);
    const otp = String(Math.floor(100000 + Math.random() * 900000));
    const expiresAt = Date.now() + 5 * 60 * 1000; // 5 MINUTOS
    
    activeOTPs.set(email, { otp, expiresAt });
    
    // Limpiar vencidos
    setTimeout(() => {
        if (activeOTPs.has(email)) {
            const entry = activeOTPs.get(email);
            if (entry.expiresAt <= Date.now()) activeOTPs.delete(email);
        }
    }, 30000);
    
    return otp;
}

async function enviarOTP(email, otp) {
    console.log('OTP generado para:', email);
     console.log(' [SMTP] Enviando a:', email);
    console.log(' [SMTP] Config:', {
        host: process.env.SMTP_HOST2,
        port: process.env.SMTP_PORT2,
        user: process.env.EMAIL_USER2 ? process.env.EMAIL_USER2.slice(0, 10) + '...' : 'SIN USER'
    });

    await transporter.sendMail({
        from: '"Data MAC" <' + process.env.EMAIL_USER2 + '>',
        to: email,
        subject: ' Código de acceso Data MAC',
        html: `
            <div style="font-family: Arial, sans-serif; max-width: 400px; margin: 0 auto;">
                <h2 style="color: #007bff;">Tu código de acceso</h2>
                <div style="background: #007bff; color: white; font-size: 48px; font-weight: bold; 
                            text-align: center; padding: 20px; border-radius: 10px; letter-spacing: 10px;">
                    ${otp}
                </div>
                <p style="margin: 20px 0;"><strong>Válido por <span style="color: #007bff;">5 minutos</span></strong></p>
                <hr style="border: none; height: 1px; background: #eee;">
                <small style="color: #666;">Mensaje automático. No responder.</small>
            </div>
        `
    });

    console.log('[SMTP] Email enviado correctamente!');
}

//  HANDLER GUARDAR COMPLEMENTO
ipcMain.handle('guardar-complemento-episodio', async (event, datosComplemento) => {
    console.log(' RECIBIDO EN MAIN URG:', datosComplemento); //  DEBUG
    
    let pool;
    try {
        pool = await sql.connect(sqlConfig);
         const currentDate = new Date().toISOString().slice(0, 19).replace('T', ' ');
         const fechaAltaC = datosComplemento.fecha_alta_c || null;
         const fecha_ingreso_hospitalizacion = datosComplemento.fechaEntradaHospi || null;
         const fecha_alta_hospitalizacion = datosComplemento.fechaSalidaHospi || null;
         const hora_ingreso_hospitalizacion = datosComplemento.horaEntradaHospi || null;
         const hora_alta_hospitalizacion = datosComplemento.horaSalidaHospi || null;
         const hora_ingreso_cirugia = datosComplemento.horainiciocirugia || null;
         const hora_alta_cirugia = datosComplemento.horafinalcirugia || null;
        
    
        console.log(' Verificando existencia...');
        const existe = await pool.request()
            .input('EPISODIO_ID', sql.Int, datosComplemento.episodio_id)
            .query('SELECT COUNT(*) as existe FROM REGLAS.Complemento WHERE EPISODIO_ID = @EPISODIO_ID');
        
        console.log('OK Existe:', existe.recordset[0].existe);
         // 🔹 FUNCION AUXILIAR PARA NORMALIZAR BOOL/NUM
        const normalizarBit = (val) => {
            if (val === null || val === undefined) return null;

            if (val === 1 || val === '1' || val === true || val === 'true') return 1;
            if (val === 0 || val === '0' || val === false || val === 'false') return 0;

            return null;
        };


        if (existe.recordset[0].existe > 0) {
            console.log('... ACTUALIZANDO ...')
            const result = await pool.request()
                .input('EPISODIO_ID', sql.Int, datosComplemento.episodio_id)
                .input('TRIAGE', sql.VarChar(50), datosComplemento.triage || '')
                .input('MOTIVO_ALTA_URGENCIAS', sql.VarChar(500), datosComplemento.MOTIVO_ALTA_URGENCIAS || '')
                .input('MEDICO_ALTA', sql.VarChar(150), datosComplemento.medico_alta || '')
                .input('SUCURSAL', sql.VarChar(50), datosComplemento.sucursal || '')
                .input('FECHA_ALTA', sql.DateTime, fechaAltaC || null)
                .input('DIAGNOSTICO', sql.VarChar(150), datosComplemento.diagnostico || '')
                .input('VALIDACION_TIPO_ATENCION', sql.VarChar(150), datosComplemento.validacion_tipo_atencion || '')
                .input('FUC', sql.DateTime, currentDate)
                .input('USUARIO_CREACION', sql.Int, datosComplemento.user)
                .input('FLAG', sql.Int, datosComplemento.flag)
                .input('SN_ADM_MED', sql.Int, normalizarBit(datosComplemento.admed) ?? null)
                .input('EJEC_LAB', sql.Int, normalizarBit(datosComplemento.ejlab) ?? null)
                .input('EJEC_IMG', sql.Int, normalizarBit(datosComplemento.ejimagen) ?? null)
                .input('INTERCONSULTA', sql.Int, normalizarBit(datosComplemento.inter) ?? null)
                .input('INTER_MEDICO', sql.VarChar(255), datosComplemento.medico_nuevo || '')
                .input('INTER_ESPECIALIDAD', sql.VarChar(255), datosComplemento.especialidad_nueva || '')
                .input('FORM_URG', sql.Int, datosComplemento.formurgency)
               
                .input('CONVERSION_PACIENTE_URGENCIAS', sql.VarChar(255), datosComplemento.conversionPaciente)
                
                .query(`UPDATE REGLAS.Complemento SET 
                        TRIAGE=ISNULL(NULLIF(UPPER(@TRIAGE),''), TRIAGE),
                        MOTIVO_ALTA_URGENCIAS=ISNULL(NULLIF(UPPER(@MOTIVO_ALTA_URGENCIAS),''), MOTIVO_ALTA_URGENCIAS),
                        MEDICO_ALTA=ISNULL(NULLIF(UPPER(@MEDICO_ALTA),''), MEDICO_ALTA),
                        FECHA_ALTA=ISNULL(@FECHA_ALTA, FECHA_ALTA),
                        DIAGNOSTICO=ISNULL(NULLIF(UPPER(@DIAGNOSTICO),''), DIAGNOSTICO),
                        VALIDACION_TIPO_ATENCION=ISNULL(NULLIF(UPPER(@VALIDACION_TIPO_ATENCION),''), VALIDACION_TIPO_ATENCION),
                        FUC=@FUC,
                        SUCURSAL=@SUCURSAL,
                        FLAG=@FLAG,
                        SN_ADM_MED=@SN_ADM_MED,
                        EJEC_LAB=@EJEC_LAB,
                        EJEC_IMG=@EJEC_IMG,
                        INTERCONSULTA=@INTERCONSULTA,
                        INTER_MEDICO=ISNULL(NULLIF(UPPER(@INTER_MEDICO),''), INTER_MEDICO),
                        INTER_ESPECIALIDAD=ISNULL(NULLIF(UPPER(@INTER_ESPECIALIDAD),''), INTER_ESPECIALIDAD),
                        FORM_URG=ISNULL(@FORM_URG, FORM_URG),
                        CONVERSION_PACIENTE_URGENCIAS=ISNULL(NULLIF(@CONVERSION_PACIENTE_URGENCIAS,''), CONVERSION_PACIENTE_URGENCIAS)
                    WHERE EPISODIO_ID=@EPISODIO_ID `);

            console.log('OK UPDATE rows affected:', result.rowsAffected);
            return { success: true, action: 'actualizado', rowsAffected: result.rowsAffected[0] };
            
        } else {
            console.log('+ INSERTANDO...');
            const result = await pool.request()
                .input('EPISODIO_ID', sql.Int, datosComplemento.episodio_id)
                .input('TRIAGE', sql.VarChar(50), datosComplemento.triage || '')
                .input('MOTIVO_ALTA_URGENCIAS', sql.VarChar(500), datosComplemento.MOTIVO_ALTA_URGENCIAS || '')
                .input('MEDICO_ALTA', sql.VarChar(150), datosComplemento.medico_alta || '')
                .input('FCR', sql.DateTime, currentDate)
                .input('SUCURSAL', sql.VarChar(50), datosComplemento.sucursal || '')
                .input('FECHA_ALTA', sql.DateTime, fechaAltaC || null)
                .input('DIAGNOSTICO', sql.VarChar(150), datosComplemento.diagnostico || '')
                .input('VALIDACION_TIPO_ATENCION', sql.VarChar(150), datosComplemento.validacion_tipo_atencion || '')
                .input('USUARIO_CREACION', sql.Int, datosComplemento.user)
                .input('FLAG', sql.Int, 0)
                .input('SN_ADM_MED', sql.Int, normalizarBit(datosComplemento.admed) ?? null)
                .input('EJEC_LAB', sql.Int, normalizarBit(datosComplemento.ejlab) ?? null)
                .input('EJEC_IMG', sql.Int, normalizarBit(datosComplemento.ejimagen) ?? null)
                .input('INTERCONSULTA', sql.Int, normalizarBit(datosComplemento.inter) ?? null)
                .input('INTER_MEDICO', sql.VarChar(255), datosComplemento.medico_nuevo || '')
                .input('INTER_ESPECIALIDAD', sql.VarChar(255), datosComplemento.especialidad_nueva || '')
                .input('FORM_URG', sql.Int, datosComplemento.formurgency)
              
                .input('CONVERSION_PACIENTE_URGENCIAS', sql.VarChar(255), datosComplemento.conversionPaciente)
               
                .query(`INSERT INTO REGLAS.Complemento (EPISODIO_ID, 
                                                        TRIAGE, MOTIVO_ALTA_URGENCIAS,
                                                        MEDICO_ALTA, 
                                                        FCR,
                                                        SUCURSAL, 
                                                        FECHA_ALTA,
                                                        DIAGNOSTICO,
                                                        VALIDACION_TIPO_ATENCION,
                                                        USUARIO_CREACION,FLAG,SN_ADM_MED, EJEC_LAB, EJEC_IMG, INTERCONSULTA, INTER_MEDICO, INTER_ESPECIALIDAD,
                                                        FORM_URG,
                                                        CONVERSION_PACIENTE_URGENCIAS
                                                        )
                                                VALUES (@EPISODIO_ID, 
                                                        UPPER(@TRIAGE), 
                                                        UPPER(@MOTIVO_ALTA_URGENCIAS), 
                                                        UPPER(@MEDICO_ALTA), 
                                                        @FCR, 
                                                        @SUCURSAL, 
                                                        @FECHA_ALTA,
                                                        UPPER(@DIAGNOSTICO), 
                                                        UPPER(@VALIDACION_TIPO_ATENCION), 
                                                        @USUARIO_CREACION,0,@SN_ADM_MED,@EJEC_LAB,@EJEC_IMG,@INTERCONSULTA,UPPER(@INTER_MEDICO),UPPER(@INTER_ESPECIALIDAD),
                                                        @FORM_URG, 
                                                        @CONVERSION_PACIENTE_URGENCIAS
                    )`);
 
            
            console.log('OK INSERT rows affected:', result.rowsAffected);
            return { success: true, action: 'insertado', rowsAffected: result.rowsAffected[0] };
        }
    } catch (error) {
        console.error('XXXXX ERROR COMPLETO:', error);
        return { success: false, error: error.message, originalError: error.originalError };
    } finally {
        if (pool) await pool.close();
    }
});


ipcMain.handle('guardar-hospi', async (event, d) => {
        console.log(' RECIBIDO EN MAIN HOSP:', d); //  DEBUG
    let pool;
    try {
        pool = await sql.connect(sqlConfig);


        const result = await pool.request()
            .input('EPISODIO_ID', sql.Int, d.episodio_id)
            .input('PISO_SECTOR_HOSPITALIZACION', sql.VarChar(255), d.pisoSector || '')
            .input('FECHA_INGRESO_HOSPITALIZACION', sql.Date, d.fechaEntradaHospi || null)
            .input('HORA_INGRESO_HOSPITALIZACION', sql.VarChar(8), d.horaEntradaHospi || null)
            .input('FECHA_ALTA_HOSPITALIZACION', sql.Date, d.fechaSalidaHospi || null)
            .input('HORA_ALTA_HOSPITALIZACION', sql.VarChar(8), d.horaSalidaHospi || null)
            .input('FORM', sql.Int, d.formhosp || 1)
            .input('MOTIVO_ALTA_HOSPITALIZACION', sql.VarChar(500), d.MOTIVO_ALTA_HOSPITALIZACION || '')
            .input('SUCURSAL', sql.VarChar(50), d.sucursal || '')
            .input('FLAG', sql.Int, d.flag)
            .query(`
                MERGE REGLAS.Complemento AS target
                USING (SELECT @EPISODIO_ID AS EPISODIO_ID) AS source
                ON target.EPISODIO_ID = source.EPISODIO_ID

                WHEN MATCHED THEN
                    UPDATE SET
                        PISO_SECTOR_HOSPITALIZACION = ISNULL(NULLIF(@PISO_SECTOR_HOSPITALIZACION,''), PISO_SECTOR_HOSPITALIZACION),
                        FECHA_INGRESO_HOSPITALIZACION = ISNULL(@FECHA_INGRESO_HOSPITALIZACION, FECHA_INGRESO_HOSPITALIZACION),
                        HORA_INGRESO_HOSPITALIZACION = ISNULL(CAST(NULLIF(@HORA_INGRESO_HOSPITALIZACION,'') AS TIME), HORA_INGRESO_HOSPITALIZACION),
                        FECHA_ALTA_HOSPITALIZACION = ISNULL(@FECHA_ALTA_HOSPITALIZACION, FECHA_ALTA_HOSPITALIZACION),
                        HORA_ALTA_HOSPITALIZACION = ISNULL(CAST(NULLIF(@HORA_ALTA_HOSPITALIZACION,'') AS TIME), HORA_ALTA_HOSPITALIZACION),
                        FORM_HOSP = @FORM,
                MOTIVO_ALTA_HOSPITALIZACION=ISNULL(NULLIF(UPPER(@MOTIVO_ALTA_HOSPITALIZACION),''), MOTIVO_ALTA_HOSPITALIZACION) ,
                SUCURSAL=@SUCURSAL,
                        FLAG=@FLAG

                WHEN NOT MATCHED THEN
                    INSERT (
                        EPISODIO_ID,
                        PISO_SECTOR_HOSPITALIZACION,
                        FECHA_INGRESO_HOSPITALIZACION,
                        HORA_INGRESO_HOSPITALIZACION,
                        FECHA_ALTA_HOSPITALIZACION,
                        HORA_ALTA_HOSPITALIZACION,
                        FORM_HOSP,
                        MOTIVO_ALTA_HOSPITALIZACION,
                 SUCURSAL,
                        FLAG
                    )
                    VALUES (
                        @EPISODIO_ID,
                        @PISO_SECTOR_HOSPITALIZACION,
                        @FECHA_INGRESO_HOSPITALIZACION,
                        CAST(NULLIF(@HORA_INGRESO_HOSPITALIZACION,'') AS TIME),
                        @FECHA_ALTA_HOSPITALIZACION,
                        CAST(NULLIF(@HORA_ALTA_HOSPITALIZACION,'') AS TIME),
                        @FORM,
                @MOTIVO_ALTA_HOSPITALIZACION,
                 @SUCURSAL,
                        0
                    );
            `);

        return { success: true };

    } catch (error) {
        return { success: false, error: error.message };
    } finally {
        if (pool) await pool.close();
    }
});


ipcMain.handle('guardar-qx', async (event, d) => {
    console.log(' RECIBIDO EN MAIN QX:', d); //  DEBUG
    let pool;
    try {
        pool = await sql.connect(sqlConfig);

        const normalizarBit = (val) => {
            if (val === null || val === undefined) return null;
            if (val === 1 || val === '1' || val === true) return 1;
            if (val === 0 || val === '0' || val === false) return 0;
            return null;
        };


        const result = await pool.request()
            .input('EPISODIO_ID', sql.Int, d.episodio_id)
            .input('QUIROFANO', sql.VarChar(255), d.salasqx || '')
            .input('FECHA_CIRUGIA', sql.Date, d.fechacirugia || null)
            .input('HORA_INI', sql.VarChar(8), d.horainiciocirugia || null)
            .input('HORA_FIN', sql.VarChar(8), d.horafinalcirugia || null)
            .input('AMBULATORIO_CIRUGIA', sql.Int, normalizarBit(d.AmbulatorioQx))
            .input('TIPO_CIRUGIA', sql.VarChar(255), d.TipoCirugia || '')
            .input('FORM_QX', sql.Int, d.formqx || 1)
            .input('ORIGEN_CIRUGIA', sql.VarChar(255), d.OrigenCirugia  || '')
            .input('DESC_CIRUGIA', sql.VarChar(255), d.DescrCirugia  || '')
            .input('ESPECIALIDAD_CIRUGIA', sql.VarChar(255), d.EspecialidadCirugia  || '')
            .input('EQUIPO_ESPECIAL',  sql.Int, d.equipoespecial ?? null)
            .input('MEDICO_CIRUJANO', sql.VarChar(255), d.MedicoCirujano  || '')
            .input('SUCURSAL', sql.VarChar(50), d.sucursal || '')
            .input('FLAG', sql.Int, d.flag)
            .query(`
                MERGE REGLAS.Complemento AS target
                USING (SELECT @EPISODIO_ID AS EPISODIO_ID) AS source
                ON target.EPISODIO_ID = source.EPISODIO_ID

                WHEN MATCHED THEN
                    UPDATE SET
                        QUIROFANO = ISNULL(NULLIF(@QUIROFANO,''), QUIROFANO),
                        FECHA_CIRUGIA = ISNULL(@FECHA_CIRUGIA, FECHA_CIRUGIA),
                        HORA_CIRUGIA_INICIAL = ISNULL(CAST(NULLIF(@HORA_INI,'') AS TIME), HORA_CIRUGIA_INICIAL),
                        HORA_CIRUGIA_FIN = ISNULL(CAST(NULLIF(@HORA_FIN,'') AS TIME), HORA_CIRUGIA_FIN),
                        AMBULATORIO_CIRUGIA = ISNULL(@AMBULATORIO_CIRUGIA, AMBULATORIO_CIRUGIA),
                        TIPO_CIRUGIA = ISNULL(NULLIF(@TIPO_CIRUGIA,''), TIPO_CIRUGIA),
                        ORIGEN_CIRUGIA = ISNULL(NULLIF(@ORIGEN_CIRUGIA,''), ORIGEN_CIRUGIA),
                        DESC_CIRUGIA = ISNULL(NULLIF(@DESC_CIRUGIA,''), DESC_CIRUGIA),
                        ESPECIALIDAD_CIRUGIA = ISNULL(NULLIF(@ESPECIALIDAD_CIRUGIA,''), ESPECIALIDAD_CIRUGIA),
                        EQUIPO_ESPECIAL = ISNULL(@EQUIPO_ESPECIAL, EQUIPO_ESPECIAL),
                        MEDICO_CIRUJANO = ISNULL(NULLIF(@MEDICO_CIRUJANO,''), MEDICO_CIRUJANO),
                        FORM_QX = @FORM_QX,
                        SUCURSAL=@SUCURSAL,
                        FLAG=@FLAG

                WHEN NOT MATCHED THEN
                    INSERT (
                        EPISODIO_ID,
                        QUIROFANO,
                        FECHA_CIRUGIA,
                        HORA_CIRUGIA_INICIAL,
                        HORA_CIRUGIA_FIN,
                        AMBULATORIO_CIRUGIA,
                        TIPO_CIRUGIA,
                        FORM_QX,
                        ORIGEN_CIRUGIA,
                        DESC_CIRUGIA,
                        ESPECIALIDAD_CIRUGIA,
                        EQUIPO_ESPECIAL,
                        MEDICO_CIRUJANO,
                        SUCURSAL,
                        FLAG
                    )
                    VALUES (
                        @EPISODIO_ID,
                        @QUIROFANO,
                        @FECHA_CIRUGIA,
                        CAST(NULLIF(@HORA_INI,'') AS TIME),
                        CAST(NULLIF(@HORA_FIN,'') AS TIME),
                        @AMBULATORIO_CIRUGIA,
                        @TIPO_CIRUGIA,
                        @FORM_QX,
                        @ORIGEN_CIRUGIA,
                        @DESC_CIRUGIA,
                        @ESPECIALIDAD_CIRUGIA,
                        @EQUIPO_ESPECIAL,
                        @MEDICO_CIRUJANO,
                        @SUCURSAL,
                        0
                    );
            `);

        return { success: true };

    } catch (error) {
        return { success: false, error: error.message };
    } finally {
        if (pool) await pool.close();
    }
});


async function initializePool() {
    try {
        const pool = await sql.connect(sqlConfig);
        console.log('OK Conexión DB establecida');
        return pool;
    } catch (error) {
        console.error('X Error conexión DB:', error);
        process.exit(1);
    }
}

ipcMain.handle('cargar-Sucursales', async (event, idUsuario) => {
    console.log('ID Usuario:', idUsuario);

    let pool;
    try {
        pool = await sql.connect(sqlConfig);

        const userResult = await pool
            .request()
            .input('idUsuario', idUsuario)
            .query(`
                SELECT IdSucursal
                FROM [dbo].[CatUsuario]
                WHERE IdUsuario = @idUsuario
            `);

        if (!userResult.recordset.length) return [];

        const idSucursal = userResult.recordset[0].IdSucursal;

        let query = `SELECT IdSucursal, NombreSucursal, ClaveSucursal FROM [dbo].[CatSucursal]`;
        let request = pool.request();

        // solo si NO es -1, filtra
        if (idSucursal !== -1 && idSucursal > 0) {
            query += ` WHERE IdSucursal = @idSucursal`;
            request.input('idSucursal', idSucursal);
        }

        const result = await request.query(query);

        console.log('Filas devueltas (backend):', result.recordset.length);
 
        return result.recordset.map((row) => ({
            sucursal: row.IdSucursal,
            nombre_sucursal: row.NombreSucursal,
            clave_sucursal: row.ClaveSucursal,
        }));
    } catch (error) {
        console.error('Error:', error);
        return [];
    } finally {
        if (pool) await pool.close();
    }
});






ipcMain.handle('cargar-diagnosticos', async () => {
    let pool;
    try {
        pool = await sql.connect(sqlConfig);
        
        // ← QUERY ULTRARÁPIDA para 11k registros
        const result = await pool.request().query(`
            SELECT DISTINCT CodigoCIE11,    UPPER(Descripcion) as Diagnostico FROM [REGLAS].[Diagnostico] ORDER BY 2
        `);
        
        return result.recordset.map(row => row.Diagnostico);
        
    } catch (error) {
        console.error('Error:', error);
        throw error;
    } finally {
        if (pool) await pool.close();
    }
});


 
ipcMain.handle('cargar-medicos', async (event, sucursal) => {
    let pool;
    try {
        pool = await sql.connect(sqlConfig);
        
        const result = await pool.request()
        .input('sucursal', sucursal)
        .query(`
           SELECT DISTINCT UPPER(Nombre_correcto) as NOMBRE_COMPLETO, Especialidad_CRM as ESPECIALIDAD,Suc FROM REGLAS.Medico
             WHERE Suc = @sucursal
        `);
        
        //  SIEMPRE ARRAY DE OBJETOS
        return result.recordset.map(row => ({
            nombreCompleto: row.NOMBRE_COMPLETO,
            sucursal: row.Suc,
            especialidad: row.ESPECIALIDAD
        }));
        
    } catch (error) {
        console.error('Error:', error);
        return []; //  ARRAY VACÍO (no objeto error)
    } finally {
        if (pool) await pool.close();
    }
});


ipcMain.handle('cargar-quirofano', async (event, sucursal) => {
    let pool;
    try {
        pool = await sql.connect(sqlConfig);

        const result = await pool
            .request()
            .input('sucursal', sucursal)
            .query(`
                SELECT
                    NombreQuirofano, 
                    Sucursal 
                FROM
                    REGLAS.CatQuirofanosUnidad 
                WHERE
                    Sucursal = @sucursal
            `);

        return result.recordset.map((row) => ({
            NombreQuirofano: row.NombreQuirofano,
            // opcional: sucursal: row.Sucursal
        }));
    } catch (error) {
        console.error('Error:', error);
        return [];
    } finally {
        if (pool) await pool.close();
    }
});

ipcMain.handle('cargar-piso-sectores', async (event, sucursal) => {
    let pool;
    try {
        pool = await sql.connect(sqlConfig);

        const result = await pool
            .request()
            .input('sucursal', sucursal)
            .query(`
                SELECT
                    NombrePiso, 
                    Sucursal 
                FROM
                    REGLAS.CatPisoUnidad 
                WHERE
                    Sucursal = @sucursal
            `);

        return result.recordset.map((row) => ({
            nombrePiso: row.NombrePiso,
            // opcional: sucursal: row.Sucursal
        }));
    } catch (error) {
        console.error('Error:', error);
        return [];
    } finally {
        if (pool) await pool.close();
    }
});

ipcMain.handle('cargar-salas', async (event, sucursal) => {
    let pool;
    try {
        pool = await sql.connect(sqlConfig);

        const result = await pool
            .request()
            .input('sucursal', sucursal)
            .query(`
                SELECT
                    NombrePiso, 
                    Sucursal 
                FROM
                    REGLAS.CatPisoUnidad 
                WHERE
                    Sucursal = @sucursal
            `);

        return result.recordset.map((row) => ({
            nombrePiso: row.NombrePiso,
            // opcional: sucursal: row.Sucursal
        }));
    } catch (error) {
        console.error('Error:', error);
        return [];
    } finally {
        if (pool) await pool.close();
    }
});

 ipcMain.handle('cargar-procedimientos', async () => {
    let pool;
    try {
        pool = await sql.connect(sqlConfig);
        
        const result = await pool.request().query(`
            SELECT DISTINCT DESCRIPCION_PROCEDIMIENTO,  ESPECIALIDAD FROM [REGLAS].[Procedimiento] 

        `);
        
        //  SIEMPRE ARRAY DE OBJETOS
        return result.recordset.map(row => ({
            nombre_procedimiento: row.DESCRIPCION_PROCEDIMIENTO,
            nombre_especialidad: row.ESPECIALIDAD
        }));
        
    } catch (error) {
        console.error('Error:', error);
        return []; //  ARRAY VACÍO (no objeto error)
    } finally {
        if (pool) await pool.close();
    }
});

//consola F12 usar window.electronAPI.generarHash('NUEVOPASS').then(console.log);
ipcMain.handle('generar-hash', async (event, { password }) => {
    try {
        const hash = await bcrypt.hash(password, 10);
        return { success: true, hash };
    } catch (error) {
        return { success: false, error: error.message };
    }
});

// ================================
//  HANDLERS LOGIN OTP
// ================================
ipcMain.handle('login-send-otp', async (event, email) => {
    let pool;
    try {
         console.log('[OTP] Recibido email:', email);

        // 1. Bloquear reenvío rápido
          // ← BLOQUEO INAMOVIBLE
    if (!puedeEnviarOtp(email)) {
        return { success: false, error: '⏳ Espera 30 segundos entre envíos' };
    }
        pool = await sql.connect(sqlConfig);
        const result = await pool.request()
            .input('email', sql.VarChar(300), email)
            .query('SELECT Idusuario, NombreUsuario FROM [dbo].[CatUsuario] WHERE NombreUsuario = @email AND Activo = 0 AND IdUsuarioMod = 3');
        console.log(' [OTP] Usuario encontrado:', result.recordset.length > 0);
        if (result.recordset.length === 0) {
            return { success: false, error: 'Usuario no encontrado' };
        }

        const otp = generarOTP(email);
        console.log(' [OTP] Código generado:', otp);
        
        console.log(' [OTP] Intentando enviar...');
        await enviarOTP(email, otp);
        
        console.log(` OTP enviado a ${email}`);
        return { success: true, message: 'Código enviado por email' };
        
    } catch (error) {
        console.error(' Error OTP:', error);
        return { success: false, error: error.message };
    } finally {
        if (pool) await pool.close();
    }
});

ipcMain.handle('login-verify-otp', async (event, { email, otp }) => {
    try {
        const entry = activeOTPs.get(email);
        const now = Date.now();
        
        if (!entry || entry.otp !== otp || entry.expiresAt < now) {
            return { success: false, error: 'Código inválido o expirado' };
        }
        
        activeOTPs.delete(email);
        
        const pool = await sql.connect(sqlConfig);
        const result = await pool.request()
            .input('email', sql.VarChar(300), email)
            .query('SELECT Idusuario, NombreUsuario, IdGrupo, IdTipoUsuario, IdSucursal FROM [dbo].[CatUsuario] WHERE NombreUsuario = @email AND Activo = 0 AND IdUsuarioMod = 3');
        
        const user = result.recordset[0];
        await pool.close();
        
        return { 
            success: true, 
            user: {
                id: user.Idusuario,
                email: user.NombreUsuario,
                grupo: user.IdGrupo,
                tipo: user.IdTipoUsuario,
                sucursal: user.IdSucursal
            }
        };
        
    } catch (error) {
        console.error(' Error verificar OTP:', error);
        return { success: false, error: 'Error del servidor' };
    }
});

ipcMain.handle('login-validar', async (event, { email, password }) => {
    let pool;
    try {
        pool = await sql.connect(sqlConfig);
        
        const result = await pool.request()
            .input('email', sql.VarChar(300), email)
            .query(`
                SELECT Idusuario, NombreUsuario, Pass, IdGrupo, IdTipoUsuario, IdSucursal, Activo 
                FROM [dbo].[CatUsuario] 
                WHERE NombreUsuario = @email AND Activo = 0 AND IdUsuarioMod = 3
            `);
        
        if (result.recordset.length === 0) {
            console.log('X Usuario no encontrado:', email);
            return { success: false, error: 'Usuario no encontrado' };
        }
        
        const user = result.recordset[0];
        console.log(' Verificando hash para:', user.NombreUsuario);
        
        // OK COMPARAR HASH bcrypt
        const isValidPassword = await bcrypt.compare(password, user.Pass);
        
        if (isValidPassword) {
            console.log('OK Login OK:', user.NombreUsuario);
            return { 
                success: true, 
                user: {
                    id: user.Idusuario,
                    email: user.NombreUsuario,
                    grupo: user.IdGrupo,
                    tipo: user.IdTipoUsuario,
                    sucursal: user.IdSucursal
                }
            };
        } else {
            console.log('X Contraseña incorrecta:', email);
            return { success: false, error: 'Contraseña incorrecta' };
        }
    } catch (error) {
        console.error(' Error login:', error);
        return { success: false, error: 'Error del servidor' };
    } finally {
        if (pool) await pool.close();
    }
});


//  HANDLER CARGAR DATOS ERP
ipcMain.handle('cargar-datos-erp', async (event, { sucursal, fechaCargo1, fechaCargo2 }) => {
            console.log('cargando datos de erp fehca:',fechaCargo1);

    let pool;
    try {
        pool = await sql.connect(sqlConfig);
        console.log( fechaCargo1, fechaCargo2);
        const query = `
            SELECT
            c.TRIAGE,c.MOTIVO_ALTA_URGENCIAS,c.MOTIVO_ALTA_HOSPITALIZACION,c.MEDICO_ALTA,
            CONVERT(VARCHAR(19), c.FECHA_ALTA, 126) as FECHA_ALTA_C,c.CONVERSION_PACIENTE_URGENCIAS,
            c.DIAGNOSTICO, c.VALIDACION_TIPO_ATENCION,c.FLAG,c.SN_ADM_MED, c.EJEC_LAB, c.EJEC_IMG, c.INTERCONSULTA, c.INTER_MEDICO,c.INTER_ESPECIALIDAD,
            c.FORM_URG,
            c.FORM_HOSP,
            c.FORM_QX,c.PISO_SECTOR_HOSPITALIZACION,
            CONVERT(VARCHAR(10), c.FECHA_INGRESO_HOSPITALIZACION, 23) as FECHA_INGRESO_HOSPITALIZACION,
            c.HORA_INGRESO_HOSPITALIZACION,
            CONVERT(VARCHAR(10), c.FECHA_ALTA_HOSPITALIZACION, 23) as FECHA_ALTA_HOSPITALIZACION,
            c.HORA_ALTA_HOSPITALIZACION,
            e.EPISODIO_ID,
            e.CONVENIO,c.QUIROFANO,c.FECHA_CIRUGIA,c.HORA_CIRUGIA_INICIAL,c.HORA_CIRUGIA_FIN,c.ORIGEN_CIRUGIA,c.AMBULATORIO_CIRUGIA,c.TIPO_CIRUGIA,c.DESC_CIRUGIA,c.ESPECIALIDAD_CIRUGIA,c.EQUIPO_ESPECIAL,c.MEDICO_CIRUJANO,
            e.PACIENTE_ID,
            e.DOCTOR_ID,
            CONVERT(VARCHAR(10), e.FECHA_INGRESO, 23) as FECHA_INGRESO,
            CONVERT(VARCHAR(10), e.FECHA_ALTA, 23) as FECHA_ALTA,
            e.TIPO_ATENCION,
            m.ESPECIALIDAD,
            ISNULL( NULLIF ( FULL_NAME, 'A QUIEN CORRESPONDA' ), 'NO INFORMADO' ) AS NombreMedico,
            m.EMAIL AS EmailMedico,
            m.TELEFONO AS T_Medico,
            p.NombrePaciente,
            p.EmailPaciente,
            p.T_Paciente, 
            @sucursal AS SUCURSAL 
            FROM
            [REGLAS].[Episodios] e
            LEFT JOIN ( 
            SELECT DOCTOR_SUCURSAL_KEY, CONCAT( NOMBRE, ' ', AP_PATERNO, ' ', AP_MATERNO ) AS FULL_NAME, 
            ESPECIALIDAD, EMAIL, TELEFONO
            FROM [REGLAS].Medicos ) m ON e.DOCTOR_ID = m.DOCTOR_SUCURSAL_KEY
            LEFT JOIN REGLAS.Pacientes p ON p.PACIENTE_SUCURSAL_KEY = e.PACIENTE_ID 
            LEFT JOIN REGLAS.Complemento  c ON c.SUCURSAL + '_' + ISNULL(CAST(c.EPISODIO_ID AS VARCHAR(20)), '0') = e.EPISODIO_SUCURSAL_KEY 
            WHERE CAST(e.FECHA_INGRESO AS DATE) BETWEEN @fechaCargo1 AND @fechaCargo2
                AND (@sucursal = '' OR e.SUCURSAL = @sucursal OR @sucursal IS NULL)
        `;

        const result = await pool.request()
            .input('sucursal', sql.VarChar(10), sucursal)
            .input('fechaCargo1', sql.Date, fechaCargo1)
            .input('fechaCargo2', sql.Date, fechaCargo2)
            .query(query);

            console.log('suc :',sucursal);
        const datosGrid = result.recordset.map(row => ({
            // ======================
            // GENERALES
            // ======================
            id: row.EPISODIO_ID,
            paciente: row.NombrePaciente || 'Sin datos',
            doctor: row.NombreMedico,
            especialidad: row.ESPECIALIDAD || '',
            email_doctor: row.EmailMedico || '',
            telefono_doctor: row.T_Medico || '',
            sucursal: row.SUCURSAL,

            fecha_ingreso: row.FECHA_INGRESO ? new Date(row.FECHA_INGRESO).toISOString().split('T')[0] : '',
            fecha_alta: row.FECHA_ALTA ? new Date(row.FECHA_ALTA).toISOString().split('T')[0] : '',

            tipo_atencion: row.TIPO_ATENCION || '',
            telefono_paciente: row.T_Paciente || '',
            email_paciente: row.EmailPaciente || '',

            estado_erp: row.FECHA_ALTA ? 'Cerrado' : 'Abierto',
            estado_excel: 'Pendiente',

            flag: row.FLAG,

            // ======================
            // FORM FLAGS
            // ======================
            formurgency: row.FORM_URG,
            formhosp: row.FORM_HOSP,
            formqx: row.FORM_QX,

            // ======================
            // CHECKS
            // ======================
            admed: row.SN_ADM_MED,
            ejlab: row.EJEC_LAB,
            ejimagen: row.EJEC_IMG,
            inter: row.INTERCONSULTA,

            medico_nuevo: row.INTER_MEDICO,
            especialidad_nueva: row.INTER_ESPECIALIDAD,

            // ======================
            // URGENCY
            // ======================
            triage: row.TRIAGE,
            motivoAlta: row.MOTIVO_ALTA_URGENCIAS,
            medicoAlta: row.MEDICO_ALTA,
            fechaAltaC: row.FECHA_ALTA_C,
            diagnostico: row.DIAGNOSTICO,
            validacion_tipo_atencion: row.VALIDACION_TIPO_ATENCION,
            conversionPaciente: row.CONVERSION_PACIENTE_URGENCIAS,

            // ======================
            // HOSP
            // ======================
            MOTIVO_ALTA_HOSPITALIZACION: row.MOTIVO_ALTA_HOSPITALIZACION,
            pisoSector: row.PISO_SECTOR_HOSPITALIZACION,
            fechaEntradaHospi: row.FECHA_INGRESO_HOSPITALIZACION,
            horaEntradaHospi: row.HORA_INGRESO_HOSPITALIZACION,
            fechaSalidaHospi: row.FECHA_ALTA_HOSPITALIZACION,
            horaSalidaHospi: row.HORA_ALTA_HOSPITALIZACION,

            // ======================
            // QX
            // ======================
            salasqx: row.QUIROFANO,
            fechacirugia: row.FECHA_CIRUGIA,
            horainiciocirugia: row.HORA_CIRUGIA_INICIAL,
            horafinalcirugia: row.HORA_CIRUGIA_FIN,
            OrigenCirugia: row.ORIGEN_CIRUGIA,
            AmbulatorioQx: row.AMBULATORIO_CIRUGIA,
            TipoCirugia: row.TIPO_CIRUGIA,
            DescrCirugia: row.DESC_CIRUGIA,
            EspecialidadCirugia: row.ESPECIALIDAD_CIRUGIA,
            equipoespecial: row.EQUIPO_ESPECIAL,
            MedicoCirujano: row.MEDICO_CIRUJANO,

            // ======================
            convenio: row.CONVENIO
        }));

        

        console.log(`OK Cargados ${datosGrid.length} episodios`);
         
       
        
        return { success: true, data: datosGrid, total: datosGrid.length };
        
    } catch (error) {
        console.error('X Error ERP:', error);
        return { success: false, error: error.message };
    } finally {
        if (pool) await pool.close();
    }
});

// HANDLER VALIDA
// ← AGREGAR nuevo handler
ipcMain.handle('validar-complemento', async (event, datosValidacion) => {
    let pool;
    try {
        pool = await sql.connect(sqlConfig);
        const currentDate = new Date().toISOString().slice(0, 19).replace('T', ' ');
        
        console.log(' VALIDANDO:', datosValidacion);
        
        const result = await pool.request()
            .input('EPISODIO_ID', sql.Int, datosValidacion.episodio_id)
            .input('FLAG', sql.Bit, datosValidacion.flag)
            .input('FUC', sql.DateTime, currentDate)
            .query(`
                UPDATE REGLAS.Complemento SET 
                    FLAG = @FLAG,
                    FUC = @FUC
                WHERE EPISODIO_ID = @EPISODIO_ID
            `);
        
        console.log('OK FLAG actualizado:', result.rowsAffected);
        return { 
            success: true, 
            action: datosValidacion.flag ? 'validado' : 'reversado',
            rowsAffected: result.rowsAffected[0]
        };
        
    } catch (error) {
        console.error(' Error validación:', error);
        return { success: false, error: error.message };
    } finally {
        if (pool) await pool.close();
    }
});




//  ANTES app.whenReady()
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('force-color-profile', 'srgb');


//  APP PRINCIPAL
app.whenReady().then(async () => {
    await initializePool();
    mainWindow = new BrowserWindow({
        width: 1900,
        height: 1100,
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            enableRemoteModule: false,
        },
    // DESACTIVA ERRORES DE CACHÉ
    disableSoftwareRasterizer: true,
    });
    
    global.mainWindow = mainWindow;
    mainWindow.loadFile(path.join(__dirname, 'index.html'));
   // mainWindow.webContents.openDevTools(); // DEBUG
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
});
